// Troca de projectos com outros programas de análise qualitativa, no padrão aberto REFI-QDA (`.qdpx`).
// Exportar lê o projecto e não altera nada; importar devolve os ficheiros de um projecto novo. Sem Obsidian.

import { stringify } from "yaml";
import { strToU8, unzipSync, zipSync } from "fflate";
import { ancoraDe, coresDoLivro, ocorrencias, segmentosDe, textoDaUnidade } from "./codificacao";
import { POR_CONFIRMAR } from "./documentos";
import { Campo, corpoDaNota, escreverPropostas, Ficheiros, junta, juntarMeta, LinhaProposta, livroModelo, norm, Projeto, substituirTabelaLivro } from "./nucleo";
import { lerMemo, Memo, PASTA_MEMOS } from "./memorandos";
import { escreverCodigosRefi, escreverQdc, filho, filhos, guid, guidCodigo, lerCodigosRefi, LivroSai, lerXml, No, paraXml, pareceSeparado } from "./refi_codigos";

/** Nome do codificador que representa os códigos das tabelas de dados. */
export const TABELAS = "Tabelas de dados";
const MODELO = " (modelo)";
const ENTRE = "\n\n";

// ---------- posições ----------

/** O padrão conta caracteres Unicode; o JavaScript conta um emoji por dois. */
function paraCaracteres(t: string): (i: number) => number {
	if (!/[\ud800-\udbff]/.test(t)) return (i) => i;
	const m = new Uint32Array(t.length + 1);
	for (let i = 0, n = 0; i < t.length; i++) {
		m[i] = n;
		if (!(t.charCodeAt(i) >= 0xd800 && t.charCodeAt(i) < 0xdc00)) n++;
		m[i + 1] = n;
	}
	return (i) => m[i];
}

/** Texto de uma fonte com as mudanças de linha normalizadas, e a tradução das posições do ficheiro. */
export function normalizarFonte(bruto: string, linhaContaUm: boolean): { texto: string; pos: (n: number) => number } {
	const s = bruto.replace(/^\ufeff/, "");
	if (!/[\r\ud800-\udbff]/.test(s)) return { texto: s, pos: (n) => Math.max(0, Math.min(s.length, n)) };
	const mapa: number[] = [];
	const out: string[] = [];
	let u = 0;
	for (let i = 0; i < s.length; i++) {
		const c = s[i];
		mapa.push(u);
		if (c === "\r" && s[i + 1] === "\n") {
			if (!linhaContaUm) mapa.push(u);
			i++;
			out.push("\n");
			u++;
		} else if (/[\ud800-\udbff]/.test(c) && i + 1 < s.length) {
			out.push(c, s[++i]);
			u += 2;
		} else {
			out.push(c === "\r" ? "\n" : c);
			u++;
		}
	}
	mapa.push(u);
	return { texto: out.join(""), pos: (n) => mapa[Math.max(0, Math.min(mapa.length - 1, n))] };
}

// ---------- exportar ----------

export interface OpcoesExportar {
	/** Identificadores dos codificadores; «» são os códigos das tabelas de dados. */
	codificadores: string[];
	memos: { memo: Memo; corpo: string }[];
	/** Data e hora em ISO. */
	quando: string;
}

export interface BalancoExportar {
	fontes: number;
	codigos: number;
	passagens: number;
	memorandos: number;
	/** O que não cabe no ficheiro ou não se conseguiu situar. */
	avisos: string[];
}

export function livrosDoProjecto(proj: Projeto): LivroSai[] {
	return proj.esquema.campos
		.filter((c) => c.tipo === "codigo" && !!proj.livros.get(c.livro ?? "")?.ordem.length)
		.map((c) => {
			const l = proj.livros.get(c.livro!)!;
			return { campo: c.id, titulo: c.nome, codigos: l.ordem.map((k) => l.codigos.get(k)!), cores: coresDoLivro(l) };
		});
}

export const exportarQdc = (proj: Projeto): string => escreverQdc(livrosDoProjecto(proj));

export async function lerMemos(fs: Ficheiros, pasta: string): Promise<OpcoesExportar["memos"]> {
	const out: OpcoesExportar["memos"] = [];
	for (const f of await fs.listar(junta(pasta, PASTA_MEMOS), true)) {
		const t = (await fs.ler(f)) ?? "";
		const memo = lerMemo(f, t);
		if (memo) out.push({ memo, corpo: corpoDaNota(t).corpo.trim() });
	}
	return out;
}

