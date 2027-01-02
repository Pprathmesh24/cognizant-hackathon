import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sha256, sign } from "../../packages/genesis/src/index.ts";
import { openDb } from "./db.ts";
import { Client, connectCaterer, COACHES, JUNIPER, kitchen, newWedding, open, PHOTOS, ROOMS, VENUE } from "./helpers.ts";

const row = <T,>(sql: string, ...v: any[]) => { const d = openDb("apps/edge"); try { return d.db.prepare(sql).get(...v) as T; } finally { d.close(); } };
const run = (sql: string, ...v: any[]) => { const d = openDb("apps/edge", false); try { return d.db.prepare(sql).run(...v); } finally { d.close(); } };
/** The site's own schedule, started by hand at a set hour, because the last round before 04:00 UTC only clears old records. Nobody has a page open. */
const round = async (time = "12:00") => { expect((await fetch(`http://vow.localhost:8787/cdn-cgi/handler/scheduled?cron=*/15+*+*+*+*&time=${Date.parse(`2027-01-01T${time}:00Z`)}`)).status).toBe(200); };
const dueNow = (url = "%") => run("UPDATE feeds SET next_at = '2020-01-01T00:00:00.000Z' WHERE url LIKE ?", url);
const models = () => row<{ n: number | null }>("SELECT SUM(count) AS n FROM usage WHERE bucket <> 'weddings'").n ?? 0;
const keys = JSON.parse(/^PARTNER_KEYS=(.*)$/m.exec(readFileSync("apps/edge/.dev.vars", "utf8"))![1]!.replace(/^'|'$/g, ""));

async function agreed(o: { date?: string; all?: boolean } = {}) {
  const w = await newWedding(), { couple, origin } = w, ref = { event_ref: origin };
  if (o.date) await couple.post("/api/details", { changes: [{ key: "date", value: o.date, version: (await couple.state()).details.date.version }] });
  const event = (await couple.act("prepare_event_request")).sly_data, save = async (site: string, action: string, sly: object) => { const q = await new Client(site).shared(action, {}, { ...sly, ...ref }); expect(q, action).toMatchObject({ ok: true }); expect(await couple.act("save_partner_answers", {}, q.sly_data)).toMatchObject({ ok: true }); return q.quote_id as string; };
  const venue = await save(VENUE, "quote_venue", event);
  if (o.all) {
    await save(PHOTOS, "quote_photography", event); await connectCaterer(couple); await save(JUNIPER, "quote_menu", (await couple.act("prepare_meal_request")).sly_data);
    const ask = (await couple.act("prepare_guest_requests")).sly_data; await save(ROOMS, "quote_group_rooms", ask); await save(COACHES, "quote_group_travel", ask);
  }
  return { ...w, venue };
}
const office = (code: string, closes: string) => new Client(VENUE).post("/api/office/hours", { code, closes });

