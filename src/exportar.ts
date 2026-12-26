// Exportar um gráfico ou uma matriz para imagem: lê o que está desenhado e refá-lo em SVG, com fundo branco e
// texto escuro, para servir no papel qualquer que seja o tema do Obsidian.

const NS = "http://www.w3.org/2000/svg";
const xml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const TINTA = "#222222";

const cores: Record<string, string> = { "--background-modifier-border": "#bbbbbb", "--background-secondary": "#eeeeee", "--text-muted": "#555555", "--text-normal": TINTA };

/** Texto de um nó, palavra a palavra, agrupado pelas linhas em que o navegador o partiu. */
function textos(el: HTMLElement, x0: number, y0: number, out: string[]): void {
	const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
	for (let n = w.nextNode(); n; n = w.nextNode()) {
		const pai = n.parentElement!;
		if (!n.textContent?.trim() || pai.closest("svg")) continue;
		const cs = getComputedStyle(pai);
		const linhas: { top: number; esq: number; alt: number; t: string }[] = [];
		for (const m of n.textContent.matchAll(/\S+/g)) {
			const r = document.createRange();
			r.setStart(n, m.index!);
			r.setEnd(n, m.index! + m[0].length);
			const b = r.getBoundingClientRect();
			if (!b.width) continue;
			const u = linhas[linhas.length - 1];
			if (u && Math.abs(u.top - b.top) < 3) u.t += " " + m[0];
			else linhas.push({ top: b.top, esq: b.left, alt: b.height, t: m[0] });
		}
		// só as células de fundo escuro têm cor de texto própria
		const cor = (pai.closest("td") as HTMLElement | null)?.style.color ? "#ffffff" : TINTA;
		for (const l of linhas) out.push(`<text x="${(l.esq - x0).toFixed(1)}" y="${(l.top - y0 + l.alt * 0.78).toFixed(1)}" font-size="${parseFloat(cs.fontSize).toFixed(1)}" font-weight="${cs.fontWeight}" fill="${cor}">${xml(l.t)}</text>`);
	}
}

export function paraSvg(el: HTMLElement): { svg: string; largura: number; altura: number } {
	el.classList.add("uq-a-exportar");
	try {
		const caixa = el.getBoundingClientRect();
		const M = 12;
		const [x0, y0] = [caixa.left - M, caixa.top - M];
		const out: string[] = [];
		let [dir, fundo] = [0, 0];
		const alarga = (b: DOMRect) => {
			dir = Math.max(dir, b.right - x0 + M);
			fundo = Math.max(fundo, b.bottom - y0 + M);
		};
		for (const c of Array.from(el.querySelectorAll<HTMLElement>("td, th, .uq-g-quadro"))) {
			const b = c.getBoundingClientRect();
			if (!b.width) continue;
			alarga(b);
			const cor = c.style.backgroundColor;
			if (cor || c.tagName === "TD") out.push(`<rect x="${(b.left - x0).toFixed(1)}" y="${(b.top - y0).toFixed(1)}" width="${b.width.toFixed(1)}" height="${b.height.toFixed(1)}" fill="${cor || "none"}"${c.tagName === "TD" ? ' stroke="#cccccc" stroke-width="0.8"' : ""}/>`);
		}
		for (const s of Array.from(el.querySelectorAll<SVGElement>("svg"))) {
			const b = s.getBoundingClientRect();
			if (!b.width) continue;
			alarga(b);
			const n = s.cloneNode(true) as SVGElement;
			for (const [k, v] of [["x", b.left - x0], ["y", b.top - y0], ["width", b.width], ["height", b.height]] as const) n.setAttribute(k, v.toFixed(1));
			n.removeAttribute("style");
			n.removeAttribute("class");
			out.push(new XMLSerializer().serializeToString(n).replace(/var\((--[\w-]+)\)/g, (_, k: string) => cores[k] ?? TINTA));
		}
		for (const t of Array.from(el.querySelectorAll<HTMLElement>("span"))) if (t.getBoundingClientRect().width) alarga(t.getBoundingClientRect());
		textos(el, x0, y0, out);
		const [L, A] = [Math.ceil(dir), Math.ceil(fundo)];
		return { svg: `<svg xmlns="${NS}" width="${L}" height="${A}" viewBox="0 0 ${L} ${A}" font-family="sans-serif"><rect width="100%" height="100%" fill="#ffffff"/>${out.join("")}</svg>`, largura: L, altura: A };
	} finally {
		el.classList.remove("uq-a-exportar");
	}
}

/** PNG a três vezes o tamanho do ecrã, para impressão. */
export async function paraPng(el: HTMLElement, escala = 3): Promise<ArrayBuffer> {
	const { svg, largura, altura } = paraSvg(el);
	const e = Math.min(escala, 12000 / Math.max(largura, altura));
	const img = new Image();
	await new Promise<void>((sim, nao) => {
		img.onload = () => sim();
		img.onerror = () => nao(new Error("não foi possível desenhar a imagem"));
		img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
	});
	const c = document.createElement("canvas");
	[c.width, c.height] = [Math.round(largura * e), Math.round(altura * e)];
	c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
	const b = await new Promise<Blob | null>((sim) => c.toBlob(sim, "image/png"));
	if (!b) throw new Error("a imagem é grande demais; usa filtros ou o nível principal");
	return b.arrayBuffer();
}
