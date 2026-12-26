import { ItemView, TFile, WorkspaceLeaf } from "obsidian";
import { EditorProjecto, NovoProjectoModal } from "./editor";
import type UniQdaPlugin from "./main";
import { desenharComposicao, desenharContinuidade, desenharMatriz, desenharRede, linhasMatriz } from "./graficos";
import { Celula, chaveCod, Corpus, corpus, paraCsv, paraTabelaMd, sobreposicao } from "./analise";
import { botoesExportar, Contexto, desenharMemorandos, desenharPalavras, desenharPesquisa, desenharQuadro, estadoInicial } from "./vista_analise";
import { paraPng, paraSvg } from "./exportar";
import type { Memo, Resumo } from "./memorandos";
import { camposDeCodigo, CASO, composicao, continuidade, matriz, ModoMatriz, Nivel, Opcao, rede, rotuloChave } from "./vistas";
import { Campo, contagens, Faceta, facetas, filtrar, junta, Projeto, Registo, Seleccao } from "./nucleo";
import { codificadorActivo, comCodigosDe, idFinal } from "./codificacao";
import { desenharRevisao, revisaoInicial } from "./vista_revisao";
import { ficheiroRecusas, lerRecusas } from "./sugerir";
import type { LinhaProposta } from "./nucleo";
import { desenharAcordo, EstadoAcordo } from "./vista_acordo";

export const TIPO_VISTA = "uniqda-vista";

type Aba = "registos" | "continuidade" | "composicao" | "rede" | "matriz" | "pesquisa" | "palavras" | "quadro" | "memorandos" | "acordo" | "revisao" | "validacao" | "projecto";
interface Escolha {
	campo: string;
	nivel: Nivel;
}
type Ordenacao = { campo: string; sentido: 1 | -1 };

const LIMITE_LINHAS = 400;

/**
 * Vista de trabalho do UniQDA. Tudo o que mostra vem do esquema do projecto: as facetas da
 * esquerda são os campos de papel `codigo`, `tempo`, `relacao` e os casos, o centro lista os
 * registos e a direita mostra a ficha, campo a campo. Só lê: não escreve nas tabelas.
 */
export class VistaUniQda extends ItemView {
	/** O projecto que se mostra: com os códigos das tabelas ou com os de um codificador (`fonte`). */
	private proj: Projeto | null = null;
	/** O projecto tal como está nos ficheiros. */
	private base: Projeto | null = null;
	/** «» = tabelas de dados; senão, o id do codificador. */
	private fonte = "";
	private fontePasta = "";
	private fac: Faceta[] = [];
	private sel: Seleccao = new Map();
	private pesquisa = "";
	private soma: "peso" | "linhas" = "peso";
	private aba: Aba = "registos";
	private ord: Ordenacao = { campo: "_periodo", sentido: 1 };
	private escolhido: Registo | null = null;
	private mostrarTodas = false;
	private cfgPasta = "";
	private cont: Escolha = { campo: "", nivel: "principal" };
	private comp: Escolha = { campo: "", nivel: "principal" };
	private matL: Escolha = { campo: CASO, nivel: "detalhado" };
	private matC: Escolha = { campo: "", nivel: "principal" };
	private matModo: ModoMatriz = "contagem";
	private compRelativo = false;
	/** Matriz de passagens que se sobrepõem, em vez de registos com os dois códigos. */
	private matSobre = false;
	private an = estadoInicial();
	private integral = new Map<string, string>();
	private memos: Memo[] = [];
	private resumos: Resumo[] = [];
	private corpusFeito: { chave: string; base: Projeto; c: Corpus } | null = null;
	private colapsadas = new Set<string>();
	private abertas = new Set<string>();
	private temporizador: number | null = null;
	private acordo: EstadoAcordo = { campo: "", a: "", b: "", alfa: false, lista: false, limiar: 0 };
	private rev = revisaoInicial();
	private recusas: LinhaProposta[] = [];
	/** Quem codifica às cegas neste computador, ou vazio. */
	private cego = "";

	private elTopo!: HTMLElement;
	private elEsq!: HTMLElement;
	private elCentro!: HTMLElement;
	private elDir!: HTMLElement;

	constructor(leaf: WorkspaceLeaf, private plugin: UniQdaPlugin) {
		super(leaf);
	}

	getViewType(): string {
		return TIPO_VISTA;
	}
	getDisplayText(): string {
		return "UniQDA";
	}
	getIcon(): string {
		return "microscope";
	}

	async onOpen(): Promise<void> {
		const raiz = this.contentEl;
		raiz.empty();
		raiz.addClass("uniqda");
		this.elTopo = raiz.createDiv({ cls: "uq-topo" });
		const corpo = raiz.createDiv({ cls: "uq-corpo" });
		this.elEsq = corpo.createDiv({ cls: "uq-esq" });
		this.elCentro = corpo.createDiv({ cls: "uq-centro" });
		this.elDir = corpo.createDiv({ cls: "uq-dir" });
		const lista = this.plugin.projectos();
		if (!lista.includes(this.plugin.definicoes.activo)) await this.plugin.definirActivo(lista[0] ?? "");
		await this.recarregar();
	}

