// Linha de comandos do UniQDA, para agentes e para o terminal:
//   uniqda validar <pasta-do-projecto> [--json] [--raiz <vault>]
//   uniqda novo <pasta-do-projecto> --nome "Nome do projecto" [--raiz <vault>]
//   uniqda converter <pasta-do-projecto> --para <pasta-nova>   (unidades em tabelas → passagens das notas de origem)
//   uniqda importar <pasta-do-projecto> --codificador <id> --de <pasta-com-loteNNN.json> [--campos a,b] [--forcar] [--raiz <vault>]
// A pasta do projecto é relativa à raiz do vault (a primeira pasta ascendente com `.obsidian`).

import { promises as fsp, existsSync } from "fs";
import * as path from "path";
import { acrescentarCodificador, carregarProjeto, corpoDaNota, escreverPropostas, Ficheiros, LinhaProposta, livroModelo, nomeBase, resumo } from "./nucleo";
import { MODELO_CODIGOS, MODELO_DADOS, MODELO_PROJECTO, MODELO_PROJECTO_DOCS } from "./modelos";
import { converter } from "./documentos";
import { ESQUEMA_MODELO, lerOrigem, lerRespostaModelo, pedidoAoModelo, comparar, sugerirLivro } from "./importar_codigos";
import { aplicarMudancas, Operacao, Plano, planear, planearImportacao, resumoPlano } from "./gerir_codigos";
import { correrModelo, MODELOS } from "./modelo";
import { codificadoresExportaveis, criarProjecto, exportarQdc, exportarQdpx, lerMemos, lerQdpx } from "./refi";
import { projectoExemplo } from "./exemplo";
import { lerTextoIntegral, textoDaUnidade } from "./codificacao";
import { Alvo, amostraPorLer, camposSugeriveis, correrSugestoes, idSugestoes, juntarSugestoes, prepararPedidos, resumoBalanco } from "./sugerir";

function acharRaiz(inicio: string): string {
	let d = path.resolve(inicio);
	for (;;) {
		if (existsSync(path.join(d, ".obsidian"))) return d;
		const p = path.dirname(d);
		if (p === d) return path.resolve(inicio);
		d = p;
	}
}

function discoFicheiros(raiz: string): Ficheiros {
	const abs = (c: string) => path.join(raiz, c);
	return {
		async ler(c) {
			try {
				return await fsp.readFile(abs(c), "utf8");
			} catch {
				return null;
			}
		},
		async listar(pasta, recursivo) {
			const out: string[] = [];
			const anda = async (rel: string) => {
				let ents;
				try {
					ents = await fsp.readdir(abs(rel), { withFileTypes: true });
				} catch {
					return;
				}
				for (const e of ents) {
					const r = rel ? `${rel}/${e.name}` : e.name;
					if (e.isDirectory()) {
						if (recursivo) await anda(r);
					} else if (e.name.toLowerCase().endsWith(".md")) out.push(r);
				}
			};
			await anda(pasta);
			return out;
		},
	};
}

function opcao(args: string[], nome: string): string | undefined {
	const i = args.indexOf(nome);
	return i >= 0 ? args[i + 1] : undefined;
}

