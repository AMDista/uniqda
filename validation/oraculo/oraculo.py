#!/usr/bin/env python3
"""Oráculo independente do UniQDA (camada 1 da validação).

Lê o projecto fictício em validation/fixture/vault/Vale_do_Sado e recalcula, sem usar uma linha do
código do plugin, aquilo que as vistas do UniQDA devem mostrar: contagens, continuidade, composição,
rede e matriz. Escreve:
  - validation/oraculo/esperado.json   (valores esperados, estruturados)
  - validation/oraculo/registos.csv    (tabela de registos normalizada, para a folha de cálculo)
  - validation/oraculo/meios.csv       (registos × códigos de meio, com ascendentes)
  - validation/oraculo/relacoes.csv    (relações normalizadas)
  - validation/oraculo/esquema.json    (metadados das chaves, para relatório)

Corre com:  uv run --with pyyaml python validation/oraculo/oraculo.py
"""

from __future__ import annotations

import csv
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path

import yaml

RAIZ = Path(__file__).resolve().parents[2]
PROJ = RAIZ / "validation" / "fixture" / "vault" / "Vale_do_Sado"
SAIDA = RAIZ / "validation" / "oraculo"

VAZIOS = {"", "—", "–", "-", "?", "s.d.", "n/d"}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", s or "")
    s = "".join(c for c in s if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"^_+|_+$", "", re.sub(r"[^a-z0-9]+", "_", s))


def limpa(s: str) -> str:
    return (s or "").strip().strip("`").strip("*").strip()


def vazio(s: str) -> bool:
    return (s or "").strip() in VAZIOS


def celulas(linha: str) -> list[str]:
    s = linha.strip()
    if s.startswith("|"):
        s = s[1:]
    if s.endswith("|") and not s.endswith("\\|"):
        s = s[:-1]
    s = re.sub(r"\[\[[^\]]*\]\]", lambda m: m.group(0).replace("|", "\x01"), s)
    parts = re.split(r"(?<!\\)\|", s)
    return [p.replace("\x01", "|").replace("\\|", "|").strip() for p in parts]


SEP = re.compile(r"^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$")


def ler_tabelas(texto: str) -> list[dict]:
    linhas = texto.splitlines()
    out = []
    i = 0
    while i < len(linhas):
        if linhas[i].strip().startswith("|") and i + 1 < len(linhas) and SEP.match(linhas[i + 1]) and "-" in linhas[i + 1]:
            cab = celulas(linhas[i])
            corpo = []
            j = i + 2
            while j < len(linhas) and linhas[j].strip().startswith("|"):
                corpo.append(celulas(linhas[j]))
                j += 1
            out.append({"cab": cab, "linhas": corpo})
            i = j
        else:
            i += 1
    return out


def ler_livro(caminho: Path) -> tuple[dict, list[str]]:
    texto = caminho.read_text(encoding="utf-8")
    tab = next(t for t in ler_tabelas(texto) if "codigo" in [norm(c) for c in t["cab"]])
    cab = [norm(c) for c in tab["cab"]]
    ic, inome, ipai = cab.index("codigo"), cab.index("nome"), cab.index("pai")
    codigos: dict[str, dict] = {}
    ordem: list[str] = []
    for l in tab["linhas"]:
        cod = limpa(l[ic])
        if not cod:
            continue
        pai = limpa(l[ipai])
        codigos[cod] = {"nome": (l[inome] or "").strip(), "pai": "" if vazio(pai) else pai}
        ordem.append(cod)
    return codigos, ordem


def ascendentes(codigos: dict, cod: str) -> list[str]:
    out = []
    p = codigos.get(cod, {}).get("pai", "")
    while p and p in codigos and p not in out:
        out.append(p)
        p = codigos[p]["pai"]
    return out


def raiz(codigos: dict, cod: str) -> str:
    asc = ascendentes(codigos, cod)
    return asc[-1] if asc else cod


def periodo(texto: str) -> str | None:
    m = re.search(r"(?:^|[^0-9])(1[0-9]{3}|20[0-9]{2})(?![0-9])", texto or "")
    if not m:
        return None
    ano = int(m.group(1))
    return f"{(ano // 10) * 10}s"


