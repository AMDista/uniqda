// Linha de comandos do UniQDA, para agentes e para o terminal:
//   uniqda validar <pasta-do-projecto> [--json] [--raiz <vault>]
//   uniqda novo <pasta-do-projecto> --nome "Nome do projecto" [--raiz <vault>]
// A pasta do projecto é relativa à raiz do vault (a primeira pasta ascendente com `.obsidian`).

import { promises as fsp, existsSync } from "fs";
import * as path from "path";
import { carregarProjeto, Ficheiros, resumo } from "./nucleo";
import { MODELO_CODIGOS, MODELO_DADOS, MODELO_PROJECTO } from "./modelos";

function acharRaiz(inicio: string): string {
	let d = path.resolve(inicio);
	for (;;) {
		if (existsSync(path.join(d, ".obsidian"))) return d;
		const p = path.dirname(d);
		if (p === d) return path.resolve(inicio);
		d = p;
	}
}

function discoFicheiros(raiz: string): Ficheiros {
	const abs = (c: string) => path.join(raiz, c);
	return {
		async ler(c) {
			try {
				return await fsp.readFile(abs(c), "utf8");
			} catch {
				return null;
			}
		},
		async listar(pasta, recursivo) {
			const out: string[] = [];
			const anda = async (rel: string) => {
				let ents;
				try {
					ents = await fsp.readdir(abs(rel), { withFileTypes: true });
				} catch {
					return;
				}
				for (const e of ents) {
					const r = rel ? `${rel}/${e.name}` : e.name;
					if (e.isDirectory()) {
						if (recursivo) await anda(r);
					} else if (e.name.toLowerCase().endsWith(".md")) out.push(r);
				}
			};
			await anda(pasta);
			return out;
		},
	};
}

function opcao(args: string[], nome: string): string | undefined {
	const i = args.indexOf(nome);
	return i >= 0 ? args[i + 1] : undefined;
}

async function main(): Promise<number> {
	const [cmd, ...args] = process.argv.slice(2);
	const raizArg = opcao(args, "--raiz");
	const posicionais = args.filter((a, i) => !a.startsWith("--") && !["--raiz", "--nome"].includes(args[i - 1] ?? ""));
	const alvo = posicionais[0];
	if (!cmd || !alvo || !["validar", "novo"].includes(cmd)) {
		console.error('Uso:\n  uniqda validar <pasta-do-projecto> [--json] [--raiz <vault>]\n  uniqda novo <pasta-do-projecto> --nome "Nome" [--raiz <vault>]');
		return 2;
	}
	const abs = path.resolve(alvo);
	const raiz = raizArg ? path.resolve(raizArg) : acharRaiz(existsSync(abs) ? abs : path.dirname(abs));
	const rel = path.isAbsolute(alvo) ? path.relative(raiz, alvo) : alvo.replace(/^\.\//, "");

	if (cmd === "novo") {
		const nome = opcao(args, "--nome") ?? path.basename(rel);
		const dir = path.join(raiz, rel);
		if (existsSync(path.join(dir, "_projecto.md"))) {
			console.error(`Já existe ${rel}/_projecto.md; não foi alterado.`);
			return 1;
		}
		await fsp.mkdir(path.join(dir, "_codigos"), { recursive: true });
		await fsp.mkdir(path.join(dir, "dados"), { recursive: true });
		await fsp.writeFile(path.join(dir, "_projecto.md"), MODELO_PROJECTO(nome));
		await fsp.writeFile(path.join(dir, "_codigos", "temas.md"), MODELO_CODIGOS);
		await fsp.writeFile(path.join(dir, "dados", "exemplo.md"), MODELO_DADOS);
		console.log(`Projecto criado em ${rel}. Edita _projecto.md e _codigos/, apaga dados/exemplo.md e corre: uniqda validar ${rel}`);
		return 0;
	}

	const proj = await carregarProjeto(discoFicheiros(raiz), rel);
	const erros = proj.problemas.filter((p) => p.gravidade === "erro");
	if (args.includes("--json")) {
		console.log(JSON.stringify({ resumo: resumo(proj), erros: erros.length, avisos: proj.problemas.length - erros.length, problemas: proj.problemas }, null, 2));
	} else {
		console.log(resumo(proj));
		const LIM = 60;
		const lista = [...erros, ...proj.problemas.filter((p) => p.gravidade === "aviso")];
		for (const p of lista.slice(0, LIM)) console.log(`${p.gravidade.toUpperCase()}  ${p.ficheiro}${p.linha ? ":" + p.linha : ""}${p.campo ? " [" + p.campo + "]" : ""}  ${p.mensagem}`);
		if (lista.length > LIM) console.log(`… e mais ${lista.length - LIM} (usa --json para a lista completa)`);
	}
	return erros.length ? 1 : 0;
}

main().then((c) => process.exit(c));
