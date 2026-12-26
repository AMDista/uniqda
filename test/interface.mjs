// Teste de interface com rato e teclado reais: a vista de codificação corre num Chromium isolado (perfil
// temporário, sem janela), com um substituto da API do Obsidian e um projecto fictício em memória.
// Uso: npm run test:interface   (UNIQDA_BROWSER=<caminho> escolhe o navegador; sem navegador, salta)
import { build } from "esbuild";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const aqui = dirname(fileURLToPath(import.meta.url));
const nav = [process.env.UNIQDA_BROWSER, "/usr/bin/chromium", "/usr/bin/google-chrome-stable", "/usr/bin/google-chrome", "/opt/brave.com/brave-origin-nightly/brave", "/opt/brave.com/brave/brave"].find((x) => x && existsSync(x));
if (!nav) { console.log("Sem Chromium: teste de interface saltado."); process.exit(0); }
const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uniqda-ui-"));

writeFileSync(join(dir, "obsidian.mjs"), `
const E = HTMLElement.prototype;
function cria(tag, o = {}) { const el = document.createElement(tag); if (o.cls) el.className = o.cls; if (o.text !== undefined) el.textContent = o.text; for (const k of ["type","placeholder","value"]) if (o[k] !== undefined) el.setAttribute(k, o[k]); this.appendChild(el); return el; }
E.createEl = cria; E.createDiv = function (o) { return cria.call(this, "div", o); }; E.createSpan = function (o) { return cria.call(this, "span", o); };
E.empty = function () { this.replaceChildren(); }; E.setText = function (t) { this.textContent = t; }; E.setAttr = function (k, v) { this.setAttribute(k, v); };
E.addClass = function (c) { this.classList.add(c); }; E.appendText = function (t) { this.append(t); };
window.avisos = []; window.menus = [];
export class ItemView { constructor(leaf) { this.leaf = leaf; this.contentEl = document.getElementById("raiz"); this.app = window.__app; } registerDomEvent(el, t, f) { el.addEventListener(t, f); } }
export class Modal { constructor(app) { this.app = app; } setPlaceholder(d) { this.dica = d; } onClose() {} open() { window.janela = this; if (!this.onOpen) return; this.modalEl = document.body.createDiv(); this.modalEl.style.cssText = "position:fixed;inset:20px;background:#fff;z-index:50;overflow:auto"; this.titleEl = this.modalEl.createDiv(); this.contentEl = this.modalEl.createDiv(); this.onOpen(); } close() { this.modalEl?.remove(); this.onClose?.(); } }
export class Notice { constructor(m) { window.avisos.push(String(m)); } }
export class Menu { constructor() { this.itens = []; window.menus.push(this); } addItem(f) { const it = { setTitle(x) { this.t = x; return this; }, setIcon() { return this; }, onClick(c) { this.cb = c; return this; } }; f(it); this.itens.push(it); return this; } addSeparator() { return this; } showAtMouseEvent() {} }
export class Setting {} export class PluginSettingTab { constructor(a, p) { this.app = a; this.plugin = p; } } export const MarkdownRenderer = { async render(a, t, el) { el.textContent = t; } }; export class WorkspaceLeaf {} export class FuzzySuggestModal extends Modal {} export class SuggestModal extends Modal {}
`);
const LONGO = Array.from({ length: 60 }, (_, i) => `Linha ${i + 1} de conversa sobre a vida da casa.`).join("\n");
const TEXTO = `bis bis\nrefrão aqui\nverso do meio\nrefrão aqui\n${LONGO}\nfim da conversa`;
writeFileSync(join(dir, "entrada.ts"), `
import { VistaCodificar } from ${JSON.stringify(join(aqui, "../src/vista_qda.ts"))};
import { carregarProjeto } from ${JSON.stringify(join(aqui, "../src/nucleo.ts"))};
import { desenharComposicao } from ${JSON.stringify(join(aqui, "../src/graficos.ts"))};
import { aplicarMudancas } from ${JSON.stringify(join(aqui, "../src/gerir_codigos.ts"))};
const w = window as any;
w.composicao = desenharComposicao;
w.disco = {
 "P/_projecto.md": "---\\nuniqda: 1\\nnome: Ficticio\\ndados: dados\\ncampos:\\n  - {id: caso, nome: Caso, tipo: texto, papel: caso, obrigatorio: true}\\n  - {id: ur, nome: UR, tipo: texto, papel: texto, obrigatorio: true}\\n  - {id: tema, nome: Tema, tipo: codigo, livro: tema, multiplo: true}\\n  - {id: fig, nome: Figura, tipo: codigo, livro: fig, multiplo: true}\\ncodificadores:\\n  - {id: eu, nome: Eu, tipo: humano, papel: final}\\nrevisao: {texto_integral: t.jsonl}\\n---\\n",
 "P/_codigos/tema.md": "| Código | Nome | Pai | Descrição |\\n|:--|:--|:--|:--|\\n| A | Trabalho | — | d |\\n| A1 | Ofício | A | d |\\n| B | Amor | — | d |\\n| B1 | Galanteio | B | d |\\n| B2 | Ciúme | B | d |\\n",
 "P/_codigos/fig.md": "| Código | Nome | Descrição |\\n|:--|:--|:--|\\n| Gente | Gente | d |\\n| Gente:Músico | Músico | d |\\n",
 "P/dados/d.md": "| Caso | UR | Tema | Figura |\\n|:--|:--|:--|:--|\\n| X | x | — | — |\\n| X | y | — | — |\\n",
 "P/t.jsonl": JSON.stringify({ id: "X-001", texto: ${JSON.stringify(TEXTO)} }) + "\\n" + JSON.stringify({ id: "X-002", texto: "outra unidade / segundo verso. / terceiro verso / quarto verso" }),
};
w.atraso = 0;
const fs = { async ler(c: string) { return w.disco[c] ?? null; }, async listar(p: string) { return Object.keys(w.disco).filter((k) => k.startsWith(p + "/") && k.endsWith(".md")); } };
const plugin = { app: {}, ficheiros: () => fs, modelos: () => [{ id: "gemini", nome: "Gemini", comando: "agy", modelo: "m" }], correrModelo: async (_m: any, p: string) => { w.pedido = p; await new Promise((r) => setTimeout(r, w.demora ?? 0)); return w.resposta; }, async definirCodificador(p: string, id: string) { (plugin.definicoes as any).codificador = { [p]: id }; }, aplicarMudancas: (_p: string, _r: string, m: any, anular: boolean) => aplicarMudancas({ ler: fs.ler, escrever: async (c: string, t: string) => { w.disco[c] = t; }, apagar: async (c: string) => { delete w.disco[c]; } }, m, anular), definicoes: { activo: "P" }, async carregar(p: string) { if (w.atraso) await new Promise((r) => setTimeout(r, w.atraso)); return carregarProjeto(fs, p); }, lerFicheiro: (c: string) => fs.ler(c),
 async escreverFicheiro(c: string, t: string) { w.disco[c] = t; }, async transformarFicheiro(c: string, f: any) { if (w.falhar) throw new Error("disco cheio"); return (w.disco[c] = f(w.disco[c] ?? null)); } };
w.plugin = plugin;
w.__app = { workspace: { getActiveViewOfType: () => w.v } };
(async () => { w.v = new VistaCodificar({} as any, plugin as any); await w.v.onOpen(); w.pronto = true; })();
`);
await build({ entryPoints: [join(dir, "entrada.ts")], bundle: true, format: "iife", outfile: join(dir, "app.js"), logLevel: "error", nodePaths: [join(aqui, "../node_modules")], plugins: [{ name: "obs", setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: join(dir, "obsidian.mjs") })); } }] });
writeFileSync(join(dir, "p.html"), `<!doctype html><meta charset="utf-8"><style>button:not(.clickable-icon){color:#222;background-color:#eee}</style><link rel="stylesheet" href="${join(aqui, "../styles.css")}"><style>body{margin:0;user-select:none;font:15px sans-serif;--background-primary:#fff;--background-secondary:#f4f4f4;--background-modifier-border:#ccc;--background-modifier-active-hover:#dbe8ff;--text-muted:#777;--text-accent:#5b3fd6;--color-green:#2a2;--interactive-accent:#5b3fd6;--text-on-accent:#fff}#raiz{height:100vh;box-sizing:border-box}</style><div id="raiz"></div><script src="app.js"></script>`);

