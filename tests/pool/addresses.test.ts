import { beforeEach, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { Client, codeOf, connectCaterer, JUNIPER, kitchen, newWedding, open, VENUE, VOW } from "../api/helpers.ts";
import { openDb } from "../api/db.ts";

// Hosting without a wildcard has a fixed set of addresses. This copy has four: site-01 to site-04.
const POOL = 4, start = () => new Client(VOW).form("start_wedding", { partner_a: "Ida", partner_b: "Lou" });
const write = (act: (db: ReturnType<typeof openDb>["db"]) => void) => { const { db, close } = openDb("apps/edge", false); db.exec("PRAGMA busy_timeout = 4000"); act(db); close(); };
const count = (sql: string) => { const { db, close } = openDb("apps/edge"); const n = (db.prepare(sql).get() as { n: number }).n; close(); return n; };
const labelOf = (origin: string) => new URL(origin).hostname.split(".")[0]!;
const age = (origin: string, kept = 0) => write((db) => db.prepare("UPDATE tenants SET expires_at = '2026-01-01T00:00:00.000Z', persistent = ? WHERE id = (SELECT tenant_id FROM sites WHERE label = ?)").run(kept, labelOf(origin)));
const tidy = async (at = new Date()) => { const r = await fetch(`http://vow.localhost:8787/cdn-cgi/handler/scheduled?cron=${encodeURIComponent("*/15 * * * *")}&time=${at.getTime()}`); expect(r.ok).toBe(true); };
/** Noon, two days from now: a new demonstration is still live, and yesterday's unfinished site is not. */
const NOON = new Date(new Date(Date.now() + 2 * 86_400_000).setUTCHours(12, 0, 0, 0));
const mcp = (origin: string, token: string) => fetch(`${origin}/mcp`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });

beforeEach(async () => { write((db) => db.exec("UPDATE tenants SET expires_at = '2026-01-01T00:00:00.000Z', persistent = 0")); await tidy(NOON); expect(count("SELECT COUNT(*) AS n FROM sites")).toBe(0); });

it("gives every address once, says plainly when all are in use, and takes nobody's", async () => {
  // Six people at the same moment, four addresses.
  const all = await Promise.all(Array.from({ length: POOL + 2 }, start)), made = all.filter((r) => r.ok), told = all.filter((r) => !r.ok);
  expect(made).toHaveLength(POOL); expect(new Set(made.map((r) => r.website)).size).toBe(POOL);
  for (const r of told) expect(r.reason).toMatch(/Every demonstration address is in use/);
  expect(count("SELECT COUNT(*) AS n FROM tenants")).toBe(POOL); expect(count("SELECT COUNT(*) AS n FROM guests WHERE tenant_id NOT IN (SELECT tenant_id FROM sites)")).toBe(0);
  for (const r of made) expect((await open(r.open)).entered.ok).toBe(true);
});

it("clears an ended demonstration when someone needs its address, and leaves live and kept weddings alone", async () => {
  const w = await Promise.all(Array.from({ length: POOL }, () => newWedding("Ida", "Lou"))); age(w[0]!.origin); age(w[1]!.origin, 1); // the second is kept, whatever its date says
  const next = await newWedding("Noor", "Eli"); expect(next.origin).toBe(w[0]!.origin);
  expect(count("SELECT COUNT(*) AS n FROM tenants")).toBe(POOL); expect(count("SELECT COUNT(*) AS n FROM tenants WHERE persistent = 1")).toBe(1);
  for (const x of [w[2]!, w[3]!]) expect((await x.couple.state()).role).toBe("couple");
  expect((await start()).reason).toMatch(/in use/);
});

it("does the same on its own every quarter of an hour, a few at a time, and is safe to repeat", async () => {
  await Promise.all(Array.from({ length: POOL }, () => newWedding("Ida", "Lou")));
  // More have ended than one round takes: these hold no address of the pool.
  write((db) => { for (let i = 0; i < 6; i++) { db.prepare("INSERT INTO tenants (id, created_at, expires_at, persistent) VALUES (?,?,?,0)").run(`t_old${i}`, "2026-01-01", "2026-01-02"); db.prepare("INSERT INTO sites (tenant_id, label, kind, depth, status, created_at) VALUES (?,?,'wedding',1,'active','2026-01-01')").run(`t_old${i}`, `old-${i}`); } });
  await tidy(NOON); expect(count("SELECT COUNT(*) AS n FROM tenants WHERE id LIKE 't_old%'")).toBe(2);
  await Promise.all([tidy(NOON), tidy(NOON)]); expect(count("SELECT COUNT(*) AS n FROM tenants WHERE id LIKE 't_old%'")).toBe(0);
  await tidy(NOON); expect(count("SELECT COUNT(*) AS n FROM tenants")).toBe(POOL);
});

