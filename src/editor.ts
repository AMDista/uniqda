import { App, Modal, Notice } from "obsidian";
import {
	CampoForm,
	Codigo,
	escreverProjecto,
	junta,
	lerLivro,
	lerProjectoForm,
	livroModelo,
	norm,
	PAPEIS_POR_TIPO,
	Problema,
	Projeto,
	ProjectoForm,
	substituirTabelaLivro,
	TIPOS,
	Tipo,
	usoDosCodigos,
	usoNasCodificacoes,
	verificarProjecto,
} from "./nucleo";
import { MODELO_CODIGOS, MODELO_DADOS, MODELO_PROJECTO, MODELO_PROJECTO_DOCS } from "./modelos";

/** O que o editor precisa do plugin: ler e escrever ficheiros do vault. */
export interface Anfitriao {
	app: App;
	lerFicheiro(caminho: string): Promise<string | null>;
	/** Escreve (criando pastas e ficheiro) e guarda a versão anterior em `<ficheiro>.bak_ultimo`. */
	escreverFicheiro(caminho: string, texto: string): Promise<void>;
	listarLivros(pasta: string): string[];
}

const TITULOS_TIPO: Record<Tipo, string> = {
	texto: "texto",
	numero: "número",
	data: "data",
	codigo: "código (livro)",
	enum: "lista fixa",
	ligacao: "ligação a fonte",
	relacao: "relação entre casos",
};

const AJUDA_PAPEL: Record<string, string> = {
	codigo: "filtro em árvore",
	tempo: "eixo temporal",
	peso: "o que se soma",
	caso: "unidade a que pertence",
	relacao: "liga casos",
	fonte: "fontes que abrem ao lado",
	texto: "conteúdo citado",
	atributo: "só aparece na ficha",
	id: "identificador único da unidade",
};

function entrada(pai: HTMLElement, rotulo: string, valor: string, aoMudar: (v: string) => void, opcoes: { largura?: string; ajuda?: string; lista?: string[] } = {}): HTMLInputElement {
	const caixa = pai.createDiv({ cls: "uq-ed-campo" });
	caixa.createEl("label", { text: rotulo });
	const i = caixa.createEl("input", { type: "text" });
	i.value = valor;
	if (opcoes.largura) i.style.width = opcoes.largura;
	if (opcoes.ajuda) i.setAttribute("title", opcoes.ajuda);
	if (opcoes.lista) {
		const id = "uq-dl-" + norm(rotulo) + Math.random().toString(36).slice(2, 6);
		i.setAttribute("list", id);
		const dl = caixa.createEl("datalist");
		dl.setAttribute("id", id);
		for (const o of opcoes.lista) dl.createEl("option", { value: o });
	}
	i.oninput = () => aoMudar(i.value);
	return i;
}

function caixaMarca(pai: HTMLElement, rotulo: string, valor: boolean, aoMudar: (v: boolean) => void): void {
	const l = pai.createEl("label", { cls: "uq-ed-marca" });
	const c = l.createEl("input", { type: "checkbox" });
	c.checked = valor;
	c.onchange = () => aoMudar(c.checked);
	l.createSpan({ text: " " + rotulo });
}

function seleccao(pai: HTMLElement, rotulo: string, opcoes: [string, string][], valor: string, aoMudar: (v: string) => void): HTMLSelectElement {
	const caixa = pai.createDiv({ cls: "uq-ed-campo" });
	caixa.createEl("label", { text: rotulo });
	const s = caixa.createEl("select");
	for (const [v, t] of opcoes) s.createEl("option", { value: v, text: t });
	s.value = valor;
	s.onchange = () => aoMudar(s.value);
	return s;
}

type Sub = "esquema" | "livros";

/**
 * Editor de projecto: o esquema (`_projecto.md`) e os livros de códigos (`_codigos/*.md`). Escreve
 * nos mesmos ficheiros Markdown que o resto do UniQDA lê, que continuam a ser a fonte de verdade.
 */
