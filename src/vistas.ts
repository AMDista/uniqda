// Cálculos das vistas gráficas do UniQDA. Funcionam por papel de campo: nada aqui sabe o que é um
// «tipo» ou uma «figura». Quem escolhe os campos é o utilizador, na vista.

import { ascendentes, eixoPeriodos, Faceta, Livro, Projeto, Registo } from "./nucleo";

export type Nivel = "principal" | "detalhado";
export const CASO = "_caso";

export interface Opcao {
	id: string;
	rotulo: string;
}

/** Campos que se podem usar como linhas ou colunas: o caso e os campos de código. */
export function camposDeCodigo(proj: Projeto): Opcao[] {
	const out: Opcao[] = [];
	if (new Set(proj.registos.map((r) => r.caso)).size > 1) out.push({ id: CASO, rotulo: "Caso" });
	for (const c of proj.esquema.campos) if (c.papel === "codigo") out.push({ id: c.id, rotulo: c.nome });
	return out;
}

function livroDe(proj: Projeto, campo: string): Livro | undefined {
	const c = proj.esquema.campos.find((x) => x.id === campo);
	return c?.livro ? proj.livros.get(c.livro) : undefined;
}

/** Código de topo de um código (ele próprio, se não tiver pai). */
export function raizDe(livro: Livro | undefined, codigo: string): string {
	const asc = ascendentes(livro, codigo);
	return asc.length ? asc[asc.length - 1] : codigo;
}

/** Chaves de um registo num campo, ao nível pedido. O caso conta como um campo com uma só chave. */
export function chavesNivel(proj: Projeto, campo: string, nivel: Nivel, r: Registo): string[] {
	if (campo === CASO) return [r.caso];
	const livro = livroDe(proj, campo);
	const out: string[] = [];
	for (const x of r.cods[campo] ?? []) {
		const k = nivel === "principal" ? raizDe(livro, x) : x;
		if (!out.includes(k)) out.push(k);
	}
	return out;
}

/** Texto de uma chave: código e nome, se o livro o tiver. */
export function rotuloChave(proj: Projeto, campo: string, chave: string): string {
	if (campo === CASO) return chave;
	const n = livroDe(proj, campo)?.codigos.get(chave)?.nome;
	return n ? `${chave} ${n}` : chave;
}

/** Chaves de um campo na ordem do livro (e depois as restantes, por ordem alfabética). */
export function ordemChaves(proj: Projeto, campo: string, chaves: string[]): string[] {
	const livro = campo === CASO ? undefined : livroDe(proj, campo);
	const c = proj.esquema.campos.find((x) => x.id === campo);
	const ordem = livro?.ordem ?? c?.valores ?? [];
	const pos = (k: string) => {
		const i = ordem.indexOf(k);
		return i < 0 ? 1e9 : i;
	};
	return [...chaves].sort((a, b) => pos(a) - pos(b) || a.localeCompare(b, "pt", { numeric: true }));
}

/** Faceta e valor a filtrar quando se clica numa chave de um campo. */
export function facetaDe(fac: Faceta[], campo: string): Faceta | undefined {
	return fac.find((f) => f.id === campo);
}

type Peso = (r: Registo) => number;

// ---------- continuidade ----------

export interface MapaCaso {
	caso: string;
	chaves: string[];
	/** chave → período → peso */
	celulas: Record<string, Record<string, number>>;
	total: number;
	semData: number;
}

export function continuidade(proj: Projeto, regs: Registo[], campo: string, nivel: Nivel, w: Peso): { periodos: string[]; casos: MapaCaso[] } {
	const periodos = eixoPeriodos(regs, proj.esquema.tempoResolucao);
	const por = new Map<string, MapaCaso>();
	for (const r of regs) {
		const m = por.get(r.caso) ?? { caso: r.caso, chaves: [], celulas: {}, total: 0, semData: 0 };
		por.set(r.caso, m);
		const p = w(r);
		if (!r.periodo) {
			m.semData += p;
			continue;
		}
		const ks = chavesNivel(proj, campo, nivel, r);
		for (const k of ks.length ? ks : ["(sem código)"]) {
			const linha = (m.celulas[k] ??= {});
			linha[r.periodo] = (linha[r.periodo] ?? 0) + p;
		}
		m.total += p;
	}
	const casos = [...por.values()];
	for (const m of casos) {
		const tot = (k: string) => Object.values(m.celulas[k]).reduce((a, b) => a + b, 0);
		m.chaves = Object.keys(m.celulas).sort((a, b) => tot(b) - tot(a) || a.localeCompare(b, "pt"));
	}
	casos.sort((a, b) => b.total - a.total || a.caso.localeCompare(b.caso, "pt"));
	return { periodos, casos };
}

// ---------- composição por tempo (barras empilhadas) ----------

export interface ComposicaoCaso {
	caso: string;
	/** período → chave → peso */
	celulas: Record<string, Record<string, number>>;
	total: number;
}

