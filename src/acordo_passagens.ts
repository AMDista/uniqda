// Acordo por passagem: quantas passagens de um codificador têm, no outro, o mesmo código no mesmo sítio.
// Só contam as unidades que os dois codificaram no campo. Sem Obsidian.

import { segmentosDe } from "./codificacao";
import { leituraParcial, Projeto } from "./nucleo";

export interface AcordoPassagens {
	a: string;
	b: string;
	campo: string;
	/** Unidades ou documentos codificados pelos dois. */
	unidades: number;
	nA: number;
	nB: number;
	/** Passagens de A com par em B, e de B com par em A. */
	comA: number;
	comB: number;
	/** (comA + comB) / (nA + nB); `null` sem passagens. */
	acordo: number | null;
	/** Caracteres com o mesmo código nos dois, sobre os caracteres com esse código em algum deles. */
	texto: number | null;
	/** Códigos na unidade inteira, que não têm sítio para comparar. */
	inteiras: number;
	/** Unidades que um modelo de sugestões ainda não leu até ao fim; ficam de fora. */
	parciais: number;
	porCodigo: { codigo: string; nA: number; comA: number; nB: number; comB: number }[];
}

type Par = [number, number];

function unir(l: Par[]): Par[] {
	const out: Par[] = [];
	for (const [a, b] of [...l].sort((x, y) => x[0] - y[0])) {
		const u = out[out.length - 1];
		if (u && a <= u[1]) u[1] = Math.max(u[1], b);
		else out.push([a, b]);
	}
	return out;
}
const soma = (l: Par[]) => l.reduce((s, [a, b]) => s + b - a, 0);

/**
 * `limiar`: parte mínima em comum (caracteres comuns sobre os caracteres das duas passagens juntas).
 * Com 0, basta tocarem-se.
 */
export function acordoPassagens(proj: Projeto, textos: Map<string, string>, a: string, b: string, campo: string, limiar: number): AcordoPassagens {
	const r: AcordoPassagens = { a, b, campo, unidades: 0, nA: 0, nB: 0, comA: 0, comB: 0, acordo: null, texto: null, inteiras: 0, parciais: 0, porCodigo: [] };
	const m = new Map<string, { codigo: string; nA: number; comA: number; nB: number; comB: number }>();
	let [comum, uniao] = [0, 0];
	for (const { id } of proj.registos) {
		if (!proj.propostas.get(a)?.get(id)?.has(campo) || !proj.propostas.get(b)?.get(id)?.has(campo)) continue;
		if ([a, b].some((c) => leituraParcial(proj, c, id, campo))) {
			r.parciais++;
			continue;
		}
		r.unidades++;
		const porCod = new Map<string, [Par[], Par[]]>();
		[a, b].forEach((quem, lado) => {
			for (const s of segmentosDe(proj, quem, id, textos.get(id) ?? "")) {
				if (s.campo !== campo || s.perdido) continue;
				if (!s.citacao) {
					r.inteiras++;
					continue;
				}
				const x = porCod.get(s.codigo) ?? ([[], []] as [Par[], Par[]]);
				porCod.set(s.codigo, x);
				if (!x[lado].some(([i, f]) => i === s.ini && f === s.fim)) x[lado].push([s.ini, s.fim]);
			}
		});
		for (const [codigo, [A, B]] of porCod) {
			const par = (x: Par, l: Par[]) =>
				l.some((y) => {
					const c = Math.min(x[1], y[1]) - Math.max(x[0], y[0]);
					return c > 0 && c / (x[1] - x[0] + y[1] - y[0] - c) >= limiar;
				});
			const l = m.get(codigo) ?? { codigo, nA: 0, comA: 0, nB: 0, comB: 0 };
			m.set(codigo, l);
			l.nA += A.length;
			l.nB += B.length;
			l.comA += A.filter((x) => par(x, B)).length;
			l.comB += B.filter((x) => par(x, A)).length;
			const [ua, ub, u] = [soma(unir(A)), soma(unir(B)), soma(unir([...A, ...B]))];
			comum += ua + ub - u;
			uniao += u;
		}
	}
	for (const l of m.values()) {
		r.nA += l.nA;
		r.nB += l.nB;
		r.comA += l.comA;
		r.comB += l.comB;
	}
	if (r.nA + r.nB) r.acordo = (r.comA + r.comB) / (r.nA + r.nB);
	if (uniao) r.texto = comum / uniao;
	const livro = proj.livros.get(proj.esquema.campos.find((c) => c.id === campo)?.livro ?? "");
	const pos = (c: string) => livro?.ordem.indexOf(c) ?? -1;
	r.porCodigo = [...m.values()].sort((x, y) => pos(x.codigo) - pos(y.codigo));
	return r;
}
