// Janelas de troca com outros programas (REFI-QDA), definições do plugin e ajuda.

import { App, MarkdownRenderer, Modal, Notice, Plugin, PluginSettingTab, Setting } from "obsidian";
import { codificadorActivo, idFinal } from "./codificacao";
import { Ficheiros, junta, Projeto } from "./nucleo";
import { codificadoresExportaveis, criarProjecto, exportarQdc, exportarQdpx, lerMemos, lerQdpx, ProjectoLido } from "./refi";
import { projectoExemplo } from "./exemplo";
import { MODELOS } from "./modelo";
import GUIA from "../docs/GUIA.md";

export interface HostTroca {
	app: App;
	definicoes: { activo: string; modelos?: Record<string, string>; codificador?: Record<string, string> };
	saveData(d: unknown): Promise<void>;
	projectos(): string[];
	carregar(pasta: string): Promise<Projeto | null>;
	ficheiros(): Ficheiros;
	textosIntegrais(p: Projeto): Promise<Map<string, string>>;
	escreverFicheiro(caminho: string, texto: string): Promise<void>;
	exportar(nome: string, ext: "qdpx" | "qdc", conteudo: string | ArrayBuffer): Promise<void>;
	/** Torna o projecto activo e abre-o. */
	abrirProjecto(pasta: string): Promise<void>;
}