describe("the house closes earlier", () => {
  it("reaches only the wedding concerned, shows what it touches, and changes nothing until approved", async () => {
    const [mine, other] = [await agreed({ all: true }), await agreed({ all: true })], before = models();
    expect(await office(mine.venue, "21:00")).toMatchObject({ ok: true, told: true, closes: "21:00", music_ends: "20:30" });
    const s = await mine.couple.state(), [c] = s.changes; expect(s.changes).toHaveLength(1); expect((await other.couple.state()).changes).toEqual([]); expect(models()).toBe(before);
    expect(c.assessment.title).toBe("Fennimore House now closes at 21:00 on your day");
    expect(Object.fromEntries(c.assessment.affected.map((a: any) => [a.who, `${a.was} > ${a.now}`]))).toEqual({
      "Your day": "ends 24:00 > ends 21:00", "Dinner and speeches": "17:00 > 16:30", Dancing: "20:00 > 18:30", "Fennimore House": "quoted until 24:00 > closes 21:00",
      "Meridian Coaches": "takes guests home at 24:00 > needed at 21:00", "Fox and Fern": expect.stringMatching(/there until .* > must leave by 21:00/), "Juniper & Rye": "serves at 17:00 > needed at 16:30",
    });
    expect(c.assessment.unaffected).toEqual(["Lantern Rooms"]); expect(s.schedule.at(-1).at).toBe("20:00");
    expect((await new Client(VENUE).post("/api/page/x")).ok).toBeFalsy();
    const stale = await new Client(VENUE).read("shared-review", "reserve_venue", { quote_id: mine.venue }, { event_ref: mine.origin }), tried = await new Client(VENUE).post("/api/shared/reserve_venue", { args: { quote_id: mine.venue }, sly_data: { event_ref: mine.origin }, approval: stale.approval });
    expect(tried).toMatchObject({ ok: false, reason: expect.stringMatching(/closes at 21:00.*new one/) }); // a stale quote cannot be booked

    expect(await mine.couple.post("/api/change", { id: c.id, decision: "apply", hash: "x" })).toMatchObject({ ok: false, code: "changed" });
    const done = await mine.couple.post("/api/change", { id: c.id, decision: "apply", hash: c.hash }); expect(done.ok).toBe(true);
    expect(new Set(done.no_longer_fits.map((x: any) => x.about))).toEqual(new Set(["venue", "photography", "meals", "travel"]));
    const after = await mine.couple.state(); expect([after.endsAt, after.schedule.at(-1).at, after.changes]).toEqual(["21:00", "18:30", []]);
    expect(JSON.stringify((await mine.couple.get("/api/memory")).changes)).toContain("Fennimore House now closes at 21:00"); // and why is remembered
    expect((await mine.couple.post("/api/change", { id: c.id, decision: "apply", hash: c.hash })).ok).toBe(false);
  });
  it("leaves dinner alone when there is still room, and lets the couple handle it themselves", async () => {
    const { couple, venue } = await agreed({ all: true }); await office(venue, "23:00"); const [c] = (await couple.state()).changes;
    expect(c.assessment.unaffected).toEqual(expect.arrayContaining(["Juniper & Rye", "Lantern Rooms"])); expect(c.assessment.affected.map((a: any) => a.who)).not.toContain("Dancing");
    expect(await couple.post("/api/change", { id: c.id, decision: "dismiss" })).toMatchObject({ ok: true }); const s = await couple.state(); expect([s.changes, s.endsAt]).toEqual([[], "24:00"]);
    const { client: guest } = await open((await couple.post("/api/invite", { guest: "g001" })).link); expect((await guest.post("/api/change", { id: c.id, decision: "apply" })).ok).toBe(false); expect((await guest.state()).changes).toBeUndefined();
  });
  it("needs a real code from the desk, and keeps customers' addresses out of the public list", async () => {
    expect((await office("FH-ZZZZZZ", "21:00")).ok).toBe(false); expect((await office("x", "21:00")).ok).toBe(false);
    const list = await fetch(`${VENUE}/changes.json`), text = await list.text(); expect(text).not.toMatch(/localhost|asha/i);
    expect((await fetch(`${VENUE}/changes.json`, { headers: { "if-none-match": list.headers.get("etag")! } })).status).toBe(304);
  });
});

