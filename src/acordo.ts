// Acordo entre codificadores: cálculos puros sobre `Projeto.propostas`, sem Obsidian.

import { Projeto } from "./nucleo";

/** Conjunto de códigos de um codificador numa unidade e campo; `null` se não codificou a unidade nesse campo. */
export function conjunto(proj: Projeto, cod: string, unidade: string, campo: string): string[] | null {
	const l = proj.propostas.get(cod)?.get(unidade)?.get(campo);
	return l ? [...new Set(l.map((x) => x.codigo))].sort() : null;
}

const chave = (s: string[]): string => s.join("\u0001");

export function jaccard(a: string[], b: string[]): number {
	const A = new Set(a);
	const B = new Set(b);
	const uniao = new Set([...A, ...B]).size;
	if (!uniao) return 1;
	let inter = 0;
	for (const x of A) if (B.has(x)) inter++;
	return inter / uniao;
}

export type TipoDiscordancia = "igual" | "aContemB" | "bContemA" | "parcial" | "disjuntos";

export function tipoDiscordancia(a: string[], b: string[]): TipoDiscordancia {
	const A = new Set(a);
	const B = new Set(b);
	const aEmB = [...A].every((x) => B.has(x));
	const bEmA = [...B].every((x) => A.has(x));
	if (aEmB && bEmA) return "igual";
	if (bEmA) return "aContemB";
	if (aEmB) return "bContemA";
	return [...A].some((x) => B.has(x)) ? "parcial" : "disjuntos";
}

export interface AcordoPar {
	a: string;
	b: string;
	campo: string;
	/** Unidades codificadas pelos dois neste campo. */
	n: number;
	exacto: number;
	jaccard: number;
	tipos: Record<TipoDiscordancia, number>;
	/** Média de códigos por unidade de cada codificador (nas n unidades comuns). */
	mediaA: number;
	mediaB: number;
	/** Unidades em que discordam. */
	discordantes: string[];
}

/** Unidades do projecto pela ordem dos registos. */
const unidades = (proj: Projeto): string[] => proj.registos.map((r) => r.id).filter((x) => x);

export function acordoPar(proj: Projeto, a: string, b: string, campo: string): AcordoPar {
	const tipos: Record<TipoDiscordancia, number> = { igual: 0, aContemB: 0, bContemA: 0, parcial: 0, disjuntos: 0 };
	let n = 0;
	let jac = 0;
	let sa = 0;
	let sb = 0;
	const discordantes: string[] = [];
	for (const u of unidades(proj)) {
		const A = conjunto(proj, a, u, campo);
		const B = conjunto(proj, b, u, campo);
		if (!A || !B) continue;
		n++;
		jac += jaccard(A, B);
		sa += A.length;
		sb += B.length;
		const t = tipoDiscordancia(A, B);
		tipos[t]++;
		if (t !== "igual") discordantes.push(u);
	}
	return { a, b, campo, n, exacto: n ? tipos.igual / n : 0, jaccard: n ? jac / n : 0, tipos, mediaA: n ? sa / n : 0, mediaB: n ? sb / n : 0, discordantes };
}

export interface Padroes {
	campo: string;
	codificadores: string[];
	/** Unidades codificadas por todos. */
	n: number;
	/** Todos iguais. */
	unanime: number;
	/** Há um conjunto partilhado por mais de metade dos codificadores, sem unanimidade. */
	maioria: number;
	semMaioria: number;
	/** Quando todos menos um concordam, quantas vezes cada um fica de fora. */
	isolados: Record<string, number>;
}

export function padroes(proj: Projeto, cods: string[], campo: string): Padroes {
	const p: Padroes = { campo, codificadores: cods, n: 0, unanime: 0, maioria: 0, semMaioria: 0, isolados: Object.fromEntries(cods.map((c) => [c, 0])) };
	for (const u of unidades(proj)) {
		const s = cods.map((c) => conjunto(proj, c, u, campo));
		if (s.some((x) => x === null)) continue;
		p.n++;
		const conta = new Map<string, number>();
		for (const x of s) conta.set(chave(x!), (conta.get(chave(x!)) ?? 0) + 1);
		const max = Math.max(...conta.values());
		if (max === cods.length) p.unanime++;
		else if (max * 2 > cods.length) p.maioria++;
		else p.semMaioria++;
		if (cods.length >= 3 && max === cods.length - 1) {
			s.forEach((x, i) => {
				if (conta.get(chave(x!)) === 1) p.isolados[cods[i]]++;
			});
		}
	}
	return p;
}

export interface LinhaMatriz {
	codigo: string;
	ambos: number;
	soA: number;
	soB: number;
}

/** Presença de cada código em A e em B, nas unidades que os dois codificaram. */
export function matrizCodigos(proj: Projeto, a: string, b: string, campo: string): LinhaMatriz[] {
	const m = new Map<string, LinhaMatriz>();
	const linha = (c: string) => {
		if (!m.has(c)) m.set(c, { codigo: c, ambos: 0, soA: 0, soB: 0 });
		return m.get(c)!;
	};
	for (const u of unidades(proj)) {
		const A = conjunto(proj, a, u, campo);
		const B = conjunto(proj, b, u, campo);
		if (!A || !B) continue;
		for (const c of new Set([...A, ...B])) {
			const l = linha(c);
			if (A.includes(c) && B.includes(c)) l.ambos++;
			else if (A.includes(c)) l.soA++;
			else l.soB++;
		}
	}
	const campoDef = proj.esquema.campos.find((c) => c.id === campo);
	const ordem = campoDef?.livro ? proj.livros.get(campoDef.livro)?.ordem ?? [] : [];
	const pos = (c: string) => (ordem.indexOf(c) < 0 ? 1e9 : ordem.indexOf(c));
	return [...m.values()].sort((x, y) => pos(x.codigo) - pos(y.codigo) || x.codigo.localeCompare(y.codigo));
}

