// Separador «Revisão»: propostas de todos os codificadores que o investigador ainda não aceitou nem recusou.

import { Corpus } from "./analise";
import { chipsCodigos } from "./vista_acordo";
import { Grupo, porDecidir } from "./sugerir";
import { LinhaProposta } from "./nucleo";

export interface EstadoRevisao {
	/** Codificadores fora da lista. */
	fora: Set<string>;
	campo: string;
	so: "todas" | "discordam" | "concordam";
	limite: number;
}

export const revisaoInicial = (): EstadoRevisao => ({ fora: new Set(), campo: "", so: "todas", limite: 200 });

export function desenharRevisao(e: HTMLElement, c: Corpus, fin: string, recusas: LinhaProposta[], st: EstadoRevisao, redesenhar: () => void, abrir: (g: Grupo, cods: string[]) => void): void {
	const p = c.proj;
	const outros = p.esquema.codificadores.filter((x) => x.id !== fin && p.propostas.get(x.id)?.size);
	const cods = outros.filter((x) => !st.fora.has(x.id)).map((x) => x.id);
	const nome = (id: string) => p.esquema.codificadores.find((x) => x.id === id)?.nome ?? id;
	const l = e.createDiv({ cls: "uq-an-linha" });
	l.createSpan({ cls: "uq-an-rot", text: "Propostas de" });
	for (const o of outros) {
		const lab = l.createEl("label");
		const i = lab.createEl("input", { type: "checkbox" });
		i.checked = !st.fora.has(o.id);
		i.onchange = () => {
			if (i.checked) st.fora.delete(o.id);
			else st.fora.add(o.id);
			redesenhar();
		};
		lab.createSpan({ text: " " + o.nome });
	}
	const escolha = (cls: string, ops: [string, string][], v: string, muda: (x: string) => void) => {
		const s = l.createEl("select", { cls });
		for (const [k, t] of ops) s.createEl("option", { value: k, text: t });
		s.value = v;
		s.onchange = () => {
			muda(s.value);
			redesenhar();
		};
	};
	escolha("uq-rev-campo", [["", "todos os livros"], ...p.esquema.campos.filter((x) => x.tipo === "codigo" && x.livro).map((x): [string, string] => [x.id, x.nome])], st.campo, (v) => (st.campo = v));
	if (cods.length > 1) escolha("uq-rev-so", [["todas", "todas"], ["discordam", "só onde discordam"], ["concordam", "só onde concordam"]], st.so, (v) => (st.so = v as EstadoRevisao["so"]));

	const todas = c.regs.flatMap((r) => porDecidir(p, fin, cods, r.id, c.textos.get(r.id) ?? "", recusas));
	const gs = todas.filter((g) => (!st.campo || g.campo === st.campo) && (cods.length < 2 || st.so === "todas" || (st.so === "discordam" ? g.contra.length > 0 : !g.contra.length && new Set(g.de.map((s) => s.cod)).size > 1)));
	e.createDiv({ cls: "uq-an-titulo", text: `${gs.length} ${gs.length === 1 ? "proposta" : "propostas"} por decidir, em ${new Set(gs.map((g) => g.unidade)).size} unidades` });
	e.createDiv({ cls: "uq-nota", text: "O mesmo código proposto no mesmo sítio por vários codificadores aparece numa linha só. «Contra» são os que leram a unidade nesse livro e não propuseram o código aí. Clica numa linha para decidir junto do texto." });
	if (!gs.length) return;
	const tab = e.createEl("table", { cls: "uq-tab" });
	const h = tab.createEl("thead").createEl("tr");
	for (const t of ["Unidade", "Código", "Passagem", "A favor", "Contra", "Motivo"]) h.createEl("th", { text: t });
	const corpo = tab.createEl("tbody");
	for (const g of gs.slice(0, st.limite)) {
		const tr = corpo.createEl("tr");
		tr.createEl("td", { cls: "uq-an-onde", text: g.unidade });
		chipsCodigos(tr.createEl("td"), p, g.campo, [g.codigo]);
		tr.createEl("td", { cls: "uq-an-texto", text: g.inteira ? "(unidade inteira)" : g.de[0].perdido ? `⚠ ${g.de[0].citacao}` : (c.textos.get(g.unidade) ?? "").slice(g.ini, g.fim).replace(/\*\*/g, "").replace(/ \/ /g, "\n") });
		tr.createEl("td", { text: [...new Set(g.de.map((s) => nome(s.cod)))].join(", ") });
		tr.createEl("td", { text: g.contra.map(nome).join(", ") });
		tr.createEl("td", { text: g.de.map((s) => s.motivo).filter((m) => m).join(" · ") });
		tr.onclick = () => abrir(g, cods);
	}
	if (gs.length > st.limite) e.createEl("button", { text: `Mostrar as restantes ${gs.length - st.limite}` }).onclick = () => {
		st.limite = Infinity;
		redesenhar();
	};
}
