// Separadores de análise da vista UniQDA: Pesquisa (combinada), Palavras (frequência, contexto e codificação
// automática), Quadro (caso × tema, com resumos) e Memorandos.

import { Notice } from "obsidian";
import { Achado, Alcance, alargar, Celula, Condicao, Consulta, Corpus, chaveCod, descrever, emContexto, falantes, frequencias, paraCsv, paraTabelaMd, pesquisar, quadro, referencia, Relacao, RELACOES, Resultado, resultadosMd } from "./analise";
import { LigacaoMemo, Memo, Resumo } from "./memorandos";
import { caminhoDe, Projeto } from "./nucleo";
import { chaveCelula, Nivel, rotuloChave } from "./vistas";

export interface LinhaAuto {
	unidade: string;
	ini: number;
	fim: number;
}

export interface HostAnalise {
	exportar(nome: string, ext: "csv" | "md" | "png" | "svg", conteudo: string | ArrayBuffer): Promise<void>;
	abrirPassagem(unidade: string, ini: number, fim: number): Promise<void>;
	/** Codifica as passagens na codificação do investigador, com confirmação, e devolve as que entraram. */
	codificarVarias(linhas: LinhaAuto[], campo: string, codigo: string): Promise<LinhaAuto[]>;
	retirarVarias(linhas: LinhaAuto[], campo: string, codigo: string): Promise<void>;
	gravarResumo(r: Resumo): Promise<void>;
	abrirMemo(l: LigacaoMemo): Promise<void>;
	abrirNota(caminho: string): Promise<void>;
}

export interface EstadoAnalise {
	consulta: Consulta;
	limite: number;
	termo: string;
	quem: Set<string>;
	alcance: Alcance;
	codigoAuto: string;
	fora: Set<string>;
	ultima: { linhas: LinhaAuto[]; campo: string; codigo: string } | null;
	quadro: { campo: string; nivel: Nivel };
}

export const estadoInicial = (): EstadoAnalise => ({ consulta: { codigos: [], condicoes: [], texto: "", palavras: 50 }, limite: 200, termo: "", quem: new Set(), alcance: "frase", codigoAuto: "", fora: new Set(), ultima: null, quadro: { campo: "", nivel: "principal" } });

export interface Contexto {
	c: Corpus;
	/** Há um codificador escolhido em «Códigos de»? */
	comPassagens: boolean;
	host: HostAnalise;
	st: EstadoAnalise;
	redesenhar: () => void;
}

const nomeCod = (p: Projeto, k: string): string => {
	const [campo, cod] = k.split("\u0001");
	return rotuloChave(p, campo, cod);
};

const camposCod = (p: Projeto) => p.esquema.campos.filter((c) => c.tipo === "codigo" && c.livro && p.livros.has(c.livro));

/** Lista de todos os códigos, por campo, para acrescentar um. */
function escolherCodigo(pai: HTMLElement, p: Projeto, primeira: string, valor: string, aoEscolher: (k: string) => void): HTMLSelectElement {
	const s = pai.createEl("select", { cls: "uq-an-cod" });
	s.createEl("option", { value: "", text: primeira });
	for (const c of camposCod(p)) {
		const g = s.createEl("optgroup");
		g.label = c.nome;
		const l = p.livros.get(c.livro!)!;
		for (const k of l.ordem) g.createEl("option", { value: chaveCod(c.id, k), text: `${"\u00a0\u00a0".repeat(caminhoDe(l, k).split(":").length - 1)}${rotuloChave(p, c.id, k)}` });
	}
	s.value = valor;
	s.onchange = () => aoEscolher(s.value);
	return s;
}

function fichas(pai: HTMLElement, x: Contexto, lista: string[]): void {
	lista.forEach((k, i) => {
		if (i) pai.createSpan({ cls: "uq-nota", text: "ou" });
		const f = pai.createSpan({ cls: "uq-ficha", text: `${nomeCod(x.c.proj, k)} ×` });
		f.onclick = () => {
			lista.splice(i, 1);
			x.redesenhar();
		};
	});
	escolherCodigo(pai, x.c.proj, lista.length ? "+ ou…" : "qualquer código", "", (k) => {
		if (k && !lista.includes(k)) lista.push(k);
		x.redesenhar();
	});
}