const unico = (nome: string, usados: Set<string>): string => {
	let n = nome;
	for (let i = 2; usados.has(n.toLowerCase()); i++) n = `${nome} ${i}`;
	usados.add(n.toLowerCase());
	return n;
};

/** Codificadores com trabalho para exportar. As tabelas de dados contam como um. */
export function codificadoresExportaveis(proj: Projeto): { id: string; nome: string; modelo: boolean }[] {
	const cods = proj.esquema.campos.filter((c) => c.tipo === "codigo").map((c) => c.id);
	return [
		...(proj.registos.some((r) => cods.some((c) => r.cods[c]?.length)) ? [{ id: "", nome: TABELAS, modelo: false }] : []),
		...proj.esquema.codificadores.filter((c) => proj.propostas.get(c.id)?.size).map((c) => ({ id: c.id, nome: c.nome, modelo: c.tipo === "modelo" })),
	];
}

export function exportarQdpx(proj: Projeto, integral: Map<string, string>, o: OpcoesExportar): { dados: Uint8Array; balanco: BalancoExportar } {
	const quando = `${o.quando.slice(0, 19)}Z`;
	const b: BalancoExportar = { fontes: 0, codigos: 0, passagens: 0, memorandos: 0, avisos: [] };
	const quem = codificadoresExportaveis(proj).filter((c) => o.codificadores.includes(c.id)).map((c) => ({ ...c, guid: guid(`utilizador\u0001${c.id}`) }));
	const autor = quem.find((c) => proj.esquema.codificadores.find((x) => x.id === c.id)?.papel === "final") ?? quem[0] ?? { id: "", nome: "UniQDA", modelo: false, guid: guid("utilizador\u0001UniQDA") };
	const zip: Record<string, Uint8Array> = {};

	// um documento é uma fonte; as unidades de tabelas juntam-se numa fonte por caso
	interface Fonte {
		nome: string;
		caso: string;
		guid: string;
		texto: string;
		v: Record<string, string>;
	}
	const fontes: Fonte[] = [];
	const onde = new Map<string, { f: Fonte; em: number; texto: string }>();
	const porCaso = new Map<string, Fonte>();
	const nomes = new Set<string>();
	for (const r of proj.registos) {
		const texto = textoDaUnidade(proj, r, integral);
		if (r.texto !== undefined) {
			const f: Fonte = { nome: unico(r.id, nomes), caso: r.caso, guid: guid(`fonte\u0001${r.id}`), texto, v: r.v };
			fontes.push(f);
			onde.set(r.id, { f, em: 0, texto });
			continue;
		}
		let f = porCaso.get(r.caso);
		if (!f) {
			f = { nome: unico(r.caso || "Unidades", nomes), caso: r.caso, guid: guid(`caso-fonte\u0001${r.caso}`), texto: "", v: {} };
			porCaso.set(r.caso, f);
			fontes.push(f);
		}
		if (f.texto) f.texto += ENTRE;
		onde.set(r.id, { f, em: f.texto.length, texto });
		f.texto += texto;
	}

	const livros = livrosDoProjecto(proj);
	const ha = new Set(livros.flatMap((l) => l.codigos.map((c) => `${l.campo}\u0001${c.codigo}`)));
	b.codigos = ha.size;

	// memorandos
	const notas: string[] = [];
	const refs = new Map<Fonte, string[]>();
	const nomesNotas = new Set<string>();
	for (const { memo: m, corpo } of o.memos) {
		const g = guid(`memorando\u0001${m.caminho}`);
		const at = `guid="${g}" name="${paraXml(unico(m.titulo, nomesNotas))}" creatingUser="${autor.guid}" creationDateTime="${/^\d{4}-\d\d-\d\d$/.test(m.data) ? `${m.data}T00:00:00Z` : quando}"`;
		const u = onde.get(m.unidade);
		if ((m.ligado === "documento" || m.ligado === "passagem") && u) {
			const s = m.ligado === "passagem" ? ocorrencias(u.texto, m.citacao)[0] : undefined;
			const c = paraCaracteres(u.f.texto);
			notas.push(`<Note ${at}><PlainTextContent>${paraXml(corpo)}</PlainTextContent><PlainTextSelection guid="${guid(`${g}\u0001sel`)}" startPosition="${c(u.em + (s ? s[0] : 0))}" endPosition="${c(u.em + (s ? s[1] : u.texto.length))}"/></Note>`);
			refs.set(u.f, [...(refs.get(u.f) ?? []), g]);
		} else {
			const l = m.ligado === "codigo" ? proj.esquema.campos.filter((c) => c.livro === m.livro).map((c) => livros.find((x) => x.campo === c.id)).find((x) => x?.codigos.some((c) => c.codigo === m.codigo)) : undefined;
			if (l) {
				l.notas ??= new Map();
				l.notas.set(m.codigo, [...(l.notas.get(m.codigo) ?? []), g]);
			}
			zip[`sources/${g}.txt`] = strToU8(corpo);
			notas.push(`<Note ${at} plainTextPath="internal://${g}.txt"/>`);
		}
		b.memorandos++;
	}

	// passagens
	const selec = new Map<Fonte, string[]>();
	let [perdidas, semCodigo, vazias] = [0, 0, 0];
	for (const q of quem) {
		for (const r of proj.registos) {
			const u = onde.get(r.id)!;
			const segs = q.id
				? segmentosDe(proj, q.id, r.id, u.texto)
				: proj.esquema.campos.filter((c) => c.tipo === "codigo").flatMap((c) => (r.cods[c.id] ?? []).map((codigo) => ({ campo: c.id, codigo, ini: 0, fim: u.texto.length, motivo: "", perdido: false, ref: undefined })));
			if (!segs.length) continue;
			const c = paraCaracteres(u.f.texto);
			// o mesmo código duas vezes na mesma passagem, com motivos diferentes: há programas que só guardam a primeira
			const juntas = new Map<string, { campo: string; codigo: string; ini: number; fim: number; motivos: string[]; estado: string }>();
			for (const s of segs) {
				if (s.perdido) {
					perdidas++;
					continue;
				}
				if (!ha.has(`${s.campo}\u0001${s.codigo}`)) {
					semCodigo++;
					continue;
				}
				if (s.fim <= s.ini) {
					vazias++;
					continue;
				}
				const k = [s.campo, s.codigo, s.ini, s.fim].join("\u0001");
				const j = juntas.get(k) ?? { campo: s.campo, codigo: s.codigo, ini: s.ini, fim: s.fim, motivos: [], estado: "" };
				juntas.set(k, j);
				if (s.motivo && !j.motivos.includes(s.motivo)) j.motivos.push(s.motivo);
				j.estado ||= s.ref?.extra?.["Estado"] ?? "";
			}
			for (const s of juntas.values()) {
				const l = selec.get(u.f) ?? [];
				selec.set(u.f, l);
				const g = guid(["passagem", q.id, r.id, s.campo, s.codigo, s.ini, s.fim, l.length].join("\u0001"));
				const memo = [s.motivos.join(" · "), s.estado ? `[${s.estado}]` : ""].filter((x) => x).join(" ");
				const feito = `creatingUser="${q.guid}" creationDateTime="${quando}"`;
				l.push(`<PlainTextSelection guid="${g}" name="${paraXml(u.texto.slice(s.ini, s.fim).replace(/\s+/g, " ").slice(0, 120))}" startPosition="${c(u.em + s.ini)}" endPosition="${c(u.em + s.fim)}" ${feito}>${memo ? `<Description>${paraXml(memo)}</Description>` : ""}<Coding guid="${guid(`${g}\u0001c`)}" ${feito}><CodeRef targetGUID="${guidCodigo(s.campo, s.codigo)}"/></Coding></PlainTextSelection>`);
				b.passagens++;
			}
		}
	}

	// atributos dos documentos
	const atributos = proj.esquema.campos.filter((c) => c.tipo !== "codigo" && c.papel !== "caso" && c.papel !== "texto" && fontes.some((f) => f.v[c.id]?.trim()));
	// o caso segue também como atributo, porque há programas que não ligam os casos aos documentos
	const gCaso = guid("variavel\u0001\u0001caso");
	const comCaso = !atributos.some((c) => norm(c.nome) === "caso") && fontes.some((f) => f.caso && f.caso !== f.nome);
	const gv = (c: Campo) => guid(`variavel\u0001${c.id}`);
	const docs = fontes.map((f) => {
		zip[`sources/${f.guid}.txt`] = strToU8(f.texto);
		return `<TextSource guid="${f.guid}" name="${paraXml(f.nome)}" plainTextPath="internal://${f.guid}.txt" creatingUser="${autor.guid}" creationDateTime="${quando}">\n${[
			...(selec.get(f) ?? []),
			...(refs.get(f) ?? []).map((g) => `<NoteRef targetGUID="${g}"/>`),
			...(comCaso && f.caso ? [`<VariableValue><VariableRef targetGUID="${gCaso}"/><TextValue>${paraXml(f.caso)}</TextValue></VariableValue>`] : []),
			...atributos.filter((c) => f.v[c.id]?.trim()).map((c) => `<VariableValue><VariableRef targetGUID="${gv(c)}"/><TextValue>${paraXml(f.v[c.id].trim())}</TextValue></VariableValue>`),
		].join("\n")}\n</TextSource>`;
	});
	b.fontes = fontes.length;
	const casos = [...new Set(fontes.map((f) => f.caso).filter((x) => x))];
	const bloco = (tag: string, l: string[]) => (l.length ? `<${tag}>\n${l.join("\n")}\n</${tag}>\n` : "");
	const xml = `<?xml version="1.0" encoding="utf-8"?>\n<Project xmlns="urn:QDA-XML:project:1.0" name="${paraXml(proj.esquema.nome)}" origin="UniQDA" creatingUserGUID="${autor.guid}" creationDateTime="${quando}">\n${
		bloco("Users", (quem.length ? quem : [autor]).map((q) => `<User guid="${q.guid}" name="${paraXml(q.nome + (q.modelo ? MODELO : ""))}"/>`)) +
		(b.codigos ? `<CodeBook>\n${escreverCodigosRefi(livros)}\n</CodeBook>\n` : "") +
		bloco("Variables", [...(comCaso ? [`<Variable guid="${gCaso}" name="Caso" typeOfVariable="Text"/>`] : []), ...atributos.map((c) => `<Variable guid="${gv(c)}" name="${paraXml(c.nome)}" typeOfVariable="Text"/>`)]) +
		bloco("Cases", casos.map((k) => `<Case guid="${guid(`caso\u0001${k}`)}" name="${paraXml(k)}">${fontes.filter((f) => f.caso === k).map((f) => `<SourceRef targetGUID="${f.guid}"/>`).join("")}</Case>`)) +
		bloco("Sources", docs) +
		bloco("Notes", notas) +
		(proj.esquema.descricao ? `<Description>${paraXml(proj.esquema.descricao)}</Description>\n` : "")
	}</Project>\n`;
	zip["project.qde"] = strToU8(xml);

	if (perdidas) b.avisos.push(`${perdidas} passagens desligadas do texto ficaram de fora: religa-as em «Codificar»`);
	if (semCodigo) b.avisos.push(`${semCodigo} passagens com um código que não está no livro ficaram de fora`);
	if (vazias) b.avisos.push(`${vazias} códigos em unidades sem texto ficaram de fora`);
	const orfas = quem.reduce((n, q) => n + (proj.orfas.get(q.id)?.length ?? 0), 0);
	if (orfas) b.avisos.push(`${orfas} linhas que a validação assinala ficaram de fora`);
	if (porCaso.size) b.avisos.push("as unidades das tabelas foram juntas num documento por caso, e os seus outros campos (datas, fontes) não seguem");
	return { dados: zipSync(zip, { mtime: new Date(o.quando) }), balanco: b };
}

