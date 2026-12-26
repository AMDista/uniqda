// Análise: passagens codificadas, sobreposição de códigos, pesquisa combinada, palavras em contexto,
// frequência de palavras e quadro de caso por tema. Funções puras, sem Obsidian nem DOM.

import { Segmento, segmentosDe, textoDaUnidade } from "./codificacao";
import { ascendentes, Livro, Projeto, Registo } from "./nucleo";
import { chaveCelula, Matriz, ModoMatriz, Nivel, ordemChaves, raizDe } from "./vistas";

export interface Trecho {
	unidade: string;
	caso: string;
	campo: string;
	codigo: string;
	ini: number;
	fim: number;
	motivo: string;
	/** Código posto na unidade inteira, sem passagem. */
	inteira: boolean;
}

export interface Corpus {
	proj: Projeto;
	/** Unidades em análise, já filtradas. */
	regs: Registo[];
	textos: Map<string, string>;
	trechos: Trecho[];
	/** Codificações cuja passagem já não se encontra no texto; ficam fora da análise. */
	perdidas: number;
}

export const chaveCod = (campo: string, codigo: string): string => `${campo}\u0001${codigo}`;

/** Reúne os textos e as passagens de um codificador; sem codificador, os códigos das tabelas, na unidade inteira. */
export function corpus(proj: Projeto, cod: string, integral: Map<string, string>, regs: Registo[] = proj.registos): Corpus {
	const c: Corpus = { proj, regs, textos: new Map(), trechos: [], perdidas: 0 };
	for (const r of regs) {
		const texto = textoDaUnidade(proj, r, integral);
		c.textos.set(r.id, texto);
		const base = { unidade: r.id, caso: r.caso };
		if (cod) {
			for (const s of segmentosDe(proj, cod, r.id, texto)) {
				if (s.perdido) c.perdidas++;
				else c.trechos.push({ ...base, campo: s.campo, codigo: s.codigo, ini: s.ini, fim: s.fim, motivo: s.motivo, inteira: eInteira(s) });
			}
		} else for (const f of proj.esquema.campos) if (f.tipo === "codigo") for (const k of r.cods[f.id] ?? []) c.trechos.push({ ...base, campo: f.id, codigo: k, ini: 0, fim: texto.length, motivo: "", inteira: true });
	}
	return c;
}

const eInteira = (s: Segmento) => !s.citacao;

function livroDe(proj: Projeto, campo: string): Livro | undefined {
	const c = proj.esquema.campos.find((x) => x.id === campo);
	return c?.livro ? proj.livros.get(c.livro) : undefined;
}

const sobrepoe = (a: Trecho, b: Trecho) => a.unidade === b.unidade && a.ini < b.fim && b.ini < a.fim;

function porUnidade(l: Trecho[]): Map<string, Trecho[]> {
	const m = new Map<string, Trecho[]>();
	for (const t of l) {
		if (!m.has(t.unidade)) m.set(t.unidade, []);
		m.get(t.unidade)!.push(t);
	}
	return m;
}

// ---------- matriz de sobreposição ----------

/**
 * Cruza dois campos pelas passagens que se tocam no texto. Em contagem, cada célula é o número de pares de
 * passagens; em percentagem, a parte das passagens da linha (ou da coluna) tocada por alguma do outro código.
 * Os códigos na unidade inteira ficam de fora: tocam em tudo.
 */