it("frees the address of a deleted wedding and of a removed or abandoned site", async () => {
  const w = await newWedding("Ida", "Lou"), held = () => count("SELECT COUNT(*) AS n FROM sites");
  const grow = async () => {
    await w.couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "external" }); await w.couple.post("/api/draft");
    const p = (await w.couple.state()).proposal; return w.couple.post("/api/proposal/approve", { id: p.id, hash: p.hash });
  };
  await w.couple.post("/api/demo/replies", { wave: 3 }); const site = await grow(); expect(site).toMatchObject({ ok: true, staged: true }); expect(held()).toBe(2);
  expect((await w.couple.post("/api/helper/remove", { label: site.label })).ok).toBe(true); expect(held()).toBe(1);
  // Never opened: it is cleared after a day, and the wedding is not.
  await grow(); expect(held()).toBe(2); await tidy(NOON); expect(held()).toBe(2 - 1);
  expect((await w.couple.state()).role).toBe("couple");
  // With no address left a proposal stays waiting, so the couple can try again.
  await Promise.all(Array.from({ length: POOL - 1 }, start)); const full = await grow(); expect(full).toMatchObject({ ok: false }); expect(full.reason).toMatch(/in use/); expect((await w.couple.state()).proposal).toBeTruthy(); expect(held()).toBe(POOL);
  expect((await w.couple.post("/api/wedding/delete", { confirm: "Ida and Lou" })).ok).toBe(true); expect(held()).toBe(POOL - 1); expect((await fetch(w.origin)).status).toBe(404);
});

