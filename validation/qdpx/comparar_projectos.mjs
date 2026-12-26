// Camada 6 da validação: compara dois projectos do UniQDA, código a código e passagem a passagem. Serve para
// provar que uma ida e volta por QDPX (com ou sem outro programa pelo meio) não perde nada.
// As unidades de tabelas comparam-se pelo texto, porque no QDPX passam a um documento por caso.
// Uso: node validation/qdpx/comparar_projectos.mjs <vault> <original> <depois>
import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtempSync, promises as fs, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "../..");
const [vault, A, B] = process.argv.slice(2);
const T = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uq-cp-"));
const q = createRequire(import.meta.url);
const mod = async (m) => { await build({ entryPoints: [join(raiz, `src/${m}.ts`)], bundle: true, platform: "node", format: "cjs", outfile: join(T, `${m}.cjs`), logLevel: "error" }); return q(join(T, `${m}.cjs`)); };
const [N, C, R] = [await mod("nucleo"), await mod("codificacao"), await mod("refi")];
const listar = async (p, rec) => { let e; try { e = await fs.readdir(join(vault, p), { withFileTypes: true }); } catch { return []; } return (await Promise.all(e.map((f) => (f.isDirectory() ? (rec ? listar(`${p}/${f.name}`, rec) : []) : f.name.endsWith(".md") ? [`${p}/${f.name}`] : [])))).flat(); };
const io = { async ler(c) { try { return readFileSync(join(vault, c), "utf8"); } catch { return null; } }, listar };
const comp = (s) => s.replace(/\s+/g, " ").trim();
const conj = (l) => { const m = new Map(); for (const x of l) { const k = JSON.stringify(x); m.set(k, (m.get(k) ?? 0) + 1); } return m; };

async function retrato(pasta) {
	const p = await N.carregarProjeto(io, pasta);
	const erros = p.problemas.filter((x) => x.gravidade === "erro");
	if (erros.length) console.log(pasta, "tem erros:", erros.slice(0, 3).map((x) => x.mensagem));
	const ti = p.esquema.revisao?.textoIntegral;
	const integral = ti ? C.lerTextoIntegral(await io.ler(`${pasta}/${ti}`)) : new Map();
	const nome = Object.fromEntries(p.esquema.campos.map((c) => [c.id, c.nome]));
	const docs = p.registos.every((r) => r.texto !== undefined);
	const codigos = p.esquema.campos.filter((c) => c.tipo === "codigo").flatMap((c) => p.livros.get(c.livro).ordem.map((k) => { const x = p.livros.get(c.livro).codigos.get(k); return [c.nome, x.codigo, x.nome, x.pai, comp(x.descricao)]; }));
	const passagens = [];
	let perdidas = 0;
	for (const q of R.codificadoresExportaveis(p)) for (const r of p.registos) {
		const t = C.textoDaUnidade(p, r, integral);
		const segs = q.id ? C.segmentosDe(p, q.id, r.id, t) : p.esquema.campos.filter((c) => c.tipo === "codigo").flatMap((c) => (r.cods[c.id] ?? []).map((codigo) => ({ campo: c.id, codigo, ini: 0, fim: t.length, motivo: "" })));
		for (const s of segs) s.perdido ? perdidas++ : passagens.push({ q: q.nome, r, s: [nome[s.campo], s.codigo, comp(t.slice(s.ini, s.fim)), comp(s.motivo), s.ref?.extra?.Estado ?? ""], pos: [s.ini, s.fim] });
	}
	// a mesma passagem com o mesmo código e motivos diferentes sai numa só, com os motivos juntos
	const vistas = new Map();
	for (const x of passagens) { const k = JSON.stringify([x.q, x.r.id, x.s.slice(0, 2), x.pos]); const y = vistas.get(k); if (!y) vistas.set(k, x); else if (x.s[3] && !y.s[3].split(" · ").includes(x.s[3])) y.s[3] = [y.s[3], x.s[3]].filter(Boolean).join(" · "); }
	passagens.splice(0, passagens.length, ...vistas.values());
	const memos = (await R.lerMemos(io, pasta)).map((m) => comp(m.corpo));
	return { docs, codigos, passagens, perdidas, memos, textos: p.registos.map((r) => [r.id, r.caso, C.textoDaUnidade(p, r, integral)]), casos: [...new Set(p.registos.map((r) => r.caso))].sort() };
}
const [a, b] = [await retrato(A), await retrato(B)];
let falhas = 0;
const compara = (que, x, y) => { const [m, n] = [conj(x), conj(y)]; const falta = [...m].filter(([k, v]) => (n.get(k) ?? 0) < v), mais = [...n].filter(([k, v]) => (m.get(k) ?? 0) < v); falhas += falta.length + mais.length; console.log(`${que}: ${x.length} → ${y.length}; faltam ${falta.length}, a mais ${mais.length}`); for (const [k] of [...falta.slice(0, 3), ...mais.slice(0, 3)]) console.log("   ", k.slice(0, 260)); };
const chave = (x) => [x.q, ...x.s, ...(a.docs ? [x.r.id, ...x.pos] : [x.r.caso])];
compara("códigos", a.codigos, b.codigos);
compara("passagens", a.passagens.map(chave), b.passagens.map(chave));
compara("memorandos", a.memos, b.memos);
if (a.docs) compara("documentos", a.textos, b.textos); else compara("casos", a.casos, b.casos);
console.log(`RESULTADO: ${falhas} diferenças${a.perdidas ? ` (${a.perdidas} passagens já desligadas no original)` : ""}.`);
process.exit(falhas ? 1 : 0);
