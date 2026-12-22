// Núcleo do UniQDA: lê o esquema de um projecto, os livros de códigos e as tabelas de dados, valida-os
// e calcula as facetas. Não depende do Obsidian, para correr igual no plugin, nos testes e na
// linha de comandos que os agentes usam.

import { parse as lerYaml, parseDocument } from "yaml";

// ---------- tipos ----------

export const TIPOS = ["texto", "numero", "data", "codigo", "enum", "ligacao", "relacao"] as const;
export type Tipo = (typeof TIPOS)[number];

export const PAPEIS = ["codigo", "tempo", "peso", "caso", "relacao", "fonte", "texto", "atributo"] as const;
export type Papel = (typeof PAPEIS)[number];

export type Resolucao = "ano" | "decada" | "seculo";

export interface Campo {
	id: string;
	nome: string;
	tipo: Tipo;
	papel: Papel;
	/** Identificador do livro de códigos (ficheiro `_codigos/<livro>.md`), para o tipo `codigo`. */
	livro?: string;
	/** Valores admitidos, para o tipo `enum`. */
	valores?: string[];
	multiplo: boolean;
	obrigatorio: boolean;
	/** Cabeçalhos aceites, além do id e do nome. */
	alias: string[];
	/** Cabeçalhos em sequência, do mais geral ao mais específico (`Tipo`, `Subtipo`). Vale o último preenchido. */
	colunas: string[];
}

export interface Esquema {
	nome: string;
	/** Pasta das tabelas de dados, relativa à pasta do projecto. */
	dados: string;
	recursivo: boolean;
	/** Expressão regular aplicada ao nome do ficheiro, sem a extensão. */
	ficheiros: RegExp | null;
	tempoResolucao: Resolucao;
	campos: Campo[];
	descricao: string;
}

export type Gravidade = "erro" | "aviso";

export interface Problema {
	gravidade: Gravidade;
	/** Ficheiro de onde vem o problema, relativo à raiz dos ficheiros. */
	ficheiro: string;
	linha?: number;
	campo?: string;
	mensagem: string;
}

export interface Codigo {
	codigo: string;
	nome: string;
	pai: string;
	descricao: string;
}

export interface Livro {
	id: string;
	codigos: Map<string, Codigo>;
	/** Códigos pela ordem do ficheiro. */
	ordem: string[];
}

export interface Registo {
	ficheiro: string;
	linha: number;
	caso: string;
	/** Texto de cada campo, tal como está na tabela. */
	v: Record<string, string>;
	/** Valores de código, por campo (para os tipos `codigo` e `enum`). */
	cods: Record<string, string[]>;
	peso: number;
	/** Período no eixo temporal do projecto, ou `null` sem data legível. */
	periodo: string | null;
}

export interface Projeto {
	pasta: string;
	esquema: Esquema;
	livros: Map<string, Livro>;
	registos: Registo[];
	problemas: Problema[];
	/** Número de tabelas de dados lidas e de ficheiros percorridos. */
	tabelas: number;
	ficheiros: number;
}

/** Acesso aos ficheiros. O plugin implementa-o com o vault, a linha de comandos com o disco. */
export interface Ficheiros {
	ler(caminho: string): Promise<string | null>;
	/** Caminhos dos ficheiros `.md` de uma pasta. */
	listar(pasta: string, recursivo: boolean): Promise<string[]>;
}

// ---------- utilitários ----------

/** Remove o BOM (U+FEFF) do início de um ficheiro lido como UTF-8. */
export function semBom(s: string): string {
	return s && s.charCodeAt(0) === 0xfeff ? s.slice(1) : s;
}

export function norm(s: string): string {
	return (s ?? "")
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "_")
		.replace(/^_+|_+$/g, "");
}

export function junta(base: string, rel: string): string {
	const partes = (base ? base.split("/") : []).concat(rel.split("/"));
	const out: string[] = [];
	for (const p of partes) {
		if (!p || p === ".") continue;
		if (p === "..") out.pop();
		else out.push(p);
	}
	return out.join("/");
}

export function nomeBase(caminho: string): string {
	const f = caminho.split("/").pop() ?? caminho;
	return f.replace(/\.md$/i, "");
}

const VAZIOS = new Set(["", "—", "–", "-", "?", "s.d.", "n/d"]);
const vazio = (s: string): boolean => VAZIOS.has((s ?? "").trim());