describe("notices", () => {
  it("are checked, counted once, and put in order", async () => {
    const { couple, origin } = await agreed(), now = Math.floor(Date.now() / 1000), hash = await sha256(origin), base = 500_000 + Math.floor(Math.random() * 100_000);
    const notice = (version: number, closes: string, more: object = {}, who = "venue") => sign({ typ: "notice", iss: VENUE, aud: origin, iat: now, exp: now + 300, jti: crypto.randomUUID(), entry: { version, at: new Date().toISOString(), for: hash, kind: "hours", date: "2027-06-12", closes, music_ends: closes }, ...more } as any, keys[who]);
    const send = async (n: string) => (await fetch(`${origin}/api/vendor-events`, { method: "POST", body: JSON.stringify({ notice: n }) })).json() as Promise<any>;
    const second = await notice(base + 2, "21:00"); expect(await send(second), second).toEqual({ ok: true, result: "stored" }); expect(await send(second)).toMatchObject({ result: "repeated" });
    expect(await send(await notice(base + 1, "22:00"))).toMatchObject({ result: "older" }); // arrived late
    let s = await couple.state(); expect(s.changes).toHaveLength(1); expect(s.changes[0].assessment.title).toContain("21:00");
    expect(await send(await notice(base + 3, "20:30"))).toMatchObject({ result: "stored" }); s = await couple.state(); expect(s.changes.map((c: any) => c.id)).toEqual([`venue:${base + 3}`]);
    await send(await notice(base + 4, "24:00")); expect((await couple.state()).changes).toEqual([]); // back to normal before anyone decided
    for (const bad of [await notice(base + 9, "21:00", {}, "rooms"), await notice(base + 9, "21:00", { aud: "http://else.localhost:8787" }), await notice(base + 9, "21:00", { exp: now - 1 }), await notice(base + 9, "21:00", { typ: "receipt" }), await notice(base + 9, "99:00"),
      await notice(base + 9, "21:00", { entry: { version: base + 9, at: "2026-12-30T00:00:00Z", for: await sha256("http://else.localhost:8787"), kind: "hours", date: "2027-06-12", closes: "21:00", music_ends: "20:30" } }), "x.y.z", ""]) expect((await send(bad)).ok).toBe(false);
    expect((await couple.state()).changes).toEqual([]);
  });
  it("that never arrived are found on the schedule, with one read for every wedding that watches", async () => {
    const [a, b, far] = [await agreed({ date: "2027-08-21" }), await agreed({ date: "2027-08-21" }), await agreed({ date: "2027-08-28" })], before = models(); dueNow(); await round();
    run("INSERT INTO vendor_notices (partner, version, at, for_ref, subject, change) SELECT 'venue', MAX(version) + 1, ?, NULL, 'hours:2027-08-21', ? FROM (SELECT version FROM vendor_notices WHERE partner = 'venue' UNION ALL SELECT 0)", new Date().toISOString(), JSON.stringify({ kind: "hours", date: "2027-08-21", closes: "21:00", music_ends: "20:30" }));
    dueNow(`${VENUE}/`); await round();
    expect((await a.couple.state()).changes[0]).toMatchObject({ via: "check", from: "Fennimore House" }); expect((await b.couple.state()).changes).toHaveLength(1); expect((await far.couple.state()).changes).toEqual([]); expect(models()).toBe(before);
    expect(row<{ n: number }>("SELECT COUNT(*) AS n FROM feeds WHERE url = ?", `${VENUE}/`).n).toBe(1);
    const at = () => row<any>("SELECT quiet, version, next_at, checked_at FROM feeds WHERE url = ?", `${VENUE}/`), one = at(); dueNow(`${VENUE}/`); await round(); dueNow(`${VENUE}/`); await round(); const two = at();
    expect([two.version, two.quiet]).toEqual([one.version, one.quiet + 2]); expect(Date.parse(two.next_at) - Date.parse(two.checked_at)).toBeGreaterThan(Date.parse(one.next_at) - Date.parse(one.checked_at)); // quiet feeds are read less often
    expect((await a.couple.state()).changes).toHaveLength(1);
  });
  it("a silent business is tried less and less, and nobody watches for a deleted wedding", async () => {
    const { couple } = await newWedding("Ro", "Sy"), url = "http://127.0.0.1:9/"; await couple.post("/api/vendor", { site_url: url, network: "nobody", name: "Nobody", purpose: "other" });
    const f = () => row<any>("SELECT fails, problem, next_at, checked_at FROM feeds WHERE url = ?", url), wait = () => Date.parse(f().next_at) - Date.parse(f().checked_at);
    run("UPDATE feeds SET next_at = '2099-01-01T00:00:00.000Z'"); await round("03:50"); expect(f()).toBeUndefined(); /* the daily clean-up; the next round looks */ await round(); const first = wait(); expect(f()).toMatchObject({ fails: 1, problem: expect.stringMatching(/could not be reached/) }); dueNow(url); await round(); expect(wait()).toBe(first * 2);
    expect((await couple.state()).watching.find((w: any) => w.name === "Nobody").problem).toMatch(/could not be reached/);
    await couple.post("/api/wedding/delete", { confirm: "Ro and Sy" }); await round(); expect(f()).toBeUndefined();
  });
});