	async onClose(): Promise<void> {
		if (this.temporizador !== null) window.clearTimeout(this.temporizador);
	}

	agendarRecarga(caminho: string): void {
		const p = this.plugin.definicoes.activo;
		const dados = this.proj?.esquema.dados ?? "dados";
		const eDoc = !!this.base?.registos.some((r) => r.texto !== undefined && r.ficheiro === caminho);
		if (!p || (!eDoc && !this.plugin.dependeDe(p, caminho, dados))) return;
		if (this.temporizador !== null) window.clearTimeout(this.temporizador);
		this.temporizador = window.setTimeout(() => {
			this.temporizador = null;
			void this.recarregar();
		}, 700);
	}

	async recarregar(): Promise<void> {
		this.base = await this.plugin.carregar(this.plugin.definicoes.activo);
		if (this.base && this.fontePasta !== this.base.pasta) {
			// os documentos só têm códigos na codificação: começar pela do investigador
			this.fontePasta = this.base.pasta;
			this.an = estadoInicial();
			this.rev = revisaoInicial();
			this.fonte = this.base.esquema.documentos.length ? idFinal(this.base) ?? "" : "";
		}
		const eu = this.base ? codificadorActivo(this.base, this.plugin.definicoes.codificador) : null;
		this.cego = this.base && eu && eu !== idFinal(this.base) ? eu : "";
		// às cegas, só se vê a própria codificação
		if (this.cego) this.fonte = this.cego;
		if (this.fonte && !this.cego && !this.base?.propostas.get(this.fonte)?.size) this.fonte = "";
		this.recusas = this.base ? lerRecusas(await this.plugin.lerFicheiro(ficheiroRecusas(this.base))) : [];
		this.proj = this.base && this.fonte ? comCodigosDe(this.base, this.fonte) : this.base;
		this.fac = this.proj ? facetas(this.proj) : [];
		if (this.base) [this.integral, this.memos, this.resumos] = await Promise.all([this.plugin.textosIntegrais(this.base), this.plugin.memorandos(), this.plugin.resumos()]);
		this.iniciarEscolhas();
		for (const f of this.fac) {
			const papel = this.campo(f.id)?.papel;
			if (papel === "tempo" || papel === "relacao") this.colapsadas.add(f.id);
		}
		if (this.escolhido) {
			const a = this.escolhido;
			this.escolhido = this.proj?.registos.find((r) => r.ficheiro === a.ficheiro && r.linha === a.linha && r.passagem?.[0] === a.passagem?.[0]) ?? null;
		}
		this.desenhar();
	}

	// ---------- cálculo ----------

	private lista(excepto?: string): Registo[] {
		return this.proj ? filtrar(this.proj, this.fac, this.sel, this.pesquisa, excepto) : [];
	}

	/** Textos e passagens para a análise. Dos filtros da esquerda contam os que não são códigos. */
	private corpus(): Corpus {
		const base = this.base!;
		const fac = this.fac.filter((f) => this.campo(f.id)?.papel !== "codigo" && this.sel.get(f.id)?.size);
		const chave = JSON.stringify([this.fonte, fac.map((f) => [f.id, [...this.sel.get(f.id)!]])]);
		if (this.corpusFeito?.chave !== chave || this.corpusFeito.base !== base) {
			const regs = base.registos.filter((r) => fac.every((f) => f.chaves(r).some((k) => this.sel.get(f.id)!.has(k))));
			this.corpusFeito = { chave, base, c: corpus(base, this.fonte, this.integral, regs) };
		}
		return this.corpusFeito.c;
	}

	private campo(id: string): Campo | undefined {
		return this.proj?.esquema.campos.find((c) => c.id === id);
	}

	private pesoTotal(rs: Registo[]): number {
		return rs.reduce((a, r) => a + (this.soma === "linhas" ? 1 : r.peso), 0);
	}

	// ---------- desenho ----------

	private desenhar(): void {
		this.desenharTopo();
		this.desenharEsquerda();
		this.desenharCentro();
		this.desenharDireita();
	}

	/** O projecto activo mudou: começar de novo. */
	async mudarProjecto(): Promise<void> {
		this.fonte = "";
		this.sel.clear();
		this.pesquisa = "";
		this.escolhido = null;
		this.colapsadas.clear();
		this.aba = "registos";
		await this.recarregar();
	}