def carregar() -> dict:
    texto = (PROJ / "_projecto.md").read_text(encoding="utf-8")
    fm = re.match(r"^---\r?\n([\s\S]*?)\r?\n---", texto).group(1)
    y = yaml.safe_load(fm)
    campos = []
    for b in y["campos"]:
        tipo = b.get("tipo", "texto")
        padrao = {
            "codigo": "codigo",
            "enum": "codigo",
            "data": "tempo",
            "numero": "peso",
            "relacao": "relacao",
            "ligacao": "fonte",
        }.get(tipo, "texto")
        campos.append(
            {
                "id": b["id"],
                "nome": b.get("nome", b["id"]),
                "tipo": tipo,
                "papel": b.get("papel", padrao),
                "livro": b.get("livro"),
                "valores": list(b.get("valores") or []),
                "multiplo": b.get("multiplo") is True,
                "obrigatorio": b.get("obrigatorio") is True,
                "alias": list(b.get("alias") or []),
                "colunas": list(b.get("colunas") or []),
            }
        )

    livros = {}
    for c in campos:
        if c["tipo"] == "codigo" and c["livro"] and c["livro"] not in livros:
            livros[c["livro"]] = ler_livro(PROJ / "_codigos" / f"{c['livro']}.md")

    # cabeçalhos -> (campo, ordem na sequência de colunas)
    mapa: dict[str, tuple[dict, int]] = {}
    for c in campos:
        if c["colunas"]:
            for i, h in enumerate(c["colunas"]):
                mapa[norm(h)] = (c, i)
        else:
            for h in [c["id"], c["nome"], *c["alias"]]:
                mapa[norm(h)] = (c, 0)
    obrigatorios = [c for c in campos if c["obrigatorio"]]

    registos: list[dict] = []
    problemas: list[dict] = []
    ficheiros = sorted((PROJ / y.get("dados", "dados")).glob("*.md"))
    tabelas = 0
    for f in ficheiros:
        texto_f = f.read_text(encoding="utf-8")
        for tab in ler_tabelas(texto_f):
            cab_n = [norm(h) for h in tab["cab"]]
            presentes = {mapa[h][0]["id"] for h in cab_n if h in mapa}
            reconhecida = all(c["id"] in presentes for c in obrigatorios) if obrigatorios else len(presentes) >= 2
            if not reconhecida:
                continue
            tabelas += 1
            for linha in tab["linhas"]:
                v: dict[str, str] = {}
                seq: dict[str, dict[int, str]] = {}
                for i, h in enumerate(cab_n):
                    if h not in mapa:
                        continue
                    campo, ordem = mapa[h]
                    cel = linha[i] if i < len(linha) else ""
                    if campo["colunas"]:
                        seq.setdefault(campo["id"], {})[ordem] = cel
                    else:
                        v[campo["id"]] = cel
                for cid, s in seq.items():
                    ultimo = ""
                    for _, val in sorted(s.items()):
                        if not vazio(val):
                            ultimo = limpa(val)
                    v[cid] = ultimo

                r = {
                    "ficheiro": f.name,
                    "caso": f.stem,
                    "v": {k: ("" if vazio(limpa(x)) else x.strip()) for k, x in v.items()},
                    "cods": {},
                    "peso": 1.0,
                    "periodo": None,
                }
                for c in campos:
                    bruto = v.get(c["id"], "")
                    val = limpa(bruto)
                    if c["obrigatorio"] and vazio(val):
                        problemas.append({"gravidade": "erro", "campo": c["id"], "texto": f"obrigatório {c['id']} vazio"})
                    if vazio(val):
                        continue
                    if c["papel"] == "caso":
                        r["caso"] = val
                    if c["tipo"] in ("codigo", "enum"):
                        vs = [limpa(x) for x in re.split(r"\s*;\s*", val)] if c["multiplo"] else [val]
                        vs = [x for x in vs if not vazio(x)]
                        r["cods"][c["id"]] = vs
                        if c["tipo"] == "codigo" and c["livro"] in livros:
                            for x in vs:
                                if x not in livros[c["livro"]][0]:
                                    problemas.append({"gravidade": "erro", "campo": c["id"], "texto": f"código {x} inexistente"})
                        if c["tipo"] == "enum":
                            for x in vs:
                                if x not in c["valores"]:
                                    problemas.append({"gravidade": "erro", "campo": c["id"], "texto": f"valor {x} não admitido"})
                    elif c["tipo"] == "numero":
                        if c["papel"] == "peso":
                            try:
                                r["peso"] = float(val.replace(",", "."))
                            except ValueError:
                                problemas.append({"gravidade": "erro", "campo": c["id"], "texto": f"{val} não é número"})
                    elif c["tipo"] == "data":
                        p = periodo(val)
                        if p is None:
                            problemas.append({"gravidade": "aviso", "campo": c["id"], "texto": f"sem ano: {val}"})
                        elif c["papel"] == "tempo":
                            r["periodo"] = p
                    elif c["tipo"] == "relacao":
                        for parte in re.split(r"\s*;\s*", val):
                            if not re.match(r"^[^:\s][^:]*:[^:\s][^:]*$", parte.strip()):
                                problemas.append({"gravidade": "erro", "campo": c["id"], "texto": f"relação mal formada: {parte}"})
                registos.append(r)

    casos = {r["caso"] for r in registos}
    vistos = set()
    for r in registos:
        for c in campos:
            if c["tipo"] != "relacao":
                continue
            for parte in (r["v"].get(c["id"], "") or "").split(";"):
                if ":" not in parte:
                    continue
                alvo = parte.split(":", 1)[0].strip()
                if alvo and alvo not in casos and alvo not in vistos:
                    vistos.add(alvo)
                    problemas.append({"gravidade": "aviso", "campo": c["id"], "texto": f"caso externo: {alvo}"})

    return {
        "nome": y["nome"],
        "campos": campos,
        "livros": livros,
        "registos": registos,
        "problemas": problemas,
        "tabelas": tabelas,
        "ficheiros": len(ficheiros),
    }


