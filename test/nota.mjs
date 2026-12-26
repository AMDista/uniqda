// Codificar na própria nota: corre o plugin inteiro (src/main.ts) num navegador isolado, com um editor
// CodeMirror verdadeiro e um substituto da API do Obsidian. Uso: npm run test:nota
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const aqui = dirname(fileURLToPath(import.meta.url));
const nav = [process.env.UNIQDA_BROWSER, "/usr/bin/chromium", "/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", "/opt/brave.com/brave-origin-nightly/brave", "/opt/brave.com/brave/brave"].find((x) => x && existsSync(x));
if (!nav) { console.log("Sem Chromium: teste da nota saltado."); process.exit(0); }
const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uniqda-nota-"));
writeFileSync(join(dir, "obsidian.mjs"), `
export class PluginSettingTab {} export const MarkdownRenderer = {};
import { StateField } from "@codemirror/state";
export const editorInfoField = StateField.define({ create: () => ({ file: window.ficheiro }), update: (v) => v });
export class TFile { constructor(p) { this.path = p; this.extension = "md"; this.name = p.split("/").pop(); this.basename = this.name.replace(/\\.md$/, ""); } } export class TFolder {}
export const Platform = { isDesktopApp: true };
export class ItemView {} export class Modal { constructor(app) { this.app = app; } open() { window.janela = this; } close() {} setPlaceholder() {} }
export class SuggestModal extends Modal {} export class FuzzySuggestModal extends Modal {} export class Setting {} export class WorkspaceLeaf {}
export class Notice { constructor(m) { (window.avisos ??= []).push(String(m)); } }
export class Menu { constructor() { this.itens = []; } addItem(f) { const it = { setTitle(x) { this.t = x; return this; }, setIcon() { return this; }, onClick(c) { this.cb = c; return this; } }; f(it); this.itens.push(it); return this; } }
export class MarkdownView {}
export class Plugin { constructor(app) { this.app = app; this.comandos = {}; } registerView() {} addRibbonIcon() {} addCommand(c) { this.comandos[c.id] = c; } registerEvent() {} addSettingTab() {} registerEditorExtension(e) { window.extensao = e; } async loadData() { return { activo: "P" }; } async saveData() {} }
`);
const NOTA = "---\nquem: Ana\n---\n\n**Ana:** Aprendi com o mestre.\n\nVeio o baile. Veio o baile outra vez.\n";
const PROJ = "---\nuniqda: 1\nnome: Docs\nso_folhas: false\ncampos:\n  - {id: quem, nome: Quem, tipo: texto, papel: caso}\n  - {id: tema, nome: Tema, tipo: codigo, livro: tema, multiplo: true}\n  - {id: ur, nome: UR, tipo: texto, papel: texto}\ndocumentos:\n  - {nota: Notas/A.md, id: A}\ncodificadores:\n  - {id: eu, nome: Eu, tipo: humano, papel: final}\n---\n";
writeFileSync(join(dir, "entrada.ts"), `
import P from ${JSON.stringify(join(aqui, "../src/main.ts"))};
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { TFile, MarkdownView, editorInfoField } from "obsidian";
const w = window as any;
w.disco = { "P/_projecto.md": ${JSON.stringify(PROJ)}, "P/_codigos/tema.md": "| Código | Nome | Pai | Descrição |\\n|:--|:--|:--|:--|\\n| A | Trabalho | — | d |\\n| A1 | Ofício | A | d |\\n", "Notas/A.md": ${JSON.stringify(NOTA)} };
const fich = new Map<string, any>(); const F = (p: string) => { if (!(p in w.disco)) return null; if (!fich.has(p)) fich.set(p, new (TFile as any)(p)); return fich.get(p); };
w.ficheiro = F("Notas/A.md"); w.ouve = {};
const on = (n: string, f: any) => { (w.ouve[n] ??= []).push(f); };
const view: any = new (MarkdownView as any)();
const vault = { on, getAbstractFileByPath: F, getMarkdownFiles: () => Object.keys(w.disco).map(F), cachedRead: async (f: any) => w.disco[f.path], read: async (f: any) => w.disco[f.path], process: async (f: any, g: any) => (w.disco[f.path] = g(w.disco[f.path])), modify: async (f: any, t: string) => { w.disco[f.path] = t; }, create: async (p: string, t: string) => { w.disco[p] = t; return F(p); }, createFolder: async () => {}, adapter: { exists: async (p: string) => p in w.disco, mkdir: async () => {}, write: async () => { if (w.falhar) throw new Error("disco cheio"); } } };
const app = { vault, metadataCache: { getFileCache: () => null, on }, workspace: { on, onLayoutReady: (f: any) => f(), getLeavesOfType: (t: string) => (t === "markdown" ? [{ view }] : []), getActiveViewOfType: () => null } };
(async () => {
	w.p = new (P as any)(app, {}); await w.p.onload();
	w.cm = new EditorView({ parent: document.body, state: EditorState.create({ doc: ${JSON.stringify(NOTA)}, extensions: [editorInfoField as any, w.extensao] }) });
	w.ed = { cm: w.cm, getValue: () => w.cm.state.doc.toString(), getCursor: (q: string) => (q === "to" ? w.cm.state.selection.main.to : w.cm.state.selection.main.from), posToOffset: (x: number) => x, somethingSelected: () => !w.cm.state.selection.main.empty };
	view.editor = w.ed; w.p.agendarRealces(); w.pronto = true;
})().catch((e) => { w.erro = String(e.stack); w.pronto = true; });
`);
await build({ entryPoints: [join(dir, "entrada.ts")], bundle: true, external: ["child_process", "os", "path"], loader: { ".md": "text" }, format: "iife", outfile: join(dir, "app.js"), logLevel: "error", nodePaths: [join(aqui, "../node_modules")], plugins: [{ name: "obs", setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: join(dir, "obsidian.mjs") })); } }] });
writeFileSync(join(dir, "p.html"), `<!doctype html><meta charset="utf-8"><body><script src="app.js"></script>`);
const porta = 9900 + Math.floor(Math.random() * 90);
const proc = spawn(nav, ["--headless=new", "--disable-gpu", "--no-first-run", `--remote-debugging-port=${porta}`, `--user-data-dir=${join(dir, "perfil")}`, "about:blank"], { stdio: "ignore" });
const z = (ms) => new Promise((r) => setTimeout(r, ms));
let mau = null;
try {
	let alvo;
	for (let i = 0; i < 60 && !alvo; i++) { try { alvo = (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find((x) => x.type === "page"); } catch { /* a arrancar */ } if (!alvo) await z(250); }
	const ws = new WebSocket(alvo.webSocketDebuggerUrl);
	await new Promise((r) => (ws.onopen = r));
	let n = 0; const espera = new Map();
	ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { espera.get(m.id)(m.result ?? m); espera.delete(m.id); } };
	const S = (method, params = {}) => new Promise((r) => { espera.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
	const J = async (e) => { const r = await S("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
	await S("Page.navigate", { url: "file://" + join(dir, "p.html") });
	for (let i = 0; i < 40 && !(await J("!!window.pronto").catch(() => false)); i++) await z(100);
	assert.equal(await J("window.erro ?? ''"), ""); await z(800);
	const ok = (m) => console.log("  ✓ " + m);
	const FC = "P/_codificadores/eu.md";
	const marcas = () => J(`[...document.querySelectorAll(".uq-na-nota")].map(x=>[x.textContent,x.title])`);
	const cmd = `p.comandos["codificar-na-nota"].editorCheckCallback`;
	const i2 = NOTA.lastIndexOf("Veio o baile");
	await J(`cm.dispatch({selection:{anchor:${i2},head:${i2 + 12}}})`);
	assert.equal(await J(`${cmd}(true,ed,{file:ficheiro})`), true); await J(`${cmd}(false,ed,{file:ficheiro}),1`); await z(150);
	assert.equal(await J(`janela.getSuggestions("ofic")[0].item.codigo.codigo`), "A1");
	await J(`janela.onChooseSuggestion(janela.getSuggestions("ofic")[0]),1`); await z(900);
	const corpo = NOTA.slice(NOTA.indexOf("---\n", 4) + 4);
	assert.match(await J(`disco["${FC}"]`), new RegExp(`\\| A \\| tema \\| A1 \\| Veio o baile \\| — \\| ${corpo.lastIndexOf("Veio o baile")} \\|`)); ok("comando na nota: grava a segunda ocorrência, na posição certa");
	assert.deepEqual(await marcas(), [["Veio o baile", "A1 Ofício"]]); assert.ok(await J(`document.querySelector(".uq-na-nota").previousSibling?.textContent.includes("Veio o baile")`)); ok("a passagem fica realçada no editor");
	await J(`cm.dispatch({changes:{from:${NOTA.indexOf("**Ana")},insert:"Linha nova.\\n"}})`); assert.deepEqual((await marcas()).map((x) => x[0]), ["Veio o baile"]); ok("o realce acompanha a escrita");
	await J(`cm.dispatch({selection:{anchor:cm.state.doc.toString().indexOf("Aprendi"),head:cm.state.doc.toString().indexOf("Aprendi")+7}})`);
	await J(`${cmd}(false,ed,{file:ficheiro}),1`); await z(150);
	await J(`janela.onChooseSuggestion(janela.getSuggestions("A:Escola").find(x=>"novos" in x)),1`); await z(900);
	assert.match(await J(`disco["P/_codigos/tema.md"]`), /\| A2 \| Escola \| A \|/); assert.match(await J(`disco["${FC}"]`), /\| A2 \| Aprendi \|/); assert.equal((await marcas()).length, 2); ok("criar um subcódigo a partir da nota");
	await J(`(async()=>{const {Menu}=0||{};const its=[];const m={addItem(f){const it={setTitle(x){this.t=x;return this},setIcon(){return this},onClick(c){this.cb=c;return this}};f(it);its.push(it);return m}};cm.dispatch({selection:{anchor:cm.state.doc.toString().indexOf("Aprendi")+2}});for(const f of ouve["editor-menu"])f(m,ed,{file:ficheiro});window.its=its;its.find(x=>x.t.startsWith("Retirar A2")).cb()})()`); await z(900);
	assert.ok(!(await J(`disco["${FC}"]`)).includes("| A2 |")); assert.equal((await marcas()).length, 1); ok("retirar um código pelo menu da nota");
	await J("avisos.length=0,falhar=true"); await J(`cm.dispatch({selection:{anchor:cm.state.doc.toString().indexOf("mestre"),head:cm.state.doc.toString().indexOf("mestre")+6}})`); await J(`${cmd}(false,ed,{file:ficheiro}),1`); await z(150); await J(`janela.onChooseSuggestion(janela.getSuggestions("ofic")[0]),1`); await z(300);
	const avs = await J("avisos"); assert.ok(avs.some((x) => x.includes("NÃO foi gravada")) && !avs.some((x) => x.startsWith("Codificado")), avs.join()); await J("avisos.length=0,falhar=false"); ok("se a escrita falhar, avisa e não diz que codificou");
	await J(`(()=>{disco["Novas/B.md"]=disco["Notas/A.md"];for(const f of ouve.rename)f({path:"Novas/B.md"},"Notas/A.md")})()`); await z(900);
	assert.match(await J(`disco["P/_projecto.md"]`), /nota: Novas\/B.md/); assert.match(await J(`disco["P/_projecto.md"]`), /id: A\b/); ok("mudar o nome da nota actualiza o projecto");
	assert.equal(await J(`disco["Notas/A.md"]`), NOTA, "a nota nunca é escrita"); assert.deepEqual((await J("window.avisos ?? []")).filter((x) => x.includes("NÃO")), []);
	console.log("OK — codificar na nota");
} catch (e) { mau = e; } finally { proc.kill(); await z(300); try { rmSync(dir, { recursive: true, force: true }); } catch { /* perfil ainda em uso */ } }
if (mau) { console.error(mau); process.exit(1); }
process.exit(0);