it("lets nothing from the last wedding reach the next one at the same address", async () => {
  const spare = await Promise.all(Array.from({ length: POOL - 1 }, start)); expect(spare.every((r) => r.ok)).toBe(true);
  const old = await newWedding("Ida", "Lou"), site = old.origin; await connectCaterer(old.couple);
  // Everything someone could still be holding: a session, unused links, an assistant's token, a caterer's proof and code, signed answers, a reviewed approval.
  const guestLink = (await old.couple.post("/api/invite", { guest: "g001" })).link as string, { client: guest } = await open(guestLink);
  const grant = await old.couple.post("/api/grant", { vendor_key: "caterer", days: 30 }), desk = await kitchen([old.couple]), oldCode = await codeOf(old.couple), proof = await desk.proof(site); expect(grant.ok).toBe(true);
  const ask = (await old.couple.act("prepare_meal_request")).sly_data, quote = await new Client(JUNIPER).shared("quote_menu", {}, { ...ask, event_ref: site }); expect(quote.sly_data.meal_receipt).toBeTruthy(); await old.couple.act("save_partner_answers", {}, quote.sly_data);
  const booked = await new Client(JUNIPER).post("/api/shared-review/reserve_meal", { args: { quote_id: quote.quote_id }, sly_data: { event_ref: site } }).then((r) => new Client(JUNIPER).post("/api/shared/reserve_meal", { args: { quote_id: quote.quote_id }, sly_data: { event_ref: site }, approval: r.approval })); expect(booked.code).toMatch(/^MEAL-/);
  const hours = (await old.couple.act("prepare_event_request")).sly_data, venue = await new Client(VENUE).shared("quote_venue", {}, { ...hours, event_ref: site }); await old.couple.act("save_partner_answers", {}, venue.sly_data);
  await desk.c.post("/api/staff/menu", { client: (await desk.c.get("/api/staff/state")).clients[0].id, item: "trout", available: false }); // for the old event only
  const review = await guest.review("submit_rsvp", { attending: true, menu: "beef" });
  const token = "old-assistant-token-0123456789";
  write((db) => { const t = (db.prepare("SELECT tenant_id AS t FROM sites WHERE label = ?").get(labelOf(site)) as { t: string }).t, h = createHash("sha256").update(token).digest(); const forms = [h.toString("hex"), h.toString("base64url")];
    db.prepare("INSERT INTO oauth_grants (tenant_id, id, client_id, client_name, scopes, role, subject, created_at, expires_at) VALUES (?,'as_old','https://x.example/c','Old','[\"wedding.meals\"]','couple',NULL,'2026-01-01','2030-01-01')").run(t);
    for (const f of forms) db.prepare("INSERT INTO oauth_secrets (tenant_id, secret_hash, grant_id, kind, expires_at) VALUES (?,?,'as_old','access','2030-01-01')").run(t, f); });
  expect((await mcp(site, token)).status).toBe(200);
  const cookies = new Map(old.couple.cookies);

  age(site); await new Promise((r) => setTimeout(r, 1100)); // signatures count in whole seconds
  const next = await newWedding("Noor", "Eli"); expect(next.origin).toBe(site);

  const stale = new Client(site, cookies), seen = await stale.state(); expect(seen).toMatchObject({ role: "public", couple: { a: "Noor", b: "Eli" } }); expect(seen.guests).toBeUndefined();
  const answer = await fetch(`${site}/api/state`, { headers: { cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; ") } }); expect(answer.headers.getSetCookie().some((c) => /^s=;/.test(c))).toBe(true); expect(answer.headers.get("cache-control")).toBe("no-store");
  expect((await stale.post("/api/budget", {})).status).toBe(403); expect((await stale.post("/api/wedding/delete", { confirm: "Noor and Eli" })).ok).toBe(false);
  expect((await open(guestLink)).entered.ok).toBe(false); expect((await guest.state()).role).toBe("public");
  expect(await guest.raw("submit_rsvp", { attending: true, menu: "beef" }, {}, { approval: review.approval })).toMatchObject({ ok: false });
  expect((await mcp(site, token)).status).toBe(401);
  // The new couple connects the same caterer. Its staff still have the old couple's code, and that opens nothing.
  await connectCaterer(next.couple); await next.couple.post("/api/grant", { vendor_key: "caterer", days: 30 }); expect(await codeOf(next.couple)).not.toBe(oldCode);
  for (const p of [proof, await desk.proof(site)]) expect(await new Client(site).shared("get_meal_totals", {}, { partner_access: p })).toMatchObject({ ok: false, code: "not_authorised" });
  // Signed answers meant for the last wedding are refused, though the address and the signature are right.
  for (const sly of [quote.sly_data, venue.sly_data]) { const r = await next.couple.review("save_partner_answers", {}, sly); expect(r.ok).toBe(false); expect(r.reason).toMatch(/could not be verified/); }
  expect((await next.couple.state()).mealQuote).toBeFalsy(); expect((await next.couple.state()).changes).toEqual([]);
  // The caterer treats it as a new event: the dish withdrawn from the last one is served, and the last booking's code is not shown.
  const mine = (await next.couple.act("prepare_meal_request")).sly_data, fresh = await new Client(JUNIPER).shared("quote_menu", {}, { ...mine, event_ref: site }); expect(fresh.ok).toBe(true);
  const shown = await new Client(JUNIPER).post("/api/shared-review/reserve_meal", { args: { quote_id: fresh.quote_id }, sly_data: { event_ref: site } }); expect(shown.ok).toBe(true); expect(JSON.stringify(shown)).not.toContain(booked.code); expect(JSON.stringify(shown)).toContain("earlier booking made from this address");
  expect((await next.couple.act("save_partner_answers", {}, fresh.sly_data)).ok).toBe(true);
});

it("closes a website for a while without giving up the address, and opens it as it was", async () => {
  const w = await newWedding("Ida", "Lou"), site = new Client(w.origin), { client: guest } = await open((await w.couple.post("/api/invite", { guest: "g001" })).link); await connectCaterer(w.couple); await w.couple.post("/api/grant", { vendor_key: "caterer", days: 30 }); const desk = await kitchen([w.couple]);
  expect((await guest.post("/api/wedding/pause", { paused: true })).ok).toBe(false);
  expect(await w.couple.post("/api/wedding/pause", { paused: true })).toMatchObject({ ok: true, paused: true }); await w.couple.post("/api/wedding/pause", { paused: true });
  for (const c of [site, guest]) expect(await c.state()).toEqual({ kind: "paused" });
  for (const f of ["/wedding.network.json", "/agent-manifest.json", "/mcp", "/links.json"]) expect((await fetch(w.origin + f)).status).toBe(503);
  expect(await site.shared("get_meal_totals", {}, { partner_access: await desk.proof(w.origin) })).toMatchObject({ ok: false, code: "paused" }); expect((await guest.form("submit_rsvp", { attending: false })).code).toBe("paused");
  expect((await w.couple.state())).toMatchObject({ role: "couple", paused: true }); expect((await w.couple.post("/api/budget", {})).code).toBe("paused"); expect((await fetch(w.origin)).status).toBe(200);
  await tidy(NOON); expect(count("SELECT COUNT(*) AS n FROM sites")).toBe(1); // still theirs
  expect(await w.couple.post("/api/wedding/pause", { paused: false })).toMatchObject({ ok: true, paused: false });
  expect((await guest.state()).me.name).toBeTruthy(); expect((await fetch(`${w.origin}/wedding.network.json`)).status).toBe(200); expect(await site.shared("get_meal_totals", {}, { partner_access: await desk.proof(w.origin) })).toMatchObject({ ok: true });
  expect((await w.couple.state()).events.map((e: any) => e.kind)).toEqual(expect.arrayContaining(["website_closed", "website_opened"]));
  await w.couple.post("/api/wedding/pause", { paused: true }); expect((await w.couple.post("/api/wedding/delete", { confirm: "Ida and Lou" })).ok).toBe(true); expect(count("SELECT COUNT(*) AS n FROM sites")).toBe(0);
});
