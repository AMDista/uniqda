#!/usr/bin/env python3
"""Faz passar um QDPX pelo QualCoder 4.0: importa-o num projecto vazio e volta a exportá-lo.

Usa o importador e o exportador do próprio QualCoder (`qualcoder/refi.py`), sem interface. O ficheiro que
sai é o que um colega com o QualCoder devolveria. Compara-se com validation/qdpx/comparar_projectos.mjs.

Uso: validation/.tools/qc-venv/bin/python validation/qualcoder/ida_volta.py <entra.qdpx> <sai.qdpx>
"""
import builtins
import os
import shutil
import sqlite3
import sys
import tempfile
from pathlib import Path

entra, sai = (Path(a).resolve() for a in sys.argv[1:3])
os.environ["QT_QPA_PLATFORM"] = "offscreen"
T = Path(tempfile.mkdtemp(prefix="uq-qc-"))
os.environ["HOME"] = str(T)  # o exportador escreve em ~/.qualcoder
(T / ".qualcoder").mkdir()
builtins._ = lambda s: s
RAIZ = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(RAIZ / "validation" / "qualcoder"), str(RAIZ / "validation" / ".tools" / "QualCoder-4.0" / "src")]

from PyQt6 import QtWidgets  # noqa: E402

qt = QtWidgets.QApplication([])
from importar_qdpx import ESQUEMA, Painel  # noqa: E402
from qualcoder import refi  # noqa: E402


class Mensagem:
    def __init__(self, *a, **k):
        pass

    def exec(self):
        return 0


class FimDeLinha:
    """A janela que pergunta se se acrescentam fins de linha para o MAXQDA: não."""

    def __init__(self, *a):
        botao = type("B", (), {"isChecked": lambda s: False})()
        self.ui = type("U", (), {"radioButton_maxqda": botao})()

    def exec(self):
        return 0


refi.Message = Mensagem
refi.RefiLineEndings = FimDeLinha
copia = T / "entra.qdpx"  # o importador descomprime ao lado do ficheiro
shutil.copyfile(entra, copia)
(T / "sai").mkdir()
QtWidgets.QFileDialog.getOpenFileName = staticmethod(lambda *a, **k: (str(copia), True))
QtWidgets.QFileDialog.getExistingDirectory = staticmethod(lambda *a, **k: str(T / "sai"))

proj = T / "p.qda"
(proj / "documents").mkdir(parents=True)
conn = sqlite3.connect(proj / "data.qda")
for sql in ESQUEMA:
    conn.execute(sql)
conn.execute("INSERT INTO project(databaseversion,date,memo,about,codername) VALUES('v17','2026-12-26 12:00:00','','4.0','x')")
conn.commit()


def anotacoes():
    cur = conn.execute("select anid, fid, pos0, pos1, memo, owner, date from annotation")
    return [dict(zip(("anid", "fid", "pos0", "pos1", "memo", "owner", "date"), r)) for r in cur]


app = type("App", (), {})()
app.conn, app.project_path, app.project_name, app.version = conn, str(proj), "p.qda", "QualCoder 4.0"
app.settings = {"codername": "x", "directory": str(T)}
app.ai_models, app.project_events = {}, None
app.write_config_ini = app.vectorstore_update = lambda *a, **k: None
app.get_annotations = anotacoes
painel = Painel()
refi.RefiImport(app, painel, "qde")
n = {t: conn.execute(f"select count(*) from {t}").fetchone()[0] for t in ("source", "cases", "code_cat", "code_name", "code_text", "annotation", "journal", "attribute")}
print("No QualCoder:", ", ".join(f"{k} {v}" for k, v in n.items()))
refi.RefiExport(app, painel, "project")
shutil.copyfile(next((T / "sai").glob("*.qdpx")), sai)
shutil.rmtree(T)
