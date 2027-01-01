import http from "node:http";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { type Client, newWedding, open } from "../api/helpers.ts";
import { openDb } from "../api/db.ts";

/** A stand-in provider with pretend prices. It counts what it is told to and can be slow, silent or broken. No model and no money. */
const seen: Array<{ headers: http.IncomingHttpHeaders; body: any }> = []; let usage: { prompt_tokens: number; completion_tokens: number } | null, wait = 0, status = 200;
const provider = http.createServer(async (q, r) => {
  let raw = ""; for await (const c of q) raw += c; seen.push({ headers: q.headers, body: JSON.parse(raw) }); if (wait) await new Promise((f) => setTimeout(f, wait));
  if (status !== 200) { r.writeHead(status); return r.end("{}"); } const stream = seen.at(-1)!.body.stream;
  const choice = { index: 0, [stream ? "delta" : "message"]: { role: "assistant", content: "Yes." }, finish_reason: "stop" };
  r.writeHead(200, { "content-type": stream ? "text/event-stream" : "application/json" });
  if (!stream) return r.end(JSON.stringify({ choices: [choice], usage })); r.end(`data: ${JSON.stringify({ choices: [choice] })}\n\n${usage ? `data: ${JSON.stringify({ choices: [], usage })}\n\n` : ""}data: [DONE]\n\n`);
});
beforeAll(() => new Promise<void>((r) => { provider.listen(8798, "127.0.0.1", r); })); afterAll(() => { provider.close(); });
const sql = (text: string) => { const { db, close } = openDb("apps/edge", false); db.exec("PRAGMA busy_timeout = 4000"); db.exec(text); close(); };
const total = () => { const { db, close } = openDb("apps/edge"); const t = db.prepare("SELECT spent, held FROM ai_total").get() as { spent: number; held: number }; close(); return t; };
beforeEach(() => { seen.length = 0; usage = { prompt_tokens: 1000, completion_tokens: 100 }; wait = 0; status = 200; sql("UPDATE ai_total SET spent = 0, held = 0, stopped = 0"); });

const ask = async (c: Client, more: Record<string, unknown> = {}, text = "Tell me something.") => {
  const r = await fetch(`${c.base}/llm/v1/chat/completions`, { method: "POST", headers: { "content-type": "application/json", origin: c.base, cookie: [...c.cookies].map(([k, v]) => `${k}=${v}`).join("; ") }, body: JSON.stringify({ messages: [{ role: "user", content: text }], stream: false, ...more }) });
  return r.text();
};
const paid = async (budget_usd: number, roles = ["guest", "couple"]) => { const w = await newWedding("Ida", "Lou"), on = await w.couple.post("/api/ai", { on: true, budget_usd, roles, days: 5 }); expect(on.ok).toBe(true); const guest = async (id: string) => (await open((await w.couple.post("/api/invite", { guest: id })).link)).client; return { ...w, guest, ai: async () => (await w.couple.state()).ai }; };
const settled = async (w: { ai: () => Promise<any> }, calls: number) => { for (let i = 0; i < 40; i++) { const a = await w.ai(); if (a.used.reduce((n: number, u: any) => n + u.calls, 0) >= calls) return a; await new Promise((r) => setTimeout(r, 50)); } throw new Error("never settled"); };

it("is off until the couple offers it, pays for a guest from the right model, and counts what was really used", async () => {
  const w = await newWedding("Ida", "Lou"), { client: g } = await open((await w.couple.post("/api/invite", { guest: "g001" })).link);
  await ask(g); expect(seen).toHaveLength(0); expect((await g.post("/api/ai", { on: true, budget_usd: 1, roles: ["guest"] })).ok).toBe(false); expect((await g.state()).ai).toBeUndefined();
  for (const bad of [{ budget_usd: 9 }, { budget_usd: 0 }, { budget_usd: 1, roles: [] }, { budget_usd: 1, roles: ["guest"], days: 400 }]) expect((await w.couple.post("/api/ai", { on: true, roles: ["guest"], ...bad })).ok).toBe(false);
  await w.couple.post("/api/ai", { on: true, budget_usd: 1, roles: ["guest"], days: 5 }); expect(await ask(g)).toContain("Yes.");
  expect(seen).toHaveLength(1); expect(seen[0]!.body).toMatchObject({ model: "small", max_tokens: 500 }); // short answers for guests, whatever is asked for
  expect(seen[0]!.headers).toMatchObject({ authorization: "Bearer practice-sponsor-key" }); expect(seen[0]!.headers.cookie).toBeUndefined();
  const a = await settled({ ai: async () => (await w.couple.state()).ai }, 1); expect(a.spent).toBeCloseTo(0.0012, 6); expect(total()).toEqual({ spent: 1200, held: 0 });
  await ask(w.couple); expect(seen).toHaveLength(1); // the couple did not offer it to themselves
  await ask(g, { max_tokens: 90_000, model: "huge", stream: true }); expect(seen[1]!.body).toMatchObject({ model: "small", max_tokens: 500, stream_options: { include_usage: true } }); expect((await settled({ ai: async () => (await w.couple.state()).ai }, 2)).spent).toBeCloseTo(0.0024, 6);
});

