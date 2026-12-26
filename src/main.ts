import { App, Editor, editorInfoField, MarkdownView, Menu, Notice, Platform, Plugin, TFile, TFolder, WorkspaceLeaf } from "obsidian";
import type { EditorView } from "@codemirror/view";
import { ancoraDe, ancorar, aplicarCodigo, codificadorActivo, coresDoLivro, lerTextoIntegral, regravar, retirarCodigo, textoDaUnidade } from "./codificacao";
import { livroComNovos, renomearDocumento } from "./documentos";
import { CodificarNaNota, Escolha, extensaoRealces, Realce, refrescarRealces } from "./nota";
import { Ancora, carregarProjeto, corpoDaNota, Ficheiros, junta, lerPropostas, Projeto, Proposta } from "./nucleo";
import type { Anfitriao } from "./editor";
import { aplicarMudancas, Mudanca } from "./gerir_codigos";
import { F_RESUMOS, lerMemo, lerResumos, LigacaoMemo, Memo, mesmaLigacao, novoMemo, PASTA_MEMOS, porResumo, Resumo } from "./memorandos";
import type { HostAnalise, LinhaAuto } from "./vista_analise";
import { Confirmar } from "./vista_qda";
import { correrModelo, Modelo, MODELOS } from "./modelo";
import { abrirExportar, Ajuda, criarExemplo, Definicoes as Separador, HostTroca, ImportarProjecto } from "./troca_ui";
import { TIPO_VISTA, VistaUniQda } from "./vista";
import { TIPO_CODIFICAR, VistaCodificar } from "./vista_qda";

interface Definicoes {
	/** Pasta do projecto activo (a que contém `_projecto.md`). */
	activo: string;
	/** Modelo a usar em cada serviço, se não for o de origem: `{"gemini": "…", "opus": "…"}`. */
	modelos?: Record<string, string>;
	/** Quem codifica neste computador, por projecto. Sem escolha, é a codificação final. */
	codificador?: Record<string, string>;
}

const DEFEITO: Definicoes = { activo: "" };

/** Ficheiros do vault vistos pelo núcleo, que não conhece o Obsidian. */
export function ficheirosDoVault(app: App): Ficheiros {
	return {
		async ler(caminho) {
			const f = app.vault.getAbstractFileByPath(caminho);
			return f instanceof TFile ? await app.vault.cachedRead(f) : null;
		},
		async listar(pasta, recursivo) {
			const prefixo = pasta ? pasta + "/" : "";
			return app.vault
				.getMarkdownFiles()
				.map((f) => f.path)
				.filter((p) => p.startsWith(prefixo) && (recursivo || !p.slice(prefixo.length).includes("/")));
		},
	};
}

export default class UniQdaPlugin extends Plugin implements Anfitriao, HostAnalise, HostTroca {
	definicoes: Definicoes = { ...DEFEITO };

