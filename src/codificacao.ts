// Codificação por segmentos: operações sobre a codificação do investigador (codificador `final`)
// e leitura dos segmentos de todos os codificadores. Sem Obsidian.

import { acharTabelaPropostas, Ancora, ascendentes, caminhoDe, chaveLinha, Codigo, escreverPropostas, juntarMeta, lerLinhasPropostas, LinhaProposta, Livro, norm, Projeto, Proposta, Registo, tabelaPropostas, topo } from "./nucleo";

export interface Segmento {
	cod: string;
	unidade: string;
	campo: string;
	codigo: string;
	citacao: string;
	motivo: string;
	/** Posição no texto da unidade; a unidade inteira quando a citação é vazia ou não se encontra. */
	ini: number;
	fim: number;
	/** A citação não foi encontrada no texto (o segmento mostra-se como unidade inteira, assinalado). */
	perdido: boolean;
	/** A citação ocorre mais de uma vez e não há posição nem contexto que diga qual é. */
	ambiguo: boolean;
	/** O texto da passagem mudou desde que foi codificada; segue-se o que lá está agora. */
	alterado: boolean;
	/** A linha de onde vem o segmento. */
	ref: Proposta;
}

export function idFinal(proj: Projeto): string | null {
	return proj.esquema.codificadores.find((c) => c.papel === "final")?.id ?? null;
}

/** Quem está a codificar neste computador: a pessoa escolhida ou, por omissão, a codificação final. */
export function codificadorActivo(proj: Projeto, escolhidos?: Record<string, string>): string | null {
	const id = escolhidos?.[proj.pasta];
	return proj.esquema.codificadores.some((c) => c.id === id && c.tipo === "humano") ? id! : idFinal(proj);
}

/** Lê o JSONL de texto integral (`{"id": …, "texto": …}` por linha). */
export function lerTextoIntegral(jsonl: string | null): Map<string, string> {
	const m = new Map<string, string>();
	for (const l of (jsonl ?? "").split(/\r?\n/)) {
		if (!l.trim()) continue;
		try {
			const o = JSON.parse(l) as { id?: string; texto?: string };
			if (o.id && typeof o.texto === "string") m.set(o.id, o.texto);
		} catch {
			/* linha inválida: ignorada */
		}
	}
	return m;
}

/** Texto a codificar de uma unidade: o integral, se houver, senão o campo de papel `texto`. */
export function textoDaUnidade(proj: Projeto, r: Registo, integral: Map<string, string>): string {
	if (r.texto !== undefined) return r.texto;
	const t = integral.get(r.id);
	if (t !== undefined) return t;
	const c = proj.esquema.campos.find((x) => x.papel === "texto");
	return c ? r.v[c.id] ?? "" : "";
}

const comp = (s: string) => s.replace(/\s+/g, " ").trim();

let ultimoCompacto: { texto: string; t: string; mapa: number[] } | null = null;

/** Texto com os espaços reduzidos a um, e a posição de cada carácter no original. Guarda o último. */
function compactar(texto: string): { t: string; mapa: number[] } {
	if (ultimoCompacto?.texto === texto) return ultimoCompacto;
	const mapa: number[] = [];
	const cs: string[] = [];
	let espaco = false;
	for (let j = 0; j < texto.length; j++) {
		const e = /\s/.test(texto[j]);
		if (e && espaco) continue;
		espaco = e;
		cs.push(e ? " " : texto[j]);
		mapa.push(j);
	}
	ultimoCompacto = { texto, t: cs.join(""), mapa };
	return ultimoCompacto;
}

/** Todas as posições de uma citação no texto (exactas; se não houver, com espaços normalizados). */
export function ocorrencias(texto: string, citacao: string): [number, number][] {
	const out: [number, number][] = [];
	if (!citacao) return out;
	for (let i = texto.indexOf(citacao); i >= 0; i = texto.indexOf(citacao, i + 1)) out.push([i, i + citacao.length]);
	if (out.length) return out;
	const alvo = comp(citacao);
	if (!alvo) return out;
	const { t, mapa } = compactar(texto);
	for (let k = t.indexOf(alvo); k >= 0; k = t.indexOf(alvo, k + 1)) out.push([mapa[k], mapa[k + alvo.length - 1] + 1]);
	return out;
}