export function botoesExportar(pai: HTMLElement, botoes: [string, () => Promise<void>][]): void {
	const b = pai.createDiv({ cls: "uq-an-exportar" });
	b.createSpan({ cls: "uq-nota", text: "Exportar:" });
	for (const [t, f] of botoes) {
		const x = b.createEl("button", { text: t });
		x.onclick = async () => {
			x.disabled = true;
			try {
				await f();
			} catch (e) {
				new Notice(`UniQDA: não foi possível exportar (${(e as Error).message}).`, 10000);
			} finally {
				x.disabled = false;
			}
		};
	}
}

// ---------- pesquisa combinada ----------

export function desenharPesquisa(e: HTMLElement, x: Contexto): void {
	const { c, st } = x;
	const q = st.consulta;
	const cx = e.createDiv({ cls: "uq-an-consulta" });
	const l1 = cx.createDiv({ cls: "uq-an-linha" });
	l1.createSpan({ cls: "uq-an-rot", text: "Passagens com" });
	fichas(l1, x, q.codigos);
	q.condicoes.forEach((k: Condicao, i) => {
		const l = cx.createDiv({ cls: "uq-an-linha" });
		const n = l.createEl("select");
		n.createEl("option", { value: "", text: "e" });
		n.createEl("option", { value: "nao", text: "e não" });
		n.value = k.nao ? "nao" : "";
		n.onchange = () => {
			k.nao = n.value === "nao";
			x.redesenhar();
		};
		const r = l.createEl("select", { cls: "uq-an-rel" });
		for (const [v, t] of RELACOES) r.createEl("option", { value: v, text: t });
		r.value = k.relacao;
		r.onchange = () => {
			k.relacao = r.value as Relacao;
			x.redesenhar();
		};
		if (k.relacao === "perto") {
			l.createSpan({ text: "(até" });
			const p = l.createEl("input", { type: "number", cls: "uq-an-num" });
			p.value = String(q.palavras);
			p.onchange = () => {
				q.palavras = Math.max(0, Number(p.value) || 0);
				x.redesenhar();
			};
			l.createSpan({ text: "palavras)" });
		}
		fichas(l, x, k.codigos);
		const t = l.createEl("button", { cls: "uq-qda-mini", text: "✕" });
		t.setAttr("title", "Tirar esta condição");
		t.onclick = () => {
			q.condicoes.splice(i, 1);
			x.redesenhar();
		};
	});
	const l2 = cx.createDiv({ cls: "uq-an-linha" });
	l2.createEl("button", { cls: "uq-an-mais", text: "+ condição" }).onclick = () => {
		q.condicoes.push({ nao: false, relacao: "sobreposto", codigos: [] });
		x.redesenhar();
	};
	const t = l2.createEl("input", { type: "search", placeholder: "e com o texto…" });
	t.value = q.texto;
	t.onchange = () => {
		q.texto = t.value;
		x.redesenhar();
	};
	if (q.codigos.length || q.condicoes.length || q.texto) l2.createEl("button", { text: "Limpar" }).onclick = () => {
		Object.assign(q, { codigos: [], condicoes: [], texto: "" });
		x.redesenhar();
	};
	if (!x.comPassagens) e.createDiv({ cls: "uq-aviso", text: "As tabelas de dados só têm códigos na unidade inteira. Para pesquisar passagens, escolhe um codificador em «Códigos de», no topo." });

	const rs = pesquisar(c, q);
	const titulo = descrever(c.proj, q);
	e.createDiv({ cls: "uq-an-titulo", text: `${rs.length} ${rs.length === 1 ? "passagem" : "passagens"} · ${new Set(rs.map((r) => r.caso)).size} casos` });
	e.createDiv({ cls: "uq-nota", text: titulo + (c.perdidas ? `. ${c.perdidas} passagens desligadas do texto ficam de fora.` : "") });
	if (!rs.length) return;
	botoesExportar(e, [
		["Markdown com citações", () => x.host.exportar("pesquisa", "md", resultadosMd(c.proj, c, titulo, rs))],
		["CSV", () => x.host.exportar("pesquisa", "csv", paraCsv(linhasResultados(c, rs)))],
	]);
	const tab = e.createEl("table", { cls: "uq-tab" });
	const h = tab.createEl("thead").createEl("tr");
	for (const n of ["Onde", "Passagem", "Códigos", "Comentário"]) h.createEl("th", { text: n });
	const corpo = tab.createEl("tbody");
	const regs = new Map(c.regs.map((r) => [r.id, r]));
	for (const r of rs.slice(0, st.limite)) {
		const tr = corpo.createEl("tr");
		tr.createEl("td", { cls: "uq-an-onde", text: referencia(c.proj, regs.get(r.unidade)!, c.textos.get(r.unidade) ?? "", r.ini) });
		tr.createEl("td", { cls: "uq-an-texto", text: r.inteira ? "(unidade inteira)" : r.texto.replace(/\*\*/g, "").replace(/ \/ /g, "\n") });
		const td = tr.createEl("td");
		for (const k of r.codigos) td.createSpan({ cls: "uq-chip", text: rotuloChave(c.proj, k.campo, k.codigo) });
		tr.createEl("td", { text: r.codigos.map((k) => k.motivo).filter((m) => m).join(" · ") });
		tr.onclick = () => void x.host.abrirPassagem(r.unidade, r.ini, r.fim);
	}
	if (rs.length > st.limite) e.createEl("button", { text: `Mostrar as restantes ${rs.length - st.limite}` }).onclick = () => {
		st.limite = Infinity;
		x.redesenhar();
	};
}

