// REFI-QDA, parte comum ao livro de códigos (QDC) e ao projecto (QDPX): um leitor de XML sem dependências e a
// passagem entre os códigos do UniQDA (identificador + nome) e os do padrão (só nome). Sem Obsidian.

import type { Codigo } from "./nucleo";

export interface No {
	tag: string;
	at: Record<string, string>;
	filhos: No[];
	texto: string;
}

const semEntidades = (s: string) =>
	s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|quot|apos|amp));/gi, (t, h, d, n) => {
		if (n) return { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[String(n).toLowerCase()] ?? t;
		const c = h ? parseInt(h, 16) : Number(d);
		return c <= 0x10ffff ? String.fromCodePoint(c) : t;
	});

/** Lê XML bem formado. Os prefixos de espaço de nomes ignoram-se. */
export function lerXml(xml: string): No {
	const raiz: No = { tag: "", at: {}, filhos: [], texto: "" };
	const pilha = [raiz];
	const s = xml.replace(/^\ufeff/, "");
	const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+)/y;
	const mau = (i: number) => new Error(`o XML não está bem formado (perto do carácter ${i})`);
	while (re.lastIndex < s.length) {
		const i = re.lastIndex;
		const m = re.exec(s);
		if (!m) throw mau(i);
		const cima = pilha[pilha.length - 1];
		if (m[1] !== undefined) cima.texto += m[1];
		else if (m[5] !== undefined) cima.texto += semEntidades(m[5]);
		else if (m[2]) {
			if (pilha.length < 2 || cima.tag !== m[2].replace(/^.*:/, "")) throw mau(i);
			pilha.pop();
		} else if (m[3]) {
			const fechado = /\/$/.test(m[4]);
			const n: No = { tag: m[3].replace(/^.*:/, ""), at: {}, filhos: [], texto: "" };
			for (const a of m[4].matchAll(/([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) n.at[a[1]] = semEntidades(a[2] ?? a[3]);
			cima.filhos.push(n);
			if (!fechado) pilha.push(n);
		}
	}
	if (pilha.length !== 1 || raiz.filhos.length !== 1) throw mau(s.length);
	return raiz.filhos[0];
}

export const filho = (n: No | undefined, tag: string): No | undefined => n?.filhos.find((x) => x.tag === tag);
export const filhos = (n: No | undefined, tag: string): No[] => n?.filhos.filter((x) => x.tag === tag) ?? [];

/** Texto para um atributo ou elemento, sem os caracteres de controlo que o XML não admite. */
export const paraXml = (s: string): string =>
	s
		// eslint-disable-next-line no-control-regex
		.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "")
		.replace(/[\ud800-\udbff](?![\udc00-\udfff])|(^|[^\ud800-\udbff])[\udc00-\udfff]/g, "$1")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/[\n\r\t]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Identificador estável: a mesma chave dá sempre o mesmo GUID. */
export function guid(chave: string): string {
	let [a, b, c, d] = [1779033703, 3144134277, 1013904242, 2773480762];
	for (let i = 0; i < chave.length; i++) {
		const k = chave.charCodeAt(i);
		a = b ^ Math.imul(a ^ k, 597399067);
		b = c ^ Math.imul(b ^ k, 2869860233);
		c = d ^ Math.imul(c ^ k, 951274213);
		d = a ^ Math.imul(d ^ k, 2716044179);
	}
	a = Math.imul(c ^ (a >>> 18), 597399067);
	b = Math.imul(d ^ (b >>> 22), 2869860233);
	c = Math.imul(a ^ (c >>> 17), 951274213);
	d = Math.imul(b ^ (d >>> 19), 2716044179);
	const h = [a ^ b ^ c ^ d, b ^ a, c ^ a, d ^ a].map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`;
}

// ---------- identificador e nome ----------

/** O que parece um código curto, e não uma frase: «A1», «NOR», «SRV-CTR», «INS.EST», «B2.1». */
export const SIGLA = "[A-Z][A-Z0-9]{0,5}(?:[.\\-_][A-Z0-9]{1,6})*";
export const comSigla = new RegExp(`^(${SIGLA})(?:[.):]|\\s*[—–-])?\\s+(\\S.*)$`);

/** Sem algarismos, a sigla só vale se a maior parte dos códigos as tiver: «A música», sozinho, é um nome com artigo. */
const usaSiglas = (nomes: string[]) => nomes.filter((n) => comSigla.test(n.trim())).length * 2 > nomes.length;

function doNome(escrito: string, pai: string, siglas: boolean): { codigo: string; nome: string } {
	const m = comSigla.exec(escrito.trim());
	const r = m && (siglas || /\d/.test(m[1])) ? m : null;
	const nome = (r ? r[2] : escrito).replace(/[|;\s]+/g, " ").trim();
	const base = nome.replace(/:/g, " ").replace(/\s+/g, " ").trim();
	return { codigo: r ? r[1] : pai ? `${pai}:${base}` : base, nome };
}

const MARCA = /\s*\[UniQDA: código «([^»]*)»; nome «([^»]*)»\]\s*$/;

export interface CodigoRefi extends Codigo {
	guid: string;
}
export interface LivroRefi {
	titulo: string;
	codigos: CodigoRefi[];
}

/** Os códigos de topo parecem livros: nenhum se aplica, todos têm códigos dentro e são poucos. */
export function pareceSeparado(codes: No): boolean {
	const t = filhos(codes, "Code");
	return t.length > 0 && t.length <= 8 && t.every((c) => c.at["isCodable"] === "false" && filhos(c, "Code").length > 0);
}

/** Lê a árvore `<Codes>`. `separar`: cada categoria de topo é um livro; senão, tudo num só. */
export function lerCodigosRefi(codes: No, separar: boolean): LivroRefi[] {
	const nomes: string[] = [];
	const junta = (n: No) => {
		if (n.at["isCodable"] !== "false") nomes.push(n.at["name"] ?? "");
		filhos(n, "Code").forEach(junta);
	};
	filhos(codes, "Code").forEach(junta);
	const siglas = usaSiglas(nomes);
	const livro = (titulo: string, topo: No[]): LivroRefi => {
		const l: LivroRefi = { titulo, codigos: [] };
		const usados = new Set<string>();
		const anda = (n: No, pai: string) => {
			let nome = n.at["name"] ?? "";
			if (nome.endsWith(` [${titulo}]`)) nome = nome.slice(0, -titulo.length - 3);
			let descricao = (filho(n, "Description")?.texto ?? "").replace(/\s+/g, " ").trim();
			const m = MARCA.exec(descricao);
			if (m) descricao = descricao.slice(0, m.index);
			const x = m ? { codigo: m[1], nome: m[2] } : doNome(nome, pai, siglas);
			const base = x.codigo || "sem nome";
			let codigo = base;
			for (let i = 2; usados.has(codigo); i++) codigo = `${base} ${i}`;
			usados.add(codigo);
			const cor = n.at["color"] ?? "";
			l.codigos.push({ codigo, nome: x.nome || codigo, pai, descricao, guid: n.at["guid"] ?? "", ...(/^#[0-9a-f]{6}$/i.test(cor) ? { cor } : {}) });
			for (const f of filhos(n, "Code")) anda(f, codigo);
		};
		for (const n of topo) anda(n, "");
		return l;
	};
	const t = filhos(codes, "Code");
	if (!separar) return t.length ? [livro("Códigos", t)] : [];
	const soltos = t.filter((c) => c.at["isCodable"] !== "false");
	return [...t.filter((c) => c.at["isCodable"] === "false").map((c) => livro(c.at["name"] || "Códigos", filhos(c, "Code"))), ...(soltos.length ? [livro("Códigos", soltos)] : [])];
}

export interface LivroSai {
	campo: string;
	titulo: string;
	codigos: Codigo[];
	cores: Map<string, string>;
	/** Referências a memorandos, por código. */
	notas?: Map<string, string[]>;
}

export const guidCodigo = (campo: string, codigo: string): string => guid(`codigo\u0001${campo}\u0001${codigo}`);

/**
 * Escreve `<Codes>`: cada livro é uma categoria de topo. O nome leva o identificador («A1 Ofício») e é único em
 * todo o projecto, porque há programas que deitam fora as passagens de um código com nome repetido.
 */
export function escreverCodigosRefi(livros: LivroSai[]): string {
	const todos = livros.flatMap((l) => l.codigos.map((c) => ({ l, c, nome: "" })));
	const limpo = (s: string) => s.replace(/\s+/g, " ").trim();
	for (const x of todos) {
		const [k, n] = [limpo(x.c.codigo), limpo(x.c.nome)];
		const junto = !n || n === k ? k : `${k} ${n}`;
		x.nome = comSigla.test(junto) || k.split(":").pop() !== n ? junto : n;
	}
	const usados = new Set<string>();
	for (const x of todos) {
		const base = x.nome;
		for (const s of ["", ` [${x.l.titulo}]`, ` [${x.l.titulo} ${x.c.codigo}]`]) {
			x.nome = base + s;
			if (!usados.has(x.nome.toLowerCase())) break;
		}
		usados.add(x.nome.toLowerCase());
	}
	const siglas = usaSiglas(todos.map((x) => x.nome));
	const linha = (l: LivroSai, c: Codigo): string => {
		const nome = todos.find((x) => x.l === l && x.c === c)!.nome;
		const lido = doNome(nome.endsWith(` [${l.titulo}]`) ? nome.slice(0, -l.titulo.length - 3) : nome, c.pai, siglas);
		// só quando o nome não chega para voltar ao mesmo código
		const desc = [c.descricao, lido.codigo === c.codigo && lido.nome === (c.nome || c.codigo) ? "" : `[UniQDA: código «${c.codigo}»; nome «${c.nome || c.codigo}»]`].filter((x) => x).join(" ");
		const cor = l.cores.get(c.codigo) ?? "";
		const dentro = [desc ? `<Description>${paraXml(desc)}</Description>` : "", ...(l.notas?.get(c.codigo) ?? []).map((g) => `<NoteRef targetGUID="${g}"/>`), ...l.codigos.filter((x) => x.pai === c.codigo).map((x) => linha(l, x))].filter((x) => x).join("\n");
		return `<Code guid="${guidCodigo(l.campo, c.codigo)}" name="${paraXml(nome)}" isCodable="true"${/^#[0-9a-f]{6}$/i.test(cor) ? ` color="${cor}"` : ""}>${dentro}</Code>`;
	};
	return `<Codes>\n${livros
		.filter((l) => l.codigos.length)
		.map((l) => {
			const ha = new Set(l.codigos.map((c) => c.codigo));
			return `<Code guid="${guid(`livro\u0001${l.campo}`)}" name="${paraXml(l.titulo)}" isCodable="false">\n${l.codigos.filter((c) => !c.pai || !ha.has(c.pai)).map((c) => linha(l, c)).join("\n")}\n</Code>`;
		})
		.join("\n")}\n</Codes>`;
}

export function escreverQdc(livros: LivroSai[]): string {
	return `<?xml version="1.0" encoding="utf-8"?>\n<CodeBook xmlns="urn:QDA-XML:codebook:1.0" origin="UniQDA">\n${escreverCodigosRefi(livros)}\n</CodeBook>\n`;
}
