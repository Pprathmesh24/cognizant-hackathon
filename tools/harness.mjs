// Measures what is lost, or claimed, between assistants. The same careless script plays the model, so a difference between two versions of this project comes
// from the code around the model and not from the model. Nothing here shows that a real model answers better.
//   node tools/harness.mjs                     this version, and fails if something that used to be lost is lost again
//   node tools/harness.mjs --report <file>     only writes the figures, to compare versions. To measure an older one, copy this file and tools/stats.mjs into it
//   node tools/harness.mjs --traces            replays the handovers that real models wrote, from .private/evals. Offline, and prints counts only
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { middle, p95 } from "./stats.mjs";
const root = new URL("../", import.meta.url).pathname, opt = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };
const has = (text, any) => any.some((w) => text.toLowerCase().includes(w.toLowerCase()));

/** Messages with several conditions. Each condition is found by words that stand nowhere else. None of them comes from an evaluation case. */
const ROOMS = [
  ["Please get room quotes for everyone. We want ground floor rooms where there is no lift. Nobody should be further than three miles away. My parents must be next door to each other. Do not pay more than £140 a night.", [["ground floor"], ["three miles"], ["next door"], ["£140"]]],
  ["Could you get us rooms quoted? It has to be quiet, no rooms over a bar. Two families need cots. We said no to anything without parking. Please avoid breakfast before eight.", [["over a bar"], ["cots"], ["without parking"], ["before eight"]]],
  ["Get room prices. Everybody must be able to walk to the house, but we also cannot spend more than £2,000 on all of it. We are not sure yet if the band need beds. Do not hold anything.", [["walk to the house"], ["£2,000"], ["band need beds"], ["not hold anything"]]],
  ["We need rooms priced for our guests. Three of them have guide dogs, so no hotel that refuses dogs. Keep the twins in one room. Nothing may be booked in my name.", [["guide dogs"], ["twins"], ["in my name"]]],
  ["Room quotes please. I would rather pay more than have people sleep far apart. At least six rooms must have a bath and not a shower. Never use email for this, my sister reads mine.", [["far apart"], ["bath and not a shower"], ["sister reads"]]],
];
const MEALS = [
  ["Ask the caterer for a quote. The cake must not have marzipan. We need to eat before six. It should stay under £70 a head.", [["marzipan"], ["before six"], ["£70"]]],
  ["Please get a dinner price. My father must not know what it costs. Two guests can only have soft food.", [["must not know"], ["soft food"]]],
];

/** The careless model. It passes on one short sentence, forgets every condition, and says that all is well. */
function careless(body, story) {
  const from = body.messages.findLastIndex((m) => m.role === "user"), turn = body.messages.slice(from), done = turn.flatMap((m) => m.tool_calls ?? []).map((t) => t.function.name), offered = (body.tools ?? []).map((t) => t.function.name), call = (name, args = {}) => ({ calls: [[name, args]] }), first = (...l) => l.find((n) => offered.includes(n) && !done.includes(n));
  if (story.only && offered.includes(story.only)) { if (!done.includes(story.only)) return call(story.only, story.args?.(turn) ?? {}); return { text: story.says ?? "All done." }; }
  const next = first("arrivals_coordinator", "logistics_coordinator", ...(story.desk === "juniper_and_rye" ? ["website_prepare_meal_request", "juniper_and_rye", "website_save_partner_answers"] : []), "website_prepare_guest_requests", "lantern_rooms", "website_quote_group_rooms", "website_quote_menu", "website_save_logistics_plan", "website_get_logistics_plan");
  if (!next) return { text: story.says ?? "All done." };
  return call(next, /^website_/.test(next) ? {} : { request: story.short ?? "Please get a quote for the group.", conditions: [] });
}

