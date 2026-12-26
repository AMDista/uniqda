// Vista de codificação ao estilo dos programas de QDA: sistema de documentos, navegador com faixas
// de codificação na margem, sistema de códigos e segmentos recuperados. Edita só a codificação do
// investigador (`_codificadores/<final>.md`) e os livros; as tabelas de dados mudam ao sincronizar.

import { ItemView, Menu, Modal, Notice, Setting, WorkspaceLeaf } from "obsidian";
import type UniQdaPlugin from "./main";
import { acrescentarCodificador, ascendentes, caminhoDe, Campo, Codigo, DocumentoRef, folhas, junta, lerLivro, lerPropostas, LinhaProposta, Livro, livroModelo, nomeBase, norm, Projeto, Registo, resolverCodigo, substituirTabelaLivro, verificarRegras } from "./nucleo";
import {
	ancoraDe,
	aplicarCodigo,
	codificadorActivo,
	codigoNovo,
	codigosDe,
	contagemCodigos,
	coresDoLivro,
	Historico,
	idFinal,
	importarDasTabelas,
	lerTextoIntegral,
	linhasDe,
	marcarSemCodigos,
	moverLimite,
	regravar,
	relevancia,
	retirarCodigo,
	Segmento,
	segmentosDe,
	textoDaUnidade,
} from "./codificacao";
import { chaveItem, editarDocumentos, Item, itensDe, Marca, marcasMarkdown, livroComNovos, porNoLivro, POR_CONFIRMAR, procurarCodigos } from "./documentos";
import { escreverCelulaCodigos } from "./revisao";
import { Mudanca, Operacao, Plano, planear, resumoPlano } from "./gerir_codigos";
import { Escolher, ImportarCodigos } from "./importar_ui";
import { comoRecusa, correrSugestoes, ficheiroRecusas, Grupo, idSugestoes, juntarSugestoes, lerRecusas, mudarRecusas, porDecidir, Progresso, resumoBalanco } from "./sugerir";
import { EscolhaSugerir, SugerirCodigos } from "./sugerir_ui";

export const TIPO_CODIFICAR = "uniqda-codificar";

type FiltroDocs = "todas" | "por-codificar" | "discordancia" | "violacoes";



/** Código e nome, sem repetir o nome quando o próprio código já o diz («Gente:Regente»). */
const rotulo = (codigo: string, nome: string): string => (codigo === nome || codigo.endsWith(":" + nome) ? codigo : `${codigo}  ${nome}`);

export class VistaCodificar extends ItemView {
	private proj: Projeto | null = null;
	private fin: string | null = null;
	private integral = new Map<string, string>();
	private actual: Registo | null = null;
	private texto = "";
	private mostrar = new Set<string>();
	private filtroDocs: FiltroDocs = "todas";
	private pesqDocs = "";
	private pesqCodigos = "";
	private recuperar = new Set<string>(); // "campo\u0001codigo"
	private activo: Item | null = null;
	private fechados = new Set<string>();
	private gravarT: number | null = null;
	private sujo = false;
	/** Conta as alterações do investigador, para não as perder durante uma leitura ou uma gravação. */
	private versao = 0;
	/** Texto do ficheiro do codificador que corresponde ao que está em memória. */
	private lido: string | null = null;
	/** Últimos textos que esta vista escreveu, para ignorar o aviso das próprias escritas. */
	private escritos = new Map<string, string>();
	private cadeia: Promise<void> = Promise.resolve();
	private recargaT: number | null = null;
	private hist = new Historico();
	private contexto = "";
	/** Passagem seleccionada: fica memorizada quando o foco sai do texto. */
	private sel: [number, number] | null = null;
	private aSeleccionar = false;
	/** Segmento à espera de novos limites: a próxima selecção ajusta-o em vez de abrir a janela de códigos. */
	private aAjustar: Segmento | null = null;
	private segActivo: Segmento | null = null;
	private recentes: string[] = []; // "campo\u0001codigo", o mais recente primeiro
	private rapido: HTMLElement | null = null;
	private arrasto: Item | null = null;
	private cores = new Map<string, Map<string, string>>();

	private elTopo!: HTMLElement;
	private elDocs!: HTMLElement;
	private elNav!: HTMLElement;
	private elRec!: HTMLElement;
	private elCod!: HTMLElement;

	constructor(leaf: WorkspaceLeaf, private plugin: UniQdaPlugin) {
		super(leaf);
	}
	getViewType(): string {
		return TIPO_CODIFICAR;
	}
	getDisplayText(): string {
		return "UniQDA · Codificar";
	}
	getIcon(): string {
		return "highlighter";
	}

	async onOpen(): Promise<void> {
		const raiz = this.contentEl;
		raiz.empty();
		raiz.addClass("uq-qda");
		this.elTopo = raiz.createDiv({ cls: "uq-qda-topo" });
		this.elDocs = raiz.createDiv({ cls: "uq-qda-docs" });
		this.elNav = raiz.createDiv({ cls: "uq-qda-nav" });
		this.elRec = raiz.createDiv({ cls: "uq-qda-rec" });
		this.elCod = raiz.createDiv({ cls: "uq-qda-cod" });
		this.registerDomEvent(document, "keydown", (ev) => this.tecla(ev));
		this.registerDomEvent(document, "mouseup", (ev) => this.aoLargar(ev));
		this.registerDomEvent(document, "dragend", () => {
			this.arrasto = null;
			this.aSeleccionar = false;
		});
		this.registerDomEvent(window, "resize", () => this.desenharFaixas());
		await this.recarregar();
	}

	/** Chamado pelo plugin quando muda um ficheiro do projecto. */
	agendarRecarga(caminho: string): void {
		if (this.recargaT) window.clearTimeout(this.recargaT);
		this.recargaT = window.setTimeout(async () => {
			this.recargaT = null;
			if (this.rapido) return this.agendarRecarga(caminho); // não fechar a janela a meio de uma escolha
			const t = await this.plugin.lerFicheiro(caminho);
			if (t !== null && this.escritos.get(caminho) === t) return;
			void this.recarregar();
		}, 300);
	}

	/** Relê o projecto. As leituras correm uma de cada vez, e nenhuma deita fora alterações por gravar. */
	recarregar(manterUnidade = true): Promise<void> {
		this.cadeia = this.cadeia
			.then(() => this.recarregarJa(manterUnidade))
			.catch((e) => {
				console.error("UniQDA", e);
				new Notice(`UniQDA: ${(e as Error).message}`, 10000);
			});
		return this.cadeia;
	}

	private async recarregarJa(manterUnidade: boolean): Promise<void> {
		for (;;) {
			if (this.gravarT) window.clearTimeout(this.gravarT);
			this.gravarT = null;
			if (this.sujo) await this.gravarJa();
			const v = this.versao;
			const pasta = this.plugin.definicoes.activo;
			const proj = pasta ? await this.plugin.carregar(pasta) : null;
			const fin = proj ? codificadorActivo(proj, this.plugin.definicoes.codificador) : null;
			const recusas = proj ? lerRecusas(await this.plugin.lerFicheiro(ficheiroRecusas(proj))) : [];
			const f = proj && fin ? this.ficheiroFinal(proj, fin) : "";
			const lido = f ? await this.plugin.lerFicheiro(f) : null;
			const ti = proj?.esquema.revisao?.textoIntegral;
			const integral = proj && ti ? lerTextoIntegral(await this.plugin.lerFicheiro(junta(proj.pasta, ti))) : new Map<string, string>();
			await this.esperarRapido();
			if (v !== this.versao) continue; // codificou-se durante a leitura: gravar e reler
			if (proj && fin && lido !== null) proj.propostas.set(fin, lerPropostas(proj, lido, f, fin));
			const id = manterUnidade ? this.actual?.id : undefined;
			const ctx = `${pasta}\u0001${fin}`;
			if (ctx !== this.contexto) {
				this.hist.limpar();
			this.accoes = [];
				this.recentes = [];
				this.activo = null;
				this.mostrar.clear();
				this.contexto = ctx;
			}
			Object.assign(this, { proj, fin, lido, integral, recusas });
			this.pintarCores();
			const textoAntes = this.texto;
			this.actual = (id && proj?.registos.find((r) => r.id === id)) || proj?.registos[0] || null;
			if (!proj || !this.actual || this.actual.id !== id || textoDaUnidade(proj, this.actual, integral) !== textoAntes) this.sel = null;
			// uma leitura em segundo plano não pode fechar o segmento que se está a acertar
			const sa = this.segActivo;
			this.segActivo = (sa && proj && fin && this.actual?.id === sa.unidade && segmentosDe(proj, fin, sa.unidade, textoDaUnidade(proj, this.actual, integral)).find((x) => x.campo === sa.campo && x.codigo === sa.codigo && x.citacao === sa.citacao && x.ini === sa.ini)) || null;
			if (this.aAjustar) this.aAjustar = this.segActivo;
			if (this.activo) this.activo = this.itens().find((x) => this.chave(x) === this.chave(this.activo!)) ?? null;
			this.desenharTudo();
			return;
		}
	}

	/** Não redesenhar enquanto se escolhe um código: a janela fechava-se a meio da escrita. */
	private async esperarRapido(): Promise<void> {
		while (this.rapido) await new Promise((r) => window.setTimeout(r, 100));
	}

	private ficheiroFinal(p: Projeto, fin: string): string {
		return junta(p.pasta, `_codificadores/${fin}.md`);
	}
	private pintarCores(): void {
		this.cores = new Map();
		for (const c of this.camposCodigo()) this.cores.set(c.id, coresDoLivro(this.proj!.livros.get(c.livro!)));
	}
	private chave(i: Item): string {
		return chaveItem(i);
	}
	/** A nota é um dos documentos do projecto aberto? */
	eDocumento(caminho: string): boolean {
		return !!this.proj?.registos.some((r) => r.texto !== undefined && r.ficheiro === caminho);
	}

	/** Toda a alteração à codificação passa por aqui: regista-se para anular, redesenha-se e grava-se. */
	private alterar(rotulo: string, fazer: () => void): boolean {
		const p = this.proj;
		if (!p || !this.fin) return false;
		const antes = linhasDe(p, this.fin);
		fazer();
		if (!this.hist.registar(rotulo, antes, linhasDe(p, this.fin))) return false;
		this.accoes.push("codificar");
		this.mudou();
		return true;
	}
	anular(): void {
		this.passo(false);
	}
	refazer(): void {
		this.passo(true);
	}
	private passo(frente: boolean): void {
		if (!this.proj || !this.fin) return;
		if (!frente) {
			const u = this.accoes.pop();
			if (Array.isArray(u)) return void this.mudarRecusas([], u).then((ok) => ok && new Notice(`Anulada: ${u.length === 1 ? "a recusa" : `${u.length} recusas`}`));
		} else this.accoes.push("codificar");
		const x = frente ? this.hist.refazer(this.proj, this.fin) : this.hist.anular(this.proj, this.fin);
		if (!x && !frente && this.gestaoAnulavel()) return void this.anularGestao();
		if (!x) return void new Notice(frente ? "Nada para refazer." : "Nada para anular.");
		const u = (x.tirou[0] ?? x.pos[0]).unidade;
		const r = this.proj.registos.find((y) => y.id === u);
		if (r && r !== this.actual) {
			this.actual = r;
			this.sel = null;
		}
		this.mudou();
		new Notice(`${frente ? "Refeito" : "Anulado"}: ${x.rotulo}`);
	}

	private camposCodigo(): Campo[] {
		return this.proj ? this.proj.esquema.campos.filter((c) => c.tipo === "codigo" && c.livro && this.proj!.livros.has(c.livro) && !c.colunas.length) : [];
	}
	private outros(): { id: string; nome: string }[] {
		// quem codifica às cegas não vê o trabalho dos outros
		return this.proj && !this.cego() ? this.proj.esquema.codificadores.filter((c) => c.id !== this.fin && this.proj!.propostas.has(c.id)) : [];
	}
	/** Um codificador que não é o final trabalha sem ver as propostas dos outros. */
	private cego(): boolean {
		return !!this.proj && !!this.fin && this.fin !== idFinal(this.proj);
	}
	private cor(campo: string, codigo: string): string {
		return this.cores.get(campo)?.get(codigo) ?? "#888888";
	}
	private nomeCodigo(campo: string, codigo: string): string {
		const c = this.proj?.esquema.campos.find((x) => x.id === campo);
		return (c?.livro && this.proj?.livros.get(c.livro)?.codigos.get(codigo)?.nome) || "";
	}
	private dica(campo: string, codigo: string): string {
		const c = this.proj?.esquema.campos.find((x) => x.id === campo);
		const d = c?.livro ? this.proj?.livros.get(c.livro)?.codigos.get(codigo) : undefined;
		return d ? `${codigo} · ${d.nome}${d.descricao ? "\n\n" + d.descricao : ""}` : codigo;
	}

	private desenharTudo(): void {
		this.desenharTopo();
		this.desenharDocs();
		this.desenharNav();
		this.desenharCodigos();
		this.desenharRecuperados();
	}

	// ---------- topo ----------