	private desenharTopo(): void {
		const t = this.elTopo;
		t.empty();
		const projectos = this.plugin.projectos();
		const sp = t.createEl("select", { cls: "uq-projecto" });
		if (!projectos.length) sp.createEl("option", { value: "", text: "(nenhum projecto: falta _projecto.md)" });
		for (const p of projectos) {
			const o = sp.createEl("option", { value: p, text: p.split("/").pop() ?? p });
			o.title = p;
		}
		sp.value = this.plugin.definicoes.activo;
		sp.onchange = async () => {
			await this.plugin.definirActivo(sp.value);
			await this.mudarProjecto();
		};

		const resumo = t.createSpan({ cls: "uq-resumo" });
		resumo.setText(this.textoResumo());
		const bCod = t.createEl("button", { text: "✎ Codificar" });
		bCod.setAttr("title", "Abrir a vista de codificação (documentos, códigos e segmentos)");
		bCod.onclick = () => void this.plugin.abrirCodificar();

		const cods = this.base?.esquema.codificadores.filter((c) => this.base!.propostas.get(c.id)?.size) ?? [];
		if (this.cego) t.createSpan({ cls: "uq-aviso", text: `Às cegas, como «${this.base!.esquema.codificadores.find((c) => c.id === this.cego)!.nome}»: só se vê esta codificação` });
		else if (cods.length) {
			const lab = t.createEl("label", { cls: "uq-soma" });
			lab.createSpan({ text: "Códigos de " });
			const s = lab.createEl("select", { cls: "uq-fonte" });
			s.createEl("option", { value: "", text: this.base!.registos.some((r) => r.texto === undefined) ? "tabelas de dados" : "(documentos, sem códigos)" });
			for (const c of cods) s.createEl("option", { value: c.id, text: `${c.nome} (${this.base!.propostas.get(c.id)!.size} de ${this.base!.registos.length})` });
			s.value = this.fonte;
			s.setAttr("title", "De onde vêm os códigos dos registos, gráficos e matrizes. Com um codificador, contam só as unidades que ele codificou.");
			s.onchange = () => {
				this.fonte = s.value;
				this.sel.clear();
				void this.recarregar();
			};
		}

		const pesq = t.createEl("input", { type: "search", placeholder: "Pesquisar nos campos de texto…", cls: "uq-pesq" });
		pesq.value = this.pesquisa;
		pesq.oninput = () => {
			this.pesquisa = pesq.value;
			this.desenharEsquerda();
			this.desenharCentro();
			resumo.setText(this.textoResumo());
		};

		const temPeso = !!this.proj?.esquema.campos.some((c) => c.papel === "peso");
		if (temPeso) {
			const lab = t.createEl("label", { cls: "uq-soma" });
			lab.createSpan({ text: "Contar " });
			const s = lab.createEl("select");
			s.createEl("option", { value: "peso", text: this.campo(this.proj!.esquema.campos.find((c) => c.papel === "peso")!.id)?.nome ?? "peso" });
			s.createEl("option", { value: "linhas", text: "linhas" });
			s.value = this.soma;
			s.onchange = () => {
				this.soma = s.value as "peso" | "linhas";
				this.desenhar();
			};
		} else this.soma = "linhas";

		t.createEl("button", { text: "Limpar filtros" }).onclick = () => {
			this.sel.clear();
			this.pesquisa = "";
			this.mostrarTodas = false;
			this.desenhar();
		};
		t.createEl("button", { text: "Actualizar" }).onclick = () => void this.recarregar();
		t.createEl("button", { text: "Novo projecto" }).onclick = () => {
			const activo = this.plugin.definicoes.activo;
			const pai = activo.includes("/") ? activo.slice(0, activo.lastIndexOf("/")) : "";
			new NovoProjectoModal(this.app, this.plugin, pai, async (pasta) => {
				await this.plugin.definirActivo(pasta);
				this.sel.clear();
				this.aba = "projecto";
				await this.recarregar();
			}).open();
		};

		const mais = t.createEl("button", { cls: "uq-mais", text: "Mais ▾" });
		mais.setAttr("title", "Trocar com outros programas, projecto de exemplo e ajuda");
		mais.onclick = (ev) => this.plugin.menuProjecto(ev);

		const caixa = t.createDiv({ cls: "uq-fichas" });
		for (const f of this.fac) {
			for (const c of this.sel.get(f.id) ?? []) {
				const ficha = caixa.createSpan({ cls: "uq-ficha", text: `${f.titulo}: ${c} ×` });
				ficha.onclick = () => {
					this.sel.get(f.id)?.delete(c);
					this.desenhar();
				};
			}
		}
	}

	private textoResumo(): string {
		if (!this.proj) return "";
		const l = this.lista();
		const casos = new Set(l.map((r) => r.caso)).size;
		const peso = this.proj.esquema.campos.some((c) => c.papel === "peso") ? ` · ${this.pesoTotal(l)} ${this.soma === "peso" ? "no peso" : "linhas"}` : "";
		return `${l.length} registos${peso} · ${casos} casos`;
	}

