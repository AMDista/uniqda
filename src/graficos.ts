// Desenho das vistas gráficas: tabelas de calor e SVG simples, sem bibliotecas. Recebem os dados já
// calculados (vistas.ts) e funções para os rótulos, e chamam `aoClicar` quando se clica numa célula,
// barra ou seta, para a vista levar às ocorrências correspondentes.

import { ArestaRede, MapaCaso, ComposicaoCaso, Matriz, ModoMatriz, NoRede, chaveCelula, percentagem } from "./vistas";

const SVG = "http://www.w3.org/2000/svg";

const PALETA = ["#4e79a7", "#f28e2b", "#59a14f", "#b07aa1", "#e15759", "#76b7b2", "#edc948", "#9c755f", "#ff9da7", "#bab0ac"];
export const cor = (i: number): string => PALETA[i % PALETA.length];

function svg(pai: Element, tag: string, atributos: Record<string, string | number> = {}, texto?: string): SVGElement {
	const e = document.createElementNS(SVG, tag) as SVGElement;
	for (const [k, v] of Object.entries(atributos)) e.setAttribute(k, String(v));
	if (texto !== undefined) e.textContent = texto;
	pai.appendChild(e);
	return e;
}

function legenda(el: HTMLElement, itens: [string, string][]): void {
	const leg = el.createDiv({ cls: "uq-g-leg" });
	for (const [rotulo, c] of itens) {
		const item = leg.createSpan({ cls: "uq-g-leg-item" });
		item.createSpan({ cls: "uq-g-quadro" }).style.backgroundColor = c;
		item.createSpan({ text: " " + rotulo });
	}
}

// ---------- continuidade ----------

export function desenharContinuidade(el: HTMLElement, periodos: string[], casos: MapaCaso[], rotulo: (k: string) => string, aoClicar?: (caso: string, chave: string, periodo: string) => void): void {
	if (!casos.length || !periodos.length) {
		el.createDiv({ cls: "uq-nota", text: "Sem registos com data legível nestes filtros." });
		return;
	}
	let maximo = 1;
	for (const m of casos) for (const d of Object.values(m.celulas)) for (const n of Object.values(d)) if (n > maximo) maximo = n;
	el.createDiv({
		cls: "uq-nota",
		text: `Cada mapa mostra os códigos de um caso por período. A cor é proporcional ao peso, na mesma escala para todos os casos (máximo de uma célula: ${maximo}). As células em branco são períodos sem registo, e podem ser lacuna das fontes.`,
	});
	for (const m of casos) {
		const caixa = el.createDiv({ cls: "uq-g-mapa" });
		const cab = caixa.createDiv({ cls: "uq-g-mapa-cab" });
		cab.createSpan({ cls: "uq-g-casa", text: m.caso });
		cab.createSpan({ cls: "uq-nota", text: ` ${m.total}${m.semData ? ` · ${m.semData} sem data` : ""}` });
		const tab = caixa.createEl("table", { cls: "uq-g-calor" });
		const th = tab.createEl("thead").createEl("tr");
		th.createEl("th", { text: "" });
		for (const d of periodos) th.createEl("th", { text: d.replace(/s$/, "") });
		const corpo = tab.createEl("tbody");
		for (const k of m.chaves) {
			const tr = corpo.createEl("tr");
			const rot = tr.createEl("th", { cls: "uq-g-rot", text: rotulo(k) });
			rot.setAttribute("title", rotulo(k));
			for (const d of periodos) {
				const n = m.celulas[k]?.[d] ?? 0;
				const td = tr.createEl("td", { cls: n ? "uq-g-cel" : "uq-g-vazia", text: n ? String(n) : "" });
				if (!n) continue;
				const a = 0.12 + 0.88 * Math.sqrt(n / maximo);
				td.style.backgroundColor = `rgba(78, 121, 167, ${a.toFixed(2)})`;
				td.style.color = a > 0.55 ? "#fff" : "";
				td.setAttribute("title", `${m.caso} · ${rotulo(k)} · ${d}: ${n}`);
				if (aoClicar) td.onclick = () => aoClicar(m.caso, k, d);
			}
		}
	}
}

// ---------- composição por tempo ----------