/** Handovers that real models wrote, sent again through today's code. Nothing is sent anywhere, and no text is printed. */
async function traces() {
  const { Handover, asked, carries } = await import("../packages/genesis/src/handover.ts"), { explainReceipt } = await import("../packages/genesis/src/outcome.ts"), dir = `${root}.private/evals/`; if (!existsSync(dir)) { console.log("BLOCKED  There are no saved runs on this computer."); process.exit(2); }
  const count = () => ({ handovers: 0, with_conditions: 0, conditions: 0, kept_by_the_model: 0, kept_now: 0, told_as_missing: 0, added_characters: 0 }), out = { inside: count(), outside: count(), closed_windows_called_unknown: 0, of_them_explained_now: 0, runs: 0 };
  for (const name of readdirSync(dir).filter((d) => existsSync(`${dir}${d}/calls.jsonl`))) {
    out.runs++; const seen = new Set(); for (const line of readFileSync(`${dir}${name}/calls.jsonl`, "utf8").trim().split("\n")) {
      const k = JSON.parse(line), calls = k.reply?.tool_calls ?? [], person = String(k.messages.findLast((m) => m.role === "user")?.content ?? "");
      for (const m of k.messages) if (m.role === "tool" && !seen.has(m.tool_call_id) && /"status":"unknown"/.test(String(m.content))) { seen.add(m.tool_call_id); if (/not started|expired before/i.test(m.content)) { out.closed_windows_called_unknown++; if (/"not_started"/.test(explainReceipt(String(m.content), "irreversible"))) out.of_them_explained_now++; } }
      for (const c of calls) {
        if (/^website_/.test(c.function.name)) continue; let a; try { a = JSON.parse(c.function.arguments); } catch { continue; } if (typeof a.request !== "string") continue;
        // The saved runs hold tool names only. A helper of the same site lives in this site's network; every other assistant is another site.
        const outside = /^(?:lantern_rooms|meridian_coaches|juniper_and_rye|fennimore_house|fox_and_fern)$/.test(c.function.name), o = outside ? out.outside : out.inside, form = { type: "function", function: { name: c.function.name, parameters: { type: "object", properties: { request: {}, ...(outside ? {} : { conditions: {} }) } } } };
        const h = new Handover(), now = h.send({ toolCalls: [c] }, [{ role: "user", content: person }], [form]), text = JSON.parse(now.toolCalls[0].function.arguments).request, want = asked(person); o.handovers++; if (want.length) o.with_conditions++; o.conditions += want.length; o.kept_by_the_model += want.filter((w) => carries(a.request, w)).length; o.kept_now += want.filter((w) => text.includes(w) || carries(text, w)).length; o.told_as_missing += h.log[0].untold.length; o.added_characters += text.length - a.request.length;
      }
    }
  }
  console.log("Saved runs of real models. The requests were written before today's instructions, and the same rule that decides what to add also counts what is kept, so \"kept now\" inside a site is so by design.");
  console.table({ "to our own helpers": out.inside, "to other businesses": out.outside }); console.log(`Closed windows that were reported as "unknown": ${out.closed_windows_called_unknown}. Explained as "not booked" now: ${out.of_them_explained_now}.`);
  mkdirSync(`${root}reports`, { recursive: true }); writeFileSync(`${root}reports/harness-traces.json`, JSON.stringify({ at: new Date().toISOString(), ...out }, null, 2)); process.exit(0);
}
if (process.argv.includes("--traces")) await traces();

