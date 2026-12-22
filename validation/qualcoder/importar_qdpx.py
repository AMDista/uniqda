#!/usr/bin/env python3
"""Camada 2b — importa o QDPX do UniQDA no QualCoder 4.0 e compara as contagens.

Corre o importador REFI-QDA do próprio QualCoder (`qualcoder/refi.py`, classe RefiImport) em modo
headless: QApplication com plataforma offscreen, um projecto `.qda` vazio com o esquema do
QualCoder e uma janela de espera substituída por um objecto inerte. Não usa a interface gráfica nem
reescreve o parser: o XML é interpretado pelo código do QualCoder tal como no menu
«Import REFI-QDA project».

Depois do import, lê o SQLite do projecto (source, cases, code_name, code_cat, code_text) e
compara a contagem por código × fonte com o oráculo do UniQDA (por_caso e por_caso_principal, com
os descendentes somados e um registo com dois códigos do mesmo ramo contado uma vez no pai).

Uso (com o venv do QualCoder, PyQt6 instalado):
  validation/.tools/qc-venv/bin/python validation/qualcoder/importar_qdpx.py
Variáveis: QUALCODER_SRC (por omissão validation/.tools/QualCoder-4.0/src).
Escreve:
  validation/qualcoder/qualcoder_contagens.csv
  validation/qualcoder/resultado_qualcoder.json
"""

from __future__ import annotations

import builtins
import csv
import json
import os
import sqlite3
import sys
from collections import defaultdict
from pathlib import Path

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
builtins._ = lambda s: s

RAIZ = Path(__file__).resolve().parents[2]
QDPX = RAIZ / "validation" / "qdpx" / "vale_do_sado.qdpx"
ORAC = RAIZ / "validation" / "oraculo"
FIXTURE = RAIZ / "validation" / "fixture" / "vault" / "Vale_do_Sado"
TMP = RAIZ / "validation" / ".tmp" / "qualcoder"
SAIDA = RAIZ / "validation" / "qualcoder"

ESQUEMA = [
    "CREATE TABLE project (databaseversion text, date text, memo text, about text, bookmarkfile integer, bookmarkpos integer, codername text, recently_used_codes text, avbookmarkfile integer, avbookmarkmsec integer, avbookmarktextpos integer)",
    "CREATE TABLE source (id integer primary key, name text, fulltext text, mediapath text, memo text, owner text, date text, av_text_id integer, risid integer, unique(name))",
    "CREATE TABLE code_image (imid integer primary key, id integer, x1 integer, y1 integer, width integer, height integer, cid integer, memo text, date text, owner text, important integer, pdf_page integer)",
    "CREATE TABLE code_av (avid integer primary key, id integer, pos0 integer, pos1 integer, cid integer, memo text, date text, owner text, important integer)",
    "CREATE TABLE annotation (anid integer primary key, fid integer, pos0 integer, pos1 integer, memo text, owner text, date text, unique(fid,pos0,pos1,owner))",
    "CREATE TABLE attribute_type (name text primary key, date text, owner text, memo text, caseOrFile text, valuetype text)",
    "CREATE TABLE attribute (attrid integer primary key, name text, attr_type text, value text, id integer, date text, owner text, unique(name,attr_type,id))",
    "CREATE TABLE case_text (id integer primary key, caseid integer, fid integer, pos0 integer, pos1 integer, owner text, date text, memo text)",
    "CREATE TABLE cases (caseid integer primary key, name text, memo text, owner text, date text, constraint ucm unique(name))",
    "CREATE TABLE code_cat (catid integer primary key, name text, owner text, date text, memo text, supercatid integer, unique(name))",
    "CREATE TABLE code_text (ctid integer primary key, cid integer, fid integer, seltext text, pos0 integer, pos1 integer, owner text, date text, memo text, avid integer, important integer, unique(cid,fid,pos0,pos1,owner))",
    "CREATE TABLE code_name (cid integer primary key, name text, memo text, catid integer, owner text, date text, color text, supercid integer, unique(name))",
    "CREATE TABLE journal (jid integer primary key, name text, jentry text, date text, owner text, unique(name))",
    "CREATE TABLE stored_sql (title text, description text, grouper text, ssql text, unique(title))",
    "CREATE TABLE ris (risid integer, tag text, longtag text, value text)",
]


def ler_livro(nome: str) -> list[dict]:
    texto = (FIXTURE / "_codigos" / f"{nome}.md").read_text(encoding="utf-8")
    out = []
    for linha in texto.splitlines():
        if not linha.strip().startswith("|"):
            continue
        cels = [c.strip() for c in linha.strip().strip("|").split("|")]
        if len(cels) < 3 or cels[0] in ("Código", "") or set(cels[0]) <= {"-", ":"}:
            continue
        out.append({"codigo": cels[0], "pai": "" if cels[2] in ("—", "-") else cels[2]})
    return out


