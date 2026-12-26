// Documentos: notas do vault que se codificam sem serem alteradas. Aqui está o que não depende do
// Obsidian: editar a lista no `_projecto.md`, mostrar o Markdown, procurar códigos e converter um
// projecto de unidades (tabelas) num projecto de documentos.

import { parseDocument } from "yaml";
import { ancoraDe, codigoNovo, inserirNoLivro, relevancia } from "./codificacao";
import { Ancora, Campo, Codigo, DocumentoRef, folhas, lerLivro, LinhaProposta, Livro, livroModelo, nomeBase, Projeto, semBom, substituirTabelaLivro } from "./nucleo";

// ---------- lista de documentos no _projecto.md ----------

/** Altera a lista `documentos` do frontmatter, mantendo o resto do ficheiro. */
export function editarDocumentos(texto: string, f: (l: DocumentoRef[]) => DocumentoRef[]): string {
	const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(semBom(texto));
	if (!m) throw new Error("o _projecto.md não tem frontmatter");
	const doc = parseDocument(m[1]);
	if (doc.errors.length) throw new Error("o YAML do _projecto.md não é válido");
	const actual = (doc.toJS() as Record<string, unknown> | null)?.["documentos"];
	const lista = (Array.isArray(actual) ? actual : []).map((d) => (typeof d === "string" ? { nota: d } : (d as DocumentoRef)));
	const nova = f(lista);
	if (nova.length) doc.set("documentos", doc.createNode(nova));
	else doc.delete("documentos");
	return `---\n${doc.toString({ lineWidth: 0 }).replace(/\s+$/, "")}\n---\n${m[2]}`;
}

/** Acompanha a mudança de nome de uma nota ou pasta. Devolve o mesmo texto se nada lhe disser respeito. */
export function renomearDocumento(texto: string, antigo: string, novo: string): string {
	if (!texto.includes(antigo)) return texto;
	const troca = (c: string | undefined) => (c === antigo ? novo : c?.startsWith(antigo + "/") ? novo + c.slice(antigo.length) : c);
	let mudou = false;
	const t = editarDocumentos(texto, (l) =>
		l.map((d) => {
			const n = { ...d };
			for (const k of ["nota", "pasta"] as const) {
				const x = troca(d[k]);
				if (x === undefined || x === d[k]) continue;
				// o id vinha do nome do ficheiro: fixa-se, para as codificações não se desligarem
				if (k === "nota" && !n.id) n.id = nomeBase(d.nota!);
				n[k] = x;
				mudou = true;
			}
			return n;
		}),
	);
	return mudou ? t : texto;
}

// ---------- mostrar Markdown sem mudar posições ----------

export interface Marca {
	ini: number;
	fim: number;
	/** `oculto` esconde os sinais do Markdown, que continuam a contar para as posições. */
	estilo: "oculto" | "negrito" | "italico" | "titulo";
}

export function marcasMarkdown(texto: string): Marca[] {
	const out: Marca[] = [];
	const par = (re: RegExp, n: number, estilo: Marca["estilo"]) => {
		for (const m of texto.matchAll(re)) {
			const i = m.index!;
			const f = i + m[0].length;
			out.push({ ini: i, fim: i + n, estilo: "oculto" }, { ini: i + n, fim: f - n, estilo }, { ini: f - n, fim: f, estilo: "oculto" });
		}
	};
	par(/\*\*(?=\S)[^*\n]+?(?<=\S)\*\*/g, 2, "negrito");
	par(/(?<![*\w])\*(?=[^\s*])[^*\n]+?(?<=[^\s*])\*(?![*\w])/g, 1, "italico");
	for (const m of texto.matchAll(/^(#{1,6} +)(.*)$/gm)) {
		const i = m.index!;
		out.push({ ini: i, fim: i + m[1].length, estilo: "oculto" }, { ini: i + m[1].length, fim: i + m[0].length, estilo: "titulo" });
	}
	for (const m of texto.matchAll(/<\/?mark[^>\n]*>/g)) out.push({ ini: m.index!, fim: m.index! + m[0].length, estilo: "oculto" });
	for (const m of texto.matchAll(/\[\[([^\]|\n]+\|)?[^\]\n]+\]\]/g)) {
		const i = m.index!;
		const f = i + m[0].length;
		out.push({ ini: i, fim: i + 2 + (m[1]?.length ?? 0), estilo: "oculto" }, { ini: f - 2, fim: f, estilo: "oculto" });
	}
	return out.filter((m) => m.fim > m.ini);
}

// ---------- procurar e criar códigos ----------

export interface Item {
	campo: Campo;
	livro: Livro;
	codigo: Codigo;
}