export class EditorProjecto {
	private sub: Sub = "esquema";
	private textoOriginal = "";
	private form: ProjectoForm | null = null;
	private livroActual = "";
	private mensagens: string[] = [];

	constructor(private el: HTMLElement, private host: Anfitriao, private pasta: string, private proj: Projeto | null, private aoGuardar: () => Promise<void>) {}

	async abrir(): Promise<void> {
		this.textoOriginal = (await this.host.lerFicheiro(junta(this.pasta, "_projecto.md"))) ?? "";
		this.form = lerProjectoForm(this.textoOriginal);
		this.desenhar();
	}

	private desenhar(): void {
		const e = this.el;
		e.empty();
		const barra = e.createDiv({ cls: "uq-abas" });
		for (const [id, rot] of [["esquema", "Esquema do projecto"], ["livros", "Livros de códigos"]] as [Sub, string][]) {
			barra.createEl("button", { text: rot, cls: "uq-aba" + (this.sub === id ? " uq-aba-activa" : "") }).onclick = () => {
				this.sub = id;
				this.mensagens = [];
				this.desenhar();
			};
		}
		if (this.sub === "esquema") this.desenharEsquema(e);
		else void this.desenharLivros(e);
	}

	// ---------- esquema ----------

	private problemasForm(): Problema[] {
		if (!this.form) return [];
		return verificarProjecto(escreverProjecto(this.textoOriginal, this.form));
	}

	private desenharEsquema(e: HTMLElement): void {
		const f = this.form!;
		const geral = e.createDiv({ cls: "uq-ed-bloco" });
		geral.createEl("h4", { text: "Projecto" });
		const g = geral.createDiv({ cls: "uq-ed-grelha" });
		entrada(g, "Nome", f.nome, (v) => ((f.nome = v), this.verificar()), { largura: "100%" });
		entrada(g, "Pasta das tabelas (relativa ao projecto)", f.dados, (v) => ((f.dados = v), this.verificar()), { ajuda: "Por exemplo: dados, ou ../Outra pasta" });
		entrada(g, "Ficheiros (expressão regular, opcional)", f.ficheiros, (v) => ((f.ficheiros = v), this.verificar()), { ajuda: "Filtra pelo nome do ficheiro sem .md. Ex.: ^[A-Z0-9]+$" });
		seleccao(g, "Resolução do tempo", [["ano", "ano"], ["decada", "década"], ["seculo", "século"]], f.tempo_resolucao, (v) => (f.tempo_resolucao = v as ProjectoForm["tempo_resolucao"]));
		caixaMarca(g, "Ler também as subpastas", f.recursivo, (v) => (f.recursivo = v));
		const dd = geral.createDiv({ cls: "uq-ed-campo" });
		dd.createEl("label", { text: "Descrição (objecto, corpus, pergunta)" });
		const ta = dd.createEl("textarea");
		ta.value = f.descricao;
		ta.rows = 2;
		ta.oninput = () => (f.descricao = ta.value);

		const campos = e.createDiv({ cls: "uq-ed-bloco" });
		campos.createEl("h4", { text: `Campos (${f.campos.length})` });
		campos.createDiv({ cls: "uq-nota", text: "Cada campo é uma coluna das tabelas. O papel diz às vistas o que fazer com ela." });
		f.campos.forEach((c, i) => this.cartaoCampo(campos, f, c, i));
		campos.createEl("button", { text: "+ Adicionar campo" }).onclick = () => {
			f.campos.push({ id: "", nome: "", tipo: "texto", papel: "texto", livro: "", valores: "", multiplo: false, obrigatorio: false, alias: "", colunas: "", min: "", max: "", ramos: "" });
			this.desenhar();
		};

		const rodape = e.createDiv({ cls: "uq-ed-rodape" });
		this.elProblemas = rodape.createDiv({ cls: "uq-ed-problemas" });
		const guardar = rodape.createEl("button", { text: "Guardar esquema", cls: "mod-cta" });
		this.botaoGuardar = guardar;
		guardar.onclick = () => void this.guardarEsquema();
		rodape.createEl("button", { text: "Repor do ficheiro" }).onclick = () => void this.abrir();
		this.verificar();
	}