it("a withdrawn main: only couples whose guests chose it hear of it, and the counts follow their decision", async () => {
  const [mine, none] = [await agreed({ all: true }), await agreed({ all: true })]; run("UPDATE guests SET menu = 'beef' WHERE menu = 'trout' AND tenant_id = (SELECT tenant_id FROM sites WHERE label = ?)", new URL(none.origin).hostname.split(".")[0]);
  const { c: stranger } = await kitchen([mine.origin]), { c: staff } = await kitchen([mine.couple, none.couple]), idOf = async (k: Client, o: string) => (await k.get("/api/staff/state")).clients.find((x: any) => x.origin === o);
  expect((await idOf(stranger, mine.origin)).quotes).toEqual([]); expect((await idOf(staff, mine.origin)).quotes).toHaveLength(1); // an address alone shows a stranger nothing
  expect(await stranger.post("/api/staff/menu", { client: (await idOf(stranger, mine.origin)).id, item: "trout", available: false })).toMatchObject({ ok: false });
  for (const o of [mine, none]) expect(await staff.post("/api/staff/menu", { client: (await idOf(staff, o.origin)).id, item: "trout", available: false })).toMatchObject({ ok: true, told: true });
  expect((await none.couple.state()).changes).toEqual([]);
  const s = await mine.couple.state(), [c] = s.changes, was = s.meals.by_menu; expect(c.assessment.affected[0].was).toBe(`${was.trout} guests chose trout`); expect(c.assessment.proposal.options.map((o: any) => o.to)).toEqual(["beef", "garden"]);
  expect((await new Client(JUNIPER).shared("quote_menu", {}, (await mine.couple.act("prepare_meal_request")).sly_data)).reason).toMatch(/no longer serve the trout/);
  // The assistant hears of it too, in counts and with no way to decide it.
  for (const r of [await mine.couple.act("get_planning_overview"), await mine.couple.act("recall_decisions", { about: "fish" })]) expect(r.changed_by_businesses).toEqual([expect.objectContaining({ from: "Juniper & Rye", change: "Juniper & Rye no longer serves the trout main", affects: [`Juniper & Rye: was ${was.trout} guests chose trout, now needs another choice (quoted)`], status: expect.stringContaining("waiting for the couple") })]);
  expect((await none.couple.act("get_planning_overview")).changed_by_businesses).toEqual([]);
  const held = (await mine.couple.act("get_planning_overview")).waiting_for_your_yes.find((x: any) => x.about === "Dinner"); expect(held).toMatchObject({ status: "offer, not booked", from: "Juniper & Rye", quote_id: expect.stringMatching(/^JR-/), for_meals: s.meals.confirmed_meals, total: expect.stringMatching(/^£/), no_longer_fits: [] });
  expect((await mine.couple.act("get_wedding_details")).changed_by_businesses).toHaveLength(1); expect(await new Client(mine.origin).act("get_wedding_details")).not.toHaveProperty("changed_by_businesses");
  const beef = c.assessment.proposal.options[0].moves, r = await mine.couple.post("/api/change", { id: c.id, decision: "apply", hash: c.hash, to: "beef" }); expect(r).toMatchObject({ ok: true }); expect(r.no_longer_fits.map((x: any) => x.about)).toContain("meals");
  const now = (await mine.couple.state()).meals; expect(now.confirmed_meals).toBe(s.meals.confirmed_meals); expect([now.by_menu.trout, now.by_menu.beef]).toEqual([0, was.beef + beef.find((m: any) => m.menu === "beef").guests]);
  expect((await new Client(JUNIPER).shared("quote_menu", {}, (await mine.couple.act("prepare_meal_request")).sly_data)).ok).toBe(true);
  const { client: guest } = await open((await mine.couple.post("/api/invite", { guest: "g001" })).link); expect((await guest.form("submit_rsvp", { attending: true, menu: "trout" })).reason).toMatch(/no longer serves trout/);
  await staff.post("/api/staff/menu", { client: (await idOf(staff, mine.origin)).id, item: "trout", available: true }); const [back] = (await mine.couple.state()).changes; expect(back.assessment.title).toMatch(/serves the trout main again/);
  await mine.couple.post("/api/change", { id: back.id, decision: "apply", hash: back.hash }); expect((await guest.form("submit_rsvp", { attending: true, menu: "trout" })).ok).toBe(true);
});

