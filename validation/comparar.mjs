// Compara a saída real do UniQDA (nucleo.ts + vistas.ts) com os dois oráculos da camada 1:
//   1) validation/oraculo/esperado.json   (oráculo independente em Python)
//   2) validation/oraculo/calculado.json  (folha de cálculo do LibreOffice, recalculada por UNO)
// Sai com código 1 se houver qualquer diferença. Escreve validation/resultados-comparacao.json.
//
// Corre com: node validation/comparar.mjs   (ou npm run validacao:comparar)

import { build } from "esbuild";
import { mkdtempSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, "..");
const vault = join(aqui, "fixture", "vault");
const PASTA = "Vale_do_Sado";
const TOL = 1e-9;

const tmp = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uniqda-val-"));
await build({ entryPoints: [join(raiz, "src/nucleo.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(tmp, "nucleo.cjs"), logLevel: "error" });
await build({ entryPoints: [join(raiz, "src/vistas.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(tmp, "vistas.cjs"), logLevel: "error" });
const Nmod = await import(pathToFileURL(join(tmp, "nucleo.cjs")).href);
const N = Nmod.default ?? Nmod;
const Vmod = await import(pathToFileURL(join(tmp, "vistas.cjs")).href);
const V = Vmod.default ?? Vmod;

// ---- ficheiros do vault fictício, pelo disco ----
const fs = {
	async ler(c) {
		try {
			return readFileSync(join(vault, c), "utf8");
		} catch {
			return null;
		}
	},
	async listar(pasta, recursivo) {
		const out = [];
		const anda = (rel) => {
			let ents;
			try {
				ents = readdirSync(join(vault, rel), { withFileTypes: true });
			} catch {
				return;
			}
			for (const e of ents) {
				const r = rel ? `${rel}/${e.name}` : e.name;
				if (e.isDirectory()) {
					if (recursivo) anda(r);
				} else if (e.name.toLowerCase().endsWith(".md")) out.push(r);
			}
		};
		anda(pasta);
		return out;
	},
};

const proj = await N.carregarProjeto(fs, PASTA);
const w = (r) => r.peso;
const num = (x) => Math.round(Number(x) * 1e10) / 1e10;
const j = (a) => a.join("|");

// ---- achatar a saída real do UniQDA no mesmo espaço de chaves do oráculo ----
const actual = {};
actual["resumo.registos"] = proj.registos.length;
actual["resumo.peso"] = num(proj.registos.reduce((s, r) => s + r.peso, 0));
actual["resumo.casos"] = new Set(proj.registos.map((r) => r.caso)).size;
actual["resumo.tabelas"] = proj.tabelas;
actual["resumo.ficheiros"] = proj.ficheiros;
actual["resumo.erros"] = proj.problemas.filter((p) => p.gravidade === "erro").length;
actual["resumo.avisos"] = proj.problemas.filter((p) => p.gravidade === "aviso").length;
actual["resumo.texto"] = N.resumo(proj);

const facetas = N.facetas(proj);
for (const campo of ["tema", "meio"]) {
	for (const nivel of ["principal", "detalhado"]) {
		const peso = new Map();
		const linhas = new Map();
		const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
		if (nivel === "principal") {
			for (const r of proj.registos) {
				for (const k of V.chavesNivel(proj, campo, "principal", r)) {
					add(peso, k, r.peso);
					add(linhas, k, 1);
				}
			}
		} else {
			const fac = facetas.find((f) => f.id === campo);
			for (const [k, v] of N.contagens(proj.registos, fac, "peso")) add(peso, k, v);
			for (const [k, v] of N.contagens(proj.registos, fac, "linhas")) add(linhas, k, v);
		}
		for (const [k, v] of peso) actual[`contagens.${campo}.${nivel}.peso.${k}`] = num(v);
		for (const [k, v] of linhas) actual[`contagens.${campo}.${nivel}.linhas.${k}`] = v;
	}
	// linhas próprias e por raiz, caso a caso (é o que os QDA externos dão)
	for (const r of proj.registos) {
		for (const k of V.chavesNivel(proj, campo, "detalhado", r)) {
			const key = `por_caso.${campo}.${r.caso}.${k}`;
			actual[key] = (actual[key] ?? 0) + 1;
		}
		for (const k of V.chavesNivel(proj, campo, "principal", r)) {
			const key = `por_caso_principal.${campo}.${r.caso}.${k}`;
			actual[key] = (actual[key] ?? 0) + 1;
		}
	}
}

for (const nivel of ["principal", "detalhado"]) {
	const c = V.continuidade(proj, proj.registos, "tema", nivel, w);
	actual[`continuidade.tema.${nivel}.periodos`] = j(c.periodos);
	for (const m of c.casos) {
		actual[`continuidade.tema.${nivel}.${m.caso}.total`] = num(m.total);
		actual[`continuidade.tema.${nivel}.${m.caso}.semData`] = num(m.semData);
		for (const [chave, porP] of Object.entries(m.celulas)) {
			for (const [p, v] of Object.entries(porP)) actual[`continuidade.tema.${nivel}.${m.caso}.${chave}@${p}`] = num(v);
		}
	}
	const co = V.composicao(proj, proj.registos, "tema", nivel, w);
	actual[`composicao.tema.${nivel}.periodos`] = j(co.periodos);
	actual[`composicao.tema.${nivel}.chaves`] = j(co.chaves);
	for (const m of co.casos) {
		actual[`composicao.tema.${nivel}.${m.caso}.total`] = num(m.total);
		for (const [p, ks] of Object.entries(m.celulas)) {
			for (const [chave, v] of Object.entries(ks)) actual[`composicao.tema.${nivel}.${m.caso}@${p}.${chave}`] = num(v);
		}
	}
}

const red = V.rede(proj.registos, "rel", w);
for (const n of red.nos) {
	actual[`rede.nos.${n.codigo}.peso`] = num(n.peso);
	actual[`rede.nos.${n.codigo}.emitido`] = num(n.emitido);
	actual[`rede.nos.${n.codigo}.recebido`] = num(n.recebido);
}
for (const a of red.arestas) {
	const base = `rede.arestas.${a.de}>${a.para}>${a.natureza}`;
	actual[`${base}.peso`] = num(a.peso);
	actual[`${base}.linhas`] = a.linhas;
}

for (const [nome, nivel] of [
	["caso_tema_principal", "principal"],
	["caso_tema_detalhado", "detalhado"],
]) {
	const m = V.matriz(proj, proj.registos, "_caso", "detalhado", "tema", nivel, w);
	actual[`matriz.${nome}.linhas`] = j(m.linhas);
	actual[`matriz.${nome}.colunas`] = j(m.colunas);
	actual[`matriz.${nome}.maximo`] = num(m.maximo);
	actual[`matriz.${nome}.semCodigo`] = num(m.semCodigo);
	for (const [k, v] of m.celulas) {
		const [l, c] = k.split("\u0001");
		actual[`matriz.${nome}.celulas.${l}>${c}`] = num(v);
	}
	for (const [k, v] of m.totalLinha) actual[`matriz.${nome}.totalLinha.${k}`] = num(v);
	for (const [k, v] of m.totalColuna) actual[`matriz.${nome}.totalColuna.${k}`] = num(v);
}

// ---- confronto ----
const plano = JSON.parse(readFileSync(join(aqui, "oraculo", "plano.json"), "utf8"));
const esperado = JSON.parse(readFileSync(join(aqui, "oraculo", "esperado.json"), "utf8"));
const calc = JSON.parse(readFileSync(join(aqui, "oraculo", "calculado.json"), "utf8"));

const igual = (a, b) => {
	if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= TOL;
	if (typeof a === "string" && typeof b === "number") {
		const x = Number(a);
		return a.trim() !== "" && Number.isFinite(x) && Math.abs(x - b) <= TOL;
	}
	return String(a) === String(b);
};

const diffsOraculo = [];
const diffsCalc = [];
const faltam = [];
for (const [k, v] of Object.entries(plano)) {
	if (!(k in actual)) faltam.push(k);
	else if (!igual(actual[k], v)) diffsOraculo.push({ chave: k, uniqda: actual[k], esperado: v });
}
const calcChaves = Object.keys(calc);
for (const k of calcChaves) {
	if (k in actual && !igual(actual[k], calc[k])) diffsCalc.push({ chave: k, uniqda: actual[k], calc: calc[k] });
}

// avisos esperados
const avisosEsperados = esperado.avisos_esperados ?? [];
const avisosEncontrados = avisosEsperados.map((a) => ({
	...a,
	encontrado: proj.problemas.some((p) => p.gravidade === "aviso" && p.campo === a.campo && p.mensagem.includes(a.contem)),
}));
const avisosFaltam = avisosEncontrados.filter((a) => !a.encontrado);

// categorias
const categorias = {};
for (const k of Object.keys(plano)) {
	const cat = k.split(".")[0];
	categorias[cat] ??= { chaves: 0, iguais: 0 };
	categorias[cat].chaves++;
	if (k in actual && igual(actual[k], plano[k])) categorias[cat].iguais++;
}

const resumo = {
	data: new Date().toISOString(),
	fixture: PASTA,
	plugin: {
		registos: proj.registos.length,
		erros: actual["resumo.erros"],
		avisos: actual["resumo.avisos"],
		resumo: actual["resumo.texto"],
	},
	oraculo_python: { chaves: Object.keys(plano).length, iguais: Object.keys(plano).length - diffsOraculo.length - faltam.length, diferentes: diffsOraculo, ausentes: faltam },
	oraculo_calc: { chaves: calcChaves.length, iguais: calcChaves.filter((k) => k in actual && !diffsCalc.some((d) => d.chave === k)).length, diferentes: diffsCalc },
	avisos: { esperados: avisosEsperados.length, encontrados: avisosFaltam.length ? avisosEncontrados : avisosEncontrados, faltam: avisosFaltam },
	categorias,
};

writeFileSync(join(aqui, "resultados-comparacao.json"), JSON.stringify(resumo, null, 2) + "\n");

const linha = "─".repeat(64);
console.log(linha);
console.log("Comparação UniQDA × oráculo Python × folha de cálculo Calc");
console.log(linha);
console.log(`Projecto          ${PASTA}`);
console.log(`UniQDA            ${actual["resumo.texto"]}`);
console.log(linha);
console.log("Categoria           chaves   iguais");
for (const [cat, c] of Object.entries(categorias)) {
	console.log(`${cat.padEnd(18)} ${String(c.chaves).padStart(6)} ${String(c.iguais).padStart(8)}`);
}
console.log(linha);
console.log(`Oráculo Python     ${resumo.oraculo_python.iguais}/${resumo.oraculo_python.chaves} iguais` + (diffsOraculo.length || faltam.length ? `  (${diffsOraculo.length} diferentes, ${faltam.length} ausentes)` : "  (0 diferenças)"));
console.log(`Folha de cálculo   ${resumo.oraculo_calc.iguais}/${resumo.oraculo_calc.chaves} iguais` + (diffsCalc.length ? `  (${diffsCalc.length} diferenças)` : "  (0 diferenças)"));
console.log(`Avisos esperados   ${avisosEsperados.length - avisosFaltam.length}/${avisosEsperados.length} encontrados`);
if (diffsOraculo.length) {
	console.log("\nDiferenças (Python):");
	for (const d of diffsOraculo.slice(0, 30)) console.log(`  ${d.chave}: UniQDA=${d.uniqda} esperado=${d.esperado}`);
}
if (diffsCalc.length) {
	console.log("\nDiferenças (Calc):");
	for (const d of diffsCalc.slice(0, 30)) console.log(`  ${d.chave}: UniQDA=${d.uniqda} calc=${d.calc}`);
}
if (faltam.length) {
	console.log("\nChaves ausentes na saída do UniQDA:");
	for (const k of faltam.slice(0, 30)) console.log(`  ${k}`);
}
if (avisosFaltam.length) {
	console.log("\nAvisos esperados que o UniQDA não deu:");
	for (const a of avisosFaltam) console.log(`  campo=${a.campo} contém «${a.contem}»`);
}
const ok = !diffsOraculo.length && !diffsCalc.length && !faltam.length && !avisosFaltam.length;
console.log(linha);
console.log(ok ? "RESULTADO: 0 diferenças — a saída do UniQDA coincide com os dois oráculos." : "RESULTADO: há diferenças (ver acima).");
process.exit(ok ? 0 : 1);
