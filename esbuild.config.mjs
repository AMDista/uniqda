import esbuild from "esbuild";
import process from "process";
import builtins from "builtin-modules";

const banner = `/*
Este ficheiro é gerado automaticamente pelo esbuild a partir de src/.
Não editar à mão: as alterações serão perdidas no próximo build.
Inclui yaml (ISC) e fflate (MIT): ver LICENCAS-TERCEIROS.md no repositório.
*/
`;

const prod = process.argv[2] === "production";

// Plugin do Obsidian
const plugin = await esbuild.context({
	banner: { js: banner },
	entryPoints: ["src/main.ts"],
	loader: { ".md": "text" },
	bundle: true,
	external: ["obsidian", "electron", "@codemirror/*", "@lezer/*", ...builtins],
	format: "cjs",
	target: "es2018",
	logLevel: "info",
	sourcemap: prod ? false : "inline",
	treeShaking: true,
	outfile: "main.js",
	minify: prod,
});

// Linha de comandos para agentes: validar e criar projectos, sem Obsidian
const cli = await esbuild.context({
	banner: { js: "// Gerado a partir de src/cli.ts. Não editar à mão." },
	entryPoints: ["src/cli.ts"],
	bundle: true,
	platform: "node",
	format: "cjs",
	target: "node18",
	logLevel: "info",
	outfile: "scripts/uniqda.cjs",
});

if (prod) {
	await plugin.rebuild();
	await cli.rebuild();
	process.exit(0);
} else {
	await plugin.watch();
	await cli.watch();
}
