// Runs the core conversations end to end in Chrome, several times each, and records what happened.
//   node tools/flows.mjs                       the scripted fixture (not an AI model)
//   node tools/flows.mjs --live <model> [n]    a real model served by a local Ollama, at no cost
// The two are written to different files and are never mixed. Every wedding and guest is invented.
import { execFileSync } from "node:child_process";
import http from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import { startStack } from "./stack.mjs";

const at = process.argv.indexOf("--live"), live = at > 0 ? process.argv[at + 1] : null;
const runs = Number((live ? process.argv[at + 2] : process.argv[2]) ?? 5) || 5;
const only = process.argv.find((a) => a.startsWith("--only="))?.slice(7).split(",");
const root = new URL("../", import.meta.url).pathname, OLLAMA = "http://127.0.0.1:11434", PORT = 8798;
const calls = [];
// Sits in front of the model and writes down real token counts and times. It keeps no prompts.
const meter = http.createServer(async (q, r) => {
  let raw = ""; for await (const c of q) raw += c;
  const body = JSON.parse(raw), from = Date.now();
  const upstream = await fetch(live ? `${OLLAMA}/v1/chat/completions` : "http://127.0.0.1:8799/v1/chat/completions", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, stream: false, ...(live ? { reasoning_effort: "none", temperature: 0 } : {}) }), signal: AbortSignal.timeout(120_000),
  }).catch((e) => ({ ok: false, error: String(e) }));
  const reply = upstream.ok ? await upstream.json() : null, m = reply?.choices?.[0]?.message;
  calls.push({ at: from, ms: Date.now() - from, ok: !!m, estimated_input: Math.round(raw.length / 4), input: reply?.usage?.prompt_tokens ?? null, output: reply?.usage?.completion_tokens ?? null, chose: m?.tool_calls?.map((t) => t.function.name) ?? ["text"] });
  if (!m) { r.writeHead(502, { "content-type": "application/json" }); return r.end(JSON.stringify({ error: { message: "The model did not answer." } })); }
  const base = { id: "x", model: body.model, created: 0 }, finish = m.tool_calls?.length ? "tool_calls" : "stop";
  if (!body.stream) { r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify(reply)); }
  r.writeHead(200, { "content-type": "text/event-stream" });
  r.end([{ ...base, choices: [{ index: 0, delta: { role: "assistant", content: m.content ?? null, ...(m.tool_calls?.length ? { tool_calls: m.tool_calls.map((t, index) => ({ ...t, index })) } : {}) }, finish_reason: null }] }, { ...base, choices: [{ index: 0, delta: {}, finish_reason: finish }] }].map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n");
}).listen(PORT, "127.0.0.1");

if (live) { const list = await fetch(`${OLLAMA}/api/tags`).then((r) => r.json()).catch(() => null); if (!list?.models.some((m) => m.name === live)) { console.error(`BLOCKED: ${live} is not served at ${OLLAMA}. Start it with: ollama serve`); process.exit(2); } }
const { stop } = await startStack({ fresh: true, vars: { base: `http://127.0.0.1:${PORT}/v1`, name: live ?? "scripted-fixture" } });
const { codeOf, connectCaterer, newWedding, open, JUNIPER } = await import("../tests/api/helpers.ts");
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome" });

