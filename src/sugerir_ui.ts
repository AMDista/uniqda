// Janela «Sugerir códigos»: o que se manda ler, com que livros e a que modelo. Mostra o tamanho antes de enviar.

import { App, Modal } from "obsidian";
import { Campo, Projeto } from "./nucleo";
import type { Modelo } from "./modelo";
import { Alvo, amostraPorLer, camposSugeriveis, prepararPedidos } from "./sugerir";

export interface EscolhaSugerir {
	modelo: Modelo;
	alvos: Alvo[];
	campos: string[];
}

type Ambito = "passagem" | "unidade" | "amostra";

export class SugerirCodigos extends Modal {
	private ambito: Ambito;
	private n = 5;
	private campos: Set<string>;
	private modelo: Modelo;

	constructor(app: App, private proj: Projeto, private textos: Map<string, string>, private unidade: string, private sel: [number, number] | null, private modelos: Modelo[], private comecar: (e: EscolhaSugerir) => void) {
		super(app);
		this.ambito = sel ? "passagem" : "unidade";
		this.campos = new Set(camposSugeriveis(proj).map((c) => c.id));
		this.modelo = modelos[0];
	}

	onOpen(): void {
		this.titleEl.setText("Sugerir códigos");
		this.desenhar();
	}

	private alvos(): Alvo[] {
		const tudo = (u: string): Alvo => ({ unidade: u, ini: 0, fim: (this.textos.get(u) ?? "").length, inteira: true });
		if (this.ambito === "passagem" && this.sel) return [{ unidade: this.unidade, ini: this.sel[0], fim: this.sel[1], inteira: false }];
		if (this.ambito === "unidade") return [tudo(this.unidade)];
		return amostraPorLer(this.proj, this.modelo.id, this.textos, this.n).map(tudo);
	}

	private desenhar(): void {
		const e = this.contentEl;
		e.empty();
		e.createDiv({ cls: "uq-nota", text: "O modelo lê o texto e os teus livros de códigos e propõe passagens. Não vê o que já codificaste. As propostas ficam a tracejado, e só entram na tua codificação as que aceitares." });
		const linha = (rot: string) => {
			const l = e.createDiv({ cls: "uq-an-linha" });
			l.createSpan({ cls: "uq-an-rot", text: rot });
			return l;
		};
		const opcao = (pai: HTMLElement, tipo: "radio" | "checkbox", texto: string, marcada: boolean, muda: (v: boolean) => void) => {
			const l = pai.createEl("label");
			const i = l.createEl("input", { type: tipo });
			i.checked = marcada;
			i.onchange = () => {
				muda(i.checked);
				this.desenhar();
			};
			l.createSpan({ text: " " + texto });
		};
		const l1 = linha("Ler");
		if (this.sel) opcao(l1, "radio", "a passagem seleccionada", this.ambito === "passagem", () => (this.ambito = "passagem"));
		opcao(l1, "radio", this.unidade, this.ambito === "unidade", () => (this.ambito = "unidade"));
		if (this.proj.registos.length > 1) {
			opcao(l1, "radio", "uma amostra ao acaso do que ele ainda não leu", this.ambito === "amostra", () => (this.ambito = "amostra"));
			if (this.ambito === "amostra") {
				const i = l1.createEl("input", { type: "number", cls: "uq-an-num" });
				i.value = String(this.n);
				i.onchange = () => {
					this.n = Math.max(1, Math.min(this.proj.registos.length, Math.round(Number(i.value)) || 1));
					this.desenhar();
				};
			}
		}
		const l2 = linha("Livros");
		for (const c of camposSugeriveis(this.proj) as Campo[]) opcao(l2, "checkbox", c.nome, this.campos.has(c.id), (v) => void (v ? this.campos.add(c.id) : this.campos.delete(c.id)));
		const l3 = linha("Modelo");
		for (const m of this.modelos) opcao(l3, "radio", m.nome, m === this.modelo, () => (this.modelo = m));

		const alvos = this.alvos();
		const campos = camposSugeriveis(this.proj).filter((c) => this.campos.has(c.id)).map((c) => c.id);
		const ps = campos.length ? prepararPedidos(this.proj, this.textos, alvos, campos) : [];
		const total = ps.reduce((s, p) => s + p.texto.length, 0);
		if (this.ambito === "amostra" && alvos.length) e.createDiv({ cls: "uq-nota", text: `Saem: ${alvos.map((a) => a.unidade).join(", ")}` });
		e.createDiv({ cls: "uq-an-titulo uq-sug-custo", text: ps.length ? `${ps.length} ${ps.length === 1 ? "pedido" : "pedidos"}, ${total.toLocaleString("pt-PT")} caracteres (cerca de ${Math.max(1, Math.round(total / 4000))} mil tokens) com os livros incluídos` : "Nada para enviar." });
		e.createDiv({ cls: "uq-nota", text: `Vai pela tua conta do ${this.modelo.nome} (${this.modelo.modelo}) e gasta da quota dela. Podes continuar a codificar enquanto ele lê, e cancelar a meio sem perder o que já chegou.` });
		const b = e.createDiv({ cls: "uq-imp-barra uq-imp-rodape" });
		b.createEl("button", { text: "Cancelar" }).onclick = () => this.close();
		const ok = b.createEl("button", { cls: "mod-cta uq-sug-ok", text: `Enviar ao ${this.modelo.nome}` });
		ok.disabled = !ps.length;
		ok.onclick = () => {
			this.close();
			this.comecar({ modelo: this.modelo, alvos, campos });
		};
	}
}
