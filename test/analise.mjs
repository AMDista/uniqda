// Separadores de análise: a vista UniQDA e o plugin inteiro num navegador isolado, com rato real e um projecto
// fictício. Uso: npm run test:analise   (UNIQDA_VAULT=<pasta> UNIQDA_PROJ=<projecto> UNIQDA_FOTOS=<pasta> fotografa dados reais)
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const aqui = dirname(fileURLToPath(import.meta.url));
const nav = [process.env.UNIQDA_BROWSER, "/usr/bin/chromium", "/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", "/opt/brave.com/brave-origin-nightly/brave", "/opt/brave.com/brave/brave"].find((x) => x && existsSync(x));
if (!nav) { console.log("Sem Chromium: teste de análise saltado."); process.exit(0); }
const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uniqda-an-"));
const base = readFileSync(join(aqui, "interface.mjs"), "utf8").match(/writeFileSync\(join\(dir, "obsidian.mjs"\), `([\s\S]*?)`\);/)[1];
writeFileSync(join(dir, "obsidian.mjs"), base + `
E.toggleClass = function (c, b) { this.classList.toggle(c, b); };
export const Platform = { isDesktopApp: true }; export const editorInfoField = {}; export class MarkdownView {} export class TFolder {}
export class TFile { constructor(p) { this.path = p; this.extension = p.split(".").pop(); this.name = p.split("/").pop(); this.basename = this.name.replace(/\\.md$/, ""); } }
export class Plugin { constructor(app) { this.app = app; } registerView() {} addRibbonIcon() {} addCommand() {} registerEvent() {} registerEditorExtension() {} addSettingTab(s) { window.separador = s; } async loadData() { return { activo: window.PROJ }; } async saveData() {} }
`);
const FALAS = "**Miguel:** Que ensaios fazia?\n\n**Ana:** Fazia ensaios à noite. Ensaiávamos na sede, com o mestre.\n\n**Miguel:** E bailes?\n\n**Ana:** Bailes também. Os ensaios eram melhores!\n\n**Miguel:** Pois.\n\n**Ana:** Pois.\n";
const L = (c, k, s) => `| a | ${c} | ${k} | ${s} | bom | ${FALAS.indexOf(s)} | ${FALAS.indexOf(s) + s.length} |`;
const real = process.env.UNIQDA_VAULT;
const disco = {};
if (real) { const anda = (r) => { for (const f of readdirSync(join(real, r), { withFileTypes: true })) { const c = r ? `${r}/${f.name}` : f.name; if (f.isDirectory() && !f.name.startsWith(".")) anda(c); else if (/\.(md|jsonl)$/.test(f.name)) disco[c] = readFileSync(join(real, c), "utf8"); } }; anda(""); }
else Object.assign(disco, {
	"P/_projecto.md": "---\nuniqda: 1\nnome: A\nso_folhas: false\ncampos:\n  - {id: quem, nome: Quem, tipo: texto, papel: caso}\n  - {id: t, nome: Tema, tipo: codigo, livro: t, multiplo: true}\n  - {id: f, nome: Figura, tipo: codigo, livro: f, multiplo: true}\n  - {id: ur, nome: UR, tipo: texto, papel: texto}\ndocumentos:\n  - {nota: N/a.md, id: a, caso: Ana}\n  - {nota: N/b.md, id: b, caso: Rui}\ncodificadores:\n  - {id: eu, nome: Eu, tipo: humano, papel: final}\n---\n",
	"P/_codigos/t.md": "| Código | Nome | Pai |\n|:--|:--|:--|\n| A | Prática | — |\n| A1 | Ensaio | A |\n| B | Lazer | — |\n", "P/_codigos/f.md": "| Código | Nome |\n|:--|:--|\n| X | Mestre |\n",
	"N/a.md": FALAS, "N/b.md": "Aqui só se fala de ensaios.\n",
	"P/_codificadores/eu.md": ["| Unidade | Campo | Código | Citação | Motivo | Início | Fim |", "|:--|:--|:--|:--|:--|:--|:--|", L("t", "A1", "Fazia ensaios à noite."), L("t", "B", "à noite"), L("f", "X", "com o mestre"), ""].join("\n"),
});
const PROJ = process.env.UNIQDA_PROJ ?? "P";
writeFileSync(join(dir, "entrada.ts"), `
import P from ${JSON.stringify(join(aqui, "../src/main.ts"))};
import { VistaUniQda } from ${JSON.stringify(join(aqui, "../src/vista.ts"))};
import { VistaCodificar } from ${JSON.stringify(join(aqui, "../src/vista_qda.ts"))};
import { TFile } from "obsidian";
const w = window as any; w.PROJ = ${JSON.stringify(PROJ)}; w.disco = ${JSON.stringify(disco)}; w.abertos = [];
const fich = new Map<string, any>(); const F = (p: string) => { if (!(p in w.disco)) return null; if (!fich.has(p)) fich.set(p, new (TFile as any)(p)); return fich.get(p); };
const poe = async (p: string, t: any) => { w.disco[p] = t; return F(p); };
const vault = { on() {}, getAbstractFileByPath: F, getMarkdownFiles: () => Object.keys(w.disco).filter((k) => k.endsWith(".md")).map(F), cachedRead: async (f: any) => w.disco[f.path], read: async (f: any) => w.disco[f.path], process: async (f: any, g: any) => (w.disco[f.path] = g(w.disco[f.path])), modify: async (f: any, t: string) => { w.disco[f.path] = t; }, create: poe, createBinary: poe, trash: async (f: any) => { delete w.disco[f.path]; }, adapter: { exists: async (p: string) => p in w.disco || Object.keys(w.disco).some((k) => k.startsWith(p + "/")), mkdir: async () => {}, write: async () => {} } };
const folhas: any[] = [];
const app: any = { vault, workspace: { on() {}, onLayoutReady() {}, revealLeaf() {}, getActiveViewOfType: () => null, getLeaf: () => ({ openFile: async (f: any) => { w.abertos.push(f.path); }, setViewState: async () => { const d = document.body.createDiv(); d.style.cssText = "position:fixed;left:-3000px;width:1200px;height:800px"; const v: any = new VistaCodificar({} as any, w.p); v.contentEl = d; v.app = app; folhas.push({ view: v }); await v.onOpen(); w.q = v; } }), getLeavesOfType: (t: string) => (t === "uniqda-codificar" ? folhas : w.v ? [{ view: w.v }] : []) } };
w.__app = app;
(async () => { w.p = new (P as any)(app, {}); await w.p.onload(); w.v = new VistaUniQda({} as any, w.p); await w.v.onOpen(); w.pronto = true; })().catch((e) => { w.erro = String(e.stack); w.pronto = true; });
`);
await build({ entryPoints: [join(dir, "entrada.ts")], bundle: true, external: ["child_process", "os", "path"], loader: { ".md": "text" }, format: "iife", outfile: join(dir, "app.js"), logLevel: "error", nodePaths: [join(aqui, "../node_modules")], plugins: [{ name: "obs", setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: join(dir, "obsidian.mjs") })); } }] });
writeFileSync(join(dir, "p.html"), `<!doctype html><meta charset="utf-8"><style>button:not(.clickable-icon){background-color:#363636;color:#ddd;border:0;padding:4px 10px;border-radius:5px}input,select,textarea{background:#2a2a2a;color:#ddd;border:1px solid #444}</style><link rel="stylesheet" href="${join(aqui, "../styles.css")}"><style>body{margin:0;font:14px sans-serif;color:#ddd;background:#1e1e1e;--background-primary:#1e1e1e;--background-secondary:#262626;--background-modifier-border:#444;--background-modifier-hover:#333;--text-muted:#999;--text-normal:#ddd;--interactive-accent:#7c5cff;--text-on-accent:#fff;--text-accent:#a08cff;--text-error:#f66}#raiz{height:100vh;box-sizing:border-box}</style><div id="raiz"></div><script src="app.js"></script>`);
const porta = 9500 + Math.floor(Math.random() * 300);
const proc = spawn(nav, ["--headless=new", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${porta}`, `--user-data-dir=${join(dir, "perfil")}`, "about:blank"], { stdio: "ignore" });
const z = (ms) => new Promise((r) => setTimeout(r, ms));
let mau = null;
try {
	let alvo;
	for (let i = 0; i < 60 && !alvo; i++) { try { alvo = (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find((x) => x.type === "page"); } catch { /* a arrancar */ } if (!alvo) await z(250); }
	const ws = new WebSocket(alvo.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
	let n = 0; const espera = new Map(), falhas = [];
	ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { espera.get(m.id)(m.result ?? m); espera.delete(m.id); } else if (m.method === "Runtime.exceptionThrown") falhas.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
	const S = (method, params = {}) => new Promise((r) => { espera.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
	const J = async (e) => { const r = await S("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
	await S("Runtime.enable"); await S("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
	await S("Page.navigate", { url: "file://" + join(dir, "p.html") });
	for (let i = 0; i < 80 && !(await J("!!window.pronto").catch(() => false)); i++) await z(100);
	assert.equal(await J("window.erro ?? ''"), "");
	const clica = async (sel) => { const [x, y] = await J(`(()=>{const e=${sel};e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`); for (const [type, buttons] of [["mousePressed", 1], ["mouseReleased", 0]]) await S("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 }); await z(150); };
	const C = "document.querySelector('.uq-centro')";
	const aba = async (t) => { await clica(`[...document.querySelectorAll(".uq-aba")].find(b=>b.textContent===${JSON.stringify(t)})`); await z(200); };
	const bot = (t) => `[...${C}.querySelectorAll("button")].find(b=>b.textContent.includes(${JSON.stringify(t)}))`;
	const muda = (sel, v) => J(`(()=>{const e=${sel};if(e.type==="checkbox")e.checked=${JSON.stringify(v)};else e.value=${JSON.stringify(v)};e.onchange()})()`);
	const foto = async (f) => writeFileSync(join(process.env.UNIQDA_FOTOS, f), Buffer.from((await S("Page.captureScreenshot")).data, "base64"));
	const exp = (ext) => J(`Object.keys(disco).filter(k=>k.includes("_exportacoes/")&&k.endsWith(${JSON.stringify(ext)}))`);
	const ok = (m) => console.log("  ✓ " + m);
	if (real) {
		const t = async (nome, f) => { const a = Date.now(); await f(); console.log(nome, Date.now() - a + "ms"); };
		await t("matriz", async () => { await aba("Matriz"); await muda(`${C}.querySelector(".uq-g-conta")`, "sobre"); }); await foto("a1.png");
		await clica(bot("PNG")); for (let i = 0; i < 60 && !(await exp(".png")).length; i++) await z(200); const png = (await exp(".png"))[0]; writeFileSync(join(process.env.UNIQDA_FOTOS, "matriz_exportada.png"), Buffer.from(await J(`(()=>{const u=new Uint8Array(disco[${JSON.stringify(png)}]);let s="";for(let i=0;i<u.length;i+=8192)s+=String.fromCharCode(...u.subarray(i,i+8192));return btoa(s)})()`), "base64"));
		await clica(`${C}.querySelector(".uq-g-cel")`); await foto("a2.png");
		await t("palavras", () => aba("Palavras")); await J(`(()=>{const l=[...${C}.querySelectorAll(".uq-an-falas label")].filter(x=>!x.textContent.includes("Miguel")).map(x=>x.textContent.trim());for(const nome of l){const x=[...${C}.querySelectorAll(".uq-an-falas label")].find(y=>y.textContent.trim()===nome).querySelector("input");x.checked=true;x.onchange()}})()`); await z(200); await foto("a3.png");
		await muda(`${C}.querySelector(".uq-an-termo")`, "ensai*"); await z(200); await foto("a4.png");
		await t("quadro", () => aba("Quadro")); await foto("a5.png");
		if (await J(`[...document.querySelectorAll(".uq-aba")].some(b=>b.textContent==="Revisão")`)) { await t("acordo", () => aba("Acordo")); await foto("a6.png"); await t("revisão", () => aba("Revisão")); await foto("a7.png"); }
	} else {
		await aba("Matriz"); await muda(`${C}.querySelector(".uq-g-conta")`, "sobre");
		assert.match(await J(`${C}.textContent`), /Nenhuma passagem destes dois campos/); assert.equal(await J(`${C}.querySelectorAll(".uq-an-exportar").length`), 0);
		const cel = () => J(`[...${C}.querySelectorAll(".uq-g-cel")].map(x=>x.title)`); assert.deepEqual(await cel(), []); // Tema × Figura não se tocam
		for (const i of [1, 3]) await muda(`${C}.querySelectorAll(".uq-g-escolha select")[${i}]`, "t"); for (const i of [2, 4]) await muda(`${C}.querySelectorAll(".uq-g-escolha select")[${i}]`, "principal"); assert.match(await J(`${C}.textContent`), /pares de passagens/); assert.deepEqual(await cel(), ["A Prática × B Lazer: 1", "B Lazer × A Prática: 1"]); ok("matriz de passagens sobrepostas");
		await clica(bot("PNG")); for (let i = 0; i < 60 && !(await exp(".png")).length; i++) await z(200); const png = (await exp(".png"))[0]; assert.ok(png, "PNG: " + JSON.stringify(await J("avisos")) + JSON.stringify(await J("Object.keys(disco)"))); assert.deepEqual(await J(`[...new Uint8Array(disco[${JSON.stringify(png)}]).slice(1,4)]`), [80, 78, 71]); assert.ok((await J(`disco[${JSON.stringify(png)}].byteLength`)) > 3000);
		await clica(bot("SVG")); const svg = await J(`disco[${JSON.stringify((await exp(".svg"))[0])}]`); assert.match(svg, /B Lazer/); assert.ok(!svg.includes("var(--")); assert.ok(!svg.includes("pares de passagens"));
		await clica(bot("CSV")); assert.match(await J(`disco[${JSON.stringify((await exp(".csv"))[0])}]`), /A Prática;0?;?1/); ok("exportar o gráfico em PNG, SVG e CSV");
		await clica(`${C}.querySelector(".uq-g-cel")`); assert.match(await J(`${C}.textContent`), /Passagens com A Prática, e sobreposto a B Lazer/); assert.equal(await J(`${C}.querySelectorAll("tbody tr").length`), 1); ok("clicar na célula abre a pesquisa com essas passagens");
		await muda(`${C}.querySelector(".uq-an-consulta .uq-an-linha:nth-child(2) select")`, "nao"); assert.match(await J(`${C}.querySelector(".uq-an-titulo").textContent`), /^0 passagens/); await clica(bot("Limpar")); assert.match(await J(`${C}.querySelector(".uq-an-titulo").textContent`), /^3 passagens/);
		await clica(bot("Markdown com")); assert.match(await J(`disco[${JSON.stringify((await exp(".md"))[0])}]`), /> Fazia ensaios à noite\.\n\na, l\. 3 · A1 Ensaio/); assert.match(await J("abertos.at(-1)"), /pesquisa.*\.md/); ok("pesquisa combinada e exportação com citações");
		await clica(`${C}.querySelector("tbody tr")`); await z(500); assert.equal(await J("q.segActivo?.codigo"), "A1"); ok("clicar num resultado abre a passagem em «Codificar»");
		await aba("Palavras"); await muda(`${C}.querySelectorAll(".uq-an-falas input")[1]`, true); assert.match(await J(`${C}.querySelector(".uq-an-palavra").textContent`), /ensaios2/); await clica(`${C}.querySelector(".uq-an-palavra")`); assert.equal(await J(`${C}.querySelectorAll("tbody tr").length`), 2); ok("palavras só na fala do entrevistado, e em contexto");
		await muda(`${C}.querySelector(".uq-an-auto .uq-an-cod")`, "t\u0001B"); await clica(`${C}.querySelector("tbody tr input")`); assert.match(await J(`${C}.querySelector(".uq-an-codificar").textContent`), /Codificar 1 passagem…/);
		const antes = await J(`disco["P/_codificadores/eu.md"]`); const linhasAntes = antes.split("\n").filter((l) => l.startsWith("|")).length;
		await clica(`${C}.querySelector(".uq-an-codificar")`); await J("janela.close()"); await z(200); assert.equal(await J(`disco["P/_codificadores/eu.md"]`), antes, "cancelar não grava");
		await clica(`${C}.querySelector(".uq-an-codificar")`); await clica(`document.querySelector(".uq-confirmar")`); await z(400); assert.match(await J(`disco["P/_codificadores/eu.md"]`), /\| a \| t \| B \| Os ensaios eram melhores! \| por pesquisa \|/); ok("codificar por pesquisa, com escolha e confirmação");
		await J("v.recarregar()"); await z(300); await clica(`${C}.querySelector(".uq-an-anular")`); await z(400); assert.equal((await J(`disco["P/_codificadores/eu.md"]`)).split("\n").filter((l) => l.startsWith("|")).length, linhasAntes); ok("retirar o que a pesquisa codificou");
		await aba("Quadro"); await muda(`${C}.querySelector(".uq-an-resumo")`, "Resumo meu"); await z(150); assert.match(await J(`disco["P/_memorandos/_resumos.md"]`), /\| Ana \| t \| A \| Resumo meu \|/); await J("v.recarregar()"); await z(300); assert.equal(await J(`${C}.querySelector(".uq-an-resumo").value`), "Resumo meu"); ok("quadro com resumo guardado");
		await J(`p.abrirMemo({a:"codigo",livro:"t",codigo:"A1",nome:"Ensaio"})`); await J(`p.abrirMemo({a:"codigo",livro:"t",codigo:"A1",nome:"Ensaio"})`); assert.deepEqual(await J(`Object.keys(disco).filter(k=>k.includes("Código A1"))`), ["P/_memorandos/Código A1 Ensaio.md"]);
		await J("v.recarregar()"); await z(300); await aba("Memorandos"); assert.match(await J(`${C}.textContent`), /código A1/); ok("memorando ligado a um código: cria uma vez e reabre");
		// acordo por passagem, revisão e trabalho às cegas
		await J(`disco["P/_projecto.md"]=disco["P/_projecto.md"].replace("codificadores:","codificadores:\\n  - {id: rita, nome: Rita, tipo: humano, papel: decide}\\n  - {id: m, nome: Modelo, tipo: modelo, papel: pista}")`);
		const cab5 = "| Unidade | Campo | Código | Citação | Motivo | Início | Fim |\n|:--|:--|:--|:--|:--|:--|:--|\n";
		await J(`disco["P/_codificadores/rita.md"]=${JSON.stringify(cab5 + L("t", "A1", "Fazia ensaios") + "\n" + L("t", "B", "Bailes também.") + "\n")};disco["P/_codificadores/m.md"]=${JSON.stringify(cab5 + L("t", "B", "Bailes também.") + "\n" + L("t", "A1", "Os ensaios eram melhores!") + "\n")}`);
		await J("v.recarregar()"); await z(300); await aba("Acordo"); const linhaA = () => J(`[...${C}.querySelectorAll(".uq-ac-passagens tr")].map(r=>[...r.children].map(x=>x.textContent).join("|"))[1]`);
		await muda(`${C}.querySelectorAll(".uq-g-controlos select")[1]`, "rita"); await muda(`${C}.querySelectorAll(".uq-g-controlos select")[2]`, "m"); assert.match(await linhaA(), /^Tema\|1\|2\|1\|2\|1\|50 %\|/); await muda(`${C}.querySelector(".uq-ac-limiar")`, "0.9"); assert.match(await linhaA(), /\|50 %\|/); ok("acordo por passagem");
		await aba("Revisão"); const nR = () => J(`${C}.querySelector(".uq-an-titulo").textContent`); assert.match(await nR(), /^2 propostas/); await muda(`${C}.querySelector(".uq-rev-so")`, "discordam"); assert.match(await nR(), /^1 proposta /); assert.match(await J(`${C}.querySelector("tbody tr").textContent`), /Os ensaios eram melhores!.*ModeloRita/);
		await clica(`${C}.querySelector("tbody tr")`); await z(500); assert.equal(await J(`[...q.contentEl.querySelectorAll(".uq-qda-em-decisao")].map(e=>e.textContent).join("")`), "Os ensaios eram melhores!"); ok("fila de revisão: discordâncias, e abrir uma junto do texto");
		await J(`p.definirCodificador("P","rita").then(()=>v.recarregar())`); await z(500); const abas = await J(`[...document.querySelectorAll(".uq-aba")].map(b=>b.textContent)`); assert.ok(!abas.includes("Acordo") && !abas.includes("Revisão")); assert.equal(await J(`!!document.querySelector(".uq-fonte")`), false); assert.match(await J(`document.querySelector(".uq-topo").textContent`), /Às cegas, como «Rita»/); await J(`p.definirCodificador("P","eu")`); await z(400); ok("às cegas, a vista não mostra o trabalho dos outros");
		// troca com outros programas: exportar, voltar a importar, exemplo e ajuda, pelo menu
		const menu = async (t) => { await clica(`document.querySelector(".uq-mais")`); await J(`menus.at(-1).itens.find(i=>i.t.startsWith(${JSON.stringify(t)})).cb()`); await z(300); };
		await menu("Exportar"); assert.equal(await J(`document.querySelectorAll(".uq-tr-quem").length`), 3); await clica(`document.querySelector(".uq-tr-qdpx")`); await z(500);
		const qdpx = (await exp(".qdpx"))[0]; assert.match(qdpx, /^P\/_exportacoes\/A-.*\.qdpx$/); assert.match(await J("avisos.at(-1)"), /^2 documentos, 4 códigos, \d+ passagens/); await menu("Exportar"); await clica(`document.querySelector(".uq-tr-qdc")`); await z(300); assert.equal((await exp(".qdc")).length, 1); ok("exportar QDPX e QDC");
		const pAntes = await J(`JSON.stringify(Object.fromEntries(Object.entries(disco).filter(([k])=>k.startsWith("P/")&&k.endsWith(".md"))))`);
		await menu("Importar"); await J(`janela.ler(new Uint8Array(disco[${JSON.stringify(qdpx)}]))`); assert.match(await J(`document.querySelector(".uq-tr-resumo").textContent`), /^2 documentos, .*UniQDA/); assert.equal(await J(`document.querySelector(".uq-tr-minha").selectedOptions[0].textContent.startsWith("Eu ")`), true); assert.equal(await J(`document.querySelector(".uq-tr-separar").checked`), true);
		if (process.env.UNIQDA_FOTO6) writeFileSync(process.env.UNIQDA_FOTO6, Buffer.from((await S("Page.captureScreenshot")).data, "base64"));
		await clica(`document.querySelector(".uq-tr-criar")`); await z(700); assert.equal(await J("p.definicoes.activo"), "A"); assert.equal(await J(`v.base.problemas.filter(x=>x.gravidade==="erro").length`), 0); assert.equal(await J(`disco["A/documentos/a.md"].endsWith(disco["N/a.md"])`), true); assert.deepEqual(await J(`v.base.esquema.codificadores.map(c=>c.id+":"+c.papel+":"+c.tipo)`), ["eu:final:humano", "rita:decide:humano", "modelo:decide:modelo"]);
		await menu("Importar"); await J(`janela.ler(new Uint8Array(disco[${JSON.stringify(qdpx)}]))`); await clica(`document.querySelector(".uq-tr-criar")`); await z(200); assert.match(await J(`document.querySelector(".uq-erro").textContent`), /já existe a pasta «A»/); await J("janela.close()"); await menu("Importar"); await J(`janela.ler(new Uint8Array([1,2,3]))`); assert.match(await J("avisos.at(-1)"), /não é um QDPX/); await J("janela.close()"); assert.equal(await J(`JSON.stringify(Object.fromEntries(Object.entries(disco).filter(([k])=>k.startsWith("P/")&&k.endsWith(".md"))))`), pAntes); ok("importar cria um projecto novo e não toca nos que existem");
		await menu("Criar o projecto"); await z(400); assert.equal(await J("v.base.registos.length"), 2); assert.equal(await J("v.base.problemas.length"), 0); await menu("Ajuda"); assert.match(await J("janela.contentEl.textContent"), /Guia do UniQDA/); await J("janela.close()"); ok("projecto de exemplo e ajuda");
		await J(`p.abrirProjecto("P").then(()=>p.definirCodificador("P","rita"))`); await z(400); await menu("Exportar"); assert.equal(await J(`document.querySelectorAll(".uq-tr-quem").length`), 1); await J("janela.close()"); await J(`p.definirCodificador("P","eu")`); await z(300); ok("às cegas, só se exporta o próprio trabalho");
		assert.deepEqual((await J("avisos")).filter((a) => /não foi possível|NÃO/.test(a)), []); assert.equal(await J(`disco["N/a.md"]`), FALAS);
		console.log("OK — separadores de análise");
	}
	assert.deepEqual(falhas, [], "sem excepções na página");
} catch (e) { mau = e; } finally { proc.kill(); await z(300); try { rmSync(dir, { recursive: true, force: true }); } catch { /* perfil ainda em uso */ } }
if (mau) { console.error(mau); process.exit(1); }
process.exit(0);
