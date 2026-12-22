#!/usr/bin/env bash
# Validação técnica do UniQDA — camada 1 (dados fictícios, dois oráculos independentes).
#
#   1. oraculo.py        recalcula contagens, continuidade, composição, rede e matriz a partir do
#                        projecto fictício, sem usar código do plugin;
#   2. construir_calc.py escreve a folha de cálculo com fórmulas SUMIFS/COUNTIFS/MAX;
#   3. recalcular_uno.py pede ao LibreOffice que recalcule a folha e lê os valores;
#   4. comparar.mjs      confronta a saída real do UniQDA com os dois oráculos;
#   5. uniqda.cjs        valida o projecto fictício (0 erros) pela linha de comandos.
#
# Requisitos: node, uv, LibreOffice (soffice) e /usr/bin/python3 com o módulo uno (python3-uno).
# Uso: npm run validacao   (ou bash validation/executar.sh)

set -euo pipefail
cd "$(dirname "$0")/.."

echo "== 1/5 Oráculo independente (Python) =="
uv run --with pyyaml python validation/oraculo/oraculo.py

echo "== 2/5 Folha de cálculo com fórmulas (Calc) =="
uv run --with openpyxl python validation/oraculo/construir_calc.py

echo "== 3/5 Recalcular a folha no LibreOffice (UNO) =="
if [ -x /usr/bin/python3 ] && /usr/bin/python3 -c "import uno" 2>/dev/null; then
	/usr/bin/python3 validation/oraculo/recalcular_uno.py
else
	echo "AVISO: /usr/bin/python3 não tem o módulo uno; a camada Calc não corre." >&2
	echo "       Instala python3-uno (Arch: pacote libreoffice-fresh; Debian: python3-uno)." >&2
	exit 2
fi

echo "== 4/5 Comparação UniQDA × oráculos =="
node validation/comparar.mjs

echo "== 5/5 Validação do projecto fictício pela CLI =="
node scripts/uniqda.cjs validar Vale_do_Sado --raiz validation/fixture/vault