	private desenharTopo(): void {
		const e = this.elTopo;
		e.empty();
		const p = this.proj;
		e.createSpan({ cls: "uq-projecto", text: p ? p.esquema.nome : "Sem projecto activo" });
		if (!p) return;
		if (!this.fin) {
			e.createSpan({ cls: "uq-aviso", text: " Ainda não há um codificador «final» (a tua codificação). " });
			e.createEl("button", { text: "Criar a minha codificação" }).onclick = () => void this.criarFinal();
			return;
		}
		const lq = e.createEl("label", { cls: "uq-resumo", text: "A codificar como " });
		const quem = lq.createEl("select", { cls: "uq-qda-quem" });
		for (const c of p.esquema.codificadores.filter((x) => x.tipo === "humano")) quem.createEl("option", { value: c.id, text: c.nome + (c.papel === "final" ? "" : " (às cegas)") });
		quem.createEl("option", { value: "+", text: "+ outra pessoa…" });
		quem.value = this.fin;
		quem.onchange = () => {
			const v = quem.value;
			quem.value = this.fin!;
			if (v === "+") this.novaPessoa();
			else void this.mudarPessoa(v);
		};
		if (this.cego()) e.createSpan({ cls: "uq-aviso", text: "às cegas: as propostas dos outros não aparecem" });
		e.createSpan({ cls: "uq-qda-gravacao" });
		this.estadoGravacao(this.gravacao);
		const outros = this.outros();
		if (outros.length) {
			e.createSpan({ cls: "uq-resumo", text: "Mostrar propostas: " });
			for (const o of outros) {
				const l = e.createEl("label", { cls: "uq-qda-togg" });
				const cb = l.createEl("input", { type: "checkbox" });
				cb.checked = this.mostrar.has(o.id);
				l.appendText(" " + o.nome);
				cb.onchange = () => {
					this.propActiva = "";
					if (cb.checked) this.mostrar.add(o.id);
					else this.mostrar.delete(o.id);
					this.desenharNav();
					this.desenharDocs();
				};
			}
		}
		const acc = e.createDiv({ cls: "uq-qda-acc" });
		const vazia = !(p.propostas.get(this.fin)?.size);
		if (this.aSugerir) {
			const { nome, p: g } = this.aSugerir;
			acc.createSpan({ cls: "uq-resumo uq-sug-progresso", text: `O ${nome} está a ler: ${g.feitos} de ${g.total}, ${g.novas} sugestões` });
			acc.createEl("button", { text: "Parar" }).onclick = () => this.aSugerir?.corte.abort();
		} else if (!this.cego() && this.plugin.modelos().length) {
			const b = acc.createEl("button", { cls: "uq-sug-abrir", text: "Sugerir códigos…" });
			b.setAttr("title", "Pedir a um modelo que proponha códigos; nada entra na tua codificação sem aceitares");
			b.onclick = () => this.abrirSugerir();
		}
		if (vazia && !this.cego() && p.registos.some((r) => this.camposCodigo().some((c) => (r.cods[c.id] ?? []).length))) {
			acc.createEl("button", { text: "Começar pelos códigos das tabelas" }).onclick = () => {
				this.alterar("começar pelas tabelas", () => new Notice(`UniQDA: ${importarDasTabelas(p, this.fin!)} códigos copiados das tabelas (unidade inteira).`));
				this.desenharTopo();
			};
		}
		const bA = acc.createEl("button", { text: "↶" });
		bA.setAttr("title", "Anular (Ctrl+Z)");
		bA.onclick = () => this.anular();
		const bR = acc.createEl("button", { text: "↷" });
		bR.setAttr("title", "Refazer (Ctrl+Shift+Z)");
		bR.onclick = () => this.refazer();
		const orfas = p.orfas.get(this.fin)?.length ?? 0;
		if (orfas) e.createSpan({ cls: "uq-erro", text: `⚠ ${orfas} ${orfas === 1 ? "linha" : "linhas"} por ligar` }).setAttr("title", "Linhas da tua codificação que apontam para uma unidade, campo ou código que já não existe. Estão guardadas no ficheiro e nada se perde.");
		if (!this.cego() && p.registos.some((r) => r.texto === undefined)) acc.createEl("button", { text: "Sincronizar tabelas…" }).onclick = () => void this.sincronizar();
	}

	private async criarFinal(): Promise<void> {
		const p = this.proj!;
		const f = junta(p.pasta, "_projecto.md");
		const t = await this.plugin.lerFicheiro(f);
		if (t === null) return;
		await this.plugin.escreverFicheiro(f, acrescentarCodificador(t, { id: "investigador", nome: "Investigador", tipo: "humano", papel: "final" }));
		new Notice("UniQDA: codificação do investigador criada (_codificadores/investigador.md ao primeiro código).");
		await this.recarregar();
	}

	// ---------- sistema de documentos ----------

	private estadoUnidade(r: Registo): { feito: number; total: number; violacoes: string[]; discordancia: boolean } {
		const p = this.proj!;
		const campos = this.camposCodigo();
		if (r.texto !== undefined) return { feito: this.nPassagens(r) ? campos.length : 0, total: campos.length, violacoes: [], discordancia: false };
		let feito = 0;
		const violacoes: string[] = [];
		let discordancia = false;
		for (const c of campos) {
			const f = this.fin ? codigosDe(p, this.fin, r.id, c.id) : null;
			if (f !== null) {
				feito++;
				violacoes.push(...verificarRegras(c, p.livros.get(c.livro!), f));
			}
			const props = (this.cego() ? [] : p.esquema.codificadores).filter((x) => x.papel === "decide").map((x) => codigosDe(p, x.id, r.id, c.id)).filter((x): x is string[] => x !== null);
			if (props.length >= 2 && props.some((x) => x.join(";") !== props[0].join(";"))) discordancia = true;
		}
		return { feito, total: campos.length, violacoes, discordancia };
	}

	private desenharDocs(): void {
		const e = this.elDocs;
		e.empty();
		const p = this.proj;
		if (!p) return;
		const cab = e.createDiv({ cls: "uq-qda-cab" });
		cab.createSpan({ text: "Documentos" });
		const mais = cab.createEl("button", { cls: "uq-qda-mini uq-qda-juntar", text: "+ juntar nota" });
		mais.setAttr("title", "Juntar notas do vault para codificar (a nota não é alterada)");
		mais.onclick = (ev) => this.menuJuntar(ev);
		const ctl = e.createDiv({ cls: "uq-qda-ctl" });
		const pesq = ctl.createEl("input", { type: "search", placeholder: "Procurar unidade…" });
		pesq.value = this.pesqDocs;
		pesq.oninput = () => {
			this.pesqDocs = pesq.value;
			this.desenharListaDocs(lista);
		};
		const sel = ctl.createEl("select");
		for (const [v, t] of [["todas", "Todas"], ["por-codificar", "Por codificar"], ["discordancia", "Modelos discordam"], ["violacoes", "Com violações"]] as [FiltroDocs, string][]) sel.createEl("option", { value: v, text: t });
		sel.value = this.filtroDocs;
		sel.onchange = () => {
			this.filtroDocs = sel.value as FiltroDocs;
			this.desenharListaDocs(lista);
		};
		const lista = e.createDiv({ cls: "uq-qda-lista" });
		this.desenharListaDocs(lista);
	}

	/** Passagens distintas que o investigador codificou num documento. */
	private nPassagens(r: Registo, campo?: string): number {
		const m = this.fin ? this.proj!.propostas.get(this.fin)?.get(r.id) : undefined;
		const k = new Set<string>();
		for (const [c, l] of m ?? []) if (!campo || c === campo) for (const x of l) k.add(`${x.ini ?? ""}\u0001${x.citacao}`);
		return k.size;
	}

	private titulo(r: Registo): string {
		const p = this.proj!;
		const c = p.esquema.campos.find((x) => x.id === "titulo") ?? p.esquema.campos.find((x) => x.papel === "atributo" && x.tipo === "texto" && (r.v[x.id] ?? "").length > 0 && (r.v[x.id] ?? "").length < 80);
		return c ? r.v[c.id] ?? "" : "";
	}

	private visiveis(): Registo[] {
		const p = this.proj!;
		const q = norm(this.pesqDocs);
		return p.registos.filter((r) => {
			if (q && ![r.id, this.titulo(r), textoDaUnidade(p, r, this.integral)].some((x) => norm(x).includes(q))) return false;
			if (this.filtroDocs === "todas") return true;
			const s = this.estadoUnidade(r);
			if (this.filtroDocs === "por-codificar") return s.feito < s.total;
			if (this.filtroDocs === "discordancia") return s.discordancia;
			return s.violacoes.length > 0;
		});
	}

	private desenharListaDocs(e: HTMLElement): void {
		e.empty();
		const porCaso = new Map<string, Registo[]>();
		for (const r of this.visiveis()) {
			if (!porCaso.has(r.caso)) porCaso.set(r.caso, []);
			porCaso.get(r.caso)!.push(r);
		}
		for (const [caso, rs] of porCaso) {
			const fechado = this.fechados.has("doc:" + caso);
			const h = e.createDiv({ cls: "uq-sec-cab", text: `${fechado ? "▸" : "▾"} ${caso}` });
			h.createSpan({ cls: "uq-n", text: String(rs.length) });
			h.onclick = () => {
				if (fechado) this.fechados.delete("doc:" + caso);
				else this.fechados.add("doc:" + caso);
				this.desenharListaDocs(e);
			};
			if (fechado) continue;
			for (const r of rs) {
				const s = this.estadoUnidade(r);
				const it = e.createDiv({ cls: "uq-item" + (r === this.actual ? " uq-activo" : "") });
				const marca = s.violacoes.length ? "⚠" : s.feito === 0 ? "○" : s.feito < s.total ? "◐" : "●";
				it.createSpan({ cls: "uq-qda-marca" + (s.violacoes.length ? " uq-erro" : ""), text: marca });
				it.createSpan({ cls: "uq-rot", text: `${r.id}  ${this.titulo(r)}` });
				if (s.discordancia) it.createSpan({ cls: "uq-n", text: "≠" }).setAttr("title", "Os codificadores «decide» discordam nesta unidade");
				if (r.texto !== undefined) {
					it.createSpan({ cls: "uq-n", text: String(this.nPassagens(r)) });
					it.setAttr("title", `${r.ficheiro}\n${this.nPassagens(r)} passagens codificadas`);
					it.oncontextmenu = (ev) => this.menuDocumento(ev, r);
				} else it.setAttr("title", `${r.id}\n${s.feito}/${s.total} campos codificados${s.violacoes.length ? "\n" + s.violacoes.join("\n") : ""}`);
				it.onclick = () => this.irPara(r);
			}
		}
	}

	private menuJuntar(ev: MouseEvent): void {
		const m = new Menu();
		const pasta = this.proj!.pasta;
		const ha = new Set(this.proj!.registos.filter((r) => r.texto !== undefined).map((r) => r.ficheiro));
		m.addItem((i) => i.setTitle("Juntar uma nota…").setIcon("file-plus").onClick(() => {
			const notas = this.app.vault.getMarkdownFiles().map((f) => f.path).filter((f) => !ha.has(f) && !f.startsWith(pasta + "/")).sort((a, b) => a.localeCompare(b, "pt"));
			new Escolher(this.app, notas, "Nota a codificar…", (nota) => void this.juntar({ nota })).open();
		}));
		m.addItem((i) => i.setTitle("Juntar uma pasta de notas…").setIcon("folder-plus").onClick(() => {
			const ps = new Set<string>();
			for (const f of this.app.vault.getMarkdownFiles()) for (let i = f.path.lastIndexOf("/"); i > 0; i = f.path.lastIndexOf("/", i - 1)) ps.add(f.path.slice(0, i));
			const l = [...ps].filter((x) => x !== pasta && !x.startsWith(pasta + "/")).sort((a, b) => a.localeCompare(b, "pt"));
			new Escolher(this.app, l, "Pasta de notas (as notas novas entram sozinhas)…", (x) => void this.juntar({ pasta: x })).open();
		}));
		m.showAtMouseEvent(ev);
	}

	private async mudarDocumentos(f: (l: DocumentoRef[]) => DocumentoRef[]): Promise<void> {
		await this.escrever(junta(this.proj!.pasta, "_projecto.md"), (t) => {
			if (t === null) throw new Error("falta o _projecto.md");
			return editarDocumentos(t, f);
		});
		await this.recarregar();
	}

	/** Junta uma nota ou pasta ao projecto. */
	async juntar(d: DocumentoRef): Promise<void> {
		if (!this.proj) return;
		if (d.nota) {
			const usados = new Set(this.proj.registos.map((r) => r.id));
			const base = nomeBase(d.nota).replace(/\|/g, "-");
			let id = base;
			for (let i = 2; usados.has(id); i++) id = `${base} ${i}`;
			d = { ...d, id };
		}
		await this.mudarDocumentos((l) => [...l, d]);
		const r = this.proj.registos.find((x) => (d.nota ? x.ficheiro === d.nota : x.ficheiro.startsWith(d.pasta + "/")));
		if (r) this.irPara(r);
	}

	private menuDocumento(ev: MouseEvent, r: Registo): void {
		ev.preventDefault();
		const m = new Menu();
		m.addItem((i) => i.setTitle("Abrir a nota").setIcon("file-text").onClick(() => void this.app.workspace.openLinkText(r.ficheiro, "", "split")));
		m.addItem((i) => i.setTitle("Memorando do documento").setIcon("sticky-note").onClick(() => void this.plugin.abrirMemo({ a: "documento", unidade: r.id })));
		m.addItem((i) => i.setTitle("Mudar o caso…").setIcon("pencil").onClick(() => {
			new TextoModal(this.app, `Caso de ${r.id}`, "O caso junta documentos da mesma pessoa, obra ou instituição.", r.caso, (caso) => {
				if (caso) void this.mudarDocumentos((l) => (l.some((d) => this.mesmaNota(d, r)) ? l.map((d) => (this.mesmaNota(d, r) ? { ...d, id: r.id, caso } : d)) : [...l, { nota: r.ficheiro, id: r.id, caso }]));
			}).open();
		}));
		if (this.proj!.esquema.documentos.some((d) => this.mesmaNota(d, r))) m.addItem((i) => i.setTitle("Retirar do projecto…").setIcon("x").onClick(() => {
			const n = this.nPassagens(r);
			new Confirmar(this.app, `Retirar «${r.id}» do projecto?`, `A nota não é apagada nem alterada.${n ? ` As ${n} passagens codificadas ficam guardadas no ficheiro da codificação e voltam a aparecer se juntares a nota outra vez.` : ""}`, async () => this.mudarDocumentos((l) => l.filter((d) => !this.mesmaNota(d, r))), "Retirar").open();
		}));
		m.showAtMouseEvent(ev);
	}

	private mesmaNota(d: DocumentoRef, r: Registo): boolean {
		return !!d.nota && junta("", d.nota) === r.ficheiro;
	}

