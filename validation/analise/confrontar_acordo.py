#!/usr/bin/env python3
"""Confronta o acordo por passagem com um oráculo que conta por conjuntos de caracteres.

Uso: python3 validation/analise/confrontar_acordo.py <acordo.json>
"""
import json
import sys

d = json.load(open(sys.argv[1], encoding="utf-8"))
falhas = 0
for r in d["acordos"]:
    A, B = d["dados"][r["a"]], d["dados"][r["b"]]
    us = {u for u, c in A["lidos"] if c == r["campo"]} & {u for u, c in B["lidos"] if c == r["campo"]}
    pas = lambda X: {tuple(t) for t in X["trechos"] if t[1] == r["campo"] and t[0] in us}
    a, b = pas(A), pas(B)
    car = lambda t: set(range(t[3], t[4]))

    def par(x, l):
        for y in l:
            if y[0] == x[0] and y[2] == x[2]:
                i = len(car(x) & car(y))
                if i and i / len(car(x) | car(y)) >= r["limiar"]:
                    return True
        return False

    ca, cb = sum(par(x, b) for x in a), sum(par(x, a) for x in b)
    ta, tb = ({(t[0], t[2], i) for t in l for i in car(t)} for l in (a, b))
    esperado = dict(unidades=len(us), nA=len(a), nB=len(b), comA=ca, comB=cb, acordo=(ca + cb) / (len(a) + len(b)) if a or b else None, texto=len(ta & tb) / len(ta | tb) if ta | tb else None)
    for k, v in esperado.items():
        if r[k] != v and not (isinstance(v, float) and r[k] is not None and abs(r[k] - v) < 1e-12):
            falhas += 1
            print("DIFERENÇA", r["a"], r["b"], r["campo"], r["limiar"], k, r[k], v)
print(f"RESULTADO: {len(d['acordos'])} comparações, {falhas} diferenças.")
sys.exit(1 if falhas else 0)