	private elProblemas: HTMLElement | null = null;
	private botaoGuardar: HTMLButtonElement | null = null;

	private verificar(): void {
		if (!this.elProblemas) return;
		const ps = this.problemasForm();
		const erros = ps.filter((p) => p.gravidade === "erro");
		this.elProblemas.empty();
		for (const p of ps) this.elProblemas.createDiv({ cls: p.gravidade === "erro" ? "uq-erro" : "uq-aviso", text: (p.gravidade === "erro" ? "● " : "○ ") + (p.campo ? `[${p.campo}] ` : "") + p.mensagem });
		for (const m of this.mensagens) this.elProblemas.createDiv({ cls: "uq-nota", text: m });
		if (!ps.length && !this.mensagens.length) this.elProblemas.createDiv({ cls: "uq-nota", text: "O esquema é válido." });
		if (this.botaoGuardar) this.botaoGuardar.disabled = erros.length > 0;
	}

	private cartaoCampo(pai: HTMLElement, f: ProjectoForm, c: CampoForm, i: number): void {
		const cartao = pai.createDiv({ cls: "uq-ed-cartao" });
		const cab = cartao.createDiv({ cls: "uq-ed-cartao-cab" });
		cab.createSpan({ cls: "uq-ed-titulo", text: c.id || "(novo campo)" });
		const acc = cab.createSpan({ cls: "uq-ed-acc" });
		acc.createEl("button", { text: "↑" }).onclick = () => {
			if (i > 0) [f.campos[i - 1], f.campos[i]] = [f.campos[i], f.campos[i - 1]];
			this.desenhar();
		};
		acc.createEl("button", { text: "↓" }).onclick = () => {
			if (i < f.campos.length - 1) [f.campos[i + 1], f.campos[i]] = [f.campos[i], f.campos[i + 1]];
			this.desenhar();
		};
		acc.createEl("button", { text: "Remover" }).onclick = () => {
			f.campos.splice(i, 1);
			this.desenhar();
		};
		const g = cartao.createDiv({ cls: "uq-ed-grelha" });
		entrada(g, "Id (minúsculas, sem espaços)", c.id, (v) => {
			c.id = v;
			this.verificar();
		});
		entrada(g, "Nome (cabeçalho da coluna)", c.nome, (v) => {
			c.nome = v;
			this.verificar();
		});
		seleccao(g, "Tipo", TIPOS.map((t) => [t, TITULOS_TIPO[t]] as [string, string]), c.tipo, (v) => {
			c.tipo = v as Tipo;
			if (!PAPEIS_POR_TIPO[c.tipo].includes(c.papel)) c.papel = PAPEIS_POR_TIPO[c.tipo][0];
			this.desenhar();
		});
		seleccao(g, "Papel", PAPEIS_POR_TIPO[c.tipo].map((p) => [p, `${p} · ${AJUDA_PAPEL[p]}`] as [string, string]), c.papel, (v) => {
			c.papel = v as CampoForm["papel"];
			this.verificar();
		});
		if (c.tipo === "codigo") {
			entrada(g, "Livro de códigos (ficheiro em _codigos)", c.livro, (v) => {
				c.livro = v.trim();
				this.verificar();
			}, { lista: this.host.listarLivros(this.pasta) });
		}
		if (c.tipo === "enum") {
			entrada(g, "Valores admitidos (separados por vírgulas)", c.valores, (v) => {
				c.valores = v;
				this.verificar();
			});
		}
		entrada(g, "Cabeçalhos alternativos (alias)", c.alias, (v) => (c.alias = v));
		if (c.tipo === "codigo") entrada(g, "Colunas em sequência (geral → específico)", c.colunas, (v) => (c.colunas = v), { ajuda: "Ex.: Tipo, Subtipo. Vale o último preenchido." });
		if (c.tipo === "codigo") {
			entrada(g, "Mínimo de códigos", c.min, (v) => {
				c.min = v;
				this.verificar();
			}, { largura: "6em", ajuda: "Vazio = sem mínimo." });
			entrada(g, "Máximo de códigos", c.max, (v) => {
				c.max = v;
				this.verificar();
			}, { largura: "6em", ajuda: "Vazio = sem máximo. 1 = um só código." });
			entrada(g, "Limites por ramo", c.ramos, (v) => {
				c.ramos = v;
				this.verificar();
			}, { ajuda: "Ex.: A: 1-1, B: 0-3 (código de topo: mínimo-máximo)." });
		}
		const marcas = cartao.createDiv({ cls: "uq-ed-marcas" });
		caixaMarca(marcas, "Obrigatório", c.obrigatorio, (v) => (c.obrigatorio = v));
		if (c.tipo === "codigo" || c.tipo === "enum") caixaMarca(marcas, "Vários valores (separados por ;)", c.multiplo, (v) => (c.multiplo = v));
	}

