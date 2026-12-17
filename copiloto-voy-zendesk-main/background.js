// Copiloto Voy – Zendesk: mantém content.js/styles.css atualizados a partir do repositório de código.
// Registra o código como user script (chrome.userScripts). Sem rede ou sem a opção ligada, usa a cópia empacotada.
const BASE = "https://raw.githubusercontent.com/carlosmanual/copiloto-voy-zendesk-code/main/";
const ID = "copiloto-voy";
const EXT = chrome.runtime.getURL("");

async function bundled(file) { return (await fetch(chrome.runtime.getURL(file))).text(); }
async function remote(file) {
  const r = await fetch(`${BASE}${file}?t=${Date.now()}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`${file}: ${r.status}`);
  return r.text();
}

async function load() {
  try {
    const [js, css] = await Promise.all([remote("content.js"), remote("styles.css")]);
    if (!js.includes("Copiloto Voy") || !css.includes(".cvoy")) throw new Error("conteúdo inesperado");
    await chrome.storage.local.set({ js, css, at: Date.now() });
    return { js, css, from: "github" };
  } catch (err) {
    console.warn("[Copiloto Voy] sem atualização remota:", err.message);
    const { js, css } = await chrome.storage.local.get(["js", "css"]);
    if (js && css) return { js, css, from: "cache" };
    return { js: await bundled("content.js"), css: await bundled("styles.css"), from: "empacotado" };
  }
}

async function apply() {
  if (!chrome.userScripts) { console.warn("[Copiloto Voy] ligue 'Permitir scripts de usuário' em chrome://extensions > Detalhes"); return false; }
  const { js, css, from } = await load();
  const code = `window.__CVOY_EXT=${JSON.stringify(EXT)};window.__CVOY_CSS=${JSON.stringify(css.replaceAll('url("fonts/', `url("${EXT}fonts/`))};` +
    `if(!window.__cvoyLoaded){window.__cvoyLoaded=1;try{const sh=new CSSStyleSheet();sh.replaceSync(window.__CVOY_CSS);document.adoptedStyleSheets=[...document.adoptedStyleSheets,sh];}catch(e){const s=document.createElement("style");s.textContent=window.__CVOY_CSS;document.documentElement.append(s);}}` + js;
  try { await chrome.userScripts.unregister({ ids: [ID] }); } catch {}
  await chrome.userScripts.register([{ id: ID, matches: ["https://*.zendesk.com/agent/*"], js: [{ code }], runAt: "document_idle", world: "USER_SCRIPT" }]);
  console.info(`[Copiloto Voy] código carregado de: ${from}`);
  return true;
}

let ready = false;
async function run() {
  try { ready = (await apply()) !== false; } catch (err) { console.error("[Copiloto Voy]", err); ready = false; }
  // enquanto "Permitir scripts de usuário" estiver desligado, tenta de novo a cada minuto
  if (ready) chrome.alarms.clear("retry"); else chrome.alarms.create("retry", { periodInMinutes: 1 });
}
chrome.runtime.onInstalled.addListener(() => { chrome.alarms.create("update", { periodInMinutes: 30 }); run(); });
chrome.runtime.onStartup.addListener(run);
chrome.alarms.onAlarm.addListener((a) => (a.name === "update" || a.name === "retry") && run());
run(); // toda vez que o service worker acorda (inclusive ao recarregar a extensão)

// Envio das linhas para o Apps Script (a página não precisa liberar o domínio no CSP).
async function sheetPost(msg, reply) {
  try {
    const r = await fetch(msg.url, { method: "POST", credentials: "include", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: msg.body });
    reply({ text: await r.text() });
  } catch (err) { reply({ text: JSON.stringify({ ok: false, error: String(err) }) }); }
}
chrome.runtime.onMessage.addListener((m, _s, reply) => { if (m?.type !== "cvoy-sheet") return; sheetPost(m, reply); return true; });
if (chrome.runtime.onUserScriptMessage) chrome.runtime.onUserScriptMessage.addListener((m, _s, reply) => { if (m?.type !== "cvoy-sheet") return; sheetPost(m, reply); return true; });
if (chrome.userScripts?.configureWorld) chrome.userScripts.configureWorld({ messaging: true }).catch(() => {});
