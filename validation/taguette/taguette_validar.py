#!/usr/bin/env python3
"""Camada 2a — o mesmo corpus e o mesmo livro de códigos no Taguette (QDA externo).

O Taguette 1.5.3 corre localmente (servidor web em Python, base SQLite). Este script:
  1. arranca uma instância do Taguette com base de dados nova;
  2. cria o projecto, um documento HTML por caso (um parágrafo por registo) e uma etiqueta por
     código, com a descrição do livro do UniQDA;
  3. marca cada parágrafo com o código de tema e com os códigos de meio do registo, através da API
     HTTP do próprio Taguette (os mesmos pedidos que a interface lhe faz, com os desvios em bytes
     UTF-8 que o Taguette usa);
  4. exporta as marcações pelo exportador CSV do Taguette e compara a contagem por etiqueta × caso
     com os valores esperados do oráculo (por_caso e por_caso_principal), incluindo os totais dos
     códigos-pai somados a partir das folhas.

Uso:
  uv run --with requests python validation/taguette/taguette_validar.py
Variável opcional: TAGUETTE_BIN (por omissão validation/.tools/taguette-venv/bin/taguette).
Requisitos: Python 3.10+, Taguette 1.5.3 (pip install taguette) e o pacote requests.
"""

from __future__ import annotations

import csv
import html
import io
import json
import os
import re
import socket
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

import requests

RAIZ = Path(__file__).resolve().parents[2]
FIXTURE = RAIZ / "validation" / "fixture" / "vault" / "Vale_do_Sado"
ORAC = RAIZ / "validation" / "oraculo"
SAIDA = RAIZ / "validation" / "taguette"
TMP = RAIZ / "validation" / ".tmp" / "taguette"


def ler_livro(nome: str) -> list[dict]:
    texto = (FIXTURE / "_codigos" / f"{nome}.md").read_text(encoding="utf-8")
    out = []
    for linha in texto.splitlines():
        if not linha.strip().startswith("|"):
            continue
        cels = [c.strip() for c in linha.strip().strip("|").split("|")]
        if len(cels) < 3 or cels[0] in ("Código", "") or set(cels[0]) <= {"-", ":"}:
            continue
        out.append({"codigo": cels[0], "nome": cels[1], "pai": "" if cels[2] in ("—", "-") else cels[2], "descricao": cels[3] if len(cels) > 3 else ""})
    return out


def arvore(codigos: list[dict]) -> dict[str, str]:
    return {c["codigo"]: c["pai"] for c in codigos}


def subarvore(codigo: str, pais: dict[str, str]) -> list[str]:
    out = [codigo]
    for c in pais:
        p, visto = c, set()
        while p and p not in visto:
            visto.add(p)
            p = pais.get(p, "")
            if p == codigo:
                out.append(c)
                break
    return out


def porto_livre() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def arrancar_taguette(porto: int, db: Path, log: Path) -> tuple[subprocess.Popen, str]:
    binario = os.environ.get("TAGUETTE_BIN")
    if not binario:
        local = RAIZ / "validation" / ".tools" / "taguette-venv" / "bin" / "taguette"
        binario = str(local) if local.exists() else "taguette"
    f = log.open("w", encoding="utf-8")
    proc = subprocess.Popen(
        [binario, "--no-browser", "--database", f"sqlite:///{db}", "-p", str(porto)],
        stdout=f,
        stderr=subprocess.STDOUT,
    )
    token = None
    for _ in range(120):
        texto = log.read_text(encoding="utf-8", errors="replace") if log.exists() else ""
        m = re.search(r"token=([0-9a-f]{16,})", texto)
        if m:
            token = m.group(1)
            break
        if proc.poll() is not None:
            raise RuntimeError("O Taguette terminou ao arrancar:\n" + texto[-800:])
        time.sleep(0.25)
    if not token:
        proc.terminate()
        raise RuntimeError("O Taguette não escreveu o URL com token a tempo")
    return proc, token