	/** Abre a unidade e mostra a passagem. */
	private irParaPassagem(r: Registo, s: Segmento): void {
		this.irPara(r);
		if (s.perdido || !s.citacao) return;
		this.segActivo = this.meusSegmentos().find((x) => x.ref === s.ref) ?? null;
		this.barraSegmento();
		const a = this.alcance([s.ini, Math.min(s.fim, s.ini + 1)])?.getBoundingClientRect();
		if (a) this.elNav.scrollTop += a.top - this.elNav.getBoundingClientRect().top - 120;
	}

	/** Chamado de fora: abre uma unidade numa posição do texto. */
	async verPassagem(unidade: string, ini: number, fim: number): Promise<void> {
		for (let i = 0; !this.proj && i < 50; i++) await new Promise((x) => window.setTimeout(x, 100));
		const r = this.proj?.registos.find((x) => x.id === unidade);
		if (!r) return void new Notice(`A unidade «${unidade}» não está neste projecto.`);
		this.irPara(r);
		this.segActivo = this.meusSegmentos().find((s) => s.ini === ini && s.fim === fim) ?? null;
		this.barraSegmento();
		if (ini <= 0 && fim >= this.texto.length) return;
		const a = this.alcance([ini, Math.min(fim, ini + 1)])?.getBoundingClientRect();
		if (a) this.elNav.scrollTop += a.top - this.elNav.getBoundingClientRect().top - 120;
		if (!this.segActivo) {
			this.sel = [ini, fim];
			this.realcarSel();
		}
	}

	// ---------- quem codifica ----------

	private async mudarPessoa(id: string): Promise<void> {
		try {
			await this.assentar();
		} catch (e) {
			return void new Notice(`UniQDA: ${(e as Error).message}.`, 10000);
		}
		await this.plugin.definirCodificador(this.proj!.pasta, id);
		await this.recarregar();
	}

	private novaPessoa(): void {
		new TextoModal(this.app, "Outra pessoa a codificar", "Codifica no seu próprio ficheiro, sem ver as propostas dos outros. O acordo entre todos vê-se depois, na vista UniQDA.", "", (nome) => {
			const p = this.proj!;
			const base = norm(nome).replace(/_/g, "-");
			if (!base) return void new Notice("Escreve o nome da pessoa.");
			let id = base;
			for (let i = 2; p.esquema.codificadores.some((c) => c.id === id); i++) id = `${base}-${i}`;
			void (async () => {
				await this.escrever(junta(p.pasta, "_projecto.md"), (t) => {
					if (t === null) throw new Error("falta o _projecto.md");
					return acrescentarCodificador(t, { id, nome, tipo: "humano", papel: "decide" });
				});
				await this.mudarPessoa(id);
			})().catch((e) => new Notice(`UniQDA: ${(e as Error).message}.`, 10000));
		}).open();
	}

	// ---------- sugestões e revisão ----------

	abrirSugerir(): void {
		const p = this.proj;
		if (!p || !this.actual || !this.fin) return void new Notice("Cria primeiro a tua codificação (botão no topo).");
		if (this.cego()) return void new Notice("Quem codifica às cegas não pede sugestões.");
		if (this.aSugerir) return void new Notice("Já há um modelo a ler. Espera que acabe ou pára-o.");
		const textos = new Map(p.registos.map((r) => [r.id, textoDaUnidade(p, r, this.integral)]));
		const sel = this.sel;
		this.fecharRapido();
		new SugerirCodigos(this.app, p, textos, this.actual.id, sel, this.plugin.modelos(), (e) => void this.sugerir(e, textos)).open();
	}

	private async sugerir(e: EscolhaSugerir, textos: Map<string, string>): Promise<void> {
		const p = this.proj!;
		const id = idSugestoes(e.modelo.id);
		const nome = `Sugestões do ${e.modelo.nome}`;
		const corte = new AbortController();
		const eu = (this.aSugerir = { corte, nome: e.modelo.nome, p: { feitos: 0, total: 0, novas: 0 } });
		try {
			if (!p.esquema.codificadores.some((c) => c.id === id)) {
				await this.escrever(junta(p.pasta, "_projecto.md"), (t) => {
					if (t === null) throw new Error("falta o _projecto.md");
					return acrescentarCodificador(t, { id, nome, tipo: "modelo", papel: "pista" });
				});
			}
			this.mostrar.add(id);
			const b = await correrSugestoes({
				proj: p,
				textos,
				alvos: e.alvos,
				campos: e.campos,
				modelo: e.modelo.modelo,
				sinal: corte.signal,
				correr: (pedido, esquema) => this.plugin.correrModelo(e.modelo, pedido, esquema, corte.signal),
				gravar: async (l) => {
					let n = 0;
					await this.escrever(junta(p.pasta, `_codificadores/${id}.md`), (t) => {
						const r = juntarSugestoes(t, l, { codificador: id, nome });
						n = r.novas;
						return r.texto;
					});
					if (this.proj?.pasta === p.pasta) await this.recarregar();
					return n;
				},
				progresso: (x) => {
					eu.p = x;
					this.desenharTopo();
				},
			});
			const iguais = b.novas && this.actual && e.alvos.some((a) => a.unidade === this.actual!.id) && !this.pendentes().length;
			new Notice(`${e.modelo.nome}: ${resumoBalanco(b)}${iguais ? " Neste texto coincidem com o que já codificaste: não há nada a decidir." : ""}`, b.erro ? 15000 : 9000);
		} catch (x) {
			new Notice(`UniQDA: ${(x as Error).message}.`, 12000);
		} finally {
			this.aSugerir = null;
			await this.recarregar();
		}
	}

	private pendentes(): Grupo[] {
		if (!this.proj || !this.fin || !this.actual || this.cego() || !this.mostrar.size) return [];
		return porDecidir(this.proj, this.fin, [...this.mostrar], this.actual.id, this.texto, this.recusas);
	}

	/** Grava recusas novas ou repõe propostas recusadas. */
	private async mudarRecusas(juntar: LinhaProposta[], tirar: LinhaProposta[]): Promise<boolean> {
		try {
			const t = await this.escrever(ficheiroRecusas(this.proj!), (a) => mudarRecusas(a, juntar, tirar));
			this.recusas = lerRecusas(t);
			this.desenharNav();
			return true;
		} catch (e) {
			new Notice(`UniQDA: a recusa NÃO foi gravada (${(e as Error).message}).`, 15000);
			return false;
		}
	}

	private quemPropos(g: Grupo): string[] {
		return [...new Set(g.de.map((s) => s.cod))];
	}

	/** Copia a proposta para a codificação do investigador. `it`: com outro código. */
	private aceitar(g: Grupo, it?: Item): void {
		const de = this.quemPropos(g).join(", ");
		const s = g.de[0];
		const onde = s.citacao && !s.perdido ? ancoraDe(this.texto, s.ini, s.fim) : s.citacao;
		const prox = this.seguinte(g);
		this.propActiva = prox?.chave ?? "";
		const [campo, codigo] = it ? [it.campo.id, it.codigo.codigo] : [g.campo, g.codigo];
		this.alterar(`aceitar ${codigo}`, () => aplicarCodigo(this.proj!, this.fin!, g.unidade, campo, codigo, onde, it ? `a partir de ${g.codigo}, proposto por ${de}` : `adoptado de ${de}`));
		if (it) void this.recusar([g], false);
		this.mostrarProposta();
	}

	private async recusar(gs: Grupo[], avancar = true): Promise<void> {
		const l = gs.flatMap((g) => g.de.map((s) => comoRecusa(s, new Date().toISOString().slice(0, 10))));
		if (avancar) this.propActiva = (gs.length === 1 && this.seguinte(gs[0])?.chave) || "";
		if (await this.mudarRecusas(l, [])) {
			this.accoes.push(l);
			this.mostrarProposta();
		}
	}

	private seguinte(g: Grupo): Grupo | null {
		const l = this.pendentes();
		const i = l.findIndex((x) => x.chave === g.chave);
		return l.length > 1 ? l[(i + 1) % l.length] : null;
	}

	/** Traz a proposta em decisão para o meio do texto. */
	private mostrarProposta(): void {
		const g = this.pendentes().find((x) => x.chave === this.propActiva);
		if (!g || g.inteira || g.de[0].perdido) return;
		const a = this.alcance([g.ini, Math.min(g.fim, g.ini + 1)])?.getBoundingClientRect();
		if (a) this.elNav.scrollTop += a.top - this.elNav.getBoundingClientRect().top - 120;
	}

	private irParaProposta(g: Grupo): void {
		this.segActivo = null;
		this.aAjustar = null;
		this.propActiva = g.chave;
		this.desenharNav();
		this.mostrarProposta();
	}

	async verProposta(unidade: string, chave: string, cods: string[]): Promise<void> {
		for (let i = 0; !this.proj && i < 50; i++) await new Promise((x) => window.setTimeout(x, 100));
		const r = this.proj?.registos.find((x) => x.id === unidade);
		if (!r || this.cego()) return;
		this.mostrar = new Set(cods);
		this.desenharTopo();
		this.irPara(r);
		this.desenharNav();
		const g = this.pendentes().find((x) => x.chave === chave);
		if (g) this.irParaProposta(g);
	}

	private barraProposta(e: HTMLElement, l: Grupo[]): void {
		const g = l.find((x) => x.chave === this.propActiva);
		if (!g) return;
		const nome = (id: string) => this.proj!.esquema.codificadores.find((c) => c.id === id)?.nome ?? id;
		const b = e.createDiv({ cls: "uq-qda-barra-sel uq-qda-barra-prop" });
		const ch = b.createSpan({ cls: "uq-chip", text: rotulo(g.codigo, this.nomeCodigo(g.campo, g.codigo)) });
		ch.style.borderColor = this.cor(g.campo, g.codigo);
		ch.setAttr("title", this.dica(g.campo, g.codigo));
		b.createSpan({ cls: "uq-nota", text: `${l.indexOf(g) + 1} de ${l.length} · ${this.quemPropos(g).map(nome).join(", ")}${g.contra.length ? ` · contra: ${g.contra.map(nome).join(", ")}` : ""}` });
		const ok = b.createEl("button", { cls: "mod-cta uq-prop-aceitar", text: "Aceitar" });
		ok.setAttr("title", "Enter. Podes ajustar os limites depois de aceitar.");
		ok.onclick = () => this.aceitar(g);
		const nao = b.createEl("button", { cls: "uq-prop-recusar", text: "Recusar" });
		nao.setAttr("title", "Delete. A proposta original continua no ficheiro do codificador.");
		nao.onclick = () => void this.recusar([g]);
		b.createEl("button", { cls: "uq-prop-outro", text: "Outro código…" }).onclick = () => {
			const its = new Map(this.itens().sort((x, y) => Number(y.campo.id === g.campo) - Number(x.campo.id === g.campo)).map((x) => [`${rotulo(caminhoDe(x.livro, x.codigo.codigo), x.codigo.nome)} · ${x.campo.nome}`, x]));
			new Escolher(this.app, [...its.keys()], `Em vez de ${g.codigo}…`, (x) => this.aceitar(g, its.get(x)!)).open();
		};
		if (l.length > 1) {
			const s = b.createEl("button", { cls: "uq-prop-saltar", text: "Saltar ▸" });
			s.setAttr("title", "n");
			s.onclick = () => this.irParaProposta(this.seguinte(g)!);
		}
		const motivos = g.de.filter((s) => s.motivo);
		for (const s of motivos) b.createDiv({ cls: "uq-prop-motivo", text: (g.de.length > 1 ? nome(s.cod) + ": " : "") + s.motivo });
		const avisos = [g.inteira ? "Proposta para a unidade inteira." : "", g.de[0].perdido ? `A citação não se encontra no texto: «${g.de[0].citacao}»` : "", ...new Set(g.de.map((s) => s.ref.extra?.["Aviso"] ?? ""))].filter((x) => x);
		if (avisos.length) b.createDiv({ cls: "uq-prop-motivo uq-aviso", text: avisos.join(" ") });
	}

	private irPara(r: Registo): void {
		if (r !== this.actual) {
			this.sel = null;
			this.segActivo = null;
		}
		this.actual = r;
		this.desenharNav();
		this.desenharCodigos();
		this.desenharListaDocs(this.elDocs.querySelector(".uq-qda-lista") as HTMLElement);
		(this.elDocs.querySelector(".uq-activo") as HTMLElement | null)?.scrollIntoView({ block: "nearest" });
	}

	private mover(d: number): void {
		const vs = this.visiveis();
		if (!vs.length) return;
		const i = this.actual ? vs.indexOf(this.actual) : -1;
		this.irPara(vs[Math.max(0, Math.min(vs.length - 1, i + d))]);
	}

	// ---------- navegador do documento ----------

	private segmentosVisiveis(): Segmento[] {
		const p = this.proj!;
		const r = this.actual!;
		const out: Segmento[] = [];
		if (this.fin) out.push(...segmentosDe(p, this.fin, r.id, this.texto));
		for (const c of this.mostrar) out.push(...segmentosDe(p, c, r.id, this.texto));
		return out;
	}

	private unidadeDesenhada = "";
	/** Onde se ia em cada documento. */
	private rolos = new Map<string, number>();
	private recusas: LinhaProposta[] = [];
	/** Proposta em decisão (chave do grupo). */
	private propActiva = "";
	/** Ordem das acções, para Ctrl+Z saber se a última foi uma recusa. */
	private accoes: ("codificar" | LinhaProposta[])[] = [];
	private aSugerir: { corte: AbortController; nome: string; p: Progresso } | null = null;
	/** Operações sobre o sistema de códigos que ainda se podem anular. */
	private gestoes: { pasta: string; rotulo: string; mudancas: Mudanca[] }[] = [];
	private marcas: { texto: string; l: Marca[] } = { texto: "", l: [] };