/** Distância MASI (Passonneau 2006): 1 − Jaccard × monotonia (1 igual, 2/3 subconjunto, 1/3 sobreposição, 0 disjuntos). */
export function distanciaMasi(a: string[], b: string[]): number {
	if (!a.length && !b.length) return 0;
	const t = tipoDiscordancia(a, b);
	const m = t === "igual" ? 1 : t === "aContemB" || t === "bContemA" ? 2 / 3 : t === "parcial" ? 1 / 3 : 0;
	return 1 - jaccard(a, b) * m;
}

/**
 * α de Krippendorff com distância MASI, para valores que são conjuntos de códigos.
 * Só entram unidades com pelo menos dois codificadores. Devolve `null` se não houver variação esperada.
 */
export function alfaMasi(proj: Projeto, cods: string[], campo: string): { alfa: number | null; n: number; unidades: number } {
	const porUnidade: string[][][] = [];
	for (const u of unidades(proj)) {
		const vs = cods.map((c) => conjunto(proj, c, u, campo)).filter((x): x is string[] => x !== null);
		if (vs.length >= 2) porUnidade.push(vs);
	}
	const todos = porUnidade.flat();
	const n = todos.length;
	if (n < 2) return { alfa: null, n, unidades: porUnidade.length };
	// distâncias por par de valores distintos (cache por chave)
	const cache = new Map<string, number>();
	const d = (x: string[], y: string[]) => {
		const k = chave(x) + "\u0002" + chave(y);
		let v = cache.get(k);
		if (v === undefined) cache.set(k, (v = distanciaMasi(x, y)));
		return v;
	};
	let Do = 0;
	for (const vs of porUnidade) {
		let s = 0;
		for (let i = 0; i < vs.length; i++) for (let j = 0; j < vs.length; j++) if (i !== j) s += d(vs[i], vs[j]);
		Do += s / (vs.length - 1);
	}
	Do /= n;
	// esperada: agrupar valores iguais para não fazer n² comparações
	const grupos = new Map<string, { v: string[]; k: number }>();
	for (const v of todos) {
		const g = grupos.get(chave(v));
		if (g) g.k++;
		else grupos.set(chave(v), { v, k: 1 });
	}
	const G = [...grupos.values()];
	let De = 0;
	for (const x of G) for (const y of G) if (x !== y) De += x.k * y.k * d(x.v, y.v);
	De /= n * (n - 1);
	return { alfa: De === 0 ? null : 1 - Do / De, n, unidades: porUnidade.length };
}

/** Quadros do acordo em Markdown, para exportar para o anexo. */
export function acordoMarkdown(proj: Projeto, campos: string[], cods: string[], comAlfa: boolean): string {
	const nome = (id: string) => proj.esquema.codificadores.find((c) => c.id === id)?.nome ?? id;
	const nomeCampo = (id: string) => proj.esquema.campos.find((c) => c.id === id)?.nome ?? id;
	const pct = (x: number) => `${Math.round(x * 100)} %`;
	const dec = (x: number) => x.toFixed(2).replace(".", ",");
	const L: string[] = [`# Acordo entre codificadores — ${proj.esquema.nome}`, "", `Codificadores: ${cods.map(nome).join(", ")}.`, ""];
	const pares: [string, string][] = [];
	for (let i = 0; i < cods.length; i++) for (let j = i + 1; j < cods.length; j++) pares.push([cods[i], cods[j]]);
	L.push("| Campo | Par | N | Acordo exacto | Jaccard médio | A contém B | B contém A | Sobreposição | Disjuntos |", "|:--|:--|--:|--:|--:|--:|--:|--:|--:|");
	for (const c of campos) {
		for (const [a, b] of pares) {
			const r = acordoPar(proj, a, b, c);
			L.push(`| ${nomeCampo(c)} | ${nome(a)} × ${nome(b)} | ${r.n} | ${pct(r.exacto)} | ${dec(r.jaccard)} | ${r.tipos.aContemB} | ${r.tipos.bContemA} | ${r.tipos.parcial} | ${r.tipos.disjuntos} |`);
		}
	}
	if (cods.length >= 3) {
		L.push("", "| Campo | N | Unânime | Maioria | Sem maioria | " + cods.map((c) => `Isolado: ${nome(c)}`).join(" | ") + " |", "|:--|--:|--:|--:|--:|" + cods.map(() => "--:|").join(""));
		for (const c of campos) {
			const p = padroes(proj, cods, c);
			L.push(`| ${nomeCampo(c)} | ${p.n} | ${p.unanime} | ${p.maioria} | ${p.semMaioria} | ` + cods.map((x) => p.isolados[x]).join(" | ") + " |");
		}
	}
	if (comAlfa) {
		L.push("", "α de Krippendorff com distância MASI (medida para conjuntos de códigos).", "", "| Campo | Unidades | Valores | α |", "|:--|--:|--:|--:|");
		for (const c of campos) {
			const r = alfaMasi(proj, cods, c);
			L.push(`| ${nomeCampo(c)} | ${r.unidades} | ${r.n} | ${r.alfa === null ? "—" : dec(r.alfa)} |`);
		}
	}
	return L.join("\n") + "\n";
}
