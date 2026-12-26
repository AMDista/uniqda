# Relatório de validação técnica do UniQDA

Data: 22 de dezembro de 2026.
Versão avaliada: 0.1.0 (repositório `uniqda`).

## 1. Objectivo e princípio

O UniQDA é um complemento do Obsidian para análise qualitativa por projectos: lê um esquema
(`_projecto.md`), livros de códigos e tabelas Markdown de registos, valida-os e calcula vistas de
contagens, continuidade, composição, rede e matriz. A validação descrita aqui responde a uma
pergunta restrita: **os números que o plugin mostra são os que decorrem das regras declaradas no
esquema, e a mesma codificação dá o mesmo resultado num QDA consagrado?**

O princípio seguido é o de qualquer validação de software de análise: uma entrada conhecida, uma
saída esperada obtida por uma via independente do código em teste, e um script que compara as duas
e falha quando divergem. Nenhum resultado deste relatório depende de inspecção visual da interface
nem de juízo do autor.

## 2. Camada 1 — dados fictícios e dois oráculos independentes

### 2.1 Material

Projecto `validation/fixture/vault/Vale_do_Sado`, inteiramente inventado, com 16 registos, 3 casos
(Aldeia Nova, Bairro Velho, Costa Prata) e 2 livros de códigos (Temas, com três níveis; Meios).
Cada linha foi desenhada para exercitar uma regra:

| Regra | Onde é exercitada |
|:--|:--|
| Hierarquia em duas colunas (`Tema`, `Subtema`), vale a última preenchida | quase todas as linhas |
| Contagem em ascendentes sem duplicar o pai | códigos `T1a`→`T1`→`T`; meios `M1; M2`→`M` uma só vez |
| Códigos múltiplos separados por `;` | coluna `Meio` |
| Peso vazio (=1), decimal (`2,5`), inteiro | linhas 3, 5, 12 |
| Datas com intervalo entre anos, aproximada (`c. 1887`), ilegível (`séc. XIX`) e `s.d.` | linhas 4, 5, 11, 3 |
| Relações simples, múltiplas, externa ao projecto e reflexiva (ignorada) | linhas 1, 4, 10, 13, 7 e 16 |
| Pipe escapado (`\|`) e ligação com rótulo (`[[...\|...]]`) | linhas 13 e 4 |
| Código entre realces (`` `T1` ``) | linha 15 |
| Tabela auxiliar no mesmo ficheiro que não é lida como registos | `Costa_Prata.md`, segunda tabela |

### 2.2 Oráculo A — implementação independente em Python

`validation/oraculo/oraculo.py` (biblioteca padrão e PyYAML) relê o esquema, os livros e as
tabelas e implementa de novo a hierarquia, o corte em colunas, os códigos múltiplos, o período por
década, a contagem com ascendentes, as contagens por caso, a continuidade, a composição, a rede e a
matriz. Não importa nada de `src/` nem de `scripts/`. Produz 204 valores esperados
(`oraculo/esperado.json`) e três tabelas normalizadas em CSV, mais o `registos.json` usado pelos
QDA externos.

### 2.3 Oráculo B — folha de cálculo do LibreOffice

`validation/oraculo/construir_calc.py` gera `oraculo.xlsx` com 159 fórmulas visíveis (`SUMIFS`,
`COUNTIFS`, `MAX`, `SUMPRODUCT`, `COUNTA`) sobre as tabelas normalizadas. A folha «Resultados»
tem, por linha, a chave, a fórmula e a própria fórmula em texto. O LibreOffice 26.8 recalcula a
folha por UNO (`recalcular_uno.py`) e os valores são lidos para `calculado.json`. Nenhum valor da
coluna de resultados está escrito à mão.

### 2.4 Confronto com o UniQDA

`validation/comparar.mjs` chama as funções reais do plugin (`nucleo.ts` e `vistas.ts`, as mesmas
que o Obsidian carrega), achata a saída no espaço de chaves dos oráculos e compara com tolerância
de 1e-9. Confirma também:

- a CLI (`scripts/uniqda.cjs validar`) devolve 0 erros e 2 avisos;
- os dois avisos são os esperados (data sem ano legível em «séc. XIX»; relação para «Fora do Vale»,
  que não é caso do projecto);
- a tabela auxiliar de `Costa_Prata.md` não é contada como tabela de registos (3 tabelas em 3
  ficheiros, 16 registos).

