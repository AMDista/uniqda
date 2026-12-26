# Validação técnica do UniQDA

Esta pasta contém o dossier de validação do UniQDA. O objectivo é que cada afirmação sobre o
funcionamento do plugin possa ser verificada por terceiros: entrada conhecida, saída esperada
calculada por fora do código do plugin, e um script que confronta as duas e falha se divergirem.

O relatório com os resultados e o âmbito de cada camada está em
[`RELATORIO-VALIDACAO.md`](RELATORIO-VALIDACAO.md).

## Estrutura

```
validation/
  fixture/vault/Vale_do_Sado/     projecto fictício (nunca dados reais)

  Camada 1 — cálculo próprio
  oraculo/oraculo.py              oráculo independente em Python (lê o projecto e recalcula tudo)
  oraculo/construir_calc.py       gera a folha de cálculo com fórmulas SUMIFS/COUNTIFS/MAX
  oraculo/recalcular_uno.py       pede ao LibreOffice que recalcule e lê os valores por UNO
  oraculo/oraculo.xlsx            folha de cálculo auditável (159 fórmulas)
  oraculo/esperado.json           valores esperados (204 chaves)
  oraculo/calculado.json          valores recalculados pelo LibreOffice
  oraculo/registos.csv, meios.csv, relacoes.csv, registos.json   tabelas normalizadas
  comparar.mjs                    confronta a saída real do UniQDA com os dois oráculos
  resultados-comparacao.json      resultado da última comparação
  executar.sh                     corre a camada 1 de ponta a ponta

  Camada 2 — QDA externos
  taguette/taguette_validar.py    cria o projecto no Taguette 1.5.3 e compara o CSV exportado
  taguette/taguette_highlights.csv   exportação do Taguette (artefacto)
  qdpx/gerar_qdpx.py              converte o projecto num QDPX (REFI-QDA)
  qdpx/validar_xsd.py             valida o project.qde contra Project.xsd v1.0
  qdpx/schema/Project.xsd         esquema XSD do REFI-QDA (Project v1.0)
  qualcoder/importar_qdpx.py      importa o QDPX com o importador do QualCoder 4.0 (headless)
  camada2.sh                      corre a camada 2 de ponta a ponta
  tools/instalar_ferramentas.sh   instala Taguette, QualCoder e o XSD em validation/.tools/

  Camada 3 — robustez, idempotência e escala
  robustez/executar.mjs           entradas inválidas, BOM/CRLF, hashes de leitura, editor, 6000 registos
  robustez/resultado_robustez.json   resultado da última execução

  Camada 4 — regressão nos dados reais (só agregados)
  dados_reais/regressao_reais.py  valida os 3 projectos reais e compara com os números publicados
  dados_reais/regressao_reais.json   totais agregados e verificações (sem dados dos registos)

  Análise e acordo (camada 5)
  analise/                        sobreposição e acordo por passagem contra oráculos em Python e o QualCoder

  Camada 6 — troca com outros programas
  camada6.sh                      ida e volta em QDPX, directa e pelo QualCoder 4.0, e validade dos ficheiros
  qdpx/projecto_dificil.mjs       projecto fictício com emojis, CRLF, nomes repetidos e memorandos
  qdpx/comparar_projectos.mjs     compara dois projectos, código a código e passagem a passagem
  qdpx/validar_ficheiros.py       valida QDPX e QDC contra os esquemas do REFI-QDA
  qualcoder/ida_volta.py          importa e volta a exportar com o código do próprio QualCoder
```

## Como correr

```
npm install
npm run build          # gera main.js e scripts/uniqda.cjs
npm test               # testes internos do plugin
npm run validacao      # camada 1: oráculos + comparação + validação pela CLI
bash validation/tools/instalar_ferramentas.sh   # uma vez: Taguette, QualCoder, XSD
npm run validacao:qda  # camada 2: Taguette + QDPX/XSD + QualCoder
npm run validacao:robustez  # camada 3: entradas inválidas, idempotência, hashes, escala
npm run validacao:troca     # camada 6: ida e volta em QDPX
npm run validacao:reais     # camada 4: regressão no Vault (só agregados; não se aplica fora dele)
```

A camada 1 precisa de `node`, `uv` (para `pyyaml` e `openpyxl`) e LibreOffice (`soffice`) com um
`/usr/bin/python3` que tenha o módulo `uno` (pacote `python3-uno` no Debian/Ubuntu; incluído em
`libreoffice-fresh` no Arch). A camada 2 usa os ambientes criados por `instalar_ferramentas.sh`
(Taguette 1.5.3, código-fonte do QualCoder 4.0, PyQt6). O `comparar.mjs` usa esbuild, que já é
dependência de desenvolvimento.

## O que a camada 1 verifica

O projecto `Vale_do_Sado` tem 16 registos, 3 casos, 2 livros de códigos (um com três níveis) e foi
desenhado para exercitar: hierarquia em colunas (`Tema`/`Subtema`), códigos múltiplos (`;`),
contagem de ascendentes sem duplicar o pai, pesos vazios (=1) e decimais (`2,5`), datas com
intervalo, aproximadas, ilegíveis e `s.d.`, relações simples, múltiplas, externas e reflexivas
(ignoradas), pipes escapados, ligações com rótulo, código entre realces e uma tabela auxiliar que
não deve ser lida como registos.