export function desenharComposicao(el: HTMLElement, periodos: string[], chaves: string[], casos: ComposicaoCaso[], rotulo: (k: string) => string, aoClicar?: (caso: string, periodo: string, chave: string) => void, relativo = false): void {
	if (!casos.length || !periodos.length) {
		el.createDiv({ cls: "uq-nota", text: "Sem registos com data legível nestes filtros." });
		return;
	}
	legenda(el, chaves.map((k, i) => [rotulo(k), cor(i)] as [string, string]));
	el.createDiv({ cls: "uq-nota", text: relativo ? "Cada barra reparte por 100 % os códigos atribuídos no período; o número por cima é o total deles (N). Um registo com vários códigos conta em cada um." : "A altura de cada barra é o peso do período, na escala própria de cada caso (o máximo vem indicado). A cor é o código." });
	const grelha = el.createDiv({ cls: "uq-g-composicao" });
	for (const m of casos) {
		const caixa = grelha.createDiv({ cls: "uq-g-mapa" });
		const cab = caixa.createDiv({ cls: "uq-g-mapa-cab" });
		const soma = (d: string) => Object.values(m.celulas[d] ?? {}).reduce((a, b) => a + b, 0);
		const maximo = Math.max(1, ...periodos.map(soma));
		cab.createSpan({ cls: "uq-g-casa", text: m.caso });
		cab.createSpan({ cls: "uq-nota", text: relativo ? ` ${m.total} registos` : ` ${m.total} · máximo por período: ${maximo}` });
		const L = 34;
		const H = 120;
		const base = H + (relativo ? 14 : 4);
		const W = L + periodos.length * L;
		// tamanho próprio, e não o da janela: com um só período a barra ficava maior do que o ecrã
		const s = svg(caixa, "svg", { viewBox: `0 0 ${W} ${base + 22}`, class: "uq-g-barras", preserveAspectRatio: "xMinYMin meet", style: `width: ${Math.round(W * 1.4)}px` });
		svg(s, "line", { x1: 0, y1: base, x2: W, y2: base, stroke: "var(--background-modifier-border)" });
		periodos.forEach((d, i) => {
			const x = L / 2 + i * L;
			let y = base;
			chaves.forEach((k, j) => {
				const n = m.celulas[d]?.[k] ?? 0;
				if (!n) return;
				const h = (n / (relativo ? soma(d) : maximo)) * H;
				y -= h;
				const r = svg(s, "rect", { x, y, width: L - 6, height: h, fill: cor(j), class: "uq-g-barra" });
				svg(r, "title", {}, `${m.caso} · ${d} · ${rotulo(k)}: ${n}${relativo ? ` de ${soma(d)} (${pct((100 * n) / soma(d), 1)})` : ""}`);
				if (aoClicar) (r as unknown as HTMLElement).onclick = () => aoClicar(m.caso, d, k);
			});
			if (relativo && soma(d)) svg(s, "text", { x: x + (L - 6) / 2, y: 9, "text-anchor": "middle", "font-size": 8, fill: "var(--text-muted)" }, String(soma(d)));
			svg(s, "text", { x: x + (L - 6) / 2, y: base + 14, "text-anchor": "middle", "font-size": 9, fill: "var(--text-muted)" }, d.replace(/s$/, ""));
		});
	}
}

// ---------- rede ----------

