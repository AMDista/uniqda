// Separador «Acordo»: acordo entre codificadores, por campo e por par.

import { acordoMarkdown, acordoPar, alfaMasi, conjunto, matrizCodigos, padroes } from "./acordo";
import { Projeto } from "./nucleo";
import { acordoPassagens } from "./acordo_passagens";

export interface EstadoAcordo {
	campo: string;
	a: string;
	b: string;
	alfa: boolean;
	/** Mostrar a lista das unidades em que o par discorda. */
	lista: boolean;
	/** Parte mínima em comum para duas passagens contarem como a mesma (0 = basta tocarem-se). */
	limiar: number;
}

const pct = (x: number) => `${Math.round(x * 100)} %`;
const dec = (x: number) => x.toFixed(2).replace(".", ",");

/** Texto de ajuda de um código: «A1 · Nome — descrição». */
export function dicaCodigo(proj: Projeto, campo: string, codigo: string): string {
	const c = proj.esquema.campos.find((x) => x.id === campo);
	const d = c?.livro ? proj.livros.get(c.livro)?.codigos.get(codigo) : undefined;
	if (!d) return codigo;
	return `${codigo} · ${d.nome}${d.descricao ? " — " + d.descricao : ""}`;
}

/** Escreve uma lista de códigos com o nome visível e a descrição ao passar o rato. */
export function chipsCodigos(pai: HTMLElement, proj: Projeto, campo: string, cods: string[] | null): void {
	if (cods === null) {
		pai.createSpan({ cls: "uq-nota", text: "sem passagem" });
		return;
	}
	if (!cods.length) {
		pai.createSpan({ cls: "uq-nota", text: "nenhum código" });
		return;
	}
	const c = proj.esquema.campos.find((x) => x.id === campo);
	const livro = c?.livro ? proj.livros.get(c.livro) : undefined;
	for (const x of cods) {
		const nome = livro?.codigos.get(x)?.nome;
		const s = pai.createSpan({ cls: "uq-chip", text: nome ? `${x} ${nome}` : x });
		s.setAttr("title", dicaCodigo(proj, campo, x));
	}
}

export function camposComPropostas(proj: Projeto): string[] {
	const usados = new Set<string>();
	for (const porU of proj.propostas.values()) for (const porC of porU.values()) for (const k of porC.keys()) usados.add(k);
	return proj.esquema.campos.filter((c) => c.tipo === "codigo" && usados.has(c.id)).map((c) => c.id);
}

