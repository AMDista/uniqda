// Núcleo do UniQDA: lê o esquema de um projecto, os livros de códigos e as tabelas de dados, valida-os
// e calcula as facetas. Não depende do Obsidian, para correr igual no plugin, nos testes e na
// linha de comandos que os agentes usam.

import { parse as lerYaml, parseDocument } from "yaml";

// ---------- tipos ----------

export const TIPOS = ["texto", "numero", "data", "codigo", "enum", "ligacao", "relacao"] as const;
export type Tipo = (typeof TIPOS)[number];

export const PAPEIS = ["codigo", "tempo", "peso", "caso", "relacao", "fonte", "texto", "atributo", "id"] as const;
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
	/** Número mínimo e máximo de códigos no campo (tipo `codigo`). */
	min?: number;
	max?: number;
	/** Para cada código de topo do livro, [mín, máx] de códigos desse ramo. */
	ramos?: Record<string, [number, number]>;
}

export interface Codificador {
	id: string;
	nome: string;
	tipo: "modelo" | "humano";
	/**
	 * `final`: a codificação do investigador, a única que o plugin edita e que alimenta as tabelas;
	 * `decide`: propostas que entram no acordo; `pista`: propostas que só se mostram.
	 */
	papel: "decide" | "pista" | "final";
}

export interface ConfigRevisao {
	pasta: string;
	/** Fracção dos casos em acordo sorteada para confirmação. */
	confirmar: number;
	semente: number;
	/** Ficheiro opcional com o texto integral das unidades (JSONL com `id` e `texto`). */
	textoIntegral?: string;
}

/** Nota (ou pasta de notas) do vault que se codifica por inteiro. O caminho é relativo à raiz do vault. */
export interface DocumentoRef {
	nota?: string;
	pasta?: string;
	id?: string;
	caso?: string;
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
	codificadores: Codificador[];
	revisao: ConfigRevisao | null;
	/** Só os códigos sem filhos se aplicam (por omissão). `so_folhas: false` admite também os que têm filhos. */
	soFolhas: boolean;
	documentos: DocumentoRef[];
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
	/** Cor opcional (coluna «Cor» do livro), em #rrggbb. */
	cor?: string;
	/** Células das colunas do livro que o UniQDA não conhece, por cabeçalho (conservam-se ao escrever). */
	extra?: Record<string, string>;
}

export interface Livro {
	id: string;
	codigos: Map<string, Codigo>;
	/** Códigos pela ordem do ficheiro. */
	ordem: string[];
}

export interface Registo {
	/** Identificador da unidade: campo de papel `id` ou, sem ele, `<CASO>-<NNN>` pela ordem de leitura. */
	id: string;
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
	/** Só nos documentos: o corpo da nota (sem o frontmatter) e onde ele começa no ficheiro. */
	texto?: string;
	inicioCorpo?: number;
	/** Linhas do ficheiro antes do corpo. */
	linhasMeta?: number;
	/** Passagem codificada de um documento, nas vistas de registos e gráficos. */
	passagem?: [number, number];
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
	/** Propostas de cada codificador: codificador → unidade → campo → códigos propostos. */
	propostas: Map<string, Map<string, Map<string, Proposta[]>>>;
	/** Linhas dos codificadores que não se conseguiram ligar ao projecto. Nunca se descartam: voltam ao ficheiro. */
	orfas: Map<string, LinhaProposta[]>;
	/** O que os modelos de sugestões leram até ao fim: «codificador␁unidade␁campo». */
	lidas?: Set<string>;
}

/** Onde está um segmento no texto da unidade. Só os segmentos marcados no plugin a trazem. */
export interface Ancora {
	citacao: string;
	/** Posições no texto (a segunda exclusiva). */
	ini?: number;
	fim?: number;
	/** Texto vizinho, para religar o segmento se o documento mudar. */
	antes?: string;
	depois?: string;
}

export interface Proposta extends Ancora {
	codigo: string;
	motivo: string;
	/** Células das colunas que o UniQDA não conhece, por cabeçalho. */
	extra?: Record<string, string>;
}