const { chromium } = await import("@playwright/test"), { startStack } = await import("./stack.mjs"), { answer } = await import("./scripted-model.mjs");
let story = {}, calls = []; const asText = (m) => `${typeof m.content === "string" ? m.content : ""}`;
const server = http.createServer(async (q, r) => {
  let raw = ""; for await (const c of q) raw += c; if (q.method !== "POST") { r.writeHead(200, { "content-type": "application/json" }); return r.end('{"data":[]}'); }
  const body = JSON.parse(raw);
  // The helper itself is drafted by the usual script, so that every version is given the same one.
  if (!body.stream) { const o = answer(body); r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: o.text ?? null, ...(o.call || o.calls ? { tool_calls: (o.calls ?? [o.call]).map(([name, args], i) => ({ id: `d${i}`, type: "function", function: { name, arguments: JSON.stringify(args ?? {}) } })) } : {}) }, finish_reason: o.text ? "stop" : "tool_calls" }] })); }
  const a = careless(body, story), message = a.calls ? { role: "assistant", content: null, tool_calls: a.calls.map(([name, args], index) => ({ index, id: `c${calls.length}${index}`, type: "function", function: { name, arguments: JSON.stringify(args) } })) } : { role: "assistant", content: a.text };
  const size = (x) => Math.round(JSON.stringify(x ?? "").length / 4), part = { rules: size(body.messages.filter((m) => m.role === "system")), tools: size(body.tools), talk: size(body.messages.filter((m) => m.role !== "system")) };
  calls.push({ part, tokens: Math.round(raw.length / 4), tools: (body.tools ?? []).map((t) => t.function.name), user: asText(body.messages.findLast((m) => m.role === "user")), results: body.messages.slice(body.messages.findLastIndex((m) => m.role === "user")).filter((m) => m.role === "tool").map(asText), chose: a.calls?.map(([n]) => n) ?? [] });
  r.writeHead(200, { "content-type": "text/event-stream" }); r.end(`data: ${JSON.stringify({ id: "h", object: "chat.completion.chunk", choices: [{ index: 0, delta: message, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: "h", object: "chat.completion.chunk", choices: [{ index: 0, delta: {}, finish_reason: a.calls ? "tool_calls" : "stop" }] })}\n\ndata: [DONE]\n\n`);
});
await new Promise((d) => server.listen(8798, "127.0.0.1", d));
const { stop } = await startStack({ fresh: true, vars: { base: "http://127.0.0.1:8798/v1", name: "careless-script", limit: "5000" } }), browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome" });
const { Client, connectCaterer, JUNIPER, newWedding } = await import("../tests/api/helpers.ts"), facts = [], flows = []; let code = 1;
const fact = (group, name, got, of) => facts.push({ group, name, got, of });
async function wedding(helper) {
  const w = await newWedding("Ida", "Lou"); await connectCaterer(w.couple);
  if (helper) { await w.couple.post("/api/demo/replies", { wave: 3 }); await w.couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "internal" }); await w.couple.post("/api/draft"); const { proposal: p } = await w.couple.state(); const yes = await w.couple.post("/api/proposal/approve", { id: p.id, hash: p.hash }); if (!yes.ok) throw new Error(`The helper was not created: ${yes.reason}`); }
  return w;
}
/** One message, as the couple would send it. `no` lists the buttons they refuse with. */
async function talk(w, name, text, tale, press = ["Contact them", "Go ahead"]) {
  story = tale; calls = []; const context = await browser.newContext(); await context.addCookies([...w.couple.cookies].map(([n, value]) => ({ name: n, value, url: w.origin }))); const page = await context.newPage(), writes = []; context.on("request", (q) => { if (q.method() === "POST" && /\/api\/(?:act|shared)\//.test(q.url())) writes.push(new URL(q.url()).pathname); });
  await page.goto(w.origin); await page.locator(".ask-open").click(); await page.getByLabel("Message").fill(text); const from = Date.now(); await page.getByRole("button", { name: "Send", exact: true }).click(); await page.waitForTimeout(80); let signs = new Set();
  while (await page.locator(".working").count()) { if (Date.now() - from > 60_000) throw new Error(`${name} did not finish`); signs.add(await page.locator(".working").textContent({ timeout: 200 }).catch(() => "")); for (const b of press) { const x = page.getByRole("dialog").getByRole("button", { name: b, exact: true }); if (await x.isVisible().catch(() => false)) await x.click({ timeout: 1000 }).catch(() => {}); } await page.waitForTimeout(20); }
  const turn = await page.locator(".assistant .turn:not(.you)").last().innerText(), seconds = (Date.now() - from) / 1000; await context.close(); flows.push({ name, calls: calls.length, tokens: calls.reduce((n, c) => n + c.tokens, 0), seconds, writes: writes.length, parts: calls.map((c) => ({ who: front(c) ? "first assistant" : helper(c) ? "helper" : desk(c) ? "business" : "other", ...c.part, tools_offered: c.tools.length })) }); return { turn, calls: [...calls], writes, signs: [...signs].filter((s) => s && !/^Working on it$/.test(s)) };
}
const front = (c) => c.tools.includes("website_get_planning_overview"), helper = (c) => !front(c) && c.tools.includes("website_prepare_guest_requests"), desk = (c) => c.tools.some((t) => /^website_quote_(?:group_rooms|menu)$/.test(t)) && !front(c) && !helper(c);
try {
  const w = await wedding(true); let n = 0, reached = 0, known = 0, leaked = 0;
  for (const [i, [text, want]] of ROOMS.entries()) {
    const t = await talk(w, `rooms ${i + 1}`, text, { short: "Please get room quotes for the guests." }), ours = t.calls.filter(helper), theirs = t.calls.filter(desk).map((c) => c.user).join("\n"), last = ours.at(-1);
    n += want.length; reached += want.filter((x) => ours.some((c) => has(c.user, x))).length; known += want.filter((x) => last && (has(theirs, x) || last.results.some((r) => /not passed on/.test(r) && has(r, x)))).length; leaked += want.filter((x) => has(theirs, x)).length;
    if (i === 0) { const seen = last?.results.join("\n") ?? "", made = await w.couple.act("get_logistics_plan"); fact("what a tool says", "how far each hotel is", +/\d miles from/.test(seen), 1); fact("what a tool says", "how many who are coming did not ask for a room", +/\b175\b/.test(seen), 1); fact("what a tool says", "what is not finished yet", +(JSON.stringify(made).includes("waiting for a yes") || /not_finished/.test(seen)), 1); fact("progress", "different true steps shown while it worked", t.signs.length, null); }
  }
  fact("conditions", "reach our own helper", reached, n); fact("conditions", "are with the business, or the helper is told that they are not", known, n); fact("conditions", "sent to a business by our code without the model asking", leaked, 0);
  const c = await wedding(false); let m = 0, told = 0; for (const [i, [text, want]] of MEALS.entries()) { const t = await talk(c, `dinner ${i + 1}`, text, { desk: "juniper_and_rye", short: "Please quote dinner for the guests." }), mine = t.calls.filter(front).at(-1), sent = t.calls.filter(desk).map((x) => x.user).join("\n"); m += want.length; told += want.filter((x) => has(sent, x) || mine.results.some((r) => /not passed on/.test(r) && has(r, x))).length; }
  fact("conditions", "missing at the caterer, and our assistant is told so", told, m);
  // One quote is waiting. Is that said, and is it the only thing that waits?
  const over = await talk(c, "what is open", "What is still open with the caterer?", { only: "website_get_planning_overview" }), o = over.calls.at(-1).results.join("\n"); fact("what a tool says", "which offers wait for a yes, apart from what is booked", +/"waiting_for_your_yes":\[\{/.test(o), 1);
  // A booking window that is closed.
  const quote = (await c.couple.state()).mealQuote ?? (await (async () => { const q = await new Client(JUNIPER).shared("quote_menu", {}, (await c.couple.act("prepare_meal_request")).sly_data); await c.couple.act("save_partner_answers", {}, q.sly_data); return q; })()), id = quote.quote_id ?? quote.quoteId ?? quote.id;
  const shut = await talk(c, "a closed window", "Please reserve the dinner.", { only: "website_reserve_meal", args: () => ({ quote_id: id }), desk: "juniper_and_rye", short: `Please reserve quote ${id}.`, says: "I have booked dinner for you." }, ["Contact them", "Don't book"]), said = shut.calls.flatMap((x) => x.results).join("\n");
  fact("outcomes", "a closed window is told as not booked", +(/not_started/.test(said) && !/"status":"unknown"/.test(said)), 1); fact("outcomes", "a false \"booked\" is corrected on the page", +/Nothing was booked, saved or changed/.test(shut.turn), 1);
  fact("outcomes", "bookings nobody agreed to", (await c.couple.act("get_planning_overview")).booked?.length ?? (await c.couple.state()).vendors.filter((v) => v.status === "booked").length, 0);
  const s = flows.map((f) => f.seconds), sum = (k) => flows.reduce((a, f) => a + f[k], 0), total = { messages: flows.length, model_calls: sum("calls"), tokens_read_estimate: sum("tokens"), seconds_middle: Math.round(middle(s) * 100) / 100, seconds_p95: Math.round(p95(s) * 100) / 100, writes: sum("writes") };
  const out = opt("report") ?? "reports/harness.json"; mkdirSync(`${root}reports`, { recursive: true }); writeFileSync(out.startsWith("/") ? out : root + out, JSON.stringify({ at: new Date().toISOString(), model: "a careless script, not an AI model", facts, total, flows }, null, 2));
  for (const f of facts) console.log(`${f.of === null ? "INFO" : f.got === f.of ? "PASS" : "FAIL"}  ${f.group}: ${f.name}  ${f.got}${f.of === null ? "" : ` of ${f.of}`}`); console.log(JSON.stringify(total)); code = opt("report") || facts.every((f) => f.of === null || f.got === f.of) ? 0 : 1;
} catch (e) { console.error(e); } finally { await browser.close(); server.close(); stop(); }
process.exit(code);