function linhasResultados(c: Corpus, rs: Resultado[]): Celula[][] {
	const regs = new Map(c.regs.map((r) => [r.id, r]));
	const campos = camposCod(c.proj);
	return [
		["Caso", "Unidade", "Referência", "Passagem", ...campos.map((f) => f.nome), "Comentário"],
		...rs.map((r) => [r.caso, r.unidade, referencia(c.proj, regs.get(r.unidade)!, c.textos.get(r.unidade) ?? "", r.ini), r.inteira ? "" : r.texto.replace(/\*\*/g, ""), ...campos.map((f) => r.codigos.filter((k) => k.campo === f.id).map((k) => k.codigo).join("; ")), r.codigos.map((k) => k.motivo).filter((m) => m).join(" · ")]),
	];
}

// ---------- palavras ----------

export function desenharPalavras(e: HTMLElement, x: Contexto): void {
	const { c, st } = x;
	const barra = e.createDiv({ cls: "uq-an-linha" });
	const inp = barra.createEl("input", { type: "search", cls: "uq-an-termo", placeholder: "Palavra ou expressão (ensai* apanha ensaio e ensaiar; «;» separa várias)" });
	inp.value = st.termo;
	inp.onchange = () => {
		st.termo = inp.value;
		st.fora.clear();
		x.redesenhar();
	};
	const fs = falantes(c.textos.values());
	if (fs.length > 1) {
		const l = e.createDiv({ cls: "uq-an-linha uq-an-falas" });
		l.createSpan({ cls: "uq-an-rot", text: "Só na fala de" });
		for (const [nome, n] of fs) {
			const lab = l.createEl("label");
			const ck = lab.createEl("input", { type: "checkbox" });
			ck.checked = st.quem.has(nome);
			lab.createSpan({ text: ` ${nome} (${n})` });
			ck.onchange = () => {
				if (ck.checked) st.quem.add(nome);
				else st.quem.delete(nome);
				x.redesenhar();
			};
		}
		l.createSpan({ cls: "uq-nota", text: st.quem.size ? "" : "sem escolha, conta o texto todo, perguntas incluídas" });
	}
	if (st.termo.trim()) return desenharContexto(e, x);
	const { palavras, total } = frequencias(c, st.quem);
	e.createDiv({ cls: "uq-an-titulo", text: `${total.toLocaleString("pt-PT")} palavras, ${palavras.length.toLocaleString("pt-PT")} diferentes` });
	e.createDiv({ cls: "uq-nota", text: "Sem artigos, preposições e outras palavras gramaticais, nem palavras com menos de três letras. As formas da mesma palavra (ensaio, ensaios) contam em separado. Clica numa palavra para a ver em contexto." });
	const linhas = (): Celula[][] => [["Palavra", "Ocorrências", "Unidades", "Por mil palavras"], ...palavras.map((p) => [p.palavra, p.n, p.unidades, Number(((1000 * p.n) / total).toFixed(2))])];
	botoesExportar(e, [
		["CSV", () => x.host.exportar("palavras", "csv", paraCsv(linhas()))],
		["Markdown", () => x.host.exportar("palavras", "md", `# Frequência de palavras\n\n${st.quem.size ? `Fala de ${[...st.quem].join(", ")}. ` : ""}${total} palavras.\n\n${paraTabelaMd(linhas().slice(0, 201))}\n`)],
	]);
	const nuvem = e.createDiv({ cls: "uq-an-palavras" });
	const max = palavras[0]?.n ?? 1;
	for (const p of palavras.slice(0, 150)) {
		const d = nuvem.createDiv({ cls: "uq-an-palavra" });
		const b = d.createDiv({ cls: "uq-an-barra" });
		b.style.width = `${(100 * p.n) / max}%`;
		d.createSpan({ text: p.palavra });
		d.createSpan({ cls: "uq-n", text: String(p.n) });
		d.setAttr("title", `${p.n} ocorrências em ${p.unidades} unidades`);
		d.onclick = () => {
			st.termo = p.palavra;
			st.fora.clear();
			x.redesenhar();
		};
	}
}