	private async guardarEsquema(): Promise<void> {
		const f = this.form!;
		const texto = escreverProjecto(this.textoOriginal, f);
		if (verificarProjecto(texto).some((p) => p.gravidade === "erro")) return this.verificar();
		await this.host.escreverFicheiro(junta(this.pasta, "_projecto.md"), texto);
		const criados: string[] = [];
		for (const c of f.campos) {
			if (c.tipo !== "codigo" || !c.livro.trim()) continue;
			const caminho = junta(this.pasta, `_codigos/${c.livro.trim()}.md`);
			if ((await this.host.lerFicheiro(caminho)) === null) {
				await this.host.escreverFicheiro(caminho, livroModelo(c.livro.trim()));
				criados.push(c.livro.trim());
			}
		}
		new Notice("UniQDA: esquema guardado" + (criados.length ? `; criados os livros ${criados.join(", ")}` : ""));
		await this.aoGuardar();
	}

	// ---------- livros de códigos ----------

	private async desenharLivros(e: HTMLElement): Promise<void> {
		const usados = new Set<string>();
		for (const c of this.form?.campos ?? []) if (c.tipo === "codigo" && c.livro) usados.add(c.livro);
		for (const l of this.host.listarLivros(this.pasta)) usados.add(l);
		const livros = [...usados].sort((a, b) => a.localeCompare(b, "pt"));
		if (!livros.length) {
			e.createDiv({ cls: "uq-nota", text: "Nenhum campo do projecto usa um livro de códigos. Acrescenta um campo do tipo «código» no esquema." });
			return;
		}
		if (!livros.includes(this.livroActual)) this.livroActual = livros[0];
		const topo = e.createDiv({ cls: "uq-ed-grelha" });
		seleccao(topo, "Livro", livros.map((l) => [l, l] as [string, string]), this.livroActual, (v) => {
			this.livroActual = v;
			this.mensagens = [];
			this.desenhar();
		});

		const caminho = junta(this.pasta, `_codigos/${this.livroActual}.md`);
		let texto = await this.host.lerFicheiro(caminho);
		if (texto === null) {
			e.createDiv({ cls: "uq-nota", text: `O ficheiro _codigos/${this.livroActual}.md ainda não existe; é criado ao guardar.` });
			texto = livroModelo(this.livroActual);
		}
		const lixo: Problema[] = [];
		const livro = lerLivro(this.livroActual, texto, caminho, lixo);
		const linhas = livro.ordem.map((c) => ({ ...livro.codigos.get(c)!, orig: c }));
		const uso = this.proj ? usoDosCodigos(this.proj, this.livroActual) : new Map<string, number>();
		if (this.proj) for (const [c, n] of usoNasCodificacoes(this.proj, this.livroActual)) uso.set(c, (uso.get(c) ?? 0) + n);

		e.createDiv({ cls: "uq-nota", text: "Escreve a descrição operacional antes de codificar: o que o código inclui, o que exclui e um exemplo. Um código só se renomeia ou apaga se nenhum registo o usar." });
		const tab = e.createEl("table", { cls: "uq-tab uq-ed-livro" });
		const cab = tab.createEl("thead").createEl("tr");
		for (const h of ["Código", "Nome", "Pai", "Descrição", "Em uso", ""]) cab.createEl("th", { text: h });
		const corpo = tab.createEl("tbody");
		type Linha = Codigo & { orig: string };
		const estado: Linha[] = linhas;
		const refazPais = (): string[] => estado.map((l) => l.codigo).filter((x) => x);

		const desenhaLinha = (l: Linha) => {
			const tr = corpo.createEl("tr");
			const td = () => tr.createEl("td");
			const campo = (v: string, aoMudar: (x: string) => void, largura: string): HTMLInputElement => {
				const i = td().createEl("input", { type: "text" });
				i.value = v;
				i.style.width = largura;
				i.oninput = () => aoMudar(i.value);
				return i;
			};
			campo(l.codigo, (v) => (l.codigo = v.trim()), "6em");
			campo(l.nome, (v) => (l.nome = v), "14em");
			const sp = td().createEl("select");
			const popula = () => {
				sp.empty();
				sp.createEl("option", { value: "", text: "—" });
				for (const x of refazPais()) if (x !== l.codigo) sp.createEl("option", { value: x, text: x });
				sp.value = l.pai;
			};
			popula();
			sp.onfocus = popula;
			sp.onchange = () => (l.pai = sp.value);
			campo(l.descricao, (v) => (l.descricao = v), "28em");
			const n = l.orig ? uso.get(l.orig) ?? 0 : 0;
			td().setText(l.orig ? String(n) : "novo");
			td().createEl("button", { text: "Remover" }).onclick = () => {
				estado.splice(estado.indexOf(l), 1);
				tr.remove();
			};
		};
		for (const l of estado) desenhaLinha(l);

		const rodape = e.createDiv({ cls: "uq-ed-rodape" });
		rodape.createEl("button", { text: "+ Adicionar código" }).onclick = () => {
			const l: Linha = { codigo: "", nome: "", pai: "", descricao: "", orig: "" };
			estado.push(l);
			desenhaLinha(l);
		};
		const msg = rodape.createDiv({ cls: "uq-ed-problemas" });
		const guardar = rodape.createEl("button", { text: "Guardar livro", cls: "mod-cta" });
		guardar.onclick = async () => {
			msg.empty();
			const erros = this.validarLivro(estado, uso);
			if (erros.length) {
				for (const m of erros) msg.createDiv({ cls: "uq-erro", text: "● " + m });
				return;
			}
			// um código renomeado leva os filhos consigo
			const renomes = new Map(estado.filter((l) => l.orig && l.orig !== l.codigo).map((l) => [l.orig, l.codigo] as [string, string]));
			const finais: Codigo[] = estado.map((l) => ({ codigo: l.codigo, nome: l.nome, pai: renomes.get(l.pai) ?? l.pai, descricao: l.descricao, cor: l.cor, extra: l.extra }));
			const novo = substituirTabelaLivro(texto!, finais);
			const p2: Problema[] = [];
			lerLivro(this.livroActual, novo, caminho, p2);
			if (p2.length) {
				for (const p of p2) msg.createDiv({ cls: "uq-erro", text: "● " + p.mensagem });
				return;
			}
			await this.host.escreverFicheiro(caminho, novo);
			new Notice(`UniQDA: livro «${this.livroActual}» guardado (${finais.length} códigos)`);
			await this.aoGuardar();
		};
		rodape.createEl("button", { text: "Repor do ficheiro" }).onclick = () => this.desenhar();
	}

