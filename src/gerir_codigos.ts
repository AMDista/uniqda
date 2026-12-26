// Gestão do sistema de códigos: mudar o identificador, mover na árvore e fundir. Cada operação calcula o
// texto novo de todos os ficheiros que mudam (livro, codificações, tabelas de dados e regras do projecto),
// confirma que nenhuma codificação se perde e só depois se grava. Funções puras, sem Obsidian.

import { parseDocument } from "yaml";
import { pastaRevisao } from "./revisao";
import { F_RESUMOS, mudarMemo, mudarResumos, PASTA_MEMOS } from "./memorandos";
import { CodigoLido, juntarAoLivro, mudarCampos, regrasPara } from "./importar_codigos";
import { acharTabelaPropostas, ascendentes, Campo, carregarProjeto, Codigo, Ficheiros, junta, lerLivro, lerTabelasMd, Livro, norm, Projeto, resolverCodigo, semBom, substituirTabelaLivro } from "./nucleo";

export type Operacao = { tipo: "renomear"; de: string; para: string } | { tipo: "mover"; de: string; pai: string } | { tipo: "fundir"; de: string; em: string };

export interface Mudanca {
	caminho: string;
	/** `null` se o ficheiro não existia. */
	antes: string | null;
	depois: string;
}

export interface Plano {
	rotulo: string;
	mudancas: Mudanca[];
	/** Linhas de codificação que mudam de código, por codificador. */
	codificacoes: Map<string, number>;
	/** Células das tabelas de dados que mudam. */
	celulas: number;
	/** Codificações que ficam iguais a outra e se juntam numa só. */
	juntas: number;
	avisos: string[];
}

/** Livro depois da operação e correspondência entre códigos antigos e novos. */
export function transformarLivro(livro: Livro, op: Operacao): { codigos: Codigo[]; mapa: Map<string, string>; avisos: string[] } {
	const c = livro.codigos.get(op.de);
	if (!c) throw new Error(`o código «${op.de}» não existe no livro`);
	const mapa = new Map<string, string>();
	const avisos: string[] = [];
	const filhosDe = (k: string) => livro.ordem.filter((x) => livro.codigos.get(x)!.pai === k);
	// nos códigos «PAI:FILHO» o caminho faz parte do identificador, e os filhos acompanham
	const mudarId = (de: string, para: string) => {
		if (de !== para) mapa.set(de, para);
		for (const f of filhosDe(de)) if (f.startsWith(de + ":")) mudarId(f, para + f.slice(de.length));
	};
	const descende = (k: string, de: string) => k === de || ascendentes(livro, k).includes(de);
	let lista = livro.ordem.map((k) => ({ ...livro.codigos.get(k)! }));
	let pai = c.pai;
	if (op.tipo === "renomear") {
		const para = op.para.trim();
		if (!para || /[|;\n]/.test(para)) throw new Error("o código não pode estar vazio nem ter | ou ;");
		if (para === op.de) throw new Error("o código é o mesmo");
		mudarId(op.de, para);
	} else if (op.tipo === "mover") {
		if (op.pai && !livro.codigos.has(op.pai)) throw new Error(`o código «${op.pai}» não existe no livro`);
		if (op.pai && descende(op.pai, op.de)) throw new Error(`«${op.pai}» está dentro de «${op.de}»`);
		if (op.pai === c.pai) throw new Error("o código já está aí");
		pai = op.pai;
		if (c.pai && op.de.startsWith(c.pai + ":")) mudarId(op.de, (op.pai ? op.pai + ":" : "") + op.de.slice(c.pai.length + 1));
		else if (op.de.includes(":") === false && c.pai && op.de.startsWith(c.pai)) avisos.push(`O identificador «${op.de}» continua a parecer filho de «${c.pai}»; podes mudá-lo depois.`);
	} else {
		if (!livro.codigos.has(op.em)) throw new Error(`o código «${op.em}» não existe no livro`);
		if (op.em === op.de) throw new Error("escolhe outro código");
		if (descende(op.em, op.de)) throw new Error(`«${op.em}» está dentro de «${op.de}»: move-o primeiro para fora`);
		mapa.set(op.de, op.em);
		for (const f of filhosDe(op.de)) if (f.startsWith(op.de + ":")) mudarId(f, op.em + f.slice(op.de.length));
		const [a, b] = [c, livro.codigos.get(op.em)!];
		const desc = !b.descricao ? a.descricao : a.descricao && a.descricao !== b.descricao ? `${b.descricao} [De ${a.codigo} ${a.nome}: ${a.descricao}]` : b.descricao;
		lista = lista.filter((x) => x.codigo !== op.de).map((x) => (x.codigo === op.em ? { ...x, descricao: desc } : x));
	}
	const novos = lista.map((x) => ({ ...x, codigo: mapa.get(x.codigo) ?? x.codigo, pai: x.codigo === op.de ? pai : mapa.get(x.pai) ?? x.pai }));
	const rep = novos.map((x) => x.codigo).find((k, i, l) => l.indexOf(k) !== i);
	if (rep) throw new Error(`já existe um código «${rep}» no livro; para os juntar, usa «Fundir»`);
	return { codigos: porOrdem(novos), mapa, avisos };
}

