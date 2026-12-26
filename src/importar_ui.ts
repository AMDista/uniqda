// Janela «Importar códigos»: escolher a origem, rever a árvore, escolher o livro e confirmar.

import { App, FuzzySuggestModal, Modal, Notice } from "obsidian";
import { Codigo, Ficheiros, norm, Projeto } from "./nucleo";
import { CodigoLido, comparar, ESQUEMA_MODELO, Fonte, lerOrigem, lerRegras, lerRespostaModelo, pedidoAoModelo, Regra, regrasPara, semRegras, sugerirLivro, textoRegras } from "./importar_codigos";
import { Escolha, Plano, planearImportacao } from "./gerir_codigos";
import type { Modelo } from "./modelo";

export interface HostImportar {
	app: App;
	ficheiros(): Ficheiros;
	lerFicheiro(caminho: string): Promise<string | null>;
	/** Vazio quando não há modelos disponíveis (telemóvel). */
	modelos(): Modelo[];
	correrModelo(m: Modelo, pedido: string, esquema: object, sinal: AbortSignal): Promise<string>;
}

interface Linha {
	c: CodigoLido;
	/** Identificador com que veio da origem. */
	orig: string;
	sim: boolean;
}

interface Bloco {
	f: Fonte;
	sim: boolean;
	aberto: boolean;
	/** Livro de destino; «» = livro novo. */
	livro: string;
	novoNome: string;
	linhas: Linha[];
}

const NOVO = "\u0001novo";

export class ImportarCodigos extends Modal {
	private texto = "";
	private nome = "";
	private blocos: Bloco[] = [];
	private regras: Regra[] = [];
	private comRegras = true;
	private outras = false;
	private corre: AbortController | null = null;

	constructor(private host: HostImportar, private proj: Projeto, private aplicar: (p: Plano) => Promise<void>) {
		super(host.app);
	}

	onOpen(): void {
		this.modalEl?.classList.add("uq-imp-modal");
		this.titleEl.setText("Importar códigos");
		this.desenharOrigem();
	}

	onClose(): void {
		this.corre?.abort();
	}

	// ---------- 1. origem ----------

	private desenharOrigem(): void {
		const e = this.contentEl;
		e.empty();
		e.createDiv({ cls: "uq-nota", text: "De onde vêm os códigos? Lêem-se tabelas, listas e títulos de uma nota, folhas CSV e livros QDC exportados do NVivo, MAXQDA ou ATLAS.ti." });
		const b = e.createDiv({ cls: "uq-imp-barra" });
		b.createEl("button", { cls: "mod-cta", text: "Nota do vault…" }).onclick = () => {
			const notas = this.app.vault.getMarkdownFiles().map((f) => f.path).sort((x, y) => Number(/protocolo|codigo/i.test(y)) - Number(/protocolo|codigo/i.test(x)) || x.localeCompare(y, "pt"));
			new Escolher(this.app, notas, "Nota com o protocolo ou a lista de códigos…", async (c) => this.ler(c, (await this.host.lerFicheiro(c)) ?? "")).open();
		};
		const inp = e.createEl("input", { type: "file" });
		inp.setAttribute("accept", ".md,.txt,.csv,.tsv,.qdc");
		inp.style.display = "none";
		inp.onchange = async () => {
			const f = inp.files?.[0];
			if (f) this.ler(f.name, await f.text());
		};
		b.createEl("button", { text: "Ficheiro do computador…" }).onclick = () => inp.click();
		const ta = e.createEl("textarea", { cls: "uq-imp-texto" });
		ta.setAttribute("placeholder", "…ou cola aqui a tabela ou a lista");
		e.createEl("button", { text: "Ler o texto colado" }).onclick = () => {
			if (ta.value.trim()) this.ler("", ta.value);
		};
	}

	/** Lê uma origem e passa à pré-visualização. */
	ler(nome: string, texto: string): void {
		[this.nome, this.texto] = [nome, texto];
		this.regras = lerRegras(texto);
		try {
			this.blocos = lerOrigem(nome, texto).map((f) => this.bloco(f));
		} catch (x) {
			return void new Notice(`UniQDA: não foi possível ler ${nome || "o texto"}: ${(x as Error).message}.`, 10000);
		}
		this.desenhar();
	}

