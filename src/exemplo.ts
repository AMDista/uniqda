// Projecto de exemplo, todo inventado: duas entrevistas curtas, dois livros de códigos, a codificação do
// investigador, a de uma segunda pessoa e um memorando. Serve para experimentar sem tocar em dados reais.

import { stringify } from "yaml";
import { ancoraDe } from "./codificacao";
import { novoMemo } from "./memorandos";
import { escreverPropostas, junta, LinhaProposta } from "./nucleo";

const ANA = `**Entrevistador:** Como entrou para a banda?

**Ana:** Entrei com nove anos, pela mão do meu avô. Ele tocava bombardino e levava-me aos ensaios. O mestre ensinava-nos o solfejo antes de nos dar o instrumento.

**Entrevistador:** E os ensaios, como eram?

**Ana:** Eram à noite, duas vezes por semana, na sede. No Inverno fazia frio, mas ninguém faltava. Depois do ensaio ficávamos a conversar, e isso também era a banda.

**Entrevistador:** Recorda alguma festa em especial?

**Ana:** A da padroeira. Tocávamos na procissão de manhã e no coreto à tarde. A aldeia parava para nos ouvir.
`;

const RUI = `**Entrevistador:** Que lembrança guarda do mestre?

**Rui:** Era severo. Mandava repetir até sair bem, e às vezes zangava-se. Hoje dou-lhe razão.

**Entrevistador:** Saiu da banda cedo?

**Rui:** Saí quando fui para a tropa. Quando voltei, já trabalhava longe e não havia horas para ensaiar. O meu irmão é que ficou.

**Entrevistador:** Tem saudades?

**Rui:** Tenho saudades das viagens. Íamos de camioneta tocar às festas das outras terras, e voltávamos de madrugada a cantar.
`;

export function projectoExemplo(pasta: string): { caminho: string; texto: string }[] {
	const textos: Record<string, string> = { Ana: ANA, Rui: RUI };
	const linhas = (l: [string, string, string, string, string][]): LinhaProposta[] =>
		l.map(([unidade, campo, codigo, citacao, motivo]) => {
			const i = textos[unidade].indexOf(citacao);
			return { unidade, campo, codigo, ...ancoraDe(textos[unidade], i, i + citacao.length), motivo };
		});
	const eu = linhas([
		["Ana", "tema", "A1", "Entrei com nove anos, pela mão do meu avô.", ""],
		["Ana", "tema", "A2", "O mestre ensinava-nos o solfejo antes de nos dar o instrumento.", "o solfejo vem antes do instrumento"],
		["Ana", "tema", "B1", "Eram à noite, duas vezes por semana, na sede.", ""],
		["Ana", "tema", "B2", "Depois do ensaio ficávamos a conversar, e isso também era a banda.", "a conversa faz parte da banda"],
		["Ana", "tema", "C", "Tocávamos na procissão de manhã e no coreto à tarde.", ""],
		["Ana", "tom", "N", "A aldeia parava para nos ouvir.", ""],
		["Rui", "tema", "A2", "Mandava repetir até sair bem, e às vezes zangava-se.", ""],
		["Rui", "tema", "B1", "Mandava repetir até sair bem, e às vezes zangava-se.", "repetição no ensaio"],
		["Rui", "tom", "N", "Tenho saudades das viagens.", ""],
	]);
	const marta = linhas([
		["Ana", "tema", "A1", "Entrei com nove anos, pela mão do meu avô. Ele tocava bombardino e levava-me aos ensaios.", ""],
		["Ana", "tema", "B1", "Eram à noite, duas vezes por semana, na sede.", ""],
		["Ana", "tema", "C", "A da padroeira. Tocávamos na procissão de manhã e no coreto à tarde.", ""],
		["Rui", "tema", "D", "Saí quando fui para a tropa.", ""],
		["Rui", "tema", "C", "Íamos de camioneta tocar às festas das outras terras", ""],
	]);
	const y = stringify(
		{
			uniqda: 1,
			nome: "Exemplo: a banda de Vale Fundo",
			descricao: "Projecto inventado para experimentar o UniQDA. Pode apagar-se sem receio.",
			tempo_resolucao: "decada",
			so_folhas: false,
			campos: [
				{ id: "caso", nome: "Pessoa", tipo: "texto", papel: "caso" },
				{ id: "data", nome: "Data", tipo: "data", papel: "tempo" },
				{ id: "tema", nome: "Tema", tipo: "codigo", livro: "tema", multiplo: true },
				{ id: "tom", nome: "Tom", tipo: "codigo", livro: "tom", multiplo: true },
				{ id: "passagem", nome: "Passagem", tipo: "texto", papel: "texto" },
			],
			documentos: ["Ana", "Rui"].map((id) => ({ nota: junta(pasta, `documentos/Entrevista ${id}.md`), id, caso: id })),
			codificadores: [
				{ id: "investigador", nome: "Investigador", tipo: "humano", papel: "final" },
				{ id: "marta", nome: "Marta", tipo: "humano", papel: "decide" },
			],
		},
		{ lineWidth: 0 },
	);
	const memo = novoMemo({ a: "codigo", livro: "tema", codigo: "B2", nome: "Convívio" }, "2026-12-26");
	const poe = (c: string, texto: string) => ({ caminho: junta(pasta, c), texto });
	return [
		poe("documentos/Entrevista Ana.md", `---\ndata: 1962\n---\n${ANA}`),
		poe("documentos/Entrevista Rui.md", `---\ndata: 1975\n---\n${RUI}`),
		poe("_codigos/tema.md", "# Tema\n\n| Código | Nome | Pai | Descrição |\n|:--|:--|:--|:--|\n| A | Aprendizagem | — | Como se entra na banda e se aprende. |\n| A1 | Entrada e família | A | Quem trouxe a pessoa e com que idade. |\n| A2 | Ensino do mestre | A | Solfejo, repetição, disciplina. |\n| B | Vida da banda | — | O que se faz fora das actuações. |\n| B1 | Ensaio | B | Horários, lugar, modo de ensaiar. Exclui a conversa depois do ensaio. |\n| B2 | Convívio | B | O que se vive em conjunto para lá da música. |\n| C | Festas e actuações | — | Procissão, coreto, saídas a outras terras. |\n| D | Saída | — | Motivos para deixar a banda. |\n"),
		poe("_codigos/tom.md", "# Tom\n\n| Código | Nome | Pai | Descrição |\n|:--|:--|:--|:--|\n| N | Nostalgia | — | A pessoa fala do passado com saudade ou orgulho. |\n| Q | Queixa | — | A pessoa lamenta ou critica. |\n"),
		poe("_codificadores/investigador.md", escreverPropostas({ codificador: "investigador", nome: "Investigador" }, eu)),
		poe("_codificadores/marta.md", escreverPropostas({ codificador: "marta", nome: "Marta" }, marta)),
		poe(`_memorandos/${memo.nome}.md`, `${memo.texto.trimEnd()}\n\nA Ana diz que a conversa «também era a banda». Ver se o Rui diz o mesmo das viagens.\n`),
		poe("_projecto.md", `---\n${y}---\n\n# Exemplo: a banda de Vale Fundo\n\nPessoas, terra e falas são inventadas.\n`),
	];
}