// ---------- ler ----------

export interface PassagemLida {
	utilizador: string;
	guidCodigo: string;
	/** Posições no texto normalizado; sem elas, o documento inteiro. */
	pos: [number, number] | null;
	motivo: string;
}

export interface FonteLida {
	guid: string;
	nome: string;
	caso: string;
	texto: string;
	v: Record<string, string>;
	passagens: PassagemLida[];
}

export interface NotaLida {
	nome: string;
	texto: string;
	data: string;
	codigo?: string;
	fonte?: string;
	pos?: [number, number];
}

export interface ProjectoLido {
	nome: string;
	origem: string;
	descricao: string;
	utilizadores: { guid: string; nome: string; passagens: number }[];
	/** Quem criou o ficheiro, se também codificou, ou o único utilizador. */
	autor: string;
	codes: No | null;
	/** Sugestão para «cada categoria de topo é um livro». */
	separar: boolean;
	variaveis: { guid: string; nome: string; tipo: string }[];
	fontes: FonteLida[];
	notas: NotaLida[];
	/** O que o ficheiro traz e o UniQDA não importa. */
	avisos: string[];
}

function descodificar(b: Uint8Array): string {
	const enc = b[0] === 0xff && b[1] === 0xfe ? "utf-16le" : b[0] === 0xfe && b[1] === 0xff ? "utf-16be" : "utf-8";
	return new TextDecoder(enc).decode(b);
}

