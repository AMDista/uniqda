// Memorandos: notas do vault, na pasta `_memorandos/` do projecto, ligadas pelo frontmatter a um código, a um
// documento, a uma passagem ou ao projecto. E os resumos do quadro caso × tema. Funções puras.

import { corpoDaNota, juntarMeta, lerTabelasMd, Livro, nomeBase, norm } from "./nucleo";

export const PASTA_MEMOS = "_memorandos";
export const F_RESUMOS = `${PASTA_MEMOS}/_resumos.md`;

export type LigacaoMemo = { a: "projecto" } | { a: "codigo"; livro: string; codigo: string; nome: string } | { a: "documento"; unidade: string } | { a: "passagem"; unidade: string; citacao: string; codigo?: string; livro?: string };

export interface Memo {
	caminho: string;
	titulo: string;
	ligado: string;
	livro: string;
	codigo: string;
	unidade: string;
	citacao: string;
	data: string;
	inicio: string;
}

export function lerMemo(caminho: string, texto: string): Memo | null {
	const { corpo, meta } = corpoDaNota(texto);
	const s = (k: string) => (meta[k] === undefined || meta[k] === null ? "" : String(meta[k]));
	if (s("tipo") !== "memorando") return null;
	const linhas = corpo.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith(">"));
	const t = linhas.find((l) => l.startsWith("# "));
	return { caminho, titulo: t?.slice(2).trim() || nomeBase(caminho), ligado: s("ligado_a") || "projecto", livro: s("livro"), codigo: s("codigo"), unidade: s("unidade"), citacao: s("citacao"), data: s("data"), inicio: linhas.filter((l) => l !== t).join(" ").slice(0, 200) };
}

export function mesmaLigacao(m: Memo, l: LigacaoMemo): boolean {
	if (m.ligado !== l.a) return false;
	if (l.a === "codigo") return m.livro === l.livro && m.codigo === l.codigo;
	if (l.a === "documento") return m.unidade === l.unidade;
	if (l.a === "passagem") return m.unidade === l.unidade && m.citacao === l.citacao;
	return false; // do projecto pode haver muitos
}

/** Nome do ficheiro e texto de um memorando novo. */
export function novoMemo(l: LigacaoMemo, data: string): { nome: string; texto: string } {
	const curto = (s: string, n: number) => (s.length > n ? s.slice(0, n).replace(/\s+\S*$/, "") + "…" : s);
	const titulo = l.a === "projecto" ? `Memorando de ${data}` : l.a === "codigo" ? `Código ${l.codigo}${l.nome && l.nome !== l.codigo ? ` ${l.nome}` : ""}` : l.a === "documento" ? `Documento ${l.unidade}` : `${l.unidade} ${curto(l.citacao.replace(/\s+/g, " "), 50)}`;
	const { a, ...resto } = l;
	const meta: Record<string, string> = { tipo: "memorando", ligado_a: a, data };
	for (const [k, v] of Object.entries(resto)) if (v && k !== "nome") meta[k] = v as string;
	const citacao = l.a === "passagem" ? `\n${l.citacao.split("\n").map((x) => `> ${x}`).join("\n")}\n` : "";
	return { nome: titulo.replace(/[\\/:*?"<>|#^[\]\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 90), texto: juntarMeta(`\n# ${titulo}\n${citacao}\n`, meta) };
}

/** Um código mudou de identificador: o memorando acompanha. */
export function mudarMemo(texto: string, livro: string, mapa: Map<string, string>): string {
	const { meta } = corpoDaNota(texto);
	const novo = String(meta["livro"] ?? "") === livro ? mapa.get(String(meta["codigo"] ?? "")) : undefined;
	return novo ? juntarMeta(texto, { codigo: novo }) : texto;
}

// ---------- resumos do quadro ----------

export interface Resumo {
	caso: string;
	campo: string;
	codigo: string;
	texto: string;
}

const CAB = ["Caso", "Campo", "Código", "Resumo"];

export function lerResumos(texto: string | null): Resumo[] {
	const t = lerTabelasMd(texto ?? "").find((x) => CAB.every((h) => x.cab.map(norm).includes(norm(h))));
	if (!t) return [];
	const [a, b, c, d] = CAB.map((h) => t.cab.map(norm).indexOf(norm(h)));
	return t.linhas.map((l) => ({ caso: l.celulas[a] ?? "", campo: l.celulas[b] ?? "", codigo: l.celulas[c] ?? "", texto: (l.celulas[d] ?? "").replace(/<br>/g, "\n") }));
}

function escreverResumos(l: Resumo[]): string {
	const cel = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim();
	return ["# Resumos por caso e tema", "", "Escritos no separador «Quadro» do UniQDA.", "", `| ${CAB.join(" | ")} |`, "|:--|:--|:--|:--|", ...l.map((r) => `| ${[r.caso, r.campo, r.codigo, r.texto].map(cel).join(" | ")} |`), ""].join("\n");
}

/** Grava um resumo; vazio, retira-o. */
export function porResumo(texto: string | null, r: Resumo): string {
	const l = lerResumos(texto);
	const i = l.findIndex((x) => x.caso === r.caso && x.campo === r.campo && x.codigo === r.codigo);
	if (!r.texto.trim()) return escreverResumos(l.filter((_, j) => j !== i));
	if (i >= 0) l[i] = r;
	else l.push(r);
	return escreverResumos(l);
}

export function mudarResumos(texto: string, campos: Set<string>, _livro: Livro, mapa: Map<string, string>): string {
	const l = lerResumos(texto);
	if (!l.some((r) => campos.has(r.campo) && mapa.has(r.codigo))) return texto;
	const out: Resumo[] = [];
	for (const r of l) {
		const n = campos.has(r.campo) ? { ...r, codigo: mapa.get(r.codigo) ?? r.codigo } : r;
		const ha = out.find((x) => x.caso === n.caso && x.campo === n.campo && x.codigo === n.codigo);
		// códigos fundidos: ficam os dois resumos
		if (ha) ha.texto = `${ha.texto}\n${n.texto}`;
		else out.push(n);
	}
	return escreverResumos(out);
}