it("never passes the limit when many ask at once, warns at each level, and stops for good", async () => {
  const w = await paid(0.05, ["couple"]); usage = { prompt_tokens: 500, completion_tokens: 550 }; wait = 150; // each may cost up to 0.0122 and does cost 0.013
  const all = await Promise.all(Array.from({ length: 12 }, () => ask(w.couple, { max_tokens: 600 }))); expect(all.filter((t) => t.includes("Yes.")).length).toBe(4); expect(seen).toHaveLength(4); expect(all.filter((t) => t.includes("used up"))).toHaveLength(8);
  wait = 0; await settled(w, 4); const until = seen.length; for (let i = 0; i < 3; i++) await ask(w.couple, { max_tokens: 600 }); expect(seen.length).toBe(until);
  const levels = (await w.couple.state()).events.filter((e: any) => e.kind === "ai_level").map((e: any) => e.detail.percent); expect(new Set(levels).size).toBe(levels.length); expect(Math.max(...levels)).toBeGreaterThanOrEqual(95); expect(total().held).toBe(0);
  await w.couple.post("/api/ai", { on: true, budget_usd: 1, roles: ["couple"] }); expect(await ask(w.couple)).toContain("Yes."); // only the couple can raise it
});

it("is one allowance for every site of the wedding", async () => {
  const w = await paid(0.03, ["couple"]); await w.couple.post("/api/demo/replies", { wave: 3 }); await w.couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "external" }); await w.couple.post("/api/draft"); const p = (await w.couple.state()).proposal, made = await w.couple.post("/api/proposal/approve", { id: p.id, hash: p.hash });
  await w.couple.post("/api/site/activate", { label: made.label, passed: true }); const to = (await w.couple.post("/api/handoff", { label: made.label })).url, { client: child, entered } = await open(to); expect(entered.ok).toBe(true); usage = { prompt_tokens: 1000, completion_tokens: 1200 };
  expect(await ask(w.couple, { max_tokens: 1200 })).toContain("Yes."); await settled(w, 1); expect(await ask(child, { max_tokens: 1200 })).toContain("used up"); expect(seen).toHaveLength(1);
});

it("counts in full what a provider never reported, nothing when it refused, and settles a call that was lost", async () => {
  const w = await paid(1, ["couple"]); usage = null; await ask(w.couple, { max_tokens: 100 }); const a = await settled(w, 1); expect(a.spent).toBeGreaterThan(0.002);
  status = 429; const busy = await ask(w.couple); expect(busy).toContain("Too many requests"); expect(busy).not.toContain("choices"); const b = await settled(w, 2); expect(b.spent).toBe(a.spent); status = 500; await ask(w.couple, { max_tokens: 100 }); const c = await settled(w, 3); expect(c.spent).toBeGreaterThan(b.spent); status = 200; usage = { prompt_tokens: 1, completion_tokens: 1 };
  sql("INSERT INTO ai_holds (tenant_id, id, amount, at) SELECT tenant_id, 'lost', 100000, '2026-01-01T00:00:00.000Z' FROM ai_allowances WHERE status = 'on' AND budget = 1000000 ORDER BY updated_at DESC LIMIT 1; UPDATE ai_allowances SET held = held + 100000 WHERE tenant_id = (SELECT tenant_id FROM ai_holds WHERE id = 'lost'); UPDATE ai_total SET held = held + 100000");
  await ask(w.couple, { max_tokens: 10 }); expect((await settled(w, 4)).spent).toBeCloseTo(c.spent + 0.1 + 0.000024, 4); expect(total().held).toBe(0);
});