### 2.5 Resultado

| Confronto | Chaves comparadas | Iguais | Diferenças |
|:--|--:|--:|--:|
| UniQDA × oráculo Python | 204 | 204 | 0 |
| UniQDA × folha de cálculo (LibreOffice) | 159 | 159 | 0 |
| Avisos esperados encontrados | 2 | 2 | 0 |

Por categoria (oráculo Python): resumo 7/7, contagens 28/28, por caso × código 22/22, por raiz
9/9, continuidade 37/37, composição 33/33, rede 26/26, matriz 42/42.

Âncoras conferidas à mão: peso total 36.5; Tema principal T = 33.5 e E = 3; Aldeia Nova com total
16.5 e 1 de peso sem data; Meio pai M = 25.5 contra a soma dos filhos M1+M2+M3 = 33 (prova de que
um registo com dois meios não duplica o pai); 7 arestas de rede com 13 de peso emitido igual ao
recebido; máximo da matriz principal 16.5.

## 3. Camada 2 — o mesmo corpus e os mesmos códigos em QDA externos

A camada 2 responde à segunda pergunta: a mesma codificação, contada por software consagrado,
dá o mesmo? O corpus e o livro de códigos são os mesmos da camada 1; a única coisa que muda é o
programa que conta. Os pesos, as datas, a continuidade, a rede e a matriz não têm equivalente nos
QDA externos e ficam cobertos pela camada 1.

### 3.1 Taguette 1.5.3 (servidor local, API HTTP)

`validation/taguette/taguette_validar.py` arranca uma instância do Taguette 1.5.3 com base SQLite
nova e cria, através da API HTTP do próprio Taguette (os mesmos pedidos da interface): o projecto,
um documento HTML por caso (um parágrafo por registo) e uma etiqueta por código com a descrição do
livro. Marca cada parágrafo com o código de tema e com os códigos de meio do registo, usando os
desvios em bytes UTF-8 que o Taguette espera (regra documentada em `taguette/extract.py`).

Resultado: 3 documentos, 11 etiquetas, 32 marcações. O CSV exportado pelo Taguette
(`taguette/taguette_highlights.csv`) foi comparado, por etiqueta × documento, com as linhas
próprias e os totais de raiz do UniQDA: **31 valores esperados, 31 iguais, 0 diferenças** (22 de
detalhe e 9 de raiz). As etiquetas do Taguette são planas; a soma para o código-pai foi feita no
script de comparação, contando uma vez cada segmento (documento, texto) — a mesma regra do UniQDA
para um registo com dois códigos do mesmo ramo. Foi esta dedução que fez aparecer, em primeiro
lugar, uma diferença falsa (7 contra 5 em `M` em Aldeia Nova): o QDA não tem hierarquia para somar,
e somar as folhas sem deduplicar duplica o pai.

### 3.2 QDPX (standard REFI-QDA) e validação contra o XSD

`validation/qdpx/gerar_qdpx.py` converte o projecto fictício num `.qdpx` (ZIP com `project.qde` e
`sources/`): 11 códigos em 2 categorias (Temas, Meios) com a hierarquia dos livros, 3 casos, 3
fontes de texto e 32 selecções codificadas (`PlainTextSelection` + `Coding` + `CodeRef`). O
`project.qde` é validado contra o XSD **Project v1.0** do REFI-QDA
(`qdpx/schema/Project.xsd`, cópia do esquema publicado em schema.qdasoftware.org):

- **primeira versão**: inválida — faltava `isCodable` em cada `Code` e a ordem/obrigatoriedade dos
  elementos não respeitava a sequência (`Variables` depois de `Sources`, `Notes` vazio);
- **versão actual**: `XSD Project.xsd (REFI-QDA Project v1.0): project.qde válido`.

### 3.3 QualCoder 4.0 (importador REFI-QDA headless)

`validation/qualcoder/importar_qdpx.py` corre o importador REFI-QDA do próprio QualCoder 4.0
(`qualcoder/refi.py`, classe `RefiImport`) em modo headless: QApplication com plataforma
`offscreen`, um projecto `.qda` vazio com o esquema do QualCoder, e um objecto inerte no lugar das
caixas de diálogo. O XML é interpretado pelo código do QualCoder, não por um parser reescrito.

