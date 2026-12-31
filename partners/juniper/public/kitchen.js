// The staff desk. It runs the kitchen's own agents in this browser and has them call the
// client's wedding agent. The wedding's page does not need to be open anywhere.
import { Engine, TraceBus } from "/runtime/index.js";
import { getSelectedByokProfile, loadTabByokSetup } from "/runtime/byok.js";

const $ = (s) => document.querySelector(s);
const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text ?? "", className: cls ?? "" });
const post = async (path, body = {}) => (await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const when = (iso) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "");

async function ask(info) {
  $("#ask-text").textContent = `${info.peerBrand || info.peerOrigin} will be asked: "${info.preview ?? info.message ?? "for its latest approved meal totals"}"`;
  $("#ask-attached").textContent = "Attached privately: a signed note, valid for two minutes, that proves this is Juniper & Rye.";
  $("#ask").showModal();
  return new Promise((done) => {
    const end = (answer) => { $("#ask").close(); done(answer); };
    $("#yes").onclick = () => end("allow"); $("#no").onclick = () => end("decline"); $("#ask").oncancel = () => done("decline");
  });
}

async function callClient(client, request) {
  // A new engine for every call, so each answer is read fresh and nothing is remembered.
  const trace = (window.trace = new TraceBus());
  const setup = loadTabByokSetup(getSelectedByokProfile());
  const engine = new Engine({ originUrl: location.origin, trace, byokKey: setup.key, routerOverride: setup.router, modelOverride: setup.model });
  engine.onConsent = ask;
  engine.onLinkRequired = async () => client.peer_url;
  const { network } = await engine.loadTop();
  network.setLink("client_wedding", client.peer_url);
  const { proof } = await post("/api/staff/proof", { client: client.id });
  // The runtime's own way to stop its clock while a person reads. Without it the clock simply runs.
  let turn = null; const make = engine._makeCtx?.bind(engine);
  if (make) engine._makeCtx = (o) => { if (o?.composition) turn = o.composition; return make(o); };
  globalThis.pauseTurn = (f) => engine.askVisitor(f, turn);
  const started = performance.now();
  try {
    const result = await engine.runTurn(request, { slyData: { partner_access: proof } });
    $("#answer").textContent = result.text;
  } catch (error) { $("#answer").textContent = `That did not work: ${error.message}`; }
  const log = trace.events.filter((e) => e.phase !== "start" && e.phase !== "update").map(({ phase, seq, wall, t, startedAt, ...rest }) => rest);
  $("#trace").textContent = `${Math.round(performance.now() - started)} ms in all\n\n${JSON.stringify(log, null, 1)}`;
  window.lastTrace = log;
  await draw();
}

async function draw() {
  const state = await (await fetch("/api/staff/state")).json();
  $("#signin").hidden = state.staff; $("#desk").hidden = !state.staff;
  $("#clients").replaceChildren(...(state.clients ?? []).map((c) => {
    const card = el("section", "", "card"); card.dataset.client = c.origin;
    const row = el("div", "", "row");
    const button = (text, request, cls) => { const b = el("button", text, cls); b.onclick = async () => { b.disabled = true; $("#answer").textContent = "Asking their site…"; try { await callClient(c, request); } catch (error) { $("#answer").textContent = `That did not work: ${error.message}`; } b.disabled = false; }; return b; };
    row.append(button("Get latest numbers and requote", "Ask client_wedding for its latest approved meal totals now, then update our quote with what comes back."), button("Test: ask for the guest list", "Ask the client for their guest list.", "quiet"));
    const menu = el("div", "", "row");
    if (c.has_code) {
      const pick = el("select"), label = el("label", "Main we can no longer serve them"), stop = el("button", "Take it off their menu", "quiet"), back = el("button", "Serve it again", "quiet");
      pick.append(...["trout", "beef", "garden", "children"].map((v) => el("option", v))); label.append(pick);
      for (const [b, available] of [[stop, false], [back, true]]) b.onclick = async () => { const r = await post("/api/staff/menu", { client: c.id, item: pick.value, available }); $("#answer").textContent = r.ok ? `${available ? "Serving" : "No longer serving"} ${pick.value} for ${c.name}. ${r.note}` : r.reason; };
      menu.append(label, stop, back);
    }
    const wrap = el("div", "", "scroll"), table = el("table"), head = el("tr");
    for (const h of ["Quote", "Meals", "Total", "Client version", "Client data as of", "Where the numbers came from"]) head.append(el("th", h));
    table.append(head, ...c.quotes.map((q) => { const r = el("tr"); for (const v of [q.id, q.meals, q.total, q.client_version ?? "", when(q.as_of), q.source]) r.append(el("td", String(v))); return r; }));
    wrap.append(c.quotes.length ? table : el("p", "No quotes yet."));
    card.append(el("h2", c.name), el("p", c.origin), row, menu, wrap);
    return card;
  }));
}

$("#enter").onclick = async () => { await post("/api/staff/enter"); await draw(); };
$("#add").onsubmit = async (e) => {
  e.preventDefault();
  const r = await post("/api/staff/clients", { peer_url: $("#peer").value.trim(), name: $("#name").value.trim(), code: $("#code").value.trim() });
  $("#answer").textContent = r.ok ? "" : r.reason;
  if (r.ok) e.target.reset();
  await draw();
};
const link = new URLSearchParams(location.search).get("wedding");
if (link) { $("#peer").value = link; $("#name").value = new URLSearchParams(location.search).get("name") ?? ""; $("#code").value = new URLSearchParams(location.hash.slice(1)).get("code") ?? ""; history.replaceState(null, "", location.pathname + location.search); }
await draw();
