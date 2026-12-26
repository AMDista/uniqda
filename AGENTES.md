# UniQDA: instruções para agentes

Lê este ficheiro inteiro antes de criar ou alterar ficheiros de um projecto UniQDA. O plugin só aceita o que cumpre estas regras, e o validador diz-te quando não cumpres.

## 1. O que é

O UniQDA lê projectos de análise qualitativa guardados como notas Markdown. Um projecto é uma pasta com um esquema, livros de códigos e tabelas de registos. O plugin mostra os registos, filtra-os pelos códigos e valida-os. O investigador codifica na vista «Codificar», que escreve em `_codificadores/<id>.md` (o codificador com `papel: final`) e nos livros; as tabelas de dados só mudam quando ele manda sincronizar.

Um **registo** é uma linha de uma tabela: uma actividade, uma citação, uma unidade de registo de uma entrevista. Um **caso** é a unidade a que os registos pertencem (uma colectividade, um entrevistado, um jornal). Um **código** é um valor de um livro de códigos, com nome, pai e definição.

## 2. Estrutura de um projecto

```
<pasta do projecto>/
  _projecto.md          esquema (obrigatório)
  _codigos/<livro>.md   um livro de códigos por campo do tipo codigo
  dados/*.md            tabelas de registos (a pasta pode ser outra, ver `dados`)
  _codificadores/*.md   opcional: segmentos codificados, um ficheiro por codificador
```

Um projecto encontra-se pela existência de `_projecto.md`. A pasta pode estar em qualquer sítio do vault.

## 3. Comandos

Corre-os a partir de qualquer pasta do vault (a raiz é a primeira pasta ascendente com `.obsidian`; usa `--raiz` se estiveres fora).

```
node <vault>/.obsidian/plugins/uniqda/scripts/uniqda.cjs novo <pasta> --nome "Nome"
node <vault>/.obsidian/plugins/uniqda/scripts/uniqda.cjs validar <pasta> [--json]
node <vault>/.obsidian/plugins/uniqda/scripts/uniqda.cjs importar-codigos <pasta> --de <ficheiro> [--conjunto N --livro <id>] [--gravar]
node <vault>/.obsidian/plugins/uniqda/scripts/uniqda.cjs codigo <pasta> --livro <id> (--renomear A --para B | --mover A --para <pai|topo> | --fundir A --em B) [--gravar]
node <vault>/.obsidian/plugins/uniqda/scripts/uniqda.cjs sugerir <pasta> --modelo gemini|opus (--unidades a,b | --amostra N) [--campos a,b] [--gravar]
node <vault>/.obsidian/plugins/uniqda/scripts/uniqda.cjs exportar <pasta> --para <ficheiro.qdpx|.qdc> [--codificadores a,b]
node <vault>/.obsidian/plugins/uniqda/scripts/uniqda.cjs importar-projecto <pasta-nova> --de <ficheiro.qdpx> [--minha <utilizador>] [--um-livro]
```

- `importar-codigos`, `codigo` e `sugerir` só ensaiam sem `--gravar`. `importar-projecto` cria sempre uma pasta nova. O QDPX leva os textos inteiros: não o entregues a ninguém sem ordem do investigador. `sugerir --gravar` envia os textos ao modelo pela conta do investigador e gasta a quota dele: corre-o só a pedido.

- `novo` cria `_projecto.md`, `_codigos/temas.md` e `dados/exemplo.md`, prontos a validar. Não escreve por cima de um projecto existente.
- `validar` lê tudo e imprime o resumo, os erros e os avisos. A saída é 1 se houver erros e 0 se não houver. Com `--json` devolve `{resumo, erros, avisos, problemas[]}`, em que cada problema tem `gravidade`, `ficheiro`, `linha`, `campo` e `mensagem`.

**Termina sempre uma alteração com `validar` a 0 erros.** Os avisos pedem leitura: se forem intencionais, deixa-os e diz porquê ao investigador.

## 4. `_projecto.md`

O esquema está no frontmatter YAML. O corpo do ficheiro é livre (descreve o projecto para humanos).

```yaml
---
uniqda: 1                       # versão do formato
nome: Nome do projecto
descricao: Objecto, corpus e pergunta.
dados: dados                    # pasta das tabelas, relativa à do projecto ("../Outra" é válido)
recursivo: false                # true para ler também as subpastas de `dados`
ficheiros: ^[A-Z0-9]+$          # opcional: regex sobre o nome do ficheiro, sem .md
tempo_resolucao: decada         # ano | decada | seculo
so_folhas: false                # false admite aplicar códigos com subcódigos; por omissão só se aplicam os finais
campos:
  - id: caso                    # minúsculas, dígitos e _, começa por letra; único
    nome: Entrevistado          # nome para mostrar; é também um cabeçalho aceite
    tipo: texto
    papel: caso
    obrigatorio: true
---
```