	private desenharEsquerda(): void {
		const e = this.elEsq;
		e.empty();
		if (!this.proj) return;
		for (const f of this.fac) {
			const cont = contagens(this.lista(f.id), f, this.soma);
			const chaves = [...cont.keys()];
			const aSel = this.sel.get(f.id) ?? new Set<string>();
			for (const c of aSel) if (!cont.has(c)) chaves.push(c);

			const sec = e.createDiv({ cls: "uq-sec" });
			const colapsada = this.colapsadas.has(f.id);
			const cab = sec.createDiv({ cls: "uq-sec-cab" });
			cab.createSpan({ text: (colapsada ? "▸ " : "▾ ") + f.titulo });
			cab.createSpan({ cls: "uq-n", text: String(chaves.length) });
			cab.onclick = () => {
				if (colapsada) this.colapsadas.delete(f.id);
				else this.colapsadas.add(f.id);
				this.desenharEsquerda();
			};
			if (colapsada) continue;

			const noConjunto = new Set(chaves);
			const filhos = new Map<string, string[]>();
			const raizes: string[] = [];
			for (const c of chaves) {
				const p = f.pai(c);
				if (p && noConjunto.has(p)) {
					if (!filhos.has(p)) filhos.set(p, []);
					filhos.get(p)!.push(c);
				} else raizes.push(c);
			}
			const posicao = (c: string): number => {
				const i = f.ordem ? f.ordem.indexOf(c) : -1;
				return i < 0 ? 1e9 : i;
			};
			const ordenar = (a: string, b: string) => (f.ordem ? posicao(a) - posicao(b) : 0) || (cont.get(b) ?? 0) - (cont.get(a) ?? 0) || a.localeCompare(b, "pt", { numeric: true });
			const desenhaNo = (c: string, nivel: number) => {
				const sub = (filhos.get(c) ?? []).sort(ordenar);
				this.linhaFaceta(sec, f, c, cont, aSel, nivel, sub.length > 0);
				if (sub.length && (this.abertas.has(f.id + ":" + c) || sub.some((x) => aSel.has(x)))) for (const x of sub) desenhaNo(x, nivel + 1);
			};
			for (const c of raizes.sort(ordenar)) desenhaNo(c, 0);
		}
	}

	private linhaFaceta(pai: HTMLElement, f: Faceta, c: string, cont: Map<string, number>, aSel: Set<string>, nivel: number, temFilhos: boolean): void {
		const n = cont.get(c) ?? 0;
		const linha = pai.createDiv({ cls: "uq-item" + (aSel.has(c) ? " uq-activo" : "") + (n === 0 ? " uq-zero" : "") });
		linha.style.paddingLeft = 6 + nivel * 14 + "px";
		const seta = linha.createSpan({ cls: "uq-seta", text: temFilhos ? (this.abertas.has(f.id + ":" + c) ? "▾" : "▸") : " " });
		if (temFilhos) {
			seta.onclick = (ev) => {
				ev.stopPropagation();
				const k = f.id + ":" + c;
				if (this.abertas.has(k)) this.abertas.delete(k);
				else this.abertas.add(k);
				this.desenharEsquerda();
			};
		}
		linha.createSpan({ cls: "uq-rot", text: f.rotulo(c) });
		linha.createSpan({ cls: "uq-n", text: String(n) });
		linha.onclick = () => {
			let s = this.sel.get(f.id);
			if (!s) {
				s = new Set<string>();
				this.sel.set(f.id, s);
			}
			if (s.has(c)) s.delete(c);
			else s.add(c);
			this.mostrarTodas = false;
			this.desenhar();
		};
	}

	private desenharCentro(): void {
		const e = this.elCentro;
		e.empty();
		const barra = e.createDiv({ cls: "uq-abas" });
		const nProb = this.proj?.problemas.length ?? 0;
		const nErr = this.proj?.problemas.filter((p) => p.gravidade === "erro").length ?? 0;
		this.contentEl.toggleClass("uq-modo-editor", this.aba === "projecto");
		const abas: [Aba, string][] = [["registos", "Registos"]];
		const p0 = this.proj;
		const temTempo = !!p0?.esquema.campos.some((c) => c.papel === "tempo");
		const codigos = p0 ? camposDeCodigo(p0).filter((o) => o.id !== CASO) : [];
		if (temTempo && codigos.length) abas.push(["continuidade", "Continuidade"], ["composicao", "Composição"]);
		if (p0?.esquema.campos.some((c) => c.papel === "relacao")) abas.push(["rede", "Rede"]);
		if (codigos.length) abas.push(["matriz", "Matriz"], ["pesquisa", "Pesquisa"], ["quadro", "Quadro"]);
		if (p0?.registos.length || this.base?.registos.length) abas.push(["palavras", "Palavras"]);
		if (p0) abas.push(["memorandos", "Memorandos"]);
		if (this.base && !this.cego) {
			const com = this.base.esquema.codificadores.filter((c) => this.base!.propostas.get(c.id)?.size);
			if (com.length >= 2) abas.push(["acordo", "Acordo"]);
			if (idFinal(this.base) && com.some((c) => c.papel !== "final")) abas.push(["revisao", "Revisão"]);
		}
		abas.push(["validacao", `Validação (${nErr} erros, ${nProb - nErr} avisos)`], ["projecto", "Definir projecto"]);
		if (!abas.some(([id]) => id === this.aba)) this.aba = "registos";
		for (const [id, rot] of abas) {
			const b = barra.createEl("button", { text: rot, cls: "uq-aba" + (this.aba === id ? " uq-aba-activa" : "") });
			b.setAttr("aria-pressed", String(this.aba === id));
			b.onclick = () => {
				this.aba = id;
				this.desenharCentro();
			};
		}
		if (this.aba === "projecto") {
			const pasta = this.plugin.definicoes.activo;
			if (!pasta) {
				e.createDiv({ cls: "uq-nota", text: "Ainda não há projectos. Usa «Novo projecto» no topo." });
				return;
			}
			void new EditorProjecto(e.createDiv(), this.plugin, pasta, this.base, async () => {
				await this.recarregar();
			}).abrir();
			return;
		}
		if (!this.proj) {
			e.createDiv({ cls: "uq-nota", text: "Ainda não há projectos. Usa «Novo projecto» no topo, ou corre `uniqda novo` (ver AGENTES.md)." });
			return;
		}
		if (this.aba === "validacao") return this.desenharValidacao(e);
		if (this.aba === "acordo") {
			const proj = this.base!;
			return desenharAcordo(e, proj, this.corpus().textos, this.acordo, () => this.desenharCentro(), async (texto) => {
				const pasta = junta(proj.pasta, proj.esquema.revisao?.pasta ?? "_revisao");
				const f = junta(pasta, `acordo_${new Date().toISOString().slice(0, 10)}.md`);
				await this.plugin.escreverFicheiro(f, texto);
				await this.abrirFicheiro(f);
			});
		}
		if (this.aba === "revisao") return desenharRevisao(e, this.corpus(), idFinal(this.base!)!, this.recusas, this.rev, () => this.desenharCentro(), (g, cods) => void this.plugin.abrirProposta(g.unidade, g.chave, cods));
		if (["continuidade", "composicao", "rede", "matriz"].includes(this.aba)) return this.desenharGrafico(e);
		if (["pesquisa", "palavras", "quadro", "memorandos"].includes(this.aba)) return this.desenharAnalise(e);
		this.desenharRegistos(e);
	}

