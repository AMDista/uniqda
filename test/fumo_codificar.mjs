// Teste de fumo da vista de codificação: desenha a vista num DOM simulado (linkedom), com um
// substituto mínimo da API do Obsidian, sobre um projecto real ou de teste, e exercita as acções
// principais (navegar, codificar a unidade inteira, retirar, gravar). Uso:
//   node test/fumo_codificar.mjs [<vault> <pasta-do-projecto>]
import { build } from "esbuild";
import { parseHTML } from "linkedom";
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, mkdtempSync, cpSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const aqui = dirname(fileURLToPath(import.meta.url));
const saida = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uniqda-fumo-"));

// substituto do módulo obsidian
const stub = `
export class ItemView { constructor(leaf){ this.leaf=leaf; this.contentEl=document.createElement("div"); this.app=globalThis.__app; } registerDomEvent(el,t,f){ el.addEventListener(t,f); } }
export class Modal { constructor(app){ this.app=app; this.titleEl=document.createElement("div"); this.contentEl=document.createElement("div"); } open(){ globalThis.__modais.push(this); this.onOpen&&this.onOpen(); } close(){} }
export class FuzzySuggestModal extends Modal { setPlaceholder(){} }
export class Notice { constructor(m){ globalThis.__avisos.push(String(m)); } }
export class Menu { constructor(){ this.itens=[]; globalThis.__menus.push(this); } addItem(f){ const it={ t:"", cb:null, setTitle(x){this.t=x;return this}, setIcon(){return this}, onClick(c){this.cb=c;return this} }; f(it); this.itens.push(it); return this; } addSeparator(){ return this; } showAtMouseEvent(){} }
export class Setting { constructor(el){ this.el=el; } setName(){return this} setDesc(){return this}
  addText(f){ const t={ inputEl:document.createElement("input"), setValue(){return this}, onChange(){return this}, setDisabled(){return this} }; f(t); return this; }
  addTextArea(f){ const t={ inputEl:document.createElement("textarea"), setValue(){return this}, onChange(){return this} }; f(t); return this; }
  addDropdown(f){ const d={ addOption(){return this}, setValue(){return this}, onChange(){return this}, setDisabled(){return this} }; f(d); return this; }
  addColorPicker(f){ const d={ setValue(){return this}, onChange(){return this} }; f(d); return this; }
  addButton(f){ const b={ setButtonText(){return this}, setCta(){return this}, onClick(){return this} }; f(b); return this; } }
export class WorkspaceLeaf {}
export class Plugin {} export class TFile {} export class App {}
`;
writeFileSync(join(saida, "obsidian.mjs"), stub);
await build({
	entryPoints: [join(aqui, "../src/vista_qda.ts")], bundle: true, platform: "node", format: "cjs", outfile: join(saida, "vq.cjs"), logLevel: "error",
	plugins: [{ name: "obs", setup(b) { b.onResolve({ filter: /^obsidian$/ }, () => ({ path: join(saida, "obsidian.mjs") })); } }],
});

// DOM simulado com as extensões do Obsidian
const { window, document } = parseHTML("<!doctype html><html><body></body></html>");
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, Node: window.Node });
Object.defineProperty(window.HTMLSelectElement.prototype, "value", { get() { return this._v ?? ""; }, set(v) { this._v = v; }, configurable: true });
window.requestAnimationFrame = (f) => setTimeout(f, 0);
window.setTimeout = setTimeout; window.clearTimeout = clearTimeout;
window.getSelection = () => ({ isCollapsed: true, rangeCount: 0, removeAllRanges() {} });
document.createRange = () => ({ setStart() {}, setEnd() {}, getClientRects: () => [{ top: 10, bottom: 30 }] });
const P = window.HTMLElement.prototype;
const cria = function (tag, o = {}) {
	const el = document.createElement(tag);
	if (typeof o === "string") o = { cls: o };
	if (o.cls) el.className = o.cls;
	if (o.text !== undefined) el.textContent = o.text;
	for (const k of ["type", "placeholder", "value", "href"]) if (o[k] !== undefined) el.setAttribute(k, o[k]);
	this.appendChild(el);
	return el;
};
P.createEl = cria;
P.createDiv = function (o) { return cria.call(this, "div", o); };
P.createSpan = function (o) { return cria.call(this, "span", o); };
P.empty = function () { while (this.firstChild) this.removeChild(this.firstChild); };
P.setText = function (t) { this.textContent = t; };
P.setAttr = function (k, v) { this.setAttribute(k, v); };
P.addClass = function (c) { this.classList.add(c); };
P.toggleClass = function (c, b) { this.classList.toggle(c, b); };
P.appendText = function (t) { this.appendChild(document.createTextNode(t)); };
P.getBoundingClientRect = () => ({ top: 0, bottom: 100, left: 0, right: 100 });
P.scrollIntoView = () => {};
globalThis.__avisos = []; globalThis.__menus = []; globalThis.__modais = [];