	private desenharNav(): void {
		const e = this.elNav;
		if (this.unidadeDesenhada) this.rolos.set(this.unidadeDesenhada, e.scrollTop);
		const rolo = (this.actual && this.rolos.get(this.actual.id)) || 0;
		this.unidadeDesenhada = this.actual?.id ?? "";
		this.rapido = null;
		e.empty();
		const p = this.proj;
		const r = this.actual;
		if (!p || !r) {
			e.createDiv({ cls: "uq-nota", text: p ? "Ainda não há nada para codificar. Usa «+ juntar nota», à esquerda, para escolheres as notas do vault." : "Sem projecto activo." });
			return;
		}
		this.texto = textoDaUnidade(p, r, this.integral);
		const cab = e.createDiv({ cls: "uq-qda-navcab" });
		cab.createEl("button", { text: "◀" }).onclick = () => this.mover(-1);
		cab.createEl("button", { text: "▶" }).onclick = () => this.mover(1);
		cab.createSpan({ cls: "uq-qda-uid", text: ` ${r.id} ` });
		cab.createSpan({ cls: "uq-resumo", text: this.titulo(r) });
		const atrib = e.createDiv({ cls: "uq-qda-atrib" });
		for (const c of p.esquema.campos) {
			if (c.tipo === "codigo" || c.papel === "texto" || !r.v[c.id] || c.id === "titulo") continue;
			atrib.createSpan({ cls: "uq-qda-attr", text: `${c.nome}: ${r.v[c.id]}` });
		}
		// estado por campo, com regras
		const est = e.createDiv({ cls: "uq-qda-estado" });
		const doc = r.texto !== undefined;
		for (const c of this.camposCodigo()) {
			if (doc) {
				const n = this.nPassagens(r, c.id);
				est.createSpan({ cls: "uq-qda-campo" + (n ? " uq-qda-ok" : " uq-qda-falta"), text: `${c.nome}: ${n} ${n === 1 ? "passagem" : "passagens"}` });
				continue;
			}
			const f = this.fin ? codigosDe(p, this.fin, r.id, c.id) : null;
			const v = f === null ? [] : verificarRegras(c, p.livros.get(c.livro!), f);
			const s = est.createSpan({ cls: "uq-qda-campo" + (f === null ? " uq-qda-falta" : v.length ? " uq-qda-viol" : " uq-qda-ok") });
			s.setText(`${c.nome}: ${f === null ? "por codificar" : f.length ? f.join("; ") : "sem códigos"}`);
			s.setAttr("title", `${c.nome}: ${f?.map((k) => `\n${k} ${this.nomeCodigo(c.id, k)}`).join("") || (f ? "sem códigos" : "por codificar")}\n\n${v.join("\n") || (f === null ? "Ainda não codificado." : "Cumpre as regras.")}`);
			if (f === null && this.fin) {
				const b = s.createEl("button", { cls: "uq-qda-mini", text: "∅" });
				b.setAttr("title", "Marcar como codificado sem nenhum código");
				b.onclick = (ev) => {
					ev.stopPropagation();
					this.alterar(`sem códigos em ${c.nome}`, () => marcarSemCodigos(p, this.fin!, r.id, c.id));
				};
			}
		}
		const segs = this.segmentosVisiveis();
		this.avisosPassagens(e, segs);
		const props = this.pendentes();
		if (!props.some((g) => g.chave === this.propActiva)) this.propActiva = "";
		if (props.length) {
			const cx = e.createDiv({ cls: "uq-qda-avisos" });
			const b = cx.createEl("button", { cls: "uq-prop-comecar", text: `${props.length} ${props.length === 1 ? "proposta" : "propostas"} por decidir ▸` });
			b.onclick = () => this.irParaProposta(this.propActiva ? this.seguinte(props.find((g) => g.chave === this.propActiva)!) ?? props[0] : props[0]);
			const n = cx.createEl("button", { cls: "uq-prop-todas", text: "Recusar todas…" });
			n.onclick = () => new Confirmar(this.app, `Recusar ${props.length} propostas em ${r.id}?`, "As propostas originais continuam nos ficheiros dos codificadores. Ctrl+Z anula.", async () => this.recusar(props), "Recusar").open();
		}
		const prop = props.find((g) => g.chave === this.propActiva && !g.inteira && !g.de[0].perdido);
		const corpo = e.createDiv({ cls: "uq-qda-corpo" });
		const margem = corpo.createDiv({ cls: "uq-qda-margem" });
		const txt = corpo.createDiv({ cls: "uq-qda-texto" + (doc ? " uq-qda-documento" : "") });
		// texto em pedaços, com realce dos segmentos finais (os das propostas só na margem)
		const fronteiras = new Set<number>([0, this.texto.length]);
		const finais = segs.filter((s) => s.cod === this.fin && !s.perdido && s.fim - s.ini < this.texto.length);
		for (const s of finais) fronteiras.add(s.ini).add(s.fim);
		if (prop) fronteiras.add(prop.ini).add(prop.fim);
		// Markdown dos documentos: os sinais escondem-se, mas continuam no texto para as posições baterem certo
		const estilo = new Uint8Array(doc ? this.texto.length : 0);
		if (doc) {
			if (this.marcas.texto !== this.texto) this.marcas = { texto: this.texto, l: marcasMarkdown(this.texto) };
			const BIT = { oculto: 1, negrito: 2, italico: 4, titulo: 8 };
			for (const m of this.marcas.l) {
				fronteiras.add(m.ini).add(m.fim);
				for (let i = m.ini; i < m.fim; i++) estilo[i] |= BIT[m.estilo];
			}
		}
		const pontos = [...fronteiras].sort((a, b) => a - b);
		// muda de linha nos versos («a / b»); faz-se no texto inteiro, porque um segmento pode acabar a meio do sinal
		const visivel = doc ? this.texto : this.texto.replace(/ \/ /g, " /\n");
		for (let i = 0; i < pontos.length - 1; i++) {
			const [a, b] = [pontos[i], pontos[i + 1]];
			const cobre = finais.filter((s) => s.ini <= a && s.fim >= b);
			const sp = txt.createSpan({ text: visivel.slice(a, b) });
			sp.dataset.ini = String(a);
			if (doc && estilo[a]) sp.className = ["uq-md-oculto", "uq-md-negrito", "uq-md-italico", "uq-md-titulo"].filter((_, k) => estilo[a] & (1 << k)).join(" ");
			if (prop && a >= prop.ini && b <= prop.fim) sp.classList.add("uq-qda-em-decisao");
			if (cobre.length) {
				const c = this.cor(cobre[cobre.length - 1].campo, cobre[cobre.length - 1].codigo);
				sp.style.backgroundColor = c + "33";
				sp.style.borderBottom = `2px solid ${c}`;
				sp.setAttr("title", cobre.map((s) => `${s.codigo} ${this.nomeCodigo(s.campo, s.codigo)}`).join("\n"));
			}
		}
		txt.onmousedown = (ev) => {
			if (ev.button === 0) this.aSeleccionar = true;
		};
		txt.ondragover = (ev) => {
			if (this.arrasto) ev.preventDefault();
		};
		txt.ondrop = (ev) => {
			ev.preventDefault();
			const it = this.arrasto;
			this.arrasto = null;
			if (it && !this.itens().some((x) => this.chave(x) === this.chave(it))) new Notice(`«${it.codigo.codigo}» tem subcódigos, e neste projecto só se aplicam os códigos finais.`);
			else if (it && this.sel) this.codificar(it, this.sel);
			else if (it) new Notice("Selecciona primeiro a passagem e larga o código sobre o texto.");
		};
		this.desenharFaixas = () => this.faixas(margem, txt, segs);
		this.realcarSel();
		this.barraSegmento();
		if (!this.segActivo) this.barraProposta(e, props);
		e.scrollTop = rolo;
		window.requestAnimationFrame(() => this.desenharFaixas());
	}

	private desenharFaixas: () => void = () => {};

	/** Posição de um carácter do texto no DOM do navegador. */
	private ponto(txt: HTMLElement, pos: number): { no: Node; off: number } | null {
		const spans = Array.from(txt.querySelectorAll("span[data-ini]")) as HTMLElement[];
		for (let i = spans.length - 1; i >= 0; i--) {
			const ini = Number(spans[i].dataset.ini);
			if (pos >= ini) {
				const no = spans[i].firstChild;
				if (!no) return null;
				return { no, off: Math.min(pos - ini, (no.textContent ?? "").length) };
			}
		}
		return null;
	}

	private faixas(margem: HTMLElement, txt: HTMLElement, segs: Segmento[]): void {
		margem.empty();
		const base = txt.getBoundingClientRect();
		const rects: { s: Segmento; top: number; alt: number }[] = [];
		for (const s of segs) {
			if (s.perdido) continue; // aparecem por cima do texto
			const a = this.ponto(txt, s.ini);
			const b = this.ponto(txt, s.fim);
			if (!a || !b) continue;
			const rg = document.createRange();
			rg.setStart(a.no, a.off);
			rg.setEnd(b.no, b.off);
			const rs = Array.from(rg.getClientRects());
			if (!rs.length) continue;
			const top = Math.min(...rs.map((x) => x.top)) - base.top;
			const bot = Math.max(...rs.map((x) => x.bottom)) - base.top;
			rects.push({ s, top, alt: Math.max(8, bot - top) });
		}
		// faixas: o investigador primeiro, depois cada codificador; em cada um, distribuir em pistas sem sobreposição
		const ordem = [this.fin, ...this.mostrar].filter((x): x is string => !!x);
		let pista = 0;
		const LARG = 16;
		for (const cod of ordem) {
			const meus = rects.filter((x) => x.s.cod === cod).sort((a, b) => a.top - b.top || b.alt - a.alt);
			const fimPista: number[] = [];
			for (const x of meus) {
				let k = fimPista.findIndex((f) => f <= x.top);
				if (k < 0) {
					k = fimPista.length;
					fimPista.push(0);
				}
				fimPista[k] = x.top + x.alt + 2;
				const d = margem.createDiv({ cls: "uq-qda-faixa" + (cod === this.fin ? "" : " uq-qda-proposta") + (this.recusada(x.s) ? " uq-qda-recusada" : "") + (x.s.alterado || this.porConfirmar(x.s) ? " uq-qda-perdido" : "") });
				const c = this.cor(x.s.campo, x.s.codigo);
				d.style.top = `${x.top}px`;
				d.style.height = `${x.alt}px`;
				d.style.left = `${(pista + k) * LARG}px`;
				d.style.borderColor = c;
				d.createSpan({ cls: "uq-qda-faixa-rot", text: x.s.codigo.slice(x.s.codigo.lastIndexOf(":") + 1) }).style.color = c;
				(d.firstChild as HTMLElement).style.maxHeight = `${Math.max(x.alt, 20)}px`;
				const quem = this.proj!.esquema.codificadores.find((q) => q.id === cod)?.nome ?? cod;
				d.setAttr("title", `${quem}\n${x.s.codigo} · ${this.nomeCodigo(x.s.campo, x.s.codigo)}${x.s.citacao ? "\n«" + x.s.citacao + "»" : "\n(unidade inteira)"}${x.s.motivo ? "\n— " + x.s.motivo : ""}${this.recusada(x.s) ? "\n(recusada)" : ""}${x.s.alterado ? "\n⚠ o texto desta passagem mudou depois de codificada" : ""}${this.porConfirmar(x.s) ? "\n⚠ passagem por confirmar" : ""}${x.s.ambiguo ? "\n⚠ a passagem repete-se no texto e não há posição guardada: mostra-se a primeira" : ""}`);
				d.onclick = (ev) => this.menuSegmento(ev, x.s);
			}
			pista += Math.max(1, fimPista.length);
		}
		// largura reservada, para o texto não se deslocar com os primeiros códigos
		margem.style.width = `${Math.max(5, pista) * LARG + 6}px`;
	}

	private recusada(s: Segmento): boolean {
		return s.cod !== this.fin && this.recusas.some((x) => x.extra?.["Codificador"] === s.cod && x.unidade === s.unidade && x.campo === s.campo && x.codigo === s.codigo && x.citacao === s.citacao && x.ini === s.ref.ini);
	}

	private porConfirmar(s: Segmento): boolean {
		return s.ref.extra?.["Estado"] === POR_CONFIRMAR;
	}

	/** Linhas do investigador com a mesma passagem (vários códigos sobre o mesmo texto). */
	private mesmaPassagem(s: Segmento): Segmento[] {
		return segmentosDe(this.proj!, this.fin!, s.unidade, this.texto).filter((x) => x.citacao === s.citacao && x.ref.ini === s.ref.ini);
	}

	/** Avisos por cima do texto: passagens desligadas, alteradas ou por confirmar. */
	private avisosPassagens(e: HTMLElement, segs: Segmento[]): void {
		const meus = segs.filter((s) => s.cod === this.fin && s.citacao);
		const unicos = (l: Segmento[]) => l.filter((s, i) => l.findIndex((x) => x.citacao === s.citacao && x.ref.ini === s.ref.ini) === i);
		const [perdidos, alterados, porConf] = [unicos(meus.filter((s) => s.perdido)), unicos(meus.filter((s) => s.alterado)), unicos(meus.filter((s) => !s.perdido && this.porConfirmar(s))).sort((a, b) => a.ini - b.ini)];
		if (!perdidos.length && !alterados.length && !porConf.length) return;
		const cx = e.createDiv({ cls: "uq-qda-avisos" });
		if (porConf.length) {
			const b = cx.createEl("button", { cls: "uq-qda-seguinte", text: `${porConf.length} por confirmar ▸` });
			b.setAttr("title", "Ir para a passagem seguinte por confirmar");
			b.onclick = () => {
				const de = this.segActivo?.ini ?? -1;
				this.irParaPassagem(this.actual!, porConf.find((s) => s.ini > de) ?? porConf[0]);
			};
		}
		if (alterados.length) {
			const b = cx.createEl("button", { text: `${alterados.length} com texto alterado: aceitar` });
			b.setAttr("title", alterados.map((s) => `«${s.citacao}»\n→ «${this.texto.slice(s.ini, s.fim)}»`).join("\n\n"));
			b.onclick = () => this.alterar("aceitar o texto alterado", () => {
				for (const s of meus.filter((x) => x.alterado)) this.mudarAncora(s, [s.ini, s.fim]);
			});
		}
		for (const s of perdidos) {
			const ch = cx.createSpan({ cls: "uq-chip uq-erro", text: `⚠ ${this.mesmaPassagem(s).map((x) => x.codigo).join(", ")}: «${s.citacao.length > 50 ? s.citacao.slice(0, 50) + "…" : s.citacao}»` });
			ch.setAttr("title", `Passagem desligada: o texto não se encontra na nota.\n\n«${s.citacao}»\n\nSelecciona a passagem certa e clica aqui para a religar.`);
			ch.onclick = (ev) => this.menuPerdido(ev, s);
		}
	}

