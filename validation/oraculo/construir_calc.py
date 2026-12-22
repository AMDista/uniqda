#!/usr/bin/env python3
"""Segundo oráculo: folha de cálculo com fórmulas explícitas (LibreOffice Calc).

Constrói validation/oraculo/oraculo.xlsx a partir das tabelas normalizadas pelo oráculo Python
(registos.csv, meios.csv, relacoes.csv). As somas, contagens e matrizes são feitas por fórmulas
SUMIFS/COUNTIFS/MAX visíveis e auditáveis na folha «Resultados»; nada é escrito como valor final.
A folha é recalculada pelo LibreOffice (recalcular_uno.py) e os valores lidos voltam a ser
confrontados pelo script de comparação.

Corre com:  uv run --with openpyxl python validation/oraculo/construir_calc.py
"""

from __future__ import annotations

import csv
import json
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

RAIZ = Path(__file__).resolve().parents[2]
ORAC = RAIZ / "validation" / "oraculo"
PROJ = RAIZ / "validation" / "fixture" / "vault" / "Vale_do_Sado"


def ler_csv(nome: str) -> list[list[str]]:
    with (ORAC / nome).open(encoding="utf-8") as f:
        return list(csv.reader(f))


def pai_dos_codigos(livro: str) -> dict[str, str]:
    texto = (PROJ / "_codigos" / f"{livro}.md").read_text(encoding="utf-8")
    pais: dict[str, str] = {}
    for linha in texto.splitlines():
        if not linha.strip().startswith("|") or ":" in linha and linha.strip().startswith("|:"):
            continue
        cels = [c.strip() for c in linha.strip().strip("|").split("|")]
        if len(cels) < 3 or cels[0] in ("Código", "") or set(cels[0]) <= {"-", ":"}:
            continue
        pais[cels[0].strip("`")] = "" if cels[2] in ("—", "-", "") else cels[2]
    return pais


def descendentes(cod: str, pais: dict[str, str]) -> list[str]:
    out = [cod]
    for c in pais:
        p, visto = c, set()
        while p and p not in visto:
            visto.add(p)
            p = pais.get(p, "")
            if p == cod:
                out.append(c)
                break
    return sorted(out, key=lambda x: (len(x), x))


def q(s: str, folha: str = "Registos") -> str:
    """Referência a célula de texto, com aspas duplas escapadas."""
    return f'"{s.replace(chr(34), chr(34) * 2)}"'