/** Primeira posição de uma citação no texto. */
export function localizar(texto: string, citacao: string): [number, number] | null {
	return ocorrencias(texto, citacao)[0] ?? null;
}

const CONTEXTO = 32;

/** Âncora de uma passagem: citação, posição e texto vizinho. */
export function ancoraDe(texto: string, ini: number, fim: number): Ancora {
	const a: Ancora = { citacao: comp(texto.slice(ini, fim)), ini, fim };
	const antes = comp(texto.slice(Math.max(0, ini - CONTEXTO), ini));
	const depois = comp(texto.slice(fim, fim + CONTEXTO));
	if (antes) a.antes = antes;
	if (depois) a.depois = depois;
	return a;
}

/** Caracteres iguais a contar do fim (`sufixo`) ou do início. */
function iguais(a: string, b: string, sufixo: boolean): number {
	const n = Math.min(a.length, b.length);
	let i = 0;
	while (i < n && (sufixo ? a[a.length - 1 - i] === b[b.length - 1 - i] : a[i] === b[i])) i++;
	return i;
}

const termos = (s: string) => new Set(norm(s).split("_").filter((x) => x.length > 2));

/** A passagem foi corrigida: procura o que está agora entre o texto que a precedia e o que se lhe seguia. */
function ancorarPeloContexto(texto: string, a: Ancora): { ini: number; fim: number; ambiguo: boolean; alterado: boolean } | null {
	const [antes, depois] = [comp(a.antes ?? ""), comp(a.depois ?? "")];
	if (antes.length < 8 && depois.length < 8) return null;
	const { t, mapa } = compactar(texto);
	const largo = comp(a.citacao).length * 2 + 80;
	const velhos = termos(a.citacao);
	const cand: { ini: number; fim: number; d: number }[] = [];
	for (let i = antes ? t.indexOf(antes) : 0; i >= 0; i = antes ? t.indexOf(antes, i + 1) : -1) {
		let ini = i + antes.length;
		let ate = depois ? t.indexOf(depois, ini) : t.length;
		if (ate < 0 || ate - ini > largo) continue;
		while (ini < ate && t[ini] === " ") ini++;
		while (ate > ini && t[ate - 1] === " ") ate--;
		if (ate <= ini) continue;
		const novos = termos(t.slice(ini, ate));
		const comuns = [...velhos].filter((x) => novos.has(x)).length;
		if (velhos.size && comuns / velhos.size < 0.4) continue; // é outra coisa: a passagem foi apagada
		cand.push({ ini: mapa[ini], fim: mapa[ate - 1] + 1, d: Math.abs(mapa[ini] - (a.ini ?? 0)) });
	}
	cand.sort((x, y) => x.d - y.d);
	return cand.length ? { ini: cand[0].ini, fim: cand[0].fim, ambiguo: false, alterado: true } : null;
}

/** Encontra uma âncora no texto: pela posição, se ainda bater certo; senão pela citação, desempatada pelo contexto e pela proximidade. */
export function ancorar(texto: string, a: Ancora): { ini: number; fim: number; ambiguo: boolean; alterado?: boolean } | null {
	const viz = (i: number, f: number) => iguais(comp(texto.slice(Math.max(0, i - CONTEXTO), i)), a.antes ?? "", true) + iguais(comp(texto.slice(f, f + CONTEXTO)), a.depois ?? "", false);
	const total = (a.antes ?? "").length + (a.depois ?? "").length;
	if (a.ini !== undefined && a.fim !== undefined && comp(texto.slice(a.ini, a.fim)) === comp(a.citacao) && viz(a.ini, a.fim) >= total) return { ini: a.ini, fim: a.fim, ambiguo: false };
	const os = ocorrencias(texto, a.citacao).map(([i, f]) => ({ ini: i, fim: f, v: viz(i, f), d: Math.abs(i - (a.ini ?? 0)) }));
	if (!os.length) return ancorarPeloContexto(texto, a);
	os.sort((x, y) => y.v - x.v || x.d - y.d);
	return { ini: os[0].ini, fim: os[0].fim, ambiguo: os.length > 1 && os[0].v === os[1].v && (a.ini === undefined || os[0].d === os[1].d) };
}

