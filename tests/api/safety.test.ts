import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { Client, connectCaterer, COACHES, JUNIPER, newWedding, open, PHOTOS, ROOMS, VENUE, VOW } from "./helpers.ts";

const event = () => ({ event_ref: `http://t${Math.random().toString(36).slice(2, 10)}.localhost:8787` });
const DAY = "2027-06-12";
type Listed = { name: string; effect: string; how: string; inputSchema: any };
const actionsOf = async (c: Client, bridge = false) => (await c.get(`${bridge ? "/bridge" : ""}/actions.json`)) as Listed[];
const wrote = async (sites: Array<"apps/edge" | "partners/juniper">, needle: string, run: () => Promise<unknown>) => {
  const look = () => sites.map((s) => { const d = openDb(s); const h = d.holding(needle); d.close(); return h; });
  const before = look(); await run(); const after = look();
  return after.flatMap((t, i) => Object.keys(t).filter((k) => JSON.stringify(t[k]) !== JSON.stringify(before[i]![k])));
};

describe("each action does what it says", () => {
  it("reads leave every table as it was, except a saved quote", async () => {
    const sly = event();
    const typical: Record<string, object> = {
      check_rooms: { check_in: DAY }, quote_group_rooms: { check_in: DAY, doubles: 2 }, check_vehicles: { date: DAY }, check_venue_date: { date: DAY }, check_photographers: { date: DAY },
      quote_group_travel: { date: DAY, arrive_by: "13:30", pickups: [{ place: "airport", ready_at: "10:00", passengers: 8 }] }, quote_venue: { date: DAY, guests: 90, starts: "13:30", ends: "23:00" },
      quote_photography: { date: DAY, guests: 90, starts: "13:30", ends: "23:00" }, estimate_needs: { guests: 90 },
    };
    for (const base of [ROOMS, COACHES, VENUE, PHOTOS, VOW]) {
      const c = new Client(base);
      for (const a of (await actionsOf(c)).filter((x) => x.effect === "read")) {
        const args = typical[a.name] ?? (a.inputSchema.required?.includes("code") ? { code: "NONE-000000" } : {});
        const changed = await wrote(["apps/edge"], sly.event_ref, async () => {
          const r = a.how === "get" ? await c.read("act", a.name, args, sly) : await c.act(a.name, args, sly);
          expect(r.status, `${base} ${a.name}`).toBe(200);
        });
        expect(changed.sort(), a.name).toEqual(a.how === "get" ? [] : ["action_log", "partner_quotes"].filter((t) => changed.includes(t)));
        expect(a.how, a.name).toBe(a.name.startsWith("quote_") ? "post" : "get");
      }
    }
  });
  it("a wedding's reads change nothing in that wedding", async () => {
    const { couple, origin } = await newWedding();
    const d = openDb("apps/edge"); const { tenant_id } = d.db.prepare("SELECT tenant_id FROM sites WHERE label = ?").get(new URL(origin).hostname.split(".")[0]!) as any; d.close();
    for (const a of (await actionsOf(couple)).filter((x) => x.how === "get")) expect(await wrote(["apps/edge"], tenant_id, () => couple.read("act", a.name)), a.name).toEqual([]);
  });
  it("refuses a read from another site's page, and a write sent as a read", async () => {
    expect((await fetch(`${ROOMS}/api/act/list_hotels`)).status).toBe(200);
    expect(await (await fetch(`${ROOMS}/api/act/list_hotels`)).json()).toMatchObject({ ok: false });
    expect(await new Client(ROOMS).read("act", "reserve_rooms", { quote_id: "LR-AAAAAA" })).toMatchObject({ ok: false });
    expect(await new Client(ROOMS).read("shared", "quote_group_rooms", { check_in: DAY, doubles: 1 })).toMatchObject({ ok: false });
  });
});