	async onload(): Promise<void> {
		this.definicoes = { ...DEFEITO, ...((await this.loadData()) as Partial<Definicoes> | null) };

		this.registerView(TIPO_VISTA, (leaf: WorkspaceLeaf) => new VistaUniQda(leaf, this));
		this.addRibbonIcon("microscope", "UniQDA", () => void this.abrirVista());
		this.addCommand({ id: "abrir-uniqda", name: "Abrir a vista UniQDA", callback: () => void this.abrirVista() });
		this.registerView(TIPO_CODIFICAR, (leaf: WorkspaceLeaf) => new VistaCodificar(leaf, this));
		this.addRibbonIcon("highlighter", "UniQDA · Codificar", () => void this.abrirCodificar());
		this.addCommand({ id: "abrir-codificar", name: "Abrir a codificação (UniQDA)", callback: () => void this.abrirCodificar() });
		const naCodificacao = (id: string, name: string, f: (v: VistaCodificar) => void) =>
			this.addCommand({
				id,
				name,
				checkCallback: (so) => {
					const v = this.app.workspace.getActiveViewOfType(VistaCodificar);
					if (v && !so) f(v);
					return !!v;
				},
			});
		naCodificacao("codificar-passagem", "Codificar a passagem seleccionada", (v) => v.abrirRapido());
		naCodificacao("sugerir-codigos", "Sugerir códigos com um modelo…", (v) => v.abrirSugerir());
		naCodificacao("importar-codigos", "Importar códigos…", (v) => void v.abrirImportar());
		naCodificacao("codificar-in-vivo", "Codificar in vivo", (v) => void v.inVivo());
		naCodificacao("repetir-codigo", "Repetir o último código", (v) => v.repetir());
		naCodificacao("anular-codificacao", "Anular a última codificação", (v) => v.anular());
		naCodificacao("refazer-codificacao", "Refazer a codificação", (v) => v.refazer());
		this.addSettingTab(new Separador(this.app, this));
		this.addCommand({ id: "exportar-projecto", name: "Exportar para outro programa (QDPX, QDC)…", callback: () => void abrirExportar(this) });
		this.addCommand({ id: "importar-projecto", name: "Importar projecto de outro programa (QDPX)…", callback: () => new ImportarProjecto(this).open() });
		this.addCommand({ id: "projecto-exemplo", name: "Criar o projecto de exemplo", callback: () => void criarExemplo(this) });
		this.addCommand({ id: "ajuda", name: "Ajuda", callback: () => new Ajuda(this).open() });
		this.addCommand({
			id: "validar-uniqda",
			name: "Validar o projecto activo",
			callback: async () => {
				const p = await this.carregar(this.definicoes.activo);
				if (!p) return new Notice("UniQDA: não há projecto activo.");
				const e = p.problemas.filter((x) => x.gravidade === "erro").length;
				new Notice(`UniQDA: ${p.registos.length} registos, ${e} erros, ${p.problemas.length - e} avisos.`);
			},
		});

		const aviso = (f: unknown) => {
			const caminho = (f as { path?: string })?.path ?? "";
			if (!caminho.endsWith(".md")) return;
			for (const l of this.app.workspace.getLeavesOfType(TIPO_VISTA)) {
				if (l.view instanceof VistaUniQda) l.view.agendarRecarga(caminho);
			}
			for (const l of this.app.workspace.getLeavesOfType(TIPO_CODIFICAR)) {
				if (l.view instanceof VistaCodificar && (caminho.startsWith(this.definicoes.activo + "/") || l.view.eDocumento(caminho))) l.view.agendarRecarga(caminho);
			}
			if (caminho.startsWith(this.definicoes.activo + "/")) this.agendarRealces();
		};
		this.registerEvent(this.app.vault.on("modify", aviso));
		this.registerEvent(this.app.vault.on("create", aviso));
		this.registerEvent(this.app.vault.on("delete", aviso));
		this.registerEvent(this.app.vault.on("rename", aviso));
		this.registerEvent(this.app.vault.on("rename", (f, antigo) => void this.acompanharNome(antigo, f.path)));
		this.codificarNaNota();
	}

	onunload(): void {
		this.app.workspace.detachLeavesOfType(TIPO_VISTA);
		this.app.workspace.detachLeavesOfType(TIPO_CODIFICAR);
	}

	/** Pastas que têm um `_projecto.md`. */
	projectos(): string[] {
		return this.app.vault
			.getMarkdownFiles()
			.filter((f) => f.name === "_projecto.md")
			.map((f) => f.path.slice(0, -"/_projecto.md".length))
			.sort((a, b) => a.localeCompare(b, "pt"));
	}

	async carregar(pasta: string): Promise<Projeto | null> {
		if (!pasta) return null;
		return carregarProjeto(ficheirosDoVault(this.app), pasta);
	}

	// ---------- codificar na própria nota ----------

	/** Passagens a realçar, por nota, do projecto activo. */
	private realces = new Map<string, Realce[]>();
	private documentos = new Map<string, string>();
	private realcesT: number | null = null;
	private recentes: string[] = [];

