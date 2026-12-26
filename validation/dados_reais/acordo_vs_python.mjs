// Confronto local da fase 3: acordo.ts sobre a cópia dos libretos × cálculo independente em Python
// (a partir dos JSON das passagens) × NLTK (α com distância MASI).
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const raiz = new URL("../..", import.meta.url).pathname;
const tmp = process.env.TMPDIR ?? "/tmp";
for (const m of ["nucleo", "acordo"]) await build({ entryPoints: [join(raiz, `src/${m}.ts`)], bundle: true, platform: "node", format: "cjs", outfile: join(tmp, `${m}_ac.cjs`), logLevel: "error" });
const N = (await import(join(tmp, "nucleo_ac.cjs"))).default;
const A = (await import(join(tmp, "acordo_ac.cjs"))).default;
const VAULT = process.env.HOME + "/Projetos/uniqda-teste";
const fs = {
	async ler(c) { try { return readFileSync(join(VAULT, c), "utf8"); } catch { return null; } },
	async listar(p) { return execFileSync("ls", [join(VAULT, p)]).toString().split("\n").filter((f) => f.endsWith(".md")).map((f) => `${p}/${f}`); },
};
const proj = await N.carregarProjeto(fs, "Libretos");
const CAMPOS = ["tema", "figura", "registo", "valoracao", "referencia"];
const COD = ["opus", "gemini", "deepseek"];
const js = {};
for (const c of CAMPOS) {
	for (const [a, b] of [["opus", "gemini"], ["opus", "deepseek"], ["gemini", "deepseek"]]) {
		const r = A.acordoPar(proj, a, b, c);
		js[`${c}|${a}|${b}`] = [r.n, r.tipos.igual, +r.jaccard.toFixed(6), r.tipos.aContemB, r.tipos.bContemA, r.tipos.parcial, r.tipos.disjuntos];
	}
	const p = A.padroes(proj, COD, c);
	js[`${c}|padroes`] = [p.n, p.unanime, p.maioria, p.semMaioria, ...COD.map((x) => p.isolados[x])];
	const al = A.alfaMasi(proj, COD, c);
	js[`${c}|alfa`] = [al.unidades, al.n, +al.alfa.toFixed(6)];
}
const py = String.raw`
import json, glob, sys, collections
from nltk.metrics.agreement import AnnotationTask
from nltk.metrics.distance import masi_distance
T = "/home/miguel/Nextcloud/Vault/Doutoramento/UniQDA_libretos/_trabalho/"
def carrega(n):
    o = {}
    for f in sorted(glob.glob(T + "passagem_v2_%s/lote*[0-9].json" % n)):
        for u in json.load(open(f))["unidades"]:
            o.setdefault(u["id"], u)
    return o
P = {n: carrega(n) for n in ["opus", "gemini", "deepseek"]}
ids = [json.loads(l)["id"] for l in open(T + "corpus_integral.jsonl")]
S = lambda n, i, c: frozenset(x["codigo"] for x in P[n][i][c]) if i in P[n] and c in P[n][i] else None
def tipo(a, b):
    if a == b: return "igual"
    if b < a: return "aContemB"
    if a < b: return "bContemA"
    return "parcial" if a & b else "disjuntos"
def masi(a, b):
    if not a and not b: return 0.0
    return masi_distance(set(a), set(b))
out = {}
for c in ["tema", "figura", "registo", "valoracao", "referencia"]:
    for a, b in [("opus", "gemini"), ("opus", "deepseek"), ("gemini", "deepseek")]:
        t = collections.Counter(); n = 0; jac = 0
        for i in ids:
            x, y = S(a, i, c), S(b, i, c)
            if x is None or y is None: continue
            n += 1; t[tipo(x, y)] += 1; jac += len(x & y) / len(x | y) if x | y else 1
        out["%s|%s|%s" % (c, a, b)] = [n, t["igual"], round(jac / n, 6), t["aContemB"], t["bContemA"], t["parcial"], t["disjuntos"]]
    cods = ["opus", "gemini", "deepseek"]; pc = collections.Counter(); iso = collections.Counter()
    for i in ids:
        s = [S(k, i, c) for k in cods]
        if None in s: continue
        pc["n"] += 1; cnt = collections.Counter(s); mx = max(cnt.values())
        pc["u" if mx == 3 else "m" if mx == 2 else "s"] += 1
        if mx == 2:
            for k, v in zip(cods, s):
                if cnt[v] == 1: iso[k] += 1
    out[c + "|padroes"] = [pc["n"], pc["u"], pc["m"], pc["s"]] + [iso[k] for k in cods]
    dados = [(k, i, S(k, i, c)) for i in ids for k in cods if S(k, i, c) is not None and sum(S(z, i, c) is not None for z in cods) >= 2]
    t = AnnotationTask(data=dados, distance=masi)
    out[c + "|alfa"] = [len({i for _, i, _ in dados}), len(dados), round(t.alpha(), 6)]
print(json.dumps(out))
`;
const pyOut = JSON.parse(execFileSync(process.env.HOME + "/.hermes/cache/scratch/nltkenv/bin/python", ["-c", py]).toString());
let dif = 0;
for (const k of Object.keys(js)) {
	const ok = JSON.stringify(js[k]) === JSON.stringify(pyOut[k]) || (k.endsWith("alfa") && js[k][0] === pyOut[k][0] && js[k][1] === pyOut[k][1] && Math.abs(js[k][2] - pyOut[k][2]) < 1e-6);
	if (!ok) { dif++; console.log("DIFERENTE", k, js[k], pyOut[k]); }
}
console.log(`${Object.keys(js).length} quadros comparados; ${dif} diferenças`);
console.log("Opus×Gemini tema:", js["tema|opus|gemini"], "α tema:", js["tema|alfa"]);
process.exit(dif ? 1 : 0);