export function sobreposicao(c: Corpus, campoL: string, nivelL: Nivel, campoC: string, nivelC: Nivel, modo: ModoMatriz): { m: Matriz; inteiras: number } {
	const chave = (t: Trecho, nivel: Nivel) => (nivel === "principal" ? raizDe(livroDe(c.proj, t.campo), t.codigo) : t.codigo);
	// ao nível principal, dois subcódigos na mesma passagem contam uma vez
	const passagens = (campo: string, nivel: Nivel) => {
		const vistos = new Map<string, { t: Trecho; k: string; id: string }>();
		for (const t of c.trechos) {
			if (t.campo !== campo || t.inteira) continue;
			const k = chave(t, nivel);
			const id = [t.unidade, k, t.ini, t.fim].join("\u0001");
			if (!vistos.has(id)) vistos.set(id, { t, k, id });
		}
		return [...vistos.values()];
	};
	const [ls, cs] = [passagens(campoL, nivelL), passagens(campoC, nivelC)];
	const mesmo = campoL === campoC;
	const conta = (l: { k: string }[]) => {
		const m = new Map<string, number>();
		for (const x of l) m.set(x.k, (m.get(x.k) ?? 0) + 1);
		return m;
	};
	const [baseLinha, baseColuna] = [conta(ls), conta(cs)];
	const pares = new Map<string, number>();
	const tocadas = new Map<string, Set<string>>();
	const [tl, tc] = [new Map<string, Set<string>>(), new Map<string, Set<string>>()];
	const junta = (m: Map<string, Set<string>>, k: string, v: string) => (m.get(k) ?? m.set(k, new Set()).get(k)!).add(v);
	const porU = new Map<string, typeof cs>();
	for (const x of cs) (porU.get(x.t.unidade) ?? porU.set(x.t.unidade, []).get(x.t.unidade)!).push(x);
	for (const a of ls) for (const b of porU.get(a.t.unidade) ?? []) {
		if (!sobrepoe(a.t, b.t) || (mesmo && a.k === b.k)) continue;
		const k = chaveCelula(a.k, b.k);
		pares.set(k, (pares.get(k) ?? 0) + 1);
		const par = `${a.id}\u0002${b.id}`;
		junta(tocadas, k, modo === "linha" ? a.id : b.id);
		junta(tl, a.k, modo === "contagem" ? par : a.id);
		junta(tc, b.k, modo === "contagem" ? par : modo === "linha" ? a.id : b.id);
	}
	const tam = (m: Map<string, Set<string>>) => new Map([...m].map(([k, s]) => [k, s.size]));
	const celulas = modo === "contagem" ? pares : tam(tocadas);
	return {
		m: { linhas: ordemChaves(c.proj, campoL, [...tl.keys()]), colunas: ordemChaves(c.proj, campoC, [...tc.keys()]), celulas, totalLinha: tam(tl), totalColuna: tam(tc), maximo: Math.max(0, ...celulas.values()), semCodigo: 0, baseLinha, baseColuna, baseLinhas: ls.length, baseColunas: cs.length },
		inteiras: c.trechos.filter((t) => t.inteira && (t.campo === campoL || t.campo === campoC)).length,
	};
}

// ---------- pesquisa combinada ----------

export type Relacao = "sobreposto" | "mesma" | "dentro" | "contem" | "perto" | "unidade";
export const RELACOES: [Relacao, string][] = [
	["sobreposto", "sobreposto a"],
	["mesma", "na mesma passagem que"],
	["dentro", "dentro de"],
	["contem", "que contém"],
	["perto", "perto de"],
	["unidade", "no mesmo documento que"],
];

export interface Condicao {
	nao: boolean;
	relacao: Relacao;
	/** Chaves `campo␁código`; qualquer uma serve (OU). Vazio = qualquer código. */
	codigos: string[];
}

export interface Consulta {
	/** Qualquer um destes códigos (OU). Vazio = todas as passagens. */
	codigos: string[];
	/** Têm de se verificar todas (E). */
	condicoes: Condicao[];
	/** Texto que a passagem tem de conter. */
	texto: string;
	/** Distância máxima de «perto de», em palavras. */
	palavras: number;
}

export interface Resultado {
	unidade: string;
	caso: string;
	ini: number;
	fim: number;
	inteira: boolean;
	texto: string;
	codigos: { campo: string; codigo: string; motivo: string }[];
}

/** Sem acentos nem maiúsculas, com o mesmo número de caracteres do original. */
export function plano(s: string): string {
	return Array.from({ length: s.length }, (_, i) => {
		const c = s[i].normalize("NFD")[0].toLowerCase();
		return c.length === 1 ? c : s[i];
	}).join("");
}

const nPalavras = (s: string) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;