/** Um modelo de sugestões que só leu parte da unidade: o que falta ler não é discordância. */
export function leituraParcial(proj: Projeto, cod: string, unidade: string, campo: string): boolean {
	return cod.startsWith("sugestoes-") && !proj.lidas?.has([cod, unidade, campo].join("\u0001"));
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
		lerRegras(b, c, erro);
		if (tipo === "codigo" && !c.livro) erro("Um campo `codigo` precisa de `livro` (nome do ficheiro em `_codigos/`).", id);
		if (tipo === "enum" && !(c.valores && c.valores.length)) erro("Um campo `enum` precisa de `valores`.", id);
		if (papel === "codigo" && tipo !== "codigo" && tipo !== "enum") erro(`O papel «codigo» exige o tipo codigo ou enum (o campo é ${tipo}).`, id);
		if (papel === "tempo" && tipo !== "data") erro(`O papel «tempo» exige o tipo data (o campo é ${tipo}).`, id);
		if (papel === "peso" && tipo !== "numero") erro(`O papel «peso» exige o tipo numero (o campo é ${tipo}).`, id);
		if (papel === "relacao" && tipo !== "relacao") erro(`O papel «relacao» exige o tipo relacao (o campo é ${tipo}).`, id);
		if (papel === "id" && tipo !== "texto") erro(`O papel «id» exige o tipo texto (o campo é ${tipo}).`, id);
		campos.push(c);
	}
	for (const p of ["tempo", "peso", "caso", "id"] as Papel[]) {
		if (campos.filter((c) => c.papel === p).length > 1) erro(`Só um campo pode ter o papel «${p}».`);
	}
	if (!campos.some((c) => c.papel === "caso")) aviso("Nenhum campo tem o papel `caso`: cada ficheiro de dados conta como um caso (o nome do ficheiro).");

	const codificadores = lerCodificadores(y["codificadores"], erro);
	const revisao = lerRevisao(y["revisao"], erro);
	const documentos = lerDocumentos(y["documentos"], erro);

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
			codificadores,
			revisao,
			soFolhas: y["so_folhas"] !== false,
			documentos,
		},
		problemas,
	};
}

const inteiro = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

function lerRegras(b: Record<string, unknown>, c: Campo, erro: (m: string, campo?: string) => void): void {
	for (const k of ["min", "max"] as const) {
		if (b[k] === undefined || b[k] === null) continue;
		const n = inteiro(b[k]);
		if (n === null) erro(`\`${k}\` tem de ser um inteiro não negativo.`, c.id);
		else c[k] = n;
	}
	if ((b["min"] !== undefined || b["max"] !== undefined || b["ramos"] !== undefined) && c.tipo !== "codigo") erro("`min`, `max` e `ramos` só se aplicam a campos de tipo codigo.", c.id);
	if (c.min !== undefined && c.max !== undefined && c.min > c.max) erro(`\`min\` (${c.min}) é maior do que \`max\` (${c.max}).`, c.id);
	if (c.max === 1 && c.multiplo) erro("Com `max: 1` o campo não pode ser `multiplo`.", c.id);
	if (c.max !== undefined && c.max > 1 && !c.multiplo) erro(`Com \`max: ${c.max}\` o campo tem de ser \`multiplo: true\`.`, c.id);
	const r = b["ramos"];
	if (r === undefined || r === null) return;
	if (typeof r !== "object" || Array.isArray(r)) {
		erro("`ramos` tem de ser um mapa `{RAMO: [mín, máx]}`.", c.id);
		return;
	}
	c.ramos = {};
	for (const [k, v] of Object.entries(r as Record<string, unknown>)) {
		const a = Array.isArray(v) && v.length === 2 ? [inteiro(v[0]), inteiro(v[1])] : null;
		if (!a || a[0] === null || a[1] === null || a[0] > a[1]) erro(`\`ramos.${k}\` tem de ser [mín, máx] com inteiros e mín ≤ máx.`, c.id);
		else c.ramos[k] = [a[0], a[1]];
	}
}

function lerDocumentos(v: unknown, erro: (m: string) => void): DocumentoRef[] {
	if (v === undefined || v === null) return [];
	if (!Array.isArray(v)) {
		erro("`documentos` tem de ser uma lista de `{nota: caminho}` ou `{pasta: caminho}`.");
		return [];
	}
	const out: DocumentoRef[] = [];
	for (const b of v as unknown[]) {
		const o = (typeof b === "string" ? { nota: b } : b && typeof b === "object" ? b : {}) as Record<string, unknown>;
		const d: DocumentoRef = {};
		for (const k of ["nota", "pasta", "id", "caso"] as const) if (o[k] !== undefined && o[k] !== null && String(o[k]).trim()) d[k] = String(o[k]).trim();
		if (!d.nota === !d.pasta) erro("Cada documento precisa de `nota` ou de `pasta` (só uma delas).");
		else if (d.id?.includes("|")) erro(`O id de documento «${d.id}» não pode ter |.`);
		else out.push(d);
	}
	return out;
}

/** Separa o corpo de uma nota do frontmatter. As mudanças de linha ficam todas como no editor do Obsidian. */
export function corpoDaNota(bruto: string): { corpo: string; inicio: number; linhas: number; meta: Record<string, unknown> } {
	const t = semBom(bruto).replace(/\r\n/g, "\n");
	const m = /^---\n(?:([\s\S]*?)\n)?---[ \t]*(?:\n|$)/.exec(t);
	let meta: Record<string, unknown> = {};
	try {
		const y = m?.[1] ? lerYaml(m[1]) : null;
		if (y && typeof y === "object" && !Array.isArray(y)) meta = y as Record<string, unknown>;
	} catch {
		/* propriedades ilegíveis: o documento codifica-se na mesma */
	}
	const inicio = m ? m[0].length : 0;
	return { corpo: t.slice(inicio), inicio, linhas: t.slice(0, inicio).split("\n").length - 1, meta };
}

