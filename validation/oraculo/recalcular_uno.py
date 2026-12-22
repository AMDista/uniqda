#!/usr/bin/env python3
"""Recalcula oraculo.xlsx no LibreOffice e lê a folha «Resultados» por UNO.

Tem de correr com o Python do sistema (/usr/bin/python3), que tem o módulo uno:
    /usr/bin/python3 validation/oraculo/recalcular_uno.py
Escreve validation/oraculo/calculado.json: { chave: valor calculado pelo Calc }.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import uno
from com.sun.star.beans import PropertyValue

RAIZ = Path(__file__).resolve().parents[2]
ORAC = RAIZ / "validation" / "oraculo"
XLSX = ORAC / "oraculo.xlsx"
SAIDA = ORAC / "calculado.json"
PORTA = 2017


def prop(nome: str, valor) -> PropertyValue:
    p = PropertyValue()
    p.Name = nome
    p.Value = valor
    return p


def conectar():
    local = uno.getComponentContext()
    resolver = local.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver", local)
    for _ in range(60):
        try:
            return resolver.resolve(
                f"uno:socket,host=127.0.0.1,port={PORTA};urp;StarOffice.ComponentContext"
            )
        except Exception:
            time.sleep(0.5)
    raise RuntimeError("O LibreOffice não abriu a porta UNO")


def main() -> None:
    perfil = Path(os.environ.get("TMPDIR", "/tmp")) / "lo_perfil_validacao"
    shutil.rmtree(perfil, ignore_errors=True)
    perfil.mkdir(parents=True, exist_ok=True)
    perfil_url = uno.systemPathToFileUrl(str(perfil))

    proc = subprocess.Popen(
        [
            "soffice",
            "--headless",
            "--norestore",
            "--nologo",
            "--nofirststartwizard",
            f"-env:UserInstallation={perfil_url}",
            f"--accept=socket,host=127.0.0.1,port={PORTA};urp;",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    doc = None
    try:
        ctx = conectar()
        desktop = ctx.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop", ctx)
        url = uno.systemPathToFileUrl(str(XLSX))
        doc = desktop.loadComponentFromURL(url, "_blank", 0, (prop("Hidden", True), prop("ReadOnly", True)))
        doc.calculateAll()
        folha = doc.Sheets.getByName("Resultados")
        valores: dict[str, object] = {}
        i = 1  # linha 2 (0-based 1)
        while True:
            chave = folha.getCellByPosition(0, i).getString()
            if not chave:
                break
            cel = folha.getCellByPosition(1, i)
            txt = cel.getString()
            if cel.getType().value == "FORMULA" or cel.getFormula():
                try:
                    v = cel.getValue()
                    if cel.getType().value == "FORMULA" and txt.strip() == "":
                        valores[chave] = txt
                    else:
                        valores[chave] = int(v) if float(v).is_integer() else round(v, 10)
                except Exception:
                    valores[chave] = txt
            else:
                try:
                    v = float(txt.replace(",", "."))
                    valores[chave] = int(v) if v.is_integer() else round(v, 10)
                except ValueError:
                    valores[chave] = txt
            i += 1
        SAIDA.write_text(json.dumps(valores, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        print(f"Calc: {len(valores)} valores recalculados em {SAIDA}")
    finally:
        if doc is not None:
            doc.close(True)
        try:
            proc.terminate()
            proc.wait(timeout=10)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    main()