/** Tira o realce `código` e o negrito de um valor de tabela. */
function limpa(s: string): string {
	return (s ?? "").trim().replace(/^`+|`+$/g, "").replace(/^\*\*|\*\*$/g, "").trim();
}

// ---------- tabelas Markdown ----------

export interface TabelaMd {
	cab: string[];
	linhas: { n: number; celulas: string[] }[];
	/** Número (1-based) da linha do cabeçalho. */
	inicio: number;
}

function celulas(linha: string): string[] {
	let s = linha.trim();
	if (s.startsWith("|")) s = s.slice(1);
	if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
	// um | dentro de [[ligação|texto]] não separa células
	s = s.replace(/\[\[[^\]]*\]\]/g, (m) => m.replace(/\|/g, "\u0001"));
	return s.split(/(?<!\\)\|/).map((c) => c.replace(/\u0001/g, "|").replace(/\\\|/g, "|").trim());
}

const ehSeparador = (l: string): boolean => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes("-");

export function lerTabelasMd(texto: string): TabelaMd[] {
	const L = semBom(texto).split(/\r?\n/);
	const out: TabelaMd[] = [];
	let i = 0;
	while (i < L.length) {
		if (L[i].trim().startsWith("|") && i + 1 < L.length && ehSeparador(L[i + 1])) {
			const t: TabelaMd = { cab: celulas(L[i]), linhas: [], inicio: i + 1 };
			let j = i + 2;
			while (j < L.length && L[j].trim().startsWith("|")) {
				t.linhas.push({ n: j + 1, celulas: celulas(L[j]) });
				j++;
			}
			out.push(t);
			i = j;
		} else i++;
	}
	return out;
}

// ---------- esquema ----------

export function extrairFrontmatter(texto: string): string | null {
	const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(semBom(texto));
	return m ? m[1] : null;
}

const lista = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)) : v === undefined || v === null || v === "" ? [] : [String(v)]);