def chaves_detalhado(reg: dict, campo: str, livros: dict, campos_por_id: dict) -> list[str]:
    c = campos_por_id[campo]
    livro = livros.get(c["livro"]) if c["livro"] else None
    out: list[str] = []
    for x in reg["cods"].get(campo, []):
        if x not in out:
            out.append(x)
        if livro:
            for a in ascendentes(livro[0], x):
                if a not in out:
                    out.append(a)
    return out


def chaves_principal(reg: dict, campo: str, livros: dict, campos_por_id: dict) -> list[str]:
    c = campos_por_id[campo]
    livro = livros.get(c["livro"]) if c["livro"] else None
    out: list[str] = []
    for x in reg["cods"].get(campo, []):
        k = raiz(livro[0], x) if livro else x
        if k not in out:
            out.append(k)
    return out


def chaves_proprias(reg: dict, campo: str, livros: dict, campos_por_id: dict) -> list[str]:
    """Códigos próprios do registo, sem ascendentes (é o que as vistas detalhadas usam)."""
    out: list[str] = []
    for x in reg["cods"].get(campo, []):
        if x not in out:
            out.append(x)
    return out


def eixo(registos: list[dict]) -> list[str]:
    ps = [int(r["periodo"][:-1]) for r in registos if r["periodo"]]
    if not ps:
        return []
    return [f"{a}s" for a in range(min(ps), max(ps) + 1, 10)]


def r10(x: float) -> float:
    return round(float(x), 10)