export function desenharAcordo(e: HTMLElement, proj: Projeto, textos: Map<string, string>, st: EstadoAcordo, redesenhar: () => void, exportar: (texto: string) => Promise<void>): void {
	const cods = proj.esquema.codificadores.filter((c) => proj.propostas.has(c.id));
	const campos = camposComPropostas(proj);
	if (cods.length < 2 || !campos.length) {
		e.createDiv({ cls: "uq-nota", text: "São precisos pelo menos dois codificadores com propostas em `_codificadores/`." });
		return;
	}
	const ids = cods.map((c) => c.id);
	if (!campos.includes(st.campo)) st.campo = campos[0];
	if (!ids.includes(st.a)) st.a = ids[0];
	if (!ids.includes(st.b) || st.b === st.a) st.b = ids.find((x) => x !== st.a)!;
	const nome = (id: string) => cods.find((c) => c.id === id)?.nome ?? id;
	const nomeCampo = (id: string) => proj.esquema.campos.find((c) => c.id === id)?.nome ?? id;

	// controlos
	const ctl = e.createDiv({ cls: "uq-g-controlos" });
	const sel = (rot: string, valor: string, opcoes: [string, string][], muda: (v: string) => void) => {
		const l = ctl.createEl("label", { text: rot + " " });
		const s = l.createEl("select");
		for (const [v, t] of opcoes) s.createEl("option", { value: v, text: t });
		s.value = valor;
		s.onchange = () => {
			muda(s.value);
			redesenhar();
		};
	};
	sel("Campo", st.campo, campos.map((c) => [c, nomeCampo(c)]), (v) => (st.campo = v));
	sel("A", st.a, ids.map((c) => [c, nome(c)]), (v) => (st.a = v));
	sel("B", st.b, ids.filter((c) => c !== st.a).map((c) => [c, nome(c)]), (v) => (st.b = v));
	const la = ctl.createEl("label");
	const ca = la.createEl("input", { type: "checkbox" });
	ca.checked = st.alfa;
	la.appendText(" α de Krippendorff (MASI)");
	ca.onchange = () => {
		st.alfa = ca.checked;
		redesenhar();
	};
	const bx = ctl.createEl("button", { text: "Exportar quadros (Markdown)" });
	bx.onclick = () => void exportar(acordoMarkdown(proj, campos, ids.filter((c) => cods.find((x) => x.id === c)?.papel === "decide").concat(ids.filter((c) => cods.find((x) => x.id === c)?.papel === "pista")), st.alfa));

	desenharPassagens(e, proj, textos, st, campos, nome, nomeCampo, redesenhar);

	// resumo de todos os campos para o par
	e.createEl("h4", { text: `Por unidade: ${nome(st.a)} × ${nome(st.b)}` });
	if (proj.registos.some((r) => r.texto !== undefined)) e.createDiv({ cls: "uq-nota", text: "Nos documentos inteiros a unidade é o documento, e esta comparação diz pouco: vale a de cima, por passagem." });
	const t = e.createEl("table", { cls: "uq-tab uq-ac-tab" });
	const cab = t.createEl("tr");
	for (const h of ["Campo", "N", "Acordo exacto", "Jaccard", "A contém B", "B contém A", "Sobreposição", "Disjuntos", "Códigos/unidade A · B"]) cab.createEl("th", { text: h });
	for (const c of campos) {
		const r = acordoPar(proj, st.a, st.b, c);
		const tr = t.createEl("tr", { cls: c === st.campo ? "uq-escolhida" : "" });
		tr.onclick = () => {
			st.campo = c;
			redesenhar();
		};
		for (const v of [nomeCampo(c), String(r.n), pct(r.exacto), dec(r.jaccard), String(r.tipos.aContemB), String(r.tipos.bContemA), String(r.tipos.parcial), String(r.tipos.disjuntos), `${dec(r.mediaA)} · ${dec(r.mediaB)}`]) tr.createEl("td", { text: v });
	}
	e.createDiv({ cls: "uq-nota", text: "«A contém B»: A atribuiu todos os códigos de B e mais algum. Quando dominam as discordâncias deste tipo, a diferença está no limiar de presença do livro e não na escolha do código." });

	// padrões com 3+ codificadores
	if (ids.length >= 3) {
		e.createEl("h4", { text: "Todos os codificadores" });
		const tp = e.createEl("table", { cls: "uq-tab uq-ac-tab" });
		const h = tp.createEl("tr");
		for (const x of ["Campo", "N", "Unânime", "Maioria", "Sem maioria", ...ids.map((i) => `Isolado: ${nome(i)}`)]) h.createEl("th", { text: x });
		for (const c of campos) {
			const p = padroes(proj, ids, c);
			const tr = tp.createEl("tr");
			for (const v of [nomeCampo(c), String(p.n), String(p.unanime), String(p.maioria), String(p.semMaioria), ...ids.map((i) => String(p.isolados[i]))]) tr.createEl("td", { text: v });
		}
	}

	if (st.alfa) {
		e.createEl("h4", { text: "α de Krippendorff com distância MASI" });
		const ta = e.createEl("table", { cls: "uq-tab uq-ac-tab" });
		const h = ta.createEl("tr");
		for (const x of ["Campo", "Unidades", "Valores", "α"]) h.createEl("th", { text: x });
		for (const c of campos) {
			const r = alfaMasi(proj, ids, c);
			const tr = ta.createEl("tr");
			for (const v of [nomeCampo(c), String(r.unidades), String(r.n), r.alfa === null ? "—" : dec(r.alfa)]) tr.createEl("td", { text: v });
		}
		e.createDiv({ cls: "uq-nota", text: "Medida para valores que são conjuntos de códigos (Passonneau 2006): conta parcialmente as sobreposições. Junta todos os codificadores com propostas." });
	}

	// matriz por código do campo escolhido
	e.createEl("h4", { text: `${nomeCampo(st.campo)}: presença de cada código` });
	const tm = e.createEl("table", { cls: "uq-tab uq-ac-tab" });
	const hm = tm.createEl("tr");
	for (const x of ["Código", "Nos dois", `Só ${nome(st.a)}`, `Só ${nome(st.b)}`]) hm.createEl("th", { text: x });
	for (const l of matrizCodigos(proj, st.a, st.b, st.campo)) {
		const tr = tm.createEl("tr");
		chipsCodigos(tr.createEl("td"), proj, st.campo, [l.codigo]);
		for (const v of [l.ambos, l.soA, l.soB]) tr.createEl("td", { text: String(v) });
	}

	// unidades discordantes
	const r = acordoPar(proj, st.a, st.b, st.campo);
	const cabL = e.createEl("h4", { text: `${nomeCampo(st.campo)}: ${r.discordantes.length} unidades em que discordam ${st.lista ? "▾" : "▸"}`, cls: "uq-ac-abre" });
	cabL.onclick = () => {
		st.lista = !st.lista;
		redesenhar();
	};
	if (st.lista) {
		const tl = e.createEl("table", { cls: "uq-tab uq-ac-tab" });
		const hl = tl.createEl("tr");
		for (const x of ["Unidade", nome(st.a), nome(st.b)]) hl.createEl("th", { text: x });
		for (const u of r.discordantes) {
			const tr = tl.createEl("tr");
			tr.createEl("td", { text: u });
			chipsCodigos(tr.createEl("td"), proj, st.campo, conjunto(proj, st.a, u, st.campo));
			chipsCodigos(tr.createEl("td"), proj, st.campo, conjunto(proj, st.b, u, st.campo));
		}
	}
}