	private desenharAnalise(e: HTMLElement): void {
		const x: Contexto = { c: this.corpus(), comPassagens: !!this.fonte, host: this.plugin, st: this.an, redesenhar: () => this.desenharCentro() };
		const comCodigo = this.fac.filter((f) => this.campo(f.id)?.papel === "codigo" && this.sel.get(f.id)?.size);
		if (this.aba !== "memorandos" && comCodigo.length) e.createDiv({ cls: "uq-aviso", text: `Os filtros por código da esquerda (${comCodigo.map((f) => f.titulo).join(", ")}) não se aplicam aqui; os de caso e de data, sim.` });
		if (this.aba === "pesquisa") desenharPesquisa(e, x);
		else if (this.aba === "palavras") desenharPalavras(e, x);
		else if (this.aba === "quadro") desenharQuadro(e, x, this.resumos);
		else desenharMemorandos(e, x, this.memos);
	}

	/** Botões de exportação de um gráfico: imagem e dados. */
	private exportarGrafico(pai: HTMLElement, el: HTMLElement, nome: string, linhas: () => Celula[][]): void {
		botoesExportar(pai, [
			["PNG", async () => this.plugin.exportar(nome, "png", await paraPng(el))],
			["SVG", () => this.plugin.exportar(nome, "svg", paraSvg(el).svg)],
			["CSV", () => this.plugin.exportar(nome, "csv", paraCsv(linhas()))],
			["Markdown", () => this.plugin.exportar(nome, "md", `# ${nome}\n\n${paraTabelaMd(linhas())}\n`)],
		]);
	}

	private colunasTabela(): { id: string; rotulo: string; valor: (r: Registo) => string }[] {
		const p = this.proj!;
		const out: { id: string; rotulo: string; valor: (r: Registo) => string }[] = [];
		const casos = new Set(p.registos.map((r) => r.caso)).size;
		if (casos > 1) out.push({ id: "_caso", rotulo: "Caso", valor: (r) => r.caso });
		if (p.esquema.campos.some((c) => c.papel === "tempo")) out.push({ id: "_periodo", rotulo: "Data", valor: (r) => r.v[p.esquema.campos.find((c) => c.papel === "tempo")!.id] ?? "" });
		for (const c of p.esquema.campos.filter((x) => x.papel === "codigo")) out.push({ id: c.id, rotulo: c.nome, valor: (r) => (r.cods[c.id] ?? []).join("; ") });
		const texto = p.esquema.campos.find((c) => c.papel === "texto");
		if (texto) out.push({ id: texto.id, rotulo: texto.nome, valor: (r) => r.v[texto.id] ?? "" });
		return out;
	}