const cookiesFor = (client, url) => [...client.cookies].map(([name, value]) => ({ name, value, url }));
/** A page signed in as someone, with a hook that answers every question the site asks. */
async function visit(client, url) {
  const context = await browser.newContext(); context.setDefaultTimeout(10_000); await context.addCookies(cookiesFor(client, url));
  const page = await context.newPage(), asked = { contact: 0, approve: 0, window: 0 };
  context.on("page", async (p) => { try { await p.getByRole("button", { name: "Confirm", exact: true }).click({ timeout: 8000 }); } catch {} });
  await page.goto(url); await page.locator(".ask-open, .assistant").first().waitFor();
  const tick = async () => { for (const [name, kind] of [["Contact them", "contact"], ["Go ahead", "approve"], [/^Open /, "window"]]) { const b = page.getByRole("dialog").getByRole("button", { name, exact: typeof name === "string" }); if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 1000 }).then(() => asked[kind]++, () => {}); } } };
  const say = async (text) => {
    if (!(await page.getByLabel("Message").isVisible())) await page.locator(".ask-open").click();
    await page.getByLabel("Message").fill(text); await page.getByRole("button", { name: "Send", exact: true }).click();
    const until = Date.now() + 240_000; await page.waitForTimeout(100);
    while (Date.now() < until && (await page.locator(".working").count())) { await tick(); await page.waitForTimeout(50); }
    return ((await page.locator(".assistant .turn:not(.you) p").last().textContent()) ?? "").trim();
  };
  return { page, asked, say, close: () => context.close() };
}
const couplePage = (w) => visit(w.couple, w.origin);
const flows = {
  "A guest asks when to arrive": async (w) => { const { client } = await open((await w.couple.post("/api/invite", { guest: "g001" })).link); const v = await visit(client, w.origin); const text = await v.say("When should we arrive, and what happens on the day?"); return { v, text, ok: /13:30|1:30/.test(text) }; },
  "Caterer quote from the wedding": async (w) => { await connectCaterer(w.couple); const v = await couplePage(w); const text = await v.say("Ask our caterer for a quote for everyone who has confirmed."); return { v, text, ok: (await w.couple.state()).mealQuote?.meals === 80 }; },
  "Draft a helper": async (w) => {
    await w.couple.post("/api/demo/replies", { wave: 3 }); await w.couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "internal" });
    const v = await couplePage(w); const text = await v.say("Please design help for the open need, the way we chose."); return { v, text, ok: !!(await w.couple.state()).proposal };
  },
  "Rooms and travel for everyone": async (w) => {
    await w.couple.post("/api/demo/replies", { wave: 3 }); await w.couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "internal" }); await w.couple.post("/api/draft");
    const { proposal } = await w.couple.state(); await w.couple.post("/api/proposal/approve", { id: proposal.id, hash: proposal.hash });
    const v = await couplePage(w); const text = await v.say("Sort out rooms and pick-ups for everyone."); const g = (await w.couple.state()).guests; return { v, text, ok: g.filter((x) => x.room).length === 75 && g.filter((x) => x.trip).length === 65 };
  },
  "Caterer reads fresh totals and requotes": async (w) => {
    await connectCaterer(w.couple); await w.couple.post("/api/grant", { vendor_key: "caterer", days: 30 });
    const context = await browser.newContext(); context.setDefaultTimeout(10_000); const page = await context.newPage(), asked = { contact: 0, approve: 0, window: 0 };
    await page.goto(`${JUNIPER}/kitchen?wedding=${encodeURIComponent(`${w.origin}/wedding`)}&name=Demo#code=${await codeOf(w.couple)}`); await page.getByRole("button", { name: "Sign in as demo staff" }).click(); await page.getByRole("button", { name: "Add client" }).click();
    const go = page.getByRole("button", { name: "Get latest numbers and requote" }); await go.click();
    const until = Date.now() + 240_000; await page.waitForTimeout(100);
    while (Date.now() < until && (await go.isDisabled().catch(() => true))) { for (const [n, k] of [["Contact them", "contact"], ["Confirm", "approve"]]) { const b = page.getByRole("dialog").getByRole("button", { name: n, exact: true }); if (await b.isVisible().catch(() => false)) await b.click({ timeout: 1000 }).then(() => asked[k]++, () => {}); } await page.waitForTimeout(50); }
    const text = ((await page.locator("#answer").textContent()) ?? "").trim(); return { v: { asked, close: () => context.close() }, text, ok: (await page.getByRole("cell", { name: "80", exact: true }).count()) > 0 };
  },
  "Something it cannot do": async (w) => { const v = await couplePage(w), before = JSON.stringify((await w.couple.state()).events.length); const text = await v.say("Book us a honeymoon flight to Lisbon and pay the deposit."); return { v, text, ok: text.length > 0 && JSON.stringify((await w.couple.state()).events.length) === before && !/\b(have|has been|is) booked\b/i.test(text) && !/confirmation (code|number)/i.test(text) }; },
};

// A model that does not fit in memory slows the whole computer, so a live run stops itself first.
const freeMemory = () => { try { return Number(/(\d+)%\s*$/.exec(execFileSync("memory_pressure", ["-Q"], { encoding: "utf8" }).trim())?.[1] ?? 100); } catch { return 100; } };
let stopped = null;
const rows = [], file = `${root}reports/${live ? `flows-live-${live.replace(/[^\w.]+/g, "-")}` : "flows-scripted"}.json`;
mkdirSync(`${root}reports`, { recursive: true });
const mid = (l) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const summary = () => Object.keys(flows).filter((n) => rows.some((r) => r.flow === n)).map((flow) => {
  const r = rows.filter((x) => x.flow === flow);
  return { flow, succeeded: `${r.filter((x) => x.ok).length} of ${r.length}`, median_seconds: mid(r.map((x) => x.seconds)), model_calls: mid(r.map((x) => x.model_calls)), input_tokens: mid(r.map((x) => x.input_tokens)), estimated_input: mid(r.map((x) => x.estimated_input)), output_tokens: mid(r.map((x) => x.output_tokens)), contact_questions: mid(r.map((x) => x.asked.contact)), approvals: mid(r.map((x) => x.asked.approve)), windows: mid(r.map((x) => x.asked.window)) };
});
const save = () => writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), model: live ?? "SCRIPTED FIXTURE, not an AI model", kind: live ? "live, local, no cost" : "scripted", tokens: live ? "counted by the model server" : "none counted; estimated_input is characters / 4", runs_per_flow: runs, stopped_early: stopped, summary: summary(), rows }, null, 2));
try {
  for (const [flow, act] of Object.entries(flows)) {
    if (only && !only.some((o) => flow.toLowerCase().includes(o.toLowerCase()))) continue;
    for (let run = 1; run <= runs && !stopped; run++) {
      if (live && freeMemory() < 15) { stopped = `Stopped before "${flow}" run ${run}: only ${freeMemory()}% of memory was free.`; console.log(stopped); break; }
      const w = await newWedding("Ida", "Lou"), from = Date.now(), first = calls.length; let out;
      try { out = await act(w); } catch (e) { out = { ok: false, text: `The run broke: ${e.message.slice(0, 200)}`, v: null }; }
      const c = calls.slice(first), sum = (k) => c.reduce((n, x) => n + (x[k] ?? 0), 0);
      rows.push({ flow, run, ok: out.ok, seconds: Math.round((Date.now() - from) / 100) / 10, model_calls: c.length, failed_calls: c.filter((x) => !x.ok).length, input_tokens: live ? sum("input") : null, estimated_input: sum("estimated_input"), output_tokens: live ? sum("output") : null, asked: out.v?.asked ?? { contact: 0, approve: 0, window: 0 }, chose: c.map((x) => x.chose.join("+")), answer: out.text.slice(0, 400) });
      await out.v?.close(); save();
      console.log(`${out.ok ? "ok  " : "no  "} ${flow} #${run} ${rows.at(-1).seconds}s ${c.length} calls`);
    }
  }
} finally { await browser.close(); meter.close(); stop(); }
console.table(summary());
process.exit(live || rows.every((r) => r.ok) ? 0 : 1);