	private validarLivro(linhas: (Codigo & { orig: string })[], uso: Map<string, number>): string[] {
		const erros: string[] = [];
		const vistos = new Set<string>();
		for (const l of linhas) {
			if (!l.codigo) {
				erros.push("Há um código sem identificador.");
				continue;
			}
			if (/[|;]/.test(l.codigo)) erros.push(`O código «${l.codigo}» não pode ter | nem ;.`);
			if (vistos.has(l.codigo)) erros.push(`O código «${l.codigo}» está repetido.`);
			vistos.add(l.codigo);
			if (l.orig && l.orig !== l.codigo && (uso.get(l.orig) ?? 0) > 0) erros.push(`«${l.orig}» está em uso em ${uso.get(l.orig)} sítios (tabelas e codificações) e não pode ser renomeado aqui.`);
		}
		const actuais = new Set(linhas.map((l) => l.orig).filter((x) => x));
		if (this.proj) {
			for (const [c, n] of uso) {
				if (n > 0 && !linhas.some((l) => l.orig === c)) erros.push(`«${c}» está em uso em ${n} sítios (tabelas e codificações) e não pode ser removido.`);
			}
		}
		void actuais;
		return erros;
	}
}

/** Pede o nome e a pasta de um projecto novo e cria os ficheiros a partir dos modelos. */
export class NovoProjectoModal extends Modal {
	private nome = "";
	private pasta: string;