/** Cada código a seguir ao pai, conservando a ordem relativa. */
function porOrdem(l: Codigo[]): Codigo[] {
	const out: Codigo[] = [];
	const ids = new Set(l.map((c) => c.codigo));
	const anda = (pai: string) => {
		for (const c of l) if ((ids.has(c.pai) ? c.pai : "") === pai) {
			out.push(c);
			anda(c.codigo);
		}
	};
	anda("");
	return out.length === l.length ? out : l;
}

/** Limites das células de uma linha de tabela, sem as desfazer. */
function limites(linha: string): [number, number][] {
	const s = linha.replace(/\[\[[^\]]*\]\]/g, (m) => m.replace(/\|/g, "\u0001"));
	const pipes: number[] = [];
	for (let i = 0; i < s.length; i++) if (s[i] === "|" && s[i - 1] !== "\\") pipes.push(i);
	const out: [number, number][] = [];
	if (!s.trimStart().startsWith("|") && pipes.length) out.push([0, pipes[0]]);
	for (let i = 0; i + 1 < pipes.length; i++) out.push([pipes[i] + 1, pipes[i + 1]]);
	const u = pipes[pipes.length - 1] + 1;
	if (pipes.length && s.slice(u).trim()) out.push([u, s.length]);
	return out;
}

function porCelula(linha: string, col: number, v: string): string {
	const x = limites(linha)[col];
	return x ? `${linha.slice(0, x[0])} ${v} ${linha.slice(x[1])}` : linha;
}

const semRealce = (s: string) => s.trim().replace(/^`+|`+$/g, "").replace(/^\*\*|\*\*$/g, "").trim();
const vazia = (s: string) => /^(—|–|-|)$/.test(s.trim());

/** Codificações: troca o código nas linhas dos campos que usam o livro e junta as que ficam repetidas. */
function mudarPropostas(texto: string, campos: Set<string>, livro: Livro, mapa: Map<string, string>): { texto: string; n: number; juntas: number } {
	const t = acharTabelaPropostas(texto);
	if (!t) return { texto, n: 0, juntas: 0 };
	const L = texto.split("\n");
	const cab = t.cab.map(norm);
	const [iu, ic, ik, im] = ["unidade", "campo", "codigo", "motivo"].map((h) => cab.indexOf(h));
	// a identidade de uma passagem: tudo menos o código, o comentário e as colunas que o UniQDA não conhece
	const passagem = (cel: string[]) => JSON.stringify([iu, ic, ...["citacao", "inicio", "fim", "antes", "depois", "codificador"].map((h) => cab.indexOf(h))].map((i) => (i < 0 || vazia(cel[i] ?? "") ? "" : cel[i])));
	const mudadas: { n: number; cel: string[]; novo: string }[] = [];
	const ha = new Map<string, { n: number; cel: string[] }>();
	for (const l of t.linhas) {
		if (!campos.has(semRealce(l.celulas[ic] ?? ""))) continue;
		const escrito = semRealce(l.celulas[ik] ?? "");
		const cod = resolverCodigo(livro, escrito) ?? escrito;
		const novo = mapa.get(cod);
		if (novo) mudadas.push({ n: l.n, cel: l.celulas, novo });
		else if (cod) ha.set(passagem(l.celulas) + cod, { n: l.n, cel: l.celulas });
	}
	const fora = new Set<number>();
	for (const m of mudadas) {
		const k = passagem(m.cel) + m.novo;
		const outra = ha.get(k);
		if (!outra) {
			L[m.n - 1] = porCelula(L[m.n - 1], ik, m.novo);
			ha.set(k, m);
			continue;
		}
		// a mesma passagem já tinha o código de destino: fica uma linha, com os dois comentários
		const [a, b] = [outra.cel[im] ?? "", m.cel[im] ?? ""];
		if (im >= 0 && !vazia(b) && b !== a) {
			outra.cel[im] = vazia(a) ? b : `${a} · ${b}`;
			L[outra.n - 1] = porCelula(L[outra.n - 1], im, outra.cel[im].replace(/\|/g, "\\|"));
		}
		fora.add(m.n);
	}
	return { texto: L.filter((_, i) => !fora.has(i + 1)).join("\n"), n: mudadas.length, juntas: fora.size };
}