export function segmentosDe(proj: Projeto, cod: string, unidade: string, texto: string): Segmento[] {
	const out: Segmento[] = [];
	const porC = proj.propostas.get(cod)?.get(unidade);
	if (!porC) return out;
	for (const [campo, lista] of porC) {
		for (const p of lista) {
			const pos = p.citacao ? ancorar(texto, p) : null;
			out.push({ cod, unidade, campo, codigo: p.codigo, citacao: p.citacao, motivo: p.motivo, ini: pos ? pos.ini : 0, fim: pos ? pos.fim : texto.length, perdido: !!p.citacao && !pos, ambiguo: !!pos?.ambiguo, alterado: !!pos?.alterado, ref: p });
		}
	}
	return out;
}

/** Códigos (sem repetição) de um codificador numa unidade e campo; `null` se não codificou. */
export function codigosDe(proj: Projeto, cod: string, unidade: string, campo: string): string[] | null {
	const l = proj.propostas.get(cod)?.get(unidade)?.get(campo);
	return l ? [...new Set(l.map((x) => x.codigo))].sort() : null;
}

function mapaFinal(proj: Projeto, fin: string): Map<string, Map<string, Proposta[]>> {
	if (!proj.propostas.has(fin)) proj.propostas.set(fin, new Map());
	return proj.propostas.get(fin)!;
}

/** Aplica um código a um segmento (âncora ou só a citação; vazio = unidade inteira). Devolve false se já existia. */
export function aplicarCodigo(proj: Projeto, fin: string, unidade: string, campo: string, codigo: string, onde: Ancora | string, motivo = ""): boolean {
	const a: Ancora = typeof onde === "string" ? { citacao: comp(onde) } : onde;
	const m = mapaFinal(proj, fin);
	if (!m.has(unidade)) m.set(unidade, new Map());
	const porC = m.get(unidade)!;
	if (!porC.has(campo)) porC.set(campo, []);
	const l = porC.get(campo)!;
	if (l.some((x) => x.codigo === codigo && x.citacao === a.citacao && (x.ini === a.ini || x.ini === undefined || a.ini === undefined))) return false;
	const p: Proposta = { codigo, citacao: a.citacao, motivo };
	for (const k of ["ini", "fim", "antes", "depois"] as const) if (a[k] !== undefined) Object.assign(p, { [k]: a[k] });
	l.push(p);
	return true;
}

/** Retira um código de uma unidade: de um segmento (a sua linha, ou a citação) ou de todos os segmentos. */
export function retirarCodigo(proj: Projeto, fin: string, unidade: string, campo: string, codigo: string, qual?: string | Proposta): number {
	const l = proj.propostas.get(fin)?.get(unidade)?.get(campo);
	if (!l) return 0;
	const antes = l.length;
	const fica = l.filter((x) => !(typeof qual === "object" ? x === qual : x.codigo === codigo && (qual === undefined || x.citacao === qual)));
	l.splice(0, l.length, ...fica);
	// sem códigos depois de retirar: o campo volta a «por codificar» (o «sem códigos» marca-se à parte)
	if (!fica.length && antes) proj.propostas.get(fin)!.get(unidade)!.delete(campo);
	return antes - fica.length;
}

/** Marca o campo como codificado sem códigos (linha «—»), ou desfaz a marca removendo o campo. */
export function marcarSemCodigos(proj: Projeto, fin: string, unidade: string, campo: string): void {
	const m = mapaFinal(proj, fin);
	if (!m.has(unidade)) m.set(unidade, new Map());
	m.get(unidade)!.set(campo, []);
}