export function lerEsquema(texto: string, ficheiro: string): { esquema: Esquema | null; problemas: Problema[] } {
	const problemas: Problema[] = [];
	const erro = (mensagem: string, campo?: string) => problemas.push({ gravidade: "erro", ficheiro, campo, mensagem });
	const aviso = (mensagem: string, campo?: string) => problemas.push({ gravidade: "aviso", ficheiro, campo, mensagem });

	const fm = extrairFrontmatter(texto);
	if (fm === null) {
		erro("O `_projecto.md` não tem frontmatter YAML entre linhas `---`.");
		return { esquema: null, problemas };
	}
	let y: Record<string, unknown>;
	try {
		y = (lerYaml(fm) ?? {}) as Record<string, unknown>;
	} catch (e) {
		erro(`O YAML do frontmatter não é válido: ${(e as Error).message.split("\n")[0]}`);
		return { esquema: null, problemas };
	}

	if (y["uniqda"] === undefined) aviso("Falta `uniqda: 1` (versão do formato) no frontmatter.");
	const nome = String(y["nome"] ?? "").trim();
	if (!nome) erro("Falta `nome` no frontmatter.");

	let ficheiros: RegExp | null = null;
	if (y["ficheiros"]) {
		try {
			ficheiros = new RegExp(String(y["ficheiros"]));
		} catch {
			erro(`\`ficheiros\` não é uma expressão regular válida: ${String(y["ficheiros"])}`);
		}
	}
	const res = String(y["tempo_resolucao"] ?? "decada") as Resolucao;
	if (!["ano", "decada", "seculo"].includes(res)) erro(`\`tempo_resolucao\` tem de ser ano, decada ou seculo (está «${res}»).`);

	const campos: Campo[] = [];
	const brutos = Array.isArray(y["campos"]) ? (y["campos"] as Record<string, unknown>[]) : [];
	if (!brutos.length) erro("`campos` tem de ser uma lista com pelo menos um campo.");
	const ids = new Set<string>();
	for (const b of brutos) {
		const id = String(b?.["id"] ?? "").trim();
		if (!id) {
			erro("Há um campo sem `id`.");
			continue;
		}
		if (!/^[a-z][a-z0-9_]*$/.test(id)) erro(`O id «${id}» deve ter só minúsculas, dígitos e _ (começa por letra).`, id);
		if (ids.has(id)) erro(`O id «${id}» está repetido.`, id);
		ids.add(id);
		const tipo = String(b["tipo"] ?? "texto") as Tipo;
		if (!(TIPOS as readonly string[]).includes(tipo)) erro(`Tipo «${tipo}» desconhecido (admitidos: ${TIPOS.join(", ")}).`, id);
		const papelPadrao: Papel = tipo === "codigo" || tipo === "enum" ? "codigo" : tipo === "data" ? "tempo" : tipo === "numero" ? "peso" : tipo === "relacao" ? "relacao" : tipo === "ligacao" ? "fonte" : "texto";
		const papel = String(b["papel"] ?? papelPadrao) as Papel;
		if (!(PAPEIS as readonly string[]).includes(papel)) erro(`Papel «${papel}» desconhecido (admitidos: ${PAPEIS.join(", ")}).`, id);
		const c: Campo = {
			id,
			nome: String(b["nome"] ?? id),
			tipo,
			papel,
			livro: b["livro"] ? String(b["livro"]) : undefined,
			valores: b["valores"] ? lista(b["valores"]) : undefined,
			multiplo: b["multiplo"] === true,
			obrigatorio: b["obrigatorio"] === true,
			alias: lista(b["alias"]),
			colunas: lista(b["colunas"]),
		};
		if (tipo === "codigo" && !c.livro) erro("Um campo `codigo` precisa de `livro` (nome do ficheiro em `_codigos/`).", id);
		if (tipo === "enum" && !(c.valores && c.valores.length)) erro("Um campo `enum` precisa de `valores`.", id);
		if (papel === "codigo" && tipo !== "codigo" && tipo !== "enum") erro(`O papel «codigo» exige o tipo codigo ou enum (o campo é ${tipo}).`, id);
		if (papel === "tempo" && tipo !== "data") erro(`O papel «tempo» exige o tipo data (o campo é ${tipo}).`, id);
		if (papel === "peso" && tipo !== "numero") erro(`O papel «peso» exige o tipo numero (o campo é ${tipo}).`, id);
		if (papel === "relacao" && tipo !== "relacao") erro(`O papel «relacao» exige o tipo relacao (o campo é ${tipo}).`, id);
		campos.push(c);
	}
	for (const p of ["tempo", "peso", "caso"] as Papel[]) {
		if (campos.filter((c) => c.papel === p).length > 1) erro(`Só um campo pode ter o papel «${p}».`);
	}
	if (!campos.some((c) => c.papel === "caso")) aviso("Nenhum campo tem o papel `caso`: cada ficheiro de dados conta como um caso (o nome do ficheiro).");

	if (problemas.some((p) => p.gravidade === "erro")) return { esquema: null, problemas };
	return {
		esquema: {
			nome,
			dados: String(y["dados"] ?? "dados"),
			recursivo: y["recursivo"] === true,
			ficheiros,
			tempoResolucao: res,
			campos,
			descricao: String(y["descricao"] ?? ""),
		},
		problemas,
	};
}

// ---------- livros de códigos ----------

export function lerLivro(id: string, texto: string, ficheiro: string, problemas: Problema[]): Livro {
	const livro: Livro = { id, codigos: new Map(), ordem: [] };
	const erro = (mensagem: string, linha?: number) => problemas.push({ gravidade: "erro", ficheiro, linha, campo: id, mensagem });
	const tabelas = lerTabelasMd(texto);
	const t = tabelas.find((x) => x.cab.map(norm).includes("codigo"));
	if (!t) {
		erro("O livro de códigos não tem uma tabela com a coluna «Código».");
		return livro;
	}
	const col = (n: string) => t.cab.map(norm).indexOf(n);
	const ic = col("codigo");
	const inome = col("nome");
	const ipai = col("pai");
	const idesc = col("descricao");
	for (const l of t.linhas) {
		const codigo = limpa(l.celulas[ic] ?? "");
		if (!codigo) continue;
		if (livro.codigos.has(codigo)) {
			erro(`O código «${codigo}» está repetido.`, l.n);
			continue;
		}
		const pai = ipai >= 0 ? limpa(l.celulas[ipai] ?? "") : "";
		livro.codigos.set(codigo, {
			codigo,
			nome: inome >= 0 ? (l.celulas[inome] ?? "").trim() : "",
			pai: vazio(pai) ? "" : pai,
			descricao: idesc >= 0 ? (l.celulas[idesc] ?? "").trim() : "",
		});
		livro.ordem.push(codigo);
	}
	for (const c of livro.codigos.values()) {
		if (c.pai && !livro.codigos.has(c.pai)) erro(`O pai «${c.pai}» de «${c.codigo}» não existe no livro.`);
	}
	for (const c of livro.codigos.values()) {
		const visto = new Set<string>([c.codigo]);
		let p = c.pai;
		while (p && livro.codigos.has(p)) {
			if (visto.has(p)) {
				erro(`O código «${c.codigo}» faz parte de um ciclo de pais.`);
				c.pai = "";
				break;
			}
			visto.add(p);
			p = livro.codigos.get(p)!.pai;
		}
	}
	return livro;
}