	private codificarNaNota(): void {
		this.registerEditorExtension(extensaoRealces((v) => this.realces.get(v.state.field(editorInfoField, false)?.file?.path ?? "") ?? []));
		this.app.workspace.onLayoutReady(() => this.agendarRealces());
		this.registerEvent(this.app.workspace.on("file-open", () => this.agendarRealces()));
		this.addCommand({
			id: "codificar-na-nota",
			name: "Codificar a selecção desta nota",
			editorCheckCallback: (so, ed, ctx) => {
				const ok = !!ctx.file && this.documentos.has(ctx.file.path);
				if (ok && !so) void this.codificarSeleccao(ed, ctx.file!);
				return ok;
			},
		});
		this.registerEvent(this.app.workspace.on("editor-menu", (m, ed, ctx) => {
			if (!ctx.file || !this.documentos.has(ctx.file.path)) return;
			const file = ctx.file;
			if (ed.somethingSelected()) m.addItem((i) => i.setTitle("Codificar com o UniQDA…").setIcon("highlighter").onClick(() => void this.codificarSeleccao(ed, file)));
			this.menuRetirar(m, ed, file);
		}));
		this.registerEvent(this.app.workspace.on("file-menu", (m, f) => {
			const pasta = this.definicoes.activo;
			if (!pasta || f.path.startsWith(pasta + "/") || this.documentos.has(f.path)) return;
			const ref = f instanceof TFolder ? { pasta: f.path } : f instanceof TFile && f.extension === "md" ? { nota: f.path } : null;
			if (ref) m.addItem((i) => i.setTitle(`Codificar no UniQDA («${pasta.split("/").pop()}»)`).setIcon("highlighter").onClick(async () => {
				await this.abrirCodificar();
				const v = this.app.workspace.getLeavesOfType(TIPO_CODIFICAR)[0]?.view;
				if (v instanceof VistaCodificar) await v.juntar(ref);
			}));
		}));
	}

	private agendarRealces(): void {
		if (this.realcesT !== null) window.clearTimeout(this.realcesT);
		this.realcesT = window.setTimeout(() => {
			this.realcesT = null;
			void this.actualizarRealces();
		}, 500);
	}

	private async actualizarRealces(): Promise<void> {
		const editores = this.app.workspace.getLeavesOfType("markdown").map((l) => l.view).filter((v): v is MarkdownView => v instanceof MarkdownView);
		if (!editores.length) return;
		const p = await this.carregar(this.definicoes.activo);
		const fin = p ? codificadorActivo(p, this.definicoes.codificador) : null;
		this.realces.clear();
		this.documentos = new Map((p?.registos ?? []).filter((r) => r.texto !== undefined).map((r) => [r.ficheiro, r.id]));
		for (const r of p?.registos ?? []) {
			if (r.texto === undefined || !fin) continue;
			const l: Realce[] = [];
			for (const [campo, props] of p!.propostas.get(fin)?.get(r.id) ?? []) {
				const livro = p!.livros.get(p!.esquema.campos.find((c) => c.id === campo)?.livro ?? "");
				const cores = coresDoLivro(livro);
				for (const x of props) if (x.citacao) l.push({ ancora: x, cor: cores.get(x.codigo) ?? "#888888", rotulo: `${x.codigo} ${livro?.codigos.get(x.codigo)?.nome ?? ""}` });
			}
			this.realces.set(r.ficheiro, l);
		}
		for (const v of editores) (v.editor as unknown as { cm?: EditorView }).cm?.dispatch({ effects: refrescarRealces.of(null) });
	}

	/** Lê a codificação do investigador, altera-a e grava-a, juntando o que tiver mudado entretanto. */
	private async alterarCodificacao(f: (p: Projeto, fin: string) => string | void | Promise<string | void>): Promise<boolean> {
		const p = await this.carregar(this.definicoes.activo);
		const fin = p ? codificadorActivo(p, this.definicoes.codificador) : null;
		if (!p || !fin) {
			new Notice("UniQDA: cria primeiro a tua codificação, na vista «Codificar».");
			return false;
		}
		const caminho = junta(p.pasta, `_codificadores/${fin}.md`);
		const base = await this.lerFicheiro(caminho);
		if (base !== null) p.propostas.set(fin, lerPropostas(p, base, caminho, fin));
		try {
			const feito = await f(p, fin);
			const c = p.esquema.codificadores.find((x) => x.id === fin)!;
			await this.transformarFicheiro(caminho, (actual) => regravar(actual, p, fin, { codificador: c.id, nome: c.nome, actualizado: new Date().toISOString().slice(0, 16) }, base));
			// só depois de estar no ficheiro
			if (feito) new Notice(feito);
			return true;
		} catch (e) {
			new Notice(`UniQDA: a codificação NÃO foi gravada (${(e as Error).message}).`, 15000);
			return false;
		} finally {
			this.agendarRealces();
		}
	}