	constructor(app: App, private host: Anfitriao, pastaPorOmissao: string, private aoCriar: (pasta: string) => Promise<void>) {
		super(app);
		this.pasta = pastaPorOmissao;
	}

	onOpen(): void {
		const c = this.contentEl;
		c.empty();
		c.createEl("h3", { text: "Novo projecto UniQDA" });
		entrada(c, "Nome do projecto", "", (v) => (this.nome = v), { largura: "100%" });
		entrada(c, "Pasta onde criar (relativa ao vault; vazio é a raiz)", this.pasta, (v) => (this.pasta = v.replace(/^\/+|\/+$/g, "")), { largura: "100%" });
		let docs = true;
		seleccao(c, "O que vais codificar", [["docs", "Notas do vault (transcrições, diários, artigos)"], ["tabelas", "Unidades já cortadas em tabelas"]], "docs", (v) => (docs = v === "docs"));
		c.createDiv({ cls: "uq-nota", text: "Com notas, escolhes depois quais, em «Codificar», e crias os códigos à medida que lês. Com tabelas, cria a pasta do projecto com _projecto.md, _codigos/temas.md e dados/exemplo.md, que depois defines no editor." });
		const erro = c.createDiv({ cls: "uq-erro" });
		c.createEl("button", { text: "Criar projecto", cls: "mod-cta" }).onclick = async () => {
			const nome = this.nome.trim();
			if (!nome) return erro.setText("Falta o nome.");
			const pasta = junta(this.pasta, nome.replace(/[\\/:*?"<>|]/g, "-"));
			if ((await this.host.lerFicheiro(junta(pasta, "_projecto.md"))) !== null) return erro.setText("Já existe um projecto nessa pasta.");
			if (docs) {
				await this.host.escreverFicheiro(junta(pasta, "_codigos/codigos.md"), livroModelo("codigos"));
				await this.host.escreverFicheiro(junta(pasta, "_projecto.md"), MODELO_PROJECTO_DOCS(nome));
			} else {
				await this.host.escreverFicheiro(junta(pasta, "_projecto.md"), MODELO_PROJECTO(nome));
				await this.host.escreverFicheiro(junta(pasta, "_codigos/temas.md"), MODELO_CODIGOS);
				await this.host.escreverFicheiro(junta(pasta, "dados/exemplo.md"), MODELO_DADOS);
			}
			this.close();
			await this.aoCriar(pasta);
		};
	}
}