async function lerNotas(proj: Projeto, fs: Ficheiros): Promise<void> {
	const { esquema, problemas } = proj;
	const fProj = junta(proj.pasta, "_projecto.md");
	const refs: DocumentoRef[] = [];
	for (const d of esquema.documentos) {
		if (d.nota) {
			refs.push(d);
			continue;
		}
		const l = (await fs.listar(junta("", d.pasta!), true)).filter((f) => !nomeBase(f).startsWith("_") && !f.startsWith(proj.pasta + "/_")).sort((a, b) => a.localeCompare(b, "pt"));
		if (!l.length) problemas.push({ gravidade: "aviso", ficheiro: fProj, mensagem: `A pasta de documentos «${d.pasta}» não tem notas.` });
		for (const nota of l) refs.push({ nota, caso: d.caso });
	}
	const vistas = new Set<string>();
	const cCaso = esquema.campos.find((c) => c.papel === "caso");
	const cTempo = esquema.campos.find((c) => c.papel === "tempo");
	// uma nota declarada à parte vale mais do que a mesma nota lida através da pasta
	for (const d of [...refs.filter((x) => x.id), ...refs.filter((x) => !x.id)]) {
		const caminho = junta("", d.nota!);
		if (vistas.has(caminho)) continue;
		vistas.add(caminho);
		const bruto = await fs.ler(caminho);
		if (bruto === null) {
			problemas.push({ gravidade: "erro", ficheiro: fProj, mensagem: `O documento «${d.nota}» não existe. Se a nota mudou de sítio, corrige o caminho em \`documentos\`; as codificações estão guardadas.` });
			continue;
		}
		const { corpo, inicio, linhas, meta } = corpoDaNota(bruto);
		const porNome = new Map(Object.entries(meta).map(([k, x]) => [norm(k), Array.isArray(x) ? x.join("; ") : x === null || x === undefined ? "" : String(x)]));
		const v: Record<string, string> = {};
		for (const c of esquema.campos) {
			if (c.tipo === "codigo") continue;
			for (const h of [c.id, c.nome, ...c.alias]) if (!v[c.id] && porNome.get(norm(h))) v[c.id] = porNome.get(norm(h))!;
		}
		const caso = d.caso || (cCaso && v[cCaso.id]) || nomeBase(caminho);
		if (cCaso) v[cCaso.id] = caso;
		proj.registos.push({ id: d.id ?? nomeBase(caminho), ficheiro: caminho, linha: 1, caso, v, cods: {}, peso: 1, periodo: cTempo ? periodoDe(v[cTempo.id] ?? "", esquema.tempoResolucao) : null, texto: corpo, inicioCorpo: inicio, linhasMeta: linhas });
	}
}

function lerCodificadores(v: unknown, erro: (m: string) => void): Codificador[] {
	if (v === undefined || v === null) return [];
	if (!Array.isArray(v)) {
		erro("`codificadores` tem de ser uma lista.");
		return [];
	}
	const out: Codificador[] = [];
	for (const b of v as Record<string, unknown>[]) {
		const id = String(b?.["id"] ?? "").trim();
		if (!/^[a-z0-9_-]+$/.test(id)) {
			erro(`Codificador com id inválido «${id}» (só minúsculas, dígitos, _ e -).`);
			continue;
		}
		if (out.some((c) => c.id === id)) erro(`O codificador «${id}» está repetido.`);
		const tipo = String(b["tipo"] ?? "modelo");
		const papel = String(b["papel"] ?? "decide");
		if (!["modelo", "humano"].includes(tipo)) erro(`Codificador «${id}»: tipo «${tipo}» inválido (modelo ou humano).`);
		if (!["decide", "pista", "final"].includes(papel)) erro(`Codificador «${id}»: papel «${papel}» inválido (final, decide ou pista).`);
		out.push({ id, nome: String(b["nome"] ?? id), tipo: tipo as Codificador["tipo"], papel: papel as Codificador["papel"] });
	}
	if (out.filter((c) => c.papel === "final").length > 1) erro("Só um codificador pode ter o papel `final`.");
	return out;
}

function lerRevisao(v: unknown, erro: (m: string) => void): ConfigRevisao | null {
	if (v === undefined || v === null) return null;
	if (typeof v !== "object" || Array.isArray(v)) {
		erro("`revisao` tem de ser um mapa.");
		return null;
	}
	const b = v as Record<string, unknown>;
	const confirmar = b["confirmar"] === undefined ? 0.1 : Number(b["confirmar"]);
	if (!(confirmar >= 0 && confirmar <= 1)) erro("`revisao.confirmar` tem de estar entre 0 e 1.");
	const semente = b["semente"] === undefined ? 1 : Number(b["semente"]);
	if (!Number.isInteger(semente)) erro("`revisao.semente` tem de ser um inteiro.");
	return {
		pasta: String(b["pasta"] ?? "_revisao"),
		confirmar,
		semente,
		textoIntegral: b["texto_integral"] ? String(b["texto_integral"]) : undefined,
	};
}

