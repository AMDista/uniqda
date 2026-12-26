// Camada 5 da validação: sobreposição de códigos. Calcula a matriz com src/analise.ts e escreve as passagens para
// o QualCoder e o oráculo em Python as contarem à parte (validation/analise/confrontar.py).
// Uso: node validation/analise/exportar_trechos.mjs <vault> <projecto> <codificador> <saida.json>
import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtempSync, promises as fs, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "../..");
const [vault, pasta, cod, saida] = process.argv.slice(2);
const T = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uq-an-"));
const q = createRequire(import.meta.url);
const mod = async (m) => { await build({ entryPoints: [join(raiz, `src/${m}.ts`)], bundle: true, platform: "node", format: "cjs", outfile: join(T, `${m}.cjs`), logLevel: "error" }); return q(join(T, `${m}.cjs`)); };
const [N, C, A] = [await mod("nucleo"), await mod("codificacao"), await mod("analise")];
const io = { async ler(c) { try { return readFileSync(join(vault, c), "utf8"); } catch { return null; } }, async listar(p) { try { return (await fs.readdir(join(vault, p))).filter((f) => f.endsWith(".md")).map((f) => `${p}/${f}`); } catch { return []; } } };
const p = await N.carregarProjeto(io, pasta);
const ti = p.esquema.revisao?.textoIntegral;
const c = A.corpus(p, cod, ti ? C.lerTextoIntegral(await io.ler(`${pasta}/${ti}`)) : new Map());
const campos = p.esquema.campos.filter((x) => x.tipo === "codigo").map((x) => x.id);
const matriz = {}, linha = {};
for (const a of campos) for (const b of campos) for (const [onde, modo] of [[matriz, "contagem"], [linha, "linha"]]) for (const [k, n] of A.sobreposicao(c, a, "detalhado", b, "detalhado", modo).m.celulas) { const [x, y] = k.split("\u0001"); onde[`${a}/${x} × ${b}/${y}`] = n; }
writeFileSync(saida, JSON.stringify({ perdidas: c.perdidas, textos: Object.fromEntries(c.textos), trechos: c.trechos.filter((t) => !t.inteira).map((t) => [t.unidade, `${t.campo}/${t.codigo}`, t.ini, t.fim]), matriz, linha }));
console.log(`${pasta} (${cod}): ${c.trechos.length} passagens, ${c.perdidas} desligadas, ${Object.keys(matriz).length} pares de códigos`);
process.exit(0);
