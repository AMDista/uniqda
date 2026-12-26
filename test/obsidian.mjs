// Ensaio dentro do Obsidian verdadeiro, com perfil e vault temporários e sem janela. Não toca em nenhum vault
// nem no perfil do utilizador. Uso: npm run test:obsidian   (UNIQDA_FOTOS=<pasta> guarda fotografias)
import { spawn, execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = [process.env.UNIQDA_OBSIDIAN, "/usr/bin/obsidian"].find((x) => x && existsSync(x));
if (!bin) { console.log("Sem Obsidian: ensaio saltado."); process.exit(0); }
const T = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "uq-obs-"));
const [vault, perfil] = [join(T, "vault"), join(T, "perfil")];
const plug = join(vault, ".obsidian/plugins/uniqda");
mkdirSync(plug, { recursive: true }); mkdirSync(perfil);
execFileSync("node", [join(raiz, "scripts/uniqda.cjs"), "novo", "Exemplo", "--exemplo", "--raiz", vault]);
for (const f of ["main.js", "manifest.json", "styles.css"]) copyFileSync(join(raiz, f), join(plug, f));
writeFileSync(join(vault, ".obsidian/community-plugins.json"), '["uniqda"]');
writeFileSync(join(plug, "data.json"), '{"activo":"Exemplo"}');
writeFileSync(join(perfil, "obsidian.json"), JSON.stringify({ vaults: { a1b2c3d4e5f60718: { path: vault, ts: Date.now(), open: true } }, updateDisabled: true }));
const porta = 9850 + Math.floor(Math.random() * 100);
// com UNIQDA_MODELO=gemini|opus faz também um pedido verdadeiro, pela conta de quem corre, com o texto inventado
const modelo = process.env.UNIQDA_MODELO;
const env = { ...process.env, ...(modelo ? {} : { XDG_CONFIG_HOME: join(T, "cfg"), HOME: T }) };
delete env.WAYLAND_DISPLAY; delete env.DISPLAY;
const proc = spawn(bin, [`--user-data-dir=${perfil}`, `--remote-debugging-port=${porta}`, "--ozone-platform=headless", "--headless", "--disable-gpu", "--no-sandbox"], { env, stdio: "pipe", detached: true });
let saida = ""; for (const s of [proc.stdout, proc.stderr]) s.on("data", (d) => (saida += d));
const z = (ms) => new Promise((r) => setTimeout(r, ms));
let mau = null;
try {
	let alvo;
	for (let i = 0; i < 80 && !alvo; i++) { try { alvo = (await (await fetch(`http://127.0.0.1:${porta}/json`)).json()).find((x) => x.type === "page" && x.url.startsWith("app://")); } catch { /* a arrancar */ } if (!alvo) await z(250); }
	if (!alvo) throw new Error("o Obsidian não arrancou:\n" + saida.slice(-1500));
	const ws = new WebSocket(alvo.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
	let n = 0; const espera = new Map(), falhas = [];
	ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { espera.get(m.id)(m.result ?? m); espera.delete(m.id); } else if (m.method === "Runtime.exceptionThrown") falhas.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); };
	const S = (method, params = {}) => new Promise((r) => { espera.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); });
	const J = async (e) => { const r = await S("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description + "\n" + e); return r.result.value; };
	const ate = async (e, que, t = 60) => { for (let i = 0; i < t; i++) { if (await J(e).catch(() => false)) return; await z(200); } throw new Error("não aconteceu: " + que + "\n" + (await J("document.body.innerText.slice(0,800)"))); };
	const foto = async (f) => { if (process.env.UNIQDA_FOTOS) { mkdirSync(process.env.UNIQDA_FOTOS, { recursive: true }); writeFileSync(join(process.env.UNIQDA_FOTOS, f), Buffer.from((await S("Page.captureScreenshot")).data, "base64")); } };
	const clica = async (sel) => { const [x, y] = await J(`(()=>{const e=${sel};if(!e)throw new Error("falta");e.scrollIntoView({block:"nearest"});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()`); for (const [type, buttons] of [["mousePressed", 1], ["mouseReleased", 0]]) await S("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 }); await z(300); };
	const ok = (m) => console.log("  ✓ " + m);
	const menu = async (t) => { await clica(`document.querySelector(".uq-mais")`); await clica(`[...document.querySelectorAll(".menu .menu-item")].find(e=>e.textContent.includes(${JSON.stringify(t)}))`); await z(400); };
	const esc = async () => { for (const type of ["keyDown", "keyUp"]) await S("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await z(300); assert.equal(await J(`document.querySelectorAll(".modal").length`), 0, "Esc fecha a janela"); };
	const ler = (f) => readFileSync(join(vault, f), "utf8");
	await S("Runtime.enable"); await S("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
	await ate("!!window.app?.workspace?.layoutReady", "abrir o vault");
	await J("app.plugins.setEnable(true)"); await J(`app.plugins.plugins.uniqda ? 1 : app.plugins.enablePlugin("uniqda")`);
	await ate("!!app.plugins.plugins.uniqda", "carregar o plugin");
	await J(`document.querySelectorAll(".modal-close-button").forEach(b=>b.click())`);
	console.log((await J("document.title.split(' - ').pop()")) + ", plugin " + (await J("app.plugins.plugins.uniqda.manifest.version"))); ok("o plugin carrega");
	await J(`app.commands.executeCommandById("uniqda:abrir-uniqda")`); await ate(`!!document.querySelector(".uq-aba")`, "abrir a vista");
	for (const a of await J(`[...document.querySelectorAll(".uq-aba")].map(b=>b.textContent)`)) { await clica(`[...document.querySelectorAll(".uq-aba")].find(b=>b.textContent===${JSON.stringify(a)})`); assert.ok(await J(`document.querySelector(".uq-centro").childElementCount>0`), a); }
	ok("todos os separadores se desenham"); await clica(`[...document.querySelectorAll(".uq-aba")].find(b=>b.textContent==="Acordo")`); await foto("obs_acordo.png");
	const nota = ler("Exemplo/documentos/Entrevista Ana.md"), eu = ler("Exemplo/_codificadores/investigador.md");
	await J(`app.commands.executeCommandById("uniqda:abrir-codificar")`); await ate(`!!document.querySelector(".uq-qda-quem")`, "abrir a codificação"); await z(500); await foto("obs_codificar.png");
	assert.ok(await J(`!!document.querySelector(".uq-sug-abrir")`)); await clica(`document.querySelector(".uq-sug-abrir")`); assert.match(await J(`document.querySelector(".uq-sug-custo").textContent`), /pedido/); await foto("obs_sugerir.png"); await esc(); ok("a janela de sugestões abre e diz o tamanho (nada se envia)");
	await J(`(async()=>{const v=app.workspace.getLeavesOfType("uniqda-codificar")[0].view;const i=v.texto.indexOf("Ele tocava bombardino");v.codificar(v.itens().find(x=>x.codigo.codigo==="A1"),[i,i+21])})()`); await z(800);
	assert.match(ler("Exemplo/_codificadores/investigador.md"), /\| A1 \| Ele tocava bombardino \|/); await J(`app.commands.executeCommandById("uniqda:anular-codificacao")`); await z(800); assert.ok(!ler("Exemplo/_codificadores/investigador.md").includes("| Ele tocava bombardino |")); ok("codificar grava no disco e Ctrl+Z desfaz");
	if (modelo) {
		await clica(`document.querySelector(".uq-sug-abrir")`); await clica(`[...document.querySelectorAll(".modal label")].find(l=>l.textContent.trim().toLowerCase().includes(${JSON.stringify(modelo)})).querySelector("input")`); await clica(`document.querySelector(".uq-sug-ok")`);
		const t0 = Date.now(); await z(500); await ate(`!document.querySelector(".uq-sug-progresso")`, "o modelo acabar", 900);
		console.log(`    ${Math.round((Date.now() - t0) / 1000)} s: ${await J(`[...document.querySelectorAll(".notice")].map(n=>n.textContent).join(" | ")`)}`); await foto("obs_modelo.png");

		assert.match(ler(`Exemplo/_codificadores/sugestoes-${modelo}.md`), /\| Ana \| tema \| [A-D]/); assert.equal(ler("Exemplo/_codificadores/investigador.md").includes("sugestoes"), false); ok(`o ${modelo} respondeu dentro do Obsidian, e nada entrou sozinho na codificação`);
	}
	await J(`app.commands.executeCommandById("uniqda:abrir-uniqda")`); await z(500);
	await menu("Exportar"); await foto("obs_exportar.png"); await clica(`document.querySelector(".uq-tr-qdpx")`); await z(1200);
	const q = readdirSync(join(vault, "Exemplo/_exportacoes")).find((f) => f.endsWith(".qdpx")); assert.ok(q); ok("exportar QDPX para o disco: " + q);
	await menu("Importar"); await J(`(async()=>{const b=await app.vault.adapter.readBinary("Exemplo/_exportacoes/"+${JSON.stringify(q)});const i=document.querySelector('.modal input[type=file]');const d=new DataTransfer();d.items.add(new File([b],"x.qdpx"));i.files=d.files;i.dispatchEvent(new Event("change"))})()`); await ate(`!!document.querySelector(".uq-tr-criar")`, "ler o QDPX"); await foto("obs_importar.png"); await clica(`document.querySelector(".uq-tr-criar")`); await z(2500);
	const novo = await J("app.plugins.plugins.uniqda.definicoes.activo"); assert.match(novo, /banda de Vale Fundo/); assert.equal(ler(`${novo}/documentos/Ana.md`).split("---\n").pop(), nota.split("---\n").pop()); console.log("   ", execFileSync("node", [join(raiz, "scripts/uniqda.cjs"), "validar", novo, "--raiz", vault], { cwd: vault }).toString().trim()); ok("importar cria o projecto e abre-o");
	await menu("Ajuda"); await ate(`document.querySelectorAll(".uq-ajuda table").length>1`, "desenhar a ajuda"); await foto("obs_ajuda.png"); await esc();
	await J(`app.setting.open();app.setting.openTabById("uniqda");0`); await z(700); assert.equal(await J(`app.setting.activeTab.containerEl.querySelectorAll(".setting-item").length`), 8); await J("app.setting.close();0"); ok("ajuda e definições");
	assert.equal(ler("Exemplo/documentos/Entrevista Ana.md"), nota); assert.equal(ler("Exemplo/_codificadores/investigador.md").split("\n").filter((l) => l.startsWith("| Ana") || l.startsWith("| Rui")).join(), eu.split("\n").filter((l) => l.startsWith("| Ana") || l.startsWith("| Rui")).join()); ok("as notas e a codificação ficaram como estavam");
	assert.deepEqual(falhas, [], "sem excepções");
	console.log("OK — ensaio no Obsidian");
} catch (e) { mau = e; } finally { try { process.kill(-proc.pid, "SIGKILL"); } catch { /* já saiu */ } await z(500); try { rmSync(T, { recursive: true, force: true }); } catch { /* ainda em uso */ } }
if (mau) { console.error(mau); process.exit(1); }
process.exit(0);