describe("a person approves every agent write", () => {
  it("nothing is written without an approval for exactly that write", async () => {
    const c = new Client(ROOMS), sly = event();
    const [q, other] = await Promise.all([1, 2].map(() => c.act("quote_group_rooms", { check_in: DAY, doubles: 2 }, sly)));
    const args = { quote_id: q.quote_id };
    const booked = () => wrote(["apps/edge"], sly.event_ref, async () => {
      for (const door of ["act", "shared"]) {
        expect(await c.post(`/api/${door}/reserve_rooms`, { args, sly_data: sly })).toMatchObject({ ok: false, code: "needs_review" });
        expect(await c.post(`/api/${door}/reserve_rooms`, { args, sly_data: sly, approval: "made.up" })).toMatchObject({ ok: false, code: "needs_review" });
      }
      const shown = await c.review("reserve_rooms", args, sly); // looking changes nothing
      expect(shown).toMatchObject({ ok: true, title: `Reserve with Lantern Rooms: ${q.total}` });
      expect(await c.raw("reserve_rooms", { quote_id: other.quote_id }, sly, { approval: shown.approval })).toMatchObject({ code: "needs_review" }); // another quote
      expect(await c.raw("reserve_rooms", args, event(), { approval: shown.approval })).toMatchObject({ code: "needs_review" }); // another event
      expect(await c.raw("cancel_room_booking", { code: "ROOM-AAAAAA" }, sly, { approval: shown.approval })).toMatchObject({ code: "needs_review" }); // another action
    });
    expect(await booked()).toEqual([]);
    const shown = await c.review("reserve_rooms", args, sly);
    const once = await c.raw("reserve_rooms", args, sly, { approval: shown.approval });
    expect(once).toMatchObject({ ok: true });
    const again = await Promise.all([1, 2, 3].map(() => c.raw("reserve_rooms", args, sly, { approval: shown.approval })));
    expect(again.every((r) => r.code === once.code && r.repeated)).toBe(true); // one approval, one booking
  });
  it("covers every write on a wedding, and other sites can never use the page's own buttons", async () => {
    const { couple, origin } = await newWedding();
    const { client: guest } = await open((await couple.post("/api/invite", { guest: "g001" })).link);
    expect(await guest.raw("submit_rsvp", { attending: false })).toMatchObject({ code: "needs_review" });
    const shown = await guest.review("submit_rsvp", { attending: false });
    expect(await couple.raw("submit_rsvp", { attending: false }, {}, { approval: shown.approval })).toMatchObject({ code: "needs_review" }); // someone else's approval
    expect(await guest.raw("submit_rsvp", { attending: false }, {}, { approval: shown.approval })).toMatchObject({ ok: true });
    expect(await guest.post("/api/form/submit_rsvp", { args: { attending: true } }, "http://evil.localhost:8787")).toMatchObject({ status: 403 });
    for (const a of await actionsOf(couple)) if (a.effect !== "read" && a.how !== "review") expect(["propose_capability", "propose_service_helper", "save_tasting", "remember_preference"]).toContain(a.name); // a draft, a signed answer, or a note the couple can correct
    expect((await actionsOf(new Client(origin), true)).every((a) => a.effect === "read")).toBe(true);
  });
  it("the independent caterer enforces the same rule with its own code", async () => {
    const c = new Client(JUNIPER), sly = event();
    const q = await c.shared("quote_menu", { beef: 40 }, { meal_request: { ...sly, by_menu: { beef: 40 }, date: DAY } });
    expect(q).toMatchObject({ ok: true, meals: 40 });
    const args = { quote_id: q.quote_id };
    expect(await wrote(["partners/juniper"], sly.event_ref, async () => {
      expect(await c.shared("reserve_meal", args, sly)).toMatchObject({ ok: false });
      expect(await c.read("shared", "reserve_meal", args, sly)).toMatchObject({ ok: false });
      await c.read("shared-review", "reserve_meal", args, sly);
    })).toEqual([]);
    const { approval, title } = await c.read("shared-review", "reserve_meal", args, sly);
    expect(title).toContain(q.total);
    const send = () => c.post("/api/shared/reserve_meal", { args, sly_data: sly, approval });
    const all = await Promise.all([send(), send(), send()]);
    const codes = new Set(all.filter((r) => r.ok).map((r) => r.code));
    expect(codes.size).toBe(1);
    expect(all.filter((r) => !r.ok).every((r) => r.reason.includes("may have happened"))).toBe(true); // honest when a copy is still running
    expect(await send()).toMatchObject({ ok: true, repeated: true });
  });
});

describe("the venue and the photographers", () => {
  const need = { date: DAY, guests: 250, starts: "13:30", ends: "24:00" };
  it("quote by their own rules and refuse real conflicts with something to choose", async () => {
    const venue = new Client(VENUE), photos = new Client(PHOTOS), sly = event();
    expect(await venue.read("act", "check_venue_date", { date: "2027-06-19" }, sly)).toMatchObject({ free: false, free_saturdays: expect.arrayContaining([expect.stringMatching(/^2027-/)]) });
    expect((await venue.act("quote_venue", { ...need, date: "2027-06-19" }, sly)).reason).toContain("taken");
    expect((await venue.act("quote_venue", { ...need, date: "2027-06-13" }, sly)).reason).toContain("closes at 22:30"); // a Sunday
    expect((await venue.act("quote_venue", { ...need, guests: 280 }, sly)).reason).toContain("seats");
    expect(await venue.act("quote_venue", need, sly)).toMatchObject({ ok: true, closes: "24:00" });
    expect((await photos.act("quote_photography", { ...need, date: "2027-06-26" }, sly)).reason).toContain("only one of us is free");
    expect((await photos.act("quote_photography", { ...need, date: "2027-06-19" }, sly)).reason).toContain("working elsewhere");
    expect(await photos.act("quote_photography", need, sly)).toMatchObject({ ok: true, photographers: 2 });
  });
  it("cannot book one date twice, and a changed booking replaces the old one", async () => {
    const venue = new Client(VENUE), sly = event();
    const quotes = await Promise.all([1, 2, 3, 4].map(() => venue.act("quote_venue", need, sly)));
    const booked = await Promise.all(quotes.map((q) => venue.act("reserve_venue", { quote_id: q.quote_id }, sly)));
    const [won] = booked.filter((b) => b.ok);
    expect(booked.filter((b) => b.ok)).toHaveLength(1);
    expect((await venue.act("quote_venue", need, sly)).ok).toBe(false);
    const changed = { event_request: { ...sly, version: 2, date: DAY, guests: 200, starts: 810, ends: 1440, replaces: [won.code, "PHOTO-AAAAAA"] } };
    const q = await venue.act("quote_venue", {}, changed);
    expect(q).toMatchObject({ ok: true, guests: 200 });
    const both = { ...sly, ...changed };
    expect((await venue.review("reserve_venue", { quote_id: q.quote_id }, both)).lines.join()).toContain(`replaces booking ${won.code}`);
    const now = await venue.act("reserve_venue", { quote_id: q.quote_id }, both);
    expect(now.ok).toBe(true);
    expect(await venue.read("act", "look_up_venue_booking", { code: won.code }, sly)).toMatchObject({ status: "cancelled" });
    expect(await venue.act("cancel_venue_booking", { code: now.code }, sly)).toMatchObject({ ok: true });
    expect(await venue.read("act", "check_venue_date", { date: DAY }, sly)).toMatchObject({ free: true });
  });
});

