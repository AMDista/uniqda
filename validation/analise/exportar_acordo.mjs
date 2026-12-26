// Camada 5 da validação: acordo por passagem. Escreve o que src/acordo_passagens.ts calcula e as passagens de cada
// codificador, para validation/analise/confrontar_acordo.py as contar à parte.
// Uso: node validation/analise/exportar_acordo.mjs <vault> <projecto> <saida.json>
import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtempSync, promises as fs, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "../..");
const [vault, pasta, saida] = process.argv.slice(2);
const T = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uq-ac-"));
const q = createRequire(import.meta.url);
const mod = async (m) => { await build({ entryPoints: [join(raiz, `src/${m}.ts`)], bundle: true, platform: "node", format: "cjs", outfile: join(T, `${m}.cjs`), logLevel: "error" }); return q(join(T, `${m}.cjs`)); };
const [N, C, P] = [await mod("nucleo"), await mod("codificacao"), await mod("acordo_passagens")];
const io = { async ler(c) { try { return readFileSync(join(vault, c), "utf8"); } catch { return null; } }, async listar(p) { try { return (await fs.readdir(join(vault, p))).filter((f) => f.endsWith(".md")).map((f) => `${p}/${f}`); } catch { return []; } } };
const p = await N.carregarProjeto(io, pasta);
const ti = p.esquema.revisao?.textoIntegral;
const integral = ti ? C.lerTextoIntegral(await io.ler(`${pasta}/${ti}`)) : new Map();
const textos = new Map(p.registos.map((r) => [r.id, C.textoDaUnidade(p, r, integral)]));
const cods = p.esquema.codificadores.map((c) => c.id).filter((c) => p.propostas.get(c)?.size);
const campos = p.esquema.campos.filter((c) => c.tipo === "codigo").map((c) => c.id);
// lidos: unidade e campo com alguma linha, mesmo sem códigos
const dados = Object.fromEntries(cods.map((c) => [c, { lidos: [...p.propostas.get(c)].flatMap(([u, m]) => [...m.keys()].filter((k) => !N.leituraParcial(p, c, u, k)).map((k) => [u, k])), trechos: [...textos].flatMap(([u, t]) => C.segmentosDe(p, c, u, t).filter((s) => !s.perdido && s.citacao).map((s) => [u, s.campo, s.codigo, s.ini, s.fim])) }]));
const acordos = [];
for (const a of cods) for (const b of cods) if (a < b) for (const campo of campos) for (const limiar of [0, 0.5, 0.9]) { const { porCodigo, inteiras, parciais, ...r } = P.acordoPassagens(p, textos, a, b, campo, limiar); acordos.push({ ...r, limiar }); }
writeFileSync(saida, JSON.stringify({ dados, acordos }));
console.log(`${pasta}: ${cods.join(", ")}; ${acordos.length} comparações`);
process.exit(0);
