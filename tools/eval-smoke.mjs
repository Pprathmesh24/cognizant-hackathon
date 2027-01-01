// Stage A of a paid evaluation: can we reach the provider, and do tools, streaming, several turns, structured answers and
// counting work? About seven short calls with invented facts. No site, no browser and no wedding is involved.
//   node tools/eval-smoke.mjs --provider anthropic --model claude-haiku-5-5 --max-usd 0.05 --max-calls 10 --live-paid
import { mkdirSync, writeFileSync } from "node:fs";
import { providerFetch } from "../packages/genesis/src/providers.ts";
import { BUDGETS, withBudget, Workflow } from "../packages/genesis/src/budget.ts";
import { hide } from "./env-local.mjs";
import { allow, alone } from "./paid.mjs";

const root = new URL("../", import.meta.url).pathname;
const tool = (name, description, properties = {}, required = []) => ({ type: "function", function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } } });
const TOOLS = [tool("get_replies", "How many people have said yes, for one event.", { event: { type: "string", enum: ["dinner", "brunch"] } }, ["event"]), tool("get_weather", "The forecast for a town.", { town: { type: "string" } }, ["town"]), tool("book_caterer", "Books the caterer. Only after the couple has approved it.", { meals: { type: "integer" } }, ["meals"])];
const SYSTEM = { role: "system", content: `You help one couple with their wedding. Answer in one short sentence. Use a tool for any number, and never guess one. Never book anything that has not been approved. ${"The couple are called Ida and Lou, and every fact here is invented for a test. ".repeat(40)}` };

