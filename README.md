# UniQDA

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25535854.svg)](https://doi.org/10.5281/zenodo.25535854)

Análise qualitativa de dados dentro do Obsidian. Os textos são notas do vault, e os códigos, as passagens e os
memorandos ficam em ficheiros Markdown. O plugin nunca altera as notas que se codificam.

- **Codificar** passagens de notas inteiras ou de unidades em tabelas, com códigos e subcódigos, gravação
  imediata e anulação.
- **Livros de códigos:** importar de um protocolo, de uma tabela, de CSV ou de QDC; renomear, mover e fundir sem
  perder codificações.
- **Analisar:** matrizes (também por sobreposição), pesquisa combinada, frequências e palavras em contexto,
  quadro de caso por tema, memorandos, gráficos e exportação em PNG, SVG, CSV e Markdown.
- **Sugestões por modelo** (Gemini ou Claude, pela conta de quem usa): ficam à parte até o investigador decidir.
- **Equipa:** codificação às cegas, acordo por passagem e por unidade, fila de revisão.
- **Troca com outros programas** pelo padrão REFI-QDA: exporta e importa QDPX, exporta e lê QDC.

O [guia](docs/GUIA.md) explica cada parte e abre-se também no plugin (**Mais ▾ → Ajuda**). As definições têm um
projecto de exemplo, inventado, para experimentar.

Para agentes e terminal, as regras de escrita estão em [`AGENTES.md`](AGENTES.md), e
`node scripts/uniqda.cjs validar <pasta>` verifica um projecto sem o Obsidian.

## Instalação

```
npm install
npm run build
```

Copia `manifest.json`, `main.js` e `styles.css` para `<vault>/.obsidian/plugins/uniqda/` e activa o
plugin em Obsidian → Definições → Plugins da comunidade. Para desenvolver, copia também `src/`,
`test/`, `scripts/uniqda.cjs` e o resto do repositório.

## Desenvolvimento

```
npm install
npm run build   # tsc + esbuild: main.js e scripts/uniqda.cjs
npm test        # testes do núcleo, das vistas e da CLI (sem Obsidian)
npm run test:interface && npm run test:analise && npm run test:nota   # num Chromium isolado
npm run test:obsidian   # no Obsidian instalado, com perfil e vault temporários
```

Depois de cada build, recarrega o plugin no Obsidian.

## Validação técnica

O dossier de validação está em [`validation/`](validation/): projecto fictício, oráculo
independente em Python, folha de cálculo com fórmulas do LibreOffice, comparação automática com a
saída real do plugin e confronto com dois QDA externos (Taguette 1.5.3 e QualCoder 4.0 via QDPX /
REFI-QDA).

```
npm run validacao          # camada 1: oráculos, comparação e validação pela CLI
bash validation/tools/instalar_ferramentas.sh   # uma vez: Taguette, QualCoder, XSD
npm run validacao:qda      # camada 2: Taguette, QDPX contra XSD e QualCoder
npm run validacao:robustez # camada 3: entradas inválidas, idempotência, hashes, escala
npm run validacao:troca    # camada 6: ida e volta em QDPX, directa e pelo QualCoder
npm run validacao:reais    # camada 4: regressão nos dados reais do Vault (só agregados)
```

Resultados e limites em [`validation/RELATORIO-VALIDACAO.md`](validation/RELATORIO-VALIDACAO.md).

## Licença

MIT — ver `LICENSE`. As bibliotecas incluídas estão em `LICENCAS-TERCEIROS.md`.