function desenharContexto(e: HTMLElement, x: Contexto): void {
	const { c, st } = x;
	const l = emContexto(c, st.termo, st.quem);
	const id = (a: Achado) => `${a.unidade}\u0001${a.ini}`;
	e.createDiv({ cls: "uq-an-titulo", text: `${l.length} ${l.length === 1 ? "ocorrência" : "ocorrências"} em ${new Set(l.map((a) => a.unidade)).size} unidades` });
	const topo = e.createDiv({ cls: "uq-an-linha" });
	topo.createEl("button", { text: "◀ Todas as palavras" }).onclick = () => {
		st.termo = "";
		x.redesenhar();
	};
	if (l.length) botoesExportar(topo, [["CSV", () => x.host.exportar("contexto", "csv", paraCsv([["Caso", "Unidade", "Antes", "Ocorrência", "Depois"], ...l.map((a) => [a.caso, a.unidade, a.antes, a.achado, a.depois])]))]]);
	if (l.length && camposCod(c.proj).length) {
		const marcados = l.filter((a) => !st.fora.has(id(a)));
		// duas ocorrências na mesma frase dão uma passagem
		const vistas = new Map<string, LinhaAuto>();
		for (const a of marcados) {
			const [ini, fim] = alargar(c.textos.get(a.unidade)!, a.ini, a.fim, st.alcance);
			vistas.set(`${a.unidade}\u0001${ini}\u0001${fim}`, { unidade: a.unidade, ini, fim });
		}
		const b = e.createDiv({ cls: "uq-an-linha uq-an-auto" });
		b.createSpan({ text: "Codificar as marcadas:" });
		const s = b.createEl("select");
		for (const [v, t] of [["palavra", "só a palavra"], ["frase", "a frase"], ["paragrafo", "o parágrafo ou verso"]]) s.createEl("option", { value: v, text: t });
		s.value = st.alcance;
		s.onchange = () => {
			st.alcance = s.value as Alcance;
			x.redesenhar();
		};
		b.createSpan({ text: "com" });
		escolherCodigo(b, c.proj, "escolhe o código…", st.codigoAuto, (k) => {
			st.codigoAuto = k;
			x.redesenhar();
		});
		const ok = b.createEl("button", { cls: "mod-cta uq-an-codificar", text: `Codificar ${vistas.size} ${vistas.size === 1 ? "passagem" : "passagens"}…` });
		ok.disabled = !st.codigoAuto || !vistas.size;
		ok.onclick = async () => {
			const [campo, codigo] = st.codigoAuto.split("\u0001");
			const linhas = await x.host.codificarVarias([...vistas.values()], campo, codigo);
			if (linhas.length) st.ultima = { linhas, campo, codigo };
			x.redesenhar();
		};
		if (st.ultima) {
			const u = st.ultima;
			b.createEl("button", { cls: "uq-an-anular", text: `↶ Retirar as ${u.linhas.length} de ${u.codigo}` }).onclick = async () => {
				await x.host.retirarVarias(u.linhas, u.campo, u.codigo);
				st.ultima = null;
				x.redesenhar();
			};
		}
	}
	const tab = e.createEl("table", { cls: "uq-tab uq-an-kwic" });
	const h = tab.createEl("thead").createEl("tr");
	const todos = h.createEl("th").createEl("input", { type: "checkbox" });
	todos.checked = !st.fora.size;
	todos.onchange = () => {
		st.fora = new Set(todos.checked ? [] : l.map(id));
		x.redesenhar();
	};
	for (const t of ["Unidade", "", "Ocorrência", ""]) h.createEl("th", { text: t });
	const corpo = tab.createEl("tbody");
	for (const a of l.slice(0, Math.max(st.limite, 500))) {
		const tr = corpo.createEl("tr");
		const ck = tr.createEl("td").createEl("input", { type: "checkbox" });
		ck.checked = !st.fora.has(id(a));
		ck.onclick = (ev) => ev.stopPropagation();
		ck.onchange = () => {
			if (ck.checked) st.fora.delete(id(a));
			else st.fora.add(id(a));
			x.redesenhar();
		};
		tr.createEl("td", { cls: "uq-an-onde", text: a.unidade });
		tr.createEl("td", { cls: "uq-an-antes", text: a.antes });
		tr.createEl("td", { cls: "uq-an-achado", text: a.achado });
		tr.createEl("td", { cls: "uq-an-depois", text: a.depois });
		tr.onclick = () => void x.host.abrirPassagem(a.unidade, a.ini, a.fim);
	}
	if (l.length > 500) e.createDiv({ cls: "uq-nota", text: `Mostram-se 500 de ${l.length}; o CSV e a codificação levam todas as marcadas.` });
}

