#!/usr/bin/env bash
# Prepara as ferramentas externas da camada 2 (Taguette, QualCoder, XSD do REFI-QDA).
# Nota: o repositório não guarda as ferramentas; só os scripts e os resultados.
#
#   bash validation/tools/instalar_ferramentas.sh
#
# Instala em validation/.tools/ (ignorado pelo git):
#   - taguette-venv: Taguette 1.5.3 + requests (uv, Python 3.12)
#   - qc-venv: PyQt6, pymupdf, pillow, qtawesome (para importar qualcoder.refi em modo headless)
#   - QualCoder-4.0: código-fonte da release 4.0 (tag do GitHub)
#   - qdpx/schema/Project.xsd: esquema XSD do REFI-QDA (se ainda não existir)

set -euo pipefail
cd "$(dirname "$0")/../.."

TOOLS=validation/.tools
mkdir -p "$TOOLS"

if [ ! -x "$TOOLS/taguette-venv/bin/taguette" ]; then
	echo "→ Taguette 1.5.3"
	uv venv "$TOOLS/taguette-venv" --python 3.12
	uv pip install --python "$TOOLS/taguette-venv/bin/python" "taguette==1.5.3" requests
fi

if [ ! -x "$TOOLS/qc-venv/bin/python" ]; then
	echo "→ QualCoder (dependências do importador REFI-QDA)"
	uv venv "$TOOLS/qc-venv" --python 3.12
	uv pip install --python "$TOOLS/qc-venv/bin/python" PyQt6 pymupdf pillow qtawesome
fi

if [ ! -f "$TOOLS/QualCoder-4.0/src/qualcoder/refi.py" ]; then
	echo "→ QualCoder 4.0 (código-fonte)"
	curl -sL --max-time 180 -o "$TOOLS/qualcoder-4.0.tar.gz" \
		https://github.com/ccbogel/QualCoder/archive/refs/tags/4.0.tar.gz
	tar xzf "$TOOLS/qualcoder-4.0.tar.gz" -C "$TOOLS"
fi

if [ ! -f validation/qdpx/schema/Project.xsd ]; then
	echo "→ Esquema XSD do REFI-QDA (Project v1.0)"
	mkdir -p validation/qdpx/schema
	curl -sL --max-time 60 -o validation/qdpx/schema/Project.xsd \
		https://raw.githubusercontent.com/openqda/refi-tools/main/docs/schemas/project/v1.0/Project.xsd
fi

echo "Ferramentas prontas em $TOOLS"