/** Acordo por passagem: o mesmo código no mesmo sítio do texto. */
function desenharPassagens(e: HTMLElement, proj: Projeto, textos: Map<string, string>, st: EstadoAcordo, campos: string[], nome: (id: string) => string, nomeCampo: (id: string) => string, redesenhar: () => void): void {
	const rs = campos.map((c) => acordoPassagens(proj, textos, st.a, st.b, c, st.limiar));
	const parciais = rs.reduce((n, r) => Math.max(n, r.parciais), 0);
	if (!rs.some((r) => r.nA + r.nB) && !parciais) return;
	e.createEl("h4", { text: `Por passagem: ${nome(st.a)} × ${nome(st.b)}` });
	const l = e.createDiv({ cls: "uq-an-linha" });
	l.createSpan({ text: "Conta como a mesma passagem se" });
	const s = l.createEl("select", { cls: "uq-ac-limiar" });
	for (const [v, t] of [["0", "se tocarem"], ["0.5", "tiverem metade do texto em comum"], ["0.9", "tiverem 90 % em comum"]]) s.createEl("option", { value: v, text: t });
	s.value = String(st.limiar);
	s.onchange = () => {
		st.limiar = Number(s.value);
		redesenhar();
	};
	const p = (x: number | null) => (x === null ? "—" : pct(x));
	const t = e.createEl("table", { cls: "uq-tab uq-ac-tab uq-ac-passagens" });
	const h = t.createEl("tr");
	for (const x of ["Campo", "Unidades", `Passagens de ${nome(st.a)}`, "com par", `Passagens de ${nome(st.b)}`, "com par", "Acordo", "Texto em comum"]) h.createEl("th", { text: x });
	rs.forEach((r, i) => {
		const tr = t.createEl("tr", { cls: campos[i] === st.campo ? "uq-escolhida" : "" });
		tr.onclick = () => {
			st.campo = campos[i];
			redesenhar();
		};
		for (const v of [nomeCampo(r.campo), r.unidades, r.nA, r.comA, r.nB, r.comB, p(r.acordo), p(r.texto)]) tr.createEl("td", { text: String(v) });
	});
	const inteiras = rs.reduce((n, r) => n + r.inteiras, 0);
	e.createDiv({ cls: "uq-nota", text: `Acordo: passagens dos dois que têm par no outro, com o mesmo código, sobre o total das duas. Texto em comum: caracteres com o mesmo código nos dois, sobre os que têm esse código em pelo menos um. Só contam as unidades que ambos codificaram no campo.${inteiras ? ` Ficam de fora ${inteiras} códigos postos na unidade inteira.` : ""}${parciais ? ` Ficam de fora ${parciais} unidades que o modelo ainda não leu até ao fim em todos os livros.` : ""}` });
	const r = rs[campos.indexOf(st.campo)];
	if (!r?.porCodigo.length) return;
	e.createEl("h4", { text: `${nomeCampo(st.campo)}: passagens de cada código` });
	const tc = e.createEl("table", { cls: "uq-tab uq-ac-tab" });
	const hc = tc.createEl("tr");
	for (const x of ["Código", nome(st.a), "com par", nome(st.b), "com par"]) hc.createEl("th", { text: x });
	for (const c of r.porCodigo) {
		const tr = tc.createEl("tr");
		chipsCodigos(tr.createEl("td"), proj, st.campo, [c.codigo]);
		for (const v of [c.nA, c.comA, c.nB, c.comB]) tr.createEl("td", { text: String(v) });
	}
}