// ---------- quadro caso × tema ----------

export function desenharQuadro(e: HTMLElement, x: Contexto, resumos: Resumo[]): void {
	const { c, st } = x;
	const campos = camposCod(c.proj);
	if (!campos.some((f) => f.id === st.quadro.campo)) st.quadro.campo = campos[0]?.id ?? "";
	const barra = e.createDiv({ cls: "uq-an-linha" });
	const s = barra.createEl("select", { cls: "uq-an-campo" });
	for (const f of campos) s.createEl("option", { value: f.id, text: f.nome });
	s.value = st.quadro.campo;
	s.onchange = () => {
		st.quadro.campo = s.value;
		x.redesenhar();
	};
	const n = barra.createEl("select");
	for (const [v, t] of [["principal", "nível principal"], ["detalhado", "nível detalhado"]]) n.createEl("option", { value: v, text: t });
	n.value = st.quadro.nivel;
	n.onchange = () => {
		st.quadro.nivel = n.value as Nivel;
		x.redesenhar();
	};
	const q = quadro(c, st.quadro.campo, st.quadro.nivel);
	if (!q.casos.length) return void e.createDiv({ cls: "uq-nota", text: "Nenhuma passagem codificada neste campo." });
	const campo = st.quadro.campo;
	const resumo = (caso: string, k: string) => resumos.find((r) => r.caso === caso && r.campo === campo && r.codigo === k)?.texto ?? "";
	const cita = (r: Resultado) => (r.inteira ? "(unidade inteira)" : `«${r.texto.replace(/\*\*/g, "").replace(/\s*\n\s*| \/ /g, " / ").trim()}»`);
	const linhas = (): Celula[][] => [["Caso", "Código", "Passagens", "Resumo", "Citações"], ...q.casos.flatMap((caso) => q.codigos.filter((k) => q.celulas.has(chaveCelula(caso, k)) || resumo(caso, k)).map((k): Celula[] => {
		const l = q.celulas.get(chaveCelula(caso, k)) ?? [];
		return [caso, rotuloChave(c.proj, campo, k), l.length, resumo(caso, k), l.map((r) => `${cita(r)} (${r.unidade})`).join("\n")];
	}))];
	botoesExportar(barra, [
		["CSV", () => x.host.exportar("quadro", "csv", paraCsv(linhas()))],
		["Markdown", () => x.host.exportar("quadro", "md", `# Quadro: ${campos.find((f) => f.id === campo)!.nome}\n\n${paraTabelaMd(linhas())}\n`)],
	]);
	e.createDiv({ cls: "uq-nota", text: "Cada célula junta as passagens do caso nesse código. Escreve por baixo o teu resumo: fica guardado no projecto, em _memorandos/_resumos.md." });
	const tab = e.createDiv({ cls: "uq-an-rolo" }).createEl("table", { cls: "uq-an-quadro" });
	const h = tab.createEl("thead").createEl("tr");
	h.createEl("th", { text: "" });
	for (const k of q.codigos) h.createEl("th", { text: rotuloChave(c.proj, campo, k) });
	const corpo = tab.createEl("tbody");
	for (const caso of q.casos) {
		const tr = corpo.createEl("tr");
		tr.createEl("th", { text: caso });
		for (const k of q.codigos) {
			const td = tr.createEl("td");
			const l = q.celulas.get(chaveCelula(caso, k)) ?? [];
			const ta = td.createEl("textarea", { cls: "uq-an-resumo" });
			ta.setAttribute("placeholder", l.length ? "resumo…" : "");
			ta.value = resumo(caso, k);
			ta.onchange = () => void x.host.gravarResumo({ caso, campo, codigo: k, texto: ta.value });
			if (!l.length) continue;
			td.createDiv({ cls: "uq-n", text: `${l.length} ${l.length === 1 ? "passagem" : "passagens"}` });
			const cx = td.createDiv({ cls: "uq-an-citas" });
			for (const r of l.slice(0, 40)) {
				const d = cx.createDiv({ cls: "uq-an-cita", text: cita(r) });
				d.setAttr("title", r.unidade);
				d.onclick = () => void x.host.abrirPassagem(r.unidade, r.ini, r.fim);
			}
			if (l.length > 40) cx.createDiv({ cls: "uq-nota", text: `e mais ${l.length - 40}` });
		}
	}
}