	private async codificarSeleccao(ed: Editor, file: TFile): Promise<void> {
		const { corpo, inicio } = corpoDaNota(ed.getValue());
		let [i, f] = [ed.posToOffset(ed.getCursor("from")) - inicio, ed.posToOffset(ed.getCursor("to")) - inicio];
		while (i < f && /\s/.test(corpo[i])) i++;
		while (f > i && /\s/.test(corpo[f - 1])) f--;
		if (i < 0 || f <= i) return void new Notice("Selecciona primeiro uma passagem do texto (as propriedades da nota não se codificam).");
		const onde = ancoraDe(corpo, i, f);
		const id = this.documentos.get(file.path)!;
		const p = await this.carregar(this.definicoes.activo);
		if (!p) return;
		new CodificarNaNota(this.app, p, this.recentes, (e) => void this.aplicarNaNota(id, onde, e)).open();
	}

	private async aplicarNaNota(id: string, onde: Ancora, e: Escolha): Promise<void> {
		await this.alterarCodificacao(async (p, fin) => {
			let [campo, codigo] = "item" in e ? [e.item.campo.id, e.item.codigo.codigo] : ["", ""];
			if ("novos" in e) {
				await this.transformarFicheiro(junta(p.pasta, `_codigos/${e.campo.livro}.md`), (t) => livroComNovos(t, e.campo.livro!, e.novos));
				[campo, codigo] = [e.campo.id, e.novos[e.novos.length - 1].codigo];
			}
			if (!aplicarCodigo(p, fin, id, campo, codigo, onde)) return "Esse código já está nesta passagem.";
			const k = `${campo}\u0001${codigo}`;
			this.recentes = [k, ...this.recentes.filter((x) => x !== k)].slice(0, 9);
			return `Codificado: ${codigo}`;
		});
	}

	/** No menu da nota: retirar os códigos que cobrem o cursor. */
	private menuRetirar(m: Menu, ed: Editor, file: TFile): void {
		const { corpo, inicio } = corpoDaNota(ed.getValue());
		const pos = ed.posToOffset(ed.getCursor()) - inicio;
		for (const r of this.realces.get(file.path) ?? []) {
			const a = ancorar(corpo, r.ancora);
			if (!a || pos < a.ini || pos > a.fim) continue;
			const alvo = r.ancora as Proposta;
			m.addItem((i) => i.setTitle(`Retirar ${r.rotulo}`).setIcon("trash").onClick(() => void this.alterarCodificacao((p, fin) => {
				for (const [campo, l] of p.propostas.get(fin)?.get(this.documentos.get(file.path)!) ?? []) {
					const x = l.find((y) => y.codigo === alvo.codigo && y.citacao === alvo.citacao && y.ini === alvo.ini);
					if (x) return void retirarCodigo(p, fin, this.documentos.get(file.path)!, campo, x.codigo, x);
				}
			})));
		}
	}

	/** Uma nota ou pasta mudou de nome: os projectos que a codificam passam a apontar para o sítio novo. */
	private async acompanharNome(antigo: string, novo: string): Promise<void> {
		for (const pasta of this.projectos()) {
			const f = junta(pasta, "_projecto.md");
			const t = await this.lerFicheiro(f);
			if (!t?.includes(antigo)) continue;
			try {
				if (renomearDocumento(t, antigo, novo) !== t) await this.transformarFicheiro(f, (x) => renomearDocumento(x ?? t, antigo, novo));
			} catch (e) {
				new Notice(`UniQDA: não foi possível actualizar ${f} (${(e as Error).message}).`, 10000);
			}
		}
		this.agendarRealces();
	}

	async definirActivo(pasta: string): Promise<void> {
		this.definicoes.activo = pasta;
		await this.saveData(this.definicoes);
		this.agendarRealces();
	}

