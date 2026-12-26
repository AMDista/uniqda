// Codificar na própria nota do Obsidian: realce das passagens no editor e janela para escolher o código.
// A nota nunca é alterada; os realces são desenhados por cima.

import { StateEffect } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";
import { App, SuggestModal } from "obsidian";
import { ancorar } from "./codificacao";
import { camposDeCodificacao, Item, procurarCodigos } from "./documentos";
import { Ancora, caminhoDe, Campo, Codigo, corpoDaNota, Projeto } from "./nucleo";

export interface Realce {
	ancora: Ancora;
	cor: string;
	rotulo: string;
}

/** Pede ao editor que volte a calcular os realces. */
export const refrescarRealces = StateEffect.define<null>();

export function extensaoRealces(realcesDe: (v: EditorView) => Realce[]) {
	return ViewPlugin.fromClass(
		class {
			deco: DecorationSet;
			constructor(v: EditorView) {
				this.deco = this.calcular(v);
			}
			update(u: ViewUpdate): void {
				if (u.transactions.some((t) => t.effects.some((e) => e.is(refrescarRealces)))) this.deco = this.calcular(u.view);
				else if (u.docChanged) this.deco = this.deco.map(u.changes);
			}
			calcular(v: EditorView): DecorationSet {
				const l = realcesDe(v);
				if (!l.length) return Decoration.none;
				const { corpo, inicio } = corpoDaNota(v.state.doc.toString());
				const por = new Map<string, { ini: number; fim: number; cor: string; rotulos: string[] }>();
				for (const r of l) {
					const p = ancorar(corpo, r.ancora);
					if (!p || p.fim <= p.ini) continue;
					const k = `${p.ini}-${p.fim}`;
					if (por.has(k)) por.get(k)!.rotulos.push(r.rotulo);
					else por.set(k, { ini: p.ini + inicio, fim: p.fim + inicio, cor: r.cor, rotulos: [r.rotulo] });
				}
				return Decoration.set(
					[...por.values()].map((x) => Decoration.mark({ class: "uq-na-nota", attributes: { style: `background-color: ${x.cor}33; border-bottom: 2px solid ${x.cor}`, title: x.rotulos.join("\n") } }).range(x.ini, x.fim)),
					true,
				);
			}
		},
		{ decorations: (p) => p.deco },
	);
}

export type Escolha = { item: Item } | { campo: Campo; novos: Codigo[] };

/** Janela de escolha do código, com as mesmas regras da vista «Codificar». */
export class CodificarNaNota extends SuggestModal<Escolha> {
	constructor(app: App, private proj: Projeto, private recentes: string[], private feito: (e: Escolha) => void) {
		super(app);
		this.setPlaceholder("Código ou nome… (PAI:novo cria um subcódigo)");
	}
	getSuggestions(q: string): Escolha[] {
		const ultimo = this.recentes[0]?.split("\u0001")[0];
		const campos = camposDeCodificacao(this.proj).sort((a, b) => Number(b.id === ultimo) - Number(a.id === ultimo));
		const { existentes, criar } = procurarCodigos(this.proj, q.trim(), campos);
		const lugar = (i: Item) => {
			const n = q.trim() ? -1 : this.recentes.indexOf(`${i.campo.id}\u0001${i.codigo.codigo}`);
			return n < 0 ? 99 : n;
		};
		const ordenados = existentes.map((item, n) => ({ item, n })).sort((a, b) => lugar(a.item) - lugar(b.item) || a.n - b.n);
		return [...ordenados.map(({ item }) => ({ item })), ...criar].slice(0, 60);
	}
	renderSuggestion(e: Escolha, el: HTMLElement): void {
		if ("item" in e) {
			el.createSpan({ text: `${caminhoDe(e.item.livro, e.item.codigo.codigo)}  ${e.item.codigo.nome}` });
			el.createSpan({ cls: "uq-nota", text: `  ${e.item.campo.nome}` });
			return;
		}
		const u = e.novos[e.novos.length - 1];
		el.createSpan({ cls: "uq-na-nota-criar", text: `Criar «${u.nome}»${u.pai ? ` em ${u.pai}` : ""}  (${u.codigo})` });
		el.createSpan({ cls: "uq-nota", text: `  ${e.campo.nome}` });
	}
	onChooseSuggestion(e: Escolha): void {
		this.feito(e);
	}
}