const conta = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const conteudo = (d: number, c: number | null, p: number, m: number) => [conta(d, "documento", "documentos"), ...(c === null ? [] : [conta(c, "código", "códigos")]), conta(p, "passagem", "passagens")].join(", ") + ` e ${conta(m, "memorando", "memorandos")}`;
const pai = (c: string) => (c.includes("/") ? c.slice(0, c.lastIndexOf("/")) : "");
const paraPasta = (s: string) => s.replace(/[\\/:*?"<>|#^[\]]+/g, " ").replace(/\s+/g, " ").trim().replace(/^[._]+/, "") || "Projecto";

/** Cria um projecto numa pasta que ainda não existe. O `_projecto.md` é o último a ser escrito. */
async function criar(host: HostTroca, pasta: string, ficheiros: { caminho: string; texto: string }[]): Promise<void> {
	if (await host.app.vault.adapter.exists(pasta)) throw new Error(`já existe a pasta «${pasta}»; escolhe outro nome`);
	for (const f of ficheiros) await host.escreverFicheiro(f.caminho, f.texto);
	await host.abrirProjecto(pasta);
}

export async function criarExemplo(host: HostTroca): Promise<void> {
	let pasta = "UniQDA - exemplo";
	for (let i = 2; await host.app.vault.adapter.exists(pasta); i++) pasta = `UniQDA - exemplo ${i}`;
	try {
		await criar(host, pasta, projectoExemplo(pasta));
		new Notice(`Projecto de exemplo criado em «${pasta}». Podes apagar a pasta quando quiseres.`, 8000);
	} catch (e) {
		new Notice(`UniQDA: ${(e as Error).message}.`, 10000);
	}
}

export async function abrirExportar(host: HostTroca): Promise<void> {
	const p = await host.carregar(host.definicoes.activo);
	if (!p?.esquema.campos.length) return void new Notice("UniQDA: não há projecto activo.");
	new ExportarProjecto(host, p).open();
}

class ExportarProjecto extends Modal {
	private quem: Set<string>;
	private lista: ReturnType<typeof codificadoresExportaveis>;

	constructor(private host: HostTroca, private proj: Projeto) {
		super(host.app);
		const eu = codificadorActivo(proj, host.definicoes.codificador);
		// quem codifica às cegas só exporta o seu trabalho, e não fica a ver os outros
		this.lista = codificadoresExportaveis(proj).filter((c) => !eu || eu === idFinal(proj) || c.id === eu);
		this.quem = new Set(this.lista.map((c) => c.id));
	}

	onOpen(): void {
		this.titleEl.setText("Exportar para outro programa");
		const e = this.contentEl;
		e.createDiv({ cls: "uq-nota", text: "No padrão aberto REFI-QDA, que o NVivo, o MAXQDA, o ATLAS.ti e o QualCoder lêem. O teu projecto não se altera: a cópia fica em «_exportacoes»." });
		e.createDiv({ cls: "uq-an-titulo", text: "Codificações a incluir" });
		const ok = () => (b.disabled = !this.quem.size);
		for (const c of this.lista) {
			const l = e.createEl("label", { cls: "uq-imp-barra" });
			const i = l.createEl("input", { type: "checkbox", cls: "uq-tr-quem" });
			i.checked = true;
			i.onchange = () => {
				if (i.checked) this.quem.add(c.id);
				else this.quem.delete(c.id);
				ok();
			};
			l.createSpan({ text: c.nome });
		}
		if (!this.lista.length) e.createDiv({ cls: "uq-nota", text: "Ainda não há nada codificado. Podes exportar só os códigos." });
		e.createDiv({ cls: "uq-nota", text: "O ficheiro leva o texto integral dos documentos e os memorandos. Se tiverem dados pessoais, vê a quem o entregas." });
		const r = e.createDiv({ cls: "uq-imp-barra uq-imp-rodape" });
		r.createEl("button", { text: "Cancelar" }).onclick = () => this.close();
		r.createEl("button", { cls: "uq-tr-qdc", text: "Só os códigos (QDC)" }).onclick = () => void this.fazer("qdc");
		const b = r.createEl("button", { cls: "mod-cta uq-tr-qdpx", text: "Projecto inteiro (QDPX)" });
		b.onclick = () => void this.fazer("qdpx");
		ok();
	}

	private async fazer(ext: "qdpx" | "qdc"): Promise<void> {
		this.close();
		const nome = paraPasta(this.proj.esquema.nome);
		try {
			if (ext === "qdc") return await this.host.exportar(nome, "qdc", exportarQdc(this.proj));
			const memos = await lerMemos(this.host.ficheiros(), this.proj.pasta);
			const { dados, balanco: b } = exportarQdpx(this.proj, await this.host.textosIntegrais(this.proj), { codificadores: [...this.quem], memos, quando: new Date().toISOString() });
			await this.host.exportar(nome, "qdpx", dados.buffer.slice(dados.byteOffset, dados.byteOffset + dados.byteLength) as ArrayBuffer);
			new Notice(`${conteudo(b.fontes, b.codigos, b.passagens, b.memorandos)}.${b.avisos.length ? `\n\nAtenção: ${b.avisos.join("; ")}.` : ""}`, b.avisos.length ? 20000 : 8000);
		} catch (x) {
			new Notice(`UniQDA: não foi possível exportar (${(x as Error).message}).`, 12000);
		}
	}
}

export class ImportarProjecto extends Modal {
	private p: ProjectoLido | null = null;
	private nome = "";
	private onde: string;
	private separar = true;
	private minha = "";

	constructor(private host: HostTroca) {
		super(host.app);
		this.onde = pai(host.definicoes.activo);
	}

	onOpen(): void {
		this.titleEl.setText("Importar projecto de outro programa");
		const e = this.contentEl;
		e.empty();
		e.createDiv({ cls: "uq-nota", text: "Escolhe um ficheiro QDPX, exportado do NVivo, MAXQDA, ATLAS.ti, QualCoder ou UniQDA. Cria-se um projecto novo, numa pasta nova; os que já tens não se alteram." });
		const i = e.createEl("input", { type: "file" });
		i.setAttribute("accept", ".qdpx");
		i.style.display = "none";
		i.onchange = async () => {
			const f = i.files?.[0];
			if (f) this.ler(new Uint8Array(await f.arrayBuffer()));
		};
		e.createEl("button", { cls: "mod-cta", text: "Escolher ficheiro…" }).onclick = () => i.click();
	}

	ler(dados: Uint8Array): void {
		try {
			this.p = lerQdpx(dados);
		} catch (x) {
			return void new Notice(`UniQDA: ${(x as Error).message}.`, 12000);
		}
		[this.nome, this.separar, this.minha] = [this.p.nome, this.p.separar, this.p.autor];
		this.desenhar();
	}

	private desenhar(): void {
		const [p, e] = [this.p!, this.contentEl];
		e.empty();
		const n = p.fontes.reduce((s, f) => s + f.passagens.length, 0);
		e.createDiv({ cls: "uq-an-titulo uq-tr-resumo", text: `${conteudo(p.fontes.length, null, n, p.notas.length)}${p.origem ? `, vindos de ${p.origem}` : ""}` });
		if (p.avisos.length) e.createDiv({ cls: "uq-aviso", text: `Fica de fora, porque o UniQDA ainda não o trata: ${p.avisos.join("; ")}.` });
		const campo = (rot: string) => {
			const l = e.createDiv({ cls: "uq-an-linha" });
			l.createSpan({ cls: "uq-an-rot", text: rot });
			return l;
		};
		const texto = (rot: string, v: string, muda: (x: string) => void) => {
			const i = campo(rot).createEl("input", { type: "text" });
			i.value = v;
			i.onchange = () => muda(i.value.trim());
		};
		texto("Nome", this.nome, (x) => (this.nome = x));
		texto("Dentro da pasta", this.onde, (x) => (this.onde = x.replace(/^\/+|\/+$/g, "")));
		const s = campo("A minha codificação").createEl("select", { cls: "uq-tr-minha" });
		for (const u of p.utilizadores) s.createEl("option", { value: u.guid, text: `${u.nome} (${conta(u.passagens, "passagem", "passagens")})` });
		s.createEl("option", { value: "\u0001", text: "nenhuma: começo do zero" });
		s.value = this.minha || "\u0001";
		s.onchange = () => (this.minha = s.value === "\u0001" ? "" : s.value);
		if (p.utilizadores.length > 1) e.createDiv({ cls: "uq-nota", text: "As outras entram como propostas: vês o acordo e decides na «Revisão»." });
		if (p.codes) {
			const l = e.createEl("label", { cls: "uq-imp-barra" });
			const i = l.createEl("input", { type: "checkbox", cls: "uq-tr-separar" });
			i.checked = this.separar;
			i.onchange = () => (this.separar = i.checked);
			l.createSpan({ text: "Cada categoria de topo é um livro de códigos à parte" });
		}
		const erro = e.createDiv({ cls: "uq-erro" });
		const r = e.createDiv({ cls: "uq-imp-barra uq-imp-rodape" });
		r.createEl("button", { text: "Cancelar" }).onclick = () => this.close();
		const b = r.createEl("button", { cls: "mod-cta uq-tr-criar", text: "Criar projecto" });
		b.onclick = async () => {
			b.disabled = true;
			try {
				const nome = this.nome || "Projecto importado";
				const pasta = junta(this.onde, paraPasta(nome));
				const x = criarProjecto(p, { pasta, nome, separar: this.separar, minha: this.minha });
				await criar(this.host, pasta, x.ficheiros);
				this.close();
				new Notice(`Projecto criado em «${pasta}»: ${conteudo(x.documentos, x.codigos, x.passagens, x.memorandos)}.`, 9000);
			} catch (x) {
				erro.setText(`Não foi possível criar o projecto: ${(x as Error).message}.`);
				b.disabled = false;
			}
		};
	}
}

export class Ajuda extends Modal {
	constructor(private host: HostTroca & Plugin) {
		super(host.app);
	}
	onOpen(): void {
		this.modalEl?.classList.add("uq-ajuda");
		void MarkdownRenderer.render(this.app, GUIA, this.contentEl, "", this.host);
	}
}

export class Definicoes extends PluginSettingTab {
	constructor(app: App, private host: HostTroca & Plugin) {
		super(app, host);
	}

	display(): void {
		const e = this.containerEl;
		e.empty();
		const h = this.host;
		new Setting(e).setName("Projecto activo").setDesc("O que se abre nas vistas UniQDA e Codificar.").addDropdown((d) => {
			for (const p of h.projectos()) d.addOption(p, p);
			d.setValue(h.definicoes.activo).onChange((v) => void h.abrirProjecto(v));
		});
		new Setting(e).setName("Modelos de linguagem").setHeading();
		e.createDiv({ cls: "setting-item-description", text: "Só no computador, pelos programas de linha de comandos e com as tuas contas. Vazio usa o modelo recomendado. Nada se envia sem carregares em «Enviar»." });
		for (const m of MODELOS) {
			new Setting(e).setName(m.nome).addText((t) =>
				t.setPlaceholder(m.modelo).setValue(h.definicoes.modelos?.[m.id] ?? "").onChange(async (v) => {
					const novos = { ...h.definicoes.modelos };
					if (v.trim()) novos[m.id] = v.trim();
					else delete novos[m.id];
					h.definicoes.modelos = novos;
					await h.saveData(h.definicoes);
				}),
			);
		}
		new Setting(e).setName("Projectos").setHeading();
		new Setting(e).setName("Trocar com outros programas").setDesc("NVivo, MAXQDA, ATLAS.ti e QualCoder, pelo padrão REFI-QDA.").addButton((b) => b.setButtonText("Importar…").onClick(() => new ImportarProjecto(h).open())).addButton((b) => b.setButtonText("Exportar…").onClick(() => void abrirExportar(h)));
		new Setting(e).setName("Projecto de exemplo").setDesc("Duas entrevistas inventadas, já codificadas, para experimentar sem risco.").addButton((b) => b.setButtonText("Criar").onClick(() => void criarExemplo(h)));
		new Setting(e).setName("Ajuda").addButton((b) => b.setButtonText("Abrir o guia").onClick(() => new Ajuda(h).open()));
	}
}
