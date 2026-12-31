import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { Client, connectCaterer, JUNIPER, newWedding, open, VENUE, VOW } from "./helpers.ts";
import { account, challenge, signIn, signUp, SoftKey, tokenOf } from "./passkey.ts";

const tenantOf = (origin: string) => { const d = openDb("apps/edge"); const r = d.db.prepare("SELECT tenant_id FROM sites WHERE label = ?").get(new URL(origin).hostname.split(".")[0]!) as any; d.close(); return r.tenant_id as string; };
/** Only the test can move the clock: it makes stored rows older, as if months had passed. */
const older = (table: string, column: string, where: string, value: string, iso: string) => { const d = openDb("apps/edge", false); d.db.prepare(`UPDATE ${table} SET ${column} = ? WHERE ${where} = ?`).run(iso, value); d.close(); };
const kept = async (name = "Ada", other = "Lin") => {
  const me = await signUp(name), made = await account(me.c, "create", { partner_a: name, partner_b: other });
  const { client } = await open(made.open);
  return { ...me, wedding: client, origin: client.base };
};

describe("signing in", () => {
  it("creates an account, signs out, and returns on another device", async () => {
    const { c, key, codes } = await signUp("Ada");
    expect(new Set(codes).size).toBe(8);
    expect((await c.state()).account).toMatchObject({ name: "Ada", codesLeft: 8 });
    const old = new Client(VOW, new Map(c.cookies));
    await account(c, "leave");
    expect((await c.state()).account).toBeNull();
    expect((await old.state()).account).toBeNull(); // the old cookie is dead, not just removed
    const { c: again } = await signIn(key);
    const { link } = await account(again, "device-link");
    const phone = new Client(VOW), token = tokenOf(link), second = await SoftKey.make();
    expect(await account(phone, "add", { token, attempt: await second.create(await challenge(phone, "add", token)) })).toMatchObject({ ok: true });
    expect((await phone.state()).account.passkeys).toHaveLength(2);
    expect(await account(new Client(VOW), "options", { purpose: "add", token })).toMatchObject({ ok: false }); // once only
    expect((await signIn(second)).r.ok).toBe(true);
  });
  it("refuses anything that is not a fresh signature for this site", async () => {
    const { key, codes } = await signUp("Bea"), c = new Client(VOW);
    const attempt = async (o: object, k = key) => account(c, "login", { attempt: await k.sign(await challenge(c, "login"), o) });
    for (const o of [{ origin: "http://evil.localhost:8787" }, { host: "evil.localhost" }, { flags: 1 }, { type: "webauthn.create" }]) expect((await attempt(o)).ok, JSON.stringify(o)).toBe(false);
    expect((await attempt({}, await SoftKey.make())).ok).toBe(false); // unknown key
    const good = await key.sign(await challenge(c, "login"));
    expect((await account(c, "login", { attempt: { ...good, signature: good.signature.slice(0, -4) + "AAAA" } })).ok).toBe(false);
    const fresh = await key.sign(await challenge(c, "login"));
    expect((await account(c, "login", { attempt: fresh })).ok).toBe(true);
    expect((await account(new Client(VOW), "login", { attempt: fresh })).ok).toBe(false); // replay
    expect((await attempt({ keepCount: true })).ok).toBe(false); // a copied passkey
    const lost = new Client(VOW);
    expect(await account(lost, "recover", { code: codes[0]!.toUpperCase() })).toMatchObject({ ok: true });
    expect(await account(new Client(VOW), "recover", { code: codes[0] })).toMatchObject({ ok: false });
    expect((await lost.state()).account.codesLeft).toBe(7);
  });
  it("stores no secret that could be used to sign in", async () => {
    const { c, codes } = await signUp("Cleo"), d = openDb("apps/edge");
    for (const secret of [c.cookies.get("a")!, ...codes]) expect(Object.values(d.holding(secret)).flat()).toEqual([]);
    d.close();
  });
});

