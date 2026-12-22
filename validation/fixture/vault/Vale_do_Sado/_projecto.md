---
uniqda: 1
nome: Vale do Sado (fictício)
descricao: Projecto com dados inventados para validar tecnicamente o UniQDA.
dados: dados
tempo_resolucao: decada
campos:
  - {id: caso, nome: Caso, tipo: texto, papel: caso, obrigatorio: true}
  - {id: data, nome: Data, tipo: data, papel: tempo}
  - {id: tema, nome: Tema, tipo: codigo, livro: temas, colunas: [Tema, Subtema], obrigatorio: true}
  - {id: meio, nome: Meio, tipo: codigo, livro: meios, multiplo: true}
  - {id: peso, nome: Peso, tipo: numero, papel: peso}
  - {id: rel, nome: Relação, tipo: relacao}
  - {id: nota, nome: Nota, tipo: texto}
  - {id: fonte, nome: Fonte, tipo: ligacao, papel: fonte}
---

# Vale do Sado (projecto fictício)

Este projecto não tem dados reais. Existe para a validação técnica do UniQDA: cada linha foi
desenhada para exercitar uma regra do esquema (hierarquia em colunas, códigos múltiplos, pesos e
datas irregulares, relações simples, múltiplas, externas e reflexivas, pipes escapados, ligações com
rótulo).

Os valores esperados das contagens, continuidade, composição, rede e matriz estão calculados por
duas vias independentes do código do plugin: um oráculo em Python e uma folha de cálculo do
LibreOffice, em `validation/oraculo/`. O script `validation/comparar.mjs` confronta ambos com a
saída do UniQDA.