/** Tabelas de dados: troca os códigos nas colunas dos campos que usam o livro. */
function mudarTabelas(texto: string, campos: Campo[], livro: Livro, mapa: Map<string, string>): { texto: string; n: number } {
	const L = texto.split("\n");
	const nomes = new Map<string, Campo>();
	for (const c of campos) for (const h of c.colunas.length ? c.colunas : [c.id, c.nome, ...c.alias]) nomes.set(norm(h), c);
	let n = 0;
	for (const t of lerTabelasMd(texto)) {
		t.cab.forEach((h, i) => {
			const campo = nomes.get(norm(h));
			if (!campo) return;
			for (const l of t.linhas) {
				const cel = l.celulas[i] ?? "";
				if (vazia(cel)) continue;
				const partes = campo.multiplo ? cel.split(/\s*;\s*/) : [cel];
				const nova = partes.map((x) => {
					const s = semRealce(x);
					return mapa.get(resolverCodigo(livro, s) ?? s) ?? x;
				});
				if (nova.every((x, j) => x === partes[j])) continue;
				L[l.n - 1] = porCelula(L[l.n - 1], i, nova.filter((x, j) => nova.indexOf(x) === j).join("; "));
				n++;
			}
		});
	}
	return { texto: L.join("\n"), n };
}

/** `ramos` do esquema: acompanha a mudança de nome dos ramos. */
function mudarRamos(texto: string, livro: string, mapa: Map<string, string>): string {
	const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(semBom(texto));
	const doc = m ? parseDocument(m[1]) : null;
	if (!m || !doc || doc.errors.length) return texto;
	const campos = ((doc.toJS() as Record<string, unknown> | null)?.["campos"] as Record<string, unknown>[]) ?? [];
	let mudou = false;
	campos.forEach((c, i) => {
		const r = c?.["ramos"] as Record<string, unknown> | undefined;
		if (c?.["livro"] !== livro || !r || !Object.keys(r).some((k) => mapa.has(k))) return;
		const novo: Record<string, unknown> = {};
		for (const [k, v] of Object.entries(r)) if (!((mapa.get(k) ?? k) in novo)) novo[mapa.get(k) ?? k] = v;
		doc.setIn(["campos", i, "ramos"], doc.createNode(novo));
		mudou = true;
	});
	return mudou ? `---\n${doc.toString({ lineWidth: 0 }).replace(/\s+$/, "")}\n---\n${m[2]}` : texto;
}

const nCodificacoes = (p: Projeto) => {
	let n = 0;
	for (const u of p.propostas.values()) for (const c of u.values()) for (const l of c.values()) n += l.length;
	for (const l of p.orfas.values()) n += l.length;
	return n;
};
const nErros = (p: Projeto) => p.problemas.filter((x) => x.gravidade === "erro").length;