	private bloco(f: Fonte): Bloco {
		const livros = [...this.proj.livros.keys()];
		const sug = sugerirLivro(this.proj, f);
		// um projecto acabado de criar tem um livro vazio à espera
		const vazios = livros.filter((l) => !this.proj.livros.get(l)!.ordem.length);
		const livro = sug ?? (vazios.length === 1 && livros.length === 1 ? vazios[0] : NOVO);
		const b: Bloco = { f, sim: f.sugerida, aberto: false, livro, novoNome: f.titulo, linhas: f.codigos.map((c) => ({ c: { ...c }, orig: c.codigo, sim: true })) };
		this.marcar(b);
		return b;
	}

	/** Marca os códigos novos; os que já existem com outro nome ficam por decisão do investigador. */
	private marcar(b: Bloco): void {
		const { itens } = comparar(this.proj.livros.get(b.livro) ?? null, b.linhas.map((l) => l.c));
		itens.forEach((x, i) => (b.linhas[i].sim = x.estado === "novo" && !x.lido.aviso));
	}

	// ---------- 2. pré-visualização ----------

	private desenhar(): void {
		const e = this.contentEl;
		const rolo = e.querySelector(".uq-imp-lista")?.scrollTop ?? 0;
		e.empty();
		const topo = e.createDiv({ cls: "uq-imp-barra" });
		topo.createEl("button", { text: "◀ Outra origem" }).onclick = () => this.desenharOrigem();
		topo.createSpan({ cls: "uq-nota", text: `${this.nome || "texto colado"} · ${this.texto.length.toLocaleString("pt-PT")} caracteres` });
		const lista = e.createDiv({ cls: "uq-imp-lista" });
		const [sug, resto] = [this.blocos.filter((b) => b.f.sugerida), this.blocos.filter((b) => !b.f.sugerida)];
		if (!sug.length) lista.createDiv({ cls: "uq-nota", text: resto.length ? "Não encontrei nenhuma tabela que seja claramente um livro de códigos. Vê os outros conjuntos ou usa um modelo." : "Não encontrei tabelas nem listas de códigos neste texto. Se o protocolo os descreve em prosa, usa um modelo." });
		for (const b of sug) this.desenharBloco(lista, b);
		if (resto.length) {
			const h = lista.createDiv({ cls: "uq-sec-cab", text: `${this.outras ? "▾" : "▸"} Outros conjuntos que não parecem livros de códigos (${resto.length})` });
			h.onclick = () => {
				this.outras = !this.outras;
				this.desenhar();
			};
			if (this.outras) for (const b of resto) this.desenharBloco(lista, b);
		}
		this.desenharModelo(e);
		this.desenharRodape(e);
		lista.scrollTop = rolo;
	}

