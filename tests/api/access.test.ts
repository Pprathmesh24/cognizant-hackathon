import { describe, expect, it } from "vitest";
import { Client, connectCaterer, JUNIPER, kitchen, newWedding, open } from "./helpers.ts";

describe("inbound meal totals", () => {
  it("gives an approved caterer the live totals, and nothing else to anyone else", async () => {
    const [one, two] = await Promise.all([newWedding(), newWedding("Noor", "Eli")]);
    await connectCaterer(one.couple);
    const { proof } = await kitchen([one.couple, two.couple]);
    const site = new Client(one.origin);
    const read = async (p?: string) => site.shared("get_meal_totals", {}, p ? { partner_access: p } : {});
    const refused = { ok: false, code: "not_authorised" };

    expect(await read(await proof(one.origin))).toMatchObject(refused); // connected, but not approved
    const grant = await one.couple.post("/api/grant", { vendor_key: "caterer", days: 30 });
    expect(grant.ok).toBe(true);
    const first = await read(await proof(one.origin));
    expect(first).toMatchObject({ ok: true, confirmed_meals: 80 });

    await one.couple.post("/api/demo/replies", { wave: 2 });
    const used = await proof(one.origin);
    const second = await read(used);
    expect(second).toMatchObject({ ok: true, confirmed_meals: 83 });
    expect(second.version).toBeGreaterThan(first.version);
    expect(second.as_of > first.as_of).toBe(true);
    // Exactly the approved fields.
    expect(Object.keys(second).sort()).toEqual(["as_of", "by_menu", "confirmed_meals", "date", "event_ref", "ok", "sly_data", "status", "version"]);

    expect(await read(used)).toMatchObject(refused); // replayed
    expect(await read()).toMatchObject(refused); // no proof
    expect(await read((await proof(one.origin)).replace(/.{6}$/, "AAAAAA"))).toMatchObject(refused); // tampered
    expect(await read(await proof(two.origin))).toMatchObject(refused); // addressed to the other wedding
    expect(await new Client(two.origin).shared("get_meal_totals", {}, { partner_access: await proof(two.origin) })).toMatchObject(refused); // never approved there

    for (const name of ["get_planning_overview", "get_logistics_plan", "get_my_invitation", "submit_rsvp", "propose_capability", "guest_list"]) expect((await site.shared(name, {}, { partner_access: await proof(one.origin) })).ok).toBe(false);
    expect(await site.shared("get_meal_totals", { include: "names" }, { partner_access: await proof(one.origin) })).toMatchObject({ ok: false });
    // The couple's own cookies count for nothing on a shared call.
    expect(await one.couple.shared("get_meal_totals")).toMatchObject(refused);

    await one.couple.post("/api/grant/revoke", { id: grant.id });
    expect(await read(await proof(one.origin))).toMatchObject(refused);
    await one.couple.post("/api/grant", { vendor_key: "caterer", days: 0.000001 });
    await new Promise((r) => setTimeout(r, 200));
    expect(await read(await proof(one.origin))).toMatchObject(refused); // expired

    const denials = (await one.couple.state()).events.filter((e: any) => e.kind === "partner_refused").map((e: any) => e.detail.denial);
    for (const d of ["unknown_provider", "proof_reused", "missing_proof", "bad_signature", "wrong_audience", "grant_revoked", "grant_expired"]) expect(denials).toContain(d);
  });

  it("keeps guests out of every public file", async () => {
    const { couple, origin } = await newWedding();
    await couple.post("/api/demo/replies", { wave: 3 });
    const names = (await couple.state()).guests.map((g: any) => g.name);
    const files = ["/agent-manifest.json", "/wedding.network.json", "/links.json", "/actions.json", "/bridge/actions.json", "/bridge/agent-manifest.json"];
    const text = (await Promise.all(files.map(async (f) => { const r = await fetch(origin + f); expect(r.status).toBe(200); expect(r.headers.get("access-control-allow-origin")).toBe("*"); return r.text(); }))).join();
    for (const n of names) expect(text).not.toContain(n);
    expect(text).not.toMatch(/enter=|partner_access":"|\bneed_rooms":\d/);
    expect(JSON.stringify(await new Client(origin).state())).not.toContain(names[0]);
  });
});

describe("roles and tenants", () => {
  it("separates weddings, roles and guests", async () => {
    const [a, b] = await Promise.all([newWedding(), newWedding("Noor", "Eli")]);
    expect((await a.couple.post("/api/enter", { token: a.token })).ok).toBe(false); // one use
    expect((await new Client(b.origin, new Map(a.couple.cookies)).state()).role).toBe("public"); // cookie from another wedding
    const { link } = await a.couple.post("/api/invite", { guest: "g010" });
    const { client: guest } = await open(link);
    const mine = await guest.state();
    expect(mine).toMatchObject({ role: "guest", subject: "g010" });
    expect(mine.guests).toBeUndefined();
    expect(mine.logistics).toBeUndefined();
    expect(await guest.act("get_planning_overview")).toMatchObject({ ok: false });
    expect((await guest.post("/api/demo/view", { view: "" })).ok).toBe(false);
    expect((await guest.post("/api/grant", { vendor_key: "caterer" })).ok).toBe(false);
    expect((await guest.post("/api/demo/replies", { wave: 3 })).ok).toBe(false);
    expect((await a.couple.post("/api/demo/replies", { wave: 2 }, "http://evil.localhost:8787")).status).toBe(403);
    expect(await new Client(a.origin).act("submit_rsvp", { attending: true })).toMatchObject({ ok: false });
    expect(await guest.act("submit_rsvp", { attending: true, menu: "gold" })).toMatchObject({ ok: false });
    expect(await guest.act("submit_rsvp", { attending: true, menu: "trout", travel: "train", ready_at: "10:12" })).toMatchObject({ ok: true });
    expect((await guest.state()).me).toMatchObject({ menu: "trout", travel: "train", readyAt: "10:12" });
  });
});

describe("suggestions", () => {
  it("respects delegation, outside management, dismissal and re-enabling", async () => {
    const { couple } = await newWedding();
    expect((await couple.state()).suggestion).toBeNull(); // too few people
    await couple.post("/api/demo/replies", { wave: 3 });
    const before = await couple.state();
    expect(before.suggestion.members).toEqual(["stay", "arrivals"]);
    expect(before.proposal).toBeNull(); // a threshold alone creates nothing
    expect(before.services).toEqual([]);
    expect(await couple.post("/api/draft")).toMatchObject({ ok: false }); // not explored yet

    const { invite } = await couple.post("/api/suggestion", { keys: ["arrivals"], choice: "delegate", owner: "Priya" });
    expect((await couple.state()).suggestion.members).toEqual(["stay"]);
    expect(await couple.post("/api/suggestion", { keys: ["arrivals"], choice: "explore", placement: "internal" })).toMatchObject({ status: 409, ok: false });
    const { client: priya } = await open(invite);
    expect(await priya.state()).toMatchObject({ role: "delegate", handling: ["arrivals"] });
    expect((await priya.state()).guests).toBeUndefined();
    expect((await priya.post("/api/suggestion", { keys: ["stay"], choice: "explore" })).ok).toBe(false);
    expect((await priya.post("/api/proposal/approve", { id: "x", hash: "y" })).ok).toBe(false);

    await couple.post("/api/suggestion", { keys: ["stay"], choice: "external" });
    expect((await couple.state()).suggestion).toBeNull();
    await couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "reenable" });
    expect((await couple.state()).suggestion.members).toEqual(["stay", "arrivals"]);
    await couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "dismiss" });
    expect((await couple.state()).suggestion).toBeNull();
  });
});