/** Calcula uma operação sobre um livro. Lança um erro, sem nada para gravar, se ela perder ou estragar dados. */
export async function planear(fs: Ficheiros, pasta: string, livroId: string, op: Operacao): Promise<Plano> {
	const proj = await carregarProjeto(fs, pasta);
	const fLivro = junta(pasta, `_codigos/${livroId}.md`);
	const tLivro = await fs.ler(fLivro);
	if (tLivro === null) throw new Error(`falta o livro «${livroId}»`);
	const livro = lerLivro(livroId, tLivro, fLivro, []);
	const campos = proj.esquema.campos.filter((c) => c.tipo === "codigo" && c.livro === livroId);
	const { codigos, mapa, avisos } = transformarLivro(livro, op);
	const emColunas = campos.some((c) => c.colunas.length);
	if (emColunas && (op.tipo === "mover" || (op.tipo === "fundir" && livro.codigos.get(op.de)!.pai !== livro.codigos.get(op.em)!.pai))) throw new Error("neste livro o pai e o filho estão em colunas separadas das tabelas; mover para outro ramo deixava as tabelas incoerentes");

	const plano: Plano = { rotulo: op.tipo === "renomear" ? `${op.de} → ${op.para}` : op.tipo === "mover" ? `mover ${op.de} para ${op.pai || "o topo"}` : `fundir ${op.de} em ${op.em}`, mudancas: [], codificacoes: new Map(), celulas: 0, juntas: 0, avisos };
	const poe = (caminho: string, antes: string | null, depois: string) => {
		if (antes !== depois) plano.mudancas.push({ caminho, antes, depois });
	};
	poe(fLivro, tLivro, substituirTabelaLivro(tLivro, codigos));
	if (mapa.size) {
		const ids = new Set(campos.map((c) => c.id));
		for (const c of proj.esquema.codificadores) {
			const f = junta(pasta, `_codificadores/${c.id}.md`);
			const t = await fs.ler(f);
			if (t === null) continue;
			const r = mudarPropostas(t, ids, livro, mapa);
			if (r.n) plano.codificacoes.set(c.id, r.n);
			plano.juntas += r.juntas;
			poe(f, t, r.texto);
		}
		for (const f of new Set(proj.registos.filter((r) => r.texto === undefined).map((r) => r.ficheiro))) {
			const t = await fs.ler(f);
			if (t === null) continue;
			const r = mudarTabelas(t, campos, livro, mapa);
			plano.celulas += r.n;
			poe(f, t, r.texto);
		}
		const fr = junta(pastaRevisao(proj), "recusas.md");
		const tr = await fs.ler(fr);
		if (tr !== null) poe(fr, tr, mudarPropostas(tr, ids, livro, mapa).texto);
		for (const f of await fs.listar(junta(pasta, PASTA_MEMOS), true)) {
			const t = await fs.ler(f);
			if (t !== null) poe(f, t, f === junta(pasta, F_RESUMOS) ? mudarResumos(t, ids, livro, mapa) : mudarMemo(t, livroId, mapa));
		}
		const fp = junta(pasta, "_projecto.md");
		const tp = await fs.ler(fp);
		if (tp !== null) poe(fp, tp, mudarRamos(tp, livroId, mapa));
	}

	// ensaio: o projecto com os textos novos tem de ter as mesmas codificações e nenhum erro a mais
	await ensaiar(fs, proj, plano);
	return plano;
}

async function ensaiar(fs: Ficheiros, proj: Projeto, plano: Plano): Promise<void> {
	const novo = new Map(plano.mudancas.map((m) => [m.caminho, m.depois]));
	const ens = await carregarProjeto({ ler: async (c) => novo.get(c) ?? fs.ler(c), listar: (p, r) => fs.listar(p, r) }, proj.pasta);
	const [a, d] = [nCodificacoes(proj), nCodificacoes(ens)];
	if (d !== a - plano.juntas) throw new Error(`a operação mudava o número de codificações de ${a} para ${d}; nada foi alterado`);
	if (nErros(ens) > nErros(proj)) {
		const velhos = new Set(proj.problemas.map((x) => x.mensagem));
		throw new Error(`a operação deixava o projecto com erros; nada foi alterado. ${ens.problemas.find((x) => x.gravidade === "erro" && !velhos.has(x.mensagem))?.mensagem ?? ""}`);
	}
}

export interface Escolha {
	livro: string;
	/** Nome do campo a criar, se o livro for novo. */
	campoNovo?: string;
	codigos: CodigoLido[];
}