// projecto: o indicado, ou uma cópia do vault de teste dos libretos
let [vaultOrig, pasta] = process.argv.slice(2);
vaultOrig ??= join(process.env.HOME, "Projetos/uniqda-teste");
pasta ??= "Libretos";
if (!existsSync(join(vaultOrig, pasta, "_projecto.md"))) {
	console.log(`Sem projecto em ${join(vaultOrig, pasta)}: fumo saltado.`);
	process.exit(0);
}
const vault = join(saida, "vault");
cpSync(join(vaultOrig, pasta), join(vault, pasta), { recursive: true });
const N = (await import(pathToFileURL(join(saida, "vq.cjs")).href)).default;
const { carregarProjeto } = (await import(pathToFileURL(await (async () => { const o = join(saida, "n.cjs"); await build({ entryPoints: [join(aqui, "../src/nucleo.ts")], bundle: true, platform: "node", format: "cjs", outfile: o, logLevel: "error" }); return o; })()).href)).default;
const lista = (p) => { const out = []; const anda = (r) => { const a = join(vault, r); if (!existsSync(a)) return; for (const f of readdirSync(a, { withFileTypes: true })) { const x = `${r}/${f.name}`; if (f.isDirectory()) anda(x); else if (f.name.endsWith(".md")) out.push(x); } }; anda(p); return out; };
const fs = { async ler(c) { try { return readFileSync(join(vault, c), "utf8"); } catch { return null; } }, async listar(p, rec) { return lista(p).filter((x) => rec || !x.slice(p.length + 1).includes("/")); } };
const escritos = [];
const plugin = {
	modelos: () => [],
	definicoes: { activo: pasta },
	carregar: (p) => carregarProjeto(fs, p),
	lerFicheiro: (c) => fs.ler(c),
	async escreverFicheiro(c, t) { mkdirSync(dirname(join(vault, c)), { recursive: true }); writeFileSync(join(vault, c), t); escritos.push(c); },
	async transformarFicheiro(c, f) { const t = f(await fs.ler(c)); await plugin.escreverFicheiro(c, t); return t; },
	abrirCodificar() {},
};
globalThis.__app = { workspace: { getActiveViewOfType: () => null } };
const v = new N.VistaCodificar({}, plugin);
await v.onOpen();
await new Promise((r) => setTimeout(r, 20));
const raiz = v.contentEl;
const conta = (sel) => raiz.querySelectorAll(sel).length;
console.log(`documentos: ${conta(".uq-qda-docs .uq-item")}, códigos: ${conta(".uq-qda-codigo")}, faixas: ${conta(".uq-qda-faixa")}`);
assert.ok(conta(".uq-qda-docs .uq-item") > 0, "lista de documentos desenhada");
assert.ok(conta(".uq-qda-codigo") > 0, "sistema de códigos desenhado");
assert.ok(raiz.querySelector(".uq-qda-texto").textContent.length > 0, "texto da unidade desenhado");

// sem codificador final: botão para o criar
const criar = [...raiz.querySelectorAll(".uq-qda-topo button")].find((b) => /Criar a minha/.test(b.textContent));
if (criar) {
	criar.onclick();
	await new Promise((r) => setTimeout(r, 50));
	assert.match(readFileSync(join(vault, pasta, "_projecto.md"), "utf8"), /papel: final/);
	console.log("codificador final criado");
}
// aplicar o primeiro código folha à unidade inteira (clique sem selecção)
const folha = [...raiz.querySelectorAll(".uq-qda-codigo")].find((x) => !x.classList.contains("uq-qda-ramo"));
folha.querySelector(".uq-qda-inteira").onclick({ stopPropagation() {} });
await new Promise((r) => setTimeout(r, 600));
const fin = [...escritos].reverse().find((c) => c.includes("_codificadores/"));
assert.ok(fin, "a codificação foi gravada: " + escritos.join(", "));
const txt = readFileSync(join(vault, fin), "utf8");
console.log("gravado:", fin, txt.split("\n").filter((l) => /^\| [A-Z]/.test(l)).slice(0, 2).join(" / "));
assert.ok(conta(".uq-qda-faixa") >= 1, "faixa desenhada para o código aplicado");
// retirar pelo mesmo clique
const de = [...raiz.querySelectorAll(".uq-qda-codigo")].find((x) => x.classList.contains("uq-qda-aqui"));
assert.ok(de, "o código aparece marcado na unidade");
de.querySelector(".uq-qda-inteira").onclick({ stopPropagation() {} });
await new Promise((r) => setTimeout(r, 600));
assert.equal(conta(".uq-qda-codigo.uq-qda-aqui"), 0, "retirado");
// navegar, menus e propostas
for (const b of raiz.querySelectorAll(".uq-qda-navcab button")) b.onclick();
const tog = raiz.querySelector(".uq-qda-togg input");
if (tog) { tog.checked = true; tog.onchange(); await new Promise((r) => setTimeout(r, 20)); console.log(`faixas com propostas: ${conta(".uq-qda-faixa")}`); assert.ok(conta(".uq-qda-proposta") > 0, "propostas na margem"); }
const faixa = raiz.querySelector(".uq-qda-faixa");
if (faixa) { faixa.onclick({}); assert.ok(__menus.at(-1).itens.length > 0, "menu do segmento"); }
folha.oncontextmenu({ preventDefault() {} });
assert.ok(__menus.at(-1).itens.some((i) => /Novo subcódigo/.test(i.t)), "menu do código");
// sincronizar: abre confirmação
const sinc = [...raiz.querySelectorAll(".uq-qda-topo button")].find((b) => /Sincronizar/.test(b.textContent));
await sinc.onclick();
console.log("avisos:", __avisos.slice(-2).join(" | "));
console.log("OK — fumo da vista de codificação");
