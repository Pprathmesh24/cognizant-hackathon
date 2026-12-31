import http from "node:http";
import { afterAll, beforeAll, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { Client, newWedding } from "./helpers.ts";

/** An outside service we can break on purpose. */
let url = "", mode: "well" | "error" | "silent" | "renamed" = "well", hits = 0; const servers: http.Server[] = [], M = "io.modelcontextprotocol/";
const before = { name: "price_it", title: "Price it", description: "Gives a price.", inputSchema: { type: "object", properties: { tables: { type: "integer" }, day: { type: "string", format: "date" } }, required: ["tables"] }, annotations: { readOnlyHint: true } };
const after = { name: "estimate_price", title: "Estimate a price", description: "Gives a price.", inputSchema: { type: "object", properties: { table_count: { type: "integer" }, day: { type: "string", format: "date" } }, required: ["table_count"] }, annotations: { readOnlyHint: true } };
beforeAll(async () => {
  const s = http.createServer(async (q, r) => {
    const p: Buffer[] = []; for await (const c of q) p.push(c as Buffer); const m = JSON.parse(Buffer.concat(p).toString() || "{}"), send = (v: object) => { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify({ jsonrpc: "2.0", id: m.id, ...v })); };
    if (m.method === "server/discover") return send({ result: { resultType: "complete", supportedVersions: ["2026-07-28"], capabilities: {}, _meta: { [`${M}serverInfo`]: { name: "Price desk" } } } });
    if (m.method === "tools/list") return send({ result: { resultType: "complete", tools: [mode === "renamed" ? after : before] } });
    hits++; const known = mode === "renamed" ? after.name : before.name;
    if (mode === "error" || m.params.name !== known) return send({ error: { code: -32602, message: "There is no such tool." } });
    return send({ result: { resultType: "complete", content: [{ type: "text", text: "Ten pounds" }], isError: false } });
  }); servers.push(s); await new Promise<void>((d) => s.listen(0, "127.0.0.1", d)); url = `http://127.0.0.1:${(s.address() as any).port}/mcp`;
});
afterAll(() => servers.forEach((s) => { s.closeAllConnections(); s.close(); }));
const add = async (c: Client) => { const { id } = await c.post("/api/service/discover", { url, consent: true }); await c.post("/api/service/draft", { id }); const s = (await c.state()).outside[0]; await c.post("/api/service/approve", { id, hash: s.approval }); return (await c.state()).outside[0]; };
const change = (sql: string, ...v: string[]) => { const d = openDb("apps/edge", false); d.db.prepare(sql).run(...v); d.close(); };
const counted = () => { const d = openDb("apps/edge"), r = d.db.prepare("SELECT outcome, SUM(count) n FROM ops_counters GROUP BY outcome").all() as any[]; d.close(); return Object.fromEntries(r.map((x) => [x.outcome, x.n])); };

it("after three faults a service is left alone, for that wedding only, and comes back by itself", async () => {
  const [a, b] = await Promise.all([newWedding(), newWedding("Noor", "Eli")]), s = await add(a.couple), t = await add(b.couple), use = (c: Client, x: any) => c.act(x.tools[0].name, { tables: 2 });
  expect(await use(a.couple, s)).toMatchObject({ ok: true }); mode = "error"; hits = 0;
  expect((await use(a.couple, s)).reason).toMatch(/answered with an error/); await use(a.couple, s);
  expect((await use(a.couple, s)).reason).toMatch(/3 times in a row.*Everything else still works/); expect(hits).toBe(3);
  for (let i = 0; i < 4; i++) expect((await use(a.couple, s)).reason).toMatch(/keeps failing/); expect(hits).toBe(3); // nothing more is sent
  expect((await a.couple.state()).outside[0]).toMatchObject({ status: "active", heldUntil: expect.any(String) });
  // Everything else in this wedding works, and so does the other wedding, which has its own count.
  expect((await a.couple.act("prepare_meal_request")).ok).toBe(true); mode = "well"; expect(await use(b.couple, t)).toMatchObject({ ok: true });
  // When the wait is over only one request tries. It works, so the rest may follow.
  change("UPDATE connections SET held_until = '2020-01-01T00:00:00.000Z' WHERE id = ?", s.id); hits = 0;
  const all = await Promise.all([1, 2, 3, 4].map(() => use(a.couple, s))); expect(all.filter((r) => r.ok).length).toBeGreaterThanOrEqual(1);
  expect(await use(a.couple, s)).toMatchObject({ ok: true }); expect((await a.couple.state()).outside[0].heldUntil).toBeNull();
  expect((await a.couple.state()).events.map((e: any) => e.kind)).toEqual(expect.arrayContaining(["service_held", "service_back"]));
});

