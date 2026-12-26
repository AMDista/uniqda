#!/usr/bin/env bash
# Camada 6 da validação: ida e volta de projectos em QDPX, directa e pelo QualCoder 4.0, e ficheiros válidos
# contra os esquemas do REFI-QDA. Sem argumentos usa dois projectos fictícios; com argumentos, usa cópias
# dos projectos indicados (nada se escreve no vault de origem).
#
#   npm run validacao:troca
#   bash validation/camada6.sh <vault> <projecto>... 
set -uo pipefail
R="$(cd "$(dirname "$0")/.." && pwd)"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
mkdir -p "$T/.obsidian"
U="node $R/scripts/uniqda.cjs"
QC="$R/validation/.tools/qc-venv/bin/python"
F=0
if [ $# -ge 2 ]; then
	V="$1"; shift
	cp -r "$V"/. "$T"/
	PROJ=("$@")
else
	cd "$T" || exit 1
	node "$R/validation/qdpx/projecto_dificil.mjs" .
	$U novo Exemplo --exemplo >/dev/null
	PROJ=(D Exemplo)
fi
cd "$T" || exit 1
for p in "${PROJ[@]}"; do
	echo "== $p =="
	$U exportar "$p" --para "$p.qdpx" --forcar || F=1
	$U exportar "$p" --para "$p.qdc" --forcar || F=1
	$U importar-projecto "_v/$p" --de "$p.qdpx" || F=1
	node "$R/validation/qdpx/comparar_projectos.mjs" . "$p" "_v/$p" || F=1
	VER=("$p.qdpx" "$p.qdc")
	if [ -x "$QC" ]; then
		echo "-- pelo QualCoder 4.0"
		$QC "$R/validation/qualcoder/ida_volta.py" "$p.qdpx" "$p-qc.qdpx" 2>/dev/null | grep -v vlc
		$U importar-projecto "_q/$p" --de "$p-qc.qdpx" || F=1
		node "$R/validation/qdpx/comparar_projectos.mjs" . "$p" "_q/$p" || F=1
		VER+=("$p-qc.qdpx")
	else
		echo "AVISO: QualCoder não instalado (validation/tools/instalar_ferramentas.sh); só a ida e volta directa."
	fi
	uv run --quiet --with lxml python "$R/validation/qdpx/validar_ficheiros.py" "${VER[@]}" || F=1
done
[ $F = 0 ] && echo "RESULTADO: 0 falhas." || echo "RESULTADO: há falhas."
exit $F
