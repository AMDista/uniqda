# UniQDA 0.2.0

O UniQDA passa de leitor de tabelas a programa de análise qualitativa dentro do Obsidian.

## Novo

- Codificar notas inteiras, sem as alterar, com gravação imediata, anulação e ajuste de limites.
- Subcódigos `PAI:FILHO`, importação de sistemas de códigos, e renomear, mover e fundir com ensaio prévio.
- Pesquisa combinada, matriz por sobreposição, palavras, quadro, memorandos e exportação de imagens e tabelas.
- Sugestões do Gemini e do Claude, que só entram na codificação com decisão do investigador.
- Codificação às cegas por várias pessoas, acordo por passagem e fila de revisão.
- Troca de projectos em QDPX e de códigos em QDC (REFI-QDA).
- Projecto de exemplo, guia dentro do plugin e definições.

## Compatibilidade

Os projectos da 0.1.0 abrem sem alterações.

## Limites

- As sugestões por modelo só funcionam no computador, com os programas `agy` ou `claude` instalados.
- A troca foi provada com o QualCoder 4.0; falta ensaiar com o NVivo, o MAXQDA e o ATLAS.ti.
- Não trata imagens, som, vídeo nem áreas de página de PDF.

## Instalação

Descarregar `main.js`, `manifest.json` e `styles.css` dos anexos desta versão, copiá-los para
`<vault>/.obsidian/plugins/uniqda/` e activar o plugin nas definições do Obsidian. O `uniqda.cjs` é a linha de
comandos, opcional: vai para a subpasta `scripts/`.

## Licença

MIT.