export function lerQdpx(dados: Uint8Array): ProjectoLido {
	let zip: Record<string, Uint8Array>;
	try {
		// som, imagem e vídeo nem se descomprimem
		zip = unzipSync(dados, { filter: (f) => /\.(qde|txt|md)$/i.test(f.name) });
	} catch {
		throw new Error("o ficheiro não é um QDPX (um ZIP com um project.qde)");
	}
	const qde = Object.keys(zip).find((k) => /\.qde$/i.test(k));
	if (!qde) throw new Error("o ficheiro não traz nenhum project.qde");
	const x = lerXml(descodificar(zip[qde]));
	if (x.tag !== "Project") throw new Error("o project.qde não descreve um projecto REFI-QDA");
	const porNome = new Map(Object.entries(zip).map(([k, v]) => [k.split("/").pop()!.toLowerCase(), v]));
	const origem = x.at["origin"] ?? "";
	const atlas = /atlas/i.test(origem + (x.at["software"] ?? ""));
	const conta = new Map<string, number>();
	const falta = (m: string, n = 1) => void conta.set(m, (conta.get(m) ?? 0) + n);
	const g = (s: string | undefined) => (s ?? "").replace(/[{}]/g, "").toLowerCase();
	const lerTexto = (n: No): string | null => {
		const c = filho(n, "PlainTextContent");
		if (c) return c.texto;
		const f = porNome.get((n.at["plainTextPath"] ?? "").split(/[\\/]/).pop()!.toLowerCase());
		return f ? descodificar(f) : null;
	};

	const codes = filho(filho(x, "CodeBook"), "Codes") ?? null;
	const nCodes = new Set<string>();
	const anda = (n: No) => {
		for (const c of filhos(n, "Code")) {
			c.at["guid"] = g(c.at["guid"]);
			nCodes.add(c.at["guid"]);
			anda(c);
		}
	};
	if (codes) anda(codes);

	const utilizadores = new Map(filhos(filho(x, "Users"), "User").map((u) => [g(u.at["guid"]), { guid: g(u.at["guid"]), nome: u.at["name"] || u.at["id"] || "Sem nome", passagens: 0 }]));
	const deQuem = (...ns: No[]) => {
		const id = ns.map((n) => g(n.at["creatingUser"] ?? n.at["modifyingUser"])).find((k) => k) ?? "";
		if (!utilizadores.has(id)) utilizadores.set(id, { guid: id, nome: "Sem nome", passagens: 0 });
		return utilizadores.get(id)!;
	};

	const variaveis = filhos(filho(x, "Variables"), "Variable").map((v) => ({ guid: g(v.at["guid"]), nome: v.at["name"] ?? "", tipo: v.at["typeOfVariable"] ?? "Text" }));
	const gCaso = variaveis.find((v) => norm(v.nome) === "caso")?.guid ?? "\u0001";
	const valores = (n: No) => {
		const o: Record<string, string> = {};
		for (const vv of filhos(n, "VariableValue")) {
			const k = g(filho(vv, "VariableRef")?.at["targetGUID"]);
			const v = vv.filhos.find((y) => /Value$/.test(y.tag))?.texto.replace(/\s+/g, " ").trim();
			if (k && v) o[k] = v;
		}
		return o;
	};
	const casosEl = filhos(filho(x, "Cases"), "Case");
	const casoPorGuid = new Map(casosEl.filter((c) => c.at["name"]).map((c) => [g(c.at["guid"]), c.at["name"]]));
	const casos = new Map<string, string>();
	const vCaso = new Map<string, Record<string, string>>();
	for (const c of casosEl) {
		for (const r of filhos(c, "SourceRef")) {
			const s = g(r.at["targetGUID"]);
			if (c.at["name"]) {
				if (casos.has(s)) falta("documentos em mais de um caso (fica o primeiro)");
				else casos.set(s, c.at["name"]);
			}
			vCaso.set(s, { ...valores(c), ...vCaso.get(s) });
		}
	}

	const fontes: FonteLida[] = [];
	const notaDaFonte = new Map<string, string>();
	const fonteDe = new Map<string, { f: FonteLida; pos: (n: number) => number }>();
	const lerFonte = (n: No, nome: string, base: No) => {
		const bruto = lerTexto(n);
		if (bruto === null) return falta("documentos sem texto simples no ficheiro");
		const { texto, pos } = normalizarFonte(bruto, atlas);
		const id = g(base.at["guid"]);
		const v = { ...vCaso.get(id), ...valores(base) };
		const f: FonteLida = { guid: id, nome, caso: casos.get(id) || v[gCaso] || "", texto, v, passagens: [] };
		delete v[gCaso];
		const codifica = (cs: No[], sel: No | null, p: [number, number] | null) => {
			const motivo = (sel && filho(sel, "Description")?.texto.replace(/\s+/g, " ").trim()) || "";
			for (const c of cs) {
				const alvo = g(filho(c, "CodeRef")?.at["targetGUID"]);
				if (!nCodes.has(alvo)) {
					// há programas que marcam os casos como códigos
					if (casoPorGuid.has(alvo)) f.caso ||= casoPorGuid.get(alvo)!;
					else falta("codificações com um código que não vem no livro");
					continue;
				}
				const u = deQuem(c, ...(sel ? [sel] : []));
				u.passagens++;
				f.passagens.push({ utilizador: u.guid, guidCodigo: alvo, pos: p, motivo });
			}
		};
		for (const s of filhos(n, "PlainTextSelection")) {
			const [i, e] = [pos(Number(s.at["startPosition"])), pos(Number(s.at["endPosition"]))];
			const cs = filhos(s, "Coding");
			const d = filho(s, "Description")?.texto.trim();
			for (const r of filhos(s, "NoteRef")) notaDaFonte.set(g(r.at["targetGUID"]), id);
			if (!(e > i) || !texto.slice(i, e).trim()) falta("passagens vazias", cs.length);
			else if (cs.length) codifica(cs, s, i === 0 && e === texto.length ? null : [i, e]);
			else if (d) notas.push({ nome: "", texto: d, data: (s.at["creationDateTime"] ?? "").slice(0, 10), fonte: id, pos: [i, e] });
		}
		codifica(filhos(n, "Coding"), null, null);
		if (n !== base) codifica(filhos(base, "Coding"), null, null);
		for (const r of [...filhos(n, "NoteRef"), ...filhos(base, "NoteRef")]) notaDaFonte.set(g(r.at["targetGUID"]), id);
		fontes.push(f);
		fonteDe.set(id, { f, pos });
	};
	const notas: NotaLida[] = [];
	for (const s of filho(x, "Sources")?.filhos ?? []) {
		const nome = s.at["name"] ?? "";
		if (s.tag === "TextSource") lerFonte(s, nome, s);
		else if (s.tag === "PDFSource") {
			const rep = filho(s, "Representation");
			if (rep) lerFonte(rep, nome, s);
			else falta("PDF sem o texto extraído");
			const areas = filhos(s, "PDFSelection").reduce((k, y) => k + filhos(y, "Coding").length, 0);
			if (areas) falta("codificações de áreas de página em PDF", areas);
		} else if (/Source$/.test(s.tag)) falta({ PictureSource: "imagens", AudioSource: "gravações áudio", VideoSource: "vídeos" }[s.tag] ?? s.tag);
	}

	const notaDoCodigo = new Map<string, string>();
	const refsCod = (n: No) => {
		for (const c of filhos(n, "Code")) {
			for (const r of filhos(c, "NoteRef")) notaDoCodigo.set(g(r.at["targetGUID"]), c.at["guid"]);
			refsCod(c);
		}
	};
	if (codes) refsCod(codes);
	for (const n of filhos(filho(x, "Notes"), "Note")) {
		const t = (lerTexto(n) ?? filho(n, "Description")?.texto ?? "").replace(/^\ufeff/, "").replace(/\r\n?/g, "\n").trim();
		if (!t) {
			falta("memorandos sem texto simples");
			continue;
		}
		const id = g(n.at["guid"]);
		const s = filho(n, "PlainTextSelection");
		const f = fonteDe.get(notaDaFonte.get(id) ?? "");
		const p: [number, number] | undefined = f && s ? [f.pos(Number(s.at["startPosition"])), f.pos(Number(s.at["endPosition"]))] : undefined;
		notas.push({ nome: n.at["name"] ?? "", texto: t, data: (n.at["creationDateTime"] ?? n.at["modifiedDateTime"] ?? "").slice(0, 10), codigo: notaDoCodigo.get(id), fonte: f?.f.guid, pos: p && p[1] > p[0] && !(p[0] === 0 && p[1] === f!.f.texto.length) ? p : undefined });
	}
	for (const [tag, nome] of [["Links", "ligações"], ["Sets", "conjuntos"], ["Graphs", "gráficos"]]) {
		const n = filho(x, tag)?.filhos.length ?? 0;
		if (n) falta(nome, n);
	}
	const comTrabalho = [...utilizadores.values()].filter((u) => u.passagens);
	return {
		nome: x.at["name"] || "Projecto importado",
		origem,
		descricao: (filho(x, "Description")?.texto ?? "").replace(/\s+/g, " ").trim(),
		utilizadores: comTrabalho,
		autor: comTrabalho.length === 1 ? comTrabalho[0].guid : comTrabalho.find((u) => u.guid === g(x.at["creatingUserGUID"]))?.guid ?? "",
		codes,
		separar: !!codes && pareceSeparado(codes),
		variaveis,
		fontes,
		notas,
		avisos: [...conta].filter(([, n]) => n).map(([m, n]) => `${n} ${m}`),
	};
}

