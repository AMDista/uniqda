#!/usr/bin/env python3
"""Valida ficheiros QDPX e QDC contra os esquemas oficiais do REFI-QDA.

Uso: uv run --with lxml python validation/qdpx/validar_ficheiros.py <ficheiro.qdpx|.qdc>...
"""
import sys
import zipfile
from pathlib import Path

from lxml import etree

S = Path(__file__).resolve().parent / "schema"
maus = 0
for f in sys.argv[1:]:
    qdc = f.lower().endswith(".qdc")
    esquema = etree.XMLSchema(etree.parse(str(S / ("Codebook.xsd" if qdc else "Project.xsd"))))
    ok = esquema.validate(etree.fromstring(Path(f).read_bytes() if qdc else zipfile.ZipFile(f).read("project.qde")))
    maus += not ok
    print(f"{Path(f).name}: {'válido' if ok else 'INVÁLIDO'}")
    for e in list(esquema.error_log)[:5]:
        print(f"  linha {e.line}: {e.message}")
sys.exit(1 if maus else 0)