	private menuPerdido(ev: MouseEvent, s: Segmento): void {
		const m = new Menu();
		const sel = this.sel;
		if (sel) m.addItem((i) => i.setTitle("Religar à passagem seleccionada").setIcon("link").onClick(() => this.alterar("religar passagem", () => {
			for (const x of this.mesmaPassagem(s)) this.mudarAncora(x, sel);
		})));
		else m.addItem((i) => i.setTitle("Selecciona a passagem certa e volta aqui para a religar").setIcon("info").onClick(() => undefined));
		m.addItem((i) => i.setTitle("Retirar a passagem").setIcon("trash").onClick(() => this.alterar("retirar passagem desligada", () => {
			for (const x of this.mesmaPassagem(s)) retirarCodigo(this.proj!, this.fin!, x.unidade, x.campo, x.codigo, x.ref);
		})));
		m.showAtMouseEvent(ev);
	}

	/** Passa um segmento para outra posição; deixa de estar por confirmar, excepto se ainda se estiver a acertar palavra a palavra. */
	private mudarAncora(s: Segmento, onde: [number, number], manterEstado = false): void {
		delete s.ref.antes;
		delete s.ref.depois;
		Object.assign(s.ref, ancoraDe(this.texto, onde[0], onde[1]));
		if (!manterEstado) this.tirarEstado(s);
	}

	private tirarEstado(s: Segmento): void {
		if (!s.ref.extra?.["Estado"]) return;
		const { Estado: _, ...resto } = s.ref.extra;
		if (Object.keys(resto).length) s.ref.extra = resto;
		else delete s.ref.extra;
	}

	private menuSegmento(ev: MouseEvent, s: Segmento): void {
		const p = this.proj!;
		const m = new Menu();
		if (s.cod === this.fin) {
			if (this.porConfirmar(s)) m.addItem((i) => i.setTitle("Confirmar a passagem").setIcon("check").onClick(() => this.confirmar(s)));
			m.addItem((i) => i.setTitle(`Retirar ${s.codigo} deste segmento`).setIcon("trash").onClick(() => {
				this.alterar(`retirar ${s.codigo}`, () => retirarCodigo(p, this.fin!, s.unidade, s.campo, s.codigo, s.ref));
			}));
			m.addItem((i) => i.setTitle(`Retirar ${s.codigo} da unidade (todos os segmentos)`).onClick(() => {
				this.alterar(`retirar ${s.codigo} da unidade`, () => retirarCodigo(p, this.fin!, s.unidade, s.campo, s.codigo));
			}));
			m.addItem((i) => i.setTitle("Mudar para outro código…").setIcon("replace").onClick(() => {
				const its = new Map(this.itens().filter((x) => x.campo.id !== s.campo || x.codigo.codigo !== s.codigo).sort((a, b) => Number(b.campo.id === s.campo) - Number(a.campo.id === s.campo)).map((x) => [`${rotulo(caminhoDe(x.livro, x.codigo.codigo), x.codigo.nome)} · ${x.campo.nome}`, x]));
				new Escolher(this.app, [...its.keys()], `Mudar ${s.codigo} para…`, (x) => this.trocarCodigo(s, its.get(x)!)).open();
			}));
			m.addItem((i) => i.setTitle("Escrever um comentário…").setIcon("message-square").onClick(() => {
				new ComentarioModal(this.app, s.motivo, (t) => {
					this.alterar(`comentário em ${s.codigo}`, () => {
						// o projecto pode ter sido relido enquanto a janela esteve aberta
						const l = segmentosDe(this.proj!, this.fin!, s.unidade, this.texto).find((x) => x.ref === s.ref || (x.campo === s.campo && x.codigo === s.codigo && x.citacao === s.citacao && x.ini === s.ini));
						if (l) l.ref.motivo = t;
						else new Notice("O segmento já não existe; o comentário não foi guardado.");
					});
				}).open();
			}));
		} else if (this.fin) {
			const g = this.pendentes().find((x) => x.de.some((y) => y.ref === s.ref));
			if (g) m.addItem((i) => i.setTitle("Decidir esta proposta").setIcon("scale").onClick(() => this.irParaProposta(g)));
			if (this.recusada(s)) m.addItem((i) => i.setTitle("Repor a proposta recusada").setIcon("undo").onClick(() => void this.mudarRecusas([], [comoRecusa(s, "")])));
			m.addItem((i) => i.setTitle(`Adoptar ${s.codigo} com este segmento`).setIcon("check").onClick(() => {
				this.alterar(`adoptar ${s.codigo}`, () => this.adoptar(s));
			}));
			m.addItem((i) => i.setTitle(`Adoptar todas as propostas de ${s.cod} em ${s.campo}`).onClick(() => {
				this.alterar(`adoptar ${s.campo} de ${s.cod}`, () => {
					for (const x of segmentosDe(p, s.cod, s.unidade, this.texto)) if (x.campo === s.campo) this.adoptar(x);
				});
			}));
		}
		if (s.citacao) m.addItem((i) => i.setTitle("Memorando desta passagem").setIcon("sticky-note").onClick(() => void this.plugin.abrirMemo({ a: "passagem", unidade: s.unidade, citacao: s.citacao, codigo: s.codigo, livro: p.esquema.campos.find((c) => c.id === s.campo)?.livro ?? "" })));
		m.addItem((i) => i.setTitle("Ver todos os segmentos deste código").onClick(() => {
			this.recuperar = new Set([`${s.campo}\u0001${s.codigo}`]);
			this.desenharRecuperados();
			this.desenharCodigos();
		}));
		m.showAtMouseEvent(ev);
	}

	private adoptar(s: Segmento): void {
		const onde = s.citacao && !s.perdido && !s.ambiguo ? ancoraDe(this.texto, s.ini, s.fim) : s.citacao;
		aplicarCodigo(this.proj!, this.fin!, s.unidade, s.campo, s.codigo, onde, `adoptado de ${s.cod}`);
	}

	// ---------- selecção e codificação ----------

	private elTexto(): HTMLElement | null {
		return this.elNav.querySelector(".uq-qda-texto");
	}

	/** Selecção no texto → posições no texto da unidade. */
	private lerSeleccao(): [number, number] | null {
		const sel = window.getSelection();
		const txt = this.elTexto();
		if (!sel || sel.isCollapsed || !sel.rangeCount || !txt) return null;
		const rg = sel.getRangeAt(0);
		if (!rg.intersectsNode(txt)) return null;
		// o texto mostrado tem o mesmo comprimento do original: a posição é o que está antes do ponto
		const pos = (no: Node, off: number) => {
			const r = document.createRange();
			r.selectNodeContents(txt);
			if (r.comparePoint(no, off) < 0) return 0;
			if (r.comparePoint(no, off) > 0) return this.texto.length;
			r.setEnd(no, off);
			return r.toString().length;
		};
		let [i, j] = [pos(rg.startContainer, rg.startOffset), pos(rg.endContainer, rg.endOffset)];
		while (i < j && /\s/.test(this.texto[i])) i++;
		while (j > i && /\s/.test(this.texto[j - 1])) j--;
		return j > i ? [i, j] : null;
	}

	private alcance(s: [number, number]): Range | null {
		const txt = this.elTexto();
		const [a, b] = txt ? [this.ponto(txt, s[0]), this.ponto(txt, s[1])] : [null, null];
		if (!a || !b) return null;
		const r = document.createRange();
		r.setStart(a.no, a.off);
		r.setEnd(b.no, b.off);
		return r;
	}

	/** Mantém a passagem visível quando o foco sai do texto. */
	private realcarSel(): void {
		const reg = (window as unknown as { CSS?: { highlights?: Map<string, unknown> } }).CSS?.highlights;
		const H = (window as unknown as { Highlight?: new (r: Range) => unknown }).Highlight;
		if (!reg || !H) return;
		const r = this.sel ? this.alcance(this.sel) : null;
		if (r) reg.set("uq-sel", new H(r));
		else reg.delete("uq-sel");
	}

	private largarSel(): void {
		this.sel = null;
		window.getSelection()?.removeAllRanges();
		this.realcarSel();
	}

	private aoLargar(ev: MouseEvent): void {
		if (!this.aSeleccionar) return;
		this.aSeleccionar = false;
		// o navegador só fecha a selecção depois do mouseup
		window.setTimeout(() => {
			const s = this.lerSeleccao();
			if (s) {
				if (this.aAjustar && this.segActivo?.ref === this.aAjustar.ref) {
					this.ajustar(this.aAjustar, s);
					this.largarSel();
					return;
				}
				this.sel = s;
				this.realcarSel();
				if (this.fin) this.abrirRapido();
				return;
			}
			this.fecharRapido();
			this.largarSel();
			this.aAjustar = null;
			const ini = Number((ev.target as HTMLElement | null)?.closest?.("span[data-ini]")?.getAttribute("data-ini") ?? NaN);
			const aqui = Number.isNaN(ini) ? [] : this.meusSegmentos().filter((x) => x.ini <= ini && x.fim > ini);
			this.segActivo = aqui.sort((a, b) => a.fim - a.ini - (b.fim - b.ini))[0] ?? null;
			this.barraSegmento();
		}, 0);
	}

	/** Segmentos do investigador nesta unidade que marcam uma passagem (e não a unidade inteira). */
	private meusSegmentos(): Segmento[] {
		return this.proj && this.fin && this.actual ? segmentosDe(this.proj, this.fin, this.actual.id, this.texto).filter((s) => s.citacao && !s.perdido) : [];
	}

	private barraSegmento(): void {
		this.elNav.querySelector(".uq-qda-barra-sel:not(.uq-qda-barra-prop)")?.remove();
		const todos = this.meusSegmentos();
		// os limites podem ter mudado: usar sempre o estado actual
		const a = (this.segActivo = todos.find((s) => s.ref === this.segActivo?.ref) ?? null);
		if (!a) {
			this.aAjustar = null;
			return;
		}
		// um segmento meu e uma proposta não se decidem ao mesmo tempo
		this.elNav.querySelector(".uq-qda-barra-prop")?.remove();
		const b = this.elNav.createDiv({ cls: "uq-qda-barra-sel" });
		for (const s of todos.filter((x) => x.ini <= a.ini && x.fim >= a.fim)) {
			const ch = b.createSpan({ cls: "uq-chip" + (s.ref === a.ref ? " uq-activo" : ""), text: `${s.codigo} ${this.nomeCodigo(s.campo, s.codigo)} ` });
			ch.style.borderColor = this.cor(s.campo, s.codigo);
			ch.onclick = () => {
				this.segActivo = s;
				this.aAjustar = null;
				this.barraSegmento();
			};
			const x = ch.createEl("button", { cls: "uq-qda-mini", text: "✕" });
			x.setAttr("title", "Retirar este código deste segmento");
			x.onclick = (ev) => {
				ev.stopPropagation();
				this.retirarSegmento(s);
			};
		}
		const orig = a.ref.extra?.["Unidade original"];
		if (orig) b.createSpan({ cls: "uq-qda-original", text: `Unidade original: «${orig}»` });
		if (this.porConfirmar(a)) {
			const c = b.createEl("button", { cls: "mod-cta uq-qda-confirmar", text: "Confirmar" });
			c.setAttr("title", "A passagem está certa (tecla Enter)");
			c.onclick = () => this.confirmar(a);
		}
		if (this.aAjustar) {
			b.createSpan({ cls: "uq-qda-a-ajustar", text: `Selecciona agora no texto a passagem certa para ${a.codigo}.` });
			b.createEl("button", { text: "Cancelar" }).onclick = () => {
				this.aAjustar = null;
				this.barraSegmento();
			};
			return;
		}
		const aj = b.createEl("button", { cls: "uq-qda-ajustar", text: "Ajustar limites" });
		aj.setAttr("title", "Carrega aqui e selecciona no texto a passagem certa");
		aj.onclick = () => {
			this.aAjustar = a;
			this.barraSegmento();
		};
		for (const [lado, nome] of [["ini", "Início"], ["fim", "Fim"]] as const) {
			const g = b.createSpan({ cls: "uq-qda-limite", text: nome + " " });
			for (const dir of [-1, 1] as const) {
				const novo = moverLimite(this.texto, [a.ini, a.fim], lado, dir);
				const bt = g.createEl("button", { cls: "uq-qda-mini", text: dir < 0 ? "◀" : "▶" });
				bt.setAttr("title", `${nome} uma palavra para a ${dir < 0 ? "esquerda" : "direita"}`);
				bt.disabled = novo[0] === a.ini && novo[1] === a.fim;
				bt.onclick = () => this.ajustar(a, novo, true);
			}
		}
		b.createSpan({ cls: "uq-nota", text: "Delete retira." });
	}

	/** Dá a passagem por certa e avança para a seguinte por confirmar. */
	private confirmar(s: Segmento): void {
		this.alterar("confirmar passagem", () => {
			for (const x of this.mesmaPassagem(s)) this.tirarEstado(x);
		});
		const prox = this.meusSegmentos().filter((x) => this.porConfirmar(x)).sort((x, y) => x.ini - y.ini);
		if (prox.length) this.irParaPassagem(this.actual!, prox.find((x) => x.ini > s.ini) ?? prox[0]);
	}

	private retirarSegmento(s: Segmento): void {
		this.segActivo = null;
		this.alterar(`retirar ${s.codigo}`, () => retirarCodigo(this.proj!, this.fin!, s.unidade, s.campo, s.codigo, s.ref));
	}