Ficheiros do projecto cujo nome começa por `_` não são lidos como dados. Tabelas de um ficheiro de `dados` só contam se tiverem os cabeçalhos de todos os campos `obrigatorio: true` (sem nenhum obrigatório, basta reconhecer dois campos). Podes por isso ter outras tabelas (resumos, legendas) nos mesmos ficheiros, mas deves evitar dar-lhes cabeçalhos iguais aos dos campos obrigatórios.

### Campos

| Chave | Valores | Notas |
|:--|:--|:--|
| `id` | `[a-z][a-z0-9_]*` | único |
| `nome` | texto | por omissão igual ao `id` |
| `tipo` | `texto`, `numero`, `data`, `codigo`, `enum`, `ligacao`, `relacao` | por omissão `texto` |
| `papel` | `codigo`, `tempo`, `peso`, `caso`, `relacao`, `fonte`, `texto`, `atributo` | por omissão deriva do tipo |
| `livro` | nome do ficheiro em `_codigos/` | obrigatório no tipo `codigo` |
| `valores` | lista | obrigatório no tipo `enum` |
| `multiplo` | `true` | vários valores separados por `;` |
| `obrigatorio` | `true` | célula vazia é erro |
| `alias` | lista de cabeçalhos | outros nomes de coluna aceites |
| `colunas` | lista de cabeçalhos | hierarquia em colunas: ver abaixo |

**Tipos.** `codigo` é um valor do livro de códigos. `enum` é um valor de uma lista curta e fixa (`valores`), sem hierarquia nem definição. `data` é texto com um ano de quatro dígitos (1000–2099); intervalos como `25 Dez. 1958–6 Jan. 1959` valem pelo primeiro ano. `numero` aceita vírgula decimal. `ligacao` é texto com ligações `[[nota]]` a fontes. `relacao` tem a forma `CASO:natureza`, com várias separadas por `;`.

**Papéis.** Cada papel diz às vistas o que fazer com o campo:
- `caso`: identifica o caso do registo. Só um campo. Sem ele, o caso é o nome do ficheiro.
- `tempo`: eixo temporal. Só um, e do tipo `data`.
- `peso`: o que se soma (ocorrências, minutos, palavras). Só um, do tipo `numero`. Vazio vale 1.
- `codigo`: aparece como faceta com árvore, e conta nos filtros.
- `relacao`: liga casos entre si (`CASO:natureza`).
- `texto`: o conteúdo citado ou descrito; entra na pesquisa e na tabela.
- `fonte`: ligações às fontes, que a ficha abre ao lado.
- `atributo`: informação que só aparece na ficha.

**Hierarquia em colunas.** Quando a tabela já tem o código geral e o específico em colunas separadas, declara-os numa sequência: `colunas: [Tipo, Subtipo]`. O valor do campo é o último preenchido, e o livro de códigos dá a hierarquia (o subtipo tem o tipo como pai). Os códigos têm de ser únicos em todo o livro.

## 5. Livros de códigos

Um ficheiro por campo `codigo`, em `_codigos/<livro>.md`, com uma tabela:

```
| Código | Nome | Pai | Descrição |
|:--|:--|:--|:--|
| A | Música de igreja | — | Definição operacional: o que entra e o que fica de fora. |
| A1 | Missa cantada | A | Definição de A1. |
```

- `Código` é único em todo o livro, sem `|` nem `;`. `Pai` está vazio ou `—` nos códigos de topo.
- **Caminhos `PAI:FILHO`.** Um código escrito `XYZ:ABC`, sem `Pai`, é subcódigo de `XYZ` (e `XYZ:ABC:D` de `XYZ:ABC`). Um pai que o livro não tenha é criado, com aviso. Nos livros com coluna `Pai`, `B:B1` nas codificações e nas tabelas vale o mesmo que `B1`.
- Colunas que acrescentes ao livro (`Exemplo`, `Notas`) conservam-se.
- Um registo codificado com `A1` conta também em `A`. Nunca codifiques o mesmo registo no pai e no filho.
- Escreve a `Descrição` antes de codificar: o que o código inclui, o que exclui e um exemplo. Sem definição, o código muda de sentido ao longo da codificação.
- Os códigos de um mesmo nível devem ser mutuamente exclusivos, e o conjunto deve esgotar o campo. Usa um código residual (`ZZ Outro`) só com definição e com o compromisso de o rever.