	/** Torna um projecto activo e mostra-o nas vistas. */
	async abrirProjecto(pasta: string): Promise<void> {
		await this.definirActivo(pasta);
		for (const l of this.app.workspace.getLeavesOfType(TIPO_CODIFICAR)) if (l.view instanceof VistaCodificar) await l.view.recarregar();
		for (const l of this.app.workspace.getLeavesOfType(TIPO_VISTA)) if (l.view instanceof VistaUniQda) await l.view.mudarProjecto();
	}

	/** Acções sobre projectos inteiros, para o menu da vista. */
	menuProjecto(ev: MouseEvent): void {
		const m = new Menu();
		m.addItem((i) => i.setTitle("Importar projecto…").setIcon("download").onClick(() => new ImportarProjecto(this).open()));
		m.addItem((i) => i.setTitle("Exportar para outro programa…").setIcon("upload").onClick(() => void abrirExportar(this)));
		m.addItem((i) => i.setTitle("Criar o projecto de exemplo").setIcon("flask-conical").onClick(() => void criarExemplo(this)));
		m.addSeparator();
		m.addItem((i) => i.setTitle("Ajuda").setIcon("help-circle").onClick(() => new Ajuda(this).open()));
		m.showAtMouseEvent(ev);
	}

	async definirCodificador(pasta: string, id: string): Promise<void> {
		this.definicoes.codificador = { ...this.definicoes.codificador, [pasta]: id };
		await this.saveData(this.definicoes);
		this.agendarRealces();
		for (const l of this.app.workspace.getLeavesOfType(TIPO_VISTA)) if (l.view instanceof VistaUniQda) void l.view.recarregar();
	}

	/** Abre a codificação numa proposta, com os codificadores escolhidos à vista. */
	async abrirProposta(unidade: string, chave: string, cods: string[]): Promise<void> {
		await this.abrirCodificar();
		const v = this.app.workspace.getLeavesOfType(TIPO_CODIFICAR)[0]?.view;
		if (v instanceof VistaCodificar) await v.verProposta(unidade, chave, cods);
	}

	// ---------- análise ----------

	/** Texto de uma unidade ou documento, como a vista «Codificar» o mostra. */
	private async textoDe(p: Projeto, unidade: string): Promise<string | null> {
		const r = p.registos.find((x) => x.id === unidade);
		if (!r) return null;
		return textoDaUnidade(p, r, await this.textosIntegrais(p));
	}

	async textosIntegrais(p: Projeto): Promise<Map<string, string>> {
		const f = p.esquema.revisao?.textoIntegral;
		return f ? lerTextoIntegral(await this.lerFicheiro(junta(p.pasta, f))) : new Map();
	}

	async exportar(nome: string, ext: "csv" | "md" | "png" | "svg" | "qdpx" | "qdc", conteudo: string | ArrayBuffer): Promise<void> {
		try {
			const pasta = junta(this.definicoes.activo, "_exportacoes");
			const base = `${nome.replace(/[\\/:*?"<>|#^[\]]+/g, " ").trim()}-${new Date().toISOString().slice(0, 10)}`;
			let f = `${pasta}/${base}.${ext}`;
			for (let i = 2; await this.app.vault.adapter.exists(f); i++) f = `${pasta}/${base}-${i}.${ext}`;
			if (!(await this.app.vault.adapter.exists(pasta))) await this.app.vault.adapter.mkdir(pasta);
			if (typeof conteudo === "string") await this.app.vault.create(f, conteudo);
			else await this.app.vault.createBinary(f, conteudo);
			new Notice(`Exportado para ${f}`, 8000);
			if (ext === "md") await this.abrirNota(f);
		} catch (e) {
			new Notice(`UniQDA: não foi possível exportar (${(e as Error).message}).`, 10000);
		}
	}

	async abrirNota(caminho: string): Promise<void> {
		const f = this.app.vault.getAbstractFileByPath(caminho);
		if (f instanceof TFile) await this.app.workspace.getLeaf("split").openFile(f);
	}

	async abrirPassagem(unidade: string, ini: number, fim: number): Promise<void> {
		await this.abrirCodificar();
		const v = this.app.workspace.getLeavesOfType(TIPO_CODIFICAR)[0]?.view;
		if (v instanceof VistaCodificar) await v.verPassagem(unidade, ini, fim);
	}