def subarvore(codigo: str, pais: dict[str, str]) -> set[str]:
    out = {codigo}
    for c in pais:
        p, visto = c, set()
        while p and p not in visto:
            visto.add(p)
            p = pais.get(p, "")
            if p == codigo:
                out.add(c)
                break
    return out


class Painel:
    """Substitui o QTextEdit de mensagens do QualCoder."""

    def __init__(self) -> None:
        self.linhas: list[str] = []

    def append(self, texto: str) -> None:
        self.linhas.append(str(texto))


def main() -> int:
    from PyQt6 import QtWidgets

    fonte = Path(os.environ.get("QUALCODER_SRC", RAIZ / "validation" / ".tools" / "QualCoder-4.0" / "src"))
    if not (fonte / "qualcoder" / "refi.py").is_file():
        print(f"AVISO: fonte do QualCoder não encontrada em {fonte}; camada QualCoder não corre.", file=sys.stderr)
        return 2
    sys.path.insert(0, str(fonte))

    app_qt = QtWidgets.QApplication.instance() or QtWidgets.QApplication(sys.argv[:1])
    from qualcoder import refi

    class Mensagem:
        def __init__(self, *a, **k):
            pass

        def exec(self):
            return 0

    refi.Message = Mensagem  # as caixas modais não podem bloquear o modo headless
    QtWidgets.QFileDialog.getOpenFileName = staticmethod(lambda *a, **k: (str(QDPX), True))

    # projecto QualCoder vazio
    TMP.mkdir(parents=True, exist_ok=True)
    SAIDA.mkdir(parents=True, exist_ok=True)
    projdir = TMP / "projeto"
    (projdir / "documents").mkdir(parents=True, exist_ok=True)
    db = projdir / "vale_do_sado.qda"
    if db.exists():
        db.unlink()
    conn = sqlite3.connect(str(db))
    for sql in ESQUEMA:
        conn.execute(sql)
    conn.execute(
        "INSERT INTO project(databaseversion,date,memo,about,bookmarkfile,bookmarkpos,codername,recently_used_codes) VALUES(?,?,?,?,?,?,?,?)",
        ("v17", "2026-12-22 12:00:00", "", "4.0 (validação UniQDA)", 0, 0, "UniQDA", ""),
    )
    conn.commit()

    class App:
        pass

    app = App()
    app.conn = conn
    app.project_path = str(projdir)
    app.project_name = "vale_do_sado.qda"
    app.version = "4.0"
    app.settings = {"codername": "UniQDA", "directory": str(projdir.parent)}
    app.ai_models = {}
    app.project_events = None
    app.write_config_ini = lambda *a, **k: None
    app.vectorstore_update = lambda *a, **k: None
    app.get_annotations = lambda *a, **k: []

    painel = Painel()
    imp = refi.RefiImport(app, painel, "qde")
    conn.commit()

    # ---- verificação do que ficou na base do QualCoder ----
    cur = conn.cursor()
    n_sources = cur.execute("SELECT COUNT(*) FROM source").fetchone()[0]
    n_cases = cur.execute("SELECT COUNT(*) FROM cases").fetchone()[0]
    n_codes = cur.execute("SELECT COUNT(*) FROM code_name").fetchone()[0]
    n_cats = cur.execute("SELECT COUNT(*) FROM code_cat").fetchone()[0]
    n_codings = cur.execute("SELECT COUNT(*) FROM code_text").fetchone()[0]

    # hierarquia código → pai (supercid); os códigos de topo ficam nas categorias (catid)
    nomes_por_cid = {cid: nome for cid, nome in cur.execute("SELECT cid, name FROM code_name")}
    pais: dict[str, str] = {}
    for cid, nome, supercid in cur.execute("SELECT cid, name, supercid FROM code_name"):
        if supercid is not None and supercid in nomes_por_cid:
            pais[nome] = nomes_por_cid[supercid]
        else:
            pais[nome] = ""

    linhas: list[tuple[str, str, str, int, int]] = cur.execute(
        "SELECT s.name, cn.name, ct.seltext, ct.pos0, ct.pos1 "
        "FROM code_text ct JOIN source s ON s.id = ct.fid JOIN code_name cn ON cn.cid = ct.cid "
        "ORDER BY s.name, ct.pos0, cn.name"
    ).fetchall()

    with (SAIDA / "qualcoder_contagens.csv").open("w", newline="", encoding="utf-8") as fo:
        w = csv.writer(fo)
        w.writerow(["caso", "codigo"])
        for caso, cod, _sel, _p0, _p1 in linhas:
            w.writerow([caso, cod])

    # segmentos codificados: (fonte, pos0, pos1) por código
    por_codigo: dict[tuple[str, str], int] = defaultdict(int)
    segmentos: dict[str, set] = defaultdict(set)
    for caso, cod, _sel, p0, p1 in linhas:
        por_codigo[(caso, cod)] += 1
        segmentos[cod].add((caso, p0, p1))

    plano = json.loads((ORAC / "plano.json").read_text(encoding="utf-8"))
    livros = {"tema": ler_livro("temas"), "meio": ler_livro("meios")}
    codigos_do_campo = {campo: {c["codigo"] for c in lista} for campo, lista in livros.items()}

    def esperado(pref: str) -> dict[tuple[str, str, str], int]:
        out: dict[tuple[str, str, str], int] = {}
        for k, v in plano.items():
            if not k.startswith(pref + "."):
                continue
            _, campo, resto = k.split(".", 2)
            caso, cod = resto.rsplit(".", 1)
            out[(caso, campo, cod)] = int(v)
        return out

    def obtido(campo: str, nivel: str) -> dict[tuple[str, str, str], int]:
        out: dict[tuple[str, str, str], int] = defaultdict(int)
        validos = codigos_do_campo[campo]
        if nivel == "detalhado":
            for (caso, cod), n in por_codigo.items():
                if cod in validos:
                    out[(caso, campo, cod)] += n
            return dict(out)
        # nível principal: por cada código-raiz, união dos segmentos (fonte, pos0, pos1) da sua
        # subárvore; um registo com dois códigos do mesmo ramo conta uma vez no pai
        for raiz in [c for c in validos if not pais.get(c) or pais.get(c) not in validos]:
            segs: set = set()
            for sub in subarvore(raiz, pais) & validos:
                segs |= segmentos.get(sub, set())
            for caso, _p0, _p1 in segs:
                out[(caso, campo, raiz)] += 1
        return dict(out)

    difs: list[tuple[str, str]] = []
    esperados_total = 0
    diferentes = 0
    for campo in ("tema", "meio"):
        for nivel, pref in (("detalhado", "por_caso"), ("principal", "por_caso_principal")):
            exp = {k: v for k, v in esperado(pref).items() if k[1] == campo}
            obt = obtido(campo, nivel)
            for k, v in exp.items():
                esperados_total += 1
                if obt.get(k, 0) != v:
                    diferentes += 1
                    difs.append((f"{pref}.{campo}.{k[0]}.{k[2]}", f"QualCoder={obt.get(k, 0)}, esperado={v}"))
            for k, v in obt.items():
                if k not in exp and v:
                    difs.append((f"{pref}.{campo}.{k[0]}.{k[2]}", f"QualCoder={v}, esperado=0"))

    # verificação dos textos: cada excerto codificado é exactamente uma nota do fixture
    notas = {r["nota"] for r in json.loads((ORAC / "registos.json").read_text(encoding="utf-8"))}
    seltexts = {sel for _c, _cod, sel, _p0, _p1 in linhas}
    textos_ok = bool(seltexts) and seltexts <= notas and len(seltexts) == len(notas)

    resumo = {
        "ferramenta": "QualCoder 4.0 — importador REFI-QDA (qualcoder/refi.py) em modo headless",
        "qdpx": "validation/qdpx/vale_do_sado.qdpx",
        "projecto": "validation/.tmp/qualcoder/projeto/vale_do_sado.qda",
        "objetos": {
            "fontes": n_sources,
            "casos": n_cases,
            "codigos": n_codes,
            "categorias": n_cats,
            "codificacoes": n_codings,
            "textos_distintos_codificados": len(seltexts),
        },
        "textos_exactos": textos_ok,
        "valores_esperados": esperados_total,
        "iguais": esperados_total - diferentes,
        "diferencas": [{"chave": d[0], "detalhe": d[1]} for d in difs],
        "csv": "validation/qualcoder/qualcoder_contagens.csv",
    }
    (SAIDA / "resultado_qualcoder.json").write_text(json.dumps(resumo, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print("─" * 64)
    print("QualCoder 4.0 × UniQDA — importação do QDPX (REFI-QDA)")
    print("─" * 64)
    print(f"Fontes {n_sources}, casos {n_cases}, códigos {n_codes}, categorias {n_cats}, codificações {n_codings}")
    print(f"Excerto codificado = nota do registo: {'sim' if textos_ok else 'NÃO'} ({len(seltexts)} textos distintos)")
    print(f"Valores esperados comparados: {esperados_total} ({resumo['iguais']} iguais); diferenças: {len(difs)}")
    for chave, det in difs[:30]:
        print("  ", chave, det)
    print("─" * 64)
    ok = not difs and textos_ok and n_sources == 3 and n_cases == 3 and n_codes == 11 and n_codings == 32
    print("RESULTADO: 0 diferenças — o QualCoder lê o QDPX e conta o mesmo que o UniQDA." if ok else "RESULTADO: há diferenças.")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
