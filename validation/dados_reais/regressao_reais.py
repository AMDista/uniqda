#!/usr/bin/env python3
"""Camada 4 — regressão nos dados reais da tese (sem copiar dados para o repositório).

Corre a CLI do UniQDA (a deste repositório) sobre os três projectos reais do Vault e confronta os
totais agregados com os números publicados na tese (macros de cap4_dados.tex e a tabela do Anexo J).
Não lê nem guarda o conteúdo dos registos: só contagens, avisos por campo e os números publicados.

Equivalência verificada para as actividades:
    linhas publicadas (\\dtotalLinhas = 1860) = tabela principal (1325) + tabela INS (535)
    ocorrências publicadas (\\dtotalOcorr = 2152) = peso da tabela principal (1617) + 535 (uma por INS)
O projecto UniQDA_actividades valida as tabelas principais (regime, figura, tipo); a tabela INS
(Tipo INS, Descrição) tem outro esquema e fica fora do projecto — daí a subtracção de \\dnumINS.

Uso:
  VAULT=~/Nextcloud/Vault npm run validacao:reais
  (ou: python3 validation/dados_reais/regressao_reais.py --vault ~/Nextcloud/Vault)

Sem Vault (por exemplo, numa cópia pública do repositório) o script diz que não se aplica e sai 0,
sem tocar no resultado guardado.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[2]
SAIDA = RAIZ / "validation" / "dados_reais" / "regressao_reais.json"
CLI = RAIZ / "scripts" / "uniqda.cjs"

PROJECTOS = {
    "actividades": "Doutoramento/UniQDA_actividades",
    "entrevistas": "Doutoramento/UniQDA_entrevistas",
    "libretos": "Doutoramento/UniQDA_libretos",
}


def validar(vault: Path, rel: str) -> dict:
    r = subprocess.run(
        ["node", str(CLI), "validar", rel, "--raiz", str(vault), "--json"],
        capture_output=True,
        text=True,
        check=False,
    )
    if not r.stdout.strip():
        raise RuntimeError(f"validar {rel}: sem saída (exit {r.returncode}): {r.stderr.strip()}")
    j = json.loads(r.stdout)
    j["_exit"] = r.returncode
    return j


def contar_tabelas_actividades(vault: Path) -> tuple[int, int]:
    """Conta linhas das tabelas principais (com Evento) e das tabelas INS (Tipo INS) dos ficheiros A-Z0-9."""
    pasta = vault / "Doutoramento" / "Codificacao_actividades"
    main = ins = 0
    for f in sorted(pasta.glob("*.md")):
        if not re.match(r"^[A-Z0-9]+\.md$", f.name):
            continue
        L = f.read_text(encoding="utf-8").splitlines()
        i = 0
        while i < len(L):
            if L[i].strip().startswith("|") and i + 1 < len(L) and re.match(r"^\s*\|?\s*:?-{2,}", L[i + 1]):
                cab, j, n = L[i], i + 2, 0
                while j < len(L) and L[j].strip().startswith("|"):
                    n += 1
                    j += 1
                if "Evento" in cab:
                    main += n
                elif "Tipo INS" in cab:
                    ins += n
                i = j
            else:
                i += 1
    return main, ins


def ler_macros(caminho: Path) -> dict[str, int]:
    if not caminho.exists():
        return {}
    out = {}
    for m in re.finditer(r"\\newcommand\{\\d(\w+)\}\{([0-9\\, ]+)\}", caminho.read_text(encoding="utf-8")):
        out[m.group(1)] = int(m.group(2).replace("\\,", "").replace(" ", ""))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--vault", default=os.environ.get("VAULT", str(Path.home() / "Nextcloud" / "Vault")))
    args = ap.parse_args()
    vault = Path(args.vault).expanduser()

    if not (vault / "Doutoramento").is_dir() or not CLI.exists():
        print("Sem Vault (ou sem CLI construída): regressão nos dados reais não se aplica aqui.")
        print("Numa cópia pública do repositório isto é esperado; no Vault corre com `npm run validacao:reais`.")
        return 0

    res: dict = {"vault": str(vault), "projectos": {}, "publicados": {}, "verificacoes": [], "falhas": []}

    def verifica(nome: str, esperado, obtido) -> None:
        ok = esperado == obtido
        res["verificacoes"].append({"nome": nome, "esperado": esperado, "obtido": obtido, "ok": ok})
        if not ok:
            res["falhas"].append(f"{nome}: esperado {esperado}, obtido {obtido}")

    for chave, rel in PROJECTOS.items():
        j = validar(vault, rel)
        avisos_por_campo: dict[str, int] = {}
        for p in j["problemas"]:
            if p["gravidade"] == "aviso":
                c = p.get("campo") or "-"
                avisos_por_campo[c] = avisos_por_campo.get(c, 0) + 1
        # resumo textual guardado só para leitura humana (números, não conteúdo)
        res["projectos"][chave] = {
            "caminho": rel,
            "resumo": j["resumo"],
            "registos": int(re.search(r"(\d+) registos", j["resumo"]).group(1)),
            "peso": float(re.search(r"peso ([0-9.]+)\)", j["resumo"]).group(1)),
            "casos": int(re.search(r"(\d+) casos", j["resumo"]).group(1)),
            "erros": j["erros"],
            "avisos": j["avisos"],
            "avisos_por_campo": avisos_por_campo,
            "exit": j["_exit"],
        }

    a, e, l = (res["projectos"][k] for k in ("actividades", "entrevistas", "libretos"))

    # 1. zero erros em todos e a CLI sai 0
    for chave, p in res["projectos"].items():
        verifica(f"{chave}: 0 erros", 0, p["erros"])
        verifica(f"{chave}: CLI exit 0", 0, p["exit"])

    # 2. totais da tabela principal das actividades = publicados menos INS
    main_rows, ins_rows = contar_tabelas_actividades(vault)
    macros = ler_macros(vault / "Doutoramento" / "Tese_LaTeX" / "chapters" / "cap4_dados.tex")
    res["publicados"] = {"macros_cap4": macros, "tabelas_actividades": {"principais": main_rows, "ins": ins_rows}}
    verifica("actividades: linhas da tabela principal", 1325, main_rows)
    verifica("actividades: linhas da tabela INS", 535, ins_rows)
    verifica("actividades: registos do projecto = tabela principal", main_rows, a["registos"])
    verifica("actividades: peso do projecto = ocorrências das tabelas principais (publicado − INS)", macros.get("totalOcorr", 0) - ins_rows, int(a["peso"]))
    verifica("actividades: publicado dtotalLinhas = principal + INS", macros.get("totalLinhas"), main_rows + ins_rows)
    verifica("actividades: publicado dtotalCasas", macros.get("totalCasas"), a["casos"])
    verifica("actividades: 14 casos", 14, a["casos"])
    verifica("actividades: avisos esperados (1 data + 4 relações externas)", {"data": 1, "relacao": 4}, a["avisos_por_campo"])
    verifica("entrevistas: unidades = publicado dnumEntrevUnidades", macros.get("numEntrevUnidades"), e["registos"])
    verifica("entrevistas: 309 unidades, 0 avisos", [309, 0], [e["registos"], e["avisos"]])
    verifica("libretos: 168 unidades, 5 obras, 0 avisos", [168, 5, 0], [l["registos"], l["casos"], l["avisos"]])

    anexo_j = vault / "Doutoramento" / "Tese_LaTeX" / "chapters" / "anexo-j.tex"
    if anexo_j.exists():
        m = re.search(r"UniQDA\\_libretos.*?&\s*5\s+obras\s*&\s*(\d+)", anexo_j.read_text(encoding="utf-8"))
        if m:
            res["publicados"]["anexo_j_libretos"] = int(m.group(1))
            verifica("libretos: unidades = Anexo J", int(m.group(1)), l["registos"])

    SAIDA.parent.mkdir(parents=True, exist_ok=True)
    SAIDA.write_text(json.dumps(res, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print("─" * 64)
    print("Camada 4 — regressão nos dados reais da tese (só agregados)")
    print("─" * 64)
    for chave, p in res["projectos"].items():
        print(f"{chave:12} {p['resumo']}")
    print("─" * 64)
    print(f"Verificações: {len(res['verificacoes'])} ({sum(1 for v in res['verificacoes'] if v['ok'])} ok)")
    if res["falhas"]:
        print("Falhas:")
        for f in res["falhas"]:
            print("  ", f)
    print("─" * 64)
    print("RESULTADO: totais reais coincidem com os publicados." if not res["falhas"] else "RESULTADO: há divergências.")
    return 0 if not res["falhas"] else 1


if __name__ == "__main__":
    sys.exit(main())
