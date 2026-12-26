// Testes do núcleo do UniQDA. Correm com `npm test` e não precisam do Obsidian.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const saida = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uniqda-"));
await build({ entryPoints: [join(aqui, "../src/nucleo.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(saida, "nucleo.cjs"), logLevel: "error" });
await build({ entryPoints: [join(aqui, "../src/vistas.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(saida, "vistas.cjs"), logLevel: "error" });
const V = (await import(pathToFileURL(join(saida, "vistas.cjs")).href)).default;
const N = (await import(pathToFileURL(join(saida, "nucleo.cjs")).href)).default ?? (await import(pathToFileURL(join(saida, "nucleo.cjs")).href));

/** Ficheiros em memória: { caminho: texto }. */
const mem = (m) => ({
	async ler(c) { return c in m ? m[c] : null; },
	async listar(pasta, rec) {
		const pre = pasta ? pasta + "/" : "";
		return Object.keys(m).filter((p) => p.startsWith(pre) && (rec || !p.slice(pre.length).includes("/")));
	},
});

const PROJ = `---
uniqda: 1
nome: Teste
dados: dados
campos:
  - {id: casa, nome: Casa, tipo: texto, papel: caso, obrigatorio: true}
  - {id: data, nome: Data, tipo: data}
  - {id: tema, nome: Tema, tipo: codigo, livro: temas, colunas: [Tema, Subtema], obrigatorio: true}
  - {id: estado, nome: Estado, tipo: enum, valores: [a, b]}
  - {id: n, nome: N, tipo: numero}
  - {id: rel, nome: Relação, tipo: relacao, alias: [Relacao]}
  - {id: txt, nome: Texto, tipo: texto, papel: texto}
---
`;
const LIVRO = `| Código | Nome | Pai |
|:--|:--|:--|
| A | Alfa | — |
| A1 | Alfa um | A |
| B | Beta | — |
`;
const DADOS = `Texto solto.

| Casa | Data | Tema | Subtema | Estado | N | Relacao | Texto |
|:--|:--|:--|:--|:--|:--|:--|:--|
| X | 1923 | A | A1 | a | 3 | Y:musicos | um \\| dois |
| X | 25 Dez. 1958–6 Jan. 1959 | B | — | b | — | — | [[nota\\|rótulo]] |
| Z | séc. XIX | A | — | a | 2 | W:espaco | três |
`;

const base = { "P/_projecto.md": PROJ, "P/_codigos/temas.md": LIVRO, "P/dados/d1.md": DADOS };

// tabelas Markdown: pipes escapados e em ligações
{
	const t = N.lerTabelasMd(DADOS)[0];
	assert.equal(t.cab.length, 8);
	assert.equal(t.linhas[0].celulas[7], "um | dois", "pipe escapado");
	assert.equal(t.linhas[1].celulas[7], "[[nota|rótulo]]", "pipe dentro de ligação");
	assert.equal(t.linhas[0].n, 5, "número da linha no ficheiro");
}

// projecto válido
{
	const p = await N.carregarProjeto(mem(base), "P");
	assert.equal(p.registos.length, 3);
	assert.deepEqual(p.problemas.filter((x) => x.gravidade === "erro"), [], "sem erros");
	const r0 = p.registos[0];
	assert.equal(r0.caso, "X");
	assert.deepEqual(r0.cods.tema, ["A1"], "colunas em sequência: vale a última preenchida");
	assert.deepEqual(p.registos[1].cods.tema, ["B"]);
	assert.equal(r0.peso, 3);
	assert.equal(p.registos[1].peso, 1, "peso vazio vale 1");
	assert.equal(r0.periodo, "1920s");
	assert.equal(p.registos[1].periodo, "1950s", "primeiro ano de um intervalo");
	assert.equal(p.registos[2].periodo, null);
	assert.ok(p.problemas.some((x) => x.campo === "data" && x.gravidade === "aviso"), "data sem ano é aviso");
	assert.ok(p.problemas.some((x) => x.mensagem.includes("«Y»")), "relação para caso desconhecido é aviso");

	// facetas: o pai conta os filhos
	const fac = N.facetas(p);
	const ft = fac.find((f) => f.id === "tema");
	const c = N.contagens(p.registos, ft, "peso");
	assert.equal(c.get("A"), 5, "A = A1 (3) + A (2)");
	assert.equal(c.get("A1"), 3);
	assert.equal(N.contagens(p.registos, ft, "linhas").get("A"), 2);
	const sel = new Map([["tema", new Set(["A"])]]);
	assert.equal(N.filtrar(p, fac, sel, "").length, 2, "filtrar pelo pai inclui os filhos");
	assert.equal(N.filtrar(p, fac, sel, "três").length, 1, "pesquisa em campos de texto");
	assert.equal(N.filtrar(p, fac, new Map([["_caso", new Set(["X"])]]), "").length, 2);
	assert.deepEqual(N.eixoPeriodos(p.registos, "decada"), ["1920s", "1930s", "1940s", "1950s"], "o eixo não salta décadas");
}

// erros de dados
{
	const m = { ...base, "P/dados/d2.md": `| Casa | Tema | Estado | N |\n|:--|:--|:--|:--|\n| X | ZZ | c | abc |\n| X |  | a | 1 |\n` };
	const p = await N.carregarProjeto(mem(m), "P");
	const msgs = p.problemas.filter((x) => x.gravidade === "erro").map((x) => x.mensagem).join("\n");
	assert.match(msgs, /«ZZ» não existe no livro/);
	assert.match(msgs, /«c» não é um valor admitido/);
	assert.match(msgs, /«abc» não é um número/);
	assert.match(msgs, /obrigatório «Tema» está vazio/);
}

// erros de esquema e de livro
{
	const mau = PROJ.replace("tipo: codigo, livro: temas, colunas: [Tema, Subtema]", "tipo: codigo, colunas: [Tema, Subtema]").replace("{id: n, nome: N, tipo: numero}", "{id: n, nome: N, tipo: numero, papel: tempo}");
	const p = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": mau }), "P");
	const msgs = p.problemas.map((x) => x.mensagem).join("\n");
	assert.match(msgs, /precisa de `livro`/);
	assert.match(msgs, /exige o tipo data/);
	assert.equal(p.registos.length, 0, "esquema inválido não lê dados");

	const ciclo = `| Código | Nome | Pai |\n|:--|:--|:--|\n| A | a | B |\n| B | b | A |\n| A | rep | — |\n| C | c | Q |\n`;
	const p2 = await N.carregarProjeto(mem({ ...base, "P/_codigos/temas.md": ciclo }), "P");
	const m2 = p2.problemas.map((x) => x.mensagem).join("\n");
	assert.match(m2, /repetido/);
	assert.match(m2, /ciclo/);
	assert.match(m2, /pai «Q»/);

	const p3 = await N.carregarProjeto(mem({ "P/_projecto.md": "sem frontmatter" }), "P");
	assert.match(p3.problemas[0].mensagem, /frontmatter/);
	const p4 = await N.carregarProjeto(mem({}), "Q");
	assert.match(p4.problemas[0].mensagem, /Não existe/);
}

// filtro de ficheiros, ficheiros com _ e tabelas não reconhecidas
{
	const proj = PROJ.replace("dados: dados", "dados: dados\nficheiros: ^d[0-9]$");
	const m = { ...base, "P/_projecto.md": proj, "P/dados/d1_sessao.md": DADOS, "P/dados/_x.md": DADOS, "P/dados/d3.md": "| Outra | Coisa |\n|:--|:--|\n| 1 | 2 |\n" };
	const p = await N.carregarProjeto(mem(m), "P");
	assert.equal(p.registos.length, 3);
	assert.equal(p.tabelas, 1, "só a tabela com as colunas obrigatórias conta");
}

// resolução temporal
{
	assert.equal(N.periodoDe("c. 1887", "ano"), "1887");
	assert.equal(N.periodoDe("1901", "seculo"), "séc. XX");
	assert.equal(N.periodoDe("1900", "seculo"), "séc. XIX");
	assert.equal(N.periodoDe("s.d.", "decada"), null);
	assert.equal(N.periodoDe("n.º 12345", "decada"), null, "não confunde números com anos");
}

// escrita: formulário ↔ _projecto.md, e livros de códigos
{
	const com = PROJ.replace("uniqda: 1\n", "uniqda: 1\n# comentário que deve sobreviver\n") + "\n# Corpo\n\nTexto do corpo.\n";
	const f = N.lerProjectoForm(com);
	assert.equal(f.nome, "Teste");
	assert.equal(f.campos.length, 7);
	assert.equal(f.campos[2].colunas, "Tema, Subtema");
	assert.equal(f.campos[3].valores, "a, b");
	// sem alterações, o resultado valida e dá os mesmos dados
	let novo = N.escreverProjecto(com, f);
	assert.deepEqual(N.verificarProjecto(novo).filter((x) => x.gravidade === "erro"), []);
	assert.match(novo, /# comentário que deve sobreviver/, "comentários do frontmatter mantêm-se");
	assert.match(novo, /Texto do corpo\./, "o corpo mantém-se");
	const p1 = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": novo }), "P");
	assert.equal(p1.registos.length, 3);
	assert.deepEqual(p1.registos[0].cods.tema, ["A1"]);
	// alterar: novo campo, nome e marcar obrigatório
	f.nome = "Outro nome";
	f.campos.push({ id: "obs", nome: "Observações", tipo: "texto", papel: "atributo", livro: "", valores: "", multiplo: false, obrigatorio: false, alias: "Notas, Obs", colunas: "" });
	f.ficheiros = "^d[0-9]$";
	novo = N.escreverProjecto(com, f);
	const e = N.lerEsquema(novo, "x").esquema;
	assert.equal(e.nome, "Outro nome");
	assert.equal(e.campos.length, 8);
	assert.deepEqual(e.campos[7].alias, ["Notas", "Obs"]);
	assert.ok(e.ficheiros.test("d1"));
	// um campo inválido é apanhado antes de guardar
	f.campos[7].id = "Maiúscula";
	assert.ok(N.verificarProjecto(N.escreverProjecto(com, f)).some((x) => x.gravidade === "erro"));
	// papéis por tipo
	assert.deepEqual(N.PAPEIS_POR_TIPO.numero, ["peso", "atributo"]);
	// ficheiro sem frontmatter: o formulário vazio gera um frontmatter novo
	const vazio = N.escreverProjecto("", { nome: "N", descricao: "", dados: "dados", recursivo: false, ficheiros: "", tempo_resolucao: "decada", campos: [{ id: "a", nome: "A", tipo: "texto", papel: "texto", livro: "", valores: "", multiplo: false, obrigatorio: false, alias: "", colunas: "" }] });
	assert.deepEqual(N.verificarProjecto(vazio).filter((x) => x.gravidade === "erro"), []);

	// livro: substituir a tabela mantém o texto à volta
	const livro = "# Livro\n\nIntrodução.\n\n" + LIVRO + "\nNota final.\n";
	const cods = [{ codigo: "A", nome: "Alfa | com barra", pai: "", descricao: "d" }, { codigo: "A2", nome: "Dois", pai: "A", descricao: "" }];
	const l2 = N.substituirTabelaLivro(livro, cods);
	assert.match(l2, /Introdução\./);
	assert.match(l2, /Nota final\./);
	assert.ok(!l2.includes("| B |"), "a tabela antiga foi substituída");
	const pr = [];
	const lv = N.lerLivro("t", l2, "t.md", pr);
	assert.deepEqual(pr, []);
	assert.equal(lv.codigos.get("A").nome, "Alfa | com barra", "pipe escapado na escrita e lido de volta");
	assert.equal(lv.codigos.get("A2").pai, "A");
	assert.match(N.substituirTabelaLivro("# só texto\n", cods), /\| A2 \|/, "sem tabela, acrescenta-a");
	// uso dos códigos
	const p = await N.carregarProjeto(mem(base), "P");
	const uso = N.usoDosCodigos(p, "temas");
	assert.equal(uso.get("A1"), 1);
	assert.equal(uso.get("A"), 1);
	assert.equal(uso.get("B"), 1);
}

// vistas gráficas, por papel de campo
{
	const p = await N.carregarProjeto(mem(base), "P");
	const w = (r) => r.peso;
	// continuidade: o nível principal junta A1 em A
	const c = V.continuidade(p, p.registos, "tema", "principal", w);
	assert.deepEqual(c.periodos, ["1920s", "1930s", "1940s", "1950s"]);
	const x = c.casos.find((m) => m.caso === "X");
	assert.equal(x.celulas.A["1920s"], 3, "A1 conta em A no nível principal");
	assert.equal(x.celulas.B["1950s"], 1);
	assert.equal(c.casos.find((m) => m.caso === "Z").semData, 2, "registo sem data fora do eixo");
	const det = V.continuidade(p, p.registos, "tema", "detalhado", w);
	assert.equal(det.casos.find((m) => m.caso === "X").celulas.A1["1920s"], 3);
	assert.ok(!det.casos.find((m) => m.caso === "X").celulas.A, "no nível detalhado, A não recebe A1");
	// composição por tempo
	const co = V.composicao(p, p.registos, "estado", "detalhado", w);
	assert.deepEqual(co.chaves, ["a", "b"], "a ordem dos valores da lista");
	assert.equal(co.casos.find((m) => m.caso === "X").celulas["1950s"].b, 1);
	// rede: a aresta vai de quem traz o recurso para o caso do registo
	const r = V.rede(p.registos, "rel", w);
	const a = r.arestas.find((e) => e.de === "Y" && e.para === "X" && e.natureza === "musicos");
	assert.equal(a.peso, 3);
	assert.equal(r.nos.find((n) => n.codigo === "Y").peso, 0, "caso só nomeado");
	assert.equal(r.nos.find((n) => n.codigo === "Y").emitido, 3);
	// matriz: caso × tema (principal), com totais
	const m = V.matriz(p, p.registos, "_caso", "detalhado", "tema", "principal", w);
	assert.deepEqual(m.linhas, ["X", "Z"]);
	assert.deepEqual(m.colunas, ["A", "B"], "ordem do livro");
	assert.equal(m.celulas.get(V.chaveCelula("X", "A")), 3);
	assert.equal(m.celulas.get(V.chaveCelula("Z", "A")), 2);
	assert.equal(m.totalColuna.get("A"), 5);
	assert.equal(m.maximo, 3);
	assert.equal(V.rotuloChave(p, "tema", "A1"), "A1 Alfa um");
	assert.deepEqual(V.camposDeCodigo(p).map((o) => o.id), ["_caso", "tema", "estado"]);
}

// BOM UTF-8 e CRLF (ficheiros editados no Windows)
{
	const bom = "\uFEFF";
	const p = await N.carregarProjeto(
		mem({
			...base,
			"P/_projecto.md": bom + PROJ,
			"P/_codigos/temas.md": bom + LIVRO,
			"P/dados/d1.md": bom + DADOS.replace(/\n/g, "\r\n"),
		}),
		"P",
	);
	assert.deepEqual(p.problemas.filter((x) => x.gravidade === "erro"), [], "BOM e CRLF não dão erro");
	assert.equal(p.registos.length, 3);
	assert.equal(p.registos[0].cods.tema[0], "A1");
	assert.equal(N.lerProjectoForm(bom + PROJ).nome, "Teste");
	assert.ok(!N.escreverProjecto(bom + PROJ, N.lerProjectoForm(bom + PROJ)).startsWith(bom), "o editor não guarda o BOM");
}

// linha de comandos: criar e validar um projecto novo
{
	const cli = join(aqui, "../scripts/uniqda.cjs");
	const vault = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uniqda-vault-"));
	mkdirSync(join(vault, ".obsidian"));
	execFileSync("node", [cli, "novo", "Meu/Projecto", "--nome", "Meu projecto", "--raiz", vault]);
	const out = execFileSync("node", [cli, "validar", "Meu/Projecto", "--raiz", vault, "--json"]).toString();
	const j = JSON.parse(out);
	assert.equal(j.erros, 0, "o projecto criado por `novo` valida sem erros: " + out);
	assert.match(j.resumo, /1 registos/);
	writeFileSync(join(vault, "Meu/Projecto/dados/exemplo.md"), readFileSync(join(vault, "Meu/Projecto/dados/exemplo.md"), "utf8").replace("| A1 |", "| ZZ |"));
	let codigo = 0;
	try { execFileSync("node", [cli, "validar", "Meu/Projecto", "--raiz", vault], { stdio: "pipe" }); } catch (e) { codigo = e.status; }
	assert.equal(codigo, 1, "um código inexistente dá saída 1");
}

// ---------- 0.2.0: ids, codificadores, regras ----------

const PROJ2 = (extra = "", campoId = "") => `---
uniqda: 1
nome: Cod
dados: dados
campos:
  - {id: obra, nome: Obra, tipo: texto, papel: caso, obrigatorio: true}
${campoId}  - {id: ur, nome: UR, tipo: texto, papel: texto, obrigatorio: true}
  - {id: tema, nome: Tema, tipo: codigo, livro: temas, multiplo: true}
  - {id: reg, nome: Registo, tipo: codigo, livro: reg, multiplo: true, min: 1, max: 3, ramos: {A: [1, 1], B: [0, 2]}}
  - {id: val, nome: Valoração, tipo: codigo, livro: val, min: 1, max: 1}
${extra}---
`;
const LREG = `| Código | Nome | Pai |\n|:--|:--|:--|\n| A | Tom | — |\n| A1 | Cómico | A |\n| A2 | Grave | A |\n| B | Forma | — |\n| B1 | Refrão | B |\n| B2 | Diálogo | B |\n| B3 | Lista | B |\n`;
const LVAL = `| Código | Nome | Pai |\n|:--|:--|:--|\n| X | Exalta | — |\n| Y | Ri | — |\n`;
const D2 = `| Obra | UR | Tema | Registo | Valoração |\n|:--|:--|:--|:--|:--|\n| OB | um | A1 | A1; B1 | X |\n| OB | dois | B | A2 | Y |\n| OC | três | — | A1 | X |\n`;
const COD = `codificadores:\n  - {id: m1, nome: Modelo 1, tipo: modelo, papel: decide}\n  - {id: m2, nome: Modelo 2, papel: decide}\n  - {id: m3, papel: pista}\n`;
const base2 = (proj, extra = {}) => ({ "P/_projecto.md": proj, "P/_codigos/temas.md": LIVRO, "P/_codigos/reg.md": LREG, "P/_codigos/val.md": LVAL, "P/dados/d.md": D2, ...extra });
const erros = (p) => p.problemas.filter((x) => x.gravidade === "erro").map((x) => x.mensagem);
const avisos = (p) => p.problemas.filter((x) => x.gravidade === "aviso").map((x) => x.mensagem);

// esquema: regras, codificadores e revisão lidos
{
	const { esquema, problemas } = N.lerEsquema(PROJ2(COD + "revisao: {confirmar: 0.2, semente: 7}\n"), "_projecto.md");
	assert.deepEqual(problemas.filter((x) => x.gravidade === "erro"), []);
	const reg = esquema.campos.find((c) => c.id === "reg");
	assert.equal(reg.min, 1);
	assert.equal(reg.max, 3);
	assert.deepEqual(reg.ramos, { A: [1, 1], B: [0, 2] });
	assert.deepEqual(esquema.codificadores.map((c) => `${c.id}:${c.tipo}:${c.papel}`), ["m1:modelo:decide", "m2:modelo:decide", "m3:modelo:pista"]);
	assert.deepEqual(esquema.revisao, { pasta: "_revisao", confirmar: 0.2, semente: 7, textoIntegral: undefined });
}
// esquema: erros nas regras e nos codificadores
{
	const mau = (s) => N.lerEsquema(s, "_projecto.md").problemas.filter((x) => x.gravidade === "erro").map((x) => x.mensagem).join(" | ");
	assert.match(mau(PROJ2().replace("min: 1, max: 1}", "min: 1, max: 1, multiplo: true}")), /max: 1/);
	assert.match(mau(PROJ2().replace("min: 1, max: 3", "min: 4, max: 3")), /maior do que/);
	assert.match(mau(PROJ2().replace("B: [0, 2]", "B: [3, 2]")), /ramos\.B/);
	assert.match(mau(PROJ2().replace("min: 1, max: 1}", "min: -1, max: 1}")), /inteiro não negativo/);
	assert.match(mau(PROJ2("codificadores:\n  - {id: a, papel: final}\n  - {id: b, papel: final}\n")), /Só um codificador/);
	assert.match(mau(PROJ2("codificadores:\n  - {id: a}\n  - {id: a}\n")), /repetido/);
	assert.match(mau(PROJ2("codificadores:\n  - {id: A b}\n  - {id: c}\n  - {id: d}\n")), /id inválido/);
	assert.match(mau(PROJ2("codificadores:\n  - {id: a, papel: chefe}\n  - {id: b}\n")), /papel «chefe»/);
	assert.match(mau(PROJ2("", "  - {id: chave, nome: Id, tipo: numero, papel: id}\n")), /papel «id» exige o tipo texto/);
}
// regras: verificarRegras e validação das tabelas
{
	const { esquema } = N.lerEsquema(PROJ2(), "_projecto.md");
	const reg = esquema.campos.find((c) => c.id === "reg");
	const probs = [];
	const livro = N.lerLivro("reg", LREG, "reg.md", probs);
	assert.deepEqual(N.verificarRegras(reg, livro, ["A1", "B1"]), []);
	assert.match(N.verificarRegras(reg, livro, ["A1", "A2"]).join(), /2 códigos do ramo A \(admite 1\)/);
	assert.match(N.verificarRegras(reg, livro, ["B1"]).join(), /0 códigos do ramo A/);
	assert.match(N.verificarRegras(reg, livro, ["A1", "B1", "B2", "B3"]).join(), /máximo 3/);
	assert.match(N.verificarRegras(reg, livro, []).join(), /mínimo 1/);
	assert.deepEqual([...N.folhas(livro)], ["A1", "A2", "B1", "B2", "B3"]);
	const p = await N.carregarProjeto(mem(base2(PROJ2(), { "P/dados/d.md": D2 + "| OC | quatro | — | A1; A2 | — |\n" })), "P");
	const e = erros(p).join(" | ");
	assert.match(e, /ramo A \(admite 1\)/, "a tabela de dados viola o ramo A");
	assert.match(e, /Valoração: tem 0 códigos \(mínimo 1\)/, "campo vazio com min 1");
	assert.equal(erros(p).length, 2, e);
}
// ids derivados e explícitos
{
	const p = await N.carregarProjeto(mem(base2(PROJ2(COD))), "P");
	assert.deepEqual(p.registos.map((r) => r.id), ["OB-001", "OB-002", "OC-001"]);
	assert.ok(avisos(p).some((m) => /ids derivam da ordem/.test(m)), "aviso de ids derivados com codificadores");
	const sem = await N.carregarProjeto(mem(base2(PROJ2())), "P");
	assert.ok(!avisos(sem).some((m) => /ids derivam/.test(m)), "sem codificadores não há aviso de ids");
	const PI = PROJ2("", "  - {id: chave, nome: Id, tipo: texto, papel: id}\n");
	const DI = `| Obra | Id | UR | Tema | Registo | Valoração |\n|:--|:--|:--|:--|:--|:--|\n| OB | u1 | um | A1 | A1 | X |\n| OB | u2 | dois | A1 | A1 | X |\n| OC | u1 | três | A1 | A1 | X |\n| OC | — | quatro | A1 | A1 | X |\n`;
	const q = await N.carregarProjeto(mem(base2(PI, { "P/dados/d.md": DI })), "P");
	assert.deepEqual(q.registos.map((r) => r.id), ["u1", "u2", "u1", ""]);
	const eq = erros(q).join(" | ");
	assert.match(eq, /O id «u1» repete/);
	assert.match(eq, /não tem id/);
}
// propostas dos codificadores
{
	const M1 = `---\nmodelo: x\n---\n\n| Unidade | Campo | Código | Citação | Motivo |\n|:--|:--|:--|:--|:--|\n| OB-001 | tema | A1 | um | m |\n| OB-001 | reg | A1 | um | m |\n| OB-001 | reg | B1 | um \\| dois | m |\n| OB-001 | val | — | — | — |\n| OB-002 | reg | A1 | dois | m |\n| OB-002 | reg | A2 | dois | m |\n| OB-002 | tema | A | dois | ramo |\n| OB-002 | tema | ZZ | dois | inexistente |\n| XX-009 | tema | A1 | x | unidade má |\n| OB-002 | ur | A1 | x | campo mau |\n`;
	const p = await N.carregarProjeto(mem(base2(PROJ2(COD), { "P/_codificadores/m1.md": M1, "P/_codificadores/m2.md": M1.split("\n").slice(0, 8).join("\n") + "\n" })), "P");
	const m1 = p.propostas.get("m1");
	assert.deepEqual(m1.get("OB-001").get("reg").map((x) => x.codigo), ["A1", "B1"]);
	assert.equal(m1.get("OB-001").get("reg")[1].citacao, "um | dois", "| escapado na citação");
	assert.deepEqual(m1.get("OB-001").get("val"), [], "«—» = codificou e não atribuiu");
	assert.equal(m1.get("OC-001"), undefined, "unidade não codificada fica ausente");
	assert.deepEqual(m1.get("OB-002").get("tema").map((x) => x.codigo), ["A"], "o código com filhos conserva-se, com erro; o inexistente fica órfão");
	assert.deepEqual(p.orfas.get("m1").map((l) => l.codigo + "@" + l.unidade), ["ZZ@OB-002", "A1@XX-009", "A1@OB-002"]);
	const e = erros(p).join(" | ");
	assert.match(e, /«A» tem filhos/);
	assert.match(e, /«ZZ» não existe no livro/);
	assert.match(e, /unidade «XX-009» não existe/);
	assert.match(e, /«ur» não é um campo de tipo codigo/);
	const a = avisos(p).join(" | ");
	assert.match(a, /OB-002: Registo: tem 2 códigos do ramo A/, "regras nas propostas são aviso");
	assert.match(a, /OB-001: Valoração: tem 0 códigos/);
	assert.match(a, /«m3» ainda não tem propostas/);
	// ida e volta: escreverPropostas → lerPropostas
	const txt = N.escreverPropostas({ modelo: "y" }, [
		{ unidade: "OB-001", campo: "tema", codigo: "A1", citacao: "a | b", motivo: "linha\nnova" },
		{ unidade: "OB-001", campo: "val", codigo: "", citacao: "", motivo: "" },
	]);
	const q = await N.carregarProjeto(mem(base2(PROJ2(COD), { "P/_codificadores/m1.md": txt })), "P");
	const r = q.propostas.get("m1").get("OB-001");
	assert.equal(r.get("tema")[0].citacao, "a | b");
	assert.equal(r.get("tema")[0].motivo, "linha nova");
	assert.deepEqual(r.get("val"), []);
}
// editor: as regras sobrevivem a ler e escrever o formulário
{
	const t = PROJ2(COD);
	const f = N.lerProjectoForm(t);
	const reg = f.campos.find((c) => c.id === "reg");
	assert.equal(reg.ramos, "A: 1-1, B: 0-2");
	const t2 = N.escreverProjecto(t, f);
	const { esquema } = N.lerEsquema(t2, "_projecto.md");
	assert.deepEqual(esquema.campos.find((c) => c.id === "reg").ramos, { A: [1, 1], B: [0, 2] });
	assert.equal(esquema.campos.find((c) => c.id === "val").max, 1);
	assert.equal(esquema.codificadores.length, 3, "o editor mantém os codificadores");
}
// linha de comandos: importar passagens
{
	const cli = join(aqui, "../scripts/uniqda.cjs");
	const vault = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uniqda-imp-"));
	mkdirSync(join(vault, ".obsidian"));
	for (const [k, v] of Object.entries(base2(PROJ2(COD)))) {
		mkdirSync(dirname(join(vault, k)), { recursive: true });
		writeFileSync(join(vault, k), v);
	}
	const lotes = join(vault, "lotes");
	mkdirSync(lotes);
	writeFileSync(join(lotes, "lote001.json"), JSON.stringify({ modelo: "ollama:x", unidades: [{ id: "OB-001", tema: [{ codigo: "A1", citacao: "um", motivo: "m" }], reg: [{ codigo: "A1", citacao: "um", motivo: "m" }], val: [], extra: [] }], por_validar: ["OB-002"] }));
	writeFileSync(join(lotes, "lote002.json"), JSON.stringify({ modelo: "ollama:x", unidades: [{ id: "OC-001", tema: [], reg: [{ codigo: "A1", citacao: "três", motivo: "m" }], val: [{ codigo: "X", citacao: "três", motivo: "m" }] }], por_validar: [] }));
	writeFileSync(join(lotes, "lote002.erro.txt"), "x");
	const out = execFileSync("node", [cli, "importar", "P", "--codificador", "m1", "--de", lotes, "--raiz", vault]).toString();
	assert.match(out, /2 unidades, 6 linhas, 2 lotes; 1 unidades por validar ignoradas; campos ignorados: extra/);
	const txt = readFileSync(join(vault, "P/_codificadores/m1.md"), "utf8");
	assert.match(txt, /modelo: "ollama:x"/);
	assert.match(txt, /\| OB-001 \| val \| — \| — \| — \|/);
	let codigo = 0;
	try { execFileSync("node", [cli, "importar", "P", "--codificador", "m1", "--de", lotes, "--raiz", vault], { stdio: "pipe" }); } catch (e) { codigo = e.status; }
	assert.equal(codigo, 1, "não sobrescreve sem --forcar");
	execFileSync("node", [cli, "importar", "P", "--codificador", "m1", "--de", lotes, "--raiz", vault, "--forcar"]);
	assert.ok(readdirSync(join(vault, "P/_codificadores")).some((f) => f.startsWith("m1.md.bak_")), "--forcar faz cópia");
	const j = JSON.parse(execFileSync("node", [cli, "validar", "P", "--raiz", vault, "--json"]).toString());
	assert.equal(j.erros, 0, JSON.stringify(j.problemas.filter((x) => x.gravidade === "erro")));
}

// acordo entre codificadores (valores calculados à mão)
{
	await build({ entryPoints: [join(aqui, "../src/acordo.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(saida, "acordo.cjs"), logLevel: "error" });
	const A = (await import(pathToFileURL(join(saida, "acordo.cjs")).href)).default;
	assert.equal(A.jaccard(["a", "b"], ["b", "c"]), 1 / 3);
	assert.equal(A.jaccard([], []), 1);
	assert.equal(A.tipoDiscordancia(["a", "b"], ["a"]), "aContemB");
	assert.equal(A.tipoDiscordancia(["a"], ["a", "b"]), "bContemA");
	assert.equal(A.tipoDiscordancia(["a", "b"], ["b", "c"]), "parcial");
	assert.equal(A.tipoDiscordancia(["a"], ["c"]), "disjuntos");
	assert.equal(A.distanciaMasi(["a"], ["a"]), 0);
	assert.ok(Math.abs(A.distanciaMasi(["a", "b"], ["a"]) - (1 - 0.5 * 2 / 3)) < 1e-12);
	assert.ok(Math.abs(A.distanciaMasi(["a", "b"], ["b", "c"]) - (1 - (1 / 3) * (1 / 3))) < 1e-12);
	assert.equal(A.distanciaMasi(["a"], ["c"]), 1);
	assert.equal(A.distanciaMasi([], []), 0);
	const lin = (u, c, cods) => (cods.length ? cods.map((x) => `| ${u} | ${c} | ${x} | — | — |`) : [`| ${u} | ${c} | — | — | — |`]).join("\n");
	const cod = (linhas) => `| Unidade | Campo | Código | Citação | Motivo |\n|:--|:--|:--|:--|:--|\n${linhas.join("\n")}\n`;
	const m1 = cod([lin("OB-001", "tema", ["A1"]), lin("OB-002", "tema", ["A1", "B"]), lin("OC-001", "tema", ["B"])]);
	const m2 = cod([lin("OB-001", "tema", ["A1"]), lin("OB-002", "tema", ["A1"]), lin("OC-001", "tema", [])]);
	const m3 = cod([lin("OB-001", "tema", ["B"]), lin("OB-002", "tema", ["A1"])]);
	const p = await N.carregarProjeto(mem(base2(PROJ2(COD), { "P/_codificadores/m1.md": m1, "P/_codificadores/m2.md": m2, "P/_codificadores/m3.md": m3 })), "P");
	assert.deepEqual(erros(p), []);
	const r = A.acordoPar(p, "m1", "m2", "tema");
	assert.equal(r.n, 3);
	assert.equal(r.tipos.igual, 1);
	assert.equal(r.tipos.aContemB, 2, "{A1,B}⊃{A1} e {B}⊃∅");
	assert.ok(Math.abs(r.jaccard - (1 + 0.5 + 0) / 3) < 1e-12);
	assert.deepEqual(r.discordantes, ["OB-002", "OC-001"]);
	assert.equal(A.acordoPar(p, "m1", "m3", "tema").n, 2, "OC-001 sem passagem de m3 fica de fora");
	const pd = A.padroes(p, ["m1", "m2", "m3"], "tema");
	assert.deepEqual([pd.n, pd.unanime, pd.maioria, pd.semMaioria], [2, 0, 2, 0]);
	assert.deepEqual(pd.isolados, { m1: 1, m2: 0, m3: 1 });
	assert.deepEqual(A.matrizCodigos(p, "m1", "m2", "tema").map((l) => [l.codigo, l.ambos, l.soA, l.soB]), [["A1", 2, 0, 0], ["B", 0, 2, 0]]);
	// α-MASI: dois codificadores, duas unidades, valores {a} {a} | {a} {b}: Do = (0+0 + 1+1)/4 ; De sobre os 4 valores
	const al = A.alfaMasi(p, ["m2", "m3"], "tema");
	// m2: OB-001 {A1}, OB-002 {A1}; m3: OB-001 {B}, OB-002 {A1} → valores A1,B | A1,A1
	const Do = (2 * 1) / 4;
	const De = (2 * 3 * 1 * 1) / (4 * 3); // pares ordenados A1–B: 3 A1 × 1 B × 2 sentidos, distância 1
	assert.ok(Math.abs(al.alfa - (1 - Do / De)) < 1e-12, String(al.alfa));
	assert.match(A.acordoMarkdown(p, ["tema"], ["m1", "m2", "m3"], true), /\| Tema \| Modelo 1 × Modelo 2 \| 3 \| 33 % \|/);
}

// codificação por segmentos e escrita nas tabelas
{
	await build({ entryPoints: [join(aqui, "../src/codificacao.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(saida, "codif.cjs"), logLevel: "error" });
	await build({ entryPoints: [join(aqui, "../src/revisao.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(saida, "rev.cjs"), logLevel: "error" });
	const C = (await import(pathToFileURL(join(saida, "codif.cjs")).href)).default;
	const R = (await import(pathToFileURL(join(saida, "rev.cjs")).href)).default;
	assert.deepEqual(C.localizar("Vamos vêr tocar / Com animação", "vêr tocar"), [6, 15]);
	assert.deepEqual(C.localizar("a  b\n c", "a b c"), [0, 7], "espaços normalizados");
	assert.equal(C.localizar("abc", "zz"), null);
	const PF = PROJ2(COD.replace("  - {id: m3, papel: pista}\n", "  - {id: eu, nome: Eu, tipo: humano, papel: final}\n"));
	const p = await N.carregarProjeto(mem(base2(PF)), "P");
	assert.deepEqual(erros(p), []);
	assert.equal(C.idFinal(p), "eu");
	assert.ok(p.propostas.has("eu"), "o final sem ficheiro começa vazio, sem aviso");
	assert.ok(C.aplicarCodigo(p, "eu", "OB-001", "tema", "A1", "um"));
	assert.ok(!C.aplicarCodigo(p, "eu", "OB-001", "tema", "A1", "um"), "repetido não entra");
	C.aplicarCodigo(p, "eu", "OB-001", "tema", "A1", "");
	C.aplicarCodigo(p, "eu", "OB-001", "reg", "A1", "um");
	C.marcarSemCodigos(p, "eu", "OB-002", "val");
	assert.deepEqual(C.codigosDe(p, "eu", "OB-001", "tema"), ["A1"]);
	const segs = C.segmentosDe(p, "eu", "OB-001", "um");
	assert.deepEqual(segs.map((s) => [s.codigo, s.ini, s.fim]), [["A1", 0, 2], ["A1", 0, 2], ["A1", 0, 2]]);
	assert.equal(C.retirarCodigo(p, "eu", "OB-001", "tema", "A1", "um"), 1);
	assert.equal(C.retirarCodigo(p, "eu", "OB-001", "tema", "A1"), 1);
	assert.equal(C.codigosDe(p, "eu", "OB-001", "tema"), null, "sem códigos depois de retirar = por codificar");
	// serializar e voltar a ler
	C.aplicarCodigo(p, "eu", "OC-001", "tema", "A1", "três | x", "nota");
	const txt = C.serializar(p, "eu", { codificador: "eu" });
	const q = await N.carregarProjeto(mem(base2(PF, { "P/_codificadores/eu.md": txt })), "P");
	assert.deepEqual(erros(q), []);
	assert.deepEqual(q.propostas.get("eu").get("OC-001").get("tema"), [{ codigo: "A1", citacao: "três | x", motivo: "nota" }]);
	assert.deepEqual(q.propostas.get("eu").get("OB-002").get("val"), []);
	// importar das tabelas
	const r = await N.carregarProjeto(mem(base2(PF)), "P");
	assert.equal(C.importarDasTabelas(r, "eu"), 9);
	assert.deepEqual(C.codigosDe(r, "eu", "OB-001", "reg"), ["A1", "B1"]);
	// cores e inserção no livro
	const livro = N.lerLivro("reg", LREG, "reg.md", []);
	const cores = C.coresDoLivro(livro);
	assert.match(cores.get("A1"), /^#[0-9a-f]{6}$/);
	assert.notEqual(cores.get("A"), cores.get("B"));
	assert.deepEqual(C.inserirNoLivro(livro, { codigo: "A3", nome: "x", pai: "A", descricao: "" }).map((c) => c.codigo), ["A", "A1", "A2", "A3", "B", "B1", "B2", "B3"]);
	// escrever células sem tocar no resto
	const T = "Antes.\n\n| Obra | UR | Tema | Fonte |\n|:--|:--|:--|:--|\n| OB | um \\| dois | A1 | [[x|y]] |\n| OB | três | — | — |\n\nDepois.\n";
	const campoTema = N.lerEsquema(PROJ2(), "x").esquema.campos.find((c) => c.id === "tema");
	const w = R.escreverCelulaCodigos(T, 6, campoTema, ["A1", "B"]);
	assert.equal(w.erro, undefined);
	assert.equal(w.texto, T.replace("| OB | três | — | — |", "| OB | três | A1; B | — |"), "só muda a célula do tema");
	const w2 = R.escreverCelulaCodigos(T, 5, campoTema, []);
	assert.equal(w2.texto, T.replace("| um \\| dois | A1 | [[x|y]] |", "| um \\| dois | — | [[x|y]] |"));
	const campoVal = N.lerEsquema(PROJ2(), "x").esquema.campos.find((c) => c.id === "val");
	const w3 = R.escreverCelulaCodigos(T, 5, campoVal, ["X"]);
	assert.equal(w3.texto, T.replace("| Fonte |\n", "| Fonte | Valoração |\n").replace(":--|\n| OB | um", ":--| :-- |\n| OB | um").replace("[[x|y]] |\n", "[[x|y]] | X |\n").replace("| — | — |\n", "| — | — | — |\n"), "coluna nova no fim");
	const lido = N.lerTabelasMd(w3.texto)[0];
	assert.deepEqual(lido.cab, ["Obra", "UR", "Tema", "Fonte", "Valoração"]);
	assert.deepEqual(lido.linhas.map((l) => l.celulas[4]), ["X", "—"]);
	assert.match(R.escreverCelulaCodigos(T, 1, campoTema, ["A1"]).erro, /não pertence/);
	const crlf = T.replace(/\n/g, "\r\n");
	assert.ok(R.escreverCelulaCodigos(crlf, 6, campoTema, ["B"]).texto.includes("| OB | três | B | — |\r\n"), "mantém CRLF");
	// acrescentar codificador ao esquema
	const t2 = N.acrescentarCodificador(PROJ2(COD), { id: "eu", nome: "Eu", tipo: "humano", papel: "final" });
	assert.deepEqual(N.lerEsquema(t2, "x").esquema.codificadores.map((c) => c.id + ":" + c.papel), ["m1:decide", "m2:decide", "m3:pista", "eu:final"]);
	const t3 = N.acrescentarCodificador(PROJ2(), { id: "eu", nome: "Eu", tipo: "humano", papel: "final" });
	assert.equal(N.lerEsquema(t3, "x").esquema.codificadores.length, 1);
	// cor no livro: lida e reescrita
	const LC = N.substituirTabelaLivro(LREG, [...livro.ordem.map((k) => livro.codigos.get(k)), { codigo: "C", nome: "Cor", pai: "", descricao: "", cor: "#123456" }]);
	assert.equal(N.lerLivro("reg", LC, "x", []).codigos.get("C").cor, "#123456");
}

// ---------- integridade da codificação (fase 0) ----------
{
	await build({ entryPoints: [join(aqui, "../src/codificacao.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(saida, "codif0.cjs"), logLevel: "error" });
	const C = (await import(pathToFileURL(join(saida, "codif0.cjs")).href)).default;
	const PF = PROJ2(COD.replace("  - {id: m3, papel: pista}\n", "  - {id: eu, nome: Eu, tipo: humano, papel: final}\n"));
	const F = "P/_codificadores/eu.md";
	const CAB = "| Unidade | Campo | Código | Citação | Motivo |\n|:--|:--|:--|:--|:--|\n";
	const carrega = (t, extra = {}) => N.carregarProjeto(mem(base2(PF, { [F]: t, ...extra })), "P");

	// D1: o código aplicado ganha um filho → a codificação conserva-se
	const t0 = CAB + "| OB-001 | reg | B1 | um | nota minha |\n";
	const comFilho = LREG.replace(/\s*$/, "\n") + "| B1a | Filho | B1 | x |\n";
	const livroReg = Object.keys(base2(PF)).find((k) => k.includes("_codigos") && base2(PF)[k] === LREG);
	const p1 = await carrega(t0, { [livroReg]: comFilho });
	assert.match(erros(p1).join("\n"), /«B1» tem filhos/, "continua a ser assinalado");
	assert.match(C.regravar(t0, p1, "eu", {}), /\| OB-001 \| reg \| B1 \| um \| nota minha \|/, "D1: a linha não se perde");

	// D2: unidade, campo ou código desconhecidos → linhas conservadas tal como estavam, com colunas e texto à volta
	const t2 = `---\nmodelo: "x"\nmeu: 3\n---\n\nTexto meu.\n\n| Unidade | Campo | Código | Citação | Motivo | Cor |\n|:--|:--|:--|:--|:--|:--|\n| ZZ-9 | tema | A1 | a \\| b | m | azul |\n| OB-001 | tema | QQ | um | — | — |\n| OB-001 | tema | A1 | um | — | verde |\n\nDepois.\n`;
	const p2 = await carrega(t2);
	assert.equal(p2.orfas.get("eu").length, 2);
	const g2 = C.regravar(t2, p2, "eu", { actualizado: "hoje" });
	for (const x of ["| ZZ-9 | tema | A1 | a \\| b | m | azul |", "| OB-001 | tema | QQ | um |", "| OB-001 | tema | A1 | um | — | verde |", "Texto meu.", "Depois.", "meu: 3", "actualizado"]) assert.ok(g2.includes(x), `D2: conserva «${x}»\n${g2}`);
	assert.equal(C.regravar(g2, await carrega(g2), "eu", { actualizado: "hoje" }), g2, "regravar é idempotente");

	// D3: citação repetida, com posição e contexto
	const T = "bis bis\nrefrão aqui\nverso\nrefrão aqui\nfim";
	const seg = C.ancoraDe(T, 26, 37);
	assert.equal(seg.citacao, "refrão aqui");
	const p3 = await carrega(CAB);
	assert.ok(C.aplicarCodigo(p3, "eu", "OB-001", "tema", "A1", seg));
	assert.ok(C.aplicarCodigo(p3, "eu", "OB-001", "tema", "A1", C.ancoraDe(T, 8, 19)), "a outra ocorrência é outro segmento");
	assert.ok(!C.aplicarCodigo(p3, "eu", "OB-001", "tema", "A1", seg), "a mesma não entra duas vezes");
	const g3 = C.regravar(CAB, p3, "eu", {});
	const q3 = await carrega(g3);
	assert.deepEqual(C.segmentosDe(q3, "eu", "OB-001", T).map((s) => [s.ini, s.fim, s.perdido, s.ambiguo]), [[26, 37, false, false], [8, 19, false, false]], "D3");
	const T2 = "Linha nova no início.\n" + T; // o texto mudou: religa pelo contexto
	assert.deepEqual(C.segmentosDe(q3, "eu", "OB-001", T2).map((s) => s.ini), [48, 30]);
	assert.ok(C.segmentosDe(await carrega(CAB + "| OB-001 | tema | A1 | refrão aqui | — |\n"), "eu", "OB-001", T)[0].ambiguo, "sem posição, a repetição assinala-se");
	const s3 = C.segmentosDe(q3, "eu", "OB-001", T)[0];
	assert.equal(C.retirarCodigo(q3, "eu", "OB-001", "tema", "A1", s3.ref), 1, "retira só aquele segmento");
	assert.deepEqual(C.segmentosDe(q3, "eu", "OB-001", T).map((s) => s.ini), [8]);
	const q4 = await carrega(CAB);
	C.aplicarCodigo(q4, "eu", "OB-001", "tema", "A1", C.ancoraDe("a — b", 2, 3));
	assert.equal(C.segmentosDe(await carrega(C.regravar(CAB, q4, "eu", {})), "eu", "OB-001", "a — b")[0].ini, 2, "um travessão codificado não vira unidade inteira");

	// D8: o ficheiro mudou fora do plugin → junta as duas versões
	const base = CAB + "| OB-001 | tema | A1 | um | — |\n| OB-002 | tema | A1 | dois | — |\n";
	const meu = await carrega(base);
	C.aplicarCodigo(meu, "eu", "OC-001", "tema", "B", "três");
	const deles = CAB + "| OB-001 | tema | A1 | um | — |\n| OB-001 | tema | B | fora | — |\n";
	const g8 = C.regravar(deles, meu, "eu", {}, base);
	assert.ok(g8.includes("| OC-001 | tema | B | três |") && g8.includes("| OB-001 | tema | B | fora |"), "D8: ficam as duas alterações");
	assert.ok(!g8.includes("dois"), "D8: a linha apagada fora fica apagada");
	assert.ok(C.regravar("", meu, "eu", {}, base).includes("dois"), "D8: ficheiro vazio (sincronização a meio) não apaga nada");
	assert.ok(C.regravar(null, meu, "eu", {}, base).includes("dois"));

	// D5: anular e refazer
	const h = new C.Historico();
	const pu = await carrega(base);
	const fazer = (rot, f) => { const a = C.linhasDe(pu, "eu"); f(); h.registar(rot, a, C.linhasDe(pu, "eu")); };
	const ini = C.serializar(pu, "eu", {});
	fazer("aplicar", () => C.aplicarCodigo(pu, "eu", "OC-001", "tema", "B", "três"));
	fazer("retirar", () => C.retirarCodigo(pu, "eu", "OB-001", "tema", "A1"));
	const fim = C.serializar(pu, "eu", {});
	assert.equal(h.anular(pu, "eu").rotulo, "retirar");
	assert.equal(h.anular(pu, "eu").rotulo, "aplicar");
	assert.equal(C.serializar(pu, "eu", {}), ini);
	assert.equal(h.anular(pu, "eu"), null);
	h.refazer(pu, "eu"); h.refazer(pu, "eu");
	assert.equal(C.serializar(pu, "eu", {}), fim);

	// gráficos com os códigos de um codificador
	const pg = await carrega(CAB + "| OB-001 | tema | B | um | — |\n| OB-001 | reg | — | — | — |\n");
	const vg = C.comCodigosDe(pg, "eu");
	assert.deepEqual(vg.registos.map((r) => [r.id, r.cods.tema, r.cods.reg, r.cods.val]), [["OB-001", ["B"], undefined, undefined]], "só as unidades e os códigos dele");
	assert.deepEqual([pg.registos.length, pg.registos[0].cods.tema], [3, ["A1"]], "o projecto original não muda");

	// percentagens da matriz: OB tem 2 unidades (temas A1 e B), OC uma sem tema
	const mz = V.matriz(pg, pg.registos, V.CASO, "detalhado", "tema", "detalhado", () => 1);
	assert.equal(V.percentagem(mz, "OB", "A1", "linha"), 50);
	assert.equal(V.percentagem(mz, "OB", "A1", "coluna"), 100);
	assert.deepEqual([mz.baseLinha.get("OB"), mz.baseLinha.get("OC") ?? 0, mz.baseLinhas, mz.baseColunas], [2, 1, 3, 2], "a base inclui as unidades sem tema");

	// caminhos «PAI:FILHO»
	const prs = [];
	const lc = N.lerLivro("c", "| Código | Nome | Descrição |\n|:--|:--|:--|\n| XYZ | Topo | — |\n| XYZ:ABC | Filho | — |\n| M:N:O | Neto | — |\n", "c.md", prs);
	assert.deepEqual(lc.ordem, ["XYZ", "XYZ:ABC", "M", "M:N", "M:N:O"], "os pais em falta criam-se");
	assert.deepEqual(lc.ordem.map((k) => lc.codigos.get(k).pai), ["", "XYZ", "", "M", "M:N"]);
	assert.deepEqual(prs.filter((x) => x.gravidade === "erro"), []);
	assert.equal(N.resolverCodigo(lc, "XYZ:ABC"), "XYZ:ABC");
	const lr = N.lerLivro("reg", LREG, "", []);
	assert.equal(N.resolverCodigo(lr, "B:B1"), "B1", "caminho de um livro antigo, com coluna Pai");
	assert.equal(N.resolverCodigo(lr, "A:B1"), null);
	assert.equal(N.caminhoDe(lr, "B1"), "B:B1");
	assert.equal(N.caminhoDe(lc, "M:N:O"), "M:N:O");
	const pc = await carrega(CAB + "| OB-001 | reg | B:B1 | um | — |\n");
	assert.deepEqual(C.codigosDe(pc, "eu", "OB-001", "reg"), ["B1"], "a codificação aceita o caminho");
	// criar pelo texto escrito
	assert.deepEqual(C.codigoNovo(lc, "XYZ:Novo tema").map((c) => [c.codigo, c.nome, c.pai]), [["XYZ:Novo tema", "Novo tema", "XYZ"]]);
	assert.deepEqual(C.codigoNovo(lc, "P:Q").map((c) => c.codigo), ["P", "P:Q"]);
	assert.deepEqual(C.codigoNovo(lr, "B:Ironia").map((c) => [c.codigo, c.nome, c.pai]), [["B4", "Ironia", "B"]], "livro numerado: segue a numeração");
	assert.deepEqual(C.codigoNovo(lr, "Outro").map((c) => [c.codigo, c.pai]), [["C", ""]]);
	assert.equal(C.codigoNovo(lc, "XYZ:ABC").length, 0, "já existe");
	// so_folhas: false admite códigos com filhos
	const p7 = await N.carregarProjeto(mem(base2(PF.replace("dados: dados", "dados: dados\nso_folhas: false"), { [F]: CAB + "| OB-001 | reg | A | um | — |\n" })), "P");
	assert.ok(!erros(p7).join("\n").includes("tem filhos"));
	// colunas próprias do investigador no livro
	const lx = "| Código | Nome | Pai | Descrição | Exemplo |\n|:--|:--|:--|:--|:--|\n| A | a | — | d | ex 1 |\n";
	const lvx = N.lerLivro("x", lx, "", []);
	assert.equal(N.substituirTabelaLivro(lx, [...lvx.codigos.values()]), lx, "colunas extra do livro conservadas");
}

// ---------- documentos (fase 3) ----------
{
	for (const m of ["codificacao", "documentos"]) await build({ entryPoints: [join(aqui, `../src/${m}.ts`)], bundle: true, platform: "node", format: "cjs", outfile: join(saida, `${m}3.cjs`), logLevel: "error" });
	const C = (await import(pathToFileURL(join(saida, "codificacao3.cjs")).href)).default;
	const D = (await import(pathToFileURL(join(saida, "documentos3.cjs")).href)).default;
	const PD = `---\nuniqda: 1\nnome: Docs\nso_folhas: false\ncampos:\n  - {id: quem, nome: Entrevistado, tipo: texto, papel: caso, obrigatorio: true}\n  - {id: data, nome: Data, tipo: data}\n  - {id: tema, nome: Tema, tipo: codigo, livro: temas, multiplo: true, max: 2}\n  - {id: ur, nome: Passagem, tipo: texto, papel: texto, obrigatorio: true}\ndocumentos:\n  - {nota: Notas/A.md, id: a, caso: Ana}\n  - {pasta: Notas/sub}\ncodificadores:\n  - {id: eu, nome: Eu, tipo: humano, papel: final}\n---\nCorpo meu.\n`;
	const NA = `---\ndata: 3 Mai. 1950\n---\n\n**Ana:** Aprendi com o mestre da banda, ao serão.\r\n\r\nDepois veio o baile. Depois veio o baile outra vez.\n`;
	const NB = "---\nEntrevistado: Rui\n---\nUma nota só.\n";
	const F = "P/_codificadores/eu.md";
	const disco = { "P/_projecto.md": PD, "P/_codigos/temas.md": LIVRO, "Notas/A.md": NA, "Notas/sub/B.md": NB, "Notas/sub/_x.md": "não conta" };
	const p = await N.carregarProjeto(mem(disco), "P");
	assert.deepEqual(p.problemas.map((x) => x.mensagem), [], "sem erros nem avisos num projecto só com documentos");
	assert.deepEqual(p.registos.map((r) => [r.id, r.caso, r.periodo]), [["a", "Ana", "1950s"], ["B", "Rui", null]]);
	const T = p.registos[0].texto;
	assert.ok(!T.includes("\r") && T.startsWith("\n**Ana:**"));
	const po = (s, n = 0) => { let i = T.indexOf(s); while (n--) i = T.indexOf(s, i + 1); return C.ancoraDe(T, i, i + s.length); };
	C.aplicarCodigo(p, "eu", "a", "tema", "A1", po("Aprendi com o mestre da banda"));
	C.aplicarCodigo(p, "eu", "a", "tema", "B", po("Aprendi com o mestre da banda"));
	C.aplicarCodigo(p, "eu", "a", "tema", "A", po("Depois veio o baile", 1));
	const g = C.regravar(null, p, "eu", {});
	const q = await N.carregarProjeto(mem({ ...disco, [F]: g }), "P");
	assert.deepEqual(q.problemas.map((x) => x.mensagem), [], "o máximo por unidade não se aplica a documentos");
	const v = C.comCodigosDe(q, "eu");
	assert.deepEqual(v.registos.map((r) => [r.caso, r.cods.tema, r.v.ur, r.linha]), [["Ana", ["A1", "B"], "Aprendi com o mestre da banda", 5], ["Ana", ["A"], "Depois veio o baile", 7]], "cada passagem é um registo, com a linha da nota");
	// a nota muda: as passagens seguem o texto
	const seg = async (na) => { const z = await N.carregarProjeto(mem({ ...disco, [F]: g, "Notas/A.md": na }), "P"); const r = z.registos[0]; return C.segmentosDe(z, "eu", "a", r.texto).map((s) => [s.codigo, r.texto.slice(s.ini, s.fim), s.alterado, s.perdido]); };
	assert.deepEqual((await seg(NA.replace("**Ana:**", "Uma linha nova antes.\n\n**Ana:**").replace("data: 3", "nova: x\ndata: 3"))).map((x) => x.slice(0, 3)), [["A1", "Aprendi com o mestre da banda", false], ["B", "Aprendi com o mestre da banda", false], ["A", "Depois veio o baile", false]]);
	assert.deepEqual((await seg(NA.replace("Aprendi com o mestre da banda", "Aprendi, com o velho mestre da banda")))[0], ["A1", "Aprendi, com o velho mestre da banda", true, false], "correcção dentro da passagem: segue e assinala");
	assert.equal((await seg(NA.replace("Aprendi com o mestre da banda", "Nada disso aconteceu nunca")))[0][3], true, "texto trocado por outro: passagem desligada");
	assert.equal((await seg(NA.replace("Aprendi com o mestre da banda, ao serão.", "")))[0][3], true, "texto apagado: passagem desligada, não perdida");
	// nota em falta: erro, e a codificação conserva-se
	const s = { ...disco, [F]: g }; delete s["Notas/A.md"];
	const f = await N.carregarProjeto(mem(s), "P");
	assert.match(erros(f).join(), /«Notas\/A.md» não existe/);
	assert.ok(C.regravar(g, f, "eu", {}).includes("Aprendi com o mestre da banda"));
	// lista de documentos
	const t1 = D.editarDocumentos(PD, (l) => [...l, { nota: "Notas/C.md", caso: "Zé" }]);
	assert.equal(N.lerEsquema(t1, "x").esquema.documentos.length, 3);
	assert.ok(t1.endsWith("\nCorpo meu.\n"));
	const t2 = D.renomearDocumento(t1, "Notas", "Novas/Notas");
	assert.deepEqual(N.lerEsquema(t2, "x").esquema.documentos.map((d) => [d.nota ?? d.pasta, d.id]), [["Novas/Notas/A.md", "a"], ["Novas/Notas/sub", undefined], ["Novas/Notas/C.md", "C"]], "mudar a pasta de nome não desliga as codificações");
	assert.equal(D.renomearDocumento(t1, "Outra/A.md", "x"), t1);
	assert.match(N.lerEsquema(PD.replace("{pasta: Notas/sub}", "{caso: x}"), "x").problemas[0].mensagem, /precisa de `nota` ou de `pasta`/);
	const ida = N.escreverProjecto(t1, N.lerProjectoForm(t1));
	assert.equal(N.lerEsquema(ida, "x").esquema.documentos.length, 3, "o editor de esquema conserva os documentos");
	// Markdown: esconder os sinais sem mudar posições
	const md = "# Título\n**Ana:** foi *lá* a 2*3*4 [[nota|ver]] <mark class=\"x\">ali</mark>";
	const oc = D.marcasMarkdown(md).filter((m) => m.estilo === "oculto");
	assert.equal(Array.from({ length: md.length }, (_, i) => (oc.some((m) => i >= m.ini && i < m.fim) ? "" : md[i])).join(""), "Título\nAna: foi lá a 2*3*4 ver ali");
	// procurar e criar
	const o = D.procurarCodigos(q, "A:Festa", D.camposDeCodificacao(q));
	assert.equal(o.criar[0].novos[0].pai, "A");
	assert.match(D.livroComNovos(LIVRO, "temas", o.criar[0].novos), /Festa/);
	assert.ok(D.itensDe(q).some((x) => x.codigo.codigo === "A"), "so_folhas: false");
	// mover limites palavra a palavra
	const L = "um dois, / três quatro";
	assert.deepEqual([C.moverLimite(L, [3, 8], "fim", 1), C.moverLimite(L, [3, 8], "ini", -1), C.moverLimite(L, [0, 8], "fim", -1), C.moverLimite(L, [0, 2], "fim", -1), C.moverLimite(L, [0, 2], "ini", -1)], [[3, 15], [0, 8], [0, 2], [0, 2], [0, 2]]);
	// converter unidades em passagens
	const PU = `---\nuniqda: 1\nnome: U\ncampos:\n  - {id: quem, nome: Quem, tipo: texto, papel: caso, obrigatorio: true}\n  - {id: ur, nome: UR, tipo: texto, papel: texto, obrigatorio: true}\n  - {id: tema, nome: Tema, tipo: codigo, livro: temas}\n  - {id: nota, nome: Nota, tipo: texto, papel: atributo}\n  - {id: fonte, nome: Fonte, tipo: ligacao}\n---\n`;
	const DU = `| Quem | UR | Tema | Nota | Fonte |\n|:--|:--|:--|:--|:--|\n| Ana | aprendi com o mestre da banda ao serao | A1 | n1 | [[A]] |\n| Ana | Aprendi com o mestre... veio o baile | B | — | [[A]] |\n| Ana | Aprendi com o mestre da tuna, à noite | A1 | — | [[A]] |\n| Ana | nada que ver | A1 | — | [[A]] |\n| Ana | Depois veio o baile | — | sem tema | [[A]] |\n| Ana | x | A1 | — | [[Z]] |\n`;
	const pu = await N.carregarProjeto(mem({ "U/_projecto.md": PU, "U/_codigos/temas.md": LIVRO, "U/dados/d.md": DU }), "U");
	const cv = D.converter(pu, new Map([["A", { caminho: "Notas/A.md", corpo: T }]]));
	assert.deepEqual(cv.porTipo, { exacta: 1, fragmentos: 1, aproximada: 1, nenhuma: 1 });
	assert.deepEqual([cv.semCodigo.length, cv.semDocumento.length, cv.linhas.length], [1, 1, 4]);
	assert.equal(cv.linhas[0].citacao, "Aprendi com o mestre da banda, ao serão");
	assert.equal(cv.linhas[2].extra["Estado"], "por confirmar");
	assert.equal(D.acharPassagem(D.palavras(T), "depois veio o baile").repetida, true, "dita duas vezes: por confirmar");
}

// ---------- importar e gerir códigos (fase 2) ----------
{
	for (const m of ["importar_codigos", "gerir_codigos", "codificacao"]) await build({ entryPoints: [join(aqui, `../src/${m}.ts`)], bundle: true, platform: "node", format: "cjs", outfile: join(saida, `${m}2.cjs`), logLevel: "error" });
	const imp = async (m) => (await import(pathToFileURL(join(saida, `${m}2.cjs`)).href)).default;
	const [I, G, C] = [await imp("importar_codigos"), await imp("gerir_codigos"), await imp("codificacao")];
	const ids = (f) => f.codigos.map((c) => (c.pai ? c.pai + ">" : "") + c.codigo);
	// tabelas: subtipos numa célula, pais explícitos, tabelas que não são livros
	const PROT = "## Regimes\n\n| Código | Designação | Critério |\n|:--|:--|:--|\n| `NOR` | Normativo | esperado |\n| `EXN` | Extra | excede |\n\n```{=latex}\n\\qtitulo{B.5}{Tipos}\n```\n\n| Tipo | Designação | Subtipos | Domínio |\n|:--|:--|:--|:--|\n| `TEA` | Teatro | `AUT` auto pastoril · `OPE` opereta | Palco |\n| `TOU` | Tourada | Sem subtipos | Ritual |\n\n| Caso | Regime |\n|:--|:--|\n| Missa | `NOR` |\n\n- **B-R1.** Uma ocorrência leva as marcas.\n- **B-R2.** Outra regra.\n";
	const fs = I.lerOrigem("p.md", PROT);
	assert.deepEqual(fs.filter((f) => f.sugerida).map((f) => [f.titulo, ids(f)]), [["Regimes", ["NOR", "EXN"]], ["Tipos", ["TEA", "TEA>AUT", "TEA>OPE", "TOU"]]]);
	assert.deepEqual([fs[1].codigos[1].nome, fs[1].ignoradas, fs[0].codigos[0].descricao], ["Auto pastoril", ["Domínio"], "esperado"]);
	assert.ok(!fs.some((f) => !f.sugerida && f.titulo === "Caso"));
	// listas, títulos, CSV, QDC
	assert.deepEqual(ids(I.lerOrigem("", "- A Trabalho: o ofício\n  - A1 Mestre\n  - A2 Aprendiz\n- B Amor\n")[0]), ["A", "A>A1", "A>A2", "B"]);
	const li = I.lerOrigem("", "- Trabalho\n    - Ofício: o que se faz\n- Amor\n")[0];
	assert.deepEqual([ids(li), li.codigos[1].descricao, li.sugerida], [["Trabalho", "Trabalho>Trabalho:Ofício", "Amor"], "o que se faz", true]);
	assert.deepEqual(ids(I.lerOrigem("x.csv", 'Código;Nome;Descrição\nA;"Um; dois";"diz ""isto"""\nA1;Três;\n')[0]), ["A", "A>A1"]);
	assert.equal(I.lerOrigem("x.csv", 'Código;Nome;Descrição\nA;"Um; dois";"diz ""isto"""\n')[0].codigos[0].descricao, 'diz "isto"');
	assert.deepEqual(ids(I.lerOrigem("", "Name\tParent Code\nMúsica\t\nBanda\tMúsica\n")[0]), ["Música", "Música>Banda"]);
	const q = I.lerOrigem("l.qdc", '<?xml version="1.0"?><CodeBook xmlns="urn:QDA-XML:codebook:1.0"><Codes><Code guid="1" name="Festa &amp; baile" color="#FF0000"><Description>Tudo\n junto</Description><Code guid="2" name="Bodo"/></Code><Code guid="3" name="A1 Ofício"/></Codes></CodeBook>')[0];
	assert.deepEqual([ids(q), q.codigos[0].descricao, q.codigos[0].cor], [["Festa & baile", "Festa & baile>Festa & baile:Bodo", "A1"], "Tudo junto", "#FF0000"]);
	assert.deepEqual(I.lerOrigem("p.md", "Só prosa, sem códigos nenhuns.\n"), []);
	// repetidos e comparação com o livro
	const rep = I.lerOrigem("", "| Código | Nome |\n|:--|:--|\n| A | Um |\n| A | Dois |\n| Z | Fim |\n")[0].codigos;
	const lv = N.lerLivro("t", LIVRO, "t", []);
	const cmp = I.comparar(lv, rep);
	assert.deepEqual(cmp.itens.map((x) => x.estado), ["diferente", "repetido", "novo"]); assert.ok(cmp.emFalta.includes("B"));
	const j = I.juntarAoLivro(LIVRO, "t", [{ codigo: "Z1", nome: "Filho", pai: "Z", descricao: "" }, { codigo: "Z", nome: "Fim", pai: "", descricao: "d" }, { codigo: "Y", nome: "Y", pai: "nada", descricao: "" }]);
	const lj = N.lerLivro("t", j.texto, "t", []);
	assert.deepEqual([j.novos, lj.codigos.get("Z1").pai, lj.codigos.get("Y").pai, j.avisos.length], [3, "Z", "", 1]); for (const k of lv.ordem) assert.ok(lj.codigos.has(k), "nunca retira códigos");
	// regras
	assert.deepEqual(I.regrasPara(I.lerRegras("| Livro | Cardinalidade |\n|:--|:--|\n| Temas (A–F) | 1 a 3 |\n| Temas A (tom) | exactamente 1 |\n| Outro | 0 a n |\n"), { id: "x", nome: "Temas" }, lv), { min: 1, max: 3, ramos: { A: [1, 1] } });
	// modelo: a frase tem de estar no protocolo
	const mod = I.lerRespostaModelo(JSON.stringify({ response: '```json\n{"codigos":[{"codigo":"Mestre","nome":"Mestre","pai":"","descricao":"","frase":"o código Mestre marca"},{"codigo":"X","nome":"X","pai":"","descricao":"","frase":"não está"}]}\n```' }), "Aqui, o código\nMestre marca quem ensina.", "M");
	assert.deepEqual(mod.codigos.map((c) => !!c.aviso), [false, true]); assert.throws(() => I.lerRespostaModelo("não sei", "", "M"), /lista de códigos/);

	// gestão
	const PG = `---\nuniqda: 1\nnome: G\nso_folhas: false\ncampos:\n  - {id: quem, nome: Quem, tipo: texto, papel: caso, obrigatorio: true}\n  - {id: ur, nome: UR, tipo: texto, papel: texto, obrigatorio: true}\n  - {id: t, nome: Tema, tipo: codigo, livro: t, multiplo: true, ramos: {G: [0, 3]}}\n  - {id: o, nome: Outro, tipo: codigo, livro: o, multiplo: true}\ncodificadores:\n  - {id: eu, nome: Eu, tipo: humano, papel: final}\n  - {id: m, nome: M, tipo: modelo, papel: pista}\n---\nCorpo.\n`;
	const LG = "Texto antes.\n\n| Código | Nome | Pai | Descrição |\n|:--|:--|:--|:--|\n| G | Gente | — | da |\n| G:Mus | Músico | G | dm |\n| G:Mus:Reg | Regente | G:Mus | |\n| B | Baile | — | db |\n| B1 | Roda | B | |\n";
	const dG = { "G/_projecto.md": PG, "G/_codigos/t.md": LG, "G/_codigos/o.md": "| Código | Nome |\n|:--|:--|\n| B | Outro B |\n", "G/dados/d.md": "| Quem | UR | Tema | Outro |\n|:--|:--|:--|:--|\n| X | a \\| b [[n|m]] | `G:Mus`; B | B |\n| X | c | B | — |\n", "G/_codificadores/eu.md": "---\ncodificador: eu\n---\n\n| Unidade | Campo | Código | Citação | Motivo | Cor preferida |\n|:--|:--|:--|:--|:--|:--|\n| X-001 | t | G:Mus | a \\| b | um | azul |\n| X-001 | t | B | a \\| b | dois | — |\n| X-001 | t | G:Mus:Reg | a | — | — |\n| X-001 | o | B | a | — | — |\n", "G/_codificadores/m.md": "| Unidade | Campo | Código | Citação | Motivo |\n|:--|:--|:--|:--|:--|\n| X-002 | t | B | c | z |\n" };
	const fsG = () => mem(dG);
	const de = (p, c) => p.mudancas.find((m) => m.caminho === "G/" + c)?.depois ?? "";
	const r1 = await G.planear(fsG(), "G", "t", { tipo: "renomear", de: "G", para: "Povo" });
	assert.match(de(r1, "_codigos/t.md"), /\| Povo:Mus:Reg \| Regente \| Povo:Mus \|/); assert.ok(de(r1, "_codigos/t.md").startsWith("Texto antes."));
	assert.match(de(r1, "_codificadores/eu.md"), /\| X-001 \| t \| Povo:Mus \| a \\\| b \| um \| azul \|/); assert.match(de(r1, "_projecto.md"), /Povo:/); assert.match(de(r1, "_projecto.md"), /Corpo\./);
	assert.match(de(r1, "dados/d.md"), /\| X \| a \\\| b \[\[n\|m\]\] \| Povo:Mus; B \| B \|/);
	const r2 = await G.planear(fsG(), "G", "t", { tipo: "fundir", de: "G:Mus", em: "B" });
	assert.equal(r2.juntas, 1); assert.match(de(r2, "_codificadores/eu.md"), /\| B \| a \\\| b \| dois · um \|/); assert.match(de(r2, "_codificadores/eu.md"), /\| X-001 \| t \| B:Reg \| a \|/);
	assert.match(de(r2, "dados/d.md"), /\[\[n\|m\]\] \| B \| B \|/); assert.match(de(r2, "_codigos/t.md"), /db \[De G:Mus Músico: dm\]/); assert.equal(de(r2, "_codificadores/m.md"), "");
	const r3 = await G.planear(fsG(), "G", "t", { tipo: "renomear", de: "B", para: "D" });
	assert.match(de(r3, "_codificadores/eu.md"), /\| X-001 \| o \| B \| a \|/, "o código igual de outro livro não muda"); assert.match(de(r3, "_codificadores/m.md"), /\| t \| D \|/);
	const r4 = await G.planear(fsG(), "G", "t", { tipo: "mover", de: "G:Mus", pai: "B" });
	assert.match(de(r4, "_codigos/t.md"), /\| B:Mus \| Músico \| B \|/); assert.match(de(r4, "_codificadores/eu.md"), /\| B:Mus:Reg \|/);
	for (const [op, re] of [[{ tipo: "renomear", de: "G", para: "B" }, /Fundir/], [{ tipo: "mover", de: "G", pai: "G:Mus" }, /está dentro/], [{ tipo: "fundir", de: "G", em: "G:Mus:Reg" }, /está dentro/], [{ tipo: "renomear", de: "G", para: "a|b" }, /\|/]]) await assert.rejects(G.planear(fsG(), "G", "t", op), re);
	// gravar tudo ou nada, e anular
	const disco = { ...dG }; let falha = "";
	const E = { ler: async (c) => disco[c] ?? null, escrever: async (c, t) => { if (c === falha) { falha = ""; throw new Error("cheio"); } disco[c] = t; }, apagar: async (c) => { delete disco[c]; } };
	falha = "G/dados/d.md"; await assert.rejects(G.aplicarMudancas(E, r2.mudancas), /voltaram ao que eram/); assert.deepEqual(disco, dG);
	await G.aplicarMudancas(E, r2.mudancas); assert.notDeepEqual(disco, dG); await G.aplicarMudancas(E, r2.mudancas, true); assert.deepEqual(disco, dG, "anular repõe tudo");
	disco["G/_codigos/t.md"] += "x"; await assert.rejects(G.aplicarMudancas(E, r2.mudancas), /mudou entretanto/);
	const pi = await G.planearImportacao(fsG(), "G", [{ livro: "novo", campoNovo: "Novo", codigos: rep.slice(2) }], new Map([["t", { max: 4 }]]));
	const zi = await N.carregarProjeto(mem({ ...dG, ...Object.fromEntries(pi.mudancas.map((m) => [m.caminho, m.depois])) }), "G");
	assert.ok(zi.livros.get("novo").codigos.has("Z")); assert.equal(zi.esquema.campos.find((c) => c.id === "t").max, 4); assert.deepEqual(erros(zi), []);
	await assert.rejects(G.planearImportacao(fsG(), "G", [{ livro: "t", campoNovo: "T", codigos: rep }], new Map()), /já existe/);
	void C;
}

// ---------- análise (fase 4) ----------
{
	for (const m of ["analise", "memorandos", "gerir_codigos"]) await build({ entryPoints: [join(aqui, `../src/${m}.ts`)], bundle: true, platform: "node", format: "cjs", outfile: join(saida, `${m}4.cjs`), logLevel: "error" });
	const imp = async (m) => (await import(pathToFileURL(join(saida, `${m}4.cjs`)).href)).default;
	const [A, M, G] = [await imp("analise"), await imp("memorandos"), await imp("gerir_codigos")];
	const PA = `---\nuniqda: 1\nnome: A\nso_folhas: false\ncampos:\n  - {id: quem, nome: Quem, tipo: texto, papel: caso}\n  - {id: t, nome: Tema, tipo: codigo, livro: t, multiplo: true}\n  - {id: f, nome: Fig, tipo: codigo, livro: f, multiplo: true}\n  - {id: ur, nome: UR, tipo: texto, papel: texto}\ndocumentos:\n  - {nota: N/a.md, id: a, caso: Ana}\n  - {nota: N/b.md, id: b, caso: Rui}\ncodificadores:\n  - {id: eu, nome: Eu, tipo: humano, papel: final}\n---\n`;
	const NA = "**[00:01:02] Miguel:** Que ensaios fazia?\n\n**Ana:** Fazia ensaios à noite. Ensaiávamos na sede, com o mestre.\n\n**Miguel:** E bailes?\n\n**Ana:** Bailes também. Os ensaios eram melhores!\n\n**Miguel:** Pois.\n\n**Ana:** Pois.\n";
	const p = (s, n = 0) => { let i = NA.indexOf(s); while (n--) i = NA.indexOf(s, i + 1); return [i, i + s.length]; };
	const lin = (u, c, k, [i, f], m = "—") => `| ${u} | ${c} | ${k} | ${NA.slice(i, f)} | ${m} | ${i} | ${f} |`;
	const frase = p("Fazia ensaios à noite."), noite = p("à noite"), sede = p("na sede, com o mestre"), bailes = p("Bailes também.");
	const EU = ["| Unidade | Campo | Código | Citação | Motivo | Início | Fim |", "|:--|:--|:--|:--|:--|:--|:--|", lin("a", "t", "A1", frase, "bom"), lin("a", "t", "B", noite), lin("a", "f", "X", frase), lin("a", "t", "A", sede), lin("a", "f", "Y", bailes), "| b | t | A1 | — | — | — | — |", "| b | f | X | Nada | — | — | — |", ""].join("\n");
	const dA = { "P/_projecto.md": PA, "P/_codigos/t.md": LIVRO, "P/_codigos/f.md": "| Código | Nome |\n|:--|:--|\n| X | Mestre |\n| Y | Dança |\n", "N/a.md": NA, "N/b.md": "Texto curto.\n", "P/_codificadores/eu.md": EU };
	const pr = await N.carregarProjeto(mem(dA), "P"); assert.deepEqual(erros(pr), []);
	const c = A.corpus(pr, "eu", new Map());
	assert.deepEqual([c.trechos.length, c.perdidas], [6, 1]);
	const k = A.chaveCod, q = (o) => A.pesquisar(c, { codigos: [], condicoes: [], texto: "", palavras: 5, ...o }).map((r) => [r.unidade, r.texto, r.codigos.map((x) => x.codigo).join()]);
	assert.deepEqual(q({ codigos: [k("t", "A")] }).map((r) => r[2]), ["A1", "A", "A1"], "um código inclui os subcódigos");
	assert.deepEqual(q({}).find((r) => r[1] === "Fazia ensaios à noite.")[2], "A1,X", "códigos da mesma passagem juntos");
	const cond = (relacao, codigos, nao = false) => ({ relacao, codigos, nao });
	assert.deepEqual(q({ codigos: [k("t", "A1")], condicoes: [cond("sobreposto", [k("t", "B")])] }).length, 1);
	assert.deepEqual(q({ codigos: [k("t", "A1")], condicoes: [cond("sobreposto", [k("t", "B")], true)] }).map((r) => r[0]), ["b"], "e não");
	assert.deepEqual(q({ codigos: [k("t", "B")], condicoes: [cond("dentro", [k("t", "A1")])] }).length, 1); assert.equal(q({ codigos: [k("t", "B")], condicoes: [cond("contem", [k("t", "A1")])] }).length, 0); assert.equal(q({ codigos: [k("t", "A1")], condicoes: [cond("contem", [k("t", "B")]), cond("mesma", [k("f", "X")])] }).length, 1);
	const perto = (n) => A.pesquisar(c, { codigos: [k("t", "B")], condicoes: [cond("perto", [k("t", "A")])], texto: "", palavras: n }).length;
	assert.equal(A.pesquisar(c, { codigos: [k("f", "X")], condicoes: [cond("perto", [k("f", "Y")])], texto: "", palavras: 8 }).length, 0); assert.equal(A.pesquisar(c, { codigos: [k("f", "X")], condicoes: [cond("perto", [k("f", "Y")])], texto: "", palavras: 12 }).length, 1); assert.equal(perto(0), 1);
	assert.equal(q({ codigos: [k("f", "Y")], condicoes: [cond("unidade", [k("t", "B")])] }).length, 1); assert.equal(q({ texto: "A NOITE" }).length, 2, "texto sem acentos");
	const s = A.sobreposicao(c, "t", "detalhado", "f", "detalhado", "contagem");
	assert.deepEqual([[...s.m.celulas], s.inteiras], [[["A1\u0001X", 1], ["B\u0001X", 1]], 1]);
	const s2 = A.sobreposicao(c, "t", "principal", "t", "principal", "linha"); assert.deepEqual([...s2.m.celulas], [["A\u0001B", 1], ["B\u0001A", 1]]); assert.equal(s2.m.baseLinha.get("A"), 2);
	// falas, palavras e contexto
	assert.deepEqual(A.falantes([NA]), [["Miguel", 3], ["Ana", 3]]);
	const ana = new Set(["Ana"]);
	assert.equal(A.emContexto(c, "ensaios", new Set()).length, 3); assert.equal(A.emContexto(c, "ensaios", ana).length, 2); assert.equal(A.emContexto(c, "ensai*", ana).length, 3); assert.equal(A.emContexto(c, "ENSAIAVAMOS na", ana)[0].achado, "Ensaiávamos na"); assert.equal(A.emContexto(c, "ensaio", ana).length, 0, "só palavras inteiras"); assert.equal(A.emContexto(c, "sede;baile*", ana).length, 2); assert.deepEqual(A.emContexto(c, "(", ana), []);
	const fr = A.frequencias(c, ana); assert.deepEqual([fr.palavras[0].palavra, fr.palavras[0].n], ["ensaios", 2]); assert.ok(!fr.palavras.some((x) => x.palavra === "com" || x.palavra === "miguel"));
	const ac = A.emContexto(c, "sede", ana)[0], t = (al) => NA.slice(...A.alargar(NA, ac.ini, ac.fim, al));
	assert.deepEqual([t("palavra"), t("frase"), t("paragrafo")], ["sede", "Ensaiávamos na sede, com o mestre.", "Fazia ensaios à noite. Ensaiávamos na sede, com o mestre."]);
	const v = "um verso / outro verso / fim"; assert.equal(v.slice(...A.alargar(v, 11, 16, "paragrafo")), "outro verso");
	assert.equal(A.referencia(pr, pr.registos[0], NA, sede[0]), "a, l. 3, 00:01:02");
	// quadro e exportação
	const qd = A.quadro(c, "t", "principal"); assert.deepEqual([qd.casos, qd.codigos, qd.celulas.get("Ana\u0001A").length], [["Ana", "Rui"], ["A", "B"], 2]);
	assert.equal(A.paraCsv([["a;b", 1.5, "=1+1", 'x"y'], ["- item", 2, "", "—"]]), '\ufeff"a;b";1,5;\'=1+1;"x""y"\r\n\'- item;2;;—\r\n');
	assert.match(A.resultadosMd(pr, c, "T", A.pesquisar(c, { codigos: [k("t", "A1")], condicoes: [], texto: "", palavras: 0 })), /> Fazia ensaios à noite\.\n\na, l\. 3, 00:01:02 · A1 [^\n]+\nComentário \(A1\): bom/);
	assert.match(A.descrever(pr, { codigos: [k("f", "X")], condicoes: [cond("perto", [], true)], texto: "", palavras: 9 }), /Passagens com X Mestre, e não a menos de 9 palavras de qualquer código/);
	// memorandos e resumos acompanham a gestão dos códigos
	const mm = M.novoMemo({ a: "codigo", livro: "t", codigo: "A1", nome: "Um: dois?" }, "2026-12-26"); const lido = M.lerMemo("P/_memorandos/x.md", mm.texto + "Ideia.\n");
	assert.deepEqual([mm.nome, lido.codigo, lido.titulo, lido.inicio, M.mesmaLigacao(lido, { a: "codigo", livro: "t", codigo: "A1", nome: "" })], ["Código A1 Um dois", "A1", "Código A1 Um: dois?", "Ideia.", true]);
	const pas = M.lerMemo("y", M.novoMemo({ a: "passagem", unidade: "a", citacao: "um\n\"dois\": três" }, "d").texto); assert.equal(pas.citacao, "um\n\"dois\": três");
	let rs = M.porResumo(null, { caso: "Ana", campo: "t", codigo: "A1", texto: "li|nha\ndois" }); rs = M.porResumo(rs, { caso: "Ana", campo: "t", codigo: "B", texto: "b" });
	assert.equal(M.lerResumos(rs)[0].texto, "li|nha\ndois"); assert.equal(M.lerResumos(M.porResumo(rs, { caso: "Ana", campo: "t", codigo: "B", texto: " " })).length, 1);
	const dM = { ...dA, "P/_memorandos/x.md": mm.texto, "P/_memorandos/_resumos.md": rs };
	const pl = await G.planear(mem(dM), "P", "t", { tipo: "fundir", de: "A1", em: "B" });
	const dep = (f) => pl.mudancas.find((x) => x.caminho === "P/_memorandos/" + f).depois;
	assert.match(dep("x.md"), /codigo: B\n/); assert.deepEqual(M.lerResumos(dep("_resumos.md")).map((r) => [r.codigo, r.texto]), [["B", "li|nha\ndois\nb"]]);
}

// ---------- sugestões, revisão e acordo por passagem (fase 5) ----------
{
	for (const m of ["sugerir", "acordo_passagens", "gerir_codigos", "codificacao"]) await build({ entryPoints: [join(aqui, `../src/${m}.ts`)], bundle: true, platform: "node", format: "cjs", outfile: join(saida, `${m}5.cjs`), logLevel: "error" });
	const imp = async (m) => (await import(pathToFileURL(join(saida, `${m}5.cjs`)).href)).default;
	const [S, AP, G, C] = [await imp("sugerir"), await imp("acordo_passagens"), await imp("gerir_codigos"), await imp("codificacao")];
	const TX = "O mestre ensinava-nos tudo. Íamos ao baile. O mestre ensinava-nos tudo.\n\nDepois casei e deixei a banda.\n";
	const PS = (sf = false) => `---\nuniqda: 1\nnome: S\nso_folhas: ${sf}\ncampos:\n  - {id: q, nome: Q, tipo: texto, papel: caso}\n  - {id: t, nome: Tema, tipo: codigo, livro: t, multiplo: true, max: 3}\n  - {id: f, nome: Fig, tipo: codigo, livro: f, multiplo: true}\ndocumentos:\n  - {nota: N/a.md, id: a, caso: Ana}\n  - {nota: N/b.md, id: b, caso: Rui}\ncodificadores:\n  - {id: eu, nome: Eu, tipo: humano, papel: final}\n  - {id: rita, nome: Rita, tipo: humano, papel: decide}\n  - {id: sugestoes-m, nome: M, tipo: modelo, papel: pista}\n---\n`;
	const pos = (s) => [TX.indexOf(s), TX.indexOf(s) + s.length];
	const l = (k, s, c = "t") => `| a | ${c} | ${k} | ${s} | segredo | ${pos(s).join(" | ")} |`;
	const cabS = "| Unidade | Campo | Código | Citação | Motivo | Início | Fim |\n|:--|:--|:--|:--|:--|:--|:--|\n";
	const dS = { "P/_projecto.md": PS(), "P/_codigos/t.md": LIVRO, "P/_codigos/f.md": "| Código | Nome |\n|:--|:--|\n| X | Mestre |\n", "N/a.md": TX, "N/b.md": "Nada.\n", "P/_codificadores/eu.md": cabS + l("B", "Íamos ao baile.") + "\n" };
	const pj = await N.carregarProjeto(mem(dS), "P"); assert.deepEqual(erros(pj), []);
	const tx = new Map([["a", TX], ["b", "Nada.\n"]]);
	// partir: nada se perde nem se repete
	const longo = Array.from({ length: 300 }, (_, i) => `Parágrafo ${i} com umas palavras.`).join("\n\n");
	const ps = S.partir(longo, 1000); assert.equal(ps.map(([a, b]) => longo.slice(a, b)).join(""), longo); assert.ok(ps.every(([a, b]) => b - a <= 1000 && b > a)); assert.deepEqual(S.partir("x".repeat(25), 10).map(([a, b]) => b - a), [10, 10, 5]); assert.deepEqual(S.partir("  \n"), []);
	// o pedido leva os livros e o texto, e nunca o que o investigador codificou
	const alvos = ["a", "b"].map((u) => ({ unidade: u, ini: 0, fim: tx.get(u).length, inteira: true }));
	const ped = S.prepararPedidos(pj, tx, alvos, ["t", "f"]);
	assert.equal(ped.length, 1); assert.ok(ped[0].texto.includes("Depois casei") && ped[0].texto.includes("- A1 | ") && ped[0].texto.includes("de 0 a 3 códigos") && !ped[0].texto.includes("segredo")); assert.ok(!S.prepararPedidos(pj, tx, alvos, ["f"])[0].texto.includes("- A1 | "));
	// conferir a resposta
	const x = (texto, campo, codigo, citacao) => ({ texto, campo, codigo, citacao, motivo: "m" });
	const resp = (...p) => JSON.stringify({ structured_output: { passagens: p } });
	const quem = { modelo: "m1", data: "2026-12-26" };
	const li = S.lerSugestoes(resp(x("T1", "t", "A1", "Depois casei"), x("T1", "t", "A1", "Depois casei"), x("T1", "t", "ZZ", "Depois casei"), x("T1", "t", "A1", "inventado"), x("T1", "t", "A1", ""), x("T9", "t", "A1", "Depois casei"), x("T1", "g", "A1", "Depois casei"), x("T1", "f", "X", "O mestre ensinava-nos tudo."), x("T2", "t", "A1", "Depois casei")), ped[0], pj, tx, ["t", "f"], quem);
	assert.deepEqual([li.linhas.length, li.rejeitadas.length], [2, 6]); assert.equal(TX.slice(li.linhas[0].ini, li.linhas[0].fim), "Depois casei"); assert.match(li.linhas[1].extra.Aviso, /repete-se/);
	assert.throws(() => S.lerSugestoes("olá", ped[0], pj, tx, ["t"], quem), /passagens/);
	const pf = await N.carregarProjeto(mem({ ...dS, "P/_projecto.md": PS(true) }), "P"); assert.match(S.lerSugestoes(resp(x("T1", "t", "A", "Depois casei")), ped[0], pf, tx, ["t"], quem).rejeitadas[0].motivo, /subcódigos/);
	// há modelos que escrevem o nome em vez do identificador
	{ const lv = N.lerLivro("t", "| Código | Nome | Pai |\n|:--|:--|:--|\n| A1 | Ensaio | — |\n| B | Outros | — |\n| C | Outros | — |\n", "t", []); assert.deepEqual(["A1", "`A1`", "Ensaio", "ensaio", "A1 Ensaio", "A1 | Ensaio", "A1: Ensaio", "A1 Baile", "Outros", "B Outros", "Ensaios", ""].map((e) => S.codigoEscrito(lv, e)), ["A1", "A1", "A1", "A1", "A1", "A1", "A1", null, null, "B", null, null]); }
	const pSel = S.prepararPedidos(pj, tx, [{ unidade: "a", ini: 28, fim: 43, inteira: false }], ["t"])[0]; assert.equal(S.lerSugestoes(resp(x("T1", "t", "A1", "Íamos")), pSel, pj, tx, ["t"], quem).linhas[0].ini, 28); assert.equal(S.lerSugestoes(resp(x("T1", "t", "A1", "Depois casei")), pSel, pj, tx, ["t"], quem).linhas.length, 0, "fora da selecção não vale");
	// o ficheiro do modelo só cresce
	const f1 = S.juntarSugestoes(null, li.linhas, { codificador: "sugestoes-m" }), f2 = S.juntarSugestoes(f1.texto, [...li.linhas, { ...li.linhas[0], codigo: "B" }, { unidade: "b", campo: "t", codigo: "", citacao: "", motivo: "" }, { unidade: "a", campo: "t", codigo: "", citacao: "", motivo: "" }], {});
	assert.deepEqual([f1.novas, f2.novas], [2, 1]); for (const r of f1.texto.split("\n").filter((r) => r.startsWith("| a"))) assert.ok(f2.texto.includes(r)); assert.equal(f2.texto.split("\n").filter((r) => /^\| (a|b) /.test(r)).length, 5); assert.equal(S.juntarSugestoes(f2.texto, [{ unidade: "a", campo: "t", codigo: "", citacao: "", motivo: "" }], {}).texto, f2.texto);
	// correr: repete uma resposta estragada, grava pedido a pedido, conserva o que chegou
	const corre = async (rs, extra = {}) => { const g = []; let i = 0; const b = await S.correrSugestoes({ proj: pj, textos: new Map([["a", TX], ["b", longo]]), alvos: [{ unidade: "a", ini: 0, fim: TX.length, inteira: true }, { unidade: "b", ini: 0, fim: longo.length, inteira: true }], campos: ["t"], modelo: "m", correr: async () => { const r = rs[Math.min(i++, rs.length - 1)]; if (r instanceof Error) throw r; return r; }, gravar: async (z) => { g.push(z); return z.filter((y) => y.codigo).length; }, ...extra }); return { b, g, i }; };
	const c1 = await corre(["lixo", resp(x("T1", "t", "A1", "Depois casei"))]); assert.deepEqual([c1.b.erro, c1.b.novas, c1.i], [undefined, 1, 2]); assert.ok(c1.g[0].some((y) => y.unidade === "b" && !y.codigo), "unidade lida sem propostas fica registada");
	const c2 = await corre([new Error("sem quota")]); assert.match(c2.b.erro, /sem quota/); assert.equal(c2.g.length, 0); assert.match(S.resumoBalanco(c2.b), /parou no pedido 1 de 1/);
	const ac = new AbortController(); ac.abort(); assert.equal((await corre([resp()], { sinal: ac.signal })).b.erro, "cancelado");
	// por decidir, recusar e repor
	const d5 = { ...dS, "P/_codificadores/sugestoes-m.md": (cabS + [l("A1", "Depois casei"), l("B", "Íamos ao baile."), l("X", "Depois casei", "f"), "| a | t | — | — | — | — | — |", "| a | f | — | — | — | — | — |"].join("\n") + "\n").replace(/^(\| Unidade.*)$/m, "$1 Leitura |").replace(/^(\|:--.*)$/m, "$1:--|").replace(/^(\| a \|.*)$/gm, (r) => `${r} ${r.includes("| — | — | — |") ? "inteira" : "—"} |`), "P/_codificadores/rita.md": cabS + [l("A1", "Depois casei e deixei"), l("A1", "Íamos")].join("\n") + "\n" };
	const p5 = await N.carregarProjeto(mem(d5), "P"); assert.deepEqual(erros(p5), []);
	const pend = (rec = []) => S.porDecidir(p5, "eu", ["sugestoes-m", "rita"], "a", TX, rec).map((g) => [g.codigo, g.de.map((s) => s.cod).join("+"), g.contra.join()]);
	assert.deepEqual(pend(), [["A1", "rita", "sugestoes-m"], ["A1", "sugestoes-m+rita", ""], ["X", "sugestoes-m", ""]], "o que já aceitei não volta; quem não leu o campo não conta contra");
	const p6 = await N.carregarProjeto(mem({ ...d5, "P/_codificadores/sugestoes-m.md": d5["P/_codificadores/sugestoes-m.md"].replaceAll("inteira", "—") }), "P");
	assert.ok(S.porDecidir(p6, "eu", ["sugestoes-m", "rita"], "a", TX, []).every((g) => !g.contra.includes("sugestoes-m")), "o que o modelo não acabou de ler não é discordância"); assert.deepEqual([AP.acordoPassagens(p6, tx, "sugestoes-m", "rita", "t", 0).unidades, AP.acordoPassagens(p6, tx, "sugestoes-m", "rita", "t", 0).parciais], [0, 1]);
	const seg = C.segmentosDe(p5, "sugestoes-m", "a", TX).find((s) => s.codigo === "X"), rec = S.comoRecusa(seg, "2026-12-26");
	const fr = S.mudarRecusas(null, [rec, rec], []); assert.equal(S.lerRecusas(fr).length, 1); assert.deepEqual(pend(S.lerRecusas(fr)).map((y) => y[0]), ["A1", "A1"]); assert.equal(S.lerRecusas(S.mudarRecusas(fr, [], [S.comoRecusa(seg, "")])).length, 0);
	const pg = await G.planear(mem({ ...d5, "P/_revisao/recusas.md": fr }), "P", "f", { tipo: "renomear", de: "X", para: "Y" }); assert.match(pg.mudancas.find((m) => m.caminho === "P/_revisao/recusas.md").depois, /\| f \| Y \|/, "a recusa acompanha o código");
	// acordo por passagem
	const ap = (lim, a = "sugestoes-m", b = "rita", c = "t") => { const r = AP.acordoPassagens(p5, tx, a, b, c, lim); return [r.unidades, r.nA, r.comA, r.nB, r.comB, r.acordo]; };
	assert.deepEqual(ap(0), [1, 2, 1, 2, 1, 0.5]); assert.deepEqual(ap(0.9), [1, 2, 0, 2, 0, 0]); assert.equal(AP.acordoPassagens(p5, tx, "sugestoes-m", "rita", "t", 0).texto, 12 / (21 + 15 + 5)); assert.deepEqual(ap(0, "sugestoes-m", "rita", "f"), [0, 0, 0, 0, 0, null], "só o que os dois codificaram");
	// quem codifica
	assert.deepEqual([C.codificadorActivo(p5), C.codificadorActivo(p5, { P: "rita" }), C.codificadorActivo(p5, { P: "sugestoes-m" }), C.codificadorActivo(p5, { P: "foi-se" }), C.codificadorActivo(p5, { Outro: "rita" })], ["eu", "rita", "eu", "eu", "eu"]);
	assert.deepEqual(S.amostraPorLer(p5, "m", tx, 5), ["b"]);
}

// ---------- troca REFI-QDA (fase 6) ----------
{
	for (const m of ["refi", "refi_codigos", "importar_codigos", "exemplo", "codificacao"]) await build({ entryPoints: [join(aqui, `../src/${m}.ts`)], bundle: true, platform: "node", format: "cjs", outfile: join(saida, `${m}6.cjs`), logLevel: "error" });
	const imp = async (m) => (await import(pathToFileURL(join(saida, `${m}6.cjs`)).href)).default;
	const [R, K, I, X, C] = [await imp("refi"), await imp("refi_codigos"), await imp("importar_codigos"), await imp("exemplo"), await imp("codificacao")];
	const { zipSync, strToU8, unzipSync, strFromU8 } = await import("fflate");
	// XML
	const n = K.lerXml('\ufeff<?xml version="1.0"?><!-- <x> --><q:a k="1 &lt; 2 &#x1F600;" z=\'"\'><b/><![CDATA[<c>]]> &amp;</q:a>');
	assert.deepEqual([n.tag, n.at.k, n.at.z, n.filhos[0].tag, n.texto], ["a", "1 < 2 😀", '"', "b", "<c> &"]);
	for (const mau of ["<a><b></a>", "<a>", "texto", "<a/><b/>", ""]) assert.throws(() => K.lerXml(mau), /bem formado/);
	assert.equal(K.lerXml(`<a k="${K.paraXml('x"<&\n\u0001y')}"/>`).at.k, 'x"<&\ny'); assert.match(K.guid("a"), /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/); assert.equal(new Set(Array.from({ length: 20000 }, (_, i) => K.guid("p" + i))).size, 20000);
	// posições: CRLF, emoji e BOM
	const nf = R.normalizarFonte("\ufeffa\r\n😀b\rc", false); assert.equal(nf.texto, "a\n😀b\nc"); assert.deepEqual([0, 1, 3, 4, 5, 6, 7, 99].map(nf.pos), [0, 1, 2, 4, 5, 6, 7, 7]); assert.deepEqual([1, 2, 3].map(R.normalizarFonte("a\r\n😀b", true).pos), [1, 2, 4]);
	// exportar e voltar a importar o projecto de exemplo
	const d6 = Object.fromEntries(X.projectoExemplo("Ex").map((f) => [f.caminho, f.texto])); const p6 = await N.carregarProjeto(mem(d6), "Ex"); assert.deepEqual(p6.problemas, []);
	const op = { codificadores: ["investigador", "marta"], memos: await R.lerMemos(mem(d6), "Ex"), quando: "2026-12-26T10:00:00.000Z" };
	const e1 = R.exportarQdpx(p6, new Map(), op); assert.deepEqual([e1.balanco.fontes, e1.balanco.codigos, e1.balanco.passagens, e1.balanco.memorandos, e1.balanco.avisos], [2, 10, 14, 1, []]); assert.deepEqual(R.exportarQdpx(p6, new Map(), op).dados, e1.dados, "a mesma entrada dá o mesmo ficheiro");
	const l6 = R.lerQdpx(e1.dados); assert.equal(l6.utilizadores.find((u) => u.guid === l6.autor).nome, "Investigador"); assert.equal(l6.separar, true);
	const c6 = R.criarProjecto(l6, { pasta: "V", nome: "V", separar: true, minha: l6.autor }); const dv = Object.fromEntries(c6.ficheiros.map((f) => [f.caminho, f.texto])); const pv = await N.carregarProjeto(mem(dv), "V"); assert.deepEqual(pv.problemas, []);
	const passa = (p) => ["investigador", "marta"].flatMap((q) => p.registos.flatMap((r) => C.segmentosDe(p, q, r.id, r.texto).map((s) => [q, r.id, s.campo, s.codigo, s.ini, s.fim, s.motivo].join("|")))).sort(); assert.deepEqual(passa(pv), passa(p6)); assert.deepEqual(pv.registos.map((r) => r.periodo), ["1962", "1975"], "a data continua a ser o eixo do tempo");
	assert.equal(R.exportarQdpx(p6, new Map(), { ...op, codificadores: ["marta"] }).balanco.passagens, 5); assert.ok(!strFromU8(unzipSync(R.exportarQdpx(p6, new Map(), { ...op, codificadores: ["marta"] }).dados)["project.qde"]).includes("Investigador"), "quem não se escolhe não segue");
	assert.match(dv["V/_memorandos/Código B2 Convívio.md"], /ligado_a: codigo[\s\S]*codigo: B2/);
	// ficheiro de outro programa: pasta Sources, chavetas, CRLF, casos como códigos, coisas que não se importam
	const G = (i) => `{0000000${i}-0000-0000-0000-000000000000}`; const sel = (a, b, c, u, d = "") => `<PlainTextSelection guid="${G(9)}" startPosition="${a}" endPosition="${b}" creatingUser="${G(u)}">${d}<Coding guid="${G(9)}"><CodeRef targetGUID="${G(c)}"/></Coding></PlainTextSelection>`;
	const qde = `<Project xmlns="urn:QDA-XML:project:1.0" name="Fora: 1" origin="NVivo"><Users><User guid="${G(1)}" name="Eva"/><User guid="${G(2)}" name="Investigador"/></Users><CodeBook><Codes><Code guid="${G(3)}" name="A música" isCodable="true"><Code guid="${G(4)}" name="Bodo | festa" isCodable="true"/></Code><Code guid="${G(5)}" name="Pasta" isCodable="false"/></Codes></CodeBook><Variables><Variable guid="${G(7)}" name="Idade" typeOfVariable="Integer"/></Variables><Cases><Case guid="${G(6)}" name="Zé"><VariableValue><VariableRef targetGUID="${G(7)}"/><IntegerValue>70</IntegerValue></VariableValue><SourceRef targetGUID="${G(8)}"/></Case></Cases><Sources><TextSource guid="${G(8)}" name="Ent/1.docx" plainTextPath="internal://X.TXT">${sel(3, 8, 4, 1, "<Description>nota</Description>")}${sel(0, 1, 3, 2)}${sel(3, 8, 6, 1)}${sel(5, 5, 3, 1)}</TextSource><PictureSource guid="${G(9)}"/></Sources><Links><Link guid="${G(9)}"/></Links></Project>`;
	const lf = R.lerQdpx(zipSync({ "project.qde": strToU8(qde), "Sources/x.txt": strToU8("a\r\nfesta\r\n"), "Sources/v.mp4": strToU8("x") })); assert.deepEqual(lf.avisos.sort(), ["1 imagens", "1 ligações", "1 passagens vazias"]); assert.equal(lf.autor, ""); assert.equal(lf.separar, false);
	const cf = R.criarProjecto(lf, { pasta: "F", nome: "Fora: 1", separar: false, minha: lf.utilizadores[0].guid }); const df = Object.fromEntries(cf.ficheiros.map((f) => [f.caminho, f.texto])); const pf = await N.carregarProjeto(mem(df), "F"); assert.deepEqual(erros(pf), []);
	assert.deepEqual([pf.registos[0].id, pf.registos[0].caso, pf.registos[0].v.idade, pf.registos[0].texto], ["Ent/1", "Zé", "70", "a\nfesta\n"]); assert.deepEqual(C.segmentosDe(pf, "eva", "Ent/1", "a\nfesta\n").map((s) => [s.codigo, s.citacao, s.motivo]), [["A música:Bodo festa", "festa", "nota"]], "«A» é artigo, e não sigla"); assert.deepEqual(pf.esquema.codificadores.map((c) => [c.id, c.papel]), [["eva", "final"], ["investigador", "decide"]]);
	const c0 = R.criarProjecto(lf, { pasta: "F", nome: "F", separar: false, minha: "" }); assert.deepEqual((await N.carregarProjeto(mem(Object.fromEntries(c0.ficheiros.map((f) => [f.caminho, f.texto]))), "F")).esquema.codificadores.map((c) => c.id), ["investigador", "eva", "investigador-2"]);
	assert.throws(() => R.lerQdpx(strToU8("olá")), /não é um QDPX/); assert.throws(() => R.lerQdpx(zipSync({ "a.txt": strToU8("x") })), /project\.qde/);
	// QDC: cada livro volta como um conjunto, com os mesmos identificadores
	const fq = I.lerOrigem("x.qdc", R.exportarQdc(p6)); assert.deepEqual(fq.map((f) => [f.titulo, f.codigos.map((c) => c.codigo).join()]), [["Tema", "A,A1,A2,B,B1,B2,C,D"], ["Tom", "N,Q"]]);
}

console.log("OK — todos os testes do UniQDA passaram");