def main() -> None:
    registos = ler_csv("registos.csv")
    meios = ler_csv("meios.csv")
    relacoes = ler_csv("relacoes.csv")
    esperado = json.loads((ORAC / "esperado.json").read_text(encoding="utf-8"))
    plano = json.loads((ORAC / "plano.json").read_text(encoding="utf-8"))

    wb = Workbook()
    ws = wb.active
    ws.title = "Registos"

    cab = registos[0]
    for j, h in enumerate(cab, start=1):
        ws.cell(1, j, h).font = Font(bold=True)
    for i, linha in enumerate(registos[1:], start=2):
        for j, val in enumerate(linha, start=1):
            if j == 6:  # Peso
                ws.cell(i, j, float(val))
            else:
                ws.cell(i, j, val)
    nreg = len(registos) - 1
    R0, R1 = 2, 1 + nreg  # 2..17

    wm = wb.create_sheet("Meios")
    for j, h in enumerate(meios[0], start=1):
        wm.cell(1, j, h).font = Font(bold=True)
    for i, linha in enumerate(meios[1:], start=2):
        wm.cell(i, 1, linha[0])
        wm.cell(i, 2, linha[1])
        wm.cell(i, 3, float(linha[2]))
    nm = len(meios) - 1

    wr = wb.create_sheet("Relacoes")
    for j, h in enumerate(relacoes[0], start=1):
        wr.cell(1, j, h).font = Font(bold=True)
    for i, linha in enumerate(relacoes[1:], start=2):
        wr.cell(i, 1, linha[0])
        wr.cell(i, 2, linha[1])
        wr.cell(i, 3, linha[2])
        wr.cell(i, 4, linha[3])
        wr.cell(i, 5, float(linha[4]))
    nr = len(relacoes) - 1

    R = "Registos"
    f_caso = f"{R}!$A${R0}:$A${R1}"
    f_per = f"{R}!$B${R0}:$B${R1}"
    f_det = f"{R}!$C${R0}:$C${R1}"
    f_raiz = f"{R}!$D${R0}:$D${R1}"
    f_peso = f"{R}!$F${R0}:$F${R1}"

    def sumifs(criterios: list[tuple[str, str]]) -> str:
        pares = ", ".join(f"{rng}, {q(v)}" for rng, v in criterios)
        return f"SUMIFS({f_peso}, {pares})"

    def countif(rng: str, v: str) -> str:
        return f"COUNTIF({rng}, {q(v)})"

    res = wb.create_sheet("Resultados")
    res.cell(1, 1, "Chave").font = Font(bold=True)
    res.cell(1, 2, "Valor (fórmula)").font = Font(bold=True)
    res.cell(1, 3, "Fórmula (texto)").font = Font(bold=True)

    linha_res = 2
    n_formulas = 0

    def poe(chave: str, formula: str) -> None:
        nonlocal linha_res, n_formulas
        res.cell(linha_res, 1, chave)
        res.cell(linha_res, 2, formula if formula.startswith("=") else "=" + formula)
        res.cell(linha_res, 3, "'" + formula)
        linha_res += 1
        n_formulas += 1

    # resumo (só o que se calcula na folha)
    poe("resumo.registos", f"COUNTA({f_caso})")
    poe("resumo.peso", f"SUM({f_peso})")
    poe("resumo.casos", f'SUMPRODUCT(({f_caso}<>"")/COUNTIF({f_caso},{f_caso}&""))')

    # contagens por código (detalhado inclui descendentes no livro)
    pais_temas = pai_dos_codigos("temas")
    pais_meios = pai_dos_codigos("meios")
    for campo, pais, col_rng in (("tema", pais_temas, f_det), ("meio", pais_meios, None)):
        for nivel in ("principal", "detalhado"):
            for medida in ("peso", "linhas"):
                d = esperado["contagens"][campo][nivel][medida]
                for cod in d:
                    if campo == "tema":
                        # contagens incluem sempre os ascendentes: somar o código e os seus descendentes
                        descs = descendentes(cod, pais)
                        if medida == "peso":
                            formula = "+".join(sumifs([(col_rng, x)]) for x in descs)
                        else:
                            formula = "+".join(countif(col_rng, x) for x in descs)
                    else:
                        formula = (
                            f"SUMIFS(Meios!$C$2:$C${1 + nm}, Meios!$B$2:$B${1 + nm}, {q(cod)})"
                            if medida == "peso"
                            else f"COUNTIF(Meios!$B$2:$B${1 + nm}, {q(cod)})"
                        )
                    poe(f"contagens.{campo}.{nivel}.{medida}.{cod}", formula)

    # continuidade e composição (tema)
    for nivel, col_rng in (("principal", f_raiz), ("detalhado", f_det)):
        d = esperado["continuidade"]["tema"][nivel]
        for caso, m in d["casos"].items():
            poe(f"continuidade.tema.{nivel}.{caso}.total", sumifs([(f_caso, caso), (f_per, "<>")]))
            poe(f"continuidade.tema.{nivel}.{caso}.semData", sumifs([(f_caso, caso), (f_per, "")]))
            for chave, por_p in m["celulas"].items():
                for p, v in por_p.items():
                    poe(
                        f"continuidade.tema.{nivel}.{caso}.{chave}@{p}",
                        sumifs([(f_caso, caso), (col_rng, chave), (f_per, p)]),
                    )
        c = esperado["composicao"]["tema"][nivel]
        for caso, m in c["casos"].items():
            poe(f"composicao.tema.{nivel}.{caso}.total", sumifs([(f_caso, caso), (f_per, "<>")]))
            for p, ks in m["celulas"].items():
                for chave, v in ks.items():
                    poe(
                        f"composicao.tema.{nivel}.{caso}@{p}.{chave}",
                        sumifs([(f_caso, caso), (col_rng, chave), (f_per, p)]),
                    )

    # rede
    f_de = f"Relacoes!$B${2}:$B${1 + nr}"
    f_para = f"Relacoes!$C${2}:$C${1 + nr}"
    f_nat = f"Relacoes!$D${2}:$D${1 + nr}"
    f_rpeso = f"Relacoes!$E${2}:$E${1 + nr}"
    for n in esperado["rede"]["nos"]:
        cod = n["codigo"]
        poe(f"rede.nos.{cod}.peso", sumifs([(f_caso, cod)]))
        poe(f"rede.nos.{cod}.emitido", f"SUMIFS({f_rpeso}, {f_de}, {q(cod)})")
        poe(f"rede.nos.{cod}.recebido", f"SUMIFS({f_rpeso}, {f_para}, {q(cod)})")
    for a in esperado["rede"]["arestas"]:
        base = f"rede.arestas.{a['de']}>{a['para']}>{a['natureza']}"
        poe(f"{base}.peso", f"SUMIFS({f_rpeso}, {f_de}, {q(a['de'])}, {f_para}, {q(a['para'])}, {f_nat}, {q(a['natureza'])})")
        poe(f"{base}.linhas", f"COUNTIFS({f_de}, {q(a['de'])}, {f_para}, {q(a['para'])}, {f_nat}, {q(a['natureza'])})")

    # matriz caso × tema
    for nome, nivel, col_rng in (
        ("caso_tema_principal", "principal", f_raiz),
        ("caso_tema_detalhado", "detalhado", f_det),
    ):
        m = esperado["matriz"][nome]
        cell_formulas = []
        for chave, v in m["celulas"].items():
            linha, coluna = chave.split(">", 1)
            fml = sumifs([(f_caso, linha), (col_rng, coluna)])
            poe(f"matriz.{nome}.celulas.{chave}", fml)
            cell_formulas.append(f"B{linha_res - 1}")
        for linha, v in m["totalLinha"].items():
            poe(
                f"matriz.{nome}.totalLinha.{linha}",
                "+".join(sumifs([(f_caso, linha), (col_rng, col)]) for col in m["colunas"]),
            )
        for coluna, v in m["totalColuna"].items():
            poe(f"matriz.{nome}.totalColuna.{coluna}", sumifs([(col_rng, coluna)]))
        poe(f"matriz.{nome}.maximo", f"MAX({','.join(cell_formulas)})")
        poe(f"matriz.{nome}.semCodigo", sumifs([(f_det, "")]))

    for col, larg in (("A", 55), ("B", 16), ("C", 90)):
        res.column_dimensions[col].width = larg

    # folha de leitura: instruções
    nota = wb.create_sheet("Leia-me")
    texto = [
        "Oráculo de cálculo do UniQDA (dados fictícios).",
        "",
        "As folhas «Registos», «Meios» e «Relacoes» são as tabelas normalizadas do projecto fictício.",
        "A folha «Resultados» tem uma linha por valor esperado: a chave, a fórmula que o calcula e a",
        "própria fórmula em texto. Nenhum valor da coluna B está escrito à mão.",
        "",
        "Para recalcular no LibreOffice: Ctrl+Shift+F9. O script validation/executar.sh recolhe estes",
        "valores por UNO (recalcular_uno.py) e compara-os com a saída do UniQDA (comparar.mjs).",
    ]
    for i, t in enumerate(texto, start=1):
        nota.cell(i, 1, t)

    saida = ORAC / "oraculo.xlsx"
    wb.save(saida)
    print(f"Folha de cálculo gravada: {saida} ({n_formulas} fórmulas)")


if __name__ == "__main__":
    main()