/** Calcula a importação de códigos para um ou mais livros. Nunca retira códigos que já existam. */
export async function planearImportacao(fs: Ficheiros, pasta: string, escolhas: Escolha[], regras: Map<string, NonNullable<ReturnType<typeof regrasPara>>>): Promise<Plano> {
	const proj = await carregarProjeto(fs, pasta);
	const plano: Plano = { rotulo: "importar códigos", mudancas: [], codificacoes: new Map(), celulas: 0, juntas: 0, avisos: [] };
	const campos: { id: string; nome: string; livro: string }[] = [];
	let [novos, alterados] = [0, 0];
	for (const e of escolhas) {
		const f = junta(pasta, `_codigos/${e.livro}.md`);
		const antes = await fs.ler(f);
		if (e.campoNovo !== undefined) {
			if (antes !== null || proj.esquema.campos.some((c) => c.id === e.livro)) throw new Error(`já existe um livro ou um campo «${e.livro}»; escolhe-o como destino ou muda o nome do novo`);
			campos.push({ id: e.livro, nome: e.campoNovo, livro: e.livro });
		}
		const r = juntarAoLivro(antes, e.livro, e.codigos);
		novos += r.novos;
		alterados += r.alterados;
		plano.avisos.push(...r.avisos);
		if (r.texto !== antes) plano.mudancas.push({ caminho: f, antes, depois: r.texto });
	}
	if (campos.length || regras.size) {
		const f = junta(pasta, "_projecto.md");
		const antes = await fs.ler(f);
		if (antes === null) throw new Error("falta o _projecto.md");
		plano.mudancas.push({ caminho: f, antes, depois: mudarCampos(antes, campos, regras) });
	}
	plano.rotulo = [novos ? `importar ${novos} códigos` : "", alterados ? `actualizar ${alterados}` : "", regras.size ? "fixar regras" : ""].filter((x) => x).join(", ") || "importar códigos";
	await ensaiar(fs, proj, plano);
	return plano;
}

export interface Escrita {
	ler(caminho: string): Promise<string | null>;
	escrever(caminho: string, texto: string): Promise<void>;
	apagar(caminho: string): Promise<void>;
}

/** A data de gravação não conta como alteração. */
const semData = (t: string | null) => (t === null ? null : t.replace(/^actualizado:.*$/m, "actualizado:"));

/**
 * Grava as mudanças todas ou nenhuma. Se um ficheiro já não estiver como quando se calculou, pára antes de
 * escrever; se uma escrita falhar a meio, repõe as que já tinham passado.
 */
export async function aplicarMudancas(d: Escrita, mudancas: Mudanca[], anular = false): Promise<void> {
	const l = mudancas.map((m) => (anular ? { caminho: m.caminho, de: m.depois as string | null, para: m.antes } : { caminho: m.caminho, de: m.antes, para: m.depois as string | null }));
	for (const m of l) if (semData(await d.ler(m.caminho)) !== semData(m.de)) throw new Error(`«${m.caminho}» mudou entretanto; nada foi alterado`);
	const poe = (c: string, t: string | null) => (t === null ? d.apagar(c) : d.escrever(c, t));
	const feitas: typeof l = [];
	for (const m of l) {
		try {
			feitas.push(m);
			await poe(m.caminho, m.para);
		} catch (e) {
			for (const x of feitas.reverse()) await poe(x.caminho, x.de).catch(() => undefined);
			throw new Error(`a escrita de «${m.caminho}» falhou (${(e as Error).message}); os ficheiros voltaram ao que eram`);
		}
	}
}

export function resumoPlano(p: Plano): string {
	const l: string[] = [];
	for (const [c, n] of p.codificacoes) l.push(`${n} ${n === 1 ? "codificação" : "codificações"} de «${c}»`);
	if (p.celulas) l.push(`${p.celulas} ${p.celulas === 1 ? "célula" : "células"} das tabelas de dados`);
	const out = [l.length ? `Mudam: ${l.join(", ")}.` : "Nenhuma codificação muda; só o livro."];
	if (p.juntas) out.push(`${p.juntas} ${p.juntas === 1 ? "passagem já tinha" : "passagens já tinham"} os dois códigos: fica uma linha só, com os dois comentários.`);
	return [...out, ...p.avisos].join("\n");
}