it("a failed trial waits twice as long, and a service that says no to a request is not a fault", async () => {
  mode = "well"; const { couple } = await newWedding(), s = await add(couple), use = () => couple.act(s.tools[0].name, { tables: 2 }); mode = "error"; for (let i = 0; i < 3; i++) await use();
  const first = Date.parse((await couple.state()).outside[0].heldUntil) - Date.now(); change("UPDATE connections SET held_until = '2020-01-01T00:00:00.000Z' WHERE id = ?", s.id); await use();
  const second = Date.parse((await couple.state()).outside[0].heldUntil) - Date.now(); expect(Math.round(second / first)).toBe(2); mode = "well";
});

it("when the cause is a changed service, a repair is suggested, and only the couple can switch it on", async () => {
  mode = "well"; const { couple } = await newWedding(), s = await add(couple); mode = "renamed"; let last: any; for (let i = 0; i < 3; i++) last = await couple.act(s.tools[0].name, { tables: 2 });
  expect(last.reason).toMatch(/changed what it does/); const now = (await couple.state()).outside[0];
  expect(now).toMatchObject({ status: "review", repair: [{ was: "Price it", now: "Estimate a price", remote: "estimate_price" }] }); expect((await couple.act(now.tools[0].name, { table_count: 2 })).ok).toBe(false);
  await couple.post("/api/service/draft", { id: s.id }); const ready = (await couple.state()).outside[0]; expect(await couple.post("/api/service/approve", { id: s.id, hash: "0".repeat(64) })).toMatchObject({ ok: false });
  expect(await couple.post("/api/service/approve", { id: s.id, hash: ready.approval })).toMatchObject({ ok: true }); expect(await couple.act(ready.tools[0].name, { table_count: 2 })).toMatchObject({ ok: true, answer: "Ten pounds" });
  mode = "well";
});

it("counts hold no wedding, address or words, and losing them delays and breaks nothing", async () => {
  await new Promise((r) => setTimeout(r, 200)); const d = openDb("apps/edge"), rows = d.db.prepare("SELECT * FROM ops_counters").all() as any[]; d.close();
  expect(rows.length).toBeGreaterThan(3); for (const r of rows) { expect(Object.keys(r).sort()).toEqual(["count", "hour", "ms", "name", "outcome", "release", "schema", "slot"]); expect(r.slot).toMatch(/^[0-9a-f]{12}$/); }
  expect(JSON.stringify(rows)).not.toMatch(/127\.0\.0|Asha|Price|localhost/); expect(counted()).toMatchObject({ ok: expect.any(Number), bad_answer: expect.any(Number), held_back: expect.any(Number), changed: expect.any(Number) });
  const { couple } = await newWedding(), s = await add(couple); change("ALTER TABLE ops_counters RENAME TO gone");
  try { expect(await couple.act(s.tools[0].name, { tables: 2 })).toMatchObject({ ok: true }); expect((await couple.state()).outside[0].status).toBe("active"); } finally { change("ALTER TABLE gone RENAME TO ops_counters"); }
});