const porta = 9400 + Math.floor(Math.random() * 500);
const proc = spawn(nav, ["--headless=new", "--disable-gpu", "--no-first-run", "--window-size=1300,850", `--remote-debugging-port=${porta}`, `--user-data-dir=${join(dir, "perfil")}`, "about:blank"], { stdio: "ignore" });
const z = (ms) => new Promise((r) => setTimeout(r, ms));
let mau = null;
try {
	let alvo;
	for (let i = 0; i < 60 && !alvo; i++) { try { alvo = (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find((x) => x.type === "page"); } catch { /* a arrancar */ } if (!alvo) await z(250); }
	const ws = new WebSocket(alvo.webSocketDebuggerUrl);
	await new Promise((r) => (ws.onopen = r));
	let n = 0; const espera = new Map(); const falhas = [];
	ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { espera.get(m.id)(m); espera.delete(m.id); } else if (m.method === "Runtime.exceptionThrown") falhas.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
	const S = (method, params = {}) => new Promise((r) => { espera.set(++n, (m) => r(m.result ?? m)); ws.send(JSON.stringify({ id: n, method, params })); });
	const J = async (e) => { const r = await S("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
	await S("Runtime.enable"); await S("Emulation.setDeviceMetricsOverride", { width: 1300, height: 850, deviceScaleFactor: 1, mobile: false });
	await S("Page.navigate", { url: "file://" + join(dir, "p.html") });
	for (let i = 0; i < 40 && !(await J("!!window.pronto").catch(() => false)); i++) await z(100);
	const rato = (type, x, y, buttons = 0) => S("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
	const clica = async (x, y) => { await rato("mousePressed", x, y, 1); await rato("mouseReleased", x, y); await z(60); };
	const NOMES = { Enter: 13, Escape: 27, Delete: 46, ArrowDown: 40, Backspace: 8 };
	const tecla = async (key, modifiers = 0) => { const vk = NOMES[key] ?? key.toUpperCase().charCodeAt(0); const t = key === "Enter" ? "\r" : key.length === 1 && !(modifiers & 2) ? key : undefined; await S("Input.dispatchKeyEvent", { type: t ? "keyDown" : "rawKeyDown", key, windowsVirtualKeyCode: vk, text: t, modifiers }); await S("Input.dispatchKeyEvent", { type: "keyUp", key, windowsVirtualKeyCode: vk, modifiers }); await z(60); };
	const escreve = async (t) => { await S("Input.insertText", { text: t }); await z(60); };
	const caixa = (i, f) => J(`(()=>{const A=v.alcance([${i},${i + 1}]).getBoundingClientRect(),B=v.alcance([${f - 1},${f}]).getBoundingClientRect();return [A.left+1,(A.top+A.bottom)/2,B.right-1,(B.top+B.bottom)/2]})()`);
	const selecciona = async (i, f) => { const [a, b, c, d] = await caixa(i, f); await rato("mousePressed", a, b, 1); await rato("mouseMoved", (a + c) / 2, d, 1); await rato("mouseMoved", c, d, 1); await rato("mouseReleased", c, d); await z(80); };
	const meio = (sel) => J(`(()=>{const r=${sel}.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`);
	const segs = () => J(`v.meusSegmentos().map(s=>[s.codigo,s.ini,s.fim])`);
	const disco = (f) => J(`disco[${JSON.stringify(f)}] ?? ""`);
	const linhaCod = (k) => `[...document.querySelectorAll(".uq-qda-codigo")].find(x=>x.querySelector(".uq-rot").textContent.startsWith(${JSON.stringify(k)}+"  "))`;
	const F = "P/_codificadores/eu.md";
	const ok = (m) => console.log("  ✓ " + m);
	const i2 = TEXTO.lastIndexOf("refrão aqui"), i1 = TEXTO.indexOf("refrão aqui");

	await selecciona(i2, i2 + 11);
	assert.ok(await J(`document.activeElement === document.querySelector(".uq-qda-rapido input")`), "a janela abre com o cursor na pesquisa");
	await escreve("gal"); await tecla("Enter");
	assert.deepEqual(await segs(), [["B1", i2, i2 + 11]]); ok("seleccionar, três letras, Enter: marca a segunda ocorrência do refrão");
	assert.match(await disco(F), /\| X-001 \| tema \| B1 \| refrão aqui \|/); assert.equal(await J(`document.querySelector(".uq-qda-gravacao").textContent`), "✓ guardado"); ok("fica gravado no ficheiro no próprio momento");
	const topo = async (i, f) => J(`v.alcance([${i},${f}]).getBoundingClientRect().top`);
	assert.ok(Math.abs((await J(`document.querySelector(".uq-qda-faixa").getBoundingClientRect().top`)) - (await topo(i2, i2 + 11))) < 6, "faixa alinhada com a passagem"); ok("faixa na margem alinhada com a passagem");

	const iv = TEXTO.indexOf("verso do meio");
	await selecciona(iv, iv + 13); await escreve("B:Saudade");
	assert.match(await J(`document.querySelector(".uq-qda-rapido .uq-activo").textContent`), /Criar «Saudade» em B\s+\(B3\)/);
	await tecla("Enter"); await z(100);
	assert.match(await disco("P/_codigos/tema.md"), /\| B3 \| Saudade \| B \| {2}\|/); assert.ok((await segs()).some((s) => s[0] === "B3" && s[1] === iv)); ok("criar subcódigo «B:Saudade» e aplicá-lo com um Enter");

	await selecciona(iv, iv + 13); await escreve("Gente:Regente"); await tecla("Enter"); await z(100);
	assert.match(await disco("P/_codigos/fig.md"), /\| Gente:Regente \| Regente \| Gente \|/); assert.deepEqual((await segs()).find((s) => s[0] === "Gente:Regente"), ["Gente:Regente", iv, iv + 13]); ok("«PAI:FILHO» vai para o livro onde o pai existe");

	const antes = await segs();
	await selecciona(0, 7); await tecla("Escape");
	await clica(...(await meio(`document.querySelector(".uq-qda-cod input")`))); await escreve("ofi");
	await clica(...(await meio(linhaCod("A1"))));
	assert.deepEqual((await segs()).filter((s) => s[0] === "A1"), [["A1", 0, 7]], "D4"); ok("seleccionar, pesquisar na árvore e clicar: aplica à passagem, não à unidade");
	await J(`v.pesqCodigos="", v.desenharCodigos(), document.activeElement.blur()`);
	await tecla("z", 2); assert.deepEqual(await segs(), antes); await tecla("z", 10); assert.equal((await segs()).length, antes.length + 1); ok("Ctrl+Z e Ctrl+Shift+Z");

	await tecla("Escape"); await clica(...(await meio(linhaCod("B2"))));
	assert.ok(!(await segs()).some((s) => s[0] === "B2") && !(await J(`linhasFin()`.replace("linhasFin()", `[...(v.proj.propostas.get("eu").get("X-001").get("tema"))].some(x=>x.codigo==="B2")`)))); ok("clicar num código sem selecção só o torna activo");

	const [x, y] = await caixa(i2 + 3, i2 + 4); await clica(x, y);
	assert.ok(await J(`!!document.querySelector(".uq-qda-barra-sel .uq-activo")`));
	await selecciona(i1, i1 + 11); await tecla("Enter");
	assert.deepEqual((await segs()).filter((s) => s[0] === "B1"), [["B1", i1, i1 + 11]]); ok("ajustar os limites de um segmento");
	const bt = (t) => `[...document.querySelectorAll(".uq-qda-barra-sel button")].find(b=>b.textContent===${JSON.stringify(t)})`;
	const lim = async (n) => { await clica(...(await meio(`document.querySelectorAll(".uq-qda-limite button")[${n}]`))); return (await segs()).find((s) => s[0] === "B1").slice(1); };
	assert.deepEqual(await lim(2), [i1, i1 + 6]); assert.deepEqual(await lim(3), [i1, i1 + 11]); assert.deepEqual(await lim(1), [i1 + 7, i1 + 11]); ok("esticar e encolher palavra a palavra, com os botões da barra");
	await clica(...(await meio(bt("Ajustar limites")))); assert.ok(await J(`!!${bt("Cancelar")}`));
	await selecciona(i1, i1 + 11); assert.deepEqual((await segs()).filter((s) => s[0] === "B1"), [["B1", i1, i1 + 11]]); assert.equal(await J(`!!document.querySelector(".uq-qda-rapido")`), false); ok("botão «Ajustar limites» e nova selecção: ajusta logo, sem janela");
	await J("document.activeElement.blur()"); await tecla("Escape"); await selecciona(i1, i1 + 6);
	const ops = await J(`[...document.querySelectorAll(".uq-qda-rapido .uq-item")].map(x=>x.textContent)`); assert.ok(!ops[0].startsWith("Ajustar") && ops.some((x) => x.startsWith("Ajustar B1")), ops.slice(0, 4).join()); await tecla("Escape"); await tecla("Escape"); ok("seleccionar por cima de um código também oferece o ajuste");
	const [x2, y2] = await caixa(i1 + 3, i1 + 4); await clica(x2, y2); await tecla("Delete");
	assert.ok(!(await segs()).some((s) => s[0] === "B1")); ok("Delete retira o segmento activo");

	await selecciona(i1, i1 + 11); await S("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowDown", windowsVirtualKeyCode: 40 }); await escreve("cium"); await tecla("Enter", 8);
	assert.ok(await J(`!!document.querySelector(".uq-qda-rapido")`)); await escreve("ofic"); await tecla("Enter");
	assert.deepEqual((await segs()).filter((s) => s[1] === i1).map((s) => s[0]).sort(), ["A1", "B2"]); ok("Shift+Enter: dois códigos na mesma passagem");

	const il = TEXTO.indexOf("Linha 50"); await J(`document.querySelector(".uq-qda-nav").scrollTop = v.alcance([${il},${il + 5}]).getBoundingClientRect().top - 300`); await z(60);
	const r0 = await J(`document.querySelector(".uq-qda-nav").scrollTop`); await selecciona(il, il + 8);
	assert.ok(await J(`(()=>{const a=document.querySelector(".uq-qda-rapido").getBoundingClientRect(),b=document.querySelector(".uq-qda-nav").getBoundingClientRect();return a.top>=b.top&&a.top<b.bottom})()`), "janela visível");
	await tecla("Escape"); await tecla("Escape"); await selecciona(il, il + 8); await tecla("Escape"); await J("document.activeElement.blur()"); await tecla("i"); await z(100);
	assert.ok(r0 > 200 && Math.abs((await J(`document.querySelector(".uq-qda-nav").scrollTop`)) - r0) < 3, "o texto não salta"); assert.match(await disco("P/_codigos/fig.md") + (await disco("P/_codigos/tema.md")), /Linha 50/); ok("in vivo com i, a meio de um texto longo, sem o texto saltar");

	await z(600); const g = await disco(F);
	assert.match(g, /\| Início \| Fim \| Antes \| Depois \|/);
	await J(`disco[${JSON.stringify(F)}] += "| X-002 | tema | A1 | outra | de fora |\\n| ZZ | tema | A1 | perdida | m |\\n"`);
	await selecciona(il + 9, il + 11); await escreve("musi"); await tecla("Enter"); await z(700);
	const g2 = await disco(F); assert.ok(g2.includes("| de fora |") && g2.includes("| perdida |") && g2.includes("Gente:Músico"), g2); ok("ficheiro alterado por fora: ficam as duas versões");
	assert.equal(await J(`v.proj.propostas.get("eu").get("X-002")?.get("tema")?.length`), 1);

	await J(`document.querySelector(".uq-qda-nav").scrollTop = 0`); await z(60);
	await selecciona(iv, iv + 5); await escreve("oficio"); await J("v.recarregar(), 1"); await z(500);
	assert.equal(await J(`document.querySelector(".uq-qda-rapido input")?.value`), "oficio"); await tecla("Enter"); await z(700);
	assert.ok((await segs()).some((s) => s[0] === "A1" && s[1] === iv)); ok("uma recarga não fecha a janela a meio da escrita");
	await J(`atraso = 400, v.recarregar(), 1`); await z(60);
	await selecciona(0, 3); await escreve("ciu"); await tecla("Enter"); await z(1500); await J("atraso = 0");
	assert.ok((await segs()).some((s) => s[0] === "B2" && s[1] === 0) && (await disco(F)).includes("| B2 | bis |")); ok("codificar durante uma recarga não perde a codificação");

	await J("falhar = true"); await selecciona(4, 7); await escreve("ofic"); await tecla("Enter"); await z(600);
	assert.ok(await J(`avisos.some(a => a.includes("NÃO foi gravada"))`)); assert.match(await J(`document.querySelector(".uq-qda-gravacao").textContent`), /POR GUARDAR/); await J("falhar = false"); await z(2300); assert.equal(await J(`document.querySelector(".uq-qda-gravacao").textContent`), "✓ guardado");
	assert.ok((await segs()).some((s) => s[0] === "A1" && s[1] === 4) && (await disco(F)).split("\n").some((l) => l.includes("| A1 | bis | — | 4 | 7 |"))); ok("falha de escrita: avisa, guarda em memória e grava sozinho quando pode");

	await tecla("Escape"); await selecciona(iv, iv + 5); await tecla("Escape");
	const [ax, ay] = await meio(linhaCod("B1")); const [bx, by] = await caixa(iv + 2, iv + 3);
	await S("Input.setInterceptDrags", { enabled: false });
	await rato("mousePressed", ax, ay, 1); await rato("mouseMoved", ax - 20, ay + 5, 1); await rato("mouseMoved", bx, by, 1); await rato("mouseMoved", bx + 2, by, 1); await rato("mouseReleased", bx + 2, by); await z(200);
	const arr = (await segs()).some((s) => s[0] === "B1" && s[1] === iv && s[2] === iv + 5);
	console.log(arr ? "  ✓ arrastar um código para a passagem" : "  ? arrastar não foi exercitado neste navegador (confirmar à mão)");
	const V2 = "outra unidade / segundo verso. / terceiro verso / quarto verso";
	await tecla("Escape"); await J(`v.irPara(v.proj.registos.find(r=>r.id==="X-002"))`); await z(100);
	const linhas = () => J(`["outra","segundo","terceiro","quarto"].map(p=>{const i=v.texto.indexOf(p);const r=v.alcance([i,i+p.length]).getBoundingClientRect();return [Math.round(r.left),Math.round(r.top)]})`);
	const disp = await linhas(); assert.equal(new Set(disp.map((l) => l[1])).size, 4, "um verso por linha");
	const a2 = V2.indexOf("segundo");
	for (const [f, cod] of [[a2 + 16, "galant"], [a2 + 14, "ciume"], [a2 + 7, "musico"], [V2.indexOf("quarto"), "oficio"]]) { await selecciona(a2, f); await escreve(cod); await tecla("Enter"); await z(80); assert.deepEqual(await linhas(), disp, `codificar até ${f} não mexe nas linhas`); }
	ok("codificar não altera a disposição do texto, com 1 a 4 códigos");
	const graf = (nPer, nCasos) => J(`(()=>{const d=document.createElement("div");d.style.cssText="position:fixed;inset:0;width:1100px;overflow:auto;background:#fff;z-index:99";document.body.append(d);const ps=Array.from({length:${nPer}},(_,i)=>1900+i*10+"s");composicao(d,ps,["A"],Array.from({length:${nCasos}},(_,i)=>({caso:"C"+i,total:3,celulas:Object.fromEntries(ps.map(p=>[p,{A:3}]))})),k=>k);const s=[...d.querySelectorAll("svg")].map(x=>x.getBoundingClientRect());const o=[Math.max(...s.map(r=>r.height)),Math.max(...s.map(r=>r.right)),d.scrollHeight,d.querySelector("rect").getBoundingClientRect().width];d.remove();return o})()`);
	const [h1, , t1, b1] = await graf(1, 5); const [h12, d12, , b12] = await graf(12, 1);
	assert.ok(h1 < 230 && t1 <= 850, `um só período: barra com ${h1} px, cinco casos em ${t1} px`); assert.ok(d12 <= 1100 && Math.abs(b1 - b12) < 12, "a largura das barras não depende do número de períodos"); ok("composição com uma só barra cabe no ecrã");
	const est = await J(`(()=>{const d=document.createElement("div");d.className="uq-abas";d.innerHTML='<button class="uq-aba">a</button><button class="uq-aba uq-aba-activa">b</button>';document.body.append(d);const o=[...d.children].map(x=>getComputedStyle(x).backgroundColor);d.remove();return o})()`);
	assert.deepEqual(est, ["rgb(238, 238, 238)", "rgb(91, 63, 214)"], "separador activo destacado por cima do estilo do Obsidian"); ok("separador aberto destacado");
	// ---------- documentos ----------
	const NOTA = "---\nquem: Ana\n---\n\n# Conversa\n\n**Ana:** Aprendi com o mestre da banda, ao serão.\n\nDepois veio o baile. Depois veio o baile outra vez.\n";
	await J(`(()=>{disco["D/_projecto.md"]=${JSON.stringify("---\nuniqda: 1\nnome: Docs\nso_folhas: false\ncampos:\n  - {id: quem, nome: Quem, tipo: texto, papel: caso}\n  - {id: tema, nome: Tema, tipo: codigo, livro: tema, multiplo: true}\n  - {id: ur, nome: UR, tipo: texto, papel: texto}\ncodificadores:\n  - {id: eu, nome: Eu, tipo: humano, papel: final}\n---\n")};disco["D/_codigos/tema.md"]=disco["P/_codigos/tema.md"];disco["Notas/A.md"]=${JSON.stringify(NOTA)};v.plugin.definicoes.activo="D";return v.recarregar()})()`);
	await z(300);
	assert.match(await J(`document.querySelector(".uq-qda-nav").textContent`), /juntar nota/, "projecto vazio diz o que fazer");
	await J(`v.juntar({nota:"Notas/A.md"})`); await z(300);
	assert.match(await disco("D/_projecto.md"), /nota: Notas\/A.md/);
	assert.equal(await J(`document.querySelector(".uq-qda-texto").innerText.includes("**")`), false, "sinais do Markdown escondidos"); ok("juntar uma nota do vault e lê-la formatada");
	const pos = (s, k = 0) => J(`(()=>{let i=v.texto.indexOf(${JSON.stringify(s)});for(let k=${k};k--;)i=v.texto.indexOf(${JSON.stringify(s)},i+1);return i})()`);
	const FD = "D/_codificadores/eu.md";
	const codifica = async (s, k, q) => { const i = await pos(s, k); await selecciona(i, i + s.length); await escreve(q); await tecla("Enter"); await z(120); };
	await codifica("mestre da banda", 0, "ofic"); await codifica("Depois veio o baile", 1, "galant");
	const dois = await J(`v.meusSegmentos().map(s=>[s.codigo,v.texto.slice(s.ini,s.fim),s.ini])`);
	assert.deepEqual(dois.map((x) => x.slice(0, 2)).sort(), [["A1", "mestre da banda"], ["B1", "Depois veio o baile"]]);
	assert.equal(dois.find((x) => x[0] === "B1")[2], await pos("Depois veio o baile", 1));
	assert.equal(await disco("Notas/A.md"), NOTA, "a nota não foi tocada"); ok("codificar um documento inteiro, sem alterar a nota");
	await J(`disco["Notas/A.md"]=disco["Notas/A.md"].replace("mestre da banda","velho mestre da banda").replace(/Depois veio o baile outra vez\\./,""),v.recarregar()`); await z(400);
	const av = () => J(`document.querySelector(".uq-qda-avisos")?.textContent ?? ""`);
	assert.match(await disco(FD), /Depois veio o baile/);
	await J(`disco["Notas/A.md"]=${JSON.stringify(NOTA)}.replace("mestre da banda","mestre velho da banda"),v.recarregar()`); await z(400);
	assert.match(await av(), /1 com texto alterado/); await clica(...(await meio(`[...document.querySelectorAll(".uq-qda-avisos button")].find(b=>b.textContent.includes("alterado"))`))); await z(150);
	assert.match(await disco(FD), /mestre velho da banda/); assert.equal(await av(), ""); ok("transcrição corrigida: avisa e aceita o texto novo");
	await J(`disco["Notas/A.md"]=${JSON.stringify(NOTA)}.replace("Aprendi com o mestre da banda, ao serão.","Outra frase qualquer."),v.recarregar()`); await z(400);
	assert.match(await av(), /⚠ A1: «mestre velho da banda»/);
	const iq = await pos("Outra frase"); await selecciona(iq, iq + 11); await tecla("Escape");
	await J(`v.sel=[${iq},${iq + 11}],document.querySelector(".uq-qda-avisos .uq-chip").click(),menus.at(-1).itens[0].cb()`); await z(150);
	assert.match(await disco(FD), /\| A1 \| Outra frase \|/); assert.equal(await av(), ""); ok("passagem desligada: fica guardada e religa-se");
	await J(`disco[${JSON.stringify(FD)}]=${JSON.stringify("---\ncodificador: eu\n---\n\n| Unidade | Campo | Código | Citação | Motivo | Estado | Unidade original |\n|:--|:--|:--|:--|:--|:--|:--|\n| A | tema | A1 | Outra frase | — | por confirmar | orig um |\n| A | tema | B1 | Outra frase | — | por confirmar | orig um |\n| A | tema | B2 | outra vez | — | por confirmar | orig dois |\n")},v.recarregar()`); await z(400);
	assert.match(await av(), /2 por confirmar/); await clica(...(await meio(`document.querySelector(".uq-qda-seguinte")`)));
	assert.match(await J(`document.querySelector(".uq-qda-original").textContent`), /orig um/);
	await J("document.activeElement.blur()"); await tecla("Enter"); await z(150);
	assert.match(await av(), /1 por confirmar/); assert.equal((await disco(FD)).split("por confirmar").length - 1, 1); assert.match(await J(`document.querySelector(".uq-qda-original").textContent`), /orig dois/);
	await tecla("Enter"); await z(150); assert.equal(await av(), ""); assert.match(await disco(FD), /orig dois/); ok("confirmar passagens com Enter, uma a seguir à outra");
	// ---------- importar e gerir códigos ----------
	const FT = "D/_codigos/tema.md", FD2 = "D/_codificadores/eu.md";
	const conf = async () => { await clica(...(await meio(`document.querySelector(".uq-confirmar")`))); await z(300); };
	await J(`disco[${JSON.stringify(FD2)}]=${JSON.stringify("| Unidade | Campo | Código | Citação | Motivo |\n|:--|:--|:--|:--|:--|\n| A | tema | A1 | Outra frase | um |\n| A | tema | B1 | Outra frase | dois |\n| A | tema | B2 | outra vez | — |\n")},v.recarregar()`); await z(400);
	const livroAntes = await disco(FT), codAntes = await disco(FD2);
	await clica(...(await meio(`document.querySelector(".uq-qda-importar")`)));
	await J(`janela.contentEl.querySelector("textarea").value=${JSON.stringify("| Código | Nome | Critério |\n|:--|:--|:--|\n| B | Amores | outro nome |\n| F | Festa | baile e bodo |\n| F1 | Bodo | |\n")}`);
	await clica(...(await meio(`[...janela.contentEl.querySelectorAll("button")].find(b=>b.textContent==="Ler o texto colado")`)));
	assert.match(await J(`janela.contentEl.textContent`), /2 novos · 1 diferentes/); assert.equal(await J(`document.querySelector(".uq-imp-ok").textContent`), "Importar 2 códigos");
	await clica(...(await meio(`document.querySelector(".uq-imp-titulo")`))); assert.equal(await J(`document.querySelectorAll(".uq-imp-linha").length`), 3); assert.match(await J(`janela.contentEl.textContent`), /nome: «Amor» → «Amores»/);
	if (process.env.UNIQDA_FOTO2) writeFileSync(process.env.UNIQDA_FOTO2, Buffer.from((await S("Page.captureScreenshot")).data, "base64"));
	await clica(...(await meio(`document.querySelector(".uq-imp-ok")`))); await z(400);
	assert.match(await disco(FT), /\| F1 \| Bodo \| F \|/); assert.match(await disco(FT), /\| B \| Amor \|/); assert.ok(await J(`!!${linhaCod("F1")}`)); ok("importar uma tabela colada: mostra a diferença e junta só os novos");
	await clica(...(await meio(`document.querySelector(".uq-qda-anular-gestao")`))); await z(400); assert.equal(await disco(FT), livroAntes); ok("anular a importação");
	await J(`resposta=${JSON.stringify(JSON.stringify({ codigos: [{ codigo: "Mestre", nome: "Mestre", pai: "", descricao: "", frase: "o código Mestre" }, { codigo: "Inventado", nome: "Inventado", pai: "", descricao: "", frase: "nada disto" }] }))},v.abrirImportar().ler("p.md","Usa-se o código Mestre para quem ensina.")`);
	await clica(...(await meio(`[...janela.contentEl.querySelectorAll("button")].find(b=>b.textContent==="Gemini")`))); await z(200);
	assert.equal(await J(`document.querySelector(".uq-imp-ok").textContent`), "Importar 1 código"); assert.match(await J(`janela.contentEl.textContent`), /não está no protocolo/); await J(`janela.close()`); ok("modelo: um código sem frase no protocolo vem assinalado e por marcar");
	await J(`v.gerir("tema",{tipo:"fundir",de:"A1",em:"B1"})`); await z(200);
	assert.match(await J(`janela.contentEl.textContent`), /1 codificação de «eu»/); assert.equal(await disco(FD2), codAntes, "nada se grava antes de confirmar"); await conf();
	assert.match(await disco(FD2), /\| B1 \| Outra frase \| dois · um \|/); assert.ok(!(await disco(FT)).includes("| A1 |")); ok("fundir dois códigos, com confirmação");
	await J("document.activeElement.blur()"); await tecla("z", 2); await z(400); assert.equal(await disco(FD2), codAntes); assert.equal(await disco(FT), livroAntes); ok("Ctrl+Z anula a fusão");
	const [mx, my] = await meio(linhaCod("A1")), [nx, ny] = await meio(linhaCod("B"));
	await rato("mousePressed", mx, my, 1); await rato("mouseMoved", mx - 5, my + 6, 1); await rato("mouseMoved", nx, ny, 1); await rato("mouseMoved", nx + 2, ny, 1); await rato("mouseReleased", nx + 2, ny); await z(300);
	assert.match(await J(`janela.titleEl.textContent`), /Mover A1 para B/); await conf(); assert.match(await disco(FT), /\| A1 \| Ofício \| B \|/); ok("arrastar um código para dentro de outro");
	await J(`(()=>{const s=v.meusSegmentos().find(x=>x.codigo==="B2");v.menuSegmento(new MouseEvent("x"),s);menus.at(-1).itens.find(i=>i.t.startsWith("Mudar para outro")).cb();janela.onChooseItem(janela.getItems().find(x=>x.includes("A1")))})()`); await z(200);
	assert.match(await disco(FD2), /\| A1 \| outra vez \|/); assert.ok(!(await disco(FD2)).includes("| B2 |")); ok("passar uma passagem para outro código");
	// ---------- sugestões ----------
	const FE = "P/_codificadores/eu.md", FS = "P/_codificadores/sugestoes-gemini.md", FR = "P/_revisao/recusas.md";
	const nav2 = (t) => `[...document.querySelectorAll("button")].find(b=>b.textContent.includes(${JSON.stringify(t)}))`;
	const proj0 = await disco("P/_projecto.md");
	await J(`(()=>{disco[${JSON.stringify(FE)}]=${JSON.stringify("| Unidade | Campo | Código | Citação | Motivo |\n|:--|:--|:--|:--|:--|\n| X-002 | tema | A1 | outra unidade | meu |\n")};plugin.definicoes.activo="P"})()`); await J("v.recarregar()"); await z(300);
	await J(`v.irPara(v.proj.registos.find(r=>r.id==="X-002"))`);
	const sug = (codigo, citacao, campo = "tema") => ({ texto: "T1", campo, codigo, citacao, motivo: "porque " + codigo });
	await J(`demora=400;resposta=${JSON.stringify(JSON.stringify({ passagens: [sug("A1", "outra unidade"), sug("B1", "segundo verso."), sug("B2", "terceiro verso"), sug("Gente:Músico", "quarto verso", "fig"), sug("B1", "não existe")] }))}`);
	await clica(...(await meio(`document.querySelector(".uq-sug-abrir")`))); await z(100);
	assert.match(await J(`document.querySelector(".uq-sug-custo").textContent`), /1 pedido, /); assert.ok(!(await disco(FS)), "nada se envia sem carregar em Enviar");
	await clica(...(await meio(`document.querySelector(".uq-sug-ok")`))); await z(150); assert.match(await J(`document.querySelector(".uq-sug-progresso").textContent`), /0 de 1/); await z(900);
	assert.ok(!(await J("pedido")).includes("| meu") && (await J("pedido")).includes("segundo verso")); assert.match(await disco("P/_projecto.md"), /sugestoes-gemini/); assert.match(await J("avisos.at(-1)"), /4 sugestões novas\. 1 deitadas fora/);
	const original = await disco(FS), meu0 = await disco(FE); assert.match(original, /\| B1 \| segundo verso\. \| porque B1 \|/); assert.ok(!meu0.includes("B1"), "nenhuma sugestão entra sozinha na minha codificação"); ok("sugerir: mostra o tamanho, grava à parte e não toca na minha codificação");
	assert.match(await J(`document.querySelector(".uq-prop-comecar").textContent`), /3 propostas por decidir/); await clica(...(await meio(`document.querySelector(".uq-prop-comecar")`)));
	assert.equal(await J(`[...document.querySelectorAll(".uq-qda-em-decisao")].map(e=>e.textContent).join("")`), "segundo verso."); assert.match(await J(`document.querySelector(".uq-qda-barra-prop").textContent`), /1 de 3.*porque B1/);
	if (process.env.UNIQDA_FOTO3) writeFileSync(process.env.UNIQDA_FOTO3, Buffer.from((await S("Page.captureScreenshot")).data, "base64"));
	await J("document.activeElement.blur()"); await tecla("Enter"); await z(200); assert.match(await disco(FE), /\| B1 \| segundo verso\. \| adoptado de sugestoes-gemini \|/); assert.equal(await J(`[...document.querySelectorAll(".uq-qda-em-decisao")].map(e=>e.textContent).join("")`), "terceiro verso"); ok("Enter aceita e avança para a seguinte");
	await clica(...(await meio(`document.querySelector(".uq-prop-recusar")`))); await z(200); assert.match(await disco(FR), /\| B2 \| terceiro verso \|/); assert.ok(!(await disco(FE)).includes("B2")); assert.match(await J(`document.querySelector(".uq-prop-comecar").textContent`), /1 proposta/); ok("recusar fica registado à parte");
	await J("document.activeElement.blur()"); await tecla("z", 2); await z(250); assert.match(await J(`document.querySelector(".uq-prop-comecar").textContent`), /2 propostas/); await tecla("z", 2); await z(250); assert.match(await J(`document.querySelector(".uq-prop-comecar").textContent`), /3 propostas/); assert.ok(!(await disco(FE)).includes("B1")); ok("Ctrl+Z anula a recusa e depois a aceitação");
	await clica(...(await meio(`document.querySelector(".uq-prop-comecar")`))); await clica(...(await meio(`document.querySelector(".uq-prop-outro")`))); await J(`janela.onChooseItem(janela.getItems().find(x=>x.startsWith("A:A1")||x.includes("A1")))`); await z(250); assert.match(await disco(FE), /\| A1 \| segundo verso\. \| a partir de B1, proposto por sugestoes-gemini \|/); assert.match(await disco(FR), /\| B1 \|/); ok("aceitar a passagem com outro código");
	await clica(...(await meio(`document.querySelector(".uq-prop-todas")`))); await clica(...(await meio(`document.querySelector(".uq-confirmar")`))); await z(250); assert.equal(await J(`!!document.querySelector(".uq-prop-comecar")`), false); assert.equal(await disco(FS), original, "o ficheiro do modelo conserva a proposta original"); ok("recusar todas; o ficheiro do modelo fica igual");
	// parar a meio
	await J("demora=600"); await clica(...(await meio(`document.querySelector(".uq-sug-abrir")`))); await clica(...(await meio(`document.querySelector(".uq-sug-ok")`))); await z(150); await clica(...(await meio(nav2("Parar")))); await z(900); assert.match(await J("avisos.at(-1)"), /cancelado/); assert.equal(await disco(FS), original); ok("parar a leitura");
	// às cegas
	await J(`disco["P/_projecto.md"]=disco["P/_projecto.md"].replace("codificadores:","codificadores:\\n  - {id: rita, nome: Rita, tipo: humano, papel: decide}")`); await J(`v.mudarPessoa("rita")`); await z(400);
	assert.equal(await J(`document.querySelector(".uq-qda-quem").value`), "rita"); assert.equal(await J(`document.querySelectorAll(".uq-qda-topo .uq-qda-togg, .uq-sug-abrir, .uq-qda-faixa").length`), 0); assert.ok(!(await J(`document.querySelector(".uq-qda-topo").textContent`)).includes("Sincronizar"));
	const euAntes = await disco(FE); await J(`v.codificar(v.itens().find(i=>i.codigo.codigo==="B2"),[0,13])`); await z(200); assert.match(await disco("P/_codificadores/rita.md"), /\| X-002 \| tema \| B2 \| outra unidade \|/); assert.equal(await disco(FE), euAntes); await J(`v.gerir("tema",{tipo:"renomear",de:"B2",para:"Z"})`); assert.match(await J("avisos.at(-1)"), /só se alteram na codificação final/); ok("outra pessoa codifica às cegas, no seu ficheiro");
	await J(`v.mudarPessoa("eu")`); await z(400); assert.match(await J(`document.querySelector(".uq-qda-topo").textContent`), /Mostrar propostas: .*Rita/); await J(`disco["P/_projecto.md"]=${JSON.stringify(proj0)}`);
	assert.deepEqual(falhas, [], "sem excepções na página");
	if (process.env.UNIQDA_FOTO) { await selecciona(iv, iv + 13); await escreve("b"); writeFileSync(process.env.UNIQDA_FOTO, Buffer.from((await S("Page.captureScreenshot")).data, "base64")); }
	console.log("OK — interface de codificação");
} catch (e) { mau = e; } finally { proc.kill(); await z(300); try { rmSync(dir, { recursive: true, force: true }); } catch { /* perfil ainda em uso */ } }
if (mau) { console.error(mau); process.exit(1); }
process.exit(0);