describe("catering choices", () => {
  it("dietary needs, extras and dates change the price or the answer", async () => {
    const { couple } = await newWedding();
    await connectCaterer(couple);
    const c = new Client(JUNIPER), ask = async () => { const a = await couple.act("prepare_meal_request"); return { a, q: await c.shared("quote_menu", {}, a.sly_data) }; };
    const pounds = (t: string) => Number(t.replace(/[£,]/g, ""));
    const first = await ask();
    expect(Object.values(first.a.attached.by_diet as Record<string, number>).reduce((x, y) => x + y, 0)).toBeGreaterThan(0);
    expect(pounds(first.q.special_plates)).toBeGreaterThan(0);
    const d = (await couple.state()).details;
    expect(await couple.post("/api/details", { changes: [{ key: "menuExtras", value: ["cheese_course"], version: d.menuExtras.version }] })).toMatchObject({ ok: true });
    const second = await ask();
    expect(pounds(second.q.total) - pounds(first.q.total)).toBeCloseTo(80 * 7.25, 2);
    expect(await c.shared("quote_menu", { beef: 40, gluten_free: 41 })).toMatchObject({ ok: false });
    expect(await c.shared("quote_menu", { beef: 40, day: "2027-06-19" })).toMatchObject({ ok: false });
    const plain = await c.shared("quote_menu", { beef: 40 }), careful = await c.shared("quote_menu", { beef: 40, nut_free: 3 });
    expect(pounds(careful.total) - pounds(plain.total)).toBeCloseTo(18, 2);
  });
});

describe("editing the wedding", () => {
  it("changes details once, keeps why, and flags what no longer fits", async () => {
    const { couple } = await newWedding();
    const venue = new Client(VENUE);
    const asked = await couple.act("prepare_event_request");
    const q = await venue.shared("quote_venue", {}, asked.sly_data);
    expect(await couple.act("save_partner_answers", {}, q.sly_data)).toMatchObject({ ok: true });
    expect((await couple.state()).conflicts).toEqual([]);
    const { date, endsAt } = (await couple.state()).details;
    const change = (key: string, value: unknown, version: number, reason = "") => couple.post("/api/details", { changes: [{ key, value, version }], reason });
    const [a, b] = await Promise.all([change("date", "2027-06-20", date.version, "Grandma can travel then"), change("date", "2027-07-17", date.version)]);
    expect([a, b].filter((r) => r.ok)).toHaveLength(1); // two people at once: one wins, one is told
    expect([a, b].find((r) => !r.ok)).toMatchObject({ code: "conflict" });
    const s = await couple.state();
    expect(s.conflicts.map((c: any) => c.about)).toContain("venue");
    expect(await change("endsAt", 60, endsAt.version)).toMatchObject({ ok: false }); // before the ceremony
    expect(await change("date", "2027-02-30", s.details.date.version)).toMatchObject({ ok: false });
    expect(await change("evil", "x", 0)).toMatchObject({ ok: false });
    const food = s.budget.find((x: any) => x.id !== "travel");
    const edit = (was: number) => couple.post("/api/budget", { id: food.id, field: "planned", was, value: food.planned + 100 });
    expect(await edit(food.planned)).toMatchObject({ ok: true });
    expect(await edit(food.planned)).toMatchObject({ ok: false, code: "conflict" });
    const { client: guest } = await open((await couple.post("/api/invite", { guest: "g001" })).link);
    expect(await guest.post("/api/details", { changes: [{ key: "date", value: "2027-08-01", version: 1 }] })).toMatchObject({ ok: false });
  });
});