	/** Aplica um código a uma passagem, ou à unidade inteira (`null`). */
	private codificar(it: Item, s: [number, number] | null): void {
		if (!this.proj || !this.fin || !this.actual) return;
		const u = this.actual.id;
		const k = this.chave(it);
		this.activo = it;
		this.recentes = [k, ...this.recentes.filter((x) => x !== k)].slice(0, 9);
		const feito = this.alterar(`${it.codigo.codigo} em ${u}`, () => aplicarCodigo(this.proj!, this.fin!, u, it.campo.id, it.codigo.codigo, s ? ancoraDe(this.texto, s[0], s[1]) : ""));
		if (!feito) new Notice(s ? "Esse código já está nesta passagem." : "Esse código já está na unidade inteira.");
	}

	private itensRecentes(): Item[] {
		const m = new Map(this.itens().map((x) => [this.chave(x), x]));
		return this.recentes.map((k) => m.get(k)).filter((x): x is Item => !!x);
	}

	private fecharRapido(): void {
		this.rapido?.remove();
		this.rapido = null;
	}

	/** Comandos do Obsidian e teclas. */
	abrirRapido(): void {
		if (!this.proj || !this.actual) return;
		if (!this.fin) return void new Notice("Cria primeiro a tua codificação (botão no topo).");
		this.fecharRapido();
		const s = this.sel;
		const caixa = this.elNav.createDiv({ cls: "uq-qda-rapido" });
		this.rapido = caixa;
		const nav = this.elNav.getBoundingClientRect();
		const r = s ? this.alcance(s)?.getBoundingClientRect() : null;
		const alto = 300;
		const y = r ? (r.bottom + alto > nav.bottom && r.top - nav.top > alto ? r.top - alto - 6 : r.bottom + 6) : nav.top + 60;
		caixa.style.top = `${Math.max(0, y - nav.top + this.elNav.scrollTop)}px`;
		caixa.style.left = `${Math.max(8, Math.min(r ? r.left - nav.left : 40, nav.width - 380))}px`;
		if (!s) caixa.createDiv({ cls: "uq-aviso", text: "Sem passagem seleccionada: o código vai para a unidade inteira." });
		const inp = caixa.createEl("input", { type: "text", placeholder: "Código ou nome… (PAI:novo cria um subcódigo)" });
		const lista = caixa.createDiv({ cls: "uq-qda-rapido-lista" });
		caixa.createDiv({ cls: "uq-nota", text: "Enter aplica · Shift+Enter aplica e continua · Esc fecha" });
		type Op = { rot: string; cor?: string; dica?: string; cls?: string; fazer: () => void | Promise<void> };
		let ops: Op[] = [];
		let i = 0;
		const montar = (): Op[] => {
			const q = inp.value.trim();
			const out: Op[] = [];
			const op = (it: Item, cls = ""): Op => ({ rot: rotulo(caminhoDe(it.livro, it.codigo.codigo), it.codigo.nome), cor: this.cor(it.campo.id, it.codigo.codigo), dica: it.campo.nome, cls, fazer: () => this.codificar(it, s) });
			const a = this.segActivo;
			const opAjustar = (x: Segmento): Op => ({ rot: `Ajustar ${x.codigo} ${this.nomeCodigo(x.campo, x.codigo)} a esta passagem`, cls: "uq-qda-criar", fazer: () => this.ajustar(x, s!) });
			if (!q && s && a) out.push(opAjustar(a));
			if (!q) {
				const rec = this.itensRecentes();
				const ks = new Set(rec.map((x) => this.chave(x)));
				out.push(...rec.map((x) => op(x, "uq-qda-recente")), ...this.itens().filter((x) => !ks.has(this.chave(x))).map((x) => op(x)));
				if (s) for (const c of this.camposOrdenados().slice(0, 1)) out.splice(rec.length + (a ? 1 : 0), 0, { rot: `In vivo: «${this.nomeInVivo(s)}»`, dica: c.nome, cls: "uq-qda-criar", fazer: () => this.inVivo() });
				// códigos que já tocam nesta passagem; nunca em primeiro, para um Enter distraído não os mudar
				if (s && !a) out.splice(1, 0, ...this.meusSegmentos().filter((x) => x.ini < s[1] && x.fim > s[0] && (x.ini !== s[0] || x.fim !== s[1])).slice(0, 4).map(opAjustar));
				return out;
			}
			const { existentes, criar } = procurarCodigos(this.proj!, q, this.camposOrdenados());
			out.push(...existentes.map((x) => op(x)));
			for (const { campo, novos } of criar) {
				const u = novos[novos.length - 1];
				out.push({ rot: `Criar «${u.nome}»${u.pai ? ` em ${u.pai}` : ""}  (${u.codigo})`, dica: campo.nome, cls: "uq-qda-criar", fazer: () => this.criarEAplicar(campo, novos, s) });
			}
			return out;
		};
		const desenhar = () => {
			ops = montar().slice(0, 60);
			i = Math.min(i, Math.max(0, ops.length - 1));
			lista.empty();
			ops.forEach((o, n) => {
				const d = lista.createDiv({ cls: "uq-item " + (o.cls ?? "") + (n === i ? " uq-activo" : "") });
				if (o.cor) d.createSpan({ cls: "uq-qda-cor" }).style.backgroundColor = o.cor;
				d.createSpan({ cls: "uq-rot", text: o.rot });
				if (o.dica) d.createSpan({ cls: "uq-n", text: o.dica });
				d.onclick = (ev) => void escolher(o, ev.shiftKey);
			});
			(lista.querySelector(".uq-activo") as HTMLElement | null)?.scrollIntoView({ block: "nearest" });
		};
		let ocupado = false;
		const escolher = async (o: Op | undefined, continuar: boolean) => {
			if (!o || ocupado) return;
			ocupado = true;
			this.fecharRapido();
			try {
				await o.fazer();
			} catch (e) {
				new Notice(`UniQDA: ${(e as Error).message}`, 10000);
			}
			if (continuar && s) {
				this.sel = s;
				this.abrirRapido();
			} else this.largarSel();
		};
		inp.oninput = () => {
			i = 0;
			desenhar();
		};
		inp.onkeydown = (ev) => {
			if (ev.isComposing) return; // acento a meio (til, circunflexo)
			if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
				i = Math.max(0, Math.min(ops.length - 1, i + (ev.key === "ArrowDown" ? 1 : -1)));
				desenhar();
			} else if (ev.key === "Enter") void escolher(ops[i], ev.shiftKey);
			else if (ev.key === "Escape") this.fecharRapido();
			else if (ev.key === "c" && (ev.ctrlKey || ev.metaKey) && s && inp.selectionStart === inp.selectionEnd) void navigator.clipboard?.writeText(this.texto.slice(s[0], s[1]));
			else return;
			ev.preventDefault();
			ev.stopPropagation();
		};
		desenhar();
		inp.focus({ preventScroll: true });
	}

	/** Campos de código, com o último usado em primeiro. */
	private camposOrdenados(): Campo[] {
		const u = this.recentes[0]?.split("\u0001")[0] ?? this.activo?.campo.id;
		return [...this.camposCodigo()].sort((a, b) => Number(b.id === u) - Number(a.id === u));
	}

	private nomeInVivo(s: [number, number]): string {
		const t = this.texto.slice(s[0], s[1]).replace(/[|;:\s]+/g, " ").trim();
		return t.length > 60 ? t.slice(0, 60).replace(/\s+\S*$/, "") + "…" : t;
	}

	/** A passagem seleccionada dá o nome ao código. */
	async inVivo(): Promise<void> {
		const c = this.camposOrdenados()[0];
		if (!this.sel || !c) return void new Notice("Selecciona primeiro uma passagem.");
		if (!this.fin) return void new Notice("Cria primeiro a tua codificação (botão no topo).");
		const s = this.sel;
		const nome = this.nomeInVivo(s);
		const novos = codigoNovo(this.proj!.livros.get(c.livro!)!, nome);
		if (novos.length) return this.criarEAplicar(c, novos, s);
		const ja = this.itens().find((x) => x.campo.id === c.id && x.codigo.nome.toLowerCase() === nome.toLowerCase());
		if (ja) this.codificar(ja, s);
	}

	repetir(): void {
		if (!this.activo) return void new Notice("Ainda não há um código activo.");
		if (!this.sel) return void new Notice("Selecciona primeiro uma passagem.");
		this.codificar(this.activo, this.sel);
	}

	private ajustar(a: Segmento, s: [number, number], aosPoucos = false): void {
		// numa passagem por confirmar acertam-se todos os códigos dela; senão, só o escolhido
		const quais = this.porConfirmar(a) ? this.mesmaPassagem(a) : [a];
		this.alterar(`ajustar ${a.codigo}`, () => quais.forEach((x) => this.mudarAncora(x, s, aosPoucos)));
		this.aAjustar = null;
		this.segActivo = this.meusSegmentos().find((x) => x.ref === a.ref) ?? null;
		this.barraSegmento();
	}

	/** Cria códigos no livro (ficheiro e memória) e aplica o último. */
	private async criarEAplicar(campo: Campo, novos: Codigo[], s: [number, number] | null): Promise<void> {
		const p = this.proj!;
		const unidade = this.actual?.id;
		const livro = p.livros.get(campo.livro!)!;
		const f = junta(p.pasta, `_codigos/${livro.id}.md`);
		this.avisarPaiAplicado(campo, livro, novos[0].pai);
		await this.escrever(f, (t) => livroComNovos(t, livro.id, novos));
		// o projecto pode ter sido relido durante a escrita: trabalhar sobre o que está agora em memória
		const agora = this.proj?.livros.get(livro.id);
		if (!agora || this.proj?.pasta !== p.pasta || this.actual?.id !== unidade) return void new Notice("O projecto ou a unidade mudaram entretanto: o código foi criado, mas não aplicado.");
		for (const c of novos) if (!agora.codigos.has(c.codigo)) porNoLivro(agora, c);
		this.pintarCores();
		this.codificar({ campo, livro: agora, codigo: agora.codigos.get(novos[novos.length - 1].codigo)! }, s);
	}

	private avisarPaiAplicado(campo: Campo, livro: Livro, pai: string): void {
		const p = this.proj!;
		if (!p.esquema.soFolhas || !pai || !folhas(livro).has(pai)) return;
		const usado = [...p.propostas.values()].some((m) => [...m.values()].some((pc) => (pc.get(campo.id) ?? []).some((x) => x.codigo === pai)));
		if (usado) new Notice(`Atenção: «${pai}» já foi aplicado e passa a ter subcódigos. As codificações dele mantêm-se, com erro na validação, até as passares para um subcódigo.`, 10000);
	}

	private itens(): Item[] {
		return this.proj ? itensDe(this.proj) : [];
	}

	// ---------- sistema de códigos ----------

	private desenharCodigos(): void {
		const e = this.elCod;
		e.empty();
		const p = this.proj;
		if (!p) return;
		const cab = e.createDiv({ cls: "uq-qda-cab" });
		cab.createSpan({ text: "Códigos" });
		const g = this.gestaoAnulavel();
		if (g) {
			const b = cab.createEl("button", { cls: "uq-qda-mini uq-qda-anular-gestao", text: "↶" });
			b.setAttr("title", `Anular: ${g.rotulo}`);
			b.onclick = () => void this.anularGestao();
		}
		const imp = cab.createEl("button", { cls: "uq-qda-mini uq-qda-importar", text: "importar…" });
		imp.setAttr("title", "Importar códigos de um protocolo, de uma lista, de um CSV ou de um livro QDC");
		imp.onclick = () => this.abrirImportar();
		const pesq = e.createDiv({ cls: "uq-qda-ctl" }).createEl("input", { type: "search", placeholder: "Procurar código, nome ou descrição…" });
		pesq.value = this.pesqCodigos;
		pesq.oninput = () => {
			this.pesqCodigos = pesq.value;
			this.desenharArvores(arv);
		};
		const arv = e.createDiv({ cls: "uq-qda-lista" });
		this.desenharArvores(arv);
	}

	private desenharArvores(e: HTMLElement): void {
		e.empty();
		const p = this.proj!;
		const soFolhas = p.esquema.soFolhas;
		const cont = this.fin ? contagemCodigos(p, this.fin) : new Map<string, Map<string, number>>();
		const q = this.pesqCodigos.trim();
		for (const c of this.camposCodigo()) {
			const l = p.livros.get(c.livro!)!;
			const fl = folhas(l);
			const inteiros = new Set((this.fin && this.actual && p.propostas.get(this.fin)?.get(this.actual.id)?.get(c.id) || []).filter((x) => !x.citacao).map((x) => x.codigo));
			const aqui = new Set(this.fin && this.actual ? codigosDe(p, this.fin, this.actual.id, c.id) ?? [] : []);
			const fechado = this.fechados.has("cod:" + c.id);
			const regras = [c.min !== undefined || c.max !== undefined ? `${c.min ?? 0}–${c.max ?? "∞"} códigos` : "", c.ramos ? Object.entries(c.ramos).map(([k, [a, b]]) => `${k}: ${a}–${b}`).join(", ") : ""].filter((x) => x).join(" · ");
			const h = e.createDiv({ cls: "uq-sec-cab" });
			h.createSpan({ text: `${fechado ? "▸" : "▾"} ${c.nome}` });
			if (regras) h.createSpan({ cls: "uq-n", text: regras });
			h.ondragover = (ev) => {
				if (this.arrasto) ev.preventDefault();
			};
			h.ondrop = (ev) => {
				ev.preventDefault();
				this.largarCodigo(c, l, "");
			};
			h.onclick = () => {
				if (fechado) this.fechados.delete("cod:" + c.id);
				else this.fechados.add("cod:" + c.id);
				this.desenharArvores(e);
			};
			h.oncontextmenu = (ev) => {
				ev.preventDefault();
				const m = new Menu();
				m.addItem((i) => i.setTitle("Novo código de topo…").setIcon("plus").onClick(() => this.editarCodigo(c, l, null, "")));
				m.showAtMouseEvent(ev);
			};
			if (fechado) continue;
			const nivel = (k: string) => {
				let n = 0;
				let x = l.codigos.get(k)!.pai;
				while (x) {
					n++;
					x = l.codigos.get(x)?.pai ?? "";
				}
				return n;
			};
			for (const k of l.ordem) {
				const d = l.codigos.get(k)!;
				if (q && !relevancia(l, d, q)) continue;
				const folha = fl.has(k);
				const aplicavel = folha || !soFolhas;
				const chave = `${c.id}\u0001${k}`;
				const it = e.createDiv({ cls: "uq-item uq-qda-codigo" + (aqui.has(k) ? " uq-qda-aqui" : "") + (this.activo?.campo.id === c.id && this.activo.codigo.codigo === k ? " uq-activo" : "") + (this.recuperar.has(chave) ? " uq-qda-rec-on" : "") + (folha ? "" : " uq-qda-ramo") + (d.descricao ? "" : " uq-qda-pordef") });
				it.style.paddingLeft = `${6 + nivel(k) * 14}px`;
				const sw = it.createSpan({ cls: "uq-qda-cor" });
				sw.style.backgroundColor = this.cor(c.id, k);
				it.createSpan({ cls: "uq-rot", text: rotulo(k, d.nome) });
				const n = folha ? cont.get(c.id)?.get(k) ?? 0 : [...(cont.get(c.id) ?? new Map()).entries()].filter(([x]) => {
					let y: string = x;
					while (y) {
						if (y === k) return true;
						y = l.codigos.get(y)?.pai ?? "";
					}
					return false;
				}).reduce((s, [, v]) => s + v, 0);
				it.createSpan({ cls: "uq-n", text: String(n) });
				it.setAttr("title", this.dica(c.id, k) + (d.descricao ? "" : "\n\n(por definir)") + (aplicavel ? "\n\nClique: codificar a selecção; sem selecção, tornar o código activo. ▣: unidade inteira. Botão direito: mais opções." : ""));
				const item = { campo: c, livro: l, codigo: d };
				if (aplicavel && this.fin && this.actual) {
					const b = it.createEl("button", { cls: "uq-qda-mini uq-qda-inteira" + (inteiros.has(k) ? " uq-qda-on" : ""), text: "▣" });
					b.setAttr("title", inteiros.has(k) ? "Retirar da unidade inteira" : "Aplicar à unidade inteira");
					b.onclick = (ev) => {
						ev.stopPropagation();
						if (inteiros.has(k)) this.alterar(`retirar ${k} da unidade inteira`, () => retirarCodigo(p, this.fin!, this.actual!.id, c.id, k, ""));
						else this.codificar(item, null);
					};
				}
				it.onclick = () => {
					if (!aplicavel) return void new Notice(`«${k}» tem subcódigos, e neste projecto só se aplicam os códigos finais.`);
					if (!this.fin) return void new Notice("Cria primeiro a tua codificação (botão no topo).");
					if (this.sel) return this.codificar(item, this.sel);
					this.activo = item;
					this.desenharArvores(e);
				};
				it.setAttr("draggable", "true");
				it.ondragstart = (ev) => {
					this.arrasto = item;
					ev.dataTransfer?.setData("text/plain", k);
				};
				it.ondragend = () => (this.arrasto = null);
				it.ondragover = (ev) => {
					if (this.arrasto ? this.arrasto.codigo.codigo !== k : this.sel && aplicavel) {
						ev.preventDefault();
						it.classList.add("uq-qda-alvo");
					}
				};
				it.ondragleave = () => it.classList.remove("uq-qda-alvo");
				it.ondrop = (ev) => {
					ev.preventDefault();
					it.classList.remove("uq-qda-alvo");
					// um código largado sobre outro passa para dentro dele
					if (this.arrasto) this.largarCodigo(c, l, k);
					else if (this.sel && aplicavel) this.codificar(item, this.sel);
				};
				it.oncontextmenu = (ev) => {
					ev.preventDefault();
					const m = new Menu();
					if (aplicavel && this.fin) {
						m.addItem((i) => i.setTitle("Tornar código activo").setIcon("pin").onClick(() => {
							this.activo = item;
							this.desenharArvores(e);
						}));
						if (aqui.has(k)) m.addItem((i) => i.setTitle("Retirar desta unidade (todos os segmentos)").onClick(() => this.alterar(`retirar ${k} da unidade`, () => retirarCodigo(p, this.fin!, this.actual!.id, c.id, k))));
						if (!inteiros.has(k)) m.addItem((i) => i.setTitle("Aplicar à unidade inteira").onClick(() => this.codificar(item, null)));
					}
					m.addItem((i) => i.setTitle(this.recuperar.has(chave) ? "Deixar de recuperar segmentos" : "Recuperar segmentos").setIcon("search").onClick(() => {
						if (this.recuperar.has(chave)) this.recuperar.delete(chave);
						else this.recuperar.add(chave);
						this.desenharRecuperados();
						this.desenharArvores(e);
					}));
					m.addSeparator();
					m.addItem((i) => i.setTitle("Novo subcódigo…").setIcon("plus").onClick(() => this.editarCodigo(c, l, null, k)));
					m.addItem((i) => i.setTitle("Novo código ao mesmo nível…").onClick(() => this.editarCodigo(c, l, null, d.pai)));
					m.addItem((i) => i.setTitle("Editar nome, descrição e cor…").setIcon("pencil").onClick(() => this.editarCodigo(c, l, d, d.pai)));
					m.addItem((i) => i.setTitle("Memorando do código").setIcon("sticky-note").onClick(() => void this.plugin.abrirMemo({ a: "codigo", livro: l.id, codigo: k, nome: d.nome })));
					m.addSeparator();
					m.addItem((i) => i.setTitle("Mudar o identificador…").setIcon("hash").onClick(() => new TextoModal(this.app, `Identificador de ${k}`, "Muda no livro, nas codificações e nas tabelas de dados.", k, (v) => void this.gerir(l.id, { tipo: "renomear", de: k, para: v })).open()));
					const dentro = (x: string) => x === k || ascendentes(l, x).includes(k);
					m.addItem((i) => i.setTitle("Mover para dentro de…").setIcon("folder-input").onClick(() => this.escolherCodigo(l, `Mover ${k} para dentro de…`, (x) => !dentro(x) && x !== d.pai, (pai) => void this.gerir(l.id, { tipo: "mover", de: k, pai }), !!d.pai)));
					m.addItem((i) => i.setTitle("Fundir com outro código…").setIcon("merge").onClick(() => this.escolherCodigo(l, `Fundir ${k} em… (${k} desaparece)`, (x) => !dentro(x), (em) => void this.gerir(l.id, { tipo: "fundir", de: k, em }))));
					m.showAtMouseEvent(ev);
				};
			}
			const novo = e.createDiv({ cls: "uq-item uq-nota", text: "+ Novo código de topo" });
			novo.onclick = () => this.editarCodigo(c, l, null, "");
		}
	}

	// ---------- gestão do sistema de códigos ----------

	private gestaoAnulavel(): { pasta: string; rotulo: string; mudancas: Mudanca[] } | null {
		const g = this.gestoes[this.gestoes.length - 1];
		return g && g.pasta === this.proj?.pasta ? g : null;
	}

	abrirImportar(): ImportarCodigos | null {
		if (!this.proj) return null;
		const m = new ImportarCodigos(this.plugin, this.proj, (p) => this.aplicarGestao(p));
		m.open();
		return m;
	}

	/** Grava o que estiver pendente, para a operação partir do que o investigador vê. */
	private async assentar(): Promise<void> {
		await this.cadeia;
		await this.gravarJa();
		if (this.sujo) throw new Error("a codificação ainda não está gravada");
	}

	private async aplicarGestao(p: Plano): Promise<void> {
		const pasta = this.proj!.pasta;
		await this.assentar();
		await this.plugin.aplicarMudancas(pasta, p.rotulo, p.mudancas, false);
		this.gestoes.push({ pasta, rotulo: p.rotulo, mudancas: p.mudancas });
		if (this.gestoes.length > 20) this.gestoes.shift();
		// os passos anteriores falam dos códigos antigos
		this.hist.limpar();
			this.accoes = [];
		await this.recarregar();
		new Notice(`UniQDA: feito (${p.rotulo}).${p.avisos.length ? "\n" + p.avisos.join("\n") : ""}`, p.avisos.length ? 12000 : 5000);
	}

	async anularGestao(): Promise<void> {
		const g = this.gestaoAnulavel();
		if (!g) return;
		try {
			await this.assentar();
			await this.plugin.aplicarMudancas(g.pasta, g.rotulo, g.mudancas, true);
			this.gestoes.pop();
			this.hist.limpar();
			this.accoes = [];
			await this.recarregar();
			new Notice(`Anulado: ${g.rotulo}`);
		} catch (e) {
			new Notice(`UniQDA: não foi possível anular «${g.rotulo}» (${(e as Error).message}). A versão anterior está em ${g.pasta}/_historico.`, 15000);
		}
	}

	/** Renomear, mover ou fundir: calcula, mostra o que muda e só grava com confirmação. */
	async gerir(livro: string, op: Operacao): Promise<void> {
		if (this.cego()) return void new Notice("Os códigos existentes só se alteram na codificação final, porque a mudança toca no trabalho de todos.");
		try {
			await this.assentar();
			const p = await planear(this.plugin.ficheiros(), this.proj!.pasta, livro, op);
			new Confirmar(this.app, `${maiuscula(p.rotulo)}?`, `${resumoPlano(p)}\n\nPodes anular a seguir com ↶.`, async () => {
				try {
					await this.aplicarGestao(p);
				} catch (e) {
					new Notice(`UniQDA: ${(e as Error).message}.`, 12000);
				}
			}, "Confirmar").open();
		} catch (e) {
			new Notice(`UniQDA: ${(e as Error).message}.`, 10000);
		}
	}

	/** Lista de códigos de um livro para escolher um. */
	private escolherCodigo(l: Livro, dica: string, serve: (k: string) => boolean, feito: (k: string) => void, topo = false): void {
		const m = new Map(l.ordem.filter(serve).map((k) => [rotulo(caminhoDe(l, k), l.codigos.get(k)!.nome), k]));
		const T = "(topo do livro)";
		new Escolher(this.app, [...(topo ? [T] : []), ...m.keys()], dica, (x) => feito(x === T ? "" : m.get(x)!)).open();
	}

	/** Passa uma codificação para outro código, com o comentário e a posição. */
	private trocarCodigo(s: Segmento, it: Item): void {
		const p = this.proj!;
		this.alterar(`${s.codigo} → ${it.codigo.codigo}`, () => {
			const l = p.propostas.get(this.fin!)?.get(s.unidade)?.get(s.campo) ?? [];
			const x = l.find((y) => y === s.ref) ?? l.find((y) => y.codigo === s.codigo && y.citacao === s.citacao && y.ini === s.ref.ini);
			if (!x) return void new Notice("O segmento já não existe.");
			const { codigo: _c, motivo, extra, ...onde } = x;
			if (!aplicarCodigo(p, this.fin!, s.unidade, it.campo.id, it.codigo.codigo, onde, motivo)) new Notice("A passagem já tinha esse código; ficou só um.");
			else if (extra) {
				const n = p.propostas.get(this.fin!)!.get(s.unidade)!.get(it.campo.id)!.find((y) => y.codigo === it.codigo.codigo && y.citacao === x.citacao && y.ini === x.ini);
				if (n) n.extra = extra;
			}
			retirarCodigo(p, this.fin!, s.unidade, s.campo, s.codigo, x);
		});
	}

	private largarCodigo(campo: Campo, livro: Livro, pai: string): void {
		const a = this.arrasto;
		this.arrasto = null;
		if (!a || a.codigo.codigo === pai) return;
		if (a.livro.id !== livro.id) return void new Notice(`«${a.codigo.codigo}» é de outro livro; só se move dentro do mesmo.`);
		void campo;
		void this.gerir(livro.id, { tipo: "mover", de: a.codigo.codigo, pai });
	}

	private editarCodigo(campo: Campo, livro: Livro, existente: Codigo | null, pai: string): void {
		new CodigoModal(this.app, livro, existente, pai, this.cor(campo.id, existente?.codigo ?? pai), async (c) => {
			const p = this.proj!;
			const f = junta(p.pasta, `_codigos/${livro.id}.md`);
			if (!existente) this.avisarPaiAplicado(campo, livro, c.pai);
			await this.escrever(f, (t) => {
				const base = t ?? livroModelo(livro.id);
				const lv = lerLivro(livro.id, base, f, []);
				if (existente) lv.codigos.set(c.codigo, { ...lv.codigos.get(c.codigo), ...c });
				else if (!lv.codigos.has(c.codigo)) porNoLivro(lv, c);
				return substituirTabelaLivro(base, lv.ordem.map((k) => lv.codigos.get(k)!));
			});
			await this.recarregar();
		}).open();
	}

	// ---------- segmentos recuperados ----------

	private desenharRecuperados(): void {
		const e = this.elRec;
		e.empty();
		const p = this.proj;
		if (!p) return;
		const cab = e.createDiv({ cls: "uq-qda-cab" });
		cab.createSpan({ text: "Segmentos recuperados" });
		if (!this.recuperar.size) {
			e.createDiv({ cls: "uq-nota", text: "Botão direito num código → «Recuperar segmentos» para listar aqui todos os segmentos codificados com ele." });
			return;
		}
		cab.createEl("button", { cls: "uq-qda-mini", text: "limpar" }).onclick = () => {
			this.recuperar.clear();
			this.desenharRecuperados();
			this.desenharCodigos();
		};
		const t = e.createEl("table", { cls: "uq-tab" });
		const h = t.createEl("tr");
		for (const x of ["Unidade", "Código", "Segmento", "Comentário"]) h.createEl("th", { text: x });
		let n = 0;
		for (const r of p.registos) {
			if (!this.fin) break;
			const txt = textoDaUnidade(p, r, this.integral);
			for (const s of segmentosDe(p, this.fin, r.id, txt)) {
				if (!this.recuperar.has(`${s.campo}\u0001${s.codigo}`)) continue;
				n++;
				const tr = t.createEl("tr");
				tr.createEl("td", { text: r.id });
				const td = tr.createEl("td");
				const ch = td.createSpan({ cls: "uq-chip", text: s.codigo });
				ch.style.borderColor = this.cor(s.campo, s.codigo);
				ch.setAttr("title", this.dica(s.campo, s.codigo));
				tr.createEl("td", { text: s.citacao || "(unidade inteira)" });
				tr.createEl("td", { text: s.motivo });
				tr.onclick = () => this.irParaPassagem(r, s);
				tr.oncontextmenu = (ev) => {
					ev.preventDefault();
					this.menuSegmento(ev, s);
				};
			}
		}
		cab.createSpan({ cls: "uq-n", text: ` ${n}` });
	}

	// ---------- gravar ----------

	/** Depois de qualquer alteração à codificação: redesenhar e gravar (com atraso curto). */
	private mudou(): void {
		this.versao++;
		this.sujo = true;
		this.desenharNav();
		this.desenharCodigos();
		this.desenharListaDocs(this.elDocs.querySelector(".uq-qda-lista") as HTMLElement);
		this.desenharRecuperados();
		this.gravar();
	}

	/** Grava já. Se outra escrita estiver a correr, esta segue-se-lhe; se falhar, repete até conseguir. */
	private gravar(): void {
		if (this.gravarT) window.clearTimeout(this.gravarT);
		this.gravarT = null;
		this.estadoGravacao("a guardar");
		this.cadeia = this.cadeia
			.then(() => this.gravarJa())
			.catch((e) => {
				console.error("UniQDA", e);
				if (this.gravacao !== "falhou") new Notice(`UniQDA: a codificação NÃO foi gravada (${(e as Error).message}). Fica em memória e o UniQDA continua a tentar; não feches o Obsidian.`, 15000);
				this.estadoGravacao("falhou");
				if (this.gravarT) window.clearTimeout(this.gravarT);
				this.gravarT = window.setTimeout(() => this.gravar(), 2000);
			});
	}

	private gravacao: "guardado" | "a guardar" | "falhou" = "guardado";

	private estadoGravacao(x: "guardado" | "a guardar" | "falhou"): void {
		// a repetir depois de uma falha, o aviso mantém-se até a escrita passar
		if (!(x === "a guardar" && this.gravacao === "falhou")) this.gravacao = x;
		const e = this.elTopo.querySelector(".uq-qda-gravacao") as HTMLElement | null;
		if (!e) return;
		e.setText({ guardado: "✓ guardado", "a guardar": "a guardar…", falhou: "⚠ POR GUARDAR" }[this.gravacao]);
		e.className = "uq-qda-gravacao " + (this.gravacao === "falhou" ? "uq-erro" : "uq-resumo");
	}

	/** Escreve um ficheiro a partir do que ele tem nesse momento. */
	private async escrever(caminho: string, f: (actual: string | null) => string): Promise<string> {
		const t = await this.plugin.transformarFicheiro(caminho, (a) => {
			const novo = f(a);
			this.escritos.set(caminho, novo);
			return novo;
		});
		return t;
	}

	private async gravarJa(): Promise<void> {
		const p = this.proj;
		const fin = this.fin;
		if (!p || !fin || !this.sujo) return;
		const c = p.esquema.codificadores.find((x) => x.id === fin)!;
		const v = this.versao;
		let fora = false;
		const f = this.ficheiroFinal(p, fin);
		const novo = await this.escrever(f, (actual) => {
			fora = !!(actual ?? "").trim() && actual !== this.lido;
			return regravar(actual, p, fin, { codificador: c.id, nome: c.nome, actualizado: new Date().toISOString().slice(0, 16) }, this.lido);
		});
		const mudouEntretanto = v !== this.versao;
		if (!mudouEntretanto) {
			this.sujo = false;
			this.estadoGravacao("guardado");
		}
		if (!fora) this.lido = novo;
		else if (!mudouEntretanto) {
			// o ficheiro tinha alterações de fora: passam também para a vista
			p.propostas.set(fin, lerPropostas(p, novo, f, fin));
			this.lido = novo;
			await this.esperarRapido();
			this.desenharTudo();
			new Notice("UniQDA: a codificação tinha mudado fora desta vista; as duas versões foram juntas.");
		}
	}

	async onClose(): Promise<void> {
		this.fecharRapido();
		this.sel = null;
		this.realcarSel();
		if (this.gravarT) window.clearTimeout(this.gravarT);
		if (this.recargaT) window.clearTimeout(this.recargaT);
		await this.cadeia;
		await this.gravarJa();
	}

	/** Células das tabelas de dados que a codificação muda, por ficheiro. */
	private planoTabelas(): { porFich: Map<string, { reg: Registo; campo: Campo; cods: string[] }[]>; viol: number; n: number } {
		const p = this.proj!;
		const porFich = new Map<string, { reg: Registo; campo: Campo; cods: string[] }[]>();
		let [viol, n] = [0, 0];
		for (const r of p.registos) {
			if (r.texto !== undefined) continue; // os documentos não têm tabela
			for (const c of this.camposCodigo()) {
				const f = codigosDe(p, this.fin!, r.id, c.id);
				if (f === null) continue;
				if (verificarRegras(c, p.livros.get(c.livro!), f).length) viol++;
				if ([...(r.cods[c.id] ?? [])].sort().join(";") === f.join(";")) continue;
				if (!porFich.has(r.ficheiro)) porFich.set(r.ficheiro, []);
				porFich.get(r.ficheiro)!.push({ reg: r, campo: c, cods: f });
				n++;
			}
		}
		return { porFich, viol, n };
	}

	private async sincronizar(): Promise<void> {
		if (!this.fin) return;
		await this.recarregar();
		const { porFich, viol, n } = this.planoTabelas();
		if (!n) return void new Notice("UniQDA: as tabelas já coincidem com a tua codificação.");
		new Confirmar(this.app, `Escrever ${n} células em ${porFich.size} tabelas de dados?`, `As colunas de códigos passam a ter a tua codificação (unidades que ainda não codificaste ficam como estão). Cada tabela é copiada antes para <ficheiro>.bak_ultimo.${viol ? `\n\n⚠ ${viol} campos violam as regras do esquema: a validação vai assinalá-los.` : ""}`, async () => {
			// as tabelas podem ter mudado enquanto a janela esteve aberta
			await this.recarregar();
			const plano = this.planoTabelas();
			if (plano.n !== n) return void new Notice("UniQDA: os dados mudaram entretanto. Nada foi escrito; volta a sincronizar.");
			for (const [f, l] of plano.porFich) {
				await this.escrever(f, (actual) => {
					let t = actual ?? "";
					for (const x of l) {
						const r = escreverCelulaCodigos(t, x.reg.linha, x.campo, x.cods);
						if (r.erro) new Notice(`UniQDA: ${f}: ${r.erro}`);
						else t = r.texto;
					}
					return t;
				});
			}
			new Notice(`UniQDA: ${n} células escritas.`);
			await this.recarregar();
		}).open();
	}

	// ---------- teclado ----------

	private tecla(ev: KeyboardEvent): void {
		if (this.app.workspace.getActiveViewOfType(VistaCodificar) !== this) return;
		const alvo = ev.target as HTMLElement;
		if (alvo && (alvo.tagName === "INPUT" || alvo.tagName === "TEXTAREA" || alvo.isContentEditable)) return;
		const feito = () => ev.preventDefault();
		if (ev.ctrlKey || ev.metaKey) {
			const t = ev.key.toLowerCase();
			if (t === "z") {
				if (ev.shiftKey) this.refazer();
				else this.anular();
				feito();
			} else if (t === "y") {
				this.refazer();
				feito();
			}
			return;
		}
		if (ev.altKey) return;
		if (ev.key === "j") this.mover(1);
		else if (ev.key === "k") this.mover(-1);
		else if (ev.key === "c") this.abrirRapido();
		else if (ev.key === "a") this.repetir();
		else if (ev.key === "Enter" && this.segActivo && this.porConfirmar(this.segActivo)) this.confirmar(this.segActivo);
		else if (this.propActiva && !this.segActivo && !this.sel && ["Enter", "Delete", "Backspace", "n"].includes(ev.key)) {
			const g = this.pendentes().find((x) => x.chave === this.propActiva);
			if (!g) return;
			if (ev.key === "Enter") this.aceitar(g);
			else if (ev.key === "n") {
				const s = this.seguinte(g);
				if (s) this.irParaProposta(s);
			} else void this.recusar([g]);
		} else if (ev.key === "i") void this.inVivo();
		else if ((ev.key === "Delete" || ev.key === "Backspace") && this.segActivo) this.retirarSegmento(this.segActivo);
		else if (ev.key === "Escape") {
			this.segActivo = null;
			this.aAjustar = null;
			this.barraSegmento();
			this.largarSel();
			if (this.propActiva) {
				this.propActiva = "";
				this.desenharNav();
			}
		} else if (/^[1-9]$/.test(ev.key) && this.sel) {
			const it = this.itensRecentes()[Number(ev.key) - 1];
			if (it) this.codificar(it, this.sel);
		} else return;
		feito();
	}
}

