// Testes do núcleo do UniQDA. Correm com `npm test` e não precisam do Obsidian.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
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

console.log("OK — todos os testes do UniQDA passaram");