export function pesquisar(c: Corpus, q: Consulta): Resultado[] {
	const tem = (chaves: string[]) => {
		const s = new Set(chaves);
		// um código inclui os seus subcódigos
		return (t: Trecho) => !s.size || s.has(chaveCod(t.campo, t.codigo)) || ascendentes(livroDe(c.proj, t.campo), t.codigo).some((a) => s.has(chaveCod(t.campo, a)));
	};
	const porU = porUnidade(c.trechos);
	const conds = q.condicoes.map((x) => ({ ...x, serve: tem(x.codigos) }));
	const cumpre = (a: Trecho, x: (typeof conds)[number]): boolean => {
		const texto = c.textos.get(a.unidade) ?? "";
		return (porU.get(a.unidade) ?? []).some((b) => {
			if (b === a || !x.serve(b)) return false;
			if (x.relacao === "unidade") return true;
			// a unidade inteira só se relaciona com outra unidade inteira ou «no mesmo documento»
			if (a.inteira !== b.inteira) return false;
			if (x.relacao === "sobreposto") return sobrepoe(a, b);
			if (x.relacao === "mesma") return a.ini === b.ini && a.fim === b.fim;
			if (x.relacao === "dentro") return b.ini <= a.ini && b.fim >= a.fim;
			if (x.relacao === "contem") return a.ini <= b.ini && a.fim >= b.fim;
			if (sobrepoe(a, b)) return true;
			return nPalavras(b.ini >= a.fim ? texto.slice(a.fim, b.ini) : texto.slice(b.fim, a.ini)) <= q.palavras;
		});
	};
	const alvo = tem(q.codigos);
	const procura = plano(q.texto.trim()).replace(/\s+/g, " ");
	const out = new Map<string, Resultado>();
	for (const t of c.trechos) {
		if (!alvo(t)) continue;
		const texto = (c.textos.get(t.unidade) ?? "").slice(t.ini, t.fim);
		if (procura && !plano(texto).replace(/\s+/g, " ").includes(procura)) continue;
		if (!conds.every((x) => cumpre(t, x) !== x.nao)) continue;
		const k = [t.unidade, t.ini, t.fim, t.inteira].join("\u0001");
		const r = out.get(k) ?? { unidade: t.unidade, caso: t.caso, ini: t.ini, fim: t.fim, inteira: t.inteira, texto, codigos: [] };
		out.set(k, r);
		if (!r.codigos.some((x) => x.campo === t.campo && x.codigo === t.codigo)) r.codigos.push({ campo: t.campo, codigo: t.codigo, motivo: t.motivo });
	}
	const pos = new Map(c.regs.map((r, i) => [r.id, i]));
	return [...out.values()].sort((a, b) => pos.get(a.unidade)! - pos.get(b.unidade)! || a.ini - b.ini || a.fim - b.fim);
}

/** Descrição da pesquisa por extenso, para o cabeçalho do que se exporta. */
export function descrever(proj: Projeto, q: Consulta): string {
	const nome = (k: string) => {
		const [campo, cod] = k.split("\u0001");
		const n = livroDe(proj, campo)?.codigos.get(cod)?.nome;
		return n && n !== cod ? `${cod} ${n}` : cod;
	};
	const ou = (l: string[]) => (l.length ? l.map(nome).join(" ou ") : "qualquer código");
	return [`Passagens com ${ou(q.codigos)}`, ...q.condicoes.map((x) => `${x.nao ? "e não " : "e "}${x.relacao === "perto" ? `a menos de ${q.palavras} palavras de` : RELACOES.find(([r]) => r === x.relacao)![1]} ${ou(x.codigos)}`), q.texto.trim() ? `e com o texto «${q.texto.trim()}»` : ""].filter((x) => x).join(", ");
}

// ---------- referência de uma passagem ----------

/** Onde está a passagem: unidade ou documento, título, linha e minutagem mais próxima, quando existem. */
export function referencia(proj: Projeto, r: Registo, texto: string, ini: number): string {
	const v = (id: string) => (r.v[id] && r.v[id] !== "—" ? r.v[id] : "");
	const partes = [r.id, v("titulo"), v("localizacao")];
	if (r.texto !== undefined) {
		partes.push(`l. ${(r.linhasMeta ?? 0) + texto.slice(0, ini).split("\n").length}`);
		const h = [...texto.slice(0, ini + 14).matchAll(/\b\d{1,2}:\d{2}:\d{2}\b/g)].pop();
		if (h) partes.push(h[0]);
	}
	return partes.filter((x) => x).join(", ");
}

// ---------- falantes ----------

const FALA = /^\*\*(?:\[[^\]]*\]\s*)?([^*:\n]{1,60}):\*\*/gm;

/** Quem fala numa transcrição com «**Nome:**» no início do parágrafo, com o número de falas. */
export function falantes(textos: Iterable<string>): [string, number][] {
	const m = new Map<string, number>();
	for (const t of textos) for (const x of t.matchAll(FALA)) m.set(x[1].trim(), (m.get(x[1].trim()) ?? 0) + 1);
	// «**Local:**», «**Data:**» do cabeçalho aparecem uma vez
	return [...m].filter(([, n]) => n > 2).sort((a, b) => b[1] - a[1]);
}