## 6. Tabelas de dados

- Uma tabela Markdown com cabeçalho. Os cabeçalhos são os `nome`, `id` ou `alias` dos campos, sem distinguir maiúsculas nem acentos (`Relação` = `Relacao`). Colunas que não correspondem a nenhum campo geram um aviso e são ignoradas.
- Uma linha por registo. Todas as linhas têm tantas células como o cabeçalho.
- Célula vazia: deixa em branco ou escreve `—`. Também valem como vazias `-`, `?`, `s.d.`.
- Um `|` dentro do texto escreve-se `\|`. Numa ligação com rótulo escreve `[[nota\|rótulo]]`.
- Os códigos escrevem-se exactamente como no livro (maiúsculas incluídas). O realce `` `A1` `` ou o negrito à volta do código são aceites.
- Os excertos de fonte copiam-se tal como estão, entre aspas, e a fonte vai na coluna do papel `fonte` com ligação à nota da fonte. Não parafraseies o que o campo `texto` declara como citação.
- Um ficheiro por caso é o mais simples (`dados/SFF.md`, `dados/Entrevista_03.md`), mas também podes ter várias tabelas por ficheiro.

## 6b. Codificações (`_codificadores/<id>.md`)

Uma tabela com `Unidade | Campo | Código | Citação | Motivo`, uma linha por código e passagem. `—` em `Código` quer dizer «codificado, sem códigos»; `—` em `Citação`, unidade inteira. Os segmentos marcados no plugin trazem também `Início | Fim | Antes | Depois`: a posição no texto da unidade e o texto vizinho, que distinguem passagens repetidas e religam o segmento se o texto mudar. Não inventes estas quatro colunas: deixa-as com `—` e o plugin procura a citação.

- Nunca edites o ficheiro do codificador `final` sem o investigador pedir. O plugin junta alterações feitas por fora linha a linha.
- Uma linha que aponta para unidade, campo ou código inexistente dá erro, mas fica no ficheiro.
- `sugestoes-gemini.md` e `sugestoes-opus.md` são propostas pedidas no plugin ou com `uniqda sugerir`. Só crescem: nunca lhes apagues nem corrijas linhas. `Leitura: inteira` numa linha sem código diz que o modelo leu a unidade até ao fim nesse campo; sem ela, a leitura é parcial e não entra no acordo.
- As propostas que o investigador recusou estão em `_revisao/recusas.md`, escrito pelo plugin. Não aceites nem recuses propostas por ele.
- Cada pessoa com `tipo: humano` e `papel: decide` codifica às cegas no seu ficheiro. Se codificares como mais um codificador, não abras os ficheiros dos outros.

## 7. Como criar um projecto novo

1. Pergunta ao investigador a **pergunta de investigação**, a **unidade de registo** (o que é uma linha) e a **unidade de caso**. Sem isto não se define o esquema.
2. `uniqda novo <pasta> --nome "…"`.
3. Edita `_projecto.md`: um campo por dimensão que a pergunta precisa de comparar. Poucos campos bem definidos valem mais que muitos. Marca como `obrigatorio` os que não podem faltar e como `codigo` os que servirão de filtro.
4. Escreve os livros de códigos com `Descrição` operacional. Mostra-os ao investigador **antes** de codificar.
5. Apaga `dados/exemplo.md` e cria as tabelas.
6. `uniqda validar` até 0 erros.
7. Regista no corpo de `_projecto.md` as decisões que mudam o sentido dos dados (critérios de inclusão, limites das fontes), para o projecto se explicar a quem o ler depois.

## 8. Alterar um projecto que já tem dados

- **Faz uma cópia `.bak_<data>_<motivo>` do ficheiro antes de o editar** (`_projecto.md`, livros e tabelas).
- **Renomear ou apagar um código** obriga a actualizar todas as tabelas que o usam. Pesquisa o código, altera-o em todas e valida. Para fundir dois códigos, substitui um pelo outro e remove o antigo do livro.
- **Mudar o `id` de um campo** não obriga a mexer nas tabelas (o cabeçalho continua a valer se `nome` ou `alias` o contiver). Mudar o `nome` obriga a manter o cabeçalho antigo em `alias`, ou a alterar os cabeçalhos.
- **Acrescentar um campo `obrigatorio`** invalida as tabelas existentes. Acrescenta a coluna primeiro e só depois marca o campo como obrigatório.
- Nunca ajustes um dado para o validador deixar de reclamar. Se o dado é verdadeiro e o esquema não o admite, o problema é do esquema: propõe a alteração ao investigador.