export const chaveItem = (i: Item): string => `${i.campo.id}\u0001${i.codigo.codigo}`;

export function camposDeCodificacao(proj: Projeto): Campo[] {
	return proj.esquema.campos.filter((c) => c.tipo === "codigo" && c.livro && proj.livros.has(c.livro) && !c.colunas.length);
}

/** Códigos que se podem aplicar, pela ordem dos campos e dos livros. */
export function itensDe(proj: Projeto): Item[] {
	const out: Item[] = [];
	for (const campo of camposDeCodificacao(proj)) {
		const livro = proj.livros.get(campo.livro!)!;
		const fl = proj.esquema.soFolhas ? folhas(livro) : new Set(livro.ordem);
		for (const k of livro.ordem) if (fl.has(k)) out.push({ campo, livro, codigo: livro.codigos.get(k)! });
	}
	return out;
}

/** Resposta ao que se escreve na janela de codificar: códigos que existem e códigos que se podem criar. */
export function procurarCodigos(proj: Projeto, q: string, campos: Campo[]): { existentes: Item[]; criar: { campo: Campo; novos: Codigo[] }[] } {
	const existentes = itensDe(proj)
		.map((x) => ({ x, v: relevancia(x.livro, x.codigo, q) }))
		.filter((y) => y.v > 0)
		.sort((m, n) => n.v - m.v)
		.map((y) => y.x);
	if (!q) return { existentes, criar: [] };
	let criar = campos.map((campo) => ({ campo, novos: codigoNovo(proj.livros.get(campo.livro!)!, q) })).filter((y) => y.novos.length);
	// «PAI:novo»: preferir os livros em que o pai já existe
	const comPai = q.includes(":") ? criar.filter((y) => y.novos[0].pai) : [];
	if (comPai.length) criar = comPai;
	return { existentes, criar: criar.slice(0, existentes.length ? 1 : undefined) };
}

export function porNoLivro(l: Livro, c: Codigo): void {
	l.ordem = inserirNoLivro(l, c).map((x) => x.codigo);
	l.codigos.set(c.codigo, c);
}

/** Texto do livro com códigos novos, a partir do que o ficheiro tem nesse momento. */
export function livroComNovos(texto: string | null, id: string, novos: Codigo[]): string {
	const base = texto ?? livroModelo(id);
	const lv = lerLivro(id, base, id, []);
	for (const c of novos) if (!lv.codigos.has(c.codigo)) porNoLivro(lv, c);
	return substituirTabelaLivro(base, lv.ordem.map((k) => lv.codigos.get(k)!));
}

// ---------- converter unidades em documentos ----------

export interface Palavras {
	p: string[];
	ini: number[];
	fim: number[];
}

/** Palavras sem acentos nem pontuação, com a posição de cada uma. */
export function palavras(texto: string): Palavras {
	const out: Palavras = { p: [], ini: [], fim: [] };
	for (const m of texto.matchAll(/[\p{L}\p{N}]+/gu)) {
		out.p.push(m[0].normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase());
		out.ini.push(m.index!);
		out.fim.push(m.index! + m[0].length);
	}
	return out;
}

function achar(onde: string[], que: string[], desde = 0): number {
	fora: for (let i = desde; i + que.length <= onde.length; i++) {
		for (let j = 0; j < que.length; j++) if (onde[i + j] !== que[j]) continue fora;
		return i;
	}
	return -1;
}

export type Ligacao = "exacta" | "fragmentos" | "aproximada" | "nenhuma";

/** Encontra no documento a passagem de onde saiu uma unidade transcrita à mão, com cortes ou correcções. */
export function acharPassagem(doc: Palavras, unidade: string): { ini: number; fim: number; tipo: Ligacao; repetida?: boolean } | null {
	const u = palavras(unidade).p;
	if (!u.length) return null;
	const span = (a: number, b: number, tipo: Ligacao) => ({ ini: doc.ini[a], fim: doc.fim[b], tipo });
	const e = achar(doc.p, u);
	if (e >= 0) return { ...span(e, e + u.length - 1, "exacta"), repetida: achar(doc.p, u, e + 1) >= 0 };
	const fr = unidade.split(/\.{3}|…/).map((x) => palavras(x).p).filter((x) => x.length);
	if (fr.length > 1) {
		// todos os fragmentos, por ordem, sem se afastarem demasiado
		for (let a = achar(doc.p, fr[0]); a >= 0; a = achar(doc.p, fr[0], a + 1)) {
			let fim = a + fr[0].length;
			const ok = fr.slice(1).every((x) => {
				const i = achar(doc.p, x, fim);
				if (i < 0 || i - fim > 120) return false;
				fim = i + x.length;
				return true;
			});
			if (ok) return span(a, fim - 1, "fragmentos");
		}
	}
	// zona do documento com mais sequências de palavras em comum
	const n = Math.min(4, u.length);
	const onde = new Map<string, number[]>();
	for (let i = 0; i + n <= doc.p.length; i++) {
		const k = doc.p.slice(i, i + n).join(" ");
		if (!onde.has(k)) onde.set(k, []);
		onde.get(k)!.push(i);
	}
	const hits: number[] = [];
	for (let i = 0; i + n <= u.length; i++) hits.push(...(onde.get(u.slice(i, i + n).join(" ")) ?? []));
	if (!hits.length) return null;
	hits.sort((a, b) => a - b);
	const larg = Math.ceil(u.length * 1.6) + 12;
	let melhor = [0, 0];
	for (let i = 0, j = 0; i < hits.length; i++) {
		while (j < hits.length && hits[j] - hits[i] <= larg) j++;
		if (j - i > melhor[1] - melhor[0]) melhor = [i, j];
	}
	return span(hits[melhor[0]], hits[melhor[1] - 1] + n - 1, "aproximada");
}