	async codificarVarias(linhas: LinhaAuto[], campo: string, codigo: string): Promise<LinhaAuto[]> {
		const sim = await new Promise<boolean>((r) => {
			const m = new Confirmar(this.app, `Codificar ${linhas.length} passagens com ${codigo}?`, `Entram na tua codificação, em ${new Set(linhas.map((l) => l.unidade)).size} unidades, com o comentário «por pesquisa». Podes retirá-las a seguir.`, async () => r(true), "Codificar");
			const fecha = m.onClose.bind(m);
			// o botão resolve depois de fechar; esperar um instante antes de dar por cancelado
			m.onClose = () => {
				fecha();
				window.setTimeout(() => r(false), 50);
			};
			m.open();
		});
		if (!sim) return [];
		const entraram: LinhaAuto[] = [];
		const ok = await this.alterarCodificacao(async (p, fin) => {
			for (const l of linhas) {
				const t = await this.textoDe(p, l.unidade);
				if (t !== null && aplicarCodigo(p, fin, l.unidade, campo, codigo, ancoraDe(t, l.ini, l.fim), "por pesquisa")) entraram.push(l);
			}
			const ha = linhas.length - entraram.length;
			return `${entraram.length} passagens codificadas com ${codigo}${ha ? `; ${ha} já tinham o código` : ""}.`;
		});
		return ok ? entraram : [];
	}

	async retirarVarias(linhas: LinhaAuto[], campo: string, codigo: string): Promise<void> {
		await this.alterarCodificacao((p, fin) => {
			let n = 0;
			for (const l of linhas) {
				const x = p.propostas.get(fin)?.get(l.unidade)?.get(campo)?.find((y) => y.codigo === codigo && y.ini === l.ini && y.fim === l.fim && y.motivo === "por pesquisa");
				if (x) n += retirarCodigo(p, fin, l.unidade, campo, codigo, x);
			}
			return `${n} passagens retiradas de ${codigo}.`;
		});
	}

	async resumos(): Promise<Resumo[]> {
		return lerResumos(await this.lerFicheiro(junta(this.definicoes.activo, F_RESUMOS)));
	}

	async gravarResumo(r: Resumo): Promise<void> {
		try {
			await this.transformarFicheiro(junta(this.definicoes.activo, F_RESUMOS), (t) => porResumo(t, r));
		} catch (e) {
			new Notice(`UniQDA: o resumo NÃO foi gravado (${(e as Error).message}).`, 15000);
		}
	}

	async memorandos(): Promise<Memo[]> {
		const fs = this.ficheiros();
		const out: Memo[] = [];
		for (const f of await fs.listar(junta(this.definicoes.activo, PASTA_MEMOS), true)) {
			const m = lerMemo(f, (await fs.ler(f)) ?? "");
			if (m) out.push(m);
		}
		return out;
	}

	/** Abre o memorando ligado a este sítio, ou cria-o. */
	async abrirMemo(l: LigacaoMemo): Promise<void> {
		const ha = (await this.memorandos()).find((m) => mesmaLigacao(m, l));
		if (ha) return this.abrirNota(ha.caminho);
		const { nome, texto } = novoMemo(l, new Date().toISOString().slice(0, 10));
		const pasta = junta(this.definicoes.activo, PASTA_MEMOS);
		let f = `${pasta}/${nome}.md`;
		for (let i = 2; await this.app.vault.adapter.exists(f); i++) f = `${pasta}/${nome} ${i}.md`;
		await this.escreverFicheiro(f, texto);
		await this.abrirNota(f);
	}

	ficheiros(): Ficheiros {
		return ficheirosDoVault(this.app);
	}

	modelos(): Modelo[] {
		return Platform.isDesktopApp ? MODELOS.map((m) => ({ ...m, modelo: this.definicoes.modelos?.[m.id] ?? m.modelo })) : [];
	}

	correrModelo(m: Modelo, pedido: string, esquema: object, sinal: AbortSignal): Promise<string> {
		return correrModelo(m, pedido, esquema, sinal);
	}