/** Linhas de um codificador, pela ordem das unidades e dos campos do projecto (sem as órfãs). */
export function linhasDe(proj: Projeto, cod: string): LinhaProposta[] {
	const m = proj.propostas.get(cod) ?? new Map<string, Map<string, Proposta[]>>();
	const linhas: LinhaProposta[] = [];
	for (const u of new Set(proj.registos.map((r) => r.id))) {
		const porC = m.get(u);
		if (!porC) continue;
		for (const c of proj.esquema.campos) {
			const l = c.tipo === "codigo" ? porC.get(c.id) : undefined;
			if (!l) continue;
			if (!l.length) linhas.push({ unidade: u, campo: c.id, codigo: "", citacao: "", motivo: "" });
			for (const p of l) linhas.push({ unidade: u, campo: c.id, ...p });
		}
	}
	return linhas;
}

/** Texto do ficheiro de um codificador, de raiz. As linhas órfãs vão no fim. */
export function serializar(proj: Projeto, cod: string, meta: Record<string, string>): string {
	return escreverPropostas(meta, [...linhasDe(proj, cod), ...(proj.orfas.get(cod) ?? [])]);
}

/**
 * Texto novo do ficheiro de um codificador: troca só a tabela e os metadados, e mantém o resto.
 * `base` é o texto que o plugin leu ao abrir. Se o ficheiro mudou entretanto (sincronização, agente,
 * outro dispositivo), juntam-se as duas alterações, linha a linha.
 */
export function regravar(actual: string | null, proj: Projeto, cod: string, meta: Record<string, string>, base?: string | null): string {
	let linhas = [...linhasDe(proj, cod), ...(proj.orfas.get(cod) ?? [])];
	let t = actual ? acharTabelaPropostas(actual) : undefined;
	const tb = base ? acharTabelaPropostas(base) : undefined;
	if (t && tb && actual !== base) {
		const mapa = (x: typeof tb) => new Map(lerLinhasPropostas(x).map(({ linha }) => [chaveLinha(linha), linha]));
		const [antes, deles] = [mapa(tb), mapa(t)];
		linhas = linhas.filter((l) => !antes.has(chaveLinha(l)) || deles.has(chaveLinha(l)));
		const minhas = new Set(linhas.map(chaveLinha));
		for (const [k, l] of deles) if (!antes.has(k) && !minhas.has(k)) linhas.push(l);
		const comCodigo = new Set(linhas.filter((l) => l.codigo).map((l) => `${l.unidade}\u0001${l.campo}`));
		linhas = linhas.filter((l) => l.codigo || !comCodigo.has(`${l.unidade}\u0001${l.campo}`));
	}
	// ficheiro desaparecido ou vazio a meio de uma sincronização: vale o que se leu
	let texto = actual;
	if (!t && !(actual ?? "").trim()) {
		texto = base ?? null;
		t = tb;
	}
	if (!texto) return escreverPropostas(meta, linhas);
	const crlf = texto.includes("\r\n");
	const L = texto.split(/\r?\n/);
	const novo = t ? [...L.slice(0, t.inicio - 1), ...tabelaPropostas(linhas), ...L.slice(t.linhas.length ? t.linhas[t.linhas.length - 1].n : t.inicio + 1)] : [...L, "", ...tabelaPropostas(linhas), ""];
	const r = Object.values(meta).some((v) => v) ? juntarMeta(novo.join("\n"), meta) : novo.join("\n");
	return crlf ? r.replace(/\n/g, "\r\n") : r;
}

/** Substitui as linhas de um codificador em memória. */
function definirLinhas(proj: Projeto, cod: string, linhas: LinhaProposta[]): void {
	const m = new Map<string, Map<string, Proposta[]>>();
	for (const { unidade, campo, ...p } of linhas) {
		if (!m.has(unidade)) m.set(unidade, new Map());
		const porC = m.get(unidade)!;
		if (!porC.has(campo)) porC.set(campo, []);
		if (p.codigo) porC.get(campo)!.push(p);
	}
	proj.propostas.set(cod, m);
}

export interface Passo {
	rotulo: string;
	tirou: LinhaProposta[];
	pos: LinhaProposta[];
}