	private desenharBloco(pai: HTMLElement, b: Bloco): void {
		const cx = pai.createDiv({ cls: "uq-imp-bloco" + (b.sim ? "" : " uq-imp-fora") });
		const h = cx.createDiv({ cls: "uq-imp-barra" });
		const ck = h.createEl("input", { type: "checkbox" });
		ck.checked = b.sim;
		ck.onchange = () => {
			b.sim = ck.checked;
			this.desenhar();
		};
		const t = h.createSpan({ cls: "uq-imp-titulo", text: `${b.aberto ? "▾" : "▸"} ${b.f.titulo}` });
		t.onclick = () => {
			b.aberto = !b.aberto;
			this.desenhar();
		};
		h.createSpan({ cls: "uq-n", text: `${b.f.origem} · ${b.linhas.length} códigos` });
		if (!b.sim && !b.aberto) return;
		const d = cx.createDiv({ cls: "uq-imp-barra" });
		d.createSpan({ text: "Para o livro" });
		const s = d.createEl("select", { cls: "uq-imp-livro" });
		for (const l of this.proj.livros.keys()) s.createEl("option", { value: l, text: this.proj.esquema.campos.find((c) => c.livro === l)?.nome ?? l });
		s.createEl("option", { value: NOVO, text: "+ livro novo" });
		s.value = b.livro;
		s.onchange = () => {
			b.livro = s.value;
			this.marcar(b);
			this.desenhar();
		};
		if (b.livro === NOVO) {
			const i = d.createEl("input", { type: "text", cls: "uq-imp-nome" });
			i.value = b.novoNome;
			i.setAttribute("title", "Nome do livro e do campo que se cria no projecto");
			i.onchange = () => (b.novoNome = i.value.trim());
		}
		const { itens, emFalta } = comparar(this.proj.livros.get(b.livro) ?? null, b.linhas.map((l) => l.c));
		const n = (x: string) => itens.filter((y) => y.estado === x).length;
		const dif = [n("novo") ? `${n("novo")} novos` : "", n("igual") ? `${n("igual")} já lá estão` : "", n("diferente") ? `${n("diferente")} diferentes` : "", n("repetido") ? `${n("repetido")} repetidos` : "", emFalta.length ? `${emFalta.length} do livro não vêm aqui (ficam como estão)` : ""].filter((x) => x);
		const res = cx.createDiv({ cls: "uq-nota", text: dif.join(" · ") });
		if (emFalta.length) res.setAttribute("title", emFalta.join(", "));
		if (b.f.ignoradas.length) cx.createDiv({ cls: "uq-nota", text: `Colunas que não se importam: ${b.f.ignoradas.join(", ")}` });
		if (!b.aberto) return;
		const nivel = (c: Codigo) => {
			let [k, x] = [0, c.pai];
			while (x && k < 9) [k, x] = [k + 1, b.linhas.find((l) => l.c.codigo === x)?.c.pai ?? ""];
			return k;
		};
		b.linhas.forEach((l, i) => {
			const x = itens[i];
			const r = cx.createDiv({ cls: "uq-imp-linha" + (l.sim ? "" : " uq-imp-fora") });
			r.style.paddingLeft = `${nivel(l.c) * 18}px`;
			const c = r.createEl("input", { type: "checkbox" });
			c.checked = l.sim;
			c.disabled = x.estado === "igual" || x.estado === "repetido";
			c.onchange = () => {
				l.sim = c.checked;
				// um subcódigo leva consigo os pais que ainda não existem
				for (let p = l.c.pai; l.sim && p; ) {
					const q = b.linhas.find((y) => y.c.codigo === p);
					if (!q || q.sim) break;
					if (!this.proj.livros.get(b.livro)?.codigos.has(p)) q.sim = true;
					p = q.c.pai;
				}
				this.desenhar();
			};
			const ic = r.createEl("input", { type: "text", cls: "uq-imp-cod" });
			ic.value = l.c.codigo;
			ic.onchange = () => {
				const v = ic.value.replace(/[|;]/g, "").trim();
				if (v) {
					for (const y of b.linhas) if (y.c.pai === l.c.codigo) y.c.pai = v;
					l.c.codigo = v;
				}
				this.desenhar();
			};
			const inn = r.createEl("input", { type: "text", cls: "uq-imp-nome" });
			inn.value = l.c.nome;
			inn.onchange = () => {
				l.c.nome = inn.value.trim();
				this.desenhar();
			};
			const est = r.createSpan({ cls: "uq-imp-estado uq-imp-" + x.estado, text: x.estado === "igual" ? "já existe" : x.estado });
			const obs = [l.c.aviso ? `⚠ ${l.c.aviso}` : "", ...x.muda].filter((y) => y);
			if (obs.length) r.createDiv({ cls: "uq-imp-obs" + (l.c.aviso ? " uq-erro" : ""), text: obs.join("; ") });
			if (l.c.descricao) r.createDiv({ cls: "uq-imp-obs", text: l.c.descricao });
			if (l.c.frase && !l.c.aviso) est.setAttribute("title", `No protocolo: «${l.c.frase}»`);
		});
	}

	// ---------- 3. modelo ----------

	private desenharModelo(e: HTMLElement): void {
		const ms = this.host.modelos();
		if (!ms.length) return;
		const cx = e.createDiv({ cls: "uq-imp-barra uq-imp-modelo" });
		if (this.corre) {
			cx.createSpan({ text: "O modelo está a ler o protocolo. Um texto longo pode demorar vários minutos." });
			cx.createEl("button", { text: "Cancelar" }).onclick = () => this.corre?.abort();
			return;
		}
		cx.createSpan({ text: "Protocolo em prosa? Ler com um modelo:" });
		for (const m of ms) {
			const b = cx.createEl("button", { text: m.nome });
			b.setAttribute("title", `Envia estes ${this.texto.length} caracteres para o ${m.nome} (${m.modelo}), pela tua conta. Nada se importa sem confirmares.`);
			b.onclick = () => void this.porModelo(m);
		}
		cx.createSpan({ cls: "uq-nota", text: `envia ${this.texto.length.toLocaleString("pt-PT")} caracteres pela tua conta` });
	}