describe("a pick-up helper", () => {
  it("sees times and counts, reports progress, and can do nothing else", async () => {
    const { couple, origin } = await agreed({ all: true }), names = (await (await fetch(`${origin}/wedding.network.json`)).text()); expect(names).not.toContain("pickup_helper");
    const pass = await couple.post("/api/pass", { name: "Noah", hours: 24 }); expect(pass.ok).toBe(true); const { client: helper } = await open(pass.link); expect((await open(pass.link)).entered.ok).toBe(false); // the link works once
    expect(await (await fetch(`${origin}/wedding.network.json`)).text()).toContain("pickup_helper");
    const sheet = await helper.act("get_pickup_sheet"), text = JSON.stringify(sheet); expect(sheet.pickups.length).toBeGreaterThan(0); expect(sheet.pickups[0]).toMatchObject({ from: expect.any(String), passengers: expect.any(Number), status: "not started" });
    expect(text).not.toMatch(/£|total|MC-|RIDE-|@|price/); for (const g of (await couple.state()).guests) expect(text).not.toContain(g.name);
    const s = await helper.state(); expect(s.role).toBe("helper"); for (const k of ["guests", "budget", "vendors", "logistics", "meals", "events", "grants", "changes"]) expect(s[k], k).toBeUndefined();
    expect(await helper.raw("report_pickup", { trip: sheet.pickups[0].trip, status: "late", minutes_late: 10 })).toMatchObject({ code: "needs_review" });
    expect(await helper.act("report_pickup", { trip: sheet.pickups[0].trip, status: "late", minutes_late: 10 })).toMatchObject({ ok: true, minutes_late: 10 }); expect((await couple.state()).pickupLog).toMatchObject([{ status: "running late", late: 10, who: "Noah" }]);
    expect((await helper.act("report_pickup", { trip: "airport-1", status: "arrived" })).ok).toBe(false);
    const all = ((await (await fetch(`${origin}/actions.json`)).json()) as any) as Array<{ name: string }>; expect(all.length).toBeGreaterThan(15);
    for (const a of all) if (!["get_pickup_sheet", "report_pickup", "get_wedding_details"].includes(a.name)) expect((await helper.raw(a.name)).ok, a.name).not.toBe(true);
    for (const p of ["/api/budget", "/api/details", "/api/grant", "/api/pass", "/api/invite", "/api/vendor", "/api/google/start", "/api/service/discover", "/api/wedding/delete", "/api/partner/invite", "/api/suggestion", "/api/change"]) expect((await helper.post(p, {})).ok, p).toBe(false);
    expect((await helper.get("/api/memory/export")).ok).toBe(false); expect((await couple.act("get_pickup_sheet")).ok).toBe(false); expect((await new Client(origin).shared("get_pickup_sheet")).ok).toBe(false);
    await couple.post("/api/pass/end", { id: pass.id }); expect((await helper.act("get_pickup_sheet")).ok).toBe(false); expect((await helper.state()).role).toBe("public"); expect(await (await fetch(`${origin}/wedding.network.json`)).text()).not.toContain("pickup_helper");
  });
  it("loses access the moment the time is over, and gets only the pick-ups that were given", async () => {
    const { couple } = await agreed({ all: true }), trips = (await couple.state()).logistics.coach.trips, one = trips[0].id, pass = await couple.post("/api/pass", { name: "Mia", hours: 2, trips: [one] }), { client: helper } = await open(pass.link);
    expect((await helper.act("get_pickup_sheet")).pickups.map((p: any) => p.trip)).toEqual([one]); if (trips[1]) expect((await helper.act("report_pickup", { trip: trips[1].id, status: "arrived" })).ok).toBe(false);
    const ends = () => row<{ e: string }>("SELECT expires_at AS e FROM sessions WHERE role = 'helper' AND subject = ?", pass.id).e, first = ends(); await helper.state(); expect(ends()).toBe(first); expect(Date.parse(first)).toBeLessThan(Date.now() + 2 * 3_600_000 + 1000); // using it never makes it last longer
    run("UPDATE passes SET ends_at = ? WHERE id = ?", new Date(Date.now() - 1000).toISOString(), pass.id); expect((await helper.act("get_pickup_sheet")).ok).toBe(false); expect((await couple.state()).passes[0].state).toBe("expired");
    const later = await couple.post("/api/pass", { name: "Mia", when: "day" }); expect((await open(later.link)).entered).toMatchObject({ ok: false, reason: expect.stringMatching(/only during the time/) });
    expect((await couple.post("/api/pass", { name: "Mia", hours: 500 })).ok).toBe(false);
  });
});
