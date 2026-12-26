#!/usr/bin/env python3
"""Camada 5: confronta a matriz de sobreposição do UniQDA com um oráculo independente e com o QualCoder 4.0.

O QualCoder corre sem janela: usa-se o método `calculate_relations` da classe do relatório de co-ocorrência
(`report_cooccurrence.py`), sobre um SQLite com as tabelas que ele lê, sem reescrever o cálculo.

Uso: validation/.tools/qc-venv/bin/python validation/analise/confrontar.py <trechos.json> [<_codificadores/x.md>]
Com o ficheiro da codificação, o oráculo lê as posições directamente da tabela Markdown.
"""
import builtins
import json
import os
import re
import sqlite3
import sys
import types
from collections import Counter
from pathlib import Path

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
builtins._ = lambda s: s
RAIZ = Path(__file__).resolve().parents[2]
sys.path.insert(0, os.environ.get("QUALCODER_SRC", str(RAIZ / "validation/.tools/QualCoder-4.0/src")))

d = json.load(open(sys.argv[1], encoding="utf-8"))
trechos = [tuple(t) for t in d["trechos"]]
falhas = 0

if len(sys.argv) > 2:
    cel = lambda l: [x.strip().replace("\\|", "|") for x in re.split(r"(?<!\\)\|", l.strip()[1:-1])]
    L = [l for l in open(sys.argv[2], encoding="utf-8") if l.startswith("|")]
    h = cel(L[0])
    R = [dict(zip(h, cel(l))) for l in L[2:]]
    proprios = {(r["Unidade"], f'{r["Campo"]}/{r["Código"]}', int(r["Início"]), int(r["Fim"])) for r in R if r.get("Início", "").isdigit()}
    ok = proprios == set(trechos)
    falhas += not ok
    print("passagens lidas à parte do ficheiro:", len(proprios), "iguais" if ok else "DIFERENTES")

# oráculo: caracteres em comum, por conjuntos de posições
unicos = sorted(set(trechos))
pares, linha = Counter(), {}
por_u = {}
for t in unicos:
    por_u.setdefault(t[0], []).append(t)
for l in por_u.values():
    car = [set(range(t[2], t[3])) for t in l]
    for i, a in enumerate(l):
        for j, b in enumerate(l):
            if a[1] != b[1] and car[i] & car[j]:
                pares[f"{a[1]} × {b[1]}"] += 1
                linha.setdefault(f"{a[1]} × {b[1]}", set()).add(a)
for nome, meu, dele in (("contagem de pares", d["matriz"], dict(pares)), ("passagens da linha", d["linha"], {k: len(v) for k, v in linha.items()})):
    dif = {k for k in set(meu) | set(dele) if meu.get(k) != dele.get(k)}
    falhas += len(dif)
    print(f"oráculo, {nome}: {len(dele)} células, soma {sum(dele.values())}, {len(dif)} diferenças")

from unittest.mock import MagicMock  # noqa: E402

for _tentativa in range(40):
    try:
        from qualcoder import report_cooccurrence as rc  # noqa: E402
        break
    except ModuleNotFoundError as e:
        # folhas de cálculo e gráficos, que o cálculo das relações não usa
        if e.name.startswith("qualcoder"):
            raise
        sys.modules[e.name] = MagicMock(__path__=[], __spec__=None)
        for m in [m for m in sys.modules if m.startswith("qualcoder.")]:
            del sys.modules[m]

Classe = next(c for c in vars(rc).values() if isinstance(c, type) and "calculate_relations" in vars(c))
con = sqlite3.connect(":memory:")
con.executescript("create table source(id integer primary key, name text, fulltext text); create table code_name(cid integer primary key, name text); create table code_text(ctid integer primary key, cid integer, fid integer, seltext text, pos0 integer, pos1 integer, owner text, memo text);")
fids = {u: i + 1 for i, u in enumerate(d["textos"])}
cids = {c: i + 1 for i, c in enumerate(sorted({t[1] for t in unicos}))}
con.executemany("insert into source values(?,?,?)", [(fids[u], u, t) for u, t in d["textos"].items()])
con.executemany("insert into code_name values(?,?)", [(i, c) for c, i in cids.items()])
con.executemany("insert into code_text(cid,fid,seltext,pos0,pos1,owner,memo) values(?,?,?,?,?,?,?)", [(cids[t[1]], fids[t[0]], "", t[2], t[3], "eu", "") for t in unicos])
eu = types.SimpleNamespace(app=types.SimpleNamespace(conn=con), file_ids_names=[{"id": i, "name": u} for u, i in fids.items()], result_relations=[])
eu.relation = types.MethodType(Classe.relation, eu)
Classe.calculate_relations(eu, ",".join(map(str, cids.values())))
nomes = {i: c for c, i in cids.items()}
qc = Counter()
for r in eu.result_relations:
    a, b = nomes[r["cid0"]], nomes[r["cid1"]]
    qc[f"{a} × {b}"] += 1
    qc[f"{b} × {a}"] += 1  # o QualCoder conta cada par num só sentido
dif = {k for k in set(qc) | set(d["matriz"]) if qc.get(k) != d["matriz"].get(k)}
falhas += len(dif)
print(f"QualCoder 4.0 ({Classe.__name__}): {len(qc)} células, soma {sum(qc.values())}, {len(dif)} diferenças")
print(f"RESULTADO: {falhas} diferenças.")
sys.exit(1 if falhas else 0)