	async porModelo(m: Modelo): Promise<void> {
		this.corre = new AbortController();
		this.desenhar();
		const texto = this.texto;
		try {
			const r = await this.host.correrModelo(m, pedidoAoModelo(texto), ESQUEMA_MODELO, this.corre.signal);
			const f = lerRespostaModelo(r, texto, m.nome);
			if (texto !== this.texto) return;
			for (const b of this.blocos) b.sim = false;
			const b = this.bloco(f);
			b.aberto = true;
			this.blocos.unshift(b);
			if (!f.codigos.length) new Notice(`O ${m.nome} não encontrou códigos neste texto.`);
		} catch (x) {
			new Notice(`UniQDA: ${(x as Error).message}.`, 12000);
		} finally {
			this.corre = null;
			this.desenhar();
		}
	}

	// ---------- 4. confirmar ----------

	private escolhas(): Escolha[] {
		const por = new Map<string, Escolha>();
		for (const b of this.blocos) {
			const cs = b.sim ? b.linhas.filter((l) => l.sim).map((l) => l.c) : [];
			if (!cs.length) continue;
			const nome = b.novoNome || "Códigos";
			const id = b.livro === NOVO ? norm(nome) || "codigos" : b.livro;
			const x = por.get(id) ?? { livro: id, campoNovo: b.livro === NOVO ? nome : undefined, codigos: [] };
			x.codigos.push(...cs);
			por.set(id, x);
		}
		return [...por.values()];
	}

	private propostasRegras(): Map<string, NonNullable<ReturnType<typeof regrasPara>>> {
		const out = new Map<string, NonNullable<ReturnType<typeof regrasPara>>>();
		for (const c of this.proj.esquema.campos) {
			if (c.tipo !== "codigo" || !semRegras(c)) continue;
			const r = regrasPara(this.regras, c, this.proj.livros.get(c.livro ?? ""));
			if (r) out.set(c.id, r);
		}
		return out;
	}

	private desenharRodape(e: HTMLElement): void {
		const regras = this.propostasRegras();
		if (regras.size) {
			const lab = e.createEl("label", { cls: "uq-imp-barra uq-imp-regras" });
			const c = lab.createEl("input", { type: "checkbox" });
			c.checked = this.comRegras;
			c.onchange = () => {
				this.comRegras = c.checked;
				this.desenhar();
			};
			lab.createSpan({ text: `Fixar também as regras do protocolo: ${[...regras].map(([k, r]) => `${this.proj.esquema.campos.find((x) => x.id === k)!.nome} (${textoRegras(r)})`).join(" · ")}` });
		}
		const es = this.escolhas();
		const n = es.reduce((s, x) => s + x.codigos.length, 0);
		const comR = this.comRegras && regras.size > 0;
		const erro = e.createDiv({ cls: "uq-erro" });
		const rod = e.createDiv({ cls: "uq-imp-barra uq-imp-rodape" });
		rod.createEl("button", { text: "Cancelar" }).onclick = () => this.close();
		const b = rod.createEl("button", { cls: "mod-cta uq-imp-ok", text: n ? `Importar ${n} ${n === 1 ? "código" : "códigos"}` : "Fixar as regras" });
		b.disabled = !n && !comR;
		b.onclick = async () => {
			b.disabled = true;
			try {
				const plano = await planearImportacao(this.host.ficheiros(), this.proj.pasta, es, comR ? regras : new Map());
				await this.aplicar(plano);
				this.close();
			} catch (x) {
				erro.setText(`Nada foi importado: ${(x as Error).message}`);
				b.disabled = false;
			}
		};
	}
}

export class Escolher extends FuzzySuggestModal<string> {
	constructor(app: App, private lista: string[], dica: string, private feito: (c: string) => void) {
		super(app);
		this.setPlaceholder(dica);
	}
	getItems(): string[] {
		return this.lista;
	}
	getItemText(c: string): string {
		return c;
	}
	onChooseItem(c: string): void {
		this.feito(c);
	}
}