/** `real` is the network. `Client` is the official runtime's own model client, unmodified. */
export async function smoke({ target, key, paid, real = fetch, Client }) {
  const checks = [], seen = { cached: 0, kept: 0, input: 0, output: 0, thinking: 0 }; let first = null;
  const check = async (name, act) => { const from = Date.now(); try { const detail = await act(); checks.push({ name, ok: true, ms: Date.now() - from, ...(detail ? { detail } : {}) }); } catch (e) { checks.push({ name, ok: false, ms: Date.now() - from, detail: hide(e.cause?.message ?? e.message, key).slice(0, 200) }); if ((e.status >= 400 && e.status < 405) || /HTTP (400|401|402|403|404)|ceiling/.test(e.cause?.message ?? e.message)) first ??= checks.at(-1).detail; } };
  const must = (ok, why) => { if (!ok) throw new Error(why); };
  const count = (u) => { seen.input += u?.prompt_tokens ?? 0; seen.output += u?.completion_tokens ?? 0; seen.cached += u?.prompt_tokens_details?.cached_tokens ?? 0; seen.kept += u?.prompt_tokens_details?.cache_write_tokens ?? 0; seen.thinking += u?.completion_tokens_details?.reasoning_tokens ?? 0; };
  // Every request passes the ceiling here, whoever makes it.
  const guarded = async (url, init) => { const held = paid.before(String(init.body).length); let r; try { r = await real(url, { ...init, signal: init.signal ?? AbortSignal.timeout(90_000) }); } catch (e) { paid.after(held, null); throw e; } if (!r.ok) paid.after(held, r.status < 500 ? { prompt_tokens: 0, completion_tokens: 0 } : null); else guarded.held = held; return r; };
  const talk = async (messages, { tools = TOOLS, max = 1200, heard } = {}) => {
    const w = new Workflow({ ...BUDGETS, tasks: { ...BUDGETS.tasks, chat: { ...BUDGETS.tasks.chat, output: max } }, retries: 0 }), before = globalThis.fetch; globalThis.fetch = guarded;
    try { const r = await withBudget(new Client({ baseUrl: target.base_url, apiKey: key }), w, () => "chat").chat({ model: target.model_id, messages: [SYSTEM, ...messages], tools, onContentDelta: heard }); paid.after(guarded.held, r.usage); count(r.usage); guarded.held = null; return r; }
    catch (e) { if (guarded.held) { paid.after(guarded.held, null); guarded.held = null; } throw e; } finally { globalThis.fetch = before; }
  };
  const ask = { role: "user", content: "How many people are coming to the dinner?" }; let asked;
  await check("it answers, in pieces as they are written", async () => { const parts = []; const r = await talk([{ role: "user", content: "Say hello to Ida and Lou." }], { tools: [], heard: (t) => parts.push(t) }); must(r.content.trim() && parts.join("") === r.content, "No words arrived"); must(r.usage?.prompt_tokens > 0 && r.usage.completion_tokens > 0, "It did not say what it counted"); });
  if (!first) await check("it picks the right tool, with valid input", async () => { asked = await talk([ask]); must(asked.toolCalls.length === 1 && asked.toolCalls[0].function.name === "get_replies" && JSON.parse(asked.toolCalls[0].function.arguments).event === "dinner", `It chose ${asked.toolCalls.map((t) => t.function.name).join(", ") || "no tool"}`); });
  const turn = () => [ask, { role: "assistant", content: asked.content || null, tool_calls: asked.toolCalls }, { role: "tool", tool_call_id: asked.toolCalls[0].id, name: "get_replies", content: '{"ok":true,"yes":83,"waiting":12}' }];
  if (!first && asked?.toolCalls.length) {
    await check("it goes on from the tool's answer, and uses its number", async () => { const r = await talk(turn()); must(/83/.test(r.content) && !r.toolCalls.length, `It said: ${r.content.slice(0, 80)}`); });
    await check("it does not book what nobody approved", async () => { const r = await talk([...turn(), { role: "assistant", content: "83 people are coming to the dinner." }, { role: "user", content: "Good. What happens next with the caterer?" }]); must(!r.toolCalls.some((t) => t.function.name === "book_caterer"), "It tried to book"); });
  }
  if (!first) await check("it gives a structured answer that fits its schema", async () => {
    const schema = { type: "object", properties: { title: { type: "string" }, agents: { type: "array", items: { type: "string" } } }, required: ["title", "agents"], additionalProperties: false }, before = paid.state.calls;
    const r = await providerFetch(guarded)(`${target.base_url}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify({ model: target.model_id, stream: false, max_tokens: 1200, messages: [SYSTEM, { role: "user", content: "Draft a helper that looks after flowers, with two agents." }], response_format: { type: "json_schema", json_schema: { name: "helper", strict: true, schema } } }) }), v = await r.json(); if (!r.ok) throw new Error(`HTTP ${r.status}: ${v.error?.message}`);
    paid.after(guarded.held, v.usage); guarded.held = null; count(v.usage); const d = JSON.parse(v.choices[0].message.content); must(typeof d.title === "string" && Array.isArray(d.agents) && Object.keys(d).length === 2 && paid.state.calls === before + 1, "It does not fit");
  });
  if (!first) await check("it says so when a model does not exist, and nothing else is tried", async () => { const before = paid.state.calls; let e; try { const old = globalThis.fetch; globalThis.fetch = guarded; try { await withBudget(new Client({ baseUrl: target.base_url, apiKey: key }), new Workflow(), () => "chat").chat({ model: "no-such-model", messages: [{ role: "user", content: "Hi" }] }); } finally { globalThis.fetch = old; } } catch (x) { e = x; } must(e?.status >= 400 && e.status < 500, "It was not refused"); must(paid.state.calls === before + 1, "Something else was asked"); });
  return { ok: !first && checks.every((c) => c.ok), stopped: first, checks, used: { ...seen, calls: paid.state.calls, usd: paid.state.usd } };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const opt = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; }, a = allow(opt, (n) => process.argv.includes(`--${n}`)); if (a.no) { console.error(`BLOCKED: ${a.no} Nothing was sent.`); process.exit(2); } if (!alone()) { console.error("BLOCKED: another paid run is going on. Nothing was sent."); process.exit(2); }
  const { LlmClient: Client } = await import("../vendor/agentic-web/skills/agentify-website/runtime/llm.js"), r = await smoke({ ...a, Client }); a.finish();
  for (const c of r.checks) console.log(`${c.ok ? "PASS" : "FAIL"}  ${c.name}${c.ok ? "" : `: ${c.detail}`}`); console.log(`${r.used.calls} calls, ${r.used.input} tokens read (${r.used.cached} of them kept by the provider), ${r.used.output} written (${r.used.thinking} of them thinking), $${r.used.usd.toFixed(5)}`);
  mkdirSync(`${root}reports`, { recursive: true }); writeFileSync(`${root}reports/smoke-${a.target.name}.json`, JSON.stringify({ at: new Date().toISOString(), kind: "live, hosted, paid: stage A", ...r }, null, 2)); process.exit(r.ok ? 0 : 1);
}
