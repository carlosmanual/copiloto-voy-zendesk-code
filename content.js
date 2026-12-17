/**
 * Copiloto Voy – Zendesk (MV3)
 * Lê o tooltip "Order completed" do Histórico de interações e resume cada pedido num painel.
 * Tudo roda local na página. Únicas chamadas de rede: leitura (GET) da API do próprio Zendesk, com a sessão do agente
 * (data do ticket, e-mail do paciente e data dos pedidos). Sem armazenamento, sem permissões extras.
 */
(() => {
  "use strict";
  // Roda uma única vez por página: o código remoto (userScripts) tem prioridade; a cópia empacotada espera 2,5 s.
  const boot = () => { if (document.documentElement.dataset.cvoy) return; document.documentElement.dataset.cvoy = "1"; main(); };
  if (window.__CVOY_EXT) boot(); else setTimeout(boot, 2500);
  function main() {

  // Envio direto para a planilha (aba "Base"): URL /exec do Apps Script (apps-script/Code.gs) e o mesmo segredo do TOKEN dele.
  const SHEET_ENDPOINT = "https://script.google.com/macros/s/AKfycbxAYnmqLHsj3E92lqY08OKuHk8ghU9IPPK6WT2JPuGnaXereDSuch8Yav7DLk5ftwuaZQ/exec";
  const SHEET_TOKEN = "5881a80cc50ca27e040648d2e99dabf1aeee7d1b4b8a36c8";
  const TITLE = "Order completed";
  const LABELS = new Map(
    ("Checkout id,Coupon,Currency,Customer sid,Discount,Event id,Experiment tags,Has pom,Has upsell,Is admin,Is raf," +
      "Is recurring,Order id,Order internal id,Payment method,Products,Brand,Category,Dosage,Frequency,Image url,Name," +
      "Price,Product id,Quantity,Quantity per month,Sku,URL,Variant,Revenue,Shipping,Subscription id,Subscription index," +
      "Subtotal,Tax,Taxon,Total,User last order recency,Users orders")
      .split(",").map((l) => [l.toLowerCase(), l])
  );
  const GROUPS = new Set(["Experiment tags", "Products"]); // cabeçalhos sem valor próprio
  const AVATARS = ["mounjaro", "wegovy", "semavy", "semaclique", "ozivy", "bupropiona"]; // img/<nome>.jpg
  const TIERS = { platinum: 3, premium: 2, essential: 1, antigo: 0 };
  const OLD_MODEL_END = new Date(2026, 8, 29); // pedidos de Wegovy/Mounjaro antes disso (até 28/09/2026) são "Modelo Antigo"
  const PAY = { credit_card: "Cartão de crédito", debit_card: "Cartão de débito", pix: "Pix", boleto: "Boleto" }; // outros valores aparecem como vieram

  const cache = new Map(); // ticketId -> { orders, at }
  let fab, panel, body, current = ticketId(), busy = false, navigating = false, auto = 0;

  // ---------- utilitários ----------
  const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function ticketId() { return location.pathname.match(/\/agent\/tickets\/(\d+)/)?.[1] ?? null; }
  function asset(path) { try { return (window.__CVOY_EXT || chrome.runtime.getURL("")) + path; } catch { return ""; } } // contexto invalidado após atualizar a extensão
  function visible(el) {
    if (!el.isConnected || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function h(tag, cls, text, ...kids) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    el.append(...kids.filter(Boolean));
    return el;
  }

  async function api(path) {
    try {
      const r = await fetch(path, { credentials: "same-origin", headers: { Accept: "application/json" } });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  }
  const pad = (n) => String(n).padStart(2, "0");
  const fmtDate = (d) => (d && !Number.isNaN(+d) ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` : "");
  const toDate = (v) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(+d) ? d : null; };

  /** "780.19", "780,19", "1.234,50", "1,234.50" -> número (último separador com 1-2 dígitos é o decimal). */
  function parseMoney(v) {
    const s = String(v ?? "").replace(/[^\d.,-]/g, "");
    if (!/\d/.test(s)) return NaN;
    const k = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
    const dec = k >= 0 && s.length - k - 1 <= 2;
    return Number(`${(dec ? s.slice(0, k) : s).replace(/[.,]/g, "")}.${dec ? s.slice(k + 1) : 0}`);
  }
  function brl(v) {
    const n = parseMoney(v);
    return Number.isNaN(n) ? null : n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  // ---------- regras de negócio ----------
  function rules(o) {
    const variant = norm(o.Variant);
    const vl = variant.toLowerCase();
    // Plano: exclusivamente pelo Variant. Sem Variant, não adivinha.
    const od = toDate(o["Order date"]);
    const old = od && od < OLD_MODEL_END; // sem data, segue a regra normal
    const plan = !variant ? null : vl.includes("mounjaro") ? (old ? ["antigo", "Modelo Antigo"] : ["platinum", "Platinum"]) : vl.includes("wegovy") ? (old ? ["antigo", "Modelo Antigo"] : ["premium", "Premium"]) : ["essential", "Essential"];
    // Medicamento: trecho após "voy-br-" no Variant, Product id ou Sku (o que tiver). Sem isso, Name. Nunca o primeiro termo do Variant (costuma ser a dosagem).
    const slug = [variant, norm(o["Product id"]), norm(o.Sku)].map((s) => s.match(/voy-br-([^-]+)/i)?.[1]).find(Boolean) || norm(o.Name) || "Tratamento";
    const key = slug.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
    return {
      plan,
      med: slug[0].toUpperCase() + slug.slice(1).toLowerCase(),
      avatar: AVATARS.find((m) => key.includes(m) || vl.includes(m)),
    };
  }

  // ---------- leitura do Zendesk ----------
  /** Itens "Order completed" visíveis (o Zendesk mantém abas de tickets anteriores ocultas no DOM). */
  function findTargets() {
    const out = new Set();
    for (const n of document.querySelectorAll("li *")) {
      if (n.firstElementChild || norm(n.textContent) !== TITLE || n.closest(".cvoy") || !visible(n)) continue;
      out.add(n.closest("a, [role='link'], [role='button']") ?? n);
    }
    return [...out];
  }

  function hover(el, open) {
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 1, pointerType: "mouse", isPrimary: true };
    const types = open ? ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointermove", "mousemove"] : ["pointerout", "pointerleave", "mouseout", "mouseleave"];
    for (const t of types) {
      const Ev = t.startsWith("pointer") ? PointerEvent : MouseEvent;
      el.dispatchEvent(new Ev(t, { ...o, bubbles: !/enter|leave/.test(t) }));
    }
    if (!open) document.body.dispatchEvent(new MouseEvent("mousemove", o));
  }

  /** Lê o tooltip como { rótulo: valor } percorrendo os nós-folha em ordem. */
  function parse(tip) {
    const leaves = [...tip.querySelectorAll("*")].filter((e) => !e.children.length).map((e) => norm(e.textContent));
    const data = {};
    for (let i = 0; i < leaves.length; i++) {
      const label = LABELS.get(leaves[i].toLowerCase());
      if (!label) continue;
      if (GROUPS.has(label)) { while (/^\d*$/.test(leaves[i + 1] ?? "x")) i++; continue; } // pula índices "0", "1"
      let j = i + 1;
      while (j < leaves.length && leaves[j] === "") j++;
      if (j >= leaves.length || LABELS.has(leaves[j].toLowerCase())) { data[label] ??= ""; i = j - 1; continue; } // rótulo sem valor
      data[label] ||= leaves[j]; // em pedido com vários produtos, vale o primeiro
      i = j;
    }
    return data;
  }
  const sig = (o) => o["Event id"] || o["Order id"] || JSON.stringify(o);

  /** Espera um tooltip "Order completed" visível que ainda não foi lido (evita reler o anterior). */
  function waitTooltip(seen, ms = 3000) {
    return new Promise((resolve) => {
      const find = () => [...document.querySelectorAll('[role="tooltip"]')].find((t) => {
        const s = norm(t.textContent);
        return s.startsWith(TITLE) && s.length > TITLE.length && visible(t) && !seen.has(sig(parse(t)));
      });
      const end = (v) => { obs.disconnect(); clearTimeout(timer); resolve(v); };
      const obs = new MutationObserver(() => { const t = find(); if (t) end(t); });
      const timer = setTimeout(() => end(find() ?? null), ms);
      obs.observe(document.body, { childList: true, subtree: true, characterData: true });
      const t = find();
      if (t) end(t);
    });
  }

  /** Passa o mouse em cada pedido do ticket. Retorna null se o usuário trocar de ticket no meio. */
  async function scan(id) {
    const targets = findTargets();
    const orders = [], seen = new Set();
    for (const [i, t] of targets.entries()) {
      if (ticketId() !== id) return null;
      status(`Lendo pedido ${i + 1} de ${targets.length}…`, "loading");
      try {
        t.scrollIntoView({ block: "center" });
        await sleep(120);
        hover(t, true);
        const tip = await waitTooltip(seen);
        if (tip) {
          await sleep(80); // deixa o tooltip terminar de renderizar
          const o = parse(tip);
          o["Order date"] = t.closest("li")?.querySelector("time[datetime]")?.getAttribute("datetime") ?? "";
          if (Object.keys(o).length && !seen.has(sig(o))) { seen.add(sig(o)); orders.push(o); }
        }
      } catch (err) {
        console.warn("[Copiloto Voy] pedido ignorado:", err);
      } finally {
        hover(t, false);
      }
      await sleep(150);
    }
    return { found: targets.length, orders };
  }

  // ---------- pedidos que o histórico não mostra: Exibir detalhes -> /users/{id}/related ----------
  function waitFor(fn, ms = 8000) {
    return new Promise((resolve) => {
      const t0 = Date.now();
      (function tick() { const v = fn(); if (v) return resolve(v); if (Date.now() - t0 > ms) return resolve(null); setTimeout(tick, 150); })();
    });
  }
  const userPath = () => location.pathname.match(/\/agent\/users\/(\d+)/);

  function detailsButton() {
    const card = [...document.querySelectorAll('[data-test-id="customer-context-card-test-id"]')].find(visible);
    return card?.querySelector('[data-test-id="actions-test-id"] button') ?? null; // tooltip "Ver mais detalhes"
  }

  /** Lê as tabelas Orders e Products da página related do paciente. */
  function readRelated() {
    const section = (name) => [...document.querySelectorAll('[data-garden-id="accordions.section"]')]
      .find((s) => norm(s.querySelector("button")?.textContent).toLowerCase().startsWith(name));
    const table = (sec) => {
      const t = sec?.querySelector("table");
      if (!t) return [];
      const heads = [...t.querySelectorAll("thead th")].map((th) => norm(th.textContent).toLowerCase());
      return [...t.querySelectorAll("tbody tr")].map((tr) => {
        const cells = [...tr.children];
        const row = {};
        heads.forEach((hd, i) => { if (hd) { row[hd] = norm(cells[i]?.textContent).replace(/^-$/, "").replace(/Nenhuma informação inserida/, ""); row[hd + "#href"] = cells[i]?.querySelector("a")?.getAttribute("href") ?? ""; } });
        return row;
      });
    };
    const orders = table(section("orders")), products = table(section("products"));
    if (!orders.length && !products.length) return null;
    const map = new Map();
    const get = (id, href) => { if (!map.has(id)) map.set(id, { "Order id": id, href: href || "" }); const o = map.get(id); if (href && !o.href) o.href = href; return o; };
    for (const r of orders) {
      const id = r["order id"] || r["nome"];
      if (!id) continue;
      const o = get(id, r["nome#href"] || r["order id#href"]);
      o.Price ||= r["price"] || "";
    }
    for (const r of products) {
      const id = r["order"];
      if (!id) continue;
      const o = get(id, r["order#href"]);
      o.Variant ||= r["variant"]; o["Product id"] ||= r["sku"]; o.Sku ||= r["sku"]; o.Name ||= r["nome"]; o.Price ||= r["price"];
    }
    return [...map.values()];
  }

  /** Clica em "Ver mais detalhes", abre /related, lê os pedidos e volta ao ticket. Retorna null se não deu. */
  async function scanRelated(id) {
    const btn = detailsButton();
    if (!btn) return null;
    status("Buscando pedidos no perfil do paciente…", "loading");
    navigating = true;
    let steps = 0, orders = null;
    try {
      btn.click();
      const m = await waitFor(userPath);
      if (!m) return null;
      steps = 1;
      const uid = m[1];
      if (!/\/related\/?$/.test(location.pathname)) {
        const link = document.querySelector(`a[href$="/agent/users/${uid}/related"]:not(.cvoy *)`);
        if (link && !link.closest(".cvoy")) link.click();
        else { history.pushState(history.state, "", `/agent/users/${uid}/related`); dispatchEvent(new PopStateEvent("popstate", { state: history.state })); }
        steps = 2;
      }
      const ok = await waitFor(() => /\/related/.test(location.pathname) && document.querySelector('[data-garden-id="accordions.section"] table'), 10000);
      if (ok) { await sleep(600); orders = readRelated(); }
      if (orders) {
        await Promise.all(orders.map(async (o) => {
          const rid = o.href.match(/records\/([A-Z0-9]+)/i)?.[1];
          if (!rid) return;
          const j = await api(`/api/v2/custom_objects/order/records/${rid}`);
          o["Order date"] = j?.custom_object_record?.created_at ?? "";
        }));
      }
    } catch (err) {
      console.warn("[Copiloto Voy] related:", err);
    } finally {
      if (steps) { history.go(-steps); await waitFor(() => ticketId() === id, 6000); }
      navigating = false;
      sync();
    }
    return orders;
  }

  // ---------- planilha ----------
  async function ticketInfo(id) {
    const t = (await api(`/api/v2/tickets/${id}.json`))?.ticket;
    let email = "";
    if (t?.requester_id) email = (await api(`/api/v2/users/${t.requester_id}.json`))?.user?.email ?? "";
    if (!email) email = document.querySelector('[data-test-id="email-value-test-id"]')?.getAttribute("title") ?? "";
    return { created: toDate(t?.created_at), email };
  }

  /** Envia as linhas ao Apps Script. Passa pelo service worker quando possível (evita bloqueio de CSP da página). */
  function parseReply(text, meta = {}) {
    try { return JSON.parse(text); } catch {
      const title = (text.match(/<title>([^<]*)/i)?.[1] || "").trim().slice(0, 60);
      const host = (() => { try { return new URL(meta.url).host; } catch { return ""; } })();
      return { ok: false, error: `resposta não JSON · HTTP ${meta.status ?? "?"}${host ? " · " + host : ""}${title ? ` · "${title}"` : ""}` };
    }
  }
  async function postRows(rows) {
    const payload = JSON.stringify({ token: SHEET_TOKEN, rows });
    try {
      if (globalThis.chrome?.runtime?.sendMessage) {
        const r = await chrome.runtime.sendMessage({ type: "cvoy-sheet", url: SHEET_ENDPOINT, body: payload });
        if (r) return parseReply(r.text, r);
      }
      const r = await fetch(SHEET_ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: payload });
      return parseReply(await r.text(), { status: r.status, url: r.url });
    } catch (err) { console.warn("[Copiloto Voy] envio à planilha:", err); return { ok: false, error: String(err?.message || err) }; }
  }

  async function copySheet(btn) {
    const id = ticketId() ?? current;
    const hit = id && cache.get(id);
    if (!hit) return;
    btn.disabled = true; btn.textContent = "Copiando…";
    const esc = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const build = (async () => {
      const info = await ticketInfo(id);
      const now = new Date();
      const turno = now.getHours() < 12 ? "Manhã" : "Tarde";
      const pick = hit.orders.find((o) => rules(o).plan) ?? hit.orders[0]; // pedido mais recente com produto identificado
      return [pick].map((o) => {
        const { plan, med } = rules(o);
        return [fmtDate(now), fmtDate(info.created), "", turno, info.email, `${location.origin}/agent/tickets/${id}`, plan ? `${plan[1]} / ${med}` : med, fmtDate(toDate(o["Order date"]))];
      });
    })();
    const tsvOf = (rows) => rows.map((r) => r.join("\t")).join("\n");
    const htmlOf = (rows) => `<table>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</table>`;
    // A escrita na área de transferência começa já no clique (o conteúdo entra como promessa), senão o Chrome nega por perda do gesto do usuário.
    const clip = (async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({
          "text/plain": build.then((r) => new Blob([tsvOf(r)], { type: "text/plain" })),
          "text/html": build.then((r) => new Blob([htmlOf(r)], { type: "text/html" })),
        })]);
        return true;
      } catch { return false; }
    })();
    let rows, sent = null;
    try { rows = await build; } catch (err) {
      console.warn("[Copiloto Voy] leitura do ticket:", err);
      btn.disabled = false; btn.textContent = "Erro ao ler o ticket";
      setTimeout(() => (btn.textContent = "Copiar dados para planilha"), 2500);
      return;
    }
    if (SHEET_ENDPOINT) sent = await postRows(rows);
    if (!(await clip)) {
      const ta = h("textarea"); ta.value = tsvOf(rows); document.body.append(ta); ta.select(); document.execCommand("copy"); ta.remove();
    }
    btn.disabled = false;
    btn.textContent = sent?.ok ? `Enviado à planilha (linha ${sent.row})` : sent ? `Falhou o envio (${sent.error || "sem detalhe"}) · copiado` : "Copiado";
    setTimeout(() => (btn.textContent = "Copiar dados para planilha"), sent && !sent.ok ? 6000 : 2500);
  }

  // ---------- interface ----------
  function copy(text, btn, label) {
    const done = () => { btn.textContent = "Copiado"; setTimeout(() => (btn.textContent = label), 1400); };
    navigator.clipboard.writeText(text).then(done, () => {
      const ta = h("textarea"); ta.value = text; document.body.append(ta); ta.select();
      document.execCommand("copy"); ta.remove(); done();
    });
  }

  /** Arrasta `el` segurando em qualquer ponto de `grip` (menos botões, links, campos e texto de ID). Clique sem mover continua sendo clique. */
  function draggable(el, grip) {
    let d = null;
    grip.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button:not(.cvoy-fab), a, input, textarea, summary, code")) return;
      const r = el.getBoundingClientRect();
      d = { x: e.clientX - r.left, y: e.clientY - r.top, sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId };
    });
    grip.addEventListener("pointermove", (e) => {
      if (!d || e.pointerId !== d.id) return;
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 5) return;
        d.moved = true; grip.setPointerCapture(e.pointerId); el.classList.add("dragging");
      }
      el.style.left = `${Math.min(Math.max(0, e.clientX - d.x), Math.max(0, innerWidth - el.offsetWidth))}px`;
      el.style.top = `${Math.min(Math.max(0, e.clientY - d.y), Math.max(0, innerHeight - Math.min(el.offsetHeight, 56)))}px`;
      el.style.right = el.style.bottom = "auto";
    });
    const end = (e) => {
      if (!d) return;
      const moved = d.moved; d = null; el.classList.remove("dragging");
      if (moved) { grip.addEventListener("click", (ev) => ev.stopImmediatePropagation(), { capture: true, once: true }); }
      try { grip.releasePointerCapture(e.pointerId); } catch {}
    };
    grip.addEventListener("pointerup", end);
    grip.addEventListener("pointercancel", end);
    grip.addEventListener("dragstart", (e) => e.preventDefault()); // não arrasta a imagem nativamente
  }

  function ensurePanel() {
    if (panel?.isConnected) return panel;
    const close = h("button", "cvoy-btn cvoy-link", "Fechar");
    const refresh = h("button", "cvoy-btn cvoy-link", "Atualizar");
    const logo = h("img", "cvoy-logo"); logo.src = asset("img/voy-olive.svg"); logo.alt = "Voy";
    const mini = h("button", "cvoy-btn cvoy-link cvoy-min", "–");
    mini.title = "Minimizar";
    const head = h("div", "cvoy-head", null, logo, h("div", "", null, refresh, mini, close));
    body = h("div", "cvoy-body");
    panel = h("div", "cvoy", null, h("div", "cvoy-strip"), head, body);
    panel.id = "cvoy-panel";
    close.onclick = () => (panel.hidden = true);
    mini.onclick = () => { const m = panel.classList.toggle("min"); mini.textContent = m ? "+" : "–"; mini.title = m ? "Expandir" : "Minimizar"; };
    refresh.onclick = () => open(true);

    draggable(panel, panel);

    document.body.append(panel);
    return panel;
  }

  function status(msg, kind) {
    ensurePanel();
    body.replaceChildren(h("div", "cvoy-status", msg));
    if (kind === "loading") body.firstChild.prepend(h("div", "cvoy-spin"));
  }

  function card(o, i, total) {
    const { plan, med, avatar } = rules(o);
    const freq = [o.Frequency, o.Quantity ? `Qtd ${o.Quantity}` : o["Quantity per month"] && `${o["Quantity per month"]}/mês`].filter(Boolean).join(" · ");
    const rec = o["Is recurring"];
    const facts = [
      ["Dosagem", o.Dosage],
      ["Frequência", freq],
      ["Total", brl(o.Total || o.Price)],
      ["Desconto", parseMoney(o.Discount) ? brl(o.Discount) : ""], // oculta desconto zero
      ["Cupom", o.Coupon],
      ["Pagamento", PAY[norm(o["Payment method"]).toLowerCase().replace(/[\s-]+/g, "_")] ?? o["Payment method"]],
      ["Recorrente", rec ? (/^true$/i.test(rec) ? "Sim" : "Não") : ""],
      ["Pedidos do usuário", o["Users orders"]],
    ].filter(([, v]) => v);

    const thumb = h("div", "cvoy-thumb", null, h("span", "", med[0]));
    if (avatar) {
      const img = h("img"); img.src = asset(`img/${avatar}.jpg`); img.alt = med;
      img.onerror = () => img.remove();
      thumb.append(img);
    }
    const eyebrow = total > 1 ? h("div", "cvoy-eyebrow", i === 0 ? "Pedido mais recente identificado" : `Pedido ${i + 1}`) : null;
    const tier = plan && TIERS[plan[0]] && h("span", "cvoy-tier", null, ...[1, 2, 3].map((n) => h("i", n <= TIERS[plan[0]] ? "on" : "")));
    const summary = [`${med}${plan ? ` · Plano ${plan[1]}` : ""}`, ...facts.map(([l, v]) => `${l}: ${v}`), o["Order id"] && `Order id: ${o["Order id"]}`].filter(Boolean).join("\n");
    const copyAll = h("button", "cvoy-btn cvoy-primary", "Copiar resumo");
    copyAll.onclick = () => copy(summary, copyAll, "Copiar resumo");

    const details = h("details", "cvoy-details", null, h("summary", "", "Detalhes técnicos"));
    for (const k of ["Order id", "Subscription id", "Sku", "Variant", "Checkout id"]) {
      if (!o[k]) continue;
      const btn = h("button", "cvoy-btn cvoy-copy", "Copiar");
      btn.onclick = () => copy(o[k], btn, "Copiar");
      details.append(h("div", "cvoy-row", null, h("div", "", null, h("small", "", k), h("code", "", o[k])), btn));
    }

    return h("section", "cvoy-card", null,
      h("div", "cvoy-top", null, thumb, h("div", "", null, eyebrow, h("div", "cvoy-med", med))),
      h("div", "cvoy-plan", null, h("span", "", plan ? `Plano ${plan[1]}` : "Plano não identificado"), tier),
      facts.length ? h("dl", "cvoy-facts", null, ...facts.map(([l, v]) => h("div", "", null, h("dt", "", l), h("dd", "", v)))) : null,
      copyAll,
      details.children.length > 1 ? details : null);
  }

  /** Mais recente primeiro (pela data, quando houver); pedidos com produto identificado (plano) vêm antes dos não identificados. */
  function rank(orders) {
    const t = (o) => +toDate(o["Order date"]) || 0;
    return orders.map((o, i) => [o, i]).sort(([a, i], [b, j]) => (!rules(b).plan - !rules(a).plan) * -1 || t(b) - t(a) || i - j).map(([o]) => o);
  }

  function render({ orders, at }) {
    ensurePanel();
    const time = at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const sheet = h("button", "cvoy-btn cvoy-primary cvoy-sheet", "Copiar dados para planilha");
    sheet.onclick = () => copySheet(sheet);
    body.replaceChildren(
      sheet,
      ...orders.map((o, i) => card(o, i, orders.length)),
      h("div", "cvoy-meta", `${orders.length} pedido${orders.length > 1 ? "s" : ""} · lido às ${time}`));
  }

  async function open(force, silent) {
    const id = ticketId();
    if (!id || busy) return;
    const wasHidden = panel ? panel.hidden : true;
    ensurePanel().hidden = silent ? wasHidden : false;
    if (cache.has(id) && !force) return render(cache.get(id));

    busy = true;
    fab.disabled = true;
    fab.classList.add("busy");
    status("Buscando pedidos no Histórico de interações…", "loading");
    try {
      const res = await scan(id);
      if (!res) return; // trocou de ticket: descarta
      const extra = await scanRelated(id); // pedidos que não aparecem no histórico
      if (ticketId() !== id) return;
      if (extra?.length) {
        const have = new Map(res.orders.map((o) => [norm(o["Order id"]), o]));
        for (const e of extra) {
          const k = norm(e["Order id"]), cur = have.get(k);
          if (cur) { for (const f in e) if (!cur[f]) cur[f] = e[f]; } else { res.orders.push(e); have.set(k, e); }
        }
        res.found = Math.max(res.found, res.orders.length);
      }
      if (!res.found) status("Nenhum pedido (Order completed) neste ticket. Confira se o Histórico de interações está aberto na barra lateral.");
      else if (!res.orders.length) status("Achei o evento Order completed, mas não consegui ler os detalhes. Clique em Atualizar para tentar de novo.");
      else { const hit = { orders: rank(res.orders), at: new Date() }; cache.set(id, hit); render(hit); }
    } catch (err) {
      console.error("[Copiloto Voy]", err);
      status("Erro ao ler os pedidos. Recarregue a página e tente de novo.");
    } finally {
      busy = false;
      fab.disabled = false;
      fab.classList.remove("busy");
    }
  }

  // ---------- ciclo de vida ----------
  /** O Zendesk é SPA: a cada ~1s confere se o ticket mudou. Ao trocar, fecha o painel; a leitura só roda no clique. */
  function sync() {
    if (!fab.isConnected) document.body.append(fab);
    if (navigating) return;
    const id = ticketId();
    if (id !== current) { current = id; if (panel) panel.hidden = true; clearTimeout(auto); auto = id ? setTimeout(() => ticketId() === id && !cache.has(id) && open(false, true), 3000) : 0; }
    fab.hidden = !id;
  }

  const mascot = h("img"); // minimizado: o mascote "Copiloto de Plantão"
  mascot.src = asset("img/mascote.png");
  mascot.alt = "Copiloto de Plantão";
  fab = h("button", "cvoy-fab", null, mascot);
  fab.type = "button";
  fab.title = "Copiloto de Plantão: ler os pedidos deste ticket";
  draggable(fab, fab);
  fab.onclick = () => (panel && !panel.hidden ? (panel.hidden = true) : open());
  document.body.append(fab);
  sync();
  if (current) auto = setTimeout(() => ticketId() === current && !cache.has(current) && open(false, true), 3000);
  setInterval(sync, 1000);
}
})();
