// Leitura de protocolos e sugestão de códigos por um modelo, através dos programas de linha de comandos do
// investigador (`agy` para o Gemini, `claude` para o Opus). Só funciona no computador.

export interface Modelo {
	id: "gemini" | "opus";
	nome: string;
	comando: string;
	modelo: string;
}

export const MODELOS: Modelo[] = [
	{ id: "gemini", nome: "Gemini", comando: "agy", modelo: "gemini-4-carbon-low" },
	{ id: "opus", nome: "Claude Opus", comando: "claude", modelo: "opus" },
];

/** O Linux não aceita um argumento maior do que 128 KiB, e o `agy` recebe o pedido como argumento. */
const LIMITE_ARG = 120_000;

/** Corre o modelo sem ferramentas nem sessão guardada e devolve o que ele escreveu. */
export function correrModelo(m: Modelo, pedido: string, esquema: object, sinal?: AbortSignal): Promise<string> {
	/* eslint-disable @typescript-eslint/no-var-requires */
	const { spawn } = require("child_process") as typeof import("child_process");
	const os = require("os") as typeof import("os");
	const path = require("path") as typeof import("path");
	const casa = os.homedir();
	// aberto pelo menu, o Obsidian não herda o PATH do terminal
	const PATH = [process.env.PATH ?? "", path.join(casa, ".local/bin"), path.join(casa, ".local/state/omarchy/agent-accounts/bin"), "/usr/local/bin", "/opt/homebrew/bin"].join(path.delimiter);
	const esq = JSON.stringify(esquema);
	const porArg = m.comando === "agy";
	if (porArg && Buffer.byteLength(pedido) > LIMITE_ARG) return Promise.reject(new Error(`o texto é grande demais para o ${m.nome} por esta via; escolhe uma parte mais pequena`));
	const args = porArg
		? ["-p", pedido, "--output-format", "json", "--json-schema", esq, "--model", m.modelo, "--mode", "plan"]
		: ["-p", "--output-format", "json", "--json-schema", esq, "--model", m.modelo, "--tools", "", "--no-session-persistence"];
	return new Promise((sim, nao) => {
		const p = spawn(m.comando, args, { cwd: os.tmpdir(), env: { ...process.env, PATH }, stdio: ["pipe", "pipe", "pipe"] });
		let [out, err] = ["", ""];
		const t = setTimeout(() => {
			p.kill();
			nao(new Error(`o ${m.nome} não respondeu em dez minutos`));
		}, 600_000);
		sinal?.addEventListener("abort", () => {
			p.kill();
			nao(new Error("cancelado"));
		});
		p.stdout.setEncoding("utf8").on("data", (x: string) => (out += x));
		p.stderr.setEncoding("utf8").on("data", (x: string) => (err += x));
		p.on("error", (e: NodeJS.ErrnoException) => {
			clearTimeout(t);
			nao(new Error(e.code === "ENOENT" ? `não encontrei o programa «${m.comando}» neste computador` : e.message));
		});
		p.on("close", (c) => {
			clearTimeout(t);
			if (c === 0 && out.trim()) sim(out);
			else nao(new Error(`o ${m.nome} terminou sem resposta${(err || out).trim() ? `: ${(err || out).trim().slice(0, 300)}` : ""}`));
		});
		p.stdin.on("error", () => undefined);
		p.stdin.end(porArg ? "" : pedido);
	});
}
