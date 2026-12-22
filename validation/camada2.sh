#!/usr/bin/env bash
# Camada 2 da validação: o mesmo corpus e livro de códigos em dois QDA externos.
#
#  1. Taguette 1.5.3 local — API HTTP + exportação CSV do próprio Taguette;
#  2. QDPX (REFI-QDA) gerado do projecto UniQDA e validado contra o XSD Project v1.0;
#  3. QualCoder 4.0 — importador REFI-QDA do QualCoder em modo headless, contagens do seu SQLite.
#
# Requer o oráculo da camada 1 (registos.json, plano.json) e as ferramentas instaladas por:
#   bash validation/tools/instalar_ferramentas.sh
# Uso: npm run validacao:qda   (ou bash validation/camada2.sh)

set -euo pipefail
cd "$(dirname "$0")/.."

TOOLS=validation/.tools

if [ ! -f validation/oraculo/plano.json ] || [ ! -f validation/oraculo/registos.json ]; then
	echo "== Oráculo (necessário às camadas 1 e 2) =="
	uv run --quiet --with pyyaml python validation/oraculo/oraculo.py
fi

echo "== 2a Taguette 1.5.3 (QDA externo, servidor local) =="
if [ -x "$TOOLS/taguette-venv/bin/taguette" ] || [ -n "${TAGUETTE_BIN:-}" ]; then
	uv run --quiet --with requests python validation/taguette/taguette_validar.py
else
	echo "AVISO: Taguette não instalado. Corre primeiro: bash validation/tools/instalar_ferramentas.sh" >&2
	exit 2
fi

echo "== 2b QDPX (REFI-QDA) e validação contra o XSD =="
python3 validation/qdpx/gerar_qdpx.py
uv run --quiet --with lxml python validation/qdpx/validar_xsd.py

echo "== 2c QualCoder 4.0 (importador REFI-QDA, modo headless) =="
if [ -x "$TOOLS/qc-venv/bin/python" ] && [ -f "$TOOLS/QualCoder-4.0/src/qualcoder/refi.py" ]; then
	"$TOOLS/qc-venv/bin/python" validation/qualcoder/importar_qdpx.py
else
	echo "AVISO: QualCoder não instalado. Corre primeiro: bash validation/tools/instalar_ferramentas.sh" >&2
	exit 2
fi
