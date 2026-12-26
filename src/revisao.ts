// Revisão das propostas dos codificadores: estado, amostra de confirmação, codificação final e
// aplicação às tabelas. Funções puras, sem Obsidian.

import { conjunto } from "./acordo";
import { Campo, junta, lerTabelasMd, norm, Projeto, Registo } from "./nucleo";

export type EstadoCaso = "aberto" | "em discussão" | "decidido" | "divergência aceite";
export const ESTADOS: EstadoCaso[] = ["aberto", "em discussão", "decidido", "divergência aceite"];

export interface Decisao {
	data: string;
	unidade: string;
	campo: string;
	estado: EstadoCaso;
	/** Codificador adoptado, `acordo`, `manual` ou `reverter`. */
	origem: string;
	codigos: string[];
	nota: string;
}

const k = (u: string, c: string) => `${u}\u0001${c}`;
const cel = (s: string) => (s ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ").trim() || "—";

export const CAB_DECISOES = "| Data | Unidade | Campo | Estado | Origem | Códigos | Nota |\n|:--|:--|:--|:--|:--|:--|:--|\n";

export function lerDecisoes(texto: string | null): Decisao[] {
	if (!texto) return [];
	const t = lerTabelasMd(texto).find((x) => ["unidade", "campo", "estado"].every((h) => x.cab.map(norm).includes(h)));
	if (!t) return [];
	const i = (h: string) => t.cab.map(norm).indexOf(h);
	const [id, iu, ic, ie, io, icod, in_] = ["data", "unidade", "campo", "estado", "origem", "codigos", "nota"].map(i);
	const v = (l: string[], j: number) => (j >= 0 ? (l[j] ?? "").trim() : "");
	const vazio = (s: string) => !s || s === "—";
	return t.linhas.map((l) => ({
		data: v(l.celulas, id),
		unidade: v(l.celulas, iu),
		campo: v(l.celulas, ic),
		estado: (ESTADOS as string[]).includes(v(l.celulas, ie)) ? (v(l.celulas, ie) as EstadoCaso) : "aberto",
		origem: v(l.celulas, io),
		codigos: vazio(v(l.celulas, icod)) ? [] : v(l.celulas, icod).split(/\s*;\s*/).filter((x) => x),
		nota: vazio(v(l.celulas, in_)) ? "" : v(l.celulas, in_),
	}));
}

/** Acrescenta uma decisão ao fim do registo (cria o cabeçalho se for o primeiro). */
export function acrescentarDecisao(texto: string | null, d: Decisao): string {
	const linha = `| ${cel(d.data)} | ${cel(d.unidade)} | ${cel(d.campo)} | ${d.estado} | ${cel(d.origem)} | ${d.codigos.length ? d.codigos.join("; ") : "—"} | ${cel(d.nota)} |`;
	if (!texto || !lerDecisoes(texto).length && !/\|\s*Unidade\s*\|/.test(texto)) {
		return `# Registo de decisões da revisão\n\nCada linha é uma decisão; o estado de um caso é a última linha dele. Não editar à mão.\n\n${CAB_DECISOES}${linha}\n`;
	}
	return texto.replace(/\s*$/, "") + "\n" + linha + "\n";
}

/** Última decisão de cada (unidade, campo). */
export function estadoActual(ds: Decisao[]): Map<string, Decisao> {
	const m = new Map<string, Decisao>();
	for (const d of ds) m.set(k(d.unidade, d.campo), d);
	return m;
}

/** Gerador pseudo-aleatório determinístico (mulberry32). */
export function aleatorio(semente: number): () => number {
	let a = semente >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export interface Contexto {
	proj: Projeto;
	/** Codificadores com papel `decide` que têm propostas. */
	decide: string[];
	/** Todos os codificadores com propostas (decide primeiro). */
	todos: string[];
	campos: string[];
}

export function contexto(proj: Projeto): Contexto {
	const comP = proj.esquema.codificadores.filter((c) => proj.propostas.has(c.id));
	const usados = new Set<string>();
	for (const porU of proj.propostas.values()) for (const porC of porU.values()) for (const c of porC.keys()) usados.add(c);
	return {
		proj,
		decide: comP.filter((c) => c.papel === "decide").map((c) => c.id),
		todos: [...comP.filter((c) => c.papel === "decide"), ...comP.filter((c) => c.papel === "pista")].map((c) => c.id),
		campos: proj.esquema.campos.filter((c) => c.tipo === "codigo" && usados.has(c.id)).map((c) => c.id),
	};
}

/** Conjunto em que os codificadores `decide` concordam (se todos os que codificaram concordam), ou `null`. */
export function acordoDecide(cx: Contexto, unidade: string, campo: string): string[] | null {
	const s = cx.decide.map((c) => conjunto(cx.proj, c, unidade, campo)).filter((x): x is string[] => x !== null);
	if (s.length < 2) return s.length === 1 && cx.decide.length === 1 ? s[0] : null;
	const a = s[0].join(";");
	return s.every((x) => x.join(";") === a) ? s[0] : null;
}

/** Amostra de confirmação: fracção dos casos em acordo, estratificada por caso e campo, determinística. */
export function sortearAmostra(cx: Contexto, fraccao: number, semente: number): { unidade: string; campo: string }[] {
	const estratos = new Map<string, { unidade: string; campo: string }[]>();
	for (const r of cx.proj.registos) {
		for (const c of cx.campos) {
			if (acordoDecide(cx, r.id, c) === null) continue;
			const e = `${r.caso}\u0001${c}`;
			if (!estratos.has(e)) estratos.set(e, []);
			estratos.get(e)!.push({ unidade: r.id, campo: c });
		}
	}
	const rnd = aleatorio(semente);
	const out: { unidade: string; campo: string }[] = [];
	for (const e of [...estratos.keys()].sort()) {
		const l = estratos.get(e)!;
		for (let i = l.length - 1; i > 0; i--) {
			const j = Math.floor(rnd() * (i + 1));
			[l[i], l[j]] = [l[j], l[i]];
		}
		out.push(...l.slice(0, Math.ceil(l.length * fraccao)));
	}
	return out;
}

export function amostraMarkdown(a: { unidade: string; campo: string }[], fraccao: number, semente: number): string {
	return `# Amostra de confirmação\n\nSorteada uma vez (fracção ${fraccao}, semente ${semente}, estratificada por caso e campo). Não editar à mão.\n\n| Unidade | Campo |\n|:--|:--|\n${a.map((x) => `| ${x.unidade} | ${x.campo} |`).join("\n")}\n`;
}

export function lerAmostra(texto: string | null): { unidade: string; campo: string }[] | null {
	if (!texto) return null;
	const t = lerTabelasMd(texto).find((x) => x.cab.map(norm).includes("unidade") && x.cab.map(norm).includes("campo"));
	return t ? t.linhas.map((l) => ({ unidade: l.celulas[0].trim(), campo: l.celulas[1].trim() })) : null;
}

export type TipoCaso = "rever" | "confirmar" | "acordo" | "sem propostas";

export interface Caso {
	unidade: string;
	campo: string;
	tipo: TipoCaso;
	estado: EstadoCaso | "acordo";
	/** Conjunto final se o caso está fechado (decisão ou acordo fora da amostra), senão `null`. */
	final: string[] | null;
	decisao?: Decisao;
}

/** Estado de cada (unidade, campo) a partir das propostas, da amostra e das decisões. */
export function casos(cx: Contexto, amostra: { unidade: string; campo: string }[], ds: Decisao[]): Map<string, Caso> {
	const act = estadoActual(ds);
	const am = new Set(amostra.map((x) => k(x.unidade, x.campo)));
	const out = new Map<string, Caso>();
	for (const r of cx.proj.registos) {
		for (const c of cx.campos) {
			const temP = cx.todos.some((x) => conjunto(cx.proj, x, r.id, c) !== null);
			const ac = acordoDecide(cx, r.id, c);
			const tipo: TipoCaso = !temP ? "sem propostas" : ac === null ? "rever" : am.has(k(r.id, c)) ? "confirmar" : "acordo";
			const d = act.get(k(r.id, c));
			let caso: Caso;
			if (d && d.origem !== "reverter" && (d.estado === "decidido" || d.estado === "divergência aceite")) caso = { unidade: r.id, campo: c, tipo, estado: d.estado, final: d.codigos, decisao: d };
			else if (d && d.estado === "em discussão") caso = { unidade: r.id, campo: c, tipo, estado: "em discussão", final: null, decisao: d };
			else if (tipo === "acordo") caso = { unidade: r.id, campo: c, tipo, estado: "acordo", final: ac };
			else caso = { unidade: r.id, campo: c, tipo, estado: "aberto", final: null, decisao: d };
			out.set(k(r.id, c), caso);
		}
	}
	return out;
}

export const chaveCaso = k;

/** Taxa de correcção: proporção de casos fechados por decisão em que o final difere da proposta do codificador. */
export function taxaCorreccao(cx: Contexto, cs: Map<string, Caso>, cod: string, campo: string): { n: number; alterados: number } {
	let n = 0;
	let alterados = 0;
	for (const c of cs.values()) {
		if (c.campo !== campo || !c.decisao || c.final === null) continue;
		const p = conjunto(cx.proj, cod, c.unidade, campo);
		if (p === null) continue;
		n++;
		if (p.join(";") !== [...c.final].sort().join(";")) alterados++;
	}
	return { n, alterados };
}

// ---------- escrever nas tabelas de dados ----------

/** Separa uma linha de tabela em células com as posições no texto bruto (respeita `\|` e `[[a|b]]`). */
function segmentos(linha: string): { ini: number; fim: number }[] {
	const out: { ini: number; fim: number }[] = [];
	let i = linha.indexOf("|");
	if (i < 0) return out;
	let ini = i + 1;
	let lig = 0;
	for (let j = ini; j < linha.length; j++) {
		const ch = linha[j];
		if (ch === "\\") {
			j++;
			continue;
		}
		if (linha.startsWith("[[", j)) {
			lig++;
			j++;
			continue;
		}
		if (lig && linha.startsWith("]]", j)) {
			lig--;
			j++;
			continue;
		}
		if (ch === "|" && !lig) {
			out.push({ ini, fim: j });
			ini = j + 1;
		}
	}
	if (linha.slice(ini).trim()) out.push({ ini, fim: linha.length });
	return out;
}

const nomesDoCampo = (c: Campo) => [c.id, c.nome, ...c.alias].map(norm);

/**
 * Escreve os códigos de um campo na linha `linhaN` (1-based) de uma tabela de dados, sem tocar nas
 * outras células. Se a tabela não tiver a coluna do campo, acrescenta-a no fim (com «—» nas outras linhas).
 */
export function escreverCelulaCodigos(texto: string, linhaN: number, campo: Campo, codigos: string[]): { texto: string; erro?: string } {
	if (campo.colunas.length) return { texto, erro: `O campo «${campo.nome}» usa colunas em sequência e não se edita aqui.` };
	const eol = texto.includes("\r\n") ? "\r\n" : "\n";
	const L = texto.split(/\r?\n/);
	const t = lerTabelasMd(texto).find((x) => x.linhas.some((l) => l.n === linhaN));
	if (!t) return { texto, erro: `A linha ${linhaN} não pertence a nenhuma tabela.` };
	const valor = codigos.length ? codigos.join("; ") : "—";
	let col = t.cab.map(norm).findIndex((h) => nomesDoCampo(campo).includes(h));
	if (col < 0) {
		const junta1 = (s: string, v: string) => {
			const b = s.replace(/\s+$/, "");
			return b.endsWith("|") ? `${b} ${v} |` : `${b} | ${v} |`;
		};
		L[t.inicio - 1] = junta1(L[t.inicio - 1], campo.nome);
		L[t.inicio] = junta1(L[t.inicio], ":--");
		for (const l of t.linhas) L[l.n - 1] = junta1(L[l.n - 1], "—");
		col = t.cab.length;
	}
	const linha = L[linhaN - 1];
	const seg = segmentos(linha)[col];
	if (!seg) return { texto, erro: `A linha ${linhaN} não tem a célula ${col + 1}.` };
	L[linhaN - 1] = linha.slice(0, seg.ini) + ` ${valor} ` + linha.slice(seg.fim);
	return { texto: L.join(eol) };
}

/** Alterações a fazer nas tabelas: ficheiro → lista de (registo, campo, códigos). Só onde o valor muda. */
export function planoAplicacao(proj: Projeto, cs: Map<string, Caso>): Map<string, { reg: Registo; campo: Campo; codigos: string[] }[]> {
	const porId = new Map(proj.registos.map((r) => [r.id, r]));
	const out = new Map<string, { reg: Registo; campo: Campo; codigos: string[] }[]>();
	for (const c of cs.values()) {
		if (c.final === null) continue;
		const reg = porId.get(c.unidade);
		const campo = proj.esquema.campos.find((x) => x.id === c.campo);
		if (!reg || !campo) continue;
		const novo = [...c.final].sort();
		const antigo = [...(reg.cods[c.campo] ?? [])].sort();
		if (novo.join(";") === antigo.join(";")) continue;
		if (!out.has(reg.ficheiro)) out.set(reg.ficheiro, []);
		out.get(reg.ficheiro)!.push({ reg, campo, codigos: novo });
	}
	return out;
}

export function pastaRevisao(proj: Projeto): string {
	return junta(proj.pasta, proj.esquema.revisao?.pasta ?? "_revisao");
}