describe("two partners", () => {
  it("keeping a demo ends every anonymous way in, and each partner has their own access", async () => {
    const { couple, origin } = await newWedding("Una", "Jo");
    const guest = (await open((await couple.post("/api/invite", { guest: "g001" })).link)).client;
    const { link } = await couple.post("/api/keep");
    const una = await signUp("Una"), jo = await signUp("Jo");
    expect((await account(new Client(VOW), "keep", { token: tokenOf(link) })).ok).toBe(false); // the link alone is not enough
    const again = await couple.post("/api/keep"); // the first link was spent by that attempt or replaced
    const joined = await account(una.c, "keep", { token: tokenOf(again.link) });
    expect(joined.ok).toBe(true);
    expect((await couple.state()).role).toBe("public"); // the demo session has ended
    expect((await guest.state()).role).toBe("guest");
    const owner = (await open(joined.open)).client;
    expect(await owner.state()).toMatchObject({ role: "couple", kept: true, owner: true, subject: "Una" });
    expect((await owner.post("/api/demo/view", { view: "guest:g001" })).ok).toBe(false);
    const invite = tokenOf((await owner.post("/api/partner/invite")).link);
    const partner = (await open((await account(jo.c, "join", { token: invite })).open)).client;
    expect(await partner.state()).toMatchObject({ role: "couple", owner: false, subject: "Jo" });
    expect((await account((await signUp("Eve")).c, "join", { token: invite })).ok).toBe(false);
    for (const path of ["/api/partner/invite", "/api/partner/remove", "/api/wedding/delete"]) expect((await partner.post(path, { confirm: "Una and Jo" })).ok, path).toBe(false);
    const { travelBudget } = (await partner.state()).details;
    expect((await partner.post("/api/details", { changes: [{ key: "travelBudget", value: 700_000, version: travelBudget.version }], reason: "More rooms" })).ok).toBe(true);
    expect((await owner.get("/api/memory")).changes[0]).toMatchObject({ actor: "Jo", reason: "More rooms", current: true });
    await owner.post("/api/partner/remove");
    expect((await partner.state()).role).toBe("public"); // at once
    expect((await account(jo.c, "open", { label: new URL(origin).hostname.split(".")[0] })).ok).toBe(false);
  });
  it("a wedding cannot be opened, read or changed by another account", async () => {
    const a = await kept("Ivo", "Sam"), b = await kept("Kit", "Noa");
    expect((await account(b.c, "open", { label: new URL(a.origin).hostname.split(".")[0] })).ok).toBe(false);
    const crossed = new Client(a.origin, new Map(b.wedding.cookies));
    expect((await crossed.state()).role).toBe("public");
    for (const path of ["/api/memory", "/api/memory/export"]) expect((await crossed.get(path)).ok).toBe(false);
    expect((await crossed.post("/api/memory/forget", { kind: "history", id: "date" })).ok).toBe(false);
  });
});

