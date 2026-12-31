// Grades a running copy from outside, the same way locally and on public HTTPS.
//   node tools/hosted.mjs local                                    against a fresh local stack (started here)
//   node tools/hosted.mjs staging --subdomain <name>               against public staging, once it exists
//   add --checker for the official checker, and --tail for Cloudflare's own processor times (needs the owner's Wrangler sign-in)
// Everything it creates is invented, and the wedding it makes is deleted at the end. No real model is asked: the page's
// calls to a provider are answered here by the scripted fixture, which also proves where a visitor's key goes.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { Client } from "../tests/api/helpers.ts";
import { hosting, root } from "./hosting.mjs";
import { answer } from "./scripted-model.mjs";

const L = (n, port = 8787) => `http://${n}.localhost:${port}`;
export const LOCAL = { vow: L("vow"), rooms: L("lantern-rooms"), coaches: L("meridian-coaches"), venue: L("fennimore-house"), photos: L("fox-and-fern"), juniper: L("juniper", 8790) };
const NETWORK = { vow: "vow", rooms: "lantern_rooms", coaches: "meridian_coaches", venue: "fennimore_house", photos: "fox_and_fern", juniper: "juniper_and_rye" };
const must = (ok, why) => { if (!ok) throw new Error(why); };

async function start(hosts) {
  const made = await new Client(hosts.vow).form("start_wedding", { partner_a: "Ida", partner_b: "Lou" }); must(made.open, `No wedding: ${made.reason}`);
  const u = new URL(made.open), couple = new Client(u.origin), r = await couple.post("/api/enter", { token: u.hash.replace("#enter=", "") }); must(r.ok, "The entry link did not work.");
  return { couple, origin: u.origin };
}
const end = async (w) => { const s = await w.couple.state(); return w.couple.post("/api/wedding/delete", { confirm: `${s.couple.a} and ${s.couple.b}` }); };

/** Quick: is it up, private and joined together? Used straight after every deploy. */
export async function smoke(hosts) {
  try {
    await Promise.all(Object.entries(hosts).map(async ([k, base]) => {
      const page = await fetch(base); must(page.ok && /content-security-policy/.test([...page.headers.keys()].join()), `${k} did not open`);
      for (const f of ["agent-manifest.json", `${NETWORK[k]}.network.json`]) { const r = await fetch(`${base}/${f}`); must(r.ok && r.headers.get("access-control-allow-origin") === "*", `${k} has no readable ${f}`); const text = await r.text(); JSON.parse(text); if (base.startsWith("https:")) must(!/http:\/\/|localhost/.test(text), `${k} publishes an unencrypted address`); }
    }));
    const w = await start(hosts);
    try {
      const outside = await new Client(w.origin).state(); must(outside.role === "public" && !outside.guests && !outside.budget, "A stranger could see private details");
      must((await w.couple.post("/api/grant", { vendor_key: "caterer" }, "https://elsewhere.example")).status === 403, "A write from another site was accepted");
      must((await w.couple.state()).guests?.length > 200, "The couple could not read their own wedding");
    } finally { must((await end(w)).ok, "The test wedding could not be deleted"); }
    return { ok: true };
  } catch (e) { return { ok: false, why: e.message }; }
}

/** Splits Wrangler's stream of pretty-printed records. Returns only addresses, outcomes and times. */
export function readTail(text) {
  const out = []; let depth = 0, from = -1, quoted = false, slash = false;
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (quoted) { if (slash) slash = false; else if (c === "\\") slash = true; else if (c === '"') quoted = false; continue; } if (c === '"') quoted = true; else if (c === "{") { if (!depth++) from = i; } else if (c === "}" && depth && !--depth) { try { const e = JSON.parse(text.slice(from, i + 1)); if (typeof e.cpuTime === "number") out.push({ worker: e.scriptName, what: e.event?.request ? `${e.event.request.method} ${new URL(e.event.request.url).pathname}` : "schedule", cpu_ms: e.cpuTime, wall_ms: e.wallTime, outcome: e.outcome }); } catch { /* not a record */ } } }
  return out;
}