Cada um dos 204 valores (contagens por código e peso, contagens por caso × código, continuidade,
composição, rede, matriz, resumo) é calculado por duas vias independentes:

1. **Oráculo Python** (`oraculo.py`): reinterpreta o esquema, os livros e as tabelas sem importar
   nada de `src/`; implementa validação, hierarquia, períodos e as cinco vistas de raiz.
2. **Folha de cálculo** (`oraculo.xlsx`): 159 fórmulas `SUMIFS`, `COUNTIFS`, `MAX` e `SUMPRODUCT`
   sobre as tabelas normalizadas, recalculadas pelo LibreOffice. A coluna C mostra a fórmula em
   texto, para auditoria.

O `comparar.mjs` chama as funções reais do plugin (`nucleo.ts`, `vistas.ts`), achata a saída no
mesmo espaço de chaves e compara com tolerância de 1e-9. Também confirma que os dois avisos
esperados são emitidos (data sem ano em «séc. XIX» e relação para «Fora do Vale», entidade externa)
e que a CLI valida o projecto com 0 erros.

Para além da comparação automática, os números foram conferidos à mão, e a folha de cálculo
mostra as âncoras que os confirmam: peso total 36.5 (Tema principal T=33.5, E=3); Aldeia Nova com
total 16.5 e 1 de peso sem data; o pai Meio M conta 25.5 contra M1+M2+M3 = 33, provando que um
registo com dois meios não duplica o pai; a rede tem 7 arestas e 13 de peso emitido = recebido; a
matriz principal tem máximo 16.5.

## O que a camada 2 verifica

O mesmo corpus e o mesmo livro de códigos são codificados em dois QDA consagrados, sem passar pelo
código do plugin:

- **Taguette 1.5.3** local: 3 documentos (um por caso, um parágrafo por registo), 11 etiquetas com
  as descrições do livro e 32 marcações; as contagens saem do exportador CSV do Taguette e são
  comparadas com as linhas próprias e os totais de raiz do UniQDA (31 valores, 31 iguais).
- **QualCoder 4.0**: o projecto é convertido para **QDPX** (standard REFI-QDA), o `project.qde` é
  validado contra o XSD Project v1.0 e o QDPX é importado pelo importador REFI-QDA do próprio
  QualCoder (`qualcoder/refi.py`, em modo headless). Ficam 3 fontes, 3 casos, 11 códigos, 2
  categorias e 32 codificações; os 16 excertos codificados coincidem com as notas dos registos e
  os 31 valores de contagem coincidem com o UniQDA.

Limite desta camada: os QDA externos contam segmentos codificados sem peso; pesos, datas,
continuidade, rede e matriz não têm equivalente no QDPX e ficam cobertos pela camada 1. O
QualCoder foi usado no sentido UniQDA → QDPX → QualCoder (a ida e volta completa está na camada 6).

## O que a camada 3 verifica

- **Entradas inválidas (21 casos):** cada regra do esquema e dos livros tem um teste negativo com a
  mensagem que o validador deve dar (YAML inválido, ids repetidos, papel incompatível, livro sem
  coluna Código, ciclos de pais, células a mais, códigos e enums inválidos, relação mal formada,
  campo obrigatório vazio, coluna desconhecida, etc.).
- **Ficheiros reais (4 casos):** CRLF, BOM UTF-8 em `_projecto.md`, livros e dados, cabeçalhos com
  acentos e leitura recursiva. O BOM era um defeito real (o projecto não era lido); foi corrigido
  com `semBom` no núcleo e tem teste de regressão.
- **Leitura sem escrita:** SHA-256 dos 7 ficheiros do projecto fictício antes e depois de carregar
  o projecto, calcular todas as vistas e correr a CLI — iguais.
- **Idempotência do editor:** ler → escrever → ler → escrever o `_projecto.md` dá o mesmo texto,
  conserva comentários e corpo, e os dados recarregados são iguais; substituir a tabela de um livro
  e reler devolve os mesmos códigos e conserva o texto à volta.
- **Escala:** 6 000 registos em 4 casos (0,3 s na CLI, 0,1 s a carregar e calcular as vistas, 0
  erros, peso total 23 980).

## O que a camada 4 verifica

Com a CLI deste repositório sobre os três projectos reais do Vault (nada dos registos é copiado; o
JSON guardado só tem contagens): 0 erros em todos e os totais agregados coincidem com os números
publicados — entrevistas 309 unidades (`\dnumEntrevUnidades`), libretos 168 unidades e 5 obras
(Anexo J), actividades 14 casos, 1 325 registos e 1 617 ocorrências, que são as tabelas principais
(`\dtotalLinhas` 1 860 menos `\dnumINS` 535; `\dtotalOcorr` 2 152 menos as 535 linhas INS). Os 5
avisos das actividades são os previstos (1 data sem ano e 4 relações com entidades externas).
