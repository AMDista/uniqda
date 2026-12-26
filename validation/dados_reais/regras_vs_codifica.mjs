// Confronto local (fora do repositório público): verificarRegras do UniQDA × regras de codifica.py (v2).
// Gera conjuntos aleatórios de códigos por livro e compara aceita/rejeita com a mesma regra escrita em Python.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const raiz = new URL("../..", import.meta.url).pathname;
const out = join(process.env.TMPDIR ?? "/tmp", "nucleo_regras.cjs");
await build({ entryPoints: [join(raiz, "src/nucleo.ts")], bundle: true, platform: "node", format: "cjs", outfile: out, logLevel: "error" });
const N = (await import(out)).default;
const P = process.env.HOME + "/Projetos/uniqda-teste/Libretos";
const { esquema } = N.lerEsquema(readFileSync(P + "/_projecto.md", "utf8"), "_projecto.md");
// a valoração do teste não tem regras no esquema da cópia; aqui aplica-se a de codifica.py
esquema.campos.find((c) => c.id === "valoracao").min = 1;
esquema.campos.find((c) => c.id === "valoracao").max = 1;
let semente = 7;
const rnd = () => ((semente = (semente * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const casos = [];
for (const id of ["tema", "figura", "registo", "valoracao"]) {
	const c = esquema.campos.find((x) => x.id === id);
	const livro = N.lerLivro(c.livro, readFileSync(`${P}/_codigos/${c.livro}.md`, "utf8"), "", []);
	const fl = [...N.folhas(livro)];
	for (let k = 0; k < 400; k++) {
		const n = Math.floor(rnd() * 6);
		const s = [...new Set(Array.from({ length: n }, () => fl[Math.floor(rnd() * fl.length)]))];
		casos.push({ livro: id, codigos: s, uniqda: N.verificarRegras(c, livro, s).length === 0 });
	}
}
const py = `
import json,sys,os
os.environ["CODIFICA_VERSAO"]="v2"
sys.path.insert(0, os.path.expanduser("~/Nextcloud/Vault/Doutoramento/UniQDA_libretos/_scripts"))
import codifica as C
casos=json.load(sys.stdin); out=[]
for c in casos:
    mn,mx=C.CARD[c["livro"]]; s=c["codigos"]; ok=mn<=len(s)<=mx
    if c["livro"]=="registo":
        ok = ok and sum(x.startswith("A") for x in s)==1 and sum(x.startswith("B") for x in s)<=C.MAX_B
    out.append(ok)
print(json.dumps(out))`;
const res = JSON.parse(execFileSync("python3", ["-c", py], { input: JSON.stringify(casos) }).toString());
const dif = casos.filter((c, i) => c.uniqda !== res[i]);
console.log(`${casos.length} conjuntos; aceites pelo UniQDA ${casos.filter((c) => c.uniqda).length}; diferenças ${dif.length}`);
for (const d of dif.slice(0, 10)) console.log(d);
process.exit(dif.length ? 1 : 0);