export function ascendentes(livro: Livro | undefined, codigo: string): string[] {
	const out: string[] = [];
	let p = livro?.codigos.get(codigo)?.pai ?? "";
	while (p && livro && livro.codigos.has(p) && !out.includes(p)) {
		out.push(p);
		p = livro.codigos.get(p)!.pai;
	}
	return out;
}

// ---------- tempo ----------

export function periodoDe(texto: string, res: Resolucao): string | null {
	const m = /(?:^|[^0-9])(1[0-9]{3}|20[0-9]{2})(?![0-9])/.exec(texto ?? "");
	if (!m) return null;
	const ano = Number(m[1]);
	if (res === "ano") return String(ano);
	if (res === "decada") return `${Math.floor(ano / 10) * 10}s`;
	return `séc. ${romano(Math.floor((ano - 1) / 100) + 1)}`;
}

function romano(n: number): string {
	const t: [number, string][] = [[10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
	let s = "";
	for (const [v, r] of t) while (n >= v) { s += r; n -= v; }
	return s;
}

/** Períodos de um eixo, do primeiro ao último, sem saltos (as lacunas ficam visíveis). */
export function eixoPeriodos(regs: Registo[], res: Resolucao): string[] {
	const ps = regs.map((r) => r.periodo).filter((p): p is string => !!p);
	if (!ps.length) return [];
	if (res === "seculo") return [...new Set(ps)].sort((a, b) => a.localeCompare(b, "pt", { numeric: true }));
	const n = (p: string) => parseInt(p, 10);
	const passo = res === "ano" ? 1 : 10;
	const min = Math.min(...ps.map(n));
	const max = Math.max(...ps.map(n));
	const out: string[] = [];
	for (let a = min; a <= max; a += passo) out.push(res === "ano" ? String(a) : `${a}s`);
	return out;
}

// ---------- carregar o projecto ----------

export async function carregarProjeto(fs: Ficheiros, pasta: string): Promise<Projeto> {
	const fProj = junta(pasta, "_projecto.md");
	const problemas: Problema[] = [];
	const texto = await fs.ler(fProj);
	const vazioP = (esquema: Esquema): Projeto => ({ pasta, esquema, livros: new Map(), registos: [], problemas, tabelas: 0, ficheiros: 0 });
	const esqVazio: Esquema = { nome: pasta, dados: "dados", recursivo: false, ficheiros: null, tempoResolucao: "decada", campos: [], descricao: "" };
	if (texto === null) {
		problemas.push({ gravidade: "erro", ficheiro: fProj, mensagem: "Não existe `_projecto.md` nesta pasta." });
		return vazioP(esqVazio);
	}
	const { esquema, problemas: pe } = lerEsquema(texto, fProj);
	problemas.push(...pe);
	if (!esquema) return vazioP(esqVazio);

	const proj: Projeto = { pasta, esquema, livros: new Map(), registos: [], problemas, tabelas: 0, ficheiros: 0 };

	// livros
	for (const c of esquema.campos) {
		if (c.tipo !== "codigo" || !c.livro || proj.livros.has(c.livro)) continue;
		const f = junta(pasta, `_codigos/${c.livro}.md`);
		const t = await fs.ler(f);
		if (t === null) {
			problemas.push({ gravidade: "erro", ficheiro: f, campo: c.id, mensagem: `Falta o livro de códigos «${c.livro}» (ficheiro \`_codigos/${c.livro}.md\`).` });
			continue;
		}
		proj.livros.set(c.livro, lerLivro(c.livro, t, f, problemas));
	}

	// cabeçalhos → campos
	const porCabecalho = new Map<string, { campo: Campo; ordem: number }>();
	for (const c of esquema.campos) {
		if (c.colunas.length) c.colunas.forEach((h, i) => porCabecalho.set(norm(h), { campo: c, ordem: i }));
		else for (const h of [c.id, c.nome, ...c.alias]) porCabecalho.set(norm(h), { campo: c, ordem: 0 });
	}
	const obrigatorios = esquema.campos.filter((c) => c.obrigatorio);

	const dados = junta(pasta, esquema.dados);
	const todos = (await fs.listar(dados, esquema.recursivo)).sort((a, b) => a.localeCompare(b, "pt"));
	for (const f of todos) {
		const nb = nomeBase(f);
		if (nb.startsWith("_")) continue;
		if (esquema.ficheiros && !esquema.ficheiros.test(nb)) continue;
		const t = await fs.ler(f);
		if (t === null) continue;
		proj.ficheiros++;
		for (const tab of lerTabelasMd(t)) {
			const mapa = tab.cab.map((h) => porCabecalho.get(norm(h)));
			const presentes = new Set(mapa.filter((m) => m).map((m) => m!.campo.id));
			const reconhecida = obrigatorios.length ? obrigatorios.every((c) => presentes.has(c.id)) : presentes.size >= 2;
			if (!reconhecida) continue;
			proj.tabelas++;
			for (const [i, m] of mapa.entries()) {
				if (!m && tab.cab[i]) problemas.push({ gravidade: "aviso", ficheiro: f, linha: tab.inicio, mensagem: `A coluna «${tab.cab[i]}» não corresponde a nenhum campo e foi ignorada.` });
			}
			for (const l of tab.linhas) lerLinha(proj, f, nb, tab, mapa, l);
		}
	}
	validarProjeto(proj);
	return proj;
}

function lerLinha(proj: Projeto, f: string, nb: string, tab: TabelaMd, mapa: ({ campo: Campo; ordem: number } | undefined)[], l: { n: number; celulas: string[] }): void {
	const { esquema, problemas } = proj;
	const v: Record<string, string> = {};
	const sequencia: Record<string, string[]> = {};
	for (const [i, m] of mapa.entries()) {
		if (!m) continue;
		const cel = l.celulas[i] ?? "";
		if (m.campo.colunas.length) {
			(sequencia[m.campo.id] ??= [])[m.ordem] = cel;
		} else v[m.campo.id] = cel;
	}
	for (const [id, seq] of Object.entries(sequencia)) {
		let ultimo = "";
		for (const s of seq) if (s !== undefined && !vazio(s)) ultimo = limpa(s);
		v[id] = ultimo;
	}
	if (l.celulas.length !== tab.cab.length) {
		problemas.push({ gravidade: "erro", ficheiro: f, linha: l.n, mensagem: `A linha tem ${l.celulas.length} células e o cabeçalho tem ${tab.cab.length}.` });
	}
	const cods: Record<string, string[]> = {};
	let peso = 1;
	let periodo: string | null = null;
	let caso = nb;
	for (const c of esquema.campos) {
		const bruto = v[c.id] ?? "";
		const val = limpa(bruto);
		if (c.obrigatorio && vazio(val)) problemas.push({ gravidade: "erro", ficheiro: f, linha: l.n, campo: c.id, mensagem: `O campo obrigatório «${c.nome}» está vazio.` });
		if (vazio(val)) continue;
		if (c.papel === "caso") caso = val;
		if (c.tipo === "codigo" || c.tipo === "enum") {
			const vs = (c.multiplo ? val.split(/\s*;\s*/) : [val]).map(limpa).filter((x) => !vazio(x));
			cods[c.id] = vs;
			if (c.tipo === "enum") {
				for (const x of vs) if (!(c.valores ?? []).includes(x)) problemas.push({ gravidade: "erro", ficheiro: f, linha: l.n, campo: c.id, mensagem: `«${x}» não é um valor admitido em «${c.nome}» (${(c.valores ?? []).join(", ")}).` });
			} else {
				const livro = c.livro ? proj.livros.get(c.livro) : undefined;
				if (livro) for (const x of vs) if (!livro.codigos.has(x)) problemas.push({ gravidade: "erro", ficheiro: f, linha: l.n, campo: c.id, mensagem: `O código «${x}» não existe no livro «${c.livro}».` });
			}
		} else if (c.tipo === "numero") {
			const n = Number(val.replace(",", "."));
			if (Number.isNaN(n)) problemas.push({ gravidade: "erro", ficheiro: f, linha: l.n, campo: c.id, mensagem: `«${val}» não é um número.` });
			else if (c.papel === "peso") peso = n;
		} else if (c.tipo === "data") {
			const p = periodoDe(val, esquema.tempoResolucao);
			if (p === null) problemas.push({ gravidade: "aviso", ficheiro: f, linha: l.n, campo: c.id, mensagem: `Não há um ano legível em «${val}»; o registo fica fora do eixo temporal.` });
			else if (c.papel === "tempo") periodo = p;
		} else if (c.tipo === "relacao") {
			for (const parte of val.split(/\s*;\s*/)) {
				if (!/^[^:\s][^:]*:[^:\s][^:]*$/.test(parte.trim())) problemas.push({ gravidade: "erro", ficheiro: f, linha: l.n, campo: c.id, mensagem: `A relação «${parte}» deve ter a forma CASO:natureza.` });
			}
		}
	}
	proj.registos.push({ ficheiro: f, linha: l.n, caso, v: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, vazio(limpa(x)) ? "" : x.trim()])), cods, peso, periodo });
}