/** Partes do texto ditas pelos falantes escolhidos (sem o nome); sem escolha, o texto todo. */
export function falasDe(texto: string, quem: Set<string>): [number, number][] {
	if (!quem.size) return [[0, texto.length]];
	const l = [...texto.matchAll(FALA)];
	const out: [number, number][] = [];
	l.forEach((m, i) => {
		if (quem.has(m[1].trim())) out.push([m.index! + m[0].length, i + 1 < l.length ? l[i + 1].index! : texto.length]);
	});
	return out;
}

// ---------- palavras ----------

const VAZIAS = new Set(
	"a à ao aos aquela aquelas aquele aqueles aquilo as às até cá com como da daquela daquele das de dela delas dele deles depois desde dessa dessas desse desses desta destas deste destes disse disso disto do dos e é ela elas ele eles em entre era eram és essa essas esse esses esta está estão estas estava estavam este estes eu foi foram há havia isso isto já la lá lhe lhes lo mais mas me mesma mesmo meu meus mim minha minhas muito na não nas nem no nos nós nossa nossas nosso nossos num numa o ó oh os ou para pela pelas pelo pelos pois por porque portanto qual quando que quê quem se sem ser seu seus sim só são sua suas também tão te tem têm teu tinha tinham tu tua tudo um uma umas uns vai vos vós ali aqui então ainda assim onde ter tenho".split(" ").map(plano),
);

export interface Palavra {
	palavra: string;
	n: number;
	unidades: number;
}

export function frequencias(c: Corpus, quem: Set<string>, minimo = 3, comVazias = false): { palavras: Palavra[]; total: number } {
	const m = new Map<string, { n: number; u: Set<string>; formas: Map<string, number> }>();
	let total = 0;
	for (const [u, texto] of c.textos) for (const [a, b] of falasDe(texto, quem)) for (const x of texto.slice(a, b).matchAll(/\p{L}+(?:-\p{L}+)*/gu)) {
		total++;
		const k = plano(x[0]);
		if (k.length < minimo || (!comVazias && VAZIAS.has(k))) continue;
		const e = m.get(k) ?? { n: 0, u: new Set<string>(), formas: new Map<string, number>() };
		m.set(k, e);
		e.n++;
		e.u.add(u);
		const f = x[0].toLowerCase();
		e.formas.set(f, (e.formas.get(f) ?? 0) + 1);
	}
	const palavras = [...m.values()].map((e) => ({ palavra: [...e.formas].sort((a, b) => b[1] - a[1])[0][0], n: e.n, unidades: e.u.size }));
	return { palavras: palavras.sort((a, b) => b.n - a.n || a.palavra.localeCompare(b.palavra, "pt")), total };
}

export interface Achado {
	unidade: string;
	caso: string;
	ini: number;
	fim: number;
	antes: string;
	achado: string;
	depois: string;
}