describe("remembering over months", () => {
  it("answers why from records, never revives an old choice, and survives sign-outs", async () => {
    const { key, wedding, origin } = await kept("Mia", "Leo"), tenant = tenantOf(origin);
    const set = async (c: Client, k: string, value: unknown, reason: string) => expect((await c.post("/api/details", { changes: [{ key: k, value, version: (await c.state()).details[k].version }], reason })).ok, k).toBe(true);
    await set(wedding, "date", "2027-08-07", "Leo's exams end in July");
    const pref = await wedding.act("remember_preference", { topic: "food", statement: "We want lamb for the main course" });
    expect(pref.ok).toBe(true);
    const line = (await wedding.state()).budget.find((b: any) => b.id !== "travel");
    expect((await wedding.post("/api/budget", { id: line.id, field: "planned", was: line.planned, value: line.planned + 50_000, reason: "Aunt Rosa is helping" })).ok).toBe(true);
    for (const [table, column] of [["changes", "at"], ["preferences", "at"]] as const) older(table, column, "tenant_id", tenant, "2026-08-01T10:00:00.000Z");

    // Four months later, on another device, both have changed their minds.
    const { c } = await signIn(key), back = (await open((await account(c, "open", { label: new URL(origin).hostname.split(".")[0] })).open)).client;
    await set(back, "date", "2027-09-04", "The band is free then");
    expect((await back.post("/api/memory/prefer", { topic: "food", statement: "No lamb, a garden menu instead", replaces: pref.id })).ok).toBe(true);
    const why = await back.read("act", "recall_decisions", { about: "why did the date change" });
    expect(why.now).toEqual([{ what: "Date", value: "Saturday, 4 September 2027", since: expect.any(String) }]);
    expect(why.history.filter((h: any) => h.what === "Date").map((h: any) => [h.why, h.status])).toEqual([["The band is free then", "this is the current choice"], ["Leo's exams end in July", "replaced later, no longer true"]]);
    const food = await back.read("act", "recall_decisions", { words: "lamb" });
    expect(food.preferences.map((p: any) => p.status)).toEqual(["current", "replaced later, no longer true"]);
    expect((await back.read("act", "recall_decisions", { about: "budget", words: "Rosa" })).history[0]).toMatchObject({ why: "Aunt Rosa is helping", who: "Mia" });
    expect(JSON.stringify(await back.read("act", "recall_decisions", { words: "helicopter" }))).not.toMatch(/lamb|Rosa/);
    for (let i = 0; i < 12; i++) await back.post("/api/memory/prefer", { topic: "music", statement: `Song number ${i} for dancing` });
    expect((await back.read("act", "recall_decisions", { words: "dancing" })).preferences).toHaveLength(8); // bounded

    // Two corrections of the same thing at once: one wins.
    const latest = (await back.get("/api/memory")).preferences.find((p: any) => p.topic === "food" && p.status === "current");
    const both = await Promise.all(["Vegan menu", "Fish menu"].map((statement) => back.post("/api/memory/prefer", { topic: "food", statement, replaces: latest.id })));
    expect(both.filter((r) => r.ok)).toHaveLength(1);
    expect((await back.act("remember_preference", { topic: "food", statement: "Again", replaces: latest.id })).ok).toBe(false);

    // Forgetting removes the words themselves, from every version.
    const now = (await back.get("/api/memory")).preferences.find((p: any) => p.topic === "food" && p.status === "current");
    await back.post("/api/memory/forget", { kind: "preference", id: now.id });
    await back.post("/api/memory/forget", { kind: "history", id: "date" });
    const d = openDb("apps/edge");
    const mine = Object.values(d.holding(tenant)).flat().join("\n"); d.close();
    for (const gone of ["lamb", "Leo's exams", "The band is free"]) expect(mine).not.toContain(gone);
    expect((await back.state()).date).toBe("2027-09-04"); // the present is untouched
    const copy = await back.get("/api/memory/export");
    expect(copy).toMatchObject({ ok: true, wedding: "Mia and Leo" });
    expect(copy.guests.length).toBeGreaterThan(200);
    expect(JSON.stringify(copy)).not.toMatch(/token_hash|public_key/);
  });
  it("only the couple can use memory", async () => {
    const { couple } = await newWedding(), guest = (await open((await couple.post("/api/invite", { guest: "g001" })).link)).client;
    for (const c of [guest, new Client(couple.base)]) {
      expect((await c.read("act", "recall_decisions", { words: "budget" })).ok).toBe(false);
      expect((await c.get("/api/memory")).ok).toBe(false);
      expect((await c.post("/api/memory/prefer", { statement: "Let me in" })).ok).toBe(false);
    }
    expect((await couple.read("shared", "recall_decisions")).ok).toBe(false);
  });
  it("deleting a wedding leaves nothing in any table", async () => {
    const { wedding, origin, c } = await kept("Oda", "Finn"), tenant = tenantOf(origin);
    await connectCaterer(wedding);
    const q = await new Client(VENUE).shared("quote_venue", {}, (await wedding.act("prepare_event_request")).sly_data);
    await wedding.act("save_partner_answers", {}, q.sly_data);
    await new Client(JUNIPER).shared("quote_menu", {}, (await wedding.act("prepare_meal_request")).sly_data);
    await wedding.post("/api/memory/prefer", { topic: "style", statement: "Candles everywhere" });
    await wedding.post("/api/invite", { guest: "g001" });
    expect((await wedding.post("/api/wedding/delete", { confirm: "wrong" })).ok).toBe(false);
    expect((await wedding.post("/api/wedding/delete", { confirm: "oda and finn" })).ok).toBe(true);
    const d = openDb("apps/edge");
    for (const needle of [tenant, origin, new URL(origin).hostname.split(".")[0]!]) expect(Object.entries(d.holding(needle)).filter(([, rows]) => rows.length), needle).toEqual([]);
    d.close();
    expect((await c.state()).account.weddings).toEqual([]);
    expect((await account(c, "delete")).ok).toBe(true);
    expect((await c.state()).account).toBeNull();
  });
  it("sessions renew while they are used, and end after their limit", async () => {
    const { wedding, origin } = await kept("Pia", "Max"), tenant = tenantOf(origin), soon = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const until = () => { const d = openDb("apps/edge"); const r = d.db.prepare("SELECT expires_at FROM sessions WHERE tenant_id = ?").get(tenant) as any; d.close(); return Date.parse(r.expires_at); };
    older("sessions", "expires_at", "tenant_id", tenant, soon);
    await wedding.state();
    expect(until()).toBeGreaterThan(Date.now() + 13 * 86_400_000);
    older("sessions", "created_at", "tenant_id", tenant, new Date(Date.now() - 89 * 86_400_000).toISOString());
    older("sessions", "expires_at", "tenant_id", tenant, soon);
    await wedding.state();
    expect(until()).toBe(Date.parse(soon)); // 90 days in all, so no further
    older("sessions", "expires_at", "tenant_id", tenant, new Date(Date.now() - 1000).toISOString());
    expect((await wedding.state()).role).toBe("public");
  });
});