function validarProjeto(proj: Projeto): void {
	const casos = new Set(proj.registos.map((r) => r.caso));
	for (const c of proj.esquema.campos) {
		if (c.tipo !== "relacao") continue;
		const vistos = new Set<string>();
		for (const r of proj.registos) {
			for (const p of (r.v[c.id] ?? "").split(/\s*;\s*/)) {
				const i = p.indexOf(":");
				if (i < 1) continue;
				const alvo = p.slice(0, i).trim();
				if (!casos.has(alvo) && !vistos.has(alvo)) {
					vistos.add(alvo);
					proj.problemas.push({ gravidade: "aviso", ficheiro: r.ficheiro, linha: r.linha, campo: c.id, mensagem: `A relação nomeia «${alvo}», que não é um caso do projecto (pode ser uma entidade externa).` });
				}
			}
		}
	}
	if (!proj.tabelas) proj.problemas.push({ gravidade: "aviso", ficheiro: junta(proj.pasta, proj.esquema.dados), mensagem: "Nenhuma tabela de dados reconhecida. Confirma `dados`, `ficheiros` e os cabeçalhos." });
}

// ---------- facetas e filtros ----------

export interface Faceta {
	id: string;
	titulo: string;
	livro?: Livro;
	/** Chaves de um registo nesta faceta (códigos próprios e ascendentes). */
	chaves: (r: Registo) => string[];
	rotulo: (c: string) => string;
	/** Ordem dos valores; por omissão, por contagem. */
	ordem?: string[];
	pai: (c: string) => string;
}

