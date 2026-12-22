#!/usr/bin/env python3
"""Gera um projecto REFI-QDA (.qdpx) a partir do projecto fictício do UniQDA.

O QDPX é o standard de intercâmbio do REFI-QDA: um ZIP com `project.qde` (XML) e uma pasta
`sources/` com os textos. Este conversor é uma ferramenta de validação (não faz parte do plugin):
traduz casos em TextSource (um por caso), registos em parágrafos do texto, códigos de tema e de meio
em selecções codificadas (`PlainTextSelection` + `Coding` + `CodeRef`), e os livros em árvore de
códigos do CodeBook.

Produz:
  validation/qdpx/vale_do_sado.qdpx
  validation/qdpx/project.qde        (cópia do XML, para inspecção)
  validation/qdpx/resumo_qdpx.json   (contagens do que foi escrito)

Uso: python validation/qdpx/gerar_qdpx.py   (só biblioteca padrão)
"""

from __future__ import annotations

import json
import uuid
import zipfile
from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

RAIZ = Path(__file__).resolve().parents[2]
FIXTURE = RAIZ / "validation" / "fixture" / "vault" / "Vale_do_Sado"
ORAC = RAIZ / "validation" / "oraculo"
SAIDA = RAIZ / "validation" / "qdpx"
NS = "urn:QDA-XML:project:1.0"
ET.register_namespace("", NS)

NS_UUID = uuid.UUID("6b1f0d3e-2b6a-4b8e-9c1a-55454e514441")  # namespace fixo: GUIDs reproduzíveis
DATA = "2026-12-22T12:00:00Z"
UTILIZADOR = "UniQDA (validação)"
CORES = ["#e6194b", "#3cb44b", "#ffe119", "#4363d8", "#f58231", "#911eb4", "#46f0f0", "#f032e6", "#bcf60c", "#fabebe", "#008080"]


def guia(chave: str) -> str:
    return str(uuid.uuid5(NS_UUID, chave))


def q(nome: str) -> str:
    return f"{{{NS}}}{nome}"


def ler_livro(nome: str) -> list[dict]:
    texto = (FIXTURE / "_codigos" / f"{nome}.md").read_text(encoding="utf-8")
    out = []
    for linha in texto.splitlines():
        if not linha.strip().startswith("|"):
            continue
        cels = [c.strip() for c in linha.strip().strip("|").split("|")]
        if len(cels) < 3 or cels[0] in ("Código", "") or set(cels[0]) <= {"-", ":"}:
            continue
        out.append(
            {
                "codigo": cels[0],
                "nome": cels[1],
                "pai": "" if cels[2] in ("—", "-") else cels[2],
                "descricao": cels[3] if len(cels) > 3 else "",
            }
        )
    return out