	/** Grava uma operação sobre o sistema de códigos e deixa a versão anterior em `_historico/`. */
	async aplicarMudancas(pasta: string, rotulo: string, mudancas: Mudanca[], anular: boolean): Promise<void> {
		if (!anular) {
			const agora = new Date().toISOString();
			await this.escreverFicheiro(junta(pasta, `_historico/${agora.replace(/[:T.]/g, "-").replace("Z", "")}.json`), JSON.stringify({ quando: agora, operacao: rotulo, ficheiros: mudancas.map((m) => ({ caminho: m.caminho, antes: m.antes })) }, null, 1));
		}
		await aplicarMudancas(
			{
				ler: (c) => this.lerFicheiro(c),
				escrever: (c, t) => this.escreverFicheiro(c, t),
				apagar: async (c) => {
					const f = this.app.vault.getAbstractFileByPath(c);
					if (f instanceof TFile) await this.app.vault.trash(f, false);
				},
			},
			mudancas,
			anular,
		);
	}

	async lerFicheiro(caminho: string): Promise<string | null> {
		const f = this.app.vault.getAbstractFileByPath(caminho);
		return f instanceof TFile ? await this.app.vault.read(f) : null;
	}

	/** Escreve um ficheiro, cria as pastas que faltem e guarda a versão anterior em `<ficheiro>.bak_ultimo`. */
	async escreverFicheiro(caminho: string, texto: string): Promise<void> {
		const dir = caminho.includes("/") ? caminho.slice(0, caminho.lastIndexOf("/")) : "";
		if (dir && !(await this.app.vault.adapter.exists(dir))) await this.app.vault.adapter.mkdir(dir);
		const f = this.app.vault.getAbstractFileByPath(caminho);
		if (f instanceof TFile) {
			await this.app.vault.adapter.write(caminho + ".bak_ultimo", await this.app.vault.read(f));
			await this.app.vault.modify(f, texto);
		} else {
			await this.app.vault.create(caminho, texto);
		}
	}

	/**
	 * Reescreve um ficheiro a partir do que ele tem nesse momento, sem janela para outra escrita se meter.
	 * `f` recebe `null` se o ficheiro não existir. Guarda a versão anterior em `<ficheiro>.bak_ultimo`.
	 */
	async transformarFicheiro(caminho: string, f: (actual: string | null) => string): Promise<string> {
		const x = this.app.vault.getAbstractFileByPath(caminho);
		if (x instanceof TFile) {
			await this.app.vault.adapter.write(caminho + ".bak_ultimo", await this.app.vault.read(x));
			return this.app.vault.process(x, f);
		}
		const t = f(null);
		await this.escreverFicheiro(caminho, t);
		return t;
	}

	/** Nomes dos livros de códigos (`_codigos/*.md`) de um projecto. */
	listarLivros(pasta: string): string[] {
		const pre = junta(pasta, "_codigos") + "/";
		return this.app.vault
			.getMarkdownFiles()
			.filter((f) => f.path.startsWith(pre) && !f.path.slice(pre.length).includes("/"))
			.map((f) => f.basename)
			.sort((a, b) => a.localeCompare(b, "pt"));
	}

	/** Caminhos cuja alteração obriga a reler o projecto. */
	dependeDe(pasta: string, caminho: string, dados: string): boolean {
		return caminho.startsWith(pasta + "/") || caminho.startsWith(junta(pasta, dados) + "/");
	}

	async abrirCodificar(): Promise<void> {
		const existente = this.app.workspace.getLeavesOfType(TIPO_CODIFICAR)[0];
		if (existente) {
			this.app.workspace.revealLeaf(existente);
			if (existente.view instanceof VistaCodificar) await existente.view.recarregar();
			return;
		}
		const leaf = this.app.workspace.getLeaf("tab");
		await leaf.setViewState({ type: TIPO_CODIFICAR, active: true });
		this.app.workspace.revealLeaf(leaf);
	}

	private async abrirVista(): Promise<void> {
		const existente = this.app.workspace.getLeavesOfType(TIPO_VISTA)[0];
		if (existente) {
			this.app.workspace.revealLeaf(existente);
			return;
		}
		const leaf = this.app.workspace.getLeaf("tab");
		await leaf.setViewState({ type: TIPO_VISTA, active: true });
		this.app.workspace.revealLeaf(leaf);
	}
}