async function main(): Promise<number> {
	const [cmd, ...args] = process.argv.slice(2);
	const raizArg = opcao(args, "--raiz");
	const comValor = ["--raiz", "--nome", "--codificador", "--de", "--campos", "--para", "--livro", "--conjunto", "--modelo", "--renomear", "--mover", "--fundir", "--em", "--unidades", "--amostra", "--codificadores", "--minha"];
	const posicionais = args.filter((a, i) => !a.startsWith("--") && !comValor.includes(args[i - 1] ?? ""));
	const alvo = posicionais[0];
	if (!cmd || !alvo || !["validar", "novo", "importar", "converter", "importar-codigos", "codigo", "sugerir", "exportar", "importar-projecto"].includes(cmd)) {
		console.error('Uso:\n  uniqda validar <pasta-do-projecto> [--json] [--raiz <vault>]\n  uniqda novo <pasta-do-projecto> --nome "Nome" [--documentos | --exemplo] [--raiz <vault>]\n  uniqda converter <pasta-do-projecto> --para <pasta-nova> [--raiz <vault>]\n  uniqda importar <pasta-do-projecto> --codificador <id> --de <pasta-com-loteNNN.json> [--campos a,b] [--forcar]\n  uniqda importar-codigos <pasta-do-projecto> --de <protocolo.md|.csv|.qdc> [--conjunto N --livro <id>] [--modelo gemini|opus] [--gravar]\n  uniqda codigo <pasta-do-projecto> --livro <id> (--renomear A --para B | --mover A --para <pai|topo> | --fundir A --em B) [--gravar]\n  uniqda sugerir <pasta-do-projecto> --modelo gemini|opus (--unidades a,b | --amostra N) [--campos a,b] [--gravar]\n  uniqda exportar <pasta-do-projecto> --para <ficheiro.qdpx|.qdc> [--codificadores a,b|tabelas] [--forcar]\n  uniqda importar-projecto <pasta-nova> --de <ficheiro.qdpx> [--nome "Nome"] [--minha <utilizador>] [--um-livro]');
		return 2;
	}
	const abs = path.resolve(alvo);
	const raiz = raizArg ? path.resolve(raizArg) : acharRaiz(existsSync(abs) ? abs : path.dirname(abs));
	const rel = path.isAbsolute(alvo) ? path.relative(raiz, alvo) : alvo.replace(/^\.\//, "");

	if (cmd === "novo") {
		const nome = opcao(args, "--nome") ?? path.basename(rel);
		const dir = path.join(raiz, rel);
		if (existsSync(path.join(dir, "_projecto.md"))) {
			console.error(`Já existe ${rel}/_projecto.md; não foi alterado.`);
			return 1;
		}
		await fsp.mkdir(path.join(dir, "_codigos"), { recursive: true });
		if (args.includes("--exemplo")) {
			await escreverTodos(raiz, projectoExemplo(rel));
			console.log(`Projecto de exemplo criado em ${rel}.`);
			return 0;
		}
		if (args.includes("--documentos")) {
			await fsp.writeFile(path.join(dir, "_codigos", "codigos.md"), livroModelo("codigos"));
			await fsp.writeFile(path.join(dir, "_projecto.md"), MODELO_PROJECTO_DOCS(nome));
			console.log(`Projecto de documentos criado em ${rel}. Junta as notas em \`documentos\`, no _projecto.md ou na vista «Codificar».`);
			return 0;
		}
		await fsp.mkdir(path.join(dir, "dados"), { recursive: true });
		await fsp.writeFile(path.join(dir, "_projecto.md"), MODELO_PROJECTO(nome));
		await fsp.writeFile(path.join(dir, "_codigos", "temas.md"), MODELO_CODIGOS);
		await fsp.writeFile(path.join(dir, "dados", "exemplo.md"), MODELO_DADOS);
		console.log(`Projecto criado em ${rel}. Edita _projecto.md e _codigos/, apaga dados/exemplo.md e corre: uniqda validar ${rel}`);
		return 0;
	}

	if (cmd === "importar") return importar(raiz, rel, args);
	if (cmd === "converter") return converterProjecto(raiz, rel, args);
	if (cmd === "importar-codigos") return importarCodigos(raiz, rel, args);
	if (cmd === "codigo") return gerirCodigo(raiz, rel, args);
	if (cmd === "sugerir") return sugerir(raiz, rel, args);
	if (cmd === "exportar") return exportar(raiz, rel, args);
	if (cmd === "importar-projecto") return importarProjecto(raiz, rel, args);

	const proj = await carregarProjeto(discoFicheiros(raiz), rel);
	const erros = proj.problemas.filter((p) => p.gravidade === "erro");
	if (args.includes("--json")) {
		console.log(JSON.stringify({ resumo: resumo(proj), erros: erros.length, avisos: proj.problemas.length - erros.length, problemas: proj.problemas }, null, 2));
	} else {
		console.log(resumo(proj));
		const LIM = 60;
		const lista = [...erros, ...proj.problemas.filter((p) => p.gravidade === "aviso")];
		for (const p of lista.slice(0, LIM)) console.log(`${p.gravidade.toUpperCase()}  ${p.ficheiro}${p.linha ? ":" + p.linha : ""}${p.campo ? " [" + p.campo + "]" : ""}  ${p.mensagem}`);
		if (lista.length > LIM) console.log(`… e mais ${lista.length - LIM} (usa --json para a lista completa)`);
	}
	return erros.length ? 1 : 0;
}

/** Mostra o plano e, com --gravar, grava-o, com a versão anterior em `_historico/`. */
async function concluir(raiz: string, rel: string, args: string[], p: Plano): Promise<number> {
	console.log(`${p.rotulo}\n${resumoPlano(p)}\nFicheiros: ${p.mudancas.map((m) => m.caminho).join(", ") || "nenhum"}`);
	if (!args.includes("--gravar")) {
		console.log("Ensaio: nada foi gravado. Repete com --gravar.");
		return 0;
	}
	const abs = (c: string) => path.join(raiz, c);
	const agora = new Date().toISOString();
	await fsp.mkdir(abs(`${rel}/_historico`), { recursive: true });
	await fsp.writeFile(abs(`${rel}/_historico/${agora.replace(/[:T.]/g, "-").replace("Z", "")}.json`), JSON.stringify({ quando: agora, operacao: p.rotulo, ficheiros: p.mudancas.map((m) => ({ caminho: m.caminho, antes: m.antes })) }, null, 1));
	await aplicarMudancas({ ler: discoFicheiros(raiz).ler, escrever: async (c, t) => (await fsp.mkdir(path.dirname(abs(c)), { recursive: true }), fsp.writeFile(abs(c), t)), apagar: (c) => fsp.unlink(abs(c)) }, p.mudancas);
	console.log("Gravado.");
	return 0;
}

async function importarCodigos(raiz: string, rel: string, args: string[]): Promise<number> {
	const de = opcao(args, "--de");
	if (!de) {
		console.error("importar-codigos precisa de --de <ficheiro>.");
		return 2;
	}
	const fs = discoFicheiros(raiz);
	const proj = await carregarProjeto(fs, rel);
	const texto = await fsp.readFile(path.resolve(de), "utf8");
	const m = opcao(args, "--modelo") ? MODELOS.find((x) => x.id === opcao(args, "--modelo")) : null;
	if (m === undefined) {
		console.error("--modelo tem de ser gemini ou opus.");
		return 2;
	}
	const fontes = m ? [lerRespostaModelo(await correrModelo(m, pedidoAoModelo(texto), ESQUEMA_MODELO), texto, m.nome)] : lerOrigem(path.basename(de), texto);
	const n = opcao(args, "--conjunto");
	if (!n) {
		fontes.forEach((f, i) => {
			const livro = sugerirLivro(proj, f);
			const c = comparar(proj.livros.get(livro ?? "") ?? null, f.codigos);
			console.log(`${i + 1}. ${f.sugerida ? "*" : " "} ${f.titulo} (${f.origem}, ${f.codigos.length} códigos)${livro ? ` → livro ${livro}: ${c.itens.filter((x) => x.estado === "novo").length} novos, ${c.itens.filter((x) => x.estado === "igual").length} iguais, ${c.itens.filter((x) => x.estado === "diferente").length} diferentes, ${c.emFalta.length} só no livro` : ""}`);
			if (m) for (const x of f.codigos) console.log(`     ${x.pai ? x.pai + " > " : ""}${x.codigo}  ${x.nome}${x.aviso ? `  ⚠ ${x.aviso}` : ""}`);
		});
		console.log(fontes.length ? "Escolhe um com --conjunto N --livro <id>." : "Não encontrei códigos; experimenta --modelo gemini.");
		return 0;
	}
	const f = fontes[Number(n) - 1];
	const livro = opcao(args, "--livro") ?? (f ? sugerirLivro(proj, f) : null);
	if (!f || !livro) {
		console.error(f ? "Indica o livro de destino com --livro <id>." : `Não há o conjunto ${n}.`);
		return 2;
	}
	const { itens } = comparar(proj.livros.get(livro) ?? null, f.codigos);
	const codigos = itens.filter((x) => x.estado === "novo" && !x.lido.aviso).map((x) => x.lido);
	return concluir(raiz, rel, args, await planearImportacao(fs, rel, [{ livro, campoNovo: proj.livros.has(livro) ? undefined : f.titulo, codigos }], new Map()));
}

async function escreverTodos(raiz: string, l: { caminho: string; texto: string }[]): Promise<void> {
	for (const f of l) {
		const c = path.join(raiz, f.caminho);
		await fsp.mkdir(path.dirname(c), { recursive: true });
		await fsp.writeFile(c, f.texto);
	}
}

/** Exporta o projecto (QDPX) ou só os códigos (QDC), no padrão REFI-QDA. */
async function exportar(raiz: string, rel: string, args: string[]): Promise<number> {
	const para = opcao(args, "--para");
	if (!para || !/\.(qdpx|qdc)$/i.test(para)) {
		console.error("exportar precisa de --para <ficheiro.qdpx|.qdc>.");
		return 2;
	}
	const destino = path.resolve(para);
	if (existsSync(destino) && !args.includes("--forcar")) {
		console.error(`Já existe ${para}; não foi alterado (usa --forcar para substituir).`);
		return 1;
	}
	const fs = discoFicheiros(raiz);
	const proj = await carregarProjeto(fs, rel);
	if (!proj.esquema.campos.length) {
		console.error(`Não foi possível ler o esquema de ${rel}.`);
		return 1;
	}
	if (/\.qdc$/i.test(para)) {
		await fsp.writeFile(destino, exportarQdc(proj));
		console.log(`Livros de códigos exportados para ${para}.`);
		return 0;
	}
	const ha = codificadoresExportaveis(proj);
	const pedidos = opcao(args, "--codificadores")?.split(",").map((x) => (x.trim() === "tabelas" ? "" : x.trim())) ?? ha.map((c) => c.id);
	const mau = pedidos.find((p) => !ha.some((c) => c.id === p));
	if (mau !== undefined) {
		console.error(`«${mau || "tabelas"}» não tem codificações. Há: ${ha.map((c) => c.id || "tabelas").join(", ") || "nenhum"}.`);
		return 1;
	}
	const ti = proj.esquema.revisao?.textoIntegral;
	const { dados, balanco: b } = exportarQdpx(proj, ti ? lerTextoIntegral(await fs.ler(`${rel}/${ti}`)) : new Map(), { codificadores: pedidos, memos: await lerMemos(fs, rel), quando: new Date().toISOString() });
	await fsp.writeFile(destino, dados);
	console.log(`${para}: ${b.fontes} documentos, ${b.codigos} códigos, ${b.passagens} passagens, ${b.memorandos} memorandos.`);
	for (const a of b.avisos) console.log(`Aviso: ${a}.`);
	return 0;
}

/** Cria um projecto novo a partir de um QDPX de outro programa. */
async function importarProjecto(raiz: string, rel: string, args: string[]): Promise<number> {
	const de = opcao(args, "--de");
	if (!de) {
		console.error("importar-projecto precisa de --de <ficheiro.qdpx>.");
		return 2;
	}
	if (existsSync(path.join(raiz, rel))) {
		console.error(`Já existe ${rel}; não foi alterado.`);
		return 1;
	}
	const p = lerQdpx(await fsp.readFile(path.resolve(de)));
	const quer = opcao(args, "--minha");
	const u = quer ? p.utilizadores.find((x) => x.nome === quer) : p.utilizadores.find((x) => x.guid === p.autor);
	if (quer && !u) {
		console.error(`Não há o utilizador «${quer}». Há: ${p.utilizadores.map((x) => x.nome).join(", ")}.`);
		return 1;
	}
	const n = criarProjecto(p, { pasta: rel, nome: opcao(args, "--nome") ?? p.nome, separar: p.separar && !args.includes("--um-livro"), minha: u?.guid ?? "" });
	await escreverTodos(raiz, n.ficheiros);
	console.log(`${rel}: ${n.documentos} documentos, ${n.codigos} códigos, ${n.passagens} passagens de ${p.utilizadores.map((x) => x.nome).join(", ") || "ninguém"}, ${n.memorandos} memorandos.`);
	if (p.avisos.length) console.log(`Não se importou: ${p.avisos.join("; ")}.`);
	return 0;
}

/** Pede sugestões a um modelo. Sem --gravar, diz só o que enviaria. */
async function sugerir(raiz: string, rel: string, args: string[]): Promise<number> {
	const m = MODELOS.find((x) => x.id === opcao(args, "--modelo"));
	const [us, am] = [opcao(args, "--unidades"), Number(opcao(args, "--amostra") ?? 0)];
	if (!m || (!us && !am)) {
		console.error("sugerir precisa de --modelo gemini|opus e de --unidades a,b ou --amostra N.");
		return 2;
	}
	const fs = discoFicheiros(raiz);
	const proj = await carregarProjeto(fs, rel);
	const ti = proj.esquema.revisao?.textoIntegral;
	const integral = ti ? lerTextoIntegral(await fs.ler(`${rel}/${ti}`)) : new Map<string, string>();
	const textos = new Map(proj.registos.map((r) => [r.id, textoDaUnidade(proj, r, integral)]));
	const ids = us ? us.split(",").map((x) => x.trim()) : amostraPorLer(proj, m.id, textos, am);
	const mau = ids.find((i) => !textos.has(i));
	if (mau) {
		console.error(`Não há a unidade «${mau}».`);
		return 1;
	}
	const todos = camposSugeriveis(proj).map((c) => c.id);
	const campos = opcao(args, "--campos")?.split(",").map((x) => x.trim()) ?? todos;
	const semCampo = campos.find((c) => !todos.includes(c));
	if (semCampo) {
		console.error(`«${semCampo}» não é um campo de códigos com livro.`);
		return 1;
	}
	const alvos: Alvo[] = ids.map((u) => ({ unidade: u, ini: 0, fim: textos.get(u)!.length, inteira: true }));
	const ps = prepararPedidos(proj, textos, alvos, campos);
	console.log(`${ids.join(", ")}\n${ps.length} pedidos ao ${m.nome} (${m.modelo}), ${ps.reduce((s, p) => s + p.texto.length, 0)} caracteres ao todo.`);
	if (!args.includes("--gravar")) {
		console.log("Ensaio: nada foi enviado. Repete com --gravar.");
		return 0;
	}
	const id = idSugestoes(m.id);
	const nome = `Sugestões do ${m.nome}`;
	const fp = path.join(raiz, rel, "_projecto.md");
	if (!proj.esquema.codificadores.some((c) => c.id === id)) await fsp.writeFile(fp, acrescentarCodificador(await fsp.readFile(fp, "utf8"), { id, nome, tipo: "modelo", papel: "pista" }));
	const f = path.join(raiz, rel, "_codificadores", `${id}.md`);
	await fsp.mkdir(path.dirname(f), { recursive: true });
	const b = await correrSugestoes({
		proj, textos, alvos, campos, modelo: m.modelo,
		correr: (p, e) => correrModelo(m, p, e),
		gravar: async (l) => {
			const r = juntarSugestoes(await fs.ler(`${rel}/_codificadores/${id}.md`), l, { codificador: id, nome });
			await fsp.writeFile(f, r.texto);
			return r.novas;
		},
		progresso: (p) => console.log(`  ${p.feitos}/${p.total} pedidos, ${p.novas} sugestões`),
	});
	console.log(resumoBalanco(b));
	return b.erro ? 1 : 0;
}

async function gerirCodigo(raiz: string, rel: string, args: string[]): Promise<number> {
	const o = (k: string) => opcao(args, k);
	const [livro, para, em] = [o("--livro"), o("--para"), o("--em")];
	const op: Operacao | null = o("--renomear") && para ? { tipo: "renomear", de: o("--renomear")!, para } : o("--mover") && para ? { tipo: "mover", de: o("--mover")!, pai: para === "topo" ? "" : para } : o("--fundir") && em ? { tipo: "fundir", de: o("--fundir")!, em } : null;
	if (!livro || !op) {
		console.error("codigo precisa de --livro e de uma operação (--renomear A --para B, --mover A --para P, --fundir A --em B).");
		return 2;
	}
	return concluir(raiz, rel, args, await planear(discoFicheiros(raiz), rel, livro, op));
}

/** Cria um projecto de documentos a partir de um de unidades. O projecto de origem não é alterado. */
async function converterProjecto(raiz: string, rel: string, args: string[]): Promise<number> {
	const para = opcao(args, "--para");
	if (!para) {
		console.error("converter precisa de --para <pasta-nova>.");
		return 2;
	}
	const destino = path.join(raiz, para);
	if (existsSync(destino)) {
		console.error(`Já existe ${para}; não foi alterado.`);
		return 1;
	}
	const fs = discoFicheiros(raiz);
	const proj = await carregarProjeto(fs, rel);
	if (!proj.registos.length) {
		console.error(`Sem unidades em ${rel}.`);
		return 1;
	}
	const cFonte = proj.esquema.campos.find((c) => c.papel === "fonte");
	const nomes = new Set(proj.registos.map((r) => /\[\[([^\]|#]+)/.exec(cFonte ? r.v[cFonte.id] ?? "" : "")?.[1].trim() ?? "").filter((x) => x));
	const todas = await fs.listar("", true);
	const notas = new Map<string, { caminho: string; corpo: string }>();
	for (const n of nomes) {
		const l = todas.filter((f) => f === n + ".md" || (!n.includes("/") && nomeBase(f) === n));
		if (l.length > 1) console.warn(`Aviso: há ${l.length} notas «${n}»; usa-se ${l[0]}.`);
		if (l[0]) notas.set(n, { caminho: l[0], corpo: corpoDaNota((await fs.ler(l[0]))!).corpo });
	}
	const cv = converter(proj, notas);
	const campos = proj.esquema.campos.filter((c) => c.tipo === "codigo" || c.papel === "caso" || c.papel === "texto" || c.papel === "tempo");
	const y = [
		"---",
		"uniqda: 1",
		`nome: ${JSON.stringify(proj.esquema.nome)}`,
		`descricao: ${JSON.stringify(proj.esquema.descricao)}`,
		`tempo_resolucao: ${proj.esquema.tempoResolucao}`,
		`so_folhas: ${proj.esquema.soFolhas}`,
		"campos:",
		...campos.map((c) => `  - ${JSON.stringify({ id: c.id, nome: c.nome, tipo: c.tipo, papel: c.papel, ...(c.livro ? { livro: c.livro, multiplo: true } : {}) })}`),
		"documentos:",
		...cv.documentos.map((d) => `  - ${JSON.stringify(d)}`),
		"codificadores:",
		"  - {id: investigador, nome: Investigador, tipo: humano, papel: final}",
		"---",
		"",
		`# ${proj.esquema.nome}`,
		"",
		`Convertido de \`${rel}\`. As passagens com «Estado» «por confirmar» foram ligadas por aproximação.`,
		"",
	];
	await fsp.mkdir(path.join(destino, "_codificadores"), { recursive: true });
	await fsp.cp(path.join(raiz, rel, "_codigos"), path.join(destino, "_codigos"), { recursive: true, filter: (f) => !/\.bak/.test(f) });
	await fsp.writeFile(path.join(destino, "_projecto.md"), y.join("\n"));
	await fsp.writeFile(path.join(destino, "_codificadores", "investigador.md"), escreverPropostas({ codificador: "investigador", nome: "Investigador", convertido_de: rel }, cv.linhas));
	const cel = (x: string) => x.replace(/\|/g, "\\|").replace(/\n/g, " ") || "—";
	await fsp.writeFile(path.join(destino, "_conversao.md"), ["# Conversão", "", ...Object.entries(cv.porTipo).map(([k, n]) => `- ${k}: ${n}`), `- unidades sem nenhum código (não geram passagem): ${cv.semCodigo.length}`, `- unidades sem documento: ${cv.semDocumento.length}`, "", "## Unidades sem código", "", "| Caso | Linha | Unidade | Nota |", "|:--|:--|:--|:--|", ...cv.semCodigo.map((u) => `| ${cel(u.caso)} | ${u.linha} | ${cel(u.texto)} | ${cel(u.nota)} |`), "", "## Unidades sem documento", "", "| Caso | Linha | Unidade |", "|:--|:--|:--|", ...cv.semDocumento.map((u) => `| ${cel(u.caso)} | ${u.linha} | ${cel(u.texto)} |`), ""].join("\n"));
	console.log(`${para}: ${cv.documentos.length} documentos, ${cv.linhas.length} linhas; unidades: ${Object.entries(cv.porTipo).map(([k, n]) => `${n} ${k}`).join(", ")}, ${cv.semCodigo.length} sem código, ${cv.semDocumento.length} sem documento.`);
	return 0;
}

/** Converte as passagens de `codifica.py` (loteNNN.json) em `_codificadores/<id>.md`. */
async function importar(raiz: string, rel: string, args: string[]): Promise<number> {
	const id = opcao(args, "--codificador");
	const de = opcao(args, "--de");
	if (!id || !de) {
		console.error("importar precisa de --codificador <id> e --de <pasta>.");
		return 2;
	}
	const proj = await carregarProjeto(discoFicheiros(raiz), rel);
	if (!proj.esquema.campos.length) {
		console.error(`Não foi possível ler o esquema de ${rel}.`);
		return 1;
	}
	if (!proj.esquema.codificadores.some((c) => c.id === id)) console.warn(`Aviso: «${id}» não está declarado em \`codificadores\` no _projecto.md.`);
	const camposCodigo = new Set(proj.esquema.campos.filter((c) => c.tipo === "codigo").map((c) => c.id));
	const pedidos = opcao(args, "--campos")?.split(",").map((x) => x.trim()).filter((x) => x);
	for (const c of pedidos ?? []) if (!camposCodigo.has(c)) {
		console.error(`«${c}» não é um campo de tipo codigo do projecto.`);
		return 1;
	}
	const ficheiros = (await fsp.readdir(path.resolve(de))).filter((f) => /^lote.*\d\.json$/.test(f)).sort();
	if (!ficheiros.length) {
		console.error(`Nenhum loteNNN.json em ${de}.`);
		return 1;
	}
	const linhas: LinhaProposta[] = [];
	const modelos = new Set<string>();
	const ignorados = new Set<string>();
	const vistas = new Set<string>();
	let porValidar = 0;
	for (const f of ficheiros) {
		const j = JSON.parse(await fsp.readFile(path.join(path.resolve(de), f), "utf8"));
		if (j.modelo) modelos.add(String(j.modelo));
		porValidar += (j.por_validar ?? []).length;
		for (const u of j.unidades ?? []) {
			if (vistas.has(u.id)) continue;
			vistas.add(u.id);
			for (const [k, v] of Object.entries(u)) {
				if (k === "id" || !Array.isArray(v)) continue;
				if (!camposCodigo.has(k) || (pedidos && !pedidos.includes(k))) {
					ignorados.add(k);
					continue;
				}
				const its = v as { codigo?: string; citacao?: string; motivo?: string }[];
				if (!its.length) linhas.push({ unidade: u.id, campo: k, codigo: "", citacao: "", motivo: "" });
				for (const x of its) linhas.push({ unidade: u.id, campo: k, codigo: String(x.codigo ?? ""), citacao: String(x.citacao ?? ""), motivo: String(x.motivo ?? "") });
			}
		}
	}
	const destino = path.join(raiz, rel, "_codificadores", `${id}.md`);
	if (existsSync(destino)) {
		if (!args.includes("--forcar")) {
			console.error(`Já existe ${rel}/_codificadores/${id}.md; não foi alterado (usa --forcar para substituir, com cópia de segurança).`);
			return 1;
		}
		const data = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
		await fsp.copyFile(destino, `${destino}.bak_${data}`);
	}
	await fsp.mkdir(path.dirname(destino), { recursive: true });
	await fsp.writeFile(destino, escreverPropostas({ codificador: id, modelo: [...modelos].join("; "), importado: new Date().toISOString().slice(0, 10), origem: path.resolve(de) }, linhas));
	console.log(`${rel}/_codificadores/${id}.md: ${vistas.size} unidades, ${linhas.length} linhas, ${ficheiros.length} lotes${porValidar ? `; ${porValidar} unidades por validar ignoradas` : ""}${ignorados.size ? `; campos ignorados: ${[...ignorados].join(", ")}` : ""}.`);
	return 0;
}

main().then(
	(c) => process.exit(c),
	(e) => {
		console.error(`Erro: ${(e as Error).message}`);
		process.exit(1);
	},
);