/** Anular e refazer. Guarda diferenças, e por isso resiste a recarregar o projecto do disco. */
export class Historico {
	private feitos: Passo[] = [];
	private desfeitos: Passo[] = [];

	registar(rotulo: string, antes: LinhaProposta[], depois: LinhaProposta[]): boolean {
		const [a, d] = [new Set(antes.map(chaveLinha)), new Set(depois.map(chaveLinha))];
		const passo = { rotulo, tirou: antes.filter((l) => !d.has(chaveLinha(l))), pos: depois.filter((l) => !a.has(chaveLinha(l))) };
		if (!passo.tirou.length && !passo.pos.length) return false;
		this.feitos.push(passo);
		if (this.feitos.length > 200) this.feitos.shift();
		this.desfeitos = [];
		return true;
	}
	limpar(): void {
		this.feitos = [];
		this.desfeitos = [];
	}
	anular(proj: Projeto, cod: string): Passo | null {
		const p = this.feitos.pop();
		if (!p) return null;
		this.trocar(proj, cod, p.pos, p.tirou);
		this.desfeitos.push(p);
		return p;
	}
	refazer(proj: Projeto, cod: string): Passo | null {
		const p = this.desfeitos.pop();
		if (!p) return null;
		this.trocar(proj, cod, p.tirou, p.pos);
		this.feitos.push(p);
		return p;
	}
	private trocar(proj: Projeto, cod: string, tirar: LinhaProposta[], por: LinhaProposta[]): void {
		const t = new Set(tirar.map(chaveLinha));
		const ficam = linhasDe(proj, cod).filter((l) => !t.has(chaveLinha(l)));
		const ha = new Set(ficam.map(chaveLinha));
		definirLinhas(proj, cod, [...ficam, ...por.filter((l) => !ha.has(chaveLinha(l)))]);
	}
}

/** Copia os códigos das tabelas de dados para a codificação final (unidade inteira), onde ela ainda não existe. */
export function importarDasTabelas(proj: Projeto, fin: string): number {
	let n = 0;
	const campos = proj.esquema.campos.filter((c) => c.tipo === "codigo" && !c.colunas.length);
	for (const r of proj.registos) {
		for (const c of campos) {
			if (codigosDe(proj, fin, r.id, c.id) !== null) continue;
			const cods = r.cods[c.id] ?? [];
			if (!cods.length) continue;
			for (const x of cods) if (aplicarCodigo(proj, fin, r.id, c.id, x, "", "importado da tabela")) n++;
		}
	}
	return n;
}

/** Número de unidades em que cada código foi aplicado por um codificador, por campo. */
export function contagemCodigos(proj: Projeto, cod: string): Map<string, Map<string, number>> {
	const out = new Map<string, Map<string, number>>();
	for (const porC of proj.propostas.get(cod)?.values() ?? []) {
		for (const [campo, l] of porC) {
			if (!out.has(campo)) out.set(campo, new Map());
			const m = out.get(campo)!;
			for (const c of new Set(l.map((x) => x.codigo))) m.set(c, (m.get(c) ?? 0) + 1);
		}
	}
	return out;
}

const PALETA = ["#e15759", "#4e79a7", "#59a14f", "#f28e2b", "#b07aa1", "#76b7b2", "#edc948", "#ff9da7", "#9c755f", "#bab0ac"];

/** Cor de cada código: a do livro, senão uma cor por código de topo com variação de luminosidade. */
export function coresDoLivro(livro: Livro | undefined): Map<string, string> {
	const m = new Map<string, string>();
	if (!livro) return m;
	const topos = livro.ordem.filter((c) => !livro.codigos.get(c)!.pai);
	for (const c of livro.ordem) {
		const def = livro.codigos.get(c)!;
		if (def.cor) {
			m.set(c, def.cor);
			continue;
		}
		const t = topo(livro, c);
		const base = livro.codigos.get(t)?.cor ?? PALETA[Math.max(0, topos.indexOf(t)) % PALETA.length];
		const irmaos = livro.ordem.filter((x) => topo(livro, x) === t);
		const k = irmaos.indexOf(c);
		m.set(c, k <= 0 ? base : ajustar(base, ((k % 5) - 2) * 0.12));
	}
	return m;
}