// ---------- memorandos ----------

export function desenharMemorandos(e: HTMLElement, x: Contexto, memos: Memo[]): void {
	const b = e.createDiv({ cls: "uq-an-linha" });
	b.createEl("button", { cls: "uq-an-memo", text: "+ Memorando do projecto" }).onclick = () => void x.host.abrirMemo({ a: "projecto" });
	e.createDiv({ cls: "uq-nota", text: "Um memorando é uma nota normal do Obsidian. Para o ligar a um código, a um documento ou a uma passagem, usa o botão direito em «Codificar»." });
	if (!memos.length) return;
	const tab = e.createEl("table", { cls: "uq-tab" });
	const h = tab.createEl("thead").createEl("tr");
	for (const t of ["Data", "Memorando", "Ligado a", "Início"]) h.createEl("th", { text: t });
	const corpo = tab.createEl("tbody");
	for (const m of [...memos].sort((a, y) => y.data.localeCompare(a.data) || a.titulo.localeCompare(y.titulo, "pt"))) {
		const tr = corpo.createEl("tr");
		tr.createEl("td", { cls: "uq-an-onde", text: m.data });
		tr.createEl("td", { text: m.titulo });
		tr.createEl("td", { text: m.ligado === "codigo" ? `código ${m.codigo}` : m.ligado === "projecto" ? "projecto" : `${m.ligado} ${m.unidade}` });
		tr.createEl("td", { text: m.inicio });
		tr.onclick = () => void x.host.abrirNota(m.caminho);
	}
}