export function facetas(proj: Projeto): Faceta[] {
	const out: Faceta[] = [];
	const casos = new Set(proj.registos.map((r) => r.caso));
	if (casos.size > 1) out.push({ id: "_caso", titulo: "Casos", chaves: (r) => [r.caso], rotulo: (c) => c, pai: () => "" });
	for (const c of proj.esquema.campos) {
		if (c.papel === "codigo") {
			const livro = c.livro ? proj.livros.get(c.livro) : undefined;
			out.push({
				id: c.id,
				titulo: c.nome,
				livro,
				chaves: (r) => {
					const o: string[] = [];
					for (const x of r.cods[c.id] ?? []) {
						o.push(x);
						for (const a of ascendentes(livro, x)) if (!o.includes(a)) o.push(a);
					}
					return o;
				},
				rotulo: (x) => {
					const n = livro?.codigos.get(x)?.nome;
					return n ? `${x} ${n}` : x;
				},
				ordem: livro?.ordem ?? c.valores,
				pai: (x) => livro?.codigos.get(x)?.pai ?? "",
			});
		} else if (c.papel === "tempo") {
			const eixo = eixoPeriodos(proj.registos, proj.esquema.tempoResolucao);
			out.push({ id: c.id, titulo: c.nome, chaves: (r) => (r.periodo ? [r.periodo] : []), rotulo: (x) => x, ordem: eixo, pai: () => "" });
		} else if (c.papel === "relacao") {
			out.push({
				id: c.id,
				titulo: c.nome,
				chaves: (r) => (r.v[c.id] ?? "").split(/\s*;\s*/).filter((x) => x.includes(":")),
				rotulo: (x) => x,
				pai: () => "",
			});
		}
	}
	return out;
}

export type Seleccao = Map<string, Set<string>>;

export function pesquisaEm(proj: Projeto, r: Registo, q: string): boolean {
	if (!q) return true;
	const n = norm(q).replace(/_/g, " ");
	const alvo = proj.esquema.campos.filter((c) => c.tipo === "texto" || c.tipo === "ligacao").map((c) => r.v[c.id] ?? "").join(" ");
	return norm(alvo + " " + r.caso).replace(/_/g, " ").includes(n);
}