async function grade(hosts, results) {
  const check = async (name, act) => { const from = Date.now(); try { const more = await act(); results.push({ name, ok: true, ms: Date.now() - from, ...(more ? { detail: more } : {}) }); } catch (e) { results.push({ name, ok: false, ms: Date.now() - from, why: e.message.split("\n")[0].slice(0, 300) }); } const r = results.at(-1); console.log(`${r.ok ? "PASS" : "FAIL"}  ${name}${r.ok ? "" : `: ${r.why}`}`); };
  await check("every site is up, private and joined together", async () => { const r = await smoke(hosts); must(r.ok, r.why); });
  const w = await start(hosts), site = new Client(w.origin), jun = new Client(hosts.juniper);
  await check("the wedding's MCP address needs a grant, and says where to ask", async () => {
    const r = await fetch(`${w.origin}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }); must(r.status === 401, `Answered ${r.status}`);
    const where = /resource_metadata="([^"]+)"/.exec(r.headers.get("www-authenticate") ?? "")?.[1]; must(where?.startsWith(w.origin), "No discovery address"); must((await (await fetch(where)).json()).resource === `${w.origin}/mcp`, "Discovery names another resource");
  });
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome" }), key = `sk-or-v1-test-only-${"0".repeat(12)}`, carried = new Set(), asked = [];
  const visitor = async (cookiesOf) => {
    const context = await browser.newContext(); context.setDefaultTimeout(20_000); if (cookiesOf) await context.addCookies([...cookiesOf.cookies].map(([name, value]) => ({ name, value, url: cookiesOf.base })));
    context.on("request", (r) => { if (JSON.stringify(r.headers()).includes(key) || (r.postData() ?? "").includes(key) || r.url().includes(key)) carried.add(new URL(r.url()).host); });
    await context.route("https://openrouter.ai/**", async (r) => {
      const h = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }; if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: h });
      const body = r.request().postDataJSON(); if (!body?.messages) return r.fulfill({ status: 200, headers: { ...h, "content-type": "application/json" }, body: '{"data":[]}' }); const out = answer(body), calls = out.calls ?? (out.call ? [out.call] : []); asked.push(body.model);
      const delta = calls.length ? { role: "assistant", content: null, tool_calls: calls.map(([name, args], index) => ({ index, id: `c${asked.length}${index}`, type: "function", function: { name, arguments: JSON.stringify(args ?? {}) } })) } : { role: "assistant", content: out.text };
      const line = (d, f) => `data: ${JSON.stringify({ id: "x", model: body.model, created: 0, choices: [{ index: 0, delta: d, finish_reason: f }] })}\n\n`;
      return body.stream ? r.fulfill({ status: 200, headers: { ...h, "content-type": "text/event-stream" }, body: `${line(delta, null)}${line({}, calls.length ? "tool_calls" : "stop")}data: [DONE]\n\n` }) : r.fulfill({ status: 200, headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ id: "x", choices: [{ index: 0, message: delta, finish_reason: calls.length ? "tool_calls" : "stop" }] }) });
    });
    return context.newPage();
  };
  try {
    const { key: pub } = await (await fetch(`${hosts.juniper}/.well-known/partner-key.json`)).json(); await w.couple.post("/api/vendor", { site_url: `${hosts.juniper}/`, network: "juniper_and_rye", name: "Juniper & Rye", purpose: "catering", public_key: pub });
    await check("a visitor's key goes straight from the browser to the provider, across two sites, after consent", async () => {
      const page = await visitor(w.couple); await page.goto(w.origin); await page.getByRole("button", { name: "Ask the wedding coordinator" }).click(); await page.getByRole("button", { name: "Model settings" }).click();
      await page.getByLabel("Model name").fill("test/model"); await page.getByLabel("API key").fill(key); await page.getByRole("button", { name: "Save key" }).click();
      await page.getByLabel("Message").fill("Ask our caterer for a quote for everyone who has confirmed."); await page.getByRole("button", { name: "Send", exact: true }).click();
      const box = page.getByRole("dialog"); await box.getByRole("button", { name: "Contact them", exact: true }).click(); await box.getByRole("button", { name: "Go ahead", exact: true }).click(); await page.locator(".working").waitFor({ state: "detached" });
      must((await w.couple.state()).mealQuote?.meals === 80, "No quote for 80 meals was saved"); must(asked.includes("test/model"), "The provider was never asked"); must([...carried].join() === "openrouter.ai", `The key reached ${[...carried].join() || "nobody"}`); await page.context().close();
    });
    await check("the caterer reads 83 from its own site with no wedding page open, and nothing once access ends", async () => {
      const grant = await w.couple.post("/api/grant", { vendor_key: "caterer", days: 1 }), code = (await w.couple.state()).vendors.find((v) => v.key === "caterer").clientCode; await w.couple.post("/api/demo/replies", { wave: 2 });
      await jun.post("/api/staff/enter"); await jun.post("/api/staff/clients", { peer_url: `${w.origin}/wedding`, name: "Ida and Lou", code }); const client = (await jun.get("/api/staff/state")).clients.find((c) => c.origin === w.origin).id;
      const read = async () => site.shared("get_meal_totals", {}, { partner_access: (await jun.post("/api/staff/proof", { client })).proof }); const now = await read(); must(now.confirmed_meals === 83, `Read ${now.confirmed_meals ?? now.reason}`);
      await w.couple.post("/api/grant/revoke", { id: grant.id }); must((await read()).ok === false, "It could still read after access ended");
    });
  } finally { await browser.close(); }
  await check("how long pages and data take from here", async () => {
    const out = {}; for (const [name, act] of [["the couple's page data", () => w.couple.state()], ["a network file", () => fetch(`${w.origin}/wedding.network.json`).then((r) => r.text())]]) { const t = []; for (let i = 0; i < 10; i++) { const from = performance.now(); await act(); t.push(performance.now() - from); } t.sort((a, b) => a - b); out[name] = { median_ms: Math.round(t[5]), slowest_ms: Math.round(t[9]) }; } return out;
  });
  await check("the invented wedding is deleted afterwards", async () => { must((await end(w)).ok, "It could not be deleted"); must((await fetch(w.origin)).status === 404, "It still answers"); });
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const where = process.argv[2] ?? "local", i = process.argv.indexOf("--subdomain"), subdomain = i > 0 ? process.argv[i + 1] : null, results = []; let stop = () => {};
  if (where !== "local" && !subdomain) { console.error("Give --subdomain, the account's workers.dev name."); process.exit(2); }
  const hosts = where === "local" ? LOCAL : hosting({ env: where, subdomain }).hosts, pending = [];
  if (where === "local") ({ stop } = await (await import("./stack.mjs")).startStack({ fresh: true }));
  let tail = null, heard = "";
  if (process.argv.includes("--tail") && where !== "local") { tail = spawn(`${root}node_modules/.bin/wrangler`, ["tail", hosting({ env: where, subdomain }).names[0], "--format", "json"], { cwd: root, env: { ...process.env, WRANGLER_SEND_METRICS: "false" } }); tail.stdout.on("data", (d) => (heard += d)); await new Promise((r) => setTimeout(r, 4000)); } else pending.push("Cloudflare's own processor times: only public hosting has them");
  try {
    await grade(hosts, results);
    if (process.argv.includes("--checker")) for (const [name, base] of Object.entries(hosts)) {
      const { code } = await new Promise((done) => { const c = spawn("node", [`${root}vendor/agentic-web/conformance/check_site.mjs`, `${base}/`, ...(where === "local" ? ["--local-site"] : []), "--scripted-only"], { stdio: "ignore" }); c.on("close", (code) => done({ code })); });
      results.push({ name: `official checker: ${name}`, ok: code === 0 }); console.log(`${code === 0 ? "PASS" : "FAIL"}  official checker: ${name}`);
    } else pending.push("the official checker without local mode");
  } finally { stop(); if (tail) { await new Promise((r) => setTimeout(r, 3000)); tail.kill(); } }
  const cpu = readTail(heard), over = cpu.filter((c) => c.cpu_ms > 10 || c.outcome === "exceededCpu"); if (tail) { results.push({ name: "every request within 10 ms of processor time", ok: cpu.length > 0 && !over.length, detail: { seen: cpu.length, over } }); console.log(`${results.at(-1).ok ? "PASS" : "FAIL"}  processor time: ${cpu.length} seen, ${over.length} over 10 ms`); }
  pending.push("Claude's connector, Google's services and two capable models: each needs the owner");
  mkdirSync(`${root}reports`, { recursive: true }); writeFileSync(`${root}reports/hosted-${where}.json`, JSON.stringify({ at: new Date().toISOString(), where: where === "local" ? "this computer. NOT hosted; this rehearses the grader" : hosts.vow, model: "scripted fixture in place of the provider", results, pending, cpu }, null, 2));
  for (const p of pending) console.log(`WAIT  ${p}`);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}