it("limits one guest's pace and share, so nobody can use it all, and refuses helpers and very long questions from guests", async () => {
  const w = await paid(0.05), [one, two] = [await w.guest("g001"), await w.guest("g010")]; usage = { prompt_tokens: 2000, completion_tokens: 500 }; const said: string[] = []; for (let i = 0; i < 6; i++) said.push(await ask(one!));
  expect(said.filter((t) => t.includes("Yes.")).length).toBeLessThan(5); expect(said.at(-1)).toContain("your share"); expect(await ask(two!)).toContain("Yes.");
  const n = seen.length; expect(await ask(two!, { tools: [{ type: "function", function: { name: "website_propose_capability", parameters: {} } }] })).toContain("Only the couple"); expect(await ask(two!, {}, "x".repeat(40_000))).toContain("too long"); expect(seen.length).toBe(n);
  const big = await paid(5, ["guest"]), g = await big.guest("g001"); usage = { prompt_tokens: 1, completion_tokens: 1 }; const fast = await Promise.all(Array.from({ length: 24 }, () => ask(g))); expect(fast.filter((t) => t.includes("Wait a minute")).length).toBeGreaterThanOrEqual(4);
});

it("ends at once when stopped, expired, closed or switched off for everyone, and money spent stays counted after a wedding is deleted", async () => {
  const w = await paid(1), g = await w.guest("g001"); expect(await ask(g)).toContain("Yes."); await settled(w, 1);
  await w.couple.post("/api/ai", { on: false }); await ask(g); expect(seen).toHaveLength(1); await w.couple.post("/api/ai", { on: true, budget_usd: 1, roles: ["guest"] }); expect((await w.ai()).spent).toBeGreaterThan(0);
  sql("UPDATE ai_total SET stopped = 1"); expect(await ask(g)).toContain("used up"); expect(seen).toHaveLength(1); sql("UPDATE ai_total SET stopped = 0"); // the operator's own switch
  sql("UPDATE ai_total SET spent = 5999999"); expect(await ask(g)).toContain("used up"); sql("UPDATE ai_total SET spent = 1200"); // every wedding together
  await w.couple.post("/api/wedding/pause", { paused: true }); await ask(g); expect(seen).toHaveLength(1); await w.couple.post("/api/wedding/pause", { paused: false }); sql("UPDATE ai_allowances SET expires_at = '2026-01-01'"); await ask(g); expect(seen).toHaveLength(1);
  await w.couple.post("/api/ai", { on: true, budget_usd: 1, roles: ["guest"] }); wait = 400; const slow = ask(g); await new Promise((r) => setTimeout(r, 150)); expect((await w.couple.post("/api/wedding/delete", { confirm: "Ida and Lou" })).ok).toBe(true); await slow; await new Promise((r) => setTimeout(r, 150));
  const t = total(); expect(t.held).toBe(0); expect(t.spent).toBeGreaterThan(1200); const { db, close } = openDb("apps/edge"); for (const n of ["ai_allowances", "ai_holds", "ai_use"]) expect((db.prepare(`SELECT COUNT(*) AS n FROM ${n} WHERE tenant_id NOT IN (SELECT id FROM tenants)`).get() as any).n, n).toBe(0);
  expect(JSON.stringify(db.prepare("SELECT * FROM ai_use").all())).not.toMatch(/Tell me|g001/); close();
});

it("tells the page the limits it will be held to, so a long talk is shortened there and never turned away here", async () => {
  const w = await paid(1, ["guest"]), g = await w.guest("g001"), s = await g.state(), limits = s.paidBudgets.tasks; for (const t of ["chat", "tool", "partner"]) expect(limits[t].input).toBeLessThanOrEqual(6000);
  expect(s.budgets.tasks.chat.input).toBe(12_000); // with their own key
  expect((await w.couple.state()).paidBudgets).toBeUndefined(); // nobody pays for them here
  // 3 characters are counted as one token, with a little for the message around the words.
  expect(await ask(g, {}, "x".repeat(3 * (limits.chat.input - 100)))).toContain("Yes."); expect(await ask(g, {}, "x".repeat(3 * (limits.chat.input + 100)))).toContain("too long");
  await w.couple.post("/api/ai", { on: false }); expect((await g.state()).paidBudgets).toBeUndefined();
});
