// Modelos de ficheiros que o comando `uniqda novo` cria. Servem também de exemplo para os agentes.

export const MODELO_PROJECTO = (nome: string): string => `---
uniqda: 1
nome: ${nome}
descricao: Descrever aqui o objecto, o corpus e a pergunta do projecto.
dados: dados
tempo_resolucao: decada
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