export interface Conversao {
	documentos: DocumentoRef[];
	linhas: LinhaProposta[];
	porTipo: Record<Ligacao, number>;
	/** Unidades sem nenhum código, que não geram passagem. */
	semCodigo: { caso: string; linha: number; texto: string; nota: string }[];
	semDocumento: { caso: string; linha: number; texto: string }[];
}

/**
 * Converte as unidades de um projecto em passagens dos documentos de onde saíram. `notas` dá, para cada
 * ligação `[[nota]]`, o caminho e o corpo. As ligações aproximadas ficam «por confirmar».
 */
export function converter(proj: Projeto, notas: Map<string, { caminho: string; corpo: string }>): Conversao {
	const campo = (papel: string) => proj.esquema.campos.find((c) => c.papel === papel);
	const [cTexto, cFonte] = [campo("texto"), campo("fonte")];
	const cNotas = proj.esquema.campos.filter((c) => c.tipo === "texto" && c !== cTexto && (c.id === "nota" || /\bnotas?\b/i.test(c.nome)));
	const out: Conversao = { documentos: [], linhas: [], porTipo: { exacta: 0, fragmentos: 0, aproximada: 0, nenhuma: 0 }, semCodigo: [], semDocumento: [] };
	const docs = new Map<string, { id: string; w: Palavras; corpo: string }>();
	for (const r of proj.registos) {
		const texto = cTexto ? r.v[cTexto.id] ?? "" : "";
		const nome = /\[\[([^\]|#]+)/.exec(cFonte ? r.v[cFonte.id] ?? "" : "")?.[1].trim() ?? "";
		const nota = notas.get(nome);
		if (!nota) {
			out.semDocumento.push({ caso: r.caso, linha: r.linha, texto });
			continue;
		}
		if (!docs.has(nota.caminho)) {
			docs.set(nota.caminho, { id: nomeBase(nota.caminho), w: palavras(nota.corpo), corpo: nota.corpo });
			out.documentos.push({ nota: nota.caminho, id: nomeBase(nota.caminho), caso: r.caso });
		}
		const d = docs.get(nota.caminho)!;
		const cods = proj.esquema.campos.filter((c) => c.tipo === "codigo").flatMap((c) => (r.cods[c.id] ?? []).map((k) => [c.id, k]));
		const comentario = cNotas.map((c) => r.v[c.id]).filter((x) => x).join(" ");
		if (!cods.length) {
			out.semCodigo.push({ caso: r.caso, linha: r.linha, texto, nota: comentario });
			continue;
		}
		const p = acharPassagem(d.w, texto);
		const tipo: Ligacao = p?.tipo ?? "nenhuma";
		out.porTipo[tipo]++;
		const a: Ancora = p ? ancoraDe(d.corpo, p.ini, p.fim) : { citacao: texto };
		const extra: Record<string, string> = {};
		if (tipo !== "exacta") extra["Unidade original"] = texto;
		// dita mais de uma vez no documento: não se sabe qual das ocorrências é
		if (tipo === "aproximada" || tipo === "nenhuma" || p?.repetida) extra["Estado"] = POR_CONFIRMAR;
		for (const [c, k] of cods) out.linhas.push({ unidade: d.id, campo: c, codigo: k, motivo: comentario, ...a, ...(Object.keys(extra).length ? { extra } : {}) });
	}
	return out;
}

/** Valor da coluna «Estado» das passagens que o investigador ainda tem de confirmar. */
export const POR_CONFIRMAR = "por confirmar";