def main() -> int:
    TMP.mkdir(parents=True, exist_ok=True)
    SAIDA.mkdir(parents=True, exist_ok=True)
    db = TMP / "taguette.sqlite3"
    log = TMP / "servidor.log"
    for p in (db, log):
        p.unlink(missing_ok=True)

    registos = json.loads((ORAC / "registos.json").read_text(encoding="utf-8"))
    plano = json.loads((ORAC / "plano.json").read_text(encoding="utf-8"))
    temas = ler_livro("temas")
    meios = ler_livro("meios")
    livros = {"tema": temas, "meio": meios}

    porto = porto_livre()
    base = f"http://127.0.0.1:{porto}"
    proc, token = arrancar_taguette(porto, db, log)
    try:
        s = requests.Session()
        r = s.get(f"{base}/?token={token}", timeout=15)
        r.raise_for_status()
        r = s.get(f"{base}/project/new", timeout=15)
        r.raise_for_status()
        xsrf = s.cookies.get("_xsrf", "")
        h = {"X-XSRFToken": xsrf}

        # projecto
        r = s.post(f"{base}/project/new", data={"name": "Vale do Sado (validação)", "description": "Dados fictícios — validação do UniQDA"}, headers=h, timeout=30)
        r.raise_for_status()
        m = re.search(r"/project/(\d+)", r.url)
        if not m:
            raise RuntimeError("Não foi possível criar o projecto no Taguette")
        pid = m.group(1)

        # etiquetas (uma por código, com a descrição do livro)
        tags: dict[str, int] = {}
        for campo, lista in (("temas", temas), ("meios", meios)):
            for c in lista:
                corpo = {"path": c["codigo"], "description": f"{c['nome']} — {c['descricao']}".strip(" —")}
                r = s.post(f"{base}/api/project/{pid}/tag/new", json=corpo, headers=h, timeout=30)
                r.raise_for_status()
                tags[c["codigo"]] = r.json()["id"]

        # um documento por caso, um parágrafo por registo
        por_caso: dict[str, list[dict]] = defaultdict(list)
        for reg in registos:
            if html.escape(reg["nota"], quote=False) != reg["nota"]:
                raise RuntimeError("O texto do fixture tem caracteres que o HTML escaparia; ajustar o teste: " + reg["nota"])
            por_caso[reg["caso"]].append(reg)

        docs: dict[str, int] = {}
        for caso, regs in por_caso.items():
            corpo_html = "<html><head><meta charset=\"utf-8\"></head><body>" + "".join(
                f"<p>{reg['nota']}</p>" for reg in regs
            ) + "</body></html>"
            r = s.post(
                f"{base}/api/project/{pid}/document/new",
                data={"name": caso, "description": ""},
                files={"file": (f"{caso.replace(' ', '_')}.html", corpo_html.encode("utf-8"), "text/html")},
                headers=h,
                timeout=30,
            )
            r.raise_for_status()
            did = r.json()["created"]
            docs[caso] = did

            # marcações: os desvios do Taguette são bytes UTF-8 do texto, sem contar com as etiquetas HTML
            inicio = 0
            for reg in regs:
                tam = len(reg["nota"].encode("utf-8"))
                codigos = list(reg["tema"]) + list(reg["meio"])
                for cod in codigos:
                    r = s.post(
                        f"{base}/api/project/{pid}/document/{did}/highlight/new",
                        json={"start_offset": inicio, "end_offset": inicio + tam, "tags": [tags[cod]]},
                        headers=h,
                        timeout=30,
                    )
                    r.raise_for_status()
                inicio += tam

        # exportação CSV do Taguette: artefacto guardado no repositório
        r = s.get(f"{base}/project/{pid}/export/highlights/.csv", timeout=30)
        r.raise_for_status()
        csv_bytes = r.content
        (SAIDA / "taguette_highlights.csv").write_bytes(csv_bytes)

        # contagem por (caso, etiqueta) a partir do CSV exportado pelo Taguette
        cont: dict[tuple[str, str], int] = defaultdict(int)
        linhas_csv: list[dict] = []
        total = 0
        for linha in csv.DictReader(io.StringIO(csv_bytes.decode("utf-8"))):
            cont[(linha["document"], linha["tag"])] += 1
            linhas_csv.append(linha)
            total += 1

        def esperado(chave: str) -> dict[tuple[str, str, str], int]:
            out: dict[tuple[str, str, str], int] = {}
            prefixo = chave + "."
            for k, v in plano.items():
                if not k.startswith(prefixo):
                    continue
                _, campo, resto = k.split(".", 2)
                caso, cod = resto.rsplit(".", 1)
                out[(caso, campo, cod)] = int(v)
            return out

        def obtido(campo_nome: str, nivel: str) -> dict[tuple[str, str, str], int]:
            campo = "tema" if campo_nome == "temas" else "meio"
            pais = arvore(livros[campo])
            out: dict[tuple[str, str, str], int] = defaultdict(int)
            if nivel == "detalhado":
                for (caso, tag), n in cont.items():
                    if tag in pais:
                        out[(caso, campo, tag)] += n
                return dict(out)
            # nível principal: conta segmentos distintos (documento, texto) por raiz, para um registo
            # com dois códigos do mesmo ramo contar uma vez no pai — é a regra do UniQDA
            segmentos: dict[tuple[str, str, str], set] = defaultdict(set)
            for linha in linhas_csv:
                tag = linha["tag"]
                if tag not in pais:
                    continue
                raiz = tag
                while pais.get(raiz, ""):
                    raiz = pais[raiz]
                segmentos[(linha["document"], campo, raiz)].add((linha["document"], linha["content"]))
            for k, segs in segmentos.items():
                out[k] = len(segs)
            return dict(out)

        difs: list[tuple[str, str, int, int]] = []
        secao = {"detalhado": "por_caso", "principal": "por_caso_principal"}
        esperados_total = 0
        diferentes_esperados = 0
        for campo_nome, campo in (("temas", "tema"), ("meios", "meio")):
            for nivel, pref in secao.items():
                exp = esperado(pref)
                exp = {k: v for k, v in exp.items() if k[1] == campo}
                obt = obtido(campo_nome, nivel)
                for k, v in exp.items():
                    esperados_total += 1
                    if obt.get(k, 0) != v:
                        diferentes_esperados += 1
                        difs.append((f"{pref}.{campo}.{k[0]}.{k[2]}", "Taguette=%d, esperado=%d" % (obt.get(k, 0), v), obt.get(k, 0), v))
                for k, v in obt.items():
                    if k not in exp and v:
                        difs.append((f"{pref}.{campo}.{k[0]}.{k[2]}", f"Taguette={v}, esperado=0 (código não previsto)", v, 0))

        resumo = {
            "ferramenta": "Taguette 1.5.3 (servidor local, API HTTP, exportação CSV)",
            "projecto": pid,
            "documentos": len(docs),
            "etiquetas": len(tags),
            "marcacoes": total,
            "valores_esperados": esperados_total,
            "iguais": esperados_total - diferentes_esperados,
            "diferencas": [{"chave": d[0], "detalhe": d[1]} for d in difs],
            "csv": "validation/taguette/taguette_highlights.csv",
        }
        (SAIDA / "resultado_taguette.json").write_text(json.dumps(resumo, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

        print("─" * 64)
        print("Taguette × UniQDA — mesmo corpus, mesmo livro de códigos")
        print("─" * 64)
        print(f"Projecto {pid}: {len(docs)} documentos, {len(tags)} etiquetas, {total} marcações")
        print(f"Valores esperados comparados: {esperados_total} ({resumo['iguais']} iguais); diferenças: {len(difs)}")
        for d in difs[:30]:
            print("  ", d[0], d[1])
        print("─" * 64)
        print("RESULTADO: 0 diferenças — o Taguette conta o mesmo que o UniQDA." if not difs else "RESULTADO: há diferenças.")
        return 0 if not difs else 1
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    sys.exit(main())