/** Registos que respeitam a pesquisa e todas as facetas, excepto, se indicada, uma delas. */
export function filtrar(proj: Projeto, fac: Faceta[], sel: Seleccao, pesquisa: string, excepto?: string): Registo[] {
	return proj.registos.filter((r) => {
		if (!pesquisaEm(proj, r, pesquisa)) return false;
		for (const f of fac) {
			if (f.id === excepto) continue;
			const s = sel.get(f.id);
			if (!s || !s.size) continue;
			if (!f.chaves(r).some((c) => s.has(c))) return false;
		}
		return true;
	});
}

export function contagens(regs: Registo[], f: Faceta, soma: "peso" | "linhas"): Map<string, number> {
	const m = new Map<string, number>();
	for (const r of regs) {
		const w = soma === "linhas" ? 1 : r.peso;
		for (const c of f.chaves(r)) m.set(c, (m.get(c) ?? 0) + w);
	}
	return m;
}

export function resumo(proj: Projeto): string {
	const e = proj.problemas.filter((p) => p.gravidade === "erro").length;
	const a = proj.problemas.length - e;
	const casos = new Set(proj.registos.map((r) => r.caso)).size;
	const peso = proj.registos.reduce((s, r) => s + r.peso, 0);
	return `${proj.esquema.nome}: ${proj.registos.length} registos (peso ${peso}), ${casos} casos, ${proj.tabelas} tabelas em ${proj.ficheiros} ficheiros; ${e} erros, ${a} avisos.`;
}

// ---------- escrita: editar o esquema e os livros (usado pelo editor de projecto) ----------

/** Que papéis fazem sentido para cada tipo de campo, o primeiro é o predefinido. */
export const PAPEIS_POR_TIPO: Record<Tipo, Papel[]> = {
	texto: ["texto", "caso", "atributo"],
	numero: ["peso", "atributo"],
	data: ["tempo", "atributo"],
	codigo: ["codigo", "atributo"],
	enum: ["codigo", "atributo"],
	ligacao: ["fonte", "atributo"],
	relacao: ["relacao"],
};

export interface CampoForm {
	id: string;
	nome: string;
	tipo: Tipo;
	papel: Papel;
	livro: string;
	/** Valores do tipo `enum`, separados por vírgulas. */
	valores: string;
	multiplo: boolean;
	obrigatorio: boolean;
	/** Cabeçalhos alternativos, separados por vírgulas. */
	alias: string;
	/** Cabeçalhos em sequência, separados por vírgulas. */
	colunas: string;
}

export interface ProjectoForm {
	nome: string;
	descricao: string;
	dados: string;
	recursivo: boolean;
	ficheiros: string;
	tempo_resolucao: Resolucao;
	campos: CampoForm[];
}

const partir = (s: string): string[] => s.split(",").map((x) => x.trim()).filter((x) => x);

/** Lê o `_projecto.md` para o formulário, mesmo que o esquema tenha erros. */
export function lerProjectoForm(texto: string): ProjectoForm {
	const fm = extrairFrontmatter(texto);
	let y: Record<string, unknown> = {};
	try {
		y = (fm ? lerYaml(fm) : {}) as Record<string, unknown>;
	} catch {
		y = {};
	}
	const brutos = Array.isArray(y["campos"]) ? (y["campos"] as Record<string, unknown>[]) : [];
	const campos: CampoForm[] = brutos.map((b) => {
		const tipo = (TIPOS as readonly string[]).includes(String(b["tipo"])) ? (String(b["tipo"]) as Tipo) : "texto";
		const papel = String(b["papel"] ?? PAPEIS_POR_TIPO[tipo][0]) as Papel;
		return {
			id: String(b["id"] ?? ""),
			nome: String(b["nome"] ?? b["id"] ?? ""),
			tipo,
			papel,
			livro: String(b["livro"] ?? ""),
			valores: lista(b["valores"]).join(", "),
			multiplo: b["multiplo"] === true,
			obrigatorio: b["obrigatorio"] === true,
			alias: lista(b["alias"]).join(", "),
			colunas: lista(b["colunas"]).join(", "),
		};
	});
	const res = String(y["tempo_resolucao"] ?? "decada");
	return {
		nome: String(y["nome"] ?? ""),
		descricao: String(y["descricao"] ?? ""),
		dados: String(y["dados"] ?? "dados"),
		recursivo: y["recursivo"] === true,
		ficheiros: String(y["ficheiros"] ?? ""),
		tempo_resolucao: (["ano", "decada", "seculo"].includes(res) ? res : "decada") as Resolucao,
		campos,
	};
}