	private desenharRegistos(e: HTMLElement): void {
		const cols = this.colunasTabela();
		const valor = (r: Registo, id: string): string => cols.find((c) => c.id === id)?.valor(r) ?? "";
		const lista = this.lista().slice().sort((a, b) => {
			const x = this.ord.campo === "_periodo" ? a.periodo ?? "" : valor(a, this.ord.campo);
			const y = this.ord.campo === "_periodo" ? b.periodo ?? "" : valor(b, this.ord.campo);
			return x.localeCompare(y, "pt", { numeric: true }) * this.ord.sentido || a.ficheiro.localeCompare(b.ficheiro) || a.linha - b.linha;
		});
		if (!lista.length) {
			e.createDiv({ cls: "uq-nota", text: "Nenhum registo com estes filtros." });
			return;
		}
		const linhas = (): Celula[][] => [["Ficheiro", "Linha", ...cols.map((c) => c.rotulo)], ...lista.map((r) => [r.ficheiro, r.linha, ...cols.map((c) => c.valor(r))])];
		botoesExportar(e, [
			["CSV", () => this.plugin.exportar("registos", "csv", paraCsv(linhas()))],
			["Markdown", () => this.plugin.exportar("registos", "md", `# Registos\n\n${paraTabelaMd(linhas())}\n`)],
		]);
		const tab = e.createEl("table", { cls: "uq-tab" });
		const cab = tab.createEl("thead").createEl("tr");
		for (const c of cols) {
			const seta = this.ord.campo === c.id ? (this.ord.sentido === 1 ? " ▲" : " ▼") : "";
			cab.createEl("th", { text: c.rotulo + seta }).onclick = () => {
				this.ord = { campo: c.id, sentido: this.ord.campo === c.id && this.ord.sentido === 1 ? -1 : 1 };
				this.desenharCentro();
			};
		}
		const corpo = tab.createEl("tbody");
		const mostra = this.mostrarTodas ? lista : lista.slice(0, LIMITE_LINHAS);
		for (const r of mostra) {
			const tr = corpo.createEl("tr", { cls: this.escolhido === r ? "uq-escolhida" : "" });
			for (const c of cols) tr.createEl("td", { text: c.valor(r) });
			tr.onclick = () => {
				this.escolhido = r;
				this.desenharCentro();
				this.desenharDireita();
			};
		}
		if (lista.length > mostra.length) {
			e.createEl("button", { text: `Mostrar as restantes ${lista.length - mostra.length} linhas` }).onclick = () => {
				this.mostrarTodas = true;
				this.desenharCentro();
			};
		}
	}

	// ---------- vistas gráficas ----------

	private iniciarEscolhas(): void {
		const p = this.proj;
		if (!p || this.cfgPasta === p.pasta) return;
		this.cfgPasta = p.pasta;
		// por omissão, o campo com mais códigos serve a continuidade e o seguinte a composição
		const tamanho = (id: string): number => {
			const c = p.esquema.campos.find((x) => x.id === id);
			return c?.livro ? p.livros.get(c.livro)?.codigos.size ?? 0 : c?.valores?.length ?? 0;
		};
		const cods = camposDeCodigo(p)
			.filter((o) => o.id !== CASO)
			.sort((x, y) => tamanho(y.id) - tamanho(x.id));
		const nivelPara = (campo: string): Nivel => (p.esquema.campos.find((c) => c.id === campo)?.livro && [...(p.livros.get(p.esquema.campos.find((c) => c.id === campo)!.livro!)?.codigos.values() ?? [])].some((x) => x.pai) ? "principal" : "detalhado");
		const a = cods[0]?.id ?? "";
		const b = cods[1]?.id ?? a;
		const c = cods[2]?.id ?? b;
		this.cont = { campo: a, nivel: nivelPara(a) };
		this.comp = { campo: b, nivel: nivelPara(b) };
		const temCasos = camposDeCodigo(p).some((o) => o.id === CASO);
		this.matL = temCasos ? { campo: CASO, nivel: "detalhado" } : { campo: a, nivel: nivelPara(a) };
		this.matC = { campo: temCasos ? a : c, nivel: nivelPara(temCasos ? a : c) };
	}

	private escolha(pai: HTMLElement, rotulo: string, e: Escolha, opcoes: Opcao[], aoMudar: () => void, comNivel = true): void {
		const caixa = pai.createDiv({ cls: "uq-g-escolha" });
		caixa.createSpan({ text: rotulo + " " });
		const s = caixa.createEl("select");
		for (const o of opcoes) s.createEl("option", { value: o.id, text: o.rotulo });
		s.value = e.campo;
		s.onchange = () => {
			e.campo = s.value;
			aoMudar();
		};
		if (comNivel && e.campo !== CASO) {
			const n = caixa.createEl("select");
			n.createEl("option", { value: "principal", text: "nível principal" });
			n.createEl("option", { value: "detalhado", text: "nível detalhado" });
			n.value = e.nivel;
			n.onchange = () => {
				e.nivel = n.value as Nivel;
				aoMudar();
			};
		}
	}

	private escolhaModo(pai: HTMLElement, opcoes: [string, string][], valor: string, aoMudar: (v: string) => void): void {
		const caixa = pai.createDiv({ cls: "uq-g-escolha" });
		caixa.createSpan({ text: "Valores: " });
		const s = caixa.createEl("select", { cls: "uq-g-modo" });
		for (const [v, t] of opcoes) s.createEl("option", { value: v, text: t });
		s.value = valor;
		s.onchange = () => {
			aoMudar(s.value);
			this.desenharCentro();
		};
	}

	/** Vai para os registos com os filtros indicados (um valor por faceta). */
	private irPara(filtros: [string, string][]): void {
		for (const [id, valor] of filtros) this.sel.set(id, new Set([valor]));
		this.aba = "registos";
		this.mostrarTodas = false;
		this.desenhar();
	}