// ---------- janelas ----------

class CodigoModal extends Modal {
	constructor(app: import("obsidian").App, private livro: Livro, private existente: Codigo | null, private pai: string, private corBase: string, private gravar: (c: Codigo) => Promise<void>) {
		super(app);
	}
	onOpen(): void {
		const c: Codigo = this.existente ? { ...this.existente } : { codigo: "", nome: "", pai: this.pai, descricao: "" };
		this.titleEl.setText(this.existente ? `Editar ${c.codigo}` : "Novo código");
		const e = this.contentEl;
		const erro = e.createDiv({ cls: "uq-erro" });
		new Setting(e).setName("Código").setDesc("Único no livro. PAI:FILHO cria um subcódigo.").addText((t) => {
			t.setValue(c.codigo).onChange((v) => (c.codigo = v.trim()));
			if (this.existente) t.setDisabled(true);
		});
		new Setting(e).setName("Nome").addText((t) => t.setValue(c.nome).onChange((v) => (c.nome = v.trim())));
		new Setting(e).setName("Pai").addDropdown((d) => {
			d.addOption("", "— (código de topo)");
			for (const k of this.livro.ordem) if (k !== c.codigo) d.addOption(k, `${k} ${this.livro.codigos.get(k)!.nome}`);
			d.setValue(c.pai).onChange((v) => (c.pai = v));
			if (this.existente) d.setDisabled(true);
		});
		new Setting(e).setName("Descrição").setDesc("Definição operacional: o que inclui e o que exclui.").addTextArea((t) => {
			t.setValue(c.descricao).onChange((v) => (c.descricao = v.trim()));
			t.inputEl.rows = 5;
			t.inputEl.style.width = "100%";
		});
		new Setting(e).setName("Cor").addColorPicker((p) => p.setValue(c.cor ?? this.corBase).onChange((v) => (c.cor = v)));
		new Setting(e).addButton((b) =>
			b.setButtonText("Guardar").setCta().onClick(async () => {
				if (!c.codigo || !c.nome) return erro.setText("O código e o nome são obrigatórios.");
				if (!this.existente && this.livro.codigos.has(c.codigo)) return erro.setText(`O código «${c.codigo}» já existe no livro.`);
				if (/[|;]/.test(c.codigo)) return erro.setText("O código não pode ter | nem ;.");
				const i = c.codigo.lastIndexOf(":");
				if (!this.existente && i > 0) {
					const pai = resolverCodigo(this.livro, c.codigo.slice(0, i));
					if (!pai) return erro.setText(`O código «${c.codigo.slice(0, i)}» não existe no livro.`);
					c.pai = pai;
				}
				await this.gravar(c);
				this.close();
			}),
		);
	}
}