// ---------- criar o projecto ----------

export interface OpcoesImportar {
	pasta: string;
	nome: string;
	separar: boolean;
	/** GUID do utilizador cuja codificação passa a ser a do investigador; «» começa uma vazia. */
	minha: string;
}

export interface ProjectoNovo {
	ficheiros: { caminho: string; texto: string }[];
	documentos: number;
	codigos: number;
	passagens: number;
	memorandos: number;
}

const nomeFicheiro = (s: string) => s.replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().replace(/^[._]+/, "").slice(0, 100).trim() || "documento";

export function criarProjecto(p: ProjectoLido, o: OpcoesImportar): ProjectoNovo {
	const ficheiros: ProjectoNovo["ficheiros"] = [];
	const poe = (c: string, texto: string) => void ficheiros.push({ caminho: junta(o.pasta, c), texto });
	const ids = new Set(["caso", "passagem"]);
	const idNovo = (nome: string, senao: string) => {
		const base = norm(nome) || senao;
		let id = base;
		for (let i = 2; ids.has(id); i++) id = `${base}_${i}`;
		ids.add(id);
		return id;
	};

	// livros
	const livros = p.codes ? lerCodigosRefi(p.codes, o.separar) : [];
	if (!livros.length) livros.push({ titulo: "Código", codigos: [] });
	const alvo = new Map<string, { campo: string; codigo: string }>();
	const campos: Record<string, unknown>[] = [{ id: "caso", nome: "Caso", tipo: "texto", papel: "caso" }];
	for (const l of livros) {
		const id = idNovo(l.titulo, "codigos");
		campos.push({ id, nome: l.titulo, tipo: "codigo", livro: id, multiplo: true });
		for (const c of l.codigos) alvo.set(c.guid, { campo: id, codigo: c.codigo });
		poe(`_codigos/${id}.md`, substituirTabelaLivro(livroModelo(id), l.codigos.map(({ guid: _g, ...c }) => c)));
	}
	const variaveis = p.variaveis.filter((v) => v.nome && p.fontes.some((f) => f.v[v.guid])).map((v) => ({ ...v, id: idNovo(v.nome, "atributo") }));
	const tempo = variaveis.find((v) => /^(data|ano|date|year)$/.test(norm(v.nome))) ?? variaveis.find((v) => /^Date/.test(v.tipo));
	for (const v of variaveis) campos.push({ id: v.id, nome: v.nome, ...(v === tempo ? { tipo: "data", papel: "tempo" } : { tipo: "texto", papel: "atributo" }) });
	campos.push({ id: "passagem", nome: "Passagem", tipo: "texto", papel: "texto" });

	// documentos
	const [nomes, notasUsadas] = [new Set<string>(), new Set<string>()];
	const doc = new Map<string, { id: string; f: FonteLida }>();
	const documentos: { nota: string; id: string; caso: string }[] = [];
	for (const f of p.fontes) {
		const id = unico(f.nome.replace(/\.(txt|md|docx?|rtf|odt|pdf)$/i, "").replace(/[|`*\s]+/g, " ").trim() || "Documento", nomes);
		const nota = `documentos/${unico(nomeFicheiro(id), notasUsadas)}.md`;
		const caso = f.caso.replace(/\s+/g, " ").trim() || id;
		const meta = Object.fromEntries([["caso", caso], ...variaveis.filter((v) => f.v[v.guid]).map((v) => [v.id, f.v[v.guid]])]);
		poe(nota, `---\n${stringify(meta, { lineWidth: 0 })}---\n${f.texto}`);
		documentos.push({ nota: junta(o.pasta, nota), id, caso });
		doc.set(f.guid, { id, f });
	}

	// codificadores
	const cods: Record<string, unknown>[] = [];
	const idsCod = new Set<string>();
	let passagens = 0;
	const escreve = (guidU: string, nome: string, papel: string, tipo: string) => {
		const base = norm(nome).replace(/_/g, "-") || "codificador";
		let id = base;
		for (let i = 2; idsCod.has(id); i++) id = `${base}-${i}`;
		idsCod.add(id);
		cods.push({ id, nome, tipo, papel });
		const linhas: LinhaProposta[] = [];
		const vistas = new Set<string>();
		for (const { id: unidade, f } of doc.values()) {
			for (const s of f.passagens) {
				const a = alvo.get(s.guidCodigo);
				if (s.utilizador !== guidU || !a) continue;
				const e = /\s*\[([^[\]]+)\]$/.exec(s.motivo);
				const porConfirmar = e && norm(e[1]) === norm(POR_CONFIRMAR);
				const motivo = porConfirmar ? s.motivo.slice(0, e.index) : s.motivo;
				const k = [unidade, a.campo, a.codigo, s.pos?.join() ?? "", motivo].join("\u0001");
				if (vistas.has(k)) continue;
				vistas.add(k);
				linhas.push({ unidade, ...a, ...(s.pos ? ancoraDe(f.texto, ...s.pos) : { citacao: "" }), motivo, ...(porConfirmar ? { extra: { Estado: POR_CONFIRMAR } } : {}) });
			}
		}
		passagens += linhas.length;
		poe(`_codificadores/${id}.md`, escreverPropostas({ codificador: id, nome, importado: "REFI-QDA" }, linhas));
	};
	const meu = p.utilizadores.find((u) => u.guid === o.minha);
	escreve(meu ? meu.guid : "\u0001", meu ? meu.nome.replace(MODELO, "") : "Investigador", "final", "humano");
	for (const u of p.utilizadores) if (u !== meu) escreve(u.guid, u.nome.replace(MODELO, ""), "decide", u.nome.endsWith(MODELO) ? "modelo" : "humano");

	// memorandos
	const usados = new Set<string>();
	for (const n of p.notas) {
		const d = doc.get(n.fonte ?? "");
		const c = alvo.get(n.codigo ?? "");
		const meta: Record<string, string> = { tipo: "memorando", ligado_a: d ? (n.pos ? "passagem" : "documento") : c ? "codigo" : "projecto", data: n.data, ...(d ? { unidade: d.id } : c ? { livro: c.campo, codigo: c.codigo } : {}), ...(d && n.pos ? { citacao: d.f.texto.slice(...n.pos).replace(/\s+/g, " ").trim() } : {}) };
		const titulo = n.nome || n.texto.replace(/^#+\s*/, "").replace(/\s+/g, " ").slice(0, 50);
		poe(`${PASTA_MEMOS}/${unico(nomeFicheiro(titulo), usados)}.md`, juntarMeta(/^#\s/.test(n.texto) ? `${n.texto}\n` : `# ${titulo}\n\n${n.texto}\n`, meta));
	}

	const y = stringify({ uniqda: 1, nome: o.nome, descricao: p.descricao || `Importado de um ficheiro REFI-QDA${p.origem ? ` (${p.origem})` : ""}.`, tempo_resolucao: "ano", so_folhas: false, campos, documentos, codificadores: cods }, { lineWidth: 0 });
	poe("_projecto.md", `---\n${y}---\n\n# ${o.nome}\n\nImportado de um ficheiro REFI-QDA. As notas estão em \`documentos/\`.\n`);
	return { ficheiros, documentos: documentos.length, codigos: alvo.size, passagens, memorandos: p.notas.length };
}