def calcular() -> dict:
    base = carregar()
    regs = base["registos"]
    livros = base["livros"]
    campos_por_id = {c["id"]: c for c in base["campos"]}
    casos = sorted({r["caso"] for r in regs})

    # ---- contagens (detalhado inclui ascendentes; principal agrupa pela raiz) ----
    contagens: dict = {}
    por_caso: dict = {}
    por_caso_principal: dict = {}
    for campo in ("tema", "meio"):
        contagens[campo] = {}
        por_caso[campo] = {}
        por_caso_principal[campo] = {}
        for nivel, fn in (("principal", chaves_principal), ("detalhado", chaves_detalhado)):
            peso: dict[str, float] = defaultdict(float)
            linhas: dict[str, int] = defaultdict(int)
            for r in regs:
                for k in fn(r, campo, livros, campos_por_id):
                    peso[k] += r["peso"]
                    linhas[k] += 1
            contagens[campo][nivel] = {
                "peso": {k: r10(v) for k, v in peso.items()},
                "linhas": {k: v for k, v in linhas.items()},
            }
        for caso in casos:
            det = defaultdict(int)
            prin = defaultdict(int)
            for r in regs:
                if r["caso"] != caso:
                    continue
                for k in chaves_proprias(r, campo, livros, campos_por_id):
                    det[k] += 1
                for k in chaves_principal(r, campo, livros, campos_por_id):
                    prin[k] += 1
            por_caso[campo][caso] = dict(det)
            por_caso_principal[campo][caso] = dict(prin)

    # ---- continuidade e composição (campo tema, nível principal e detalhado) ----
    periodos = eixo(regs)
    continuidade: dict = {"tema": {}}
    composicao: dict = {"tema": {}}
    for nivel, fn in (("principal", chaves_principal), ("detalhado", chaves_proprias)):
        cont_casos: dict = {}
        comp_casos: dict = {}
        todas_chaves: list[str] = []
        for caso in casos:
            cels: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
            comp_cels: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
            total = 0.0
            sem_data = 0.0
            for r in regs:
                if r["caso"] != caso:
                    continue
                if not r["periodo"]:
                    sem_data += r["peso"]
                    continue
                ks = fn(r, "tema", livros, campos_por_id) or ["(sem código)"]
                for k in ks:
                    cels[k][r["periodo"]] += r["peso"]
                    comp_cels[r["periodo"]][k] += r["peso"]
                    if k not in todas_chaves:
                        todas_chaves.append(k)
                total += r["peso"]
            cont_casos[caso] = {
                "chaves": sorted(cels.keys(), key=lambda k: (-sum(cels[k].values()), k)),
                "celulas": {k: {p: r10(v) for p, v in d.items()} for k, d in cels.items()},
                "total": r10(total),
                "semData": r10(sem_data),
            }
            comp_casos[caso] = {
                "celulas": {p: {k: r10(v) for k, v in d.items()} for p, d in comp_cels.items()},
                "total": r10(total),
            }
        continuidade["tema"][nivel] = {"periodos": periodos, "casos": cont_casos}
        ordem_livro = livros["temas"][1]
        chaves_ordenadas = sorted(
            todas_chaves,
            key=lambda k: (ordem_livro.index(k) if k in ordem_livro else 10**9, k),
        )
        composicao["tema"][nivel] = {
            "periodos": periodos,
            "chaves": chaves_ordenadas,
            "casos": comp_casos,
        }

    # ---- rede ----
    nos: dict[str, dict] = {}
    arestas: dict[tuple, dict] = {}
    for r in regs:
        n = nos.setdefault(r["caso"], {"codigo": r["caso"], "peso": 0.0, "emitido": 0.0, "recebido": 0.0})
        n["peso"] += r["peso"]
        for parte in (r["v"].get("rel", "") or "").split(";"):
            if ":" not in parte:
                continue
            de, natureza = parte.split(":", 1)
            de, natureza = de.strip(), natureza.strip()
            if not de or not natureza or de == r["caso"]:
                continue
            a = arestas.setdefault(
                (de, r["caso"], natureza),
                {"de": de, "para": r["caso"], "natureza": natureza, "peso": 0.0, "linhas": 0},
            )
            a["peso"] += r["peso"]
            a["linhas"] += 1
            nos.setdefault(de, {"codigo": de, "peso": 0.0, "emitido": 0.0, "recebido": 0.0})["emitido"] += r["peso"]
            n["recebido"] += r["peso"]
    rede = {
        "nos": [
            {"codigo": v["codigo"], "peso": r10(v["peso"]), "emitido": r10(v["emitido"]), "recebido": r10(v["recebido"])}
            for v in sorted(nos.values(), key=lambda x: (-x["peso"], x["codigo"]))
        ],
        "arestas": [
            {"de": a["de"], "para": a["para"], "natureza": a["natureza"], "peso": r10(a["peso"]), "linhas": a["linhas"]}
            for a in sorted(arestas.values(), key=lambda x: -x["peso"])
        ],
    }

    # ---- matriz caso × tema ----
    def matriz(nivel: str, fn) -> dict:
        linhas_set: set[str] = set()
        colunas_set: set[str] = set()
        celulas: dict[tuple, float] = defaultdict(float)
        tl: dict[str, float] = defaultdict(float)
        tc: dict[str, float] = defaultdict(float)
        sem_codigo = 0.0
        for r in regs:
            ls = [r["caso"]]
            cs = fn(r, "tema", livros, campos_por_id)
            if not cs:
                sem_codigo += r["peso"]
                continue
            for l in ls:
                linhas_set.add(l)
                tl[l] += r["peso"]
                for c in cs:
                    colunas_set.add(c)
                    celulas[(l, c)] += r["peso"]
            for c in cs:
                tc[c] += r["peso"]
        # ordem do livro para as colunas
        ordem_livro = livros["temas"][1]
        cols = [c for c in ordem_livro if c in colunas_set] + sorted(colunas_set - set(ordem_livro))
        return {
            "linhas": sorted(linhas_set),
            "colunas": cols,
            "celulas": {f"{l}>{c}": r10(v) for (l, c), v in celulas.items()},
            "totalLinha": {k: r10(v) for k, v in tl.items()},
            "totalColuna": {k: r10(v) for k, v in tc.items()},
            "maximo": r10(max(celulas.values()) if celulas else 0),
            "semCodigo": r10(sem_codigo),
        }

    matrizes = {
        "caso_tema_principal": matriz("principal", chaves_principal),
        "caso_tema_detalhado": matriz("detalhado", chaves_proprias),
    }

    erros = sum(1 for p in base["problemas"] if p["gravidade"] == "erro")
    avisos = sum(1 for p in base["problemas"] if p["gravidade"] == "aviso")
    peso_total = sum(r["peso"] for r in regs)

    return {
        "resumo": {
            "registos": len(regs),
            "peso": r10(peso_total),
            "casos": len(casos),
            "tabelas": base["tabelas"],
            "ficheiros": base["ficheiros"],
            "erros": erros,
            "avisos": avisos,
            "texto": (
                f"{base['nome']}: {len(regs)} registos (peso {peso_total:g}), {len(casos)} casos, "
                f"{base['tabelas']} tabelas em {base['ficheiros']} ficheiros; {erros} erros, {avisos} avisos."
            ),
        },
        "casos": casos,
        "contagens": contagens,
        "por_caso": por_caso,
        "por_caso_principal": por_caso_principal,
        "continuidade": continuidade,
        "composicao": composicao,
        "rede": rede,
        "matriz": matrizes,
        "avisos_esperados": [
            {"campo": p["campo"], "contem": p["texto"].split(": ", 1)[-1]} for p in base["problemas"] if p["gravidade"] == "aviso"
        ],
    }