describe("approval", () => {
  it("creates exactly what was approved, once", async () => {
    const { couple, origin } = await newWedding();
    await couple.post("/api/demo/replies", { wave: 3 });
    expect(await couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "external" })).toMatchObject({ ok: true });
    const drafted = await couple.post("/api/draft"); expect(drafted, JSON.stringify(drafted)).toMatchObject({ ok: true });
    const { proposal } = await couple.state();
    expect((await couple.state()).proposal.site_label ?? null).toBeNull(); // nothing has an address yet
    expect(await couple.post("/api/proposal/approve", { id: proposal.id, hash: "0".repeat(64) })).toMatchObject({ status: 409 });
    const both = await Promise.all([1, 2].map(() => couple.post("/api/proposal/approve", { id: proposal.id, hash: proposal.hash })));
    const made = both.filter((r) => r.ok); expect(made).toHaveLength(1);
    const { label, url } = made[0]; // the server chooses the address, with an ending nobody can guess
    expect(label).toMatch(new RegExp(`^${proposal.blueprint.slug}-.+-[a-z0-9]{7}$`));
    expect(url).not.toContain(new URL(origin).hostname.split(".")[0]);
    expect((await fetch(`${url}/agent-manifest.json`)).status).toBe(200);
    expect(JSON.stringify(await couple.get("/wedding.network.json"))).not.toContain(url); // staged, not linked
    expect(await couple.post("/api/site/activate", { label, passed: true })).toMatchObject({ ok: true });
    expect(JSON.stringify(await couple.get("/wedding.network.json"))).toContain(`${url}/guest_travel`);
    expect((await couple.state()).suggestion).toBeNull();

    const { client: portal } = await open((await couple.post("/api/handoff", { label })).url);
    expect((await portal.state()).role).toBe("couple");
    expect((await new Client(url).state()).logistics).toBeUndefined();
  });
  it("removes a staged site that does not load, and refuses a stale draft", async () => {
    const { couple } = await newWedding();
    await couple.post("/api/demo/replies", { wave: 3 });
    const explore = () => couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "external" });
    await explore(); await couple.post("/api/draft");
    const p = (await couple.state()).proposal;
    const made = await couple.post("/api/proposal/approve", { id: p.id, hash: p.hash });
    expect(await couple.post("/api/site/activate", { label: made.label, passed: false })).toMatchObject({ ok: false });
    expect((await fetch(`${made.url}/agent-manifest.json`)).status).toBe(404);
    await couple.post("/api/draft");
    const again = (await couple.state()).proposal;
    const { client: guest } = await open((await couple.post("/api/invite", { guest: "g001" })).link);
    await guest.act("submit_rsvp", { attending: false });
    expect(await couple.post("/api/proposal/approve", { id: again.id, hash: again.hash })).toMatchObject({ status: 409 });
  });
});
it("the caterer's own staff controls hold", async () => {
  const c = new Client(JUNIPER);
  expect((await c.post("/api/staff/proof", { client: "x" })).status).toBe(403);
  expect(await c.post("/api/page/requote_client", { sly_data: {} })).toMatchObject({ ok: false });
  expect(await c.post("/api/shared/requote_client", {})).toMatchObject({ ok: false });
});