function ajustar(hex: string, f: number): string {
	const n = parseInt(hex.slice(1), 16);
	const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f)))));
	return "#" + ch.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** Posição para inserir um código novo no livro: depois do último descendente do pai (ou no fim). */
export function inserirNoLivro(livro: Livro, novo: Codigo): Codigo[] {
	const lista = livro.ordem.map((c) => ({ ...livro.codigos.get(c)! }));
	if (!novo.pai) return [...lista, novo];
	let pos = -1;
	lista.forEach((c, i) => {
		let p: string = c.codigo;
		while (p) {
			if (p === novo.pai) {
				pos = i;
				break;
			}
			p = livro.codigos.get(p)?.pai ?? "";
		}
	});
	lista.splice(pos + 1, 0, novo);
	return lista;
}

/** Texto escrito pelo investigador → pedaço de código admissível numa tabela. */
const limparNome = (s: string) => s.replace(/[|;:\r\n]+/g, " ").replace(/\s+/g, " ").trim();

/** Identificador para um código novo: segue a numeração do livro (B → B4), ou usa o caminho «PAI:nome». */
function idNovo(ids: Map<string, string>, pai: string, nome: string): string {
	const numerado = [...ids].some(([c, p]) => p && c.startsWith(p) && /^\.?\d+$/.test(c.slice(p.length)));
	let id = "";
	if (numerado && pai) {
		const filhos = [...ids].filter(([c, p]) => p === pai && c.startsWith(pai) && /^\.?\d+$/.test(c.slice(pai.length))).map(([c]) => c.slice(pai.length));
		const sep = filhos.length ? (filhos[0].startsWith(".") ? "." : "") : /\d$/.test(pai) ? "." : "";
		id = pai + sep + (Math.max(0, ...filhos.map((f) => Number(f.replace(".", "")))) + 1);
	} else if (numerado) {
		const topos = [...ids].filter(([, p]) => !p).map(([c]) => c);
		if (topos.every((c) => /^[A-Z]$/.test(c))) {
			const n = Math.max(...topos.map((c) => c.charCodeAt(0))) + 1;
			if (n <= 90) id = String.fromCharCode(n);
		}
	}
	if (!id) id = pai ? `${pai}:${nome}` : nome;
	let livre = id;
	for (let i = 2; ids.has(livre); i++) livre = `${id} ${i}`;
	return livre;
}

/**
 * Códigos a criar para o que se escreveu: «Nome», ou «PAI:Nome» para um subcódigo. Os pais que já
 * existem reconhecem-se pelo código ou pelo nome; os que faltam criam-se. Vazio se o código já existe.
 */
export function codigoNovo(livro: Livro, escrito: string): Codigo[] {
	const novos: Codigo[] = [];
	const ids = new Map(livro.ordem.map((c) => [c, livro.codigos.get(c)!.pai]));
	let pai = "";
	const partes = escrito.split(":").map(limparNome).filter((x) => x);
	partes.forEach((parte, i) => {
		const n = norm(parte);
		const serve = (c: Codigo) => c.codigo === parte || c.codigo === `${pai}:${parte}` || (!!n && norm(c.nome) === n);
		const ha = livro.ordem.map((k) => livro.codigos.get(k)!).find((c) => c.pai === pai && serve(c)) ?? (i === 0 && partes.length > 1 ? livro.codigos.get(parte) : undefined);
		if (ha) {
			pai = ha.codigo;
			return;
		}
		const codigo = idNovo(ids, pai, parte);
		ids.set(codigo, pai);
		novos.push({ codigo, nome: parte, pai, descricao: "" });
		pai = codigo;
	});
	return novos;
}