Resultado no SQLite do projecto importado: **3 fontes, 3 casos, 11 códigos, 2 categorias, 32
codificações**; os 16 excertos codificados (texto extraído pelos desvios registados) coincidem
exactamente com as notas dos registos; e a comparação por código × caso (detalhe e raiz, com a
mesma deduplicação de segmento no pai) dá **31 valores esperados, 31 iguais, 0 diferenças**.

O QualCoder foi usado no sentido UniQDA → QDPX → QualCoder; o UniQDA ainda não importa QDPX. A
interface gráfica do QualCoder não foi exercitada (o importador é o mesmo nos dois casos).

### 3.4 Resultado da camada 2

| Confronto | Valores comparados | Iguais | Diferenças |
|:--|--:|--:|--:|
| UniQDA × Taguette (CSV exportado) | 31 | 31 | 0 |
| UniQDA × QualCoder (QDPX importado) | 31 | 31 | 0 |
| `project.qde` × XSD REFI-QDA Project v1.0 | 1 | 1 | 0 |

Reprodução: `npm install && npm run build && npm run validacao`, depois
`bash validation/tools/instalar_ferramentas.sh && npm run validacao:qda` (requisitos em
`validation/README.md`).

## 4. Camada 3 — robustez, idempotência e escala

`validation/robustez/executar.mjs` exercita o núcleo contra situações que uma base de dados real
encontra, sem depender da interface:

- **Entradas inválidas (21 casos):** YAML inválido, frontmatter em falta, `nome` em falta, ids
  inválidos ou repetidos, tipos e papéis desconhecidos, campo `codigo` sem livro, `enum` sem
  valores, papel `tempo` num campo de texto, dois campos `caso`, livro sem coluna `Código`, códigos
  repetidos, pai inexistente, ciclo de pais, livro em falta, linha com células a mais, código e
  enum inválidos, peso não numérico, relação mal formada, obrigatório vazio, data ilegível e
  relação externa como avisos, coluna desconhecida como aviso, `_` ignorado, regex de ficheiros,
  `dados: ../Outra`. Todos passam com a mensagem esperada.
- **Ficheiros reais (4 casos):** CRLF, BOM UTF-8 em `_projecto.md`, livros e tabelas, cabeçalhos
  com acentos e leitura recursiva. O BOM era um defeito real — o `_projecto.md` com BOM dava «não
  tem frontmatter» e a tabela com BOM não era reconhecida. Foi corrigido no núcleo (`semBom`, usado
  em `extrairFrontmatter`, `lerTabelasMd` e `escreverProjecto`) e tem teste de regressão em
  `test/run.mjs`.
- **Leitura sem escrita:** SHA-256 dos 7 ficheiros do projecto fictício, antes e depois de carregar
  o projecto, calcular as cinco vistas e correr a CLI: os 7 hashes mantêm-se.
- **Idempotência do editor:** `lerProjectoForm` → `escreverProjecto` → ler → escrever dá o mesmo
  texto no segundo ciclo, conserva o comentário do frontmatter e o corpo, e os registos recarregados
  são iguais; `substituirTabelaLivro` sobre um livro relido devolve os mesmos códigos, sem problemas
  e com o texto antes e depois da tabela intacto.
- **Escala:** 6 000 registos (4 casos × 1 500), 4 tabelas sintéticas geradas no teste: 0 erros,
  peso total 23 980; validação pela CLI em 0,28 s; carregar e calcular continuidade, composição,
  rede e matriz em 0,13 s.

| Verificação | Resultado |
|:--|--:|
| Entradas inválidas | 21/21 |
| Ficheiros reais (BOM, CRLF, acentos, recursivo) | 4/4 |
| Hashes de leitura (7 ficheiros) | 7/7 iguais |
| Idempotência (esquema e livro) | 2/2 |
| Escala 6 000 registos | 0 erros, 0,28 s CLI |

## 5. Camada 4 — regressão nos dados reais da tese

`validation/dados_reais/regressao_reais.py` corre a CLI deste repositório sobre os três projectos
reais do Vault. Nada do conteúdo dos registos é copiado para o repositório: o JSON guardado tem
contagens, avisos por campo (sem mensagens) e os números publicados usados na conferência.

| Projecto | Registos | Peso | Casos | Erros | Avisos |
|:--|--:|--:|--:|--:|--:|
| `UniQDA_actividades` | 1 325 | 1 617 | 14 | 0 | 5 |
| `UniQDA_entrevistas` | 309 | 309 | 2 | 0 | 0 |
| `UniQDA_libretos` | 168 | 168 | 5 | 0 | 0 |

