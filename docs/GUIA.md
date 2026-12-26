# Guia do UniQDA

O UniQDA faz análise qualitativa dentro do Obsidian. Os textos são as tuas notas, e tudo o que codificas fica em ficheiros Markdown que podes abrir, copiar e guardar. **O plugin nunca altera as notas que codificas.**

Para experimentar sem risco, cria o projecto de exemplo: definições do Obsidian → UniQDA → «Projecto de exemplo».

## Começar

1. Abre a vista UniQDA (ícone do microscópio) e carrega em **Novo projecto**. Escolhe «Notas do vault».
2. Abre **Codificar** (ícone do marcador) e junta as notas. Também podes clicar com o botão direito numa nota ou pasta e escolher «Codificar no UniQDA».
3. Se já tens os códigos num protocolo, numa tabela ou num ficheiro QDC, usa **Importar códigos…**. Vês a árvore antes de confirmar.

## Codificar

Selecciona uma passagem, escreve parte do código ou do nome e carrega em Enter. Cada alteração fica gravada no momento.

| Tecla | Faz |
|:--|:--|
| `c` | codificar a passagem seleccionada |
| `i` | criar um código com as palavras da passagem |
| `a` | repetir o último código |
| `1` a `9` | usar um código recente |
| `Delete` | retirar o código escolhido |
| `Ctrl+Z` | anular |
| `j` e `k` | documento seguinte e anterior |
| `Esc` | largar a selecção |

- **Código novo:** escreve um nome que não exista. `PAI:novo` cria um subcódigo dentro de `PAI`.
- **Ajustar limites:** clica na passagem e usa os botões Início e Fim.
- **Renomear, mover ou fundir:** botão direito no código. Vês o que muda antes de gravar, e a versão anterior fica em `_historico/`.
- **Codificar na própria nota:** selecciona o texto e usa o botão direito. O realce só aparece no modo de edição.

## Pedir sugestões a um modelo

**Sugerir códigos…** envia o texto e os teus livros ao Gemini ou ao Opus, pela tua conta. Vês o tamanho antes de enviar. O que já codificaste não segue.

As propostas aparecem a tracejado. Enter aceita, Delete recusa e `n` salta. Nada entra na tua codificação sem a tua decisão, e a proposta original fica guardada.

## Analisar

Na vista UniQDA, escolhe primeiro em **Códigos de** a codificação que queres ver.

- **Matriz:** cruza dois livros, ou os casos com um livro. Pode contar as passagens que se sobrepõem.
- **Pesquisa:** junta códigos com «e», «ou» e «e não».
- **Palavras:** frequências e palavras em contexto. Dá para codificar os resultados.
- **Quadro:** cada caso por cada tema, com lugar para um resumo teu.
- **Memorandos:** notas ligadas a um código, a um documento, a uma passagem ou ao projecto.

As exportações (PNG, SVG, CSV e Markdown) ficam em `_exportacoes/`.

## Trabalhar com outras pessoas

Em «A codificar como», escolhe **+ outra pessoa…**. Ela codifica no seu ficheiro, sem ver o trabalho dos outros.

- **Acordo** compara duas codificações, por passagem e por unidade.
- **Revisão** junta todas as propostas por decidir. Podes ver só as discordâncias.

O trabalho às cegas é da interface: quem abrir os ficheiros vê tudo.

## Trocar com outros programas

Na vista UniQDA, em **Mais ▾**:

- **Exportar para outro programa…** cria um QDPX (documentos, códigos, passagens e memorandos) ou um QDC (só os códigos).
- **Importar projecto…** lê um QDPX e cria um projecto novo.

Não seguem no QDPX: os resumos do Quadro, as propostas recusadas, a data e o modelo de cada sugestão, e as regras dos campos. Nos projectos de tabelas, as unidades de cada caso juntam-se num só documento.

Não se importam: imagens, som, vídeo e áreas de página de PDF. Dos PDF aproveita-se o texto, se o ficheiro o trouxer. O UniQDA diz-te sempre o que ficou de fora.

## Onde fica cada coisa

| Na pasta do projecto | Tem |
|:--|:--|
| `_projecto.md` | os campos, os documentos e quem codifica |
| `_codigos/` | os livros de códigos |
| `_codificadores/` | as passagens codificadas, um ficheiro por pessoa ou modelo |
| `_revisao/` | as propostas recusadas |
| `_memorandos/` | os memorandos e os resumos do Quadro |
| `_exportacoes/` | imagens, tabelas e ficheiros para outros programas |
| `_historico/` | versões anteriores das mudanças nos códigos |

Para uma cópia de segurança, copia a pasta do projecto e as notas que codificaste.

## Se alguma coisa correr mal

- **Uma passagem aparece desligada:** o texto da nota mudou muito. Selecciona a passagem certa e clica no aviso, por cima do texto, para a religar.
- **O separador Validação mostra erros:** diz o ficheiro e a linha. As linhas com erro ficam guardadas e não se apagam.
- **O modelo não responde:** confirma no terminal que o programa dele funciona e que a conta tem quota.