	private desenharGrafico(e: HTMLElement): void {
		const p = this.proj!;
		const w = (r: Registo) => (this.soma === "linhas" ? 1 : r.peso);
		const regs = this.lista();
		const cods = camposDeCodigo(p).filter((o) => o.id !== CASO);
		const todos = camposDeCodigo(p);
		const tempo = p.esquema.campos.find((c) => c.papel === "tempo")?.id ?? "";
		const relacao = p.esquema.campos.find((c) => c.papel === "relacao")?.id ?? "";
		const barra = e.createDiv({ cls: "uq-g-controlos" });
		const redesenha = () => {
			this.desenharCentro();
		};
		if (this.aba === "continuidade") {
			this.escolha(barra, "Linhas:", this.cont, cods, redesenha);
			const c = continuidade(p, regs, this.cont.campo, this.cont.nivel, w);
			const g = e.createDiv();
			this.exportarGrafico(barra, g, "continuidade", () => [["Caso", "Código", "Período", "Peso"], ...c.casos.flatMap((m) => m.chaves.flatMap((k) => c.periodos.filter((d) => m.celulas[k]?.[d]).map((d): Celula[] => [m.caso, rotuloChave(p, this.cont.campo, k), d.replace(/s$/, ""), m.celulas[k][d]])))]);
			desenharContinuidade(g, c.periodos, c.casos, (k) => rotuloChave(p, this.cont.campo, k), (caso, k, per) => this.irPara([[CASO, caso], [this.cont.campo, k], [tempo, per]]));
		} else if (this.aba === "composicao") {
			this.escolha(barra, "Cores:", this.comp, cods, redesenha);
			this.escolhaModo(barra, [["n", "contagem"], ["pct", "percentagem"]], this.compRelativo ? "pct" : "n", (v) => (this.compRelativo = v === "pct"));
			const c = composicao(p, regs, this.comp.campo, this.comp.nivel, w);
			const g = e.createDiv();
			this.exportarGrafico(barra, g, "composição", () => [["Caso", "Período", "Código", "Peso"], ...c.casos.flatMap((m) => c.periodos.flatMap((d) => c.chaves.filter((k) => m.celulas[d]?.[k]).map((k): Celula[] => [m.caso, d.replace(/s$/, ""), rotuloChave(p, this.comp.campo, k), m.celulas[d][k]])))]);
			desenharComposicao(g, c.periodos, c.chaves, c.casos, (k) => rotuloChave(p, this.comp.campo, k), (caso, per, k) => this.irPara([[CASO, caso], [tempo, per], [this.comp.campo, k]]), this.compRelativo);
		} else if (this.aba === "rede") {
			const r = rede(regs, relacao, w);
			const g = e.createDiv();
			this.exportarGrafico(barra, g, "rede", () => [["De", "Para", "Natureza", "Peso", "Linhas"], ...r.arestas.map((a): Celula[] => [a.de, a.para, a.natureza, a.peso, a.linhas])]);
			desenharRede(g, r.nos, r.arestas, (de, para, nat) => this.irPara([[CASO, para], [relacao, `${de}:${nat}`]]));
		} else {
			const sobre = this.matSobre && !!this.fonte;
			if (this.fonte) {
				const cx = barra.createDiv({ cls: "uq-g-escolha" });
				cx.createSpan({ text: "Conta: " });
				const s = cx.createEl("select", { cls: "uq-g-conta" });
				s.createEl("option", { value: "", text: p.esquema.documentos.length ? "passagens com os dois códigos" : "unidades com os dois códigos" });
				s.createEl("option", { value: "sobre", text: "passagens que se sobrepõem" });
				s.value = sobre ? "sobre" : "";
				s.onchange = () => {
					this.matSobre = s.value === "sobre";
					// a sobreposição é entre códigos; o caso não serve de linha
					if (this.matSobre) for (const [x, outro] of [[this.matL, this.matC], [this.matC, this.matL]]) if (x.campo === CASO) Object.assign(x, { campo: (cods.find((c) => c.id !== outro.campo) ?? cods[0]).id, nivel: "principal" });
					this.desenharCentro();
				};
			}
			this.escolha(barra, "Linhas:", this.matL, sobre ? cods : todos, redesenha);
			this.escolha(barra, "Colunas:", this.matC, sobre ? cods : todos, redesenha);
			this.escolhaModo(barra, [["contagem", "contagem"], ["linha", "% da linha"], ["coluna", "% da coluna"]], this.matModo, (v) => (this.matModo = v as ModoMatriz));
			const [rL, rC] = [(k: string) => rotuloChave(p, this.matL.campo, k), (k: string) => rotuloChave(p, this.matC.campo, k)];
			const g = e.createDiv();
			if (sobre) {
				const { m, inteiras } = sobreposicao(this.corpus(), this.matL.campo, this.matL.nivel, this.matC.campo, this.matC.nivel, this.matModo);
				if (!m.linhas.length) {
					g.createDiv({ cls: "uq-nota", text: "Nenhuma passagem destes dois campos tem texto em comum, com estes filtros." + (inteiras ? ` ${inteiras} códigos estão postos na unidade inteira e não contam aqui.` : "") });
					return;
				}
				this.exportarGrafico(barra, g, "sobreposição", () => linhasMatriz(m, rL, rC, this.matModo));
				const nota = this.matModo === "contagem" ? "Cada célula é o número de pares de passagens dos dois códigos que têm texto em comum. Clica para as ver." : `Cada célula é a percentagem das passagens da ${this.matModo} que têm texto em comum com alguma do outro código. O N é o total de passagens da ${this.matModo}.`;
				desenharMatriz(g, m, rL, rC, (l, c) => {
					this.an.consulta = { codigos: [chaveCod(this.matL.campo, l)], condicoes: [{ nao: false, relacao: "sobreposto", codigos: [chaveCod(this.matC.campo, c)] }], texto: "", palavras: 50 };
					this.aba = "pesquisa";
					this.desenharCentro();
				}, this.matModo, nota + (inteiras ? ` Ficam de fora ${inteiras} códigos postos na unidade inteira.` : ""));
				return;
			}
			const m = matriz(p, regs, this.matL.campo, this.matL.nivel, this.matC.campo, this.matC.nivel, w);
			if (m.linhas.length && m.colunas.length) this.exportarGrafico(barra, g, "matriz", () => linhasMatriz(m, rL, rC, this.matModo));
			desenharMatriz(g, m, rL, rC, (l, c) => this.irPara([[this.matL.campo, l], [this.matC.campo, c]]), this.matModo);
		}
	}