Confronto com os números publicados (macros de `cap4_dados.tex` e Anexo J):

- entrevistas: 309 = `\dnumEntrevUnidades` (e total do Anexo H);
- libretos: 168 unidades, 5 obras (Anexo J e §5.);
- actividades: 14 casos = `\dtotalCasas`; as tabelas principais dos 14 ficheiros dão 1 325 linhas e
  535 linhas da tabela INS (Tipo INS, Descrição), que somam exatamente `\dtotalLinhas` = 1 860;
  o peso do projecto é 1 617 e 1 617 + 535 = `\dtotalOcorr` = 2 152. O projecto `UniQDA_actividades`
  valida as tabelas principais (regime, figura, tipo); a tabela INS tem outro esquema e fica fora,
  por isso os totais publicados entram na conferência líquidos de `\dnumINS`;
- os 5 avisos das actividades são os previstos: 1 data sem ano (`25–26 Jul. (s.d.)`) e 4 relações
  que nomeiam entidades externas ao projecto.

Resultado: **18 verificações, 18 conformes**, 0 divergências.

## 6. Camada 5 — sobreposição e acordo por passagem

A matriz de sobreposição foi confrontada com um oráculo em Python e com a classe de co-ocorrência do QualCoder 4.0,
em três conjuntos reais (488, 1 305 e 1 338 passagens): 0 diferenças. O acordo por passagem foi confrontado com um
oráculo em Python que conta por conjuntos de caracteres: 0 diferenças em 90 comparações dos libretos e 27 das
entrevistas. Scripts em `validation/analise/`.

## 7. Camada 6 — troca de projectos (REFI-QDA)

`npm run validacao:troca` exporta cada projecto para QDPX, volta a importá-lo e compara os dois: códigos
(identificador, nome, pai e descrição), passagens (pessoa, documento, posição, código, motivo e estado),
memorandos, textos e casos. Depois repete com o QualCoder 4.0 pelo meio, usando o importador e o exportador dele.

| Projecto | Documentos | Códigos | Passagens | Memorandos | Diferenças, directo | Diferenças, pelo QualCoder |
|:--|--:|--:|--:|--:|--:|--:|
| Fictício com casos difíceis | 2 | 8 | 8 | 4 | 0 | 0 |
| Projecto de exemplo | 2 | 10 | 14 | 1 | 0 | 0 |
| Entrevistas (cópia) | 2 | 126 | 488 | 0 | 0 | 0 |
| Libretos (cópia) | 5 | 67 | 5 141 | 0 | 0 | 0 |

Todos os QDPX e QDC são válidos contra os esquemas Project v1.0 e Codebook v1.0. A passagem pelo QualCoder
mostrou duas perdas que a ida e volta directa não mostrava, corrigidas na exportação: a segunda codificação da
mesma pessoa com o mesmo código na mesma passagem, e a ligação entre casos e documentos.

O que a comparação não abrange, porque não segue no ficheiro: resumos do Quadro, recusas, data e modelo de cada
sugestão, regras dos campos e, nos projectos de tabelas, os outros campos de cada unidade. O QualCoder altera as
cores e desliga os memorandos dos códigos (o texto deles conserva-se).

## 8. Ensaio no Obsidian

`npm run test:obsidian` abre o Obsidian instalado com perfil e vault temporários, sem janela, e percorre as vistas,
codifica, anula, exporta, importa e abre a ajuda e as definições, com escrita real no disco. Passou no Obsidian
1.15.1 (Linux).

## 9. Âmbito não coberto

1. **Outros programas** — a troca só foi provada com o QualCoder 4.0. Não houve ensaio com o NVivo, o MAXQDA nem
   o ATLAS.ti; do lado deles, a garantia é a validade contra o esquema.
2. **Sugestões por modelo** — verifica-se que a citação está no texto e que o código existe, e não se a sugestão é
   acertada. Os modelos não respondem sempre o mesmo.
3. **Sistema operativo** — a validação correu em Linux (Omarchy, Node 26, LibreOffice 26.8,
   Taguette 1.5.3, QualCoder 4.0); não houve ensaio em Windows nem macOS, onde mudam as
   convenções de fim de linha e o BOM (ambos cobertos por testes).
