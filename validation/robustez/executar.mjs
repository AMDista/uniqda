// Camada 3 — robustez, idempotência e escala.
//
//   1. Entradas inválidas: o validador tem de apanhar cada erro e cada aviso previstos;
//   2. Ficheiros reais: BOM UTF-8, CRLF, acentos, dados fora da pasta do projecto, recursivo;
//   3. Leitura sem escrita: hashes SHA-256 dos ficheiros antes e depois de carregar o projecto,
//      calcular as vistas e correr a CLI;
//   4. Idempotência do editor: ler → escrever → ler → escrever dá o mesmo ficheiro e os mesmos dados;
//   5. Escala: 6 000 registos sintéticos, tempo de validação pela CLI e das vistas.
//
// Uso: node validation/robustez/executar.mjs   (precisa de `npm run build` antes)
// Escreve validation/robustez/resultado_robustez.json e sai com 1 se algo falhar.

import assert from "node:assert/strict";
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..", "..");
const fixtureVault = join(raiz, "validation", "fixture", "vault");
const cli = join(raiz, "scripts", "uniqda.cjs");

const tmp = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uniqda-rob-"));
await build({ entryPoints: [join(raiz, "src/nucleo.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(tmp, "nucleo.cjs"), logLevel: "error" });
await build({ entryPoints: [join(raiz, "src/vistas.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(tmp, "vistas.cjs"), logLevel: "error" });
const Nm = await import(pathToFileURL(join(tmp, "nucleo.cjs")).href);
const N = Nm.default ?? Nm;
const Vm = await import(pathToFileURL(join(tmp, "vistas.cjs")).href);
const V = Vm.default ?? Vm;

// ---------- resultados ----------
const resultado = { entradas_invalidas: { ok: 0, falhas: [] }, ficheiros: { ok: 0, falhas: [] }, leitura: {}, idempotencia: { ok: 0, falhas: [] }, escala: { ok: 0, falhas: [] }, data: new Date().toISOString() };

async function caso(secao, nome, fn) {
	resultado[secao].ok ??= 0;
	resultado[secao].falhas ??= [];
	try {
		await fn();
		resultado[secao].ok++;
	} catch (e) {
		resultado[secao].falhas.push({ nome, erro: String(e.message ?? e) });
	}
}

// ---------- utilitários ----------
const mem = (m) => ({
	async ler(c) {
		return c in m ? m[c] : null;
	},
	async listar(pasta, rec) {
		const pre = pasta ? pasta + "/" : "";
		return Object.keys(m).filter((p) => p.startsWith(pre) && (rec || !p.slice(pre.length).includes("/")));
	},
});
const msg = (p) => p.problemas.map((x) => `${x.gravidade}:${x.campo ?? ""}:${x.mensagem}`).join("\n");
const erros = (p) => p.problemas.filter((x) => x.gravidade === "erro");
const avisos = (p) => p.problemas.filter((x) => x.gravidade === "aviso");

const PROJ = `---
uniqda: 1
nome: Teste
dados: dados
campos:
  - {id: casa, nome: Casa, tipo: texto, papel: caso, obrigatorio: true}
  - {id: data, nome: Data, tipo: data, papel: tempo}
  - {id: tema, nome: Tema, tipo: codigo, livro: temas, colunas: [Tema, Subtema], obrigatorio: true}
  - {id: estado, nome: Estado, tipo: enum, valores: [a, b]}
  - {id: n, nome: N, tipo: numero, papel: peso}
  - {id: rel, nome: Relação, tipo: relacao}
  - {id: txt, nome: Texto, tipo: texto, papel: texto}
---
`;
const LIVRO = `| Código | Nome | Pai |\n|:--|:--|:--|\n| A | Alfa | — |\n| A1 | Alfa um | A |\n| B | Beta | — |\n`;
const DADOS = `| Casa | Data | Tema | Subtema | Estado | N | Relação | Texto |\n|:--|:--|:--|:--|:--|:--|:--|:--|\n| X | 1923 | A | A1 | a | 3 | Y:musicos | um \\| dois |\n| X | 25 Dez. 1958–6 Jan. 1959 | B | — | b | — | — | três |\n| Z | séc. XIX | A | — | a | 2 | W:espaco | quatro |\n`;
const base = { "P/_projecto.md": PROJ, "P/_codigos/temas.md": LIVRO, "P/dados/d1.md": DADOS };

// ============================================================
// 1. Entradas inválidas — cada caso tem de dar o erro/aviso previsto
// ============================================================
{
	const m = {};
	await caso("entradas_invalidas", "sem frontmatter", async () => {
		const p = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": "texto sem YAML" }), "P");
		assert.match(msg(p), /não tem frontmatter/);
	});
	await caso("entradas_invalidas", "YAML inválido", async () => {
		const p = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": PROJ.replace("nome: Teste", "nome: [aberto") }), "P");
		assert.match(msg(p), /YAML do frontmatter não é válido/);
	});
	await caso("entradas_invalidas", "sem pasta do projecto", async () => {
		const p = await N.carregarProjeto(mem({}), "Q");
		assert.match(msg(p), /Não existe `_projecto.md`/);
	});
	await caso("entradas_invalidas", "nome em falta", async () => {
		const p = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": PROJ.replace("nome: Teste\n", "") }), "P");
		assert.match(msg(p), /Falta `nome`/);
	});
	await caso("entradas_invalidas", "id inválido e repetido", async () => {
		const p = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": PROJ.replace("{id: casa,", "{id: Casa,", 1).replace("{id: n,", "{id: data,") }), "P");
		const t = msg(p);
		assert.match(t, /id «Casa»/);
		assert.match(t, /está repetido/);
	});
	await caso("entradas_invalidas", "tipo e papel desconhecidos", async () => {
		const p = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": PROJ.replace("tipo: enum", "tipo: inteiro").replace("tipo: numero, papel: peso", "tipo: numero, papel: cronologia") }), "P");
		assert.match(msg(p), /Tipo «inteiro» desconhecido/);
		assert.match(msg(p), /Papel «cronologia» desconhecido/);
	});
	await caso("entradas_invalidas", "campo codigo sem livro, enum sem valores, tempo em texto", async () => {
		const mau = PROJ.replace("tipo: codigo, livro: temas, ", "tipo: codigo, ")
			.replace("tipo: enum, valores: [a, b]", "tipo: enum")
			.replace("tipo: data, papel: tempo", "tipo: texto, papel: tempo");
		const p = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": mau }), "P");
		const t = msg(p);
		assert.match(t, /precisa de `livro`/);
		assert.match(t, /precisa de `valores`/);
		assert.match(t, /exige o tipo data/);
	});
	await caso("entradas_invalidas", "dois campos caso", async () => {
		const mau = PROJ.replace("{id: estado, nome: Estado, tipo: enum, valores: [a, b]}", "{id: outro, nome: Outro, tipo: texto, papel: caso}");
		const p = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": mau }), "P");
		assert.match(msg(p), /Só um campo pode ter o papel «caso»/);
	});
	await caso("entradas_invalidas", "esquema inválido não lê dados", async () => {
		const p = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": PROJ.replace("nome: Teste", "nome: [aberto") }), "P");
		assert.equal(p.registos.length, 0);
	});
	await caso("entradas_invalidas", "livro sem coluna Código", async () => {
		const p = await N.carregarProjeto(mem({ ...base, "P/_codigos/temas.md": "| Sigla | Nome |\n|:--|:--|\n| A | Alfa |\n" }), "P");
		assert.match(msg(p), /não tem uma tabela com a coluna «Código»/);
	});
	await caso("entradas_invalidas", "código repetido, pai inexistente e ciclo no livro", async () => {
		const ciclo = "| Código | Nome | Pai |\n|:--|:--|:--|\n| A | a | B |\n| B | b | A |\n| A | rep | — |\n| C | c | Q |\n";
		const p = await N.carregarProjeto(mem({ ...base, "P/_codigos/temas.md": ciclo }), "P");
		const t = msg(p);
		assert.match(t, /código «A» está repetido/);
		assert.match(t, /ciclo de pais/);
		assert.match(t, /pai «Q» de «C» não existe/);
	});
	await caso("entradas_invalidas", "livro em falta", async () => {
		const p = await N.carregarProjeto(mem({ ...base, "P/_codigos/temas.md": null }), "P");
		assert.match(msg(p), /Falta o livro de códigos «temas»/);
	});
	await caso("entradas_invalidas", "linha com número errado de células", async () => {
		const mau = DADOS + "| X | 1923 | A | só quatro |\n";
		const p = await N.carregarProjeto(mem({ ...base, "P/dados/d1.md": mau }), "P");
		assert.match(msg(p), /células e o cabeçalho tem/);
	});
	await caso("entradas_invalidas", "código inexistente, enum inválido, peso não numérico", async () => {
		const mau = DADOS + "| X | 1923 | ZZ | — | c | abc | — | mau |\n";
		const p = await N.carregarProjeto(mem({ ...base, "P/dados/d1.md": mau }), "P");
		const t = msg(p);
		assert.match(t, /código «ZZ» não existe no livro/);
		assert.match(t, /«c» não é um valor admitido/);
		assert.match(t, /«abc» não é um número/);
	});
	await caso("entradas_invalidas", "relação mal formada", async () => {
		const mau = DADOS + "| X | 1923 | A | — | a | 1 | sem-dois-pontos | x |\n";
		const p = await N.carregarProjeto(mem({ ...base, "P/dados/d1.md": mau }), "P");
		assert.match(msg(p), /forma CASO:natureza/);
	});
	await caso("entradas_invalidas", "campo obrigatório vazio", async () => {
		const mau = "| Casa | Tema |\n|:--|:--|\n| X | — |\n";
		const p = await N.carregarProjeto(mem({ ...base, "P/dados/d1.md": mau }), "P");
		assert.match(msg(p), /campo obrigatório «Tema» está vazio|campo obrigatório «Casa» está vazio/);
	});
	await caso("entradas_invalidas", "data ilegível é aviso e relação externa é aviso", async () => {
		const p = await N.carregarProjeto(mem(base), "P");
		assert.equal(erros(p).length, 0, msg(p));
		const t = msg(p);
		assert.match(t, /Não há um ano legível em «séc. XIX»/);
		assert.match(t, /A relação nomeia «Y», que não é um caso/);
		assert.match(t, /A relação nomeia «W», que não é um caso/);
	});
	await caso("entradas_invalidas", "coluna desconhecida é aviso", async () => {
		const p = await N.carregarProjeto(mem({ ...base, "P/dados/d1.md": "| Casa | Tema | Inventada |\n|:--|:--|:--|\n| X | A | z |\n" }), "P");
		assert.match(msg(p), /coluna «Inventada» não corresponde a nenhum campo/);
		assert.equal(p.registos.length, 1);
	});
	await caso("entradas_invalidas", "sem tabelas reconhecidas dá aviso", async () => {
		const p = await N.carregarProjeto(mem({ ...base, "P/dados/d1.md": "| Outra | Coisa |\n|:--|:--|\n| 1 | 2 |\n" }), "P");
		assert.match(msg(p), /Nenhuma tabela de dados reconhecida/);
	});
	await caso("entradas_invalidas", "arquivo _ ignorado e regex ficheiros respeitada", async () => {
		const m = { ...base, "P/_projecto.md": PROJ.replace("dados: dados", "dados: dados\nficheiros: ^d[0-9]$"), "P/dados/d1_extra.md": DADOS, "P/dados/_rascunho.md": DADOS, "P/dados/d2.md": DADOS.replace("| X |", "| X |") };
		const p = await N.carregarProjeto(mem(m), "P");
		assert.equal(p.registos.length, 6, "só d1 e d2 contam");
	});
	await caso("entradas_invalidas", "ficheiros fora da pasta do projecto (dados: ../Outra)", async () => {
		const m = {
			...base,
			"P/_projecto.md": PROJ.replace("dados: dados", "dados: ../Outra"),
			"Outra/t.md": DADOS,
		};
		const p = await N.carregarProjeto(mem(m), "P");
		assert.equal(erros(p).length, 0, msg(p));
		assert.equal(p.registos.length, 3);
	});
}

// ============================================================
// 2. Ficheiros reais: BOM, CRLF, acentos, recursivo
// ============================================================
{
	await caso("ficheiros", "CRLF em _projecto.md e nas tabelas", async () => {
		const crlf = (s) => s.replace(/\n/g, "\r\n");
		const m = { ...base, "P/_projecto.md": crlf(PROJ), "P/_codigos/temas.md": crlf(LIVRO), "P/dados/d1.md": crlf(DADOS) };
		const p = await N.carregarProjeto(mem(m), "P");
		assert.equal(erros(p).length, 0, msg(p));
		assert.equal(p.registos.length, 3);
	});
	await caso("ficheiros", "BOM UTF-8 em _projecto.md e nas tabelas", async () => {
		const bom = (s) => "\uFEFF" + s;
		const m = { ...base, "P/_projecto.md": bom(PROJ), "P/_codigos/temas.md": bom(LIVRO), "P/dados/d1.md": bom(DADOS) };
		const p = await N.carregarProjeto(mem(m), "P");
		assert.equal(erros(p).length, 0, msg(p));
		assert.equal(p.registos.length, 3, "as 3 linhas com BOM nas tabelas");
	});
	await caso("ficheiros", "cabeçalhos com acentos e maiúsculas", async () => {
		const mau = "| casa | TEMA | subtema | RELAÇÃO |\n|:--|:--|:--|:--|\n| X | A | A1 | Y:musicos |\n";
		const p = await N.carregarProjeto(mem({ ...base, "P/dados/d1.md": mau }), "P");
		assert.equal(erros(p).length, 0, msg(p));
		assert.deepEqual(p.registos[0].cods.tema, ["A1"]);
	});
	await caso("ficheiros", "leitura recursiva de subpastas", async () => {
		const proj = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": PROJ.replace("dados: dados", "dados: dados\nrecursivo: true"), "P/dados/ano/d1.md": DADOS }), "P");
			assert.equal(proj.registos.length, 6, "d1.md na raiz e ano/d1.md na subpasta");
	});
}

// ============================================================
// 3. Leitura sem escrita — hashes SHA-256 antes e depois
// ============================================================
function hashesDaPasta(dir) {
	const out = {};
	const anda = (d) => {
		for (const nome of readdirSync(d).sort()) {
			const p = join(d, nome);
			const st = statSync(p);
			if (st.isDirectory()) anda(p);
			else out[relative(fixtureVault, p)] = createHash("sha256").update(readFileSync(p)).digest("hex");
		}
	};
	anda(dir);
	return out;
}
{
	const antes = hashesDaPasta(fixtureVault);
	const p = await N.carregarProjeto(
		{
			async ler(c) {
				try {
					return readFileSync(join(fixtureVault, c), "utf8");
				} catch {
					return null;
				}
			},
			async listar(pasta, rec) {
				const out = [];
				const anda = (rel) => {
					let ents = [];
					try {
						ents = readdirSync(join(fixtureVault, rel), { withFileTypes: true });
					} catch {
						return;
					}
					for (const e of ents) {
						const r = rel + "/" + e.name;
						if (e.isDirectory()) {
							if (rec) anda(r);
						} else if (e.name.endsWith(".md")) out.push(r);
					}
				};
				anda(pasta);
				return out;
			},
		},
		"Vale_do_Sado",
	);
	const facets = N.facetas(p);
	N.contagens(p.registos, facets.find((f) => f.id === "tema"), "peso");
	V.continuidade(p, p.registos, "tema", "principal", (r) => r.peso);
	V.composicao(p, p.registos, "tema", "detalhado", (r) => r.peso);
	V.rede(p.registos, "rel", (r) => r.peso);
	V.matriz(p, p.registos, "_caso", "detalhado", "tema", "principal", (r) => r.peso);
	execFileSync("node", [cli, "validar", "Vale_do_Sado", "--raiz", fixtureVault, "--json"]);
	const depois = hashesDaPasta(fixtureVault);
	const iguais = JSON.stringify(antes) === JSON.stringify(depois);
	resultado.leitura = { ficheiros: Object.keys(antes).length, hashes_iguais: iguais, alterados: Object.keys(antes).filter((k) => antes[k] !== depois[k]) };
	assert.ok(iguais, "abrir vistas e validar não pode alterar ficheiros: " + resultado.leitura.alterados.join(", "));
}

// ============================================================
// 4. Idempotência do editor (esquema e livro)
// ============================================================
{
	const com = PROJ.replace("uniqda: 1\n", "uniqda: 1\n# comentário que tem de sobreviver\n") + "\n# Corpo\n\nTexto do corpo.\n";
	const f1 = N.lerProjectoForm(com);
	const t1 = N.escreverProjecto(com, f1);
	const f2 = N.lerProjectoForm(t1);
	const t2 = N.escreverProjecto(t1, f2);
	const erros1 = N.verificarProjecto(t1).filter((x) => x.gravidade === "erro");
	const p1 = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": t1 }), "P");
	const p2 = await N.carregarProjeto(mem({ ...base, "P/_projecto.md": t2 }), "P");
	const okIdem = t1 === t2;
	const conserva = t1.includes("# comentário que tem de sobreviver") && t1.includes("Texto do corpo.") && erros1.length === 0;
	void p1;
	// p1/p2 têm o projecto "P" com dados de base: 3 registos
	const dados = JSON.stringify(p1.registos.map((r) => [r.caso, r.cods, r.peso, r.periodo])) === JSON.stringify(p2.registos.map((r) => [r.caso, r.cods, r.peso, r.periodo]));
	const livro = "# Livro\n\nIntrodução.\n\n" + LIVRO + "\nNota final.\n";
	const lv1 = N.lerLivro("temas", livro, "temas.md", []);
	const s1 = N.substituirTabelaLivro(livro, [...lv1.codigos.values()]);
	const pr = [];
	const lv2 = N.lerLivro("temas", s1, "temas.md", pr);
	const livroIgual = JSON.stringify([...lv1.codigos.values()]) === JSON.stringify([...lv2.codigos.values()]) && pr.length === 0;
	const textoConservado = s1.includes("Introdução.") && s1.includes("Nota final.");

	resultado.idempotencia = {
		ok: 0,
		falhas: [],
		esquema_estavel: okIdem,
		comentario_e_corpo_conservados: conserva,
		dados_iguais_depois_de_reescrever: dados,
		livro_estavel: livroIgual,
		texto_do_livro_conservado: textoConservado,
		registos: p1.registos.length,
	};
	await caso("idempotencia", "esquema: ler→escrever→ler→escrever é estável e conserva comentários e corpo", async () => {
		assert.ok(okIdem, "segundo escrever difere do primeiro");
		assert.ok(conserva, "comentário/corpo ou validação falharam");
		assert.equal(p1.registos.length, 3);
		assert.ok(dados, "dados diferentes depois de reescrever");
	});
	await caso("idempotencia", "livro: substituir a tabela e reler dá os mesmos códigos", async () => {
		assert.ok(livroIgual, "códigos diferentes depois de substituir a tabela: " + JSON.stringify(pr));
		assert.ok(textoConservado, "texto antes/depois da tabela perdido");
	});
}

// ============================================================
// 5. Escala — 4 casos × 1500 registos = 6000
// ============================================================
{
	const CASOS = 4;
	const POR_CASO = 1500;
	const NREG = CASOS * POR_CASO;
	const proj = `---
uniqda: 1
nome: Escala
dados: dados
campos:
  - {id: caso, nome: Caso, tipo: texto, papel: caso, obrigatorio: true}
  - {id: data, nome: Data, tipo: data, papel: tempo}
  - {id: tema, nome: Tema, tipo: codigo, livro: temas, obrigatorio: true}
  - {id: peso, nome: Peso, tipo: numero, papel: peso}
---
`;
	const livro = "| Código | Nome | Pai | Descrição |\n|:--|:--|:--|:--|\n| T | Tema | — | raiz |\n| T1 | Um | T | |\n| T2 | Dois | T | |\n| T3 | Três | T | |\n| T4 | Quatro | T | |\n";
	const dir = join(tmp, "vault_escala", "Escala", "dados");
	mkdirSync(dir, { recursive: true });
	mkdirSync(join(tmp, "vault_escala", ".obsidian"), { recursive: true });
	mkdirSync(join(tmp, "vault_escala", "Escala", "_codigos"), { recursive: true });
	writeFileSync(join(tmp, "vault_escala", "Escala", "_projecto.md"), proj);
	writeFileSync(join(tmp, "vault_escala", "Escala", "_codigos", "temas.md"), livro);
	for (let c = 0; c < CASOS; c++) {
		const linhas = ["| Caso | Data | Tema | Peso |", "|:--|:--|:--|:--|"];
		for (let i = 0; i < POR_CASO; i++) {
			const ano = 1900 + (i % 90);
			const tema = "T" + (1 + (i % 4));
			const peso = (i % 7) + 1;
			linhas.push(`| Caso ${c + 1} | ${ano} | ${tema} | ${peso} |`);
		}
		writeFileSync(join(dir, `c${c + 1}.md`), linhas.join("\n") + "\n");
	}
	const t0 = process.hrtime.bigint();
	let saida = null;
	try {
		saida = JSON.parse(execFileSync("node", [cli, "validar", "Escala", "--raiz", join(tmp, "vault_escala"), "--json"], { maxBuffer: 64 * 1024 * 1024 }).toString());
	} catch (e) {
		saida = JSON.parse(e.stdout.toString());
	}
	const tCli = Number(process.hrtime.bigint() - t0) / 1e9;

	const raizEscala = join(tmp, "vault_escala");
	const fsDisco = {
		async ler(c) {
			try {
				return readFileSync(join(raizEscala, c), "utf8");
			} catch {
				return null;
			}
		},
		async listar(pasta, rec) {
			const out = [];
			const anda = (rel) => {
				let ents = [];
				try {
					ents = readdirSync(join(raizEscala, rel), { withFileTypes: true });
				} catch {
					return;
				}
				for (const e of ents) {
					const r = rel + "/" + e.name;
					if (e.isDirectory()) {
						if (rec) anda(r);
					} else if (e.name.endsWith(".md")) out.push(r);
				}
			};
			anda(pasta);
			return out;
		},
	};
	const t2 = process.hrtime.bigint();
	const pe = await N.carregarProjeto(fsDisco, "Escala");
	V.continuidade(pe, pe.registos, "tema", "principal", (r) => r.peso);
	V.composicao(pe, pe.registos, "tema", "detalhado", (r) => r.peso);
	V.rede(pe.registos, "rel", (r) => r.peso);
	V.matriz(pe, pe.registos, "_caso", "detalhado", "tema", "principal", (r) => r.peso);
	const tVistas = Number(process.hrtime.bigint() - t2) / 1e9;
	const peso = pe.registos.reduce((s, r) => s + r.peso, 0);

	Object.assign(resultado.escala, {
		registos: pe.registos.length,
		peso_total: peso,
		erros: saida.erros,
		avisos: saida.avisos,
		resumo_cli: saida.resumo,
		validar_cli_segundos: Math.round(tCli * 1000) / 1000,
		carregar_e_vistas_segundos: Math.round(tVistas * 1000) / 1000,
	});
	await caso("escala", "6000 registos validam com 0 erros e o peso total previsto", async () => {
		assert.equal(pe.registos.length, 6000);
		assert.equal(peso, 23980);
		assert.equal(saida.erros, 0, saida.resumo);
		assert.match(saida.resumo, /6000 registos \(peso 23980\)/);
	});
}

// ---------- resumo ----------
const falhas = [...resultado.entradas_invalidas.falhas, ...resultado.ficheiros.falhas, ...resultado.idempotencia.falhas, ...resultado.escala.falhas];
writeFileSync(join(aqui, "resultado_robustez.json"), JSON.stringify(resultado, null, 2) + "\n");

console.log("─".repeat(64));
console.log("Camada 3 — robustez, idempotência e escala");
console.log("─".repeat(64));
console.log(`Entradas inválidas e ficheiros: ${resultado.entradas_invalidas.ok} ok, ${resultado.ficheiros.ok} ok`);
console.log(`Leitura sem escrita: ${resultado.leitura.hashes_iguais ? "OK" : "FALHOU"} (${resultado.leitura.ficheiros} ficheiros, SHA-256 iguais)`);
console.log(`Idempotência: ${resultado.idempotencia.ok} ok (esquema=${resultado.idempotencia.esquema_estavel}, livro=${resultado.idempotencia.livro_estavel})`);
console.log(`Escala: ${resultado.escala.registos} registos, peso ${resultado.escala.peso_total}, CLI ${resultado.escala.validar_cli_segundos}s, vistas ${resultado.escala.carregar_e_vistas_segundos}s, erros ${resultado.escala.erros}`);
const todas = [...falhas, ...(resultado.leitura.hashes_iguais ? [] : [{ nome: "leitura", erro: "hash alterado" }])];
if (todas.length) {
	console.log("\nFalhas:");
	for (const f of todas) console.log(`  ${f.nome}: ${f.erro.replace(/\s+/g, " ")}`);
}
console.log("─".repeat(64));
console.log(todas.length === 0 ? "RESULTADO: 0 falhas." : `RESULTADO: ${todas.length} falha(s).`);
process.exit(todas.length ? 1 : 0);