# ---------- formato plano (chave -> valor) para confronto e para a folha de cálculo ----------

def achatar(e: dict) -> dict[str, object]:
    f: dict[str, object] = {}

    def num(x):
        return round(float(x), 10)

    r = e["resumo"]
    for k in ("registos", "peso", "casos", "tabelas", "ficheiros", "erros", "avisos"):
        f[f"resumo.{k}"] = num(r[k]) if k in ("peso",) else r[k]

    for campo, por_nivel in e["contagens"].items():
        for nivel, medidas in por_nivel.items():
            for medida, d in medidas.items():
                for cod, v in d.items():
                    f[f"contagens.{campo}.{nivel}.{medida}.{cod}"] = num(v) if medida == "peso" else v

    for campo, por_caso in e.get("por_caso", {}).items():
        for caso, d in por_caso.items():
            for cod, v in d.items():
                f[f"por_caso.{campo}.{caso}.{cod}"] = v
    for campo, por_caso in e.get("por_caso_principal", {}).items():
        for caso, d in por_caso.items():
            for cod, v in d.items():
                f[f"por_caso_principal.{campo}.{caso}.{cod}"] = v

    for campo, por_nivel in e["continuidade"].items():
        for nivel, d in por_nivel.items():
            f[f"continuidade.{campo}.{nivel}.periodos"] = "|".join(d["periodos"])
            for caso, m in d["casos"].items():
                f[f"continuidade.{campo}.{nivel}.{caso}.total"] = num(m["total"])
                f[f"continuidade.{campo}.{nivel}.{caso}.semData"] = num(m["semData"])
                for chave, por_p in m["celulas"].items():
                    for p, v in por_p.items():
                        f[f"continuidade.{campo}.{nivel}.{caso}.{chave}@{p}"] = num(v)

    for campo, por_nivel in e["composicao"].items():
        for nivel, d in por_nivel.items():
            f[f"composicao.{campo}.{nivel}.periodos"] = "|".join(d["periodos"])
            f[f"composicao.{campo}.{nivel}.chaves"] = "|".join(d["chaves"])
            for caso, m in d["casos"].items():
                f[f"composicao.{campo}.{nivel}.{caso}.total"] = num(m["total"])
                for p, ks in m["celulas"].items():
                    for chave, v in ks.items():
                        f[f"composicao.{campo}.{nivel}.{caso}@{p}.{chave}"] = num(v)

    for n in e["rede"]["nos"]:
        for k in ("peso", "emitido", "recebido"):
            f[f"rede.nos.{n['codigo']}.{k}"] = num(n[k])
    for a in e["rede"]["arestas"]:
        base = f"rede.arestas.{a['de']}>{a['para']}>{a['natureza']}"
        f[f"{base}.peso"] = num(a["peso"])
        f[f"{base}.linhas"] = a["linhas"]

    for nome, m in e["matriz"].items():
        f[f"matriz.{nome}.linhas"] = "|".join(m["linhas"])
        f[f"matriz.{nome}.colunas"] = "|".join(m["colunas"])
        f[f"matriz.{nome}.maximo"] = num(m["maximo"])
        f[f"matriz.{nome}.semCodigo"] = num(m["semCodigo"])
        for k, v in m["celulas"].items():
            f[f"matriz.{nome}.celulas.{k}"] = num(v)
        for k, v in m["totalLinha"].items():
            f[f"matriz.{nome}.totalLinha.{k}"] = num(v)
        for k, v in m["totalColuna"].items():
            f[f"matriz.{nome}.totalColuna.{k}"] = num(v)

    return f