/** Palavras em contexto. `*` no fim procura pelo início da palavra; várias expressões separam-se com «;». */
export function emContexto(c: Corpus, termo: string, quem: Set<string>, largura = 60): Achado[] {
	const casos = new Map(c.regs.map((r) => [r.id, r.caso]));
	const termos = termo.split(";").map((t) => plano(t.trim())).filter((t) => t.replace(/\*/g, ""));
	if (!termos.length) return [];
	const fonte = termos.map((t) => t.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+").replace(/\*/g, "[\\p{L}\\p{N}-]*")).join("|");
	const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${fonte})(?![\\p{L}\\p{N}])`, "gu");
	const limpo = (s: string) => s.replace(/\*\*/g, "").replace(/\s+/g, " ");
	const out: Achado[] = [];
	for (const [u, texto] of c.textos) {
		const p = plano(texto);
		for (const [a, b] of falasDe(texto, quem)) for (const x of p.slice(a, b).matchAll(re)) {
			const ini = a + x.index!;
			const fim = ini + x[0].length;
			out.push({ unidade: u, caso: casos.get(u) ?? "", ini, fim, antes: limpo(texto.slice(Math.max(0, ini - largura), ini)), achado: texto.slice(ini, fim), depois: limpo(texto.slice(fim, fim + largura)) });
		}
	}
	return out;
}

export type Alcance = "palavra" | "frase" | "paragrafo";

/** Alarga uma ocorrência à frase ou ao parágrafo (ou verso) onde está. O nome de quem fala fica de fora. */
export function alargar(texto: string, ini: number, fim: number, alcance: Alcance): [number, number] {
	if (alcance === "palavra") return [ini, fim];
	const corte = alcance === "frase" ? /[.!?…]+(?=\s|$)|\n| \/ /g : /\n| \/ /g;
	let [a, b] = [0, texto.length];
	for (const m of texto.matchAll(corte)) {
		const f = m.index! + m[0].length;
		if (f <= ini) a = f;
		else if (m.index! >= fim) {
			b = /^[.!?…]/.test(m[0]) ? f : m.index!;
			break;
		}
	}
	const nome = /^\s*\*\*[^*\n]{1,80}:\*\*/.exec(texto.slice(a, ini));
	if (nome) a += nome[0].length;
	while (a < ini && /\s/.test(texto[a])) a++;
	while (b > fim && /\s/.test(texto[b - 1])) b--;
	return [a, b];
}

// ---------- quadro caso × tema ----------

export interface Quadro {
	casos: string[];
	codigos: string[];
	celulas: Map<string, Resultado[]>;
}

/** Passagens de cada caso em cada código, para ler lado a lado e resumir. */
export function quadro(c: Corpus, campo: string, nivel: Nivel): Quadro {
	const celulas = new Map<string, Resultado[]>();
	const usados = new Set<string>();
	const livro = livroDe(c.proj, campo);
	for (const r of pesquisar({ ...c, trechos: c.trechos.filter((t) => t.campo === campo) }, { codigos: [], condicoes: [], texto: "", palavras: 0 })) {
		for (const k of new Set(r.codigos.map((x) => (nivel === "principal" ? raizDe(livro, x.codigo) : x.codigo)))) {
			usados.add(k);
			const ch = chaveCelula(r.caso, k);
			(celulas.get(ch) ?? celulas.set(ch, []).get(ch)!).push(r);
		}
	}
	return { casos: [...new Set(c.regs.map((r) => r.caso))].filter((x) => [...usados].some((k) => celulas.has(chaveCelula(x, k)))), codigos: ordemChaves(c.proj, campo, [...usados]), celulas };
}

// ---------- exportação ----------

export type Celula = string | number;

/** CSV com ponto e vírgula e marca UTF-8, que o Excel e o LibreOffice em português abrem sem perguntas. */
export function paraCsv(linhas: Celula[][]): string {
	const cel = (x: Celula) => {
		// um número decimal com vírgula, como o programa de folha de cálculo espera
		const s = typeof x === "number" ? String(x).replace(".", ",") : /^[=+@]/.test(x) || /^-\D/.test(x) ? `'${x}` : x;
		return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
	};
	return "\ufeff" + linhas.map((l) => l.map(cel).join(";")).join("\r\n") + "\r\n";
}

export function paraTabelaMd(linhas: Celula[][]): string {
	const cel = (x: Celula) => String(x).replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " / ").trim() || "—";
	const fila = (l: Celula[]) => `| ${l.map(cel).join(" | ")} |`;
	const [cab, ...resto] = linhas;
	return [fila(cab), `|${cab.map((_, i) => (resto.length && resto.every((l) => typeof l[i] === "number") ? "--:" : ":--")).join("|")}|`, ...resto.map(fila)].join("\n");
}

/** Resultados com a citação por extenso e a referência, prontos a trabalhar no texto. */
export function resultadosMd(proj: Projeto, c: Corpus, titulo: string, rs: Resultado[]): string {
	const regs = new Map(c.regs.map((r) => [r.id, r]));
	const out = [`# ${titulo}`, "", `${rs.length} ${rs.length === 1 ? "passagem" : "passagens"}.`];
	let caso = "";
	for (const r of rs) {
		if (r.caso !== caso) out.push("", `## ${(caso = r.caso)}`);
		const reg = regs.get(r.unidade)!;
		const cods = r.codigos.map((x) => `${x.codigo} ${livroDe(proj, x.campo)?.codigos.get(x.codigo)?.nome ?? ""}`.trim()).join("; ");
		const texto = r.inteira ? "(unidade inteira)" : r.texto.replace(/\*\*/g, "").trim();
		out.push("", ...texto.split(/\n+| \/ /).map((l) => `> ${l.trim()}`), "", `${referencia(proj, reg, c.textos.get(r.unidade) ?? "", r.ini)} · ${cods}`);
		for (const x of r.codigos) if (x.motivo) out.push(`Comentário (${x.codigo}): ${x.motivo}`);
	}
	return out.join("\n") + "\n";
}