export function desenharRede(el: HTMLElement, nos: NoRede[], arestas: ArestaRede[], aoClicar?: (de: string, para: string, natureza: string) => void): void {
	if (!arestas.length) {
		el.createDiv({ cls: "uq-nota", text: "Nenhuma relação nos registos filtrados." });
		return;
	}
	const naturezas = [...new Set(arestas.map((a) => a.natureza))].sort((a, b) => a.localeCompare(b, "pt"));
	const corN = (n: string) => cor(naturezas.indexOf(n));
	legenda(el, naturezas.map((n) => [n, corN(n)] as [string, string]));
	el.createDiv({
		cls: "uq-nota",
		text: "A seta vai do caso que traz o recurso para o caso em cujo registo ele é usado. A espessura é o peso, e o círculo é maior quanto mais peso o caso tem. Os casos só nomeados numa relação ficam a tracejado.",
	});
	const usados = nos.filter((n) => arestas.some((a) => a.de === n.codigo || a.para === n.codigo));
	const W = 640;
	const H = 520;
	const R = Math.min(W, H) / 2 - 70;
	const pos: Record<string, { x: number; y: number; r: number }> = {};
	const maxPeso = Math.max(1, ...usados.map((n) => n.peso));
	usados.forEach((n, i) => {
		const ang = (2 * Math.PI * i) / usados.length - Math.PI / 2;
		pos[n.codigo] = { x: W / 2 + R * Math.cos(ang), y: H / 2 + R * Math.sin(ang), r: 9 + 17 * Math.sqrt(n.peso / maxPeso) };
	});
	const s = svg(el, "svg", { width: "100%", viewBox: `0 0 ${W} ${H}`, class: "uq-g-rede", preserveAspectRatio: "xMidYMid meet" });
	const defs = svg(s, "defs");
	naturezas.forEach((n, i) => {
		const m = svg(defs, "marker", { id: `uq-seta-${i}`, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 6, markerHeight: 6, orient: "auto-start-reverse" });
		svg(m, "path", { d: "M 0 0 L 10 5 L 0 10 z", fill: corN(n) });
	});
	const maxA = Math.max(1, ...arestas.map((a) => a.peso));
	const grupos: Record<string, ArestaRede[]> = {};
	for (const a of arestas) (grupos[[a.de, a.para].sort().join("|")] ??= []).push(a);
	for (const g of Object.values(grupos)) {
		g.forEach((a, i) => {
			const p = pos[a.de];
			const q = pos[a.para];
			if (!p || !q) return;
			const dx = q.x - p.x;
			const dy = q.y - p.y;
			const d = Math.hypot(dx, dy) || 1;
			const ux = dx / d;
			const uy = dy / d;
			const sx = p.x + ux * (p.r + 2);
			const sy = p.y + uy * (p.r + 2);
			const ex = q.x - ux * (q.r + 4);
			const ey = q.y - uy * (q.r + 4);
			const desvio = (i - (g.length - 1) / 2) * 26 + (a.de > a.para ? 10 : -10);
			const mx = (sx + ex) / 2 - uy * desvio;
			const my = (sy + ey) / 2 + ux * desvio;
			const c = svg(s, "path", { d: `M ${sx} ${sy} Q ${mx} ${my} ${ex} ${ey}`, fill: "none", stroke: corN(a.natureza), "stroke-width": (1 + 6 * Math.sqrt(a.peso / maxA)).toFixed(1), "stroke-opacity": 0.75, "marker-end": `url(#uq-seta-${naturezas.indexOf(a.natureza)})`, class: "uq-g-aresta" });
			svg(c, "title", {}, `${a.de} → ${a.para} · ${a.natureza}: peso ${a.peso} em ${a.linhas} linhas`);
			if (aoClicar) (c as unknown as HTMLElement).onclick = () => aoClicar(a.de, a.para, a.natureza);
		});
	}
	for (const n of usados) {
		const p = pos[n.codigo];
		const proprio = n.peso > 0;
		svg(s, "circle", { cx: p.x, cy: p.y, r: p.r, fill: proprio ? "var(--background-secondary)" : "none", stroke: "var(--text-muted)", "stroke-width": 1.5, "stroke-dasharray": proprio ? "0" : "3 3" });
		svg(s, "text", { x: p.x, y: p.y + 4, "text-anchor": "middle", "font-size": 11, "font-weight": 600, fill: "var(--text-normal)" }, n.codigo);
	}
	const tab = el.createEl("table", { cls: "uq-tab uq-g-tab-rede" });
	const cab = tab.createEl("thead").createEl("tr");
	for (const t of ["De", "Para", "Natureza", "Peso", "Linhas"]) cab.createEl("th", { text: t });
	const corpo = tab.createEl("tbody");
	for (const a of arestas) {
		const tr = corpo.createEl("tr");
		for (const v of [a.de, a.para, a.natureza, String(a.peso), String(a.linhas)]) tr.createEl("td", { text: v });
		if (aoClicar) tr.onclick = () => aoClicar(a.de, a.para, a.natureza);
	}
}

// ---------- matriz ----------

/** «12,5 %», com casas decimais só quando se pedem. */
const pct = (x: number, casas = 0): string => `${x > 0 && x < 0.5 && !casas ? "<1" : x.toFixed(casas).replace(".", ",")} %`;

