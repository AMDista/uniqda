"""Monta o vault de teste do UniQDA 0.2.0 com uma cópia dos libretos (v2) e importa as passagens.

Não toca no projecto real: copia para ~/Projetos/uniqda-teste/Libretos e confere as contagens
importadas contra os JSON das passagens, de forma independente do plugin.
"""
import glob, json, os, re, shutil, subprocess, sys

ORIG = os.path.expanduser("~/Nextcloud/Vault/Doutoramento/UniQDA_libretos")
VAULT = os.path.expanduser("~/Projetos/uniqda-teste")
DEST = VAULT + "/Libretos"
CLI = os.path.expanduser("~/Projetos/uniqda/scripts/uniqda.cjs")
COD = {"opus": "decide", "gemini": "decide", "deepseek": "pista"}
NOMES = {"opus": "Claude Opus 5.5", "gemini": "Gemini 4 Carbon (medium)", "deepseek": "DeepSeek V4.1 Flash 1214"}

if os.path.exists(DEST):
    shutil.rmtree(DEST)
os.makedirs(VAULT + "/.obsidian", exist_ok=True)
os.makedirs(DEST)
shutil.copytree(ORIG + "/dados", DEST + "/dados")
shutil.copytree(ORIG + "/_codigos_v2", DEST + "/_codigos")
proj = open(ORIG + "/_projecto.md", encoding="utf-8").read()
proj = proj.replace("{id: tema, nome: Tema, tipo: codigo, livro: tema, multiplo: true}",
                    "{id: tema, nome: Tema, tipo: codigo, livro: tema, multiplo: true, min: 1, max: 3}")
proj = proj.replace("{id: figura, nome: Figura, tipo: codigo, livro: figura, multiplo: true}",
                    "{id: figura, nome: Figura, tipo: codigo, livro: figura, multiplo: true, min: 1, max: 3}")
proj = proj.replace("{id: registo, nome: Registo, tipo: codigo, livro: registo, multiplo: true}",
                    "{id: registo, nome: Registo, tipo: codigo, livro: registo, multiplo: true, min: 1, max: 4, ramos: {A: [1, 1], B: [0, 3]}}\n"
                    "  - {id: valoracao, nome: Valoração, tipo: codigo, livro: valoracao}")
assert proj.count("min: 1") == 3, "esquema mudou: rever substituições"
proj = proj.replace("\n---\n", "\ncodificadores:\n" + "".join(
    f'  - {{id: {k}, nome: "{NOMES[k]}", tipo: modelo, papel: {v}}}\n' for k, v in COD.items())
    + "revisao: {pasta: _revisao, confirmar: 0.1, semente: 2026}\n---\n", 1)
open(DEST + "/_projecto.md", "w", encoding="utf-8").write(proj)

ok = True
for k in COD:
    pasta = f"{ORIG}/_trabalho/passagem_v2_{k}"
    out = subprocess.run(["node", CLI, "importar", "Libretos", "--codificador", k, "--de", pasta, "--raiz", VAULT],
                         capture_output=True, text=True)
    print(out.stdout.strip() or out.stderr.strip())
    # contagem independente
    unid, linhas = set(), 0
    for f in sorted(glob.glob(pasta + "/lote*[0-9].json")):
        for u in json.load(open(f, encoding="utf-8"))["unidades"]:
            if u["id"] in unid:
                continue
            unid.add(u["id"])
            for liv in ["tema", "figura", "registo", "valoracao", "referencia"]:
                if liv in u:
                    linhas += max(1, len(u[liv]))
    tab = [l for l in open(f"{DEST}/_codificadores/{k}.md", encoding="utf-8") if re.match(r"^\| [A-Z]+-\d{3} \|", l)]
    m = re.search(r"(\d+) unidades, (\d+) linhas", out.stdout)
    igual = m and int(m.group(1)) == len(unid) and int(m.group(2)) == linhas == len(tab)
    ok &= bool(igual)
    print(f"  conferência: {len(unid)} unidades, {linhas} linhas esperadas, {len(tab)} linhas na tabela -> {'OK' if igual else 'DIFERENTE'}")

r = subprocess.run(["node", CLI, "validar", "Libretos", "--raiz", VAULT, "--json"], capture_output=True, text=True)
j = json.loads(r.stdout)
print(j["resumo"])
from collections import Counter
cnt = Counter((p["gravidade"], re.sub(r"«[^»]*»|\d+", "#", p["mensagem"])[:90], p["ficheiro"].split("/")[-2] if "/" in p["ficheiro"] else "") for p in j["problemas"])
for (g, m, f), n in cnt.most_common(25):
    print(f"  {g:5} {n:4}  [{f}] {m}")
sys.exit(0 if ok else 1)