	private desenharValidacao(e: HTMLElement): void {
		const ps = this.proj!.problemas;
		if (!ps.length) {
			e.createDiv({ cls: "uq-nota", text: "Sem erros nem avisos." });
			return;
		}
		const tab = e.createEl("table", { cls: "uq-tab" });
		const cab = tab.createEl("thead").createEl("tr");
		for (const h of ["", "Ficheiro", "Linha", "Campo", "Problema"]) cab.createEl("th", { text: h });
		const corpo = tab.createEl("tbody");
		for (const p of [...ps].sort((a, b) => (a.gravidade === b.gravidade ? 0 : a.gravidade === "erro" ? -1 : 1)).slice(0, 500)) {
			const tr = corpo.createEl("tr");
			tr.createEl("td", { text: p.gravidade === "erro" ? "●" : "○", cls: p.gravidade === "erro" ? "uq-erro" : "uq-aviso" });
			tr.createEl("td", { text: p.ficheiro.split("/").pop() ?? p.ficheiro });
			tr.createEl("td", { text: p.linha ? String(p.linha) : "" });
			tr.createEl("td", { text: p.campo ?? "" });
			tr.createEl("td", { text: p.mensagem });
			tr.onclick = () => void this.abrirFicheiro(p.ficheiro, p.linha);
		}
	}

	private desenharDireita(): void {
		const e = this.elDir;
		e.empty();
		const r = this.escolhido;
		const p = this.proj;
		if (!r || !p) {
			e.createDiv({ cls: "uq-nota", text: "Escolhe um registo para ver a ficha." });
			return;
		}
		e.createEl("h3", { text: r.caso });
		const dl = e.createEl("dl", { cls: "uq-dl" });
		for (const c of p.esquema.campos) {
			const v = r.v[c.id] ?? "";
			if (!v) continue;
			dl.createEl("dt", { text: c.nome });
			const dd = dl.createEl("dd");
			if (c.tipo === "codigo" || c.tipo === "enum") {
				const livro = c.livro ? p.livros.get(c.livro) : undefined;
				dd.setText((r.cods[c.id] ?? []).map((x) => (livro?.codigos.get(x)?.nome ? `${x} · ${livro.codigos.get(x)!.nome}` : x)).join("; "));
			} else if (c.tipo === "ligacao") {
				this.ligacoes(dd, v);
			} else dd.setText(v);
		}
		e.createDiv({ cls: "uq-botoes" }).createEl("button", { text: r.passagem || r.texto !== undefined ? "Abrir na nota" : "Abrir a linha na tabela" }).onclick = () => void this.abrirFicheiro(r.ficheiro, r.linha);
	}

	private ligacoes(dd: HTMLElement, texto: string): void {
		const re = /\[\[([^\]|#]+?)(?:[|#][^\]]*)?\]\]/g;
		let m: RegExpExecArray | null;
		let resto = texto;
		while ((m = re.exec(texto)) !== null) {
			const destino = m[1].trim();
			const a = dd.createEl("a", { text: destino, href: "#", cls: "uq-lig" });
			a.onclick = (ev) => {
				ev.preventDefault();
				void this.abrirDestino(destino);
			};
			dd.createSpan({ text: " " });
			resto = resto.replace(m[0], "");
		}
		resto = resto.replace(/^[\s,;]+|[\s,;]+$/g, "");
		if (resto) dd.createDiv({ cls: "uq-nota", text: resto });
	}

	private async abrirDestino(destino: string): Promise<void> {
		const f = this.app.metadataCache.getFirstLinkpathDest(destino, "");
		if (!(f instanceof TFile)) return void this.app.workspace.openLinkText(destino, "", "split");
		await this.app.workspace.getLeaf("split").openFile(f);
	}

	private async abrirFicheiro(caminho: string, linha?: number): Promise<void> {
		const f = this.app.vault.getAbstractFileByPath(caminho);
		if (!(f instanceof TFile)) return;
		await this.app.workspace.getLeaf("split").openFile(f, linha ? { eState: { line: linha - 1 } } : undefined);
	}
}
