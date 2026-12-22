import { App, Notice, Plugin, TFile, WorkspaceLeaf } from "obsidian";
import { carregarProjeto, Ficheiros, junta, Projeto } from "./nucleo";
import type { Anfitriao } from "./editor";
import { TIPO_VISTA, VistaUniQda } from "./vista";

interface Definicoes {
	/** Pasta do projecto activo (a que contém `_projecto.md`). */
	activo: string;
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

export default class UniQdaPlugin extends Plugin implements Anfitriao {
	definicoes: Definicoes = { ...DEFEITO };

	async onload(): Promise<void> {
		this.definicoes = { ...DEFEITO, ...((await this.loadData()) as Partial<Definicoes> | null) };

		this.registerView(TIPO_VISTA, (leaf: WorkspaceLeaf) => new VistaUniQda(leaf, this));
		this.addRibbonIcon("microscope", "UniQDA", () => void this.abrirVista());
		this.addCommand({ id: "abrir-uniqda", name: "Abrir a vista UniQDA", callback: () => void this.abrirVista() });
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
		};
		this.registerEvent(this.app.vault.on("modify", aviso));
		this.registerEvent(this.app.vault.on("create", aviso));
		this.registerEvent(this.app.vault.on("delete", aviso));
		this.registerEvent(this.app.vault.on("rename", aviso));
	}

	onunload(): void {
		this.app.workspace.detachLeavesOfType(TIPO_VISTA);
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

	async definirActivo(pasta: string): Promise<void> {
		this.definicoes.activo = pasta;
		await this.saveData(this.definicoes);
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