export function composicao(proj: Projeto, regs: Registo[], campo: string, nivel: Nivel, w: Peso): { periodos: string[]; chaves: string[]; casos: ComposicaoCaso[] } {
	const periodos = eixoPeriodos(regs, proj.esquema.tempoResolucao);
	const por = new Map<string, ComposicaoCaso>();
	const todas = new Set<string>();
	for (const r of regs) {
		if (!r.periodo) continue;
		const m = por.get(r.caso) ?? { caso: r.caso, celulas: {}, total: 0 };
		por.set(r.caso, m);
		const ks = chavesNivel(proj, campo, nivel, r);
		const p = w(r);
		for (const k of ks.length ? ks : ["(sem código)"]) {
			todas.add(k);
			const d = (m.celulas[r.periodo] ??= {});
			d[k] = (d[k] ?? 0) + p;
		}
		m.total += p;
	}
	const casos = [...por.values()].sort((a, b) => b.total - a.total || a.caso.localeCompare(b.caso, "pt"));
	return { periodos, chaves: ordemChaves(proj, campo, [...todas]), casos };
}

// ---------- rede ----------

export interface ArestaRede {
	de: string;
	para: string;
	natureza: string;
	peso: number;
	linhas: number;
}
export interface NoRede {
	codigo: string;
	peso: number;
	emitido: number;
	recebido: number;
}

/** A relação `CASO:natureza` num registo do caso X diz que CASO trouxe esse recurso a X: a aresta vai de CASO para X. */
export function rede(regs: Registo[], campo: string, w: Peso): { nos: NoRede[]; arestas: ArestaRede[] } {
	const nos: Record<string, NoRede> = {};
	const arestas: Record<string, ArestaRede> = {};
	const no = (c: string): NoRede => (nos[c] ??= { codigo: c, peso: 0, emitido: 0, recebido: 0 });
	for (const r of regs) {
		no(r.caso).peso += w(r);
		for (const parte of (r.v[campo] ?? "").split(/\s*;\s*/)) {
			const i = parte.indexOf(":");
			if (i < 1) continue;
			const de = parte.slice(0, i).trim();
			const natureza = parte.slice(i + 1).trim();
			if (!de || !natureza || de === r.caso) continue;
			const a = (arestas[`${de}|${r.caso}|${natureza}`] ??= { de, para: r.caso, natureza, peso: 0, linhas: 0 });
			const p = w(r);
			a.peso += p;
			a.linhas += 1;
			no(de).emitido += p;
			no(r.caso).recebido += p;
		}
	}
	return {
		nos: Object.values(nos).sort((a, b) => b.peso - a.peso || a.codigo.localeCompare(b.codigo, "pt")),
		arestas: Object.values(arestas).sort((a, b) => b.peso - a.peso),
	};
}

// ---------- matriz ----------

export interface Matriz {
	linhas: string[];
	colunas: string[];
	celulas: Map<string, number>;
	totalLinha: Map<string, number>;
	totalColuna: Map<string, number>;
	maximo: number;
	semCodigo: number;
	/** Peso de todos os registos com o código da linha (ou da coluna), tenham ou não código no outro campo: a base das percentagens. */
	baseLinha: Map<string, number>;
	baseColuna: Map<string, number>;
	baseLinhas: number;
	baseColunas: number;
}

export type ModoMatriz = "contagem" | "linha" | "coluna";

/** Percentagem de uma célula sobre as unidades da linha ou da coluna; `null` sem base. */
export function percentagem(m: Matriz, linha: string, coluna: string, modo: "linha" | "coluna"): number | null {
	const base = modo === "linha" ? m.baseLinha.get(linha) : m.baseColuna.get(coluna);
	return base ? (100 * (m.celulas.get(chaveCelula(linha, coluna)) ?? 0)) / base : null;
}

export const chaveCelula = (l: string, c: string): string => `${l}\u0001${c}`;

/** Cruza dois campos (ou o caso): o peso de cada par linha × coluna. */
export function matriz(proj: Projeto, regs: Registo[], campoL: string, nivelL: Nivel, campoC: string, nivelC: Nivel, w: Peso): Matriz {
	const celulas = new Map<string, number>();
	const tl = new Map<string, number>();
	const tc = new Map<string, number>();
	const bl = new Map<string, number>();
	const bc = new Map<string, number>();
	let [bls, bcs] = [0, 0];
	let semCodigo = 0;
	for (const r of regs) {
		const ls = chavesNivel(proj, campoL, nivelL, r);
		const cs = chavesNivel(proj, campoC, nivelC, r);
		const p = w(r);
		for (const l of ls) bl.set(l, (bl.get(l) ?? 0) + p);
		for (const c of cs) bc.set(c, (bc.get(c) ?? 0) + p);
		if (ls.length) bls += p;
		if (cs.length) bcs += p;
		if (!ls.length || !cs.length) {
			semCodigo += p;
			continue;
		}
		for (const l of ls) {
			tl.set(l, (tl.get(l) ?? 0) + p);
			for (const c of cs) {
				const k = chaveCelula(l, c);
				celulas.set(k, (celulas.get(k) ?? 0) + p);
			}
		}
		for (const c of cs) tc.set(c, (tc.get(c) ?? 0) + p);
	}
	let maximo = 0;
	for (const v of celulas.values()) if (v > maximo) maximo = v;
	return {
		linhas: ordemChaves(proj, campoL, [...tl.keys()]),
		colunas: ordemChaves(proj, campoC, [...tc.keys()]),
		celulas,
		totalLinha: tl,
		totalColuna: tc,
		maximo,
		semCodigo,
		baseLinha: bl,
		baseColuna: bc,
		baseLinhas: bls,
		baseColunas: bcs,
	};
}
