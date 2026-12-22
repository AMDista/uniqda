#!/usr/bin/env python3
"""Valida o project.qde do QDPX contra o esquema XSD oficial do REFI-QDA (Project v1.0).

O XSD está em validation/qdpx/schema/Project.xsd (cópia de openqda/refi-tools, que distribui o
esquema publicado em http://schema.qdasoftware.org/versions/Project/v1.0/Project.xsd).

Uso: uv run --with lxml python validation/qdpx/validar_xsd.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from lxml import etree

RAIZ = Path(__file__).resolve().parents[2]
XSD = RAIZ / "validation" / "qdpx" / "schema" / "Project.xsd"
QDE = RAIZ / "validation" / "qdpx" / "project.qde"


def main() -> int:
    schema = etree.XMLSchema(etree.parse(str(XSD)))
    doc = etree.parse(str(QDE))
    ok = schema.validate(doc)
    print(f"XSD {XSD.name} (REFI-QDA Project v1.0): project.qde {'válido' if ok else 'INVÁLIDO'}")
    for erro in schema.error_log[:20]:
        print(f"  linha {erro.line}: {erro.message}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