// ---------- regras de codificação ----------

/** Códigos do livro sem filhos (os únicos que se aplicam quando o campo tem regras ou codificadores). */
export function folhas(livro: Livro): Set<string> {
	const pais = new Set([...livro.codigos.values()].map((c) => c.pai).filter((p) => p));
	return new Set(livro.ordem.filter((c) => !pais.has(c)));
}

/** Código de topo (sem pai) a que um código pertence. */
export function topo(livro: Livro | undefined, codigo: string): string {
	const a = ascendentes(livro, codigo);
	return a.length ? a[a.length - 1] : codigo;
}

/** Verifica um conjunto de códigos contra `min`, `max` e `ramos` do campo. Devolve as violações, vazio se cumpre. */
export function verificarRegras(campo: Campo, livro: Livro | undefined, codigos: string[]): string[] {
	const out: string[] = [];
	const n = new Set(codigos).size;
	const plural = (k: number) => `${k} ${k === 1 ? "código" : "códigos"}`;
	if (campo.min !== undefined && n < campo.min) out.push(`${campo.nome}: tem ${plural(n)} (mínimo ${campo.min}).`);
	if (campo.max !== undefined && n > campo.max) out.push(`${campo.nome}: tem ${plural(n)} (máximo ${campo.max}).`);
	if (campo.ramos) {
		const porRamo = new Map<string, number>();
		for (const c of new Set(codigos)) {
			const t = topo(livro, c);
			porRamo.set(t, (porRamo.get(t) ?? 0) + 1);
		}
		for (const [r, [mn, mx]] of Object.entries(campo.ramos)) {
			const k = porRamo.get(r) ?? 0;
			if (k < mn || k > mx) out.push(`${campo.nome}: tem ${plural(k)} do ramo ${r} (admite ${mn === mx ? mn : `${mn} a ${mx}`}).`);
		}
	}
	return out;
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
	const icor = col("cor");
	const extras = t.cab.map((h, i) => [h, i] as [string, number]).filter(([h, i]) => h && ![ic, inome, ipai, idesc, icor].includes(i));
	const escritos = new Set(t.linhas.map((l) => limpa(l.celulas[ic] ?? "")));
	// «PAI:FILHO»: o caminho dá o pai; os pais que o livro não tem criam-se
	const garantir = (codigo: string, linha: number) => {
		if (!codigo || escritos.has(codigo) || livro.codigos.has(codigo)) return;
		const pai = paiDoCaminho(codigo);
		garantir(pai, linha);
		livro.codigos.set(codigo, { codigo, nome: codigo.slice(pai ? pai.length + 1 : 0), pai, descricao: "" });
		livro.ordem.push(codigo);
		problemas.push({ gravidade: "aviso", ficheiro, linha, campo: id, mensagem: `O código «${codigo}» só aparece como pai de outro; conta como código do livro, por definir.` });
	};
	for (const l of t.linhas) {
		const codigo = limpa(l.celulas[ic] ?? "");
		if (!codigo) continue;
		if (livro.codigos.has(codigo)) {
			erro(`O código «${codigo}» está repetido.`, l.n);
			continue;
		}
		let pai = ipai >= 0 ? limpa(l.celulas[ipai] ?? "") : "";
		if (vazio(pai)) {
			pai = paiDoCaminho(codigo);
			garantir(pai, l.n);
		}
		const extra = Object.fromEntries(extras.map(([h, i]) => [h, (l.celulas[i] ?? "").trim()]).filter(([, v]) => v));
		livro.codigos.set(codigo, {
			codigo,
			nome: (inome >= 0 ? (l.celulas[inome] ?? "").trim() : "") || (codigo.includes(":") ? codigo.slice(codigo.lastIndexOf(":") + 1) : ""),
			pai: vazio(pai) ? "" : pai,
			descricao: idesc >= 0 ? (l.celulas[idesc] ?? "").trim() : "",
			cor: icor >= 0 && /^#[0-9a-f]{6}$/i.test((l.celulas[icor] ?? "").trim()) ? (l.celulas[icor] ?? "").trim() : undefined,
			...(Object.keys(extra).length ? { extra } : {}),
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

/** «A:B:C» → «A:B»; vazio se não houver pai no caminho. */
function paiDoCaminho(codigo: string): string {
	const i = codigo.lastIndexOf(":");
	return i > 0 ? codigo.slice(0, i) : "";
}

/** Caminho de um código, do topo para baixo, separado por «:». */
export function caminhoDe(livro: Livro | undefined, codigo: string): string {
	const pai = livro?.codigos.get(codigo)?.pai;
	if (!pai) return codigo;
	return codigo.startsWith(pai + ":") ? caminhoDe(livro, pai) + codigo.slice(pai.length) : `${caminhoDe(livro, pai)}:${codigo}`;
}

/** Código do livro a que corresponde o que está escrito: o próprio código ou o seu caminho «PAI:FILHO». */
export function resolverCodigo(livro: Livro | undefined, escrito: string): string | null {
	if (!livro) return null;
	if (livro.codigos.has(escrito)) return escrito;
	if (!escrito.includes(":")) return null;
	const s = escrito.split(":").map((x) => x.trim()).join(":");
	return livro.ordem.find((c) => c === s || caminhoDe(livro, c) === s) ?? null;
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
	const vazioP = (esquema: Esquema): Projeto => ({ pasta, esquema, livros: new Map(), registos: [], problemas, tabelas: 0, ficheiros: 0, propostas: new Map(), orfas: new Map() });
	const esqVazio: Esquema = { nome: pasta, dados: "dados", recursivo: false, ficheiros: null, tempoResolucao: "decada", campos: [], descricao: "", codificadores: [], revisao: null, soFolhas: true, documentos: [] };
	if (texto === null) {
		problemas.push({ gravidade: "erro", ficheiro: fProj, mensagem: "Não existe `_projecto.md` nesta pasta." });
		return vazioP(esqVazio);
	}
	const { esquema, problemas: pe } = lerEsquema(texto, fProj);
	problemas.push(...pe);
	if (!esquema) return vazioP(esqVazio);

	const proj: Projeto = { pasta, esquema, livros: new Map(), registos: [], problemas, tabelas: 0, ficheiros: 0, propostas: new Map(), orfas: new Map() };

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
	await lerNotas(proj, fs);
	atribuirIds(proj);
	for (const c of esquema.codificadores) {
		const f = junta(pasta, `_codificadores/${c.id}.md`);
		const t = await fs.ler(f);
		if (t === null) {
			if (c.papel === "final") proj.propostas.set(c.id, new Map());
			else problemas.push({ gravidade: "aviso", ficheiro: f, mensagem: `O codificador «${c.id}» ainda não tem propostas (falta \`_codificadores/${c.id}.md\`).` });
		} else proj.propostas.set(c.id, lerPropostas(proj, t, f, c.id));
	}
	validarProjeto(proj);
	return proj;
}

function atribuirIds(proj: Projeto): void {
	const campoId = proj.esquema.campos.find((c) => c.papel === "id");
	const vistos = new Map<string, Registo>();
	const conta = new Map<string, number>();
	for (const r of proj.registos) {
		if (r.texto !== undefined) {
			/* documento: já traz o id */
		} else if (campoId) r.id = limpa(r.v[campoId.id] ?? "");
		else {
			const n = (conta.get(r.caso) ?? 0) + 1;
			conta.set(r.caso, n);
			r.id = `${r.caso}-${String(n).padStart(3, "0")}`;
		}
		if (!r.id) continue; // o campo de id vazio já deu erro se for obrigatório
		const outro = vistos.get(r.id);
		if (outro) proj.problemas.push({ gravidade: "erro", ficheiro: r.ficheiro, linha: r.linha, campo: campoId?.id, mensagem: `O id «${r.id}» repete o do registo em ${outro.ficheiro}, linha ${outro.linha}.` });
		else vistos.set(r.id, r);
	}
	if (campoId) {
		for (const r of proj.registos) if (!r.id) proj.problemas.push({ gravidade: "erro", ficheiro: r.ficheiro, linha: r.linha, campo: campoId.id, mensagem: `O registo não tem id («${campoId.nome}» vazio).` });
	} else if (proj.esquema.codificadores.length && proj.registos.some((r) => r.texto === undefined)) {
		proj.problemas.push({ gravidade: "aviso", ficheiro: junta(proj.pasta, "_projecto.md"), mensagem: "Sem campo de papel `id`, os ids derivam da ordem das linhas (CASO-001…): inserir ou apagar uma linha muda os ids e desliga as propostas dos codificadores." });
	}
}

/** Uma linha da tabela de um codificador. Código vazio = codificou o campo e não atribuiu nenhum. */
export interface LinhaProposta extends Proposta {
	unidade: string;
	campo: string;
}

const COL_POSICAO: [keyof Ancora, string][] = [["ini", "Início"], ["fim", "Fim"], ["antes", "Antes"], ["depois", "Depois"]];
const COL_CONHECIDAS = ["unidade", "campo", "codigo", "citacao", "motivo", "inicio", "fim", "antes", "depois"];

/** Tabela Markdown das linhas de um codificador. As colunas de posição só aparecem se alguma linha as tiver. */
export function tabelaPropostas(linhas: LinhaProposta[]): string[] {
	const cel = (x: string | number | undefined) => (x === undefined ? "—" : celulaMd(String(x)) || "—");
	const pos = linhas.some((l) => l.ini !== undefined || l.antes || l.depois) ? COL_POSICAO : [];
	const extras = [...new Set(linhas.flatMap((l) => Object.keys(l.extra ?? {})))];
	const fila = (cs: string[]) => `| ${cs.join(" | ")} |`;
	return [
		fila(["Unidade", "Campo", "Código", "Citação", "Motivo", ...pos.map(([, h]) => h), ...extras.map(celulaMd)]),
		"|" + ":--|".repeat(5 + pos.length + extras.length),
		...linhas.map((l) => fila([cel(l.unidade), cel(l.campo), cel(l.codigo), cel(l.citacao), cel(l.motivo), ...pos.map(([k]) => cel(l[k])), ...extras.map((h) => cel(l.extra?.[h]))])),
	];
}

/** Escreve o ficheiro `_codificadores/<id>.md` (frontmatter com metadados e uma tabela de propostas). */
export function escreverPropostas(meta: Record<string, string>, linhas: LinhaProposta[]): string {
	const fm = Object.entries(meta)
		.filter(([, v]) => v)
		.map(([k, v]) => `${k}: ${JSON.stringify(v)}`);
	return ["---", ...fm, "---", "", ...tabelaPropostas(linhas), ""].join("\n");
}

/** A tabela de propostas de um texto, se a tiver. */
export function acharTabelaPropostas(texto: string): TabelaMd | undefined {
	return lerTabelasMd(texto).find((x) => ["unidade", "campo", "codigo"].every((h) => x.cab.map(norm).includes(h)));
}

/** Linhas de uma tabela de propostas, sem as confrontar com o projecto. */
export function lerLinhasPropostas(t: TabelaMd): { n: number; linha: LinhaProposta }[] {
	const cab = t.cab.map(norm);
	const out: { n: number; linha: LinhaProposta }[] = [];
	for (const l of t.linhas) {
		const v = (h: string) => (cab.includes(h) ? (l.celulas[cab.indexOf(h)] ?? "").trim() : "");
		const ou = (h: string) => (vazio(v(h)) ? "" : v(h));
		const [unidade, campo, codigo] = [limpa(v("unidade")), limpa(v("campo")), limpa(v("codigo"))];
		if (!unidade && !campo && !codigo) continue;
		const num = (h: string) => (/^\d+$/.test(v(h)) ? Number(v(h)) : undefined);
		const [ini, fim] = [num("inicio"), num("fim")];
		const comPos = ini !== undefined && fim !== undefined && fim > ini;
		const linha: LinhaProposta = { unidade, campo, codigo: vazio(codigo) ? "" : codigo, citacao: comPos ? v("citacao") : ou("citacao"), motivo: ou("motivo") };
		if (comPos) Object.assign(linha, { ini, fim });
		if (ou("antes")) linha.antes = v("antes");
		if (ou("depois")) linha.depois = v("depois");
		const extra = Object.fromEntries(t.cab.map((h, i) => [h, (l.celulas[i] ?? "").trim()]).filter(([h, x]) => h && !COL_CONHECIDAS.includes(norm(h)) && !vazio(x)));
		if (Object.keys(extra).length) linha.extra = extra;
		out.push({ n: l.n, linha });
	}
	return out;
}

/** Identidade de uma linha: duas linhas são a mesma se todos os campos coincidem. */
export function chaveLinha(l: LinhaProposta): string {
	return JSON.stringify([l.unidade, l.campo, l.codigo, l.citacao, l.motivo, l.ini ?? null, l.fim ?? null, l.antes ?? "", l.depois ?? "", Object.entries(l.extra ?? {}).sort()]);
}

/**
 * Lê a tabela de propostas de um codificador (`_codificadores/<id>.md`) e liga-a ao projecto. As linhas
 * que não se conseguem ligar (unidade, campo ou código inexistentes) ficam em `proj.orfas`.
 */
export function lerPropostas(proj: Projeto, texto: string, ficheiro: string, cod = ""): Map<string, Map<string, Proposta[]>> {
	const out = new Map<string, Map<string, Proposta[]>>();
	const orfas: LinhaProposta[] = [];
	proj.orfas.set(cod, orfas);
	const p = (gravidade: Gravidade, linha: number, mensagem: string, campo?: string) => proj.problemas.push({ gravidade, ficheiro, linha, campo, mensagem });
	const t = acharTabelaPropostas(texto);
	if (!t) {
		p("erro", 1, "O ficheiro do codificador não tem uma tabela com as colunas Unidade, Campo e Código.");
		return out;
	}
	const ids = new Set(proj.registos.map((r) => r.id));
	const docs = new Set(proj.registos.filter((r) => r.texto !== undefined).map((r) => r.id));
	const campos = new Map(proj.esquema.campos.filter((c) => c.tipo === "codigo").map((c) => [c.id, c]));
	const folhasDe = new Map<string, Set<string>>();
	for (const { n, linha } of lerLinhasPropostas(t)) {
		const { unidade: u, campo: cp, ...prop } = linha;
		const campo = campos.get(cp);
		if (!ids.has(u) || !campo) {
			p("erro", n, !ids.has(u) ? `A unidade «${u}» não existe no projecto.` : `«${cp}» não é um campo de tipo codigo do projecto.`);
			orfas.push(linha);
			continue;
		}
		const livro = campo.livro ? proj.livros.get(campo.livro) : undefined;
		if (prop.codigo && !livro) {
			orfas.push(linha); // o livro em falta já deu erro
			continue;
		}
		if (prop.codigo && livro) {
			const cod2 = resolverCodigo(livro, prop.codigo);
			if (!cod2) {
				p("erro", n, `O código «${prop.codigo}» não existe no livro «${campo.livro}».`, cp);
				orfas.push(linha);
				continue;
			}
			prop.codigo = cod2;
			if (!folhasDe.has(campo.livro!)) folhasDe.set(campo.livro!, folhas(livro));
			if (proj.esquema.soFolhas && !folhasDe.get(campo.livro!)!.has(cod2)) p("erro", n, `O código «${cod2}» tem filhos: neste projecto só se aplicam códigos finais.`, cp);
		}
		const porCampo = out.get(u) ?? new Map<string, Proposta[]>();
		out.set(u, porCampo);
		const lista = porCampo.get(cp) ?? [];
		porCampo.set(cp, lista);
		if (linha.extra?.["Leitura"] === "inteira") (proj.lidas ??= new Set()).add([cod, u, cp].join("\u0001"));
		if (!prop.codigo) continue; // «—»: codificou e não atribuiu nenhum código
		const k = chaveLinha({ unidade: u, campo: cp, ...prop });
		if (!lista.some((x) => chaveLinha({ unidade: u, campo: cp, ...x }) === k)) lista.push(prop);
	}
	for (const [u, porCampo] of out) {
		if (docs.has(u)) continue; // os limites são por unidade, e um documento tem muitas passagens
		for (const [cp, lista] of porCampo) {
			const campo = campos.get(cp)!;
			for (const v of verificarRegras(campo, campo.livro ? proj.livros.get(campo.livro) : undefined, lista.map((x) => x.codigo))) {
				p("aviso", t.inicio, `${u}: ${v}`, cp);
			}
		}
	}
	return out;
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
		if (vazio(val)) {
			if (c.tipo === "codigo" && (c.min ?? 0) > 0 && !c.obrigatorio) for (const m of verificarRegras(c, c.livro ? proj.livros.get(c.livro) : undefined, [])) problemas.push({ gravidade: "erro", ficheiro: f, linha: l.n, campo: c.id, mensagem: m });
			continue;
		}
		if (c.papel === "caso") caso = val;
		if (c.tipo === "codigo" || c.tipo === "enum") {
			const lv = c.tipo === "codigo" && c.livro ? proj.livros.get(c.livro) : undefined;
			const vs = (c.multiplo ? val.split(/\s*;\s*/) : [val]).map(limpa).filter((x) => !vazio(x)).map((x) => resolverCodigo(lv, x) ?? x);
			cods[c.id] = vs;
			if (c.tipo === "enum") {
				for (const x of vs) if (!(c.valores ?? []).includes(x)) problemas.push({ gravidade: "erro", ficheiro: f, linha: l.n, campo: c.id, mensagem: `«${x}» não é um valor admitido em «${c.nome}» (${(c.valores ?? []).join(", ")}).` });
			} else {
				const livro = c.livro ? proj.livros.get(c.livro) : undefined;
				if (livro) for (const x of vs) if (!livro.codigos.has(x)) problemas.push({ gravidade: "erro", ficheiro: f, linha: l.n, campo: c.id, mensagem: `O código «${x}» não existe no livro «${c.livro}».` });
				for (const m of verificarRegras(c, livro, vs)) problemas.push({ gravidade: "erro", ficheiro: f, linha: l.n, campo: c.id, mensagem: m });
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
	proj.registos.push({ id: "", ficheiro: f, linha: l.n, caso, v: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, vazio(limpa(x)) ? "" : x.trim()])), cods, peso, periodo });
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
	if (!proj.tabelas && !proj.esquema.documentos.length) proj.problemas.push({ gravidade: "aviso", ficheiro: junta(proj.pasta, proj.esquema.dados), mensagem: "Nenhuma tabela de dados reconhecida. Confirma `dados`, `ficheiros` e os cabeçalhos." });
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
	return `${proj.esquema.nome}: ${proj.registos.length} registos (peso ${peso}), ${casos} casos, ${proj.tabelas} tabelas em ${proj.ficheiros} ficheiros${proj.esquema.documentos.length ? `, ${proj.registos.filter((r) => r.texto !== undefined).length} documentos` : ""}; ${e} erros, ${a} avisos.`;
}

// ---------- escrita: editar o esquema e os livros (usado pelo editor de projecto) ----------

/** Que papéis fazem sentido para cada tipo de campo, o primeiro é o predefinido. */
export const PAPEIS_POR_TIPO: Record<Tipo, Papel[]> = {
	texto: ["texto", "caso", "atributo", "id"],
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
	/** Regras do tipo `codigo`: mínimo e máximo de códigos (vazio = sem limite) e ramos como «A: 1-1, B: 0-3». */
	min: string;
	max: string;
	ramos: string;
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
			min: b["min"] === undefined || b["min"] === null ? "" : String(b["min"]),
			max: b["max"] === undefined || b["max"] === null ? "" : String(b["max"]),
			ramos: ramosParaTexto(b["ramos"]),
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

function ramosParaTexto(r: unknown): string {
	if (!r || typeof r !== "object" || Array.isArray(r)) return "";
	return Object.entries(r as Record<string, unknown>)
		.map(([k, v]) => (Array.isArray(v) && v.length === 2 ? `${k}: ${v[0]}-${v[1]}` : `${k}: ?`))
		.join(", ");
}

/** «A: 1-1, B: 0-3» → { A: [1, 1], B: [0, 3] }; devolve null se o texto não se perceber. */
export function textoParaRamos(s: string): Record<string, [number, number]> | null {
	const out: Record<string, [number, number]> = {};
	for (const parte of partir(s)) {
		const m = /^([^:\s]+)\s*:\s*(\d+)\s*-\s*(\d+)$/.exec(parte);
		if (!m) return null;
		out[m[1]] = [Number(m[2]), Number(m[3])];
	}
	return out;
}

function campoParaYaml(c: CampoForm): Record<string, unknown> {
	const o: Record<string, unknown> = { id: c.id.trim(), nome: c.nome.trim() || c.id.trim(), tipo: c.tipo, papel: c.papel };
	if (c.tipo === "codigo" && c.livro.trim()) o["livro"] = c.livro.trim();
	if (c.tipo === "enum") o["valores"] = partir(c.valores);
	if (c.multiplo) o["multiplo"] = true;
	if (c.obrigatorio) o["obrigatorio"] = true;
	if (partir(c.alias).length) o["alias"] = partir(c.alias);
	if (partir(c.colunas).length) o["colunas"] = partir(c.colunas);
	if (c.tipo === "codigo") {
		if (/^\d+$/.test(c.min.trim())) o["min"] = Number(c.min.trim());
		if (/^\d+$/.test(c.max.trim())) o["max"] = Number(c.max.trim());
		const r = textoParaRamos(c.ramos);
		if (r && Object.keys(r).length) o["ramos"] = r;
	}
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

/** Acrescenta um codificador à lista `codificadores` do `_projecto.md`, mantendo o resto. */
export function acrescentarCodificador(texto: string, c: Codificador): string {
	texto = semBom(texto);
	const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(texto);
	const doc = parseDocument(m ? m[1] : "");
	if (!doc.contents) doc.contents = doc.createNode({}) as never;
	const actual = ((doc.toJS() as Record<string, unknown> | null)?.["codificadores"] as unknown[]) ?? [];
	doc.set("codificadores", doc.createNode([...actual, { id: c.id, nome: c.nome, tipo: c.tipo, papel: c.papel }]));
	const corpo = m ? m[2] : texto;
	return `---\n${doc.toString({ lineWidth: 0 }).replace(/\s+$/, "")}\n---\n${corpo.startsWith("\n") || !corpo ? corpo : "\n" + corpo}`;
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
	const comCor = codigos.some((c) => c.cor);
	const extras = [...new Set(codigos.flatMap((c) => Object.keys(c.extra ?? {})))];
	const linhas = [
		"| Código | Nome | Pai | Descrição |" + (comCor ? " Cor |" : "") + extras.map((h) => ` ${celulaMd(h)} |`).join(""),
		"|:--|:--|:--|:--|" + (comCor ? ":--|" : "") + ":--|".repeat(extras.length),
		...codigos.map((c) => `| ${celulaMd(c.codigo)} | ${celulaMd(c.nome)} | ${c.pai ? celulaMd(c.pai) : "—"} | ${celulaMd(c.descricao)} |` + (comCor ? ` ${c.cor ?? "—"} |` : "") + extras.map((h) => ` ${celulaMd(c.extra?.[h] ?? "") || "—"} |`).join("")),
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

/** Número de segmentos que usam cada código de um livro nas codificações (`_codificadores/`). */
export function usoNasCodificacoes(proj: Projeto, livro: string): Map<string, number> {
	const m = new Map<string, number>();
	const ids = new Set(proj.esquema.campos.filter((c) => c.tipo === "codigo" && c.livro === livro).map((c) => c.id));
	for (const porU of proj.propostas.values()) for (const porC of porU.values()) for (const [c, l] of porC) if (ids.has(c)) for (const x of l) m.set(x.codigo, (m.get(x.codigo) ?? 0) + 1);
	return m;
}

/** Reescreve o frontmatter de um texto, mantendo as chaves e os comentários que já lá estão. */
export function juntarMeta(texto: string, meta: Record<string, string>): string {
	const m = /^---\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(semBom(texto));
	const doc = parseDocument(m?.[1] ?? "");
	if (doc.errors.length) return texto;
	if (!doc.contents) doc.contents = doc.createNode({}) as never;
	for (const [k, v] of Object.entries(meta)) if (v) doc.set(k, v);
	const y = Object.keys((doc.toJS() as object | null) ?? {}).length ? doc.toString({ lineWidth: 0 }).replace(/\s+$/, "") + "\n" : "";
	return `---\n${y}---\n${m ? m[2] : "\n" + texto}`;
}