export function desenharMatriz(el: HTMLElement, m: Matriz, rotL: (k: string) => string, rotC: (k: string) => string, aoClicar?: (linha: string, coluna: string) => void, modo: ModoMatriz = "contagem", nota?: string): void {
	if (!m.linhas.length || !m.colunas.length) {
		el.createDiv({ cls: "uq-nota", text: "Sem registos codificados nos dois campos, com estes filtros." });
		return;
	}
	const rel = modo === "contagem" ? null : modo;
	const valor = (l: string, c: string): number => (rel ? percentagem(m, l, c, rel) ?? 0 : m.celulas.get(chaveCelula(l, c)) ?? 0);
	const maximo = rel ? Math.max(...m.linhas.flatMap((l) => m.colunas.map((c) => valor(l, c)))) : m.maximo;
	el.createDiv({
		cls: "uq-nota",
		text: nota ?? (rel
			? `Cada célula é a percentagem dos registos da ${rel} que têm também o outro código. O N é o total de registos da ${rel}, incluindo os que não têm código no outro campo. Um registo com vários códigos conta em cada um, e por isso a soma pode passar de 100 %.`
			: `Cada célula é o peso dos registos com os dois códigos. A cor é proporcional ao peso (máximo: ${m.maximo})${m.semCodigo ? `; ${m.semCodigo} ficam de fora por não terem código num dos campos` : ""}. Um registo com vários códigos conta em cada um.`),
	});
	const tab = el.createEl("table", { cls: "uq-g-calor uq-g-matriz" });
	const cab = tab.createEl("thead").createEl("tr");
	cab.createEl("th", { text: "" });
	for (const c of m.colunas) cab.createEl("th", { cls: "uq-g-col", text: rotC(c) }).setAttribute("title", rotC(c));
	cab.createEl("th", { text: rel === "linha" ? "N" : rel ? "Todos" : "Σ" });
	const corpo = tab.createEl("tbody");
	for (const l of m.linhas) {
		const tr = corpo.createEl("tr");
		tr.createEl("th", { cls: "uq-g-rot", text: rotL(l) }).setAttribute("title", rotL(l));
		for (const c of m.colunas) {
			const n = m.celulas.get(chaveCelula(l, c)) ?? 0;
			const v = valor(l, c);
			const td = tr.createEl("td", { cls: n ? "uq-g-cel" : "uq-g-vazia", text: n ? (rel ? pct(v) : String(n)) : "" });
			if (!n) continue;
			const a = 0.12 + 0.88 * Math.sqrt(v / maximo);
			td.style.backgroundColor = `rgba(78, 121, 167, ${a.toFixed(2)})`;
			td.style.color = a > 0.55 ? "#fff" : "";
			td.setAttribute("title", `${rotL(l)} × ${rotC(c)}: ${n}${rel ? ` de ${rel === "linha" ? m.baseLinha.get(l) : m.baseColuna.get(c)} (${pct(v, 1)})` : ""}`);
			if (aoClicar) td.onclick = () => aoClicar(l, c);
		}
		tr.createEl("td", { cls: "uq-g-soma", text: rel === "linha" ? String(m.baseLinha.get(l) ?? 0) : rel ? pct((100 * (m.totalLinha.get(l) ?? 0)) / m.baseColunas) : String(m.totalLinha.get(l) ?? 0) });
	}
	const rod = corpo.createEl("tr");
	rod.createEl("th", { cls: "uq-g-rot", text: rel === "coluna" ? "N" : rel ? "Todos" : "Σ" });
	for (const c of m.colunas) rod.createEl("td", { cls: "uq-g-soma", text: rel === "coluna" ? String(m.baseColuna.get(c) ?? 0) : rel ? pct((100 * (m.totalColuna.get(c) ?? 0)) / m.baseLinhas) : String(m.totalColuna.get(c) ?? 0) });
	rod.createEl("td", { cls: "uq-g-soma", text: rel === "linha" ? String(m.baseLinhas) : rel ? String(m.baseColunas) : "" });
}

/** A matriz em linhas e colunas, para folha de cálculo. */
export function linhasMatriz(m: Matriz, rotL: (k: string) => string, rotC: (k: string) => string, modo: ModoMatriz): (string | number)[][] {
	const rel = modo === "contagem" ? null : modo;
	const v = (l: string, c: string) => (rel ? Number((percentagem(m, l, c, rel) ?? 0).toFixed(1)) : m.celulas.get(chaveCelula(l, c)) ?? 0);
	const sinal = rel ? ` (% da ${rel})` : "";
	return [
		["", ...m.colunas.map((c) => rotC(c) + sinal), rel === "coluna" ? "" : rel ? "N" : "Total"].slice(0, rel === "coluna" ? -1 : undefined),
		...m.linhas.map((l) => [rotL(l), ...m.colunas.map((c) => v(l, c)), ...(rel === "coluna" ? [] : [(rel ? m.baseLinha : m.totalLinha).get(l) ?? 0])]),
		...(rel === "linha" ? [] : [[rel ? "N" : "Total", ...m.colunas.map((c) => (rel ? m.baseColuna : m.totalColuna).get(c) ?? 0), ...(rel ? [] : [""])]]),
	];
}