## 9. Armadilhas

- Um `_projecto.md` com YAML inválido (tabulações, dois pontos no texto sem aspas) não é lido. Mete o texto com `:` entre aspas.
- A pasta `dados` é relativa à do projecto. Com `dados: ../Outra` lês tabelas fora da pasta do projecto, sem as alterar.
- Ficheiros auxiliares na pasta dos dados (`*_sessao.md`, `*_notas.md`) são lidos como dados se tiverem as colunas obrigatórias. Usa `ficheiros:` com uma regex, ou prefixa-os com `_`.
- Datas sem ano legível (`séc. XIX`, `meados do século`) geram aviso e ficam fora do eixo temporal. Escreve o ano, mesmo aproximado (`c. 1890`), e usa um campo de estado ou de nota para a incerteza.
- A relação nomeia casos pelo identificador que têm no projecto (`SFQ`, não «Quiaense»). Entidades fora do projecto geram aviso e valem como externas.

## 10. Editor de projecto (para o investigador)

Na vista UniQDA, o separador **Definir projecto** edita o esquema (`_projecto.md`) e os livros de códigos, e o botão **Novo projecto** cria uma pasta a partir do modelo. O editor escreve nos mesmos ficheiros descritos acima e guarda a versão anterior em `<ficheiro>.bak_ultimo`. Mantém o corpo do ficheiro e os comentários do frontmatter, e valida o esquema antes de guardar. Não renomeia nem remove códigos que algum registo use: nesse caso altera primeiro as tabelas. Tu podes editar os mesmos ficheiros à mão; o editor lê-os de novo ao abrir.

## 10b. Vistas gráficas

A vista tem separadores que se geram do esquema, por papel de campo, e só aparecem se o projecto tiver os campos de que precisam:
- **Continuidade** (precisa de um campo `tempo` e de um `codigo`): mapa de calor código × período, um por caso, com as lacunas em branco.
- **Composição** (idem): barras por período, empilhadas pelos códigos de um campo.
- **Rede** (precisa de um campo `relacao`): setas entre casos.
- **Matriz** (precisa de um campo `codigo`): cruza dois campos, ou o caso com um campo. Com um codificador escolhido, conta também passagens que se sobrepõem.
- **Pesquisa, Quadro, Palavras e Memorandos**: análise das passagens; tudo se exporta para `_exportacoes/`.
- **Acordo** (dois ou mais codificadores): por passagem e por unidade. **Revisão**: propostas que o investigador ainda não decidiu.

Em cada uma escolhe-se o campo e o nível (principal é o código de topo, detalhado é o código próprio). Um clique numa célula, barra ou seta leva aos registos. Por isso, para um projecto ter bons gráficos: marca um campo `tempo`, usa livros de códigos com hierarquia (o nível principal agrupa pelo código de topo) e escreve as relações como `CASO:natureza`.

## 10c. O que o plugin ainda não faz

Não insere vistas em notas (blocos), não calcula indicadores de diversidade e não importa Word nem legendas. De um QDPX não importa imagens, som, vídeo nem áreas de PDF.

## 11. Exemplo mínimo

`_projecto.md`:

```yaml
---
uniqda: 1
nome: Entrevistas
dados: dados
campos:
  - {id: entrevistado, nome: Entrevistado, tipo: texto, papel: caso, obrigatorio: true}
  - {id: ur, nome: Unidade de registo, tipo: texto, papel: texto, obrigatorio: true}
  - {id: tema, nome: Tema, tipo: codigo, livro: temas, obrigatorio: true}
  - {id: fonte, nome: Fonte, tipo: ligacao, papel: fonte}
---
```

`_codigos/temas.md`:

```
| Código | Nome | Pai | Descrição |
|:--|:--|:--|:--|
| F | Formação | — | Relatos sobre como o músico aprendeu. |
| F1 | Aprendizagem na banda | F | Aprendizagem com o mestre da banda, sem escola formal. |
```

`dados/Entrevista_01.md`:

```
| Entrevistado | Unidade de registo | Tema | Fonte |
|:--|:--|:--|:--|
| Entrevista 01 | «Aprendi com o mestre, ao serão.» | F1 | [[Entrevista_01_transcricao]] |
```
