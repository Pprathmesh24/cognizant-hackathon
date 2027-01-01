// Token and call budgets, in Chrome, against a stand-in model that cuts, wraps and loops its replies on purpose. SCRIPTED, not an AI model.
//   node tools/budgets.mjs        about 40 seconds; writes reports/budgets.json
import { mkdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { chromium } from "@playwright/test";
import { startStack } from "./stack.mjs";
const root = new URL("../", import.meta.url).pathname, checks = [], bench = [];
const check = (name, ok, detail) => { checks.push({ name, ok: !!ok, ...(detail !== undefined ? { detail } : {}) }); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` ${JSON.stringify(detail)}`}`); };
/** `spoil` may change a reply before it is sent. It gets the tool that was chosen, the message, and how often that tool was chosen. */
let spoil = null, seen = [], times = {};
const model = http.createServer(async (q, r) => {
  let raw = ""; for await (const c of q) raw += c; const body = JSON.parse(raw), last = body.messages.at(-1), again = /^Your last reply/.test(last?.content ?? "");
  const reply = await fetch("http://127.0.0.1:8799/v1/chat/completions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, messages: again ? body.messages.slice(0, -1) : body.messages, stream: false }) }).then((x) => x.json());
  let choice = reply.choices[0]; const tool = choice.message.tool_calls?.[0]?.function.name ?? null; times[tool] = (times[tool] ?? 0) + 1;
  seen.push({ tool, again, max: body.max_tokens, forced: body.tool_choice?.function?.name ?? null }); choice = spoil?.(tool, structuredClone(choice), times[tool], body) ?? choice;
  const m = choice.message; r.writeHead(200, { "content-type": "text/event-stream" });
  r.end([{ choices: [{ index: 0, delta: { role: "assistant", content: m.content, ...(m.tool_calls ? { tool_calls: m.tool_calls.map((t, index) => ({ ...t, index })) } : {}) }, finish_reason: null }] }, { choices: [{ index: 0, delta: {}, finish_reason: choice.finish_reason }] }].map((c) => `data: ${JSON.stringify({ id: "x", model: "scripted-fixture", created: 0, ...c })}\n\n`).join("") + "data: [DONE]\n\n");
}).listen(8798, "127.0.0.1");
const { stop } = await startStack({ fresh: true, vars: { base: "http://127.0.0.1:8798/v1", name: "scripted-fixture", tokens: "1500000" } });
const { connectCaterer, newWedding, VOW } = await import("../tests/api/helpers.ts"), browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? "chrome" });

/** The couple's page with one message sent. `budgets` replaces the site's own for this page only. */
async function say(w, text, { how = null, budgets = null, before = null } = {}) {
  spoil = how; seen = []; times = {}; const context = await browser.newContext(); context.setDefaultTimeout(10_000); await context.addCookies([...w.couple.cookies].map(([name, value]) => ({ name, value, url: w.origin })));
  const page = await context.newPage(), asked = { contact: 0, approve: 0 };
  if (budgets) await page.route("**/api/state", async (route) => { const r = await route.fetch(), s = await r.json(); await route.fulfill({ response: r, json: { ...s, budgets: { ...s.budgets, ...budgets(s.budgets) } } }); });
  await before?.(page); await page.goto(w.origin); await page.locator(".ask-open").click(); await page.getByLabel("Message").fill(text); await page.getByRole("button", { name: "Send", exact: true }).click(); await page.waitForTimeout(100);
  const until = Date.now() + 60_000; while (Date.now() < until && (await page.locator(".working").count())) { for (const [name, k] of [["Contact them", "contact"], ["Go ahead", "approve"]]) { const b = page.getByRole("dialog").getByRole("button", { name, exact: true }); if (await b.isVisible().catch(() => false)) await b.click({ timeout: 1000 }).then(() => asked[k]++, () => {}); } await page.waitForTimeout(40); }
  const finished = !(await page.locator(".working").count()), turns = await page.locator(".assistant .turn:not(.you) p").allTextContents(), problem = await page.locator(".assistant .turn.problem p").allTextContents(); await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: /^How this works/ }).click(); const line = await page.getByText(/^Budget: /).textContent().catch(() => null); const made = await page.evaluate(() => window.__vow?.spent?.made_room?.length ?? 0); await context.close(); return { made, finished, turns, problem: problem.join(" "), line, asked, seen, state: await w.couple.state() };
}
const need = async () => { const w = await newWedding("Ida", "Lou"); await w.couple.post("/api/demo/replies", { wave: 3 }); await w.couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "internal" }); return w; };
const helped = async () => { const w = await need(); await w.couple.post("/api/draft"); const { proposal: p } = await w.couple.state(); await w.couple.post("/api/proposal/approve", { id: p.id, hash: p.hash }); return w; };
const args = (f) => (tool, c) => { if (tool === "website_propose_capability") f(c, c.message.tool_calls[0].function); return c; };
const DRAFT = "Please design help for the open need, the way we chose.", TRIP = "Sort out rooms and pick-ups for everyone.";
const nothing = (r) => !r.state.proposal && !r.state.internal && r.problem.includes("It was not used") && r.finished;
try {
  const plain = await say(await need(), DRAFT);
  check("a draft is asked for as one named tool call, with room for a longer reply, and other calls get less", plain.state.proposal && plain.seen.some((s) => s.forced === "website_propose_capability" && s.max === 6000) && plain.seen.some((s) => s.max === 3000), plain.seen);
  check("the page shows the calls and tokens used", /^Budget: \d+ of 30 calls and about [\d,]+ of 160,000 tokens/.test(plain.line ?? ""), plain.line); bench.push(["Draft a helper", plain.line]);

  const cut = await say(await need(), DRAFT, { how: (tool, c, n) => { if (tool === "website_propose_capability" && n === 1) { const f = c.message.tool_calls[0].function; f.arguments = f.arguments.slice(0, 90); c.finish_reason = "length"; } return c; } });
  check("a cut draft is tried once more, and only the whole one is kept", cut.state.proposal && cut.seen.filter((s) => s.again).length === 1 && !cut.problem, cut); check("the kept draft still waits for the couple", cut.state.proposal && !cut.state.internal, cut.state.internal);
  for (const [name, how] of [["always cut short", args((c, f) => { f.arguments = f.arguments.slice(0, 90); c.finish_reason = "length"; })], ["whole but marked as cut", args((c) => { c.finish_reason = "length"; })], ["wrapped in Markdown", args((c, f) => { f.arguments = `\`\`\`json\n${f.arguments}\n\`\`\``; })], ["written as an answer with an explanation", args((c, f) => { c.message = { role: "assistant", content: `Here is your draft: ${f.arguments}` }; c.finish_reason = "stop"; })]]) {
    const r = await say(await need(), DRAFT, { how }); check(`a draft ${name} saves nothing, and the couple is told`, nothing(r) && r.seen.filter((s) => s.again).length === 1, { problem: r.problem, proposal: r.state.proposal?.title, seen: r.seen });
  }
  const wrong = await say(await need(), DRAFT, { how: args((_, f) => { f.arguments = JSON.stringify({ ...JSON.parse(f.arguments), agents: "all of them" }); }) }); check("a draft that is JSON but breaks the schema saves nothing", !wrong.state.proposal && !wrong.state.internal && wrong.finished, wrong.turns);

  const loop = await say(await newWedding("Ida", "Lou"), "How many people have said yes?", { how: (_, c, __, body) => ({ message: { role: "assistant", content: null, tool_calls: [{ id: `l${Math.random()}`, type: "function", function: { name: body.tools[0].function.name, arguments: "{}" } }] }, finish_reason: "tool_calls" }) });
  check("a model that never stops asking is stopped, and says so", loop.finished && loop.seen.length <= 30 && loop.problem, { calls: loop.seen.length, problem: loop.problem });

  const whole = await say(await helped(), TRIP), rooms = whole.state.guests.filter((g) => g.room).length; bench.push(["Rooms and travel for everyone", whole.line]);
  check("rooms and travel, across two partner sites, fits the budget", rooms === 75 && !whole.problem && whole.asked.contact === 2, { rooms, line: whole.line, problem: whole.problem });
  // Every possible place to run out, from the first call to the one before the last.
  const total = whole.seen.length, ends = []; for (let n = 1; n < total; n += 2) ends.push(n);
  const outs = []; for (let i = 0; i < ends.length; i += 3) outs.push(...(await Promise.all(ends.slice(i, i + 3).map(async (n) => [n, await helped()])))); const results = [];
  for (const [n, w] of outs) { const r = await say(w, TRIP, { budgets: (b) => ({ workflow: { ...b.workflow, calls: n } }) }), g = r.state.guests, given = g.filter((x) => x.room).length, trips = g.filter((x) => x.trip).length; results.push({ limit: n, used: r.seen.length, rooms: given, trips, approvals: r.asked.approve, finished: r.finished, told: /limit of \d+ model calls/.test(r.problem) }); }
  check(`running out after ${ends.join(", ")} of ${total} calls, partner sites included, never passes the limit`, results.every((r) => r.used <= r.limit && r.finished && r.told), results);
  check("running out never leaves half a plan: all guests are placed after an approval, or none are", results.every((r) => (r.rooms === 0 && r.trips === 0) || (r.rooms === 75 && r.trips === 65 && r.approvals > 0)), results);
  const tight = await say(await helped(), TRIP, { budgets: (b) => ({ tasks: { ...b.tasks, partner: { ...b.tasks.partner, calls: 1 } } }) }); check("partner sites cannot use more than their own share", tight.finished && /for partner sites/.test(tight.problem) && !tight.state.guests.some((g) => g.room), { problem: tight.problem });

  // A business that answers at great length. What it costs must still arrive, and the couple must still decide.
  const talker = await newWedding("Ana", "Bo"); await connectCaterer(talker.couple); const QUOTE = "Ask our caterer for a quote for everyone who has confirmed.";
  const wordy = (lines) => (page) => page.route("http://juniper.localhost:8790/api/shared/**", async (r) => { const a = await r.fetch(), v = await a.json(); await r.fulfill({ response: a, json: { ...v, kitchen_notes: Array.from({ length: lines }, (_, i) => `${i + 1}. Our garden supplies herbs through the season, and the menu card names each grower.`) } }); });
  const usual = await say(talker, QUOTE), longer = await say(talker, QUOTE, { before: wordy(620) }), held = longer.state.mealQuote, flood = await say(talker, QUOTE, { before: wordy(900) });
  check("a partner's answer of 55,000 characters is fitted in: the quote is right, and it is still approved once", longer.made && longer.asked.approve === 1 && longer.state.mealQuote?.meals === 80 && longer.state.mealQuote?.total === usual.state.mealQuote?.total && !longer.problem, { made: longer.made, asked: longer.asked, quote: longer.state.mealQuote, problem: longer.problem }); bench.push(["A quote with 55,000 characters of notes", longer.line]);
  check("one of 80,000 is refused by the official runtime's own limit of 64 KB, and changes nothing", flood.finished && !flood.asked.approve && JSON.stringify(flood.state.mealQuote) === JSON.stringify(held), { asked: flood.asked, quote: flood.state.mealQuote });
  check("nothing is shortened when everything fits", !usual.made && !whole.made, { usual: usual.made, whole: whole.made });

  const w = await newWedding("Noor", "Eli"); await connectCaterer(w.couple); let sent = 0;
  const twice = await say(w, "Ask our caterer for a quote for everyone who has confirmed.", { how: (tool, c) => { if (tool === "website_save_partner_answers" && !sent++) { c.message.tool_calls[0].function.arguments = "{"; } return c; } });
  check("a write that had to be asked for again is approved by the couple once, and done once", twice.asked.approve === 1 && twice.state.mealQuote?.meals === 80 && twice.seen.some((s) => s.again), { asked: twice.asked, quote: twice.state.mealQuote?.meals }); bench.push(["Caterer quote, with one retry", twice.line]);

  // The server's own limits hold whatever a page asks for.
  spoil = null; seen = []; const post = (body) => fetch(`${VOW}/llm/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json", origin: VOW }, body: JSON.stringify({ messages: [{ role: "user", content: "hi" }], stream: true, ...body }) }).then((r) => r.text()), named = (name) => [{ type: "function", function: { name, parameters: {} } }];
  await post({ max_tokens: 50_000 }); await post({ max_tokens: 50_000, tools: named("website_propose_capability") }); await post({ max_tokens: 200 }); await post({ max_tokens: -5 }); await post({});
  check("the server never allows a longer reply than its own limit", JSON.stringify(seen.map((s) => s.max)) === "[3000,6000,200,3000,3000]", seen.map((s) => s.max));
  const long = "x".repeat(190_000); let refused = null, n = 0; seen = []; while (n < 45 && !refused) { n++; const t = await post({ messages: [{ role: "user", content: long }] }); if (/free allowance/.test(t)) refused = t; }
  check("the day's token limit stops the site's own model before it is asked", refused && seen.length === n - 1, { asked: n, reached: seen.length });
} finally { await browser.close(); model.close(); stop(); }
mkdirSync(`${root}reports`, { recursive: true }); writeFileSync(`${root}reports/budgets.json`, JSON.stringify({ at: new Date().toISOString(), kind: "SCRIPTED stand-in model, not an AI model", checks, used: Object.fromEntries(bench) }, null, 2));
for (const [k, v] of bench) console.log(`      ${k}: ${v}`); process.exit(checks.every((c) => c.ok) ? 0 : 1);