function campoParaYaml(c: CampoForm): Record<string, unknown> {
	const o: Record<string, unknown> = { id: c.id.trim(), nome: c.nome.trim() || c.id.trim(), tipo: c.tipo, papel: c.papel };
	if (c.tipo === "codigo" && c.livro.trim()) o["livro"] = c.livro.trim();
	if (c.tipo === "enum") o["valores"] = partir(c.valores);
	if (c.multiplo) o["multiplo"] = true;
	if (c.obrigatorio) o["obrigatorio"] = true;
	if (partir(c.alias).length) o["alias"] = partir(c.alias);
	if (partir(c.colunas).length) o["colunas"] = partir(c.colunas);
	return o;
}

/**
 * Escreve o formulário no `_projecto.md`, mantendo o corpo do ficheiro e os comentários e as
 * chaves do frontmatter que o formulário não conhece.
 */
export function escreverProjecto(texto: string, f: ProjectoForm): string {
	texto = semBom(texto);
	const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(texto);
	const corpo = m ? m[2] : texto;
	const doc = parseDocument(m ? m[1] : "");
	if (!doc.contents) doc.contents = doc.createNode({}) as never;
	const poe = (k: string, v: unknown) => doc.set(k, doc.createNode(v));
	const tira = (k: string) => {
		if (doc.has(k)) doc.delete(k);
	};
	if (!doc.has("uniqda")) poe("uniqda", 1);
	poe("nome", f.nome.trim());
	if (f.descricao.trim()) poe("descricao", f.descricao.trim());
	else tira("descricao");
	poe("dados", f.dados.trim() || "dados");
	if (f.recursivo) poe("recursivo", true);
	else tira("recursivo");
	if (f.ficheiros.trim()) poe("ficheiros", f.ficheiros.trim());
	else tira("ficheiros");
	poe("tempo_resolucao", f.tempo_resolucao);
	poe("campos", f.campos.map(campoParaYaml));
	const fm = doc.toString({ lineWidth: 0 }).replace(/\s+$/, "");
	return `---\n${fm}\n---\n${corpo.startsWith("\n") || !corpo ? corpo : "\n" + corpo}`;
}

/** Confirma que o texto de `_projecto.md` tem um esquema válido; devolve os problemas. */
export function verificarProjecto(texto: string): Problema[] {
	return lerEsquema(texto, "_projecto.md").problemas;
}

export function livroModelo(id: string): string {
	return `# Livro de códigos: ${id}\n\n| Código | Nome | Pai | Descrição |\n|:--|:--|:--|:--|\n`;
}

const celulaMd = (s: string): string => (s ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim();

/** Substitui a tabela do livro pelo conjunto de códigos, mantendo o texto antes e depois. */
export function substituirTabelaLivro(texto: string, codigos: Codigo[]): string {
	const linhas = [
		"| Código | Nome | Pai | Descrição |",
		"|:--|:--|:--|:--|",
		...codigos.map((c) => `| ${celulaMd(c.codigo)} | ${celulaMd(c.nome)} | ${c.pai ? celulaMd(c.pai) : "—"} | ${celulaMd(c.descricao)} |`),
	];
	const tabelas = lerTabelasMd(texto);
	const t = tabelas.find((x) => x.cab.map(norm).includes("codigo"));
	const L = texto.split("\n");
	if (!t) return texto.replace(/\s*$/, "") + "\n\n" + linhas.join("\n") + "\n";
	const fim = t.linhas.length ? t.linhas[t.linhas.length - 1].n : t.inicio + 1;
	return [...L.slice(0, t.inicio - 1), ...linhas, ...L.slice(fim)].join("\n");
}

/** Número de registos que usam cada código de um livro (próprio, sem contar ascendentes). */
export function usoDosCodigos(proj: Projeto, livro: string): Map<string, number> {
	const m = new Map<string, number>();
	const ids = proj.esquema.campos.filter((c) => c.tipo === "codigo" && c.livro === livro).map((c) => c.id);
	for (const r of proj.registos) for (const id of ids) for (const x of r.cods[id] ?? []) m.set(x, (m.get(x) ?? 0) + 1);
	return m;
}