def escrever_csvs(base: dict) -> None:
    SAIDA.mkdir(parents=True, exist_ok=True)
    livros = base["livros"]
    campos_por_id = {c["id"]: c for c in base["campos"]}

    with (SAIDA / "registos.csv").open("w", newline="", encoding="utf-8") as fo:
        w = csv.writer(fo)
        w.writerow(["Caso", "Periodo", "TemaDet", "TemaRaiz", "Meio", "Peso", "Relacao", "Nota"])
        for r in base["registos"]:
            det = r["cods"].get("tema", [""])[-1]
            rz = raiz(livros["temas"][0], det) if det else ""
            w.writerow([r["caso"], r["periodo"] or "", det, rz, r["v"].get("meio", ""), f"{r['peso']:g}", r["v"].get("rel", ""), r["v"].get("nota", "")])

    with (SAIDA / "meios.csv").open("w", newline="", encoding="utf-8") as fo:
        w = csv.writer(fo)
        w.writerow(["Caso", "Codigo", "Peso"])
        for r in base["registos"]:
            for k in chaves_detalhado(r, "meio", livros, campos_por_id):
                w.writerow([r["caso"], k, f"{r['peso']:g}"])

    with (SAIDA / "relacoes.csv").open("w", newline="", encoding="utf-8") as fo:
        w = csv.writer(fo)
        w.writerow(["Caso", "De", "Para", "Natureza", "Peso"])
        for r in base["registos"]:
            for parte in (r["v"].get("rel", "") or "").split(";"):
                if ":" not in parte:
                    continue
                de, nat = [x.strip() for x in parte.split(":", 1)]
                if not de or not nat or de == r["caso"]:
                    continue
                w.writerow([r["caso"], de, r["caso"], nat, f"{r['peso']:g}"])

    # registos individuais (para os QDA externos: Taguette e QualCoder)
    regs_json = []
    for r in base["registos"]:
        regs_json.append(
            {
                "caso": r["caso"],
                "ficheiro": r["ficheiro"],
                "tema": chaves_proprias(r, "tema", livros, campos_por_id),
                "meio": chaves_proprias(r, "meio", livros, campos_por_id),
                "nota": r["v"].get("nota", ""),
                "peso": r["peso"],
                "periodo": r["periodo"],
            }
        )
    (SAIDA / "registos.json").write_text(json.dumps(regs_json, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> None:
    base = carregar()
    escrever_csvs(base)
    esperado = calcular()
    SAIDA.mkdir(parents=True, exist_ok=True)
    (SAIDA / "esperado.json").write_text(json.dumps(esperado, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    plano = achatar(esperado)
    (SAIDA / "plano.json").write_text(json.dumps(plano, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"Oráculo: {len(plano)} valores esperados em {SAIDA / 'esperado.json'}")
    print(f"  {esperado['resumo']['texto']}")


if __name__ == "__main__":
    main()
