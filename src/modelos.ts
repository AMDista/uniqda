// Modelos de ficheiros que o comando `uniqda novo` cria. Servem também de exemplo para os agentes.

export const MODELO_PROJECTO = (nome: string): string => `---
uniqda: 1
nome: ${nome}
descricao: Descrever aqui o objecto, o corpus e a pergunta do projecto.
dados: dados
tempo_resolucao: decada
so_folhas: false
campos:
  - id: documento
    nome: Documento
    tipo: texto
    papel: caso
    obrigatorio: true
  - id: data
    nome: Data
    tipo: data
    papel: tempo
  - id: tema
    nome: Tema
    tipo: codigo
    livro: temas
    obrigatorio: true
  - id: excerto
    nome: Excerto
    tipo: texto
    papel: texto
    obrigatorio: true
  - id: fonte
    nome: Fonte
    tipo: ligacao
    papel: fonte
---

# ${nome}

Este ficheiro define o projecto. As regras de escrita estão em \`AGENTES.md\`, na pasta do plugin UniQDA.
`;

export const MODELO_CODIGOS = `# Livro de códigos: temas

| Código | Nome | Pai | Descrição |
|:--|:--|:--|:--|
| A | Tema A | — | Definição operacional de A: o que entra e o que não entra. |
| A1 | Subtema A1 | A | Definição operacional de A1. |
| B | Tema B | — | Definição operacional de B. |
`;

export const MODELO_DADOS = `| Documento | Data | Tema | Excerto | Fonte |
|:--|:--|:--|:--|:--|
| exemplo | 1950 | A1 | Trecho citado, tal como está na fonte. | [[nota-da-fonte]] |
`;

/** Projecto que codifica notas do vault (transcrições, diários, artigos). */
export const MODELO_PROJECTO_DOCS = (nome: string): string => `---
uniqda: 1
nome: ${JSON.stringify(nome)}
descricao: Descrever aqui o objecto, o corpus e a pergunta do projecto.
tempo_resolucao: ano
so_folhas: false
campos:
  - {id: caso, nome: Caso, tipo: texto, papel: caso}
  - {id: data, nome: Data, tipo: data, papel: tempo}
  - {id: codigo, nome: Código, tipo: codigo, livro: codigos, multiplo: true}
  - {id: passagem, nome: Passagem, tipo: texto, papel: texto}
documentos: []
codificadores:
  - {id: investigador, nome: Investigador, tipo: humano, papel: final}
---

# ${nome}

As notas a codificar estão em \`documentos\`. O UniQDA nunca as altera: as passagens codificadas ficam em \`_codificadores/investigador.md\` e os códigos em \`_codigos/codigos.md\`.
`;
