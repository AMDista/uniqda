// Projecto fictício com o que costuma partir numa troca: emojis, <>&", CRLF, barras, códigos iguais em livros
// diferentes, nomes repetidos, código no documento inteiro, passagem repetida e os quatro tipos de memorando.
// Uso: node validation/qdpx/projecto_dificil.mjs <vault>   (cria D/ e Notas/)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const raiz = process.argv[2];
for (const d of ["D/_codigos", "D/_codificadores", "D/_memorandos", "Notas"]) mkdirSync(join(raiz, d), { recursive: true });
const w = (f, t) => writeFileSync(join(raiz, f), t);
const A = 'Olá 😀 mundo & "aspas" <b>x</b>.\r\nSegunda 🎺 linha | com barra.\r\n\r\n  Fim   com espaços.  \r\n';
const B = "---não é frontmatter\nTexto simples da Ana.\n";
w("Notas/a.md", "---\nano: 1950\nlocal: Vila & Termo\n---\n" + A);
w("Notas/b.md", "---\nano: 1960\n---\n" + B);
w("D/_projecto.md", `---
uniqda: 1
nome: "Difícil & <raro>"
descricao: "Tudo & mais"
so_folhas: false
campos:
  - {id: quem, nome: Quem, tipo: texto, papel: caso}
  - {id: ano, nome: Ano, tipo: data, papel: tempo}
  - {id: local, nome: Local, tipo: texto}
  - {id: t, nome: Tema, tipo: codigo, livro: t, multiplo: true}
  - {id: f, nome: Figura, tipo: codigo, livro: f, multiplo: true}
documentos:
  - {nota: Notas/a.md, id: doc a, caso: Ana & Rui}
  - {nota: Notas/b.md, id: b, caso: Ana & Rui}
codificadores:
  - {id: eu, nome: Eu, tipo: humano, papel: final}
  - {id: m, nome: Máquina, tipo: modelo, papel: decide}
---
`);
w("D/_codigos/t.md", `| Código | Nome | Pai | Descrição | Cor |
|:--|:--|:--|:--|:--|
| A | Ofício | — | Inclui <isto> & "aquilo" \\| barra | #ff0000 |
| A1 | Ensaio | A | x | — |
| A:Outros | Outros | A | — | — |
| B | Lazer | — | — | — |
| B:Outros | Outros | B | — | — |
| musica | A música | — | nome com artigo | — |
`);
w("D/_codigos/f.md", "| Código | Nome |\n|:--|:--|\n| A | Ofício |\n| X | Mestre |\n");
const cab = "| Unidade | Campo | Código | Citação | Motivo | Início | Fim | Estado |\n|:--|:--|:--|:--|:--|:--|:--|:--|\n";
const T = A.replace(/\r\n/g, "\n");
const l = (u, tx, c, k, s, m = "—", e = "—") => {
	const i = tx.indexOf(s);
	if (i < 0) throw new Error(s);
	return `| ${u} | ${c} | ${k} | ${s.replace(/\s+/g, " ").replace(/\|/g, "\\|")} | ${m} | ${i} | ${i + s.length} | ${e} |\n`;
};
w("D/_codificadores/eu.md", cab + l("doc a", T, "t", "A", '😀 mundo & "aspas" <b>x</b>', "motivo & <x>", "por confirmar") + l("doc a", T, "t", "A1", "linha | com barra.") + l("doc a", T, "t", "B:Outros", "Fim   com espaços.") + l("doc a", T, "t", "A:Outros", "🎺", "m [nota]") + l("doc a", T, "f", "A", "Segunda 🎺 linha") + "| b | t | musica | — | tudo | — | — | — |\n" + l("b", B, "f", "X", "simples"));
w("D/_codificadores/m.md", cab + l("b", B, "t", "A", "simples", "um") + l("b", B, "t", "A", "simples", "dois"));
const memo = (n, meta, t) => w(`D/_memorandos/${n}.md`, `---\ntipo: memorando\n${meta}\ndata: 2026-12-01\n---\n${t}\n`);
memo("c", "ligado_a: codigo\nlivro: t\ncodigo: A1", "# Código A1\n\nSobre o <ensaio> & tal 😀.");
memo("d", "ligado_a: documento\nunidade: doc a", "# Documento a\n\nTexto.");
memo("p", "ligado_a: passagem\nunidade: doc a\ncitacao: Segunda 🎺 linha", "# Passagem\n\nOutra.");
memo("g", "ligado_a: projecto", "# Geral\n\nMais.");