def main() -> None:
    SAIDA.mkdir(parents=True, exist_ok=True)
    registos = json.loads((ORAC / "registos.json").read_text(encoding="utf-8"))
    livros = [("Temas", "temas", ler_livro("temas")), ("Meios", "meios", ler_livro("meios"))]

    root = ET.Element(
        q("Project"),
        {
            "name": "Vale do Sado (fictício) — UniQDA",
            "origin": "UniQDA 0.1.0 (validação)",
            "creatingUserGUID": guia("user:" + UTILIZADOR),
            "creationDateTime": DATA,
        },
    )

    users = ET.SubElement(root, q("Users"))
    ET.SubElement(users, q("User"), {"guid": guia("user:" + UTILIZADOR), "name": UTILIZADOR})

    codebook = ET.SubElement(root, q("CodeBook"))
    codes = ET.SubElement(codebook, q("Codes"))
    n_codigos = 0
    cor_i = 0
    for titulo_livro, _chave, lista in livros:
        cat = ET.SubElement(
            codes,
            q("Code"),
            {"guid": guia("book:" + titulo_livro), "name": titulo_livro, "isCodable": "false"},
        )
        ET.SubElement(cat, q("Description")).text = f"Livro de códigos {titulo_livro}"

        filhos: dict[str, list[dict]] = defaultdict(list)
        for c in lista:
            filhos[c["pai"]].append(c)

        def poe_codigo(pai_el, c: dict) -> None:
            nonlocal cor_i, n_codigos
            el = ET.SubElement(
                pai_el,
                q("Code"),
                {"guid": guia("code:" + c["codigo"]), "name": c["codigo"], "isCodable": "true", "color": CORES[cor_i % len(CORES)]},
            )
            cor_i += 1
            n_codigos += 1
            ET.SubElement(el, q("Description")).text = f"{c['nome']} — {c['descricao']}".strip(" —")
            for f in filhos.get(c["codigo"], []):
                poe_codigo(el, f)

        for raiz in filhos.get("", []):
            poe_codigo(cat, raiz)

    # casos e fontes (o elemento Variables só existe se houver variáveis: o XSD exige pelo menos uma)
    por_caso: dict[str, list[dict]] = defaultdict(list)
    for r in registos:
        por_caso[r["caso"]].append(r)

    cases_el = ET.SubElement(root, q("Cases"))
    sources_el = ET.SubElement(root, q("Sources"))
    ficheiros: dict[str, str] = {}
    n_seleccoes = 0

    for caso, regs in por_caso.items():
        source_guid = guia("source:" + caso)
        ET.SubElement(cases_el, q("Case"), {"guid": guia("case:" + caso), "name": caso}).append(
            ET.Element(q("SourceRef"), {"targetGUID": source_guid})
        )

        texto = "\n".join(r["nota"] for r in regs)
        nome_ficheiro = guia("file:" + caso) + ".txt"
        ficheiros[nome_ficheiro] = texto

        ts = ET.SubElement(
            sources_el,
            q("TextSource"),
            {
                "guid": source_guid,
                "name": caso,
                "plainTextPath": "internal://" + nome_ficheiro,
                "creatingUser": guia("user:" + UTILIZADOR),
                "creationDateTime": DATA,
            },
        )
        ET.SubElement(ts, q("Description")).text = f"Documento do caso {caso} (dados fictícios)"

        inicio = 0
        for reg in regs:
            nota = reg["nota"]
            fim = inicio + len(nota)
            for cod in list(reg["tema"]) + list(reg["meio"]):
                sel = ET.SubElement(
                    ts,
                    q("PlainTextSelection"),
                    {
                        "guid": guia(f"sel:{caso}:{inicio}:{cod}"),
                        "name": nota,
                        "startPosition": str(inicio),
                        "endPosition": str(fim),
                        "creatingUser": guia("user:" + UTILIZADOR),
                        "creationDateTime": DATA,
                    },
                )
                coding = ET.SubElement(
                    sel,
                    q("Coding"),
                    {
                        "guid": guia(f"coding:{caso}:{inicio}:{cod}"),
                        "creatingUser": guia("user:" + UTILIZADOR),
                    },
                )
                ET.SubElement(coding, q("CodeRef"), {"targetGUID": guia("code:" + cod)})
                n_seleccoes += 1
            inicio = fim + 1  # +1 pelo \n entre parágrafos

    ET.indent(root, space="  ")
    xml = b'<?xml version="1.0" encoding="utf-8"?>\n' + ET.tostring(root, encoding="utf-8", xml_declaration=False)
    (SAIDA / "project.qde").write_bytes(xml)

    qdpx = SAIDA / "vale_do_sado.qdpx"
    with zipfile.ZipFile(qdpx, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("project.qde", xml)
        for nome, texto in ficheiros.items():
            z.writestr("sources/" + nome, texto.encode("utf-8"))

    resumo = {
        "ficheiro": "validation/qdpx/vale_do_sado.qdpx",
        "codigos": n_codigos,
        "categorias": len(livros),
        "casos": len(por_caso),
        "fontes": len(ficheiros),
        "seleccoes_codificadas": n_seleccoes,
        "registos": len(registos),
    }
    (SAIDA / "resumo_qdpx.json").write_text(json.dumps(resumo, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"QDPX: {qdpx} — {resumo}")


if __name__ == "__main__":
    main()