/** Relevância de um código para o que se escreveu na pesquisa (0 = não corresponde). */
export function relevancia(livro: Livro, c: Codigo, procura: string): number {
	const q = norm(procura);
	if (!q) return 1;
	const id = norm(c.codigo);
	const nome = norm(c.nome);
	if (id === q) return 100;
	if (nome === q) return 95;
	if (id.startsWith(q)) return 80;
	if (nome.startsWith(q)) return 70;
	if (("_" + nome).includes("_" + q)) return 60;
	const cadeia = [c.codigo, ...ascendentes(livro, c.codigo)].reverse();
	const nomes = norm(cadeia.map((k) => livro.codigos.get(k)?.nome ?? "").join(" "));
	if (norm(caminhoDe(livro, c.codigo)).includes(q) || nomes.includes(q)) return 40;
	const tudo = `${id}_${nomes}_${norm(c.descricao)}`;
	return q.split("_").every((p) => tudo.includes(p)) ? 20 : 0;
}

/** Número da linha do ficheiro em que cai uma posição do corpo de um documento. */
export function linhaNoFicheiro(r: Registo, pos: number): number {
	return (r.linhasMeta ?? 0) + r.texto!.slice(0, pos).split("\n").length;
}

/** As passagens codificadas de um documento, uma por registo; os códigos da mesma passagem ficam juntos. */
function passagensDe(proj: Projeto, cod: string, r: Registo): Registo[] {
	const cTexto = proj.esquema.campos.find((c) => c.papel === "texto");
	const por = new Map<string, Registo>();
	for (const s of segmentosDe(proj, cod, r.id, r.texto!)) {
		const k = s.perdido ? `?${s.citacao}` : `${s.ini}-${s.fim}`;
		if (!por.has(k)) {
			const n: Registo = { ...r, linha: s.perdido ? 1 : linhaNoFicheiro(r, s.ini), v: { ...r.v }, cods: {} };
			delete n.texto;
			if (!s.perdido) n.passagem = [s.ini, s.fim];
			if (cTexto) n.v[cTexto.id] = s.citacao || "(documento inteiro)";
			por.set(k, n);
		}
		const n = por.get(k)!;
		const l = (n.cods[s.campo] ??= []);
		if (!l.includes(s.codigo)) l.push(s.codigo);
		n.v[s.campo] = l.join("; ");
	}
	return [...por.values()].sort((a, b) => (a.passagem?.[0] ?? -1) - (b.passagem?.[0] ?? -1));
}

/**
 * O projecto visto por um codificador: só as unidades que ele codificou, com os códigos dele em vez dos
 * das tabelas. Serve as vistas de registos, gráficos e matrizes. O projecto original não muda.
 */
export function comCodigosDe(proj: Projeto, cod: string): Projeto {
	const campos = proj.esquema.campos.filter((c) => c.tipo === "codigo" && !c.colunas.length);
	const registos: Registo[] = [];
	for (const r of proj.registos) {
		if (!proj.propostas.get(cod)?.get(r.id)?.size) continue;
		if (r.texto !== undefined) {
			registos.push(...passagensDe(proj, cod, r));
			continue;
		}
		const n = { ...r, v: { ...r.v }, cods: { ...r.cods } };
		for (const c of campos) {
			const cs = codigosDe(proj, cod, r.id, c.id) ?? [];
			n.v[c.id] = cs.join("; ");
			if (cs.length) n.cods[c.id] = cs;
			else delete n.cods[c.id];
		}
		registos.push(n);
	}
	return { ...proj, registos };
}

/** Estica ou encolhe uma passagem uma palavra: `lado` é o limite que se move e `dir` o sentido (-1 esquerda, 1 direita). */
export function moverLimite(texto: string, s: [number, number], lado: "ini" | "fim", dir: -1 | 1): [number, number] {
	const [ini, fim] = s;
	const ps = [...texto.matchAll(/\S+/g)].filter((m) => /[\p{L}\p{N}]/u.test(m[0])).map((m) => (lado === "ini" ? m.index! : m.index! + m[0].length));
	const x = lado === "ini" ? ini : fim;
	const y = dir < 0 ? ps.filter((p) => p < x).pop() : ps.find((p) => p > x);
	if (y === undefined) return s;
	const n: [number, number] = lado === "ini" ? [y, fim] : [ini, y];
	return n[1] > n[0] ? n : s;
}
