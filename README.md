# UniQDA

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25535854.svg)](https://doi.org/10.5281/zenodo.25535854)

Análise qualitativa por projectos, no Obsidian. Cada projecto define o seu próprio esquema
(campos), os seus livros de códigos e as suas tabelas Markdown. O plugin lê-os, valida-os e
mostra-os numa vista de trabalho.

- **Vista:** ícone do microscópio na barra lateral, ou o comando «Abrir a vista UniQDA». Esquerda:
  casos e códigos (com árvore e contagens). Centro: registos e validação. Direita: ficha do
  registo e fontes.
- **Vistas:** Registos, Continuidade, Composição, Rede e Matriz, geradas do esquema do projecto.
  Cada uma aparece se o projecto tiver os campos de que precisa, e um clique leva aos registos.
- **Projectos:** o plugin encontra todas as pastas com um `_projecto.md` e escolhe-se o activo no
  topo da vista. Os ficheiros Markdown são a fonte de verdade.
- **Agentes:** as regras de escrita estão em `AGENTES.md`. O comando
  `node scripts/uniqda.cjs validar <pasta>` verifica um projecto sem o Obsidian.
- **Definir projecto:** separador do editor (esquema e livros de códigos) e botão «Novo projecto».
  Escreve só em `_projecto.md` e `_codigos/`, nunca nas tabelas de dados.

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
npm run validacao:reais    # camada 4: regressão nos dados reais do Vault (só agregados)
```

Resultados e limites em [`validation/RELATORIO-VALIDACAO.md`](validation/RELATORIO-VALIDACAO.md).

## Licença

MIT — ver `LICENSE`.