const maiuscula = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

class TextoModal extends Modal {
	constructor(app: import("obsidian").App, private titulo: string, private nota: string, private valor: string, private feito: (v: string) => void) {
		super(app);
	}
	onOpen(): void {
		this.titleEl.setText(this.titulo);
		let v = this.valor;
		new Setting(this.contentEl).setDesc(this.nota).addText((t) => t.setValue(v).onChange((x) => (v = x)));
		new Setting(this.contentEl).addButton((b) => b.setButtonText("Guardar").setCta().onClick(() => {
			this.close();
			this.feito(v.trim());
		}));
	}
}

class ComentarioModal extends Modal {
	constructor(app: import("obsidian").App, private texto: string, private feito: (t: string) => void) {
		super(app);
	}
	onOpen(): void {
		this.titleEl.setText("Comentário do segmento");
		let v = this.texto;
		new Setting(this.contentEl).addTextArea((t) => {
			t.setValue(v).onChange((x) => (v = x));
			t.inputEl.rows = 4;
			t.inputEl.style.width = "100%";
		});
		this.valor = () => v.trim();
		new Setting(this.contentEl).addButton((b) => b.setButtonText("Guardar").setCta().onClick(() => this.close()));
	}
	private valor = () => this.texto;
	/** Fechar de qualquer maneira guarda o que se escreveu (Ctrl+Z anula). */
	onClose(): void {
		if (this.valor() !== this.texto) this.feito(this.valor());
	}
}

export class Confirmar extends Modal {
	constructor(app: import("obsidian").App, private titulo: string, private corpo: string, private sim: () => Promise<void>, private accao = "Escrever") {
		super(app);
	}
	onOpen(): void {
		this.titleEl.setText(this.titulo);
		this.contentEl.createDiv({ text: this.corpo }).style.whiteSpace = "pre-wrap";
		const b = this.contentEl.createDiv({ cls: "uq-imp-barra uq-imp-rodape" });
		b.createEl("button", { text: "Cancelar" }).onclick = () => this.close();
		const ok = b.createEl("button", { cls: "mod-cta uq-confirmar", text: this.accao });
		ok.onclick = async () => {
			this.close();
			await this.sim();
		};
		ok.focus();
	}
}
