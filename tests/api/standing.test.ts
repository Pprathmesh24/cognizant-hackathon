import { describe, expect, it } from "vitest";
import { openDb } from "./db.ts";
import { Client, COACHES, connectCaterer, JUNIPER, newWedding, ROOMS, VENUE } from "./helpers.ts";

const run = (sql: string, ...v: string[]) => { const d = openDb("apps/edge", false); d.db.prepare(sql).run(...v); d.close(); }, OURS = "(SELECT tenant_id FROM sites WHERE label = ?)", labelOf = (origin: string) => new URL(origin).hostname.split(".")[0]!;
const miles = (lines: string[]) => lines.map((l) => Number(/, ([\d.]+) miles from/.exec(l)![1]));
async function helped() {
  const w = await newWedding(); await w.couple.post("/api/demo/replies", { wave: 3 }); await w.couple.post("/api/suggestion", { keys: ["stay", "arrivals"], choice: "explore", placement: "internal" }); await w.couple.post("/api/draft");
  const { proposal } = await w.couple.state(); expect((await w.couple.act("get_planning_overview")).waiting_for_your_yes).toEqual([expect.objectContaining({ about: "A new helper", status: "draft, nothing created" })]);
  await w.couple.post("/api/proposal/approve", { id: proposal.id, hash: proposal.hash }); return w;
}
const quote = (site: string, name: string, sly: object, args = {}) => new Client(site).shared(name, args, sly);
/** A person's booking at a business, on its own site. */
async function reserve(site: string, name: string, quote_id: string, sly: object) { const c = new Client(site), shown = await c.read("shared-review", name, { quote_id }, sly); return c.post(`/api/shared/${name}`, { args: { quote_id }, sly_data: sly, request_id: crypto.randomUUID(), approval: shown.approval }); }

describe("what waits for a yes", () => {
  it("tells an offer from a booking, and says so when there is neither", async () => {
    const { couple, origin } = await newWedding(); await connectCaterer(couple); const none = await couple.act("get_planning_overview"); expect(none).toMatchObject({ booked: [], waiting_for_your_yes: [] });
    const q = await quote(JUNIPER, "quote_menu", (await couple.act("prepare_meal_request")).sly_data), v = await quote(VENUE, "quote_venue", { ...(await couple.act("prepare_event_request")).sly_data, event_ref: origin });
    await couple.act("save_partner_answers", {}, { ...q.sly_data, ...v.sly_data }); const s = await couple.act("get_planning_overview");
    expect(s.booked).toEqual([]); expect(s.waiting_for_your_yes.map((x: any) => x.from).sort()).toEqual(["Fennimore House", "Juniper & Rye"]); expect(s.waiting_for_your_yes.find((x: any) => x.about === "Dinner")).toMatchObject({ total: q.total, if_yes: `ask Juniper & Rye to reserve ${q.quote_id}`, if_no: expect.stringContaining("holds nothing") });
    const b = await reserve(VENUE, "reserve_venue", v.quote_id, { event_ref: origin }); expect(b.ok).toBe(true); await couple.act("save_partner_answers", {}, b.sly_data); const t = await couple.act("get_planning_overview");
    expect(t.booked).toEqual([expect.objectContaining({ from: "Fennimore House", status: "booked", code: b.code })]); expect(t.waiting_for_your_yes).toHaveLength(1); expect(t.budget).toMatchObject({ booked_with_businesses: v.total, offers_waiting: q.total });
    run("UPDATE partner_answers SET valid_until = '2026-01-01T00:00:00.000Z' WHERE kind = 'meals' AND tenant_id = " + OURS, labelOf(origin)); expect((await couple.act("get_planning_overview")).waiting_for_your_yes[0].status).toBe("offer, expired");
  });
});

describe("how far guests would sleep", () => {
  it("is in every quote, with what the other choice would mean", async () => {
    const ask = { check_in: "2027-06-12", nights: 1, doubles: 20 }, cheap = await quote(ROOMS, "quote_group_rooms", {}, ask), near = await quote(ROOMS, "quote_group_rooms", {}, { ...ask, prefer: "nearest" });
    expect(cheap.chosen_by).toBe("lowest price first"); expect(Math.max(...miles(cheap.hotels))).toBe(6); expect(Math.max(...miles(near.hotels))).toBe(3); expect(cheap.other_choice).toMatchObject({ chosen_by: "nearest first", total: near.total, rooms_by_distance: ["16 at 1.5 miles", "4 at 3 miles"] });
    expect((await quote(ROOMS, "quote_group_rooms", {}, { ...ask, doubles: 0, step_free: 9 })).other_choice).toBe("the same rooms");
  });
  it("follows the couple's own choice, which travels with the counts", async () => {
    const { couple } = await helped(), near = await couple.act("prepare_guest_requests", { only: "rooms", rooms_prefer: "nearest" }), any = await couple.act("prepare_guest_requests");
    expect(near.ask).toEqual(["Lantern Rooms"]); expect(near.sly_data.travel_request).toBeUndefined(); const q = await quote(ROOMS, "quote_group_rooms", near.sly_data), cheap = await quote(ROOMS, "quote_group_rooms", any.sly_data);
    expect(q.chosen_by).toBe("nearest first"); const sleep = (x: any) => x.hotels.reduce((n: number, l: string, i: number) => n + parseInt(l) * miles(x.hotels)[i]!, 0); expect(sleep(q)).toBeLessThan(sleep(cheap));
    // The same rooms are still needed, so choosing by distance does not make the quote look out of date.
    await couple.act("save_partner_answers", {}, q.sly_data); expect((await couple.act("get_logistics_plan")).no_longer_fits).toEqual([]);
  });
});

describe("who a plan covers", () => {
  it("counts those who never asked, and is complete only when everything is booked", async () => {
    const { couple, origin } = await helped(), first = await couple.act("prepare_guest_requests"); expect(first.stands_now.who_is_covered[0]).toBe("rooms: 250 are coming. 75 asked, 0 of them have a place in this plan, 75 do not. 175 did not ask for a room, and nothing says where they will sleep."); expect(first.stands_now.outcome).toBe("partial");
    const r = await quote(ROOMS, "quote_group_rooms", first.sly_data), part = await couple.act("save_logistics_plan", {}, r.sly_data);
    expect(part).toMatchObject({ ok: true, allocated: 75, outcome: "partial", not_finished: [expect.stringMatching(/^rooms: 75 of 75, waiting for a yes/), expect.stringMatching(/^pick-ups: 65 of 65, not arranged/)] }); expect(part.hotels_by_distance[0]).toMatch(/1\.5 miles/);
    const c = await quote(COACHES, "quote_group_travel", first.sly_data); expect(c.home).toMatch(/where they were collected.*do not stop at hotels/); const both = await couple.act("save_logistics_plan", {}, c.sly_data); expect(both).toMatchObject({ ok: true, allocated: expect.any(Number), outcome: "awaiting approval" }); expect((await couple.state()).guests.filter((g: any) => g.room)).toHaveLength(75);
    const ref = { event_ref: origin }, a = await reserve(ROOMS, "reserve_rooms", r.quote_id, ref), b = await reserve(COACHES, "reserve_vehicles", c.quote_id, ref); await couple.act("save_partner_answers", {}, a.sly_data); expect((await couple.act("get_logistics_plan")).outcome).toBe("awaiting approval");
    await couple.act("save_partner_answers", {}, b.sly_data); const end = await couple.act("get_logistics_plan"); expect(end).toMatchObject({ outcome: "complete", finished: ["rooms", "pick-ups"] }); expect(end.who_is_covered[0]).toMatch(/175 did not ask/);
  });
  it("asks again only about what no longer fits, and never about what is booked", async () => {
    const { couple, origin } = await helped(), ref = { event_ref: origin }, all = await couple.act("prepare_guest_requests"), r = await quote(ROOMS, "quote_group_rooms", all.sly_data), c = await quote(COACHES, "quote_group_travel", all.sly_data); await couple.act("save_logistics_plan", {}, { ...r.sly_data, ...c.sly_data });
    await couple.act("save_partner_answers", {}, (await reserve(ROOMS, "reserve_rooms", r.quote_id, ref)).sly_data); const open_ = await couple.act("prepare_guest_requests"); expect(open_.ask).toEqual(["Meridian Coaches"]); expect(open_.still_fits).toEqual([`Lantern Rooms, ${r.quote_id}, booked`]); expect(open_.sly_data.room_request).toBeUndefined();
    run(`UPDATE guests SET ready_at = ready_at + 5 WHERE rowid = (SELECT rowid FROM guests WHERE travel = 'train' AND status = 'yes' AND tenant_id = ${OURS} LIMIT 1)`, labelOf(origin)); const again = await couple.act("prepare_guest_requests"); expect(again.ask).toEqual(["Meridian Coaches"]); expect(again.still_fits).toHaveLength(1);
    const c2 = await quote(COACHES, "quote_group_travel", again.sly_data), saved = await couple.act("save_logistics_plan", {}, c2.sly_data); expect(saved).toMatchObject({ ok: true, finished: ["rooms"], outcome: "awaiting approval", next: expect.stringContaining("Booked with the business: rooms") }); expect((await couple.act("get_planning_overview")).booked).toHaveLength(1);
    await couple.act("save_partner_answers", {}, (await reserve(COACHES, "reserve_vehicles", c2.quote_id, ref)).sly_data); expect(await couple.act("prepare_guest_requests")).toMatchObject({ ok: true, ask: [], next: expect.stringContaining("Ask nobody again") });
  });
  it("still refuses what does not fit, and a plan about nothing", async () => {
    const { couple } = await helped(); expect((await couple.act("save_logistics_plan")).reason).toMatch(/no quote yet/);
    const ask = (await couple.act("prepare_guest_requests")).sly_data, r = await quote(ROOMS, "quote_group_rooms", { ...ask, room_request: { ...ask.room_request, doubles: 2 } }); expect(await couple.act("save_logistics_plan", {}, r.sly_data)).toMatchObject({ ok: false, reason: expect.stringMatching(/^Rooms: Replies have changed/) });
  });
  it("names travellers who gave no time", async () => {
    const { couple, origin } = await helped(); run(`UPDATE guests SET ready_at = NULL WHERE rowid = (SELECT rowid FROM guests WHERE travel = 'air' AND status = 'yes' AND tenant_id = ${OURS} LIMIT 1)`, labelOf(origin));
    expect(await couple.act("get_logistics_plan")).toMatchObject({ outcome: "awaiting information", not_finished: expect.arrayContaining([expect.stringContaining("1 travellers gave no time")]) });
  });
});

it("a wish never replaces another by itself, and changes nothing that was agreed", async () => {
  const { couple } = await newWedding(), first = await couple.act("remember_preference", { topic: "food", statement: "We want beef for the main course." }), second = await couple.act("remember_preference", { topic: "food", statement: "We would rather have no meat at all." });
  expect(first).not.toHaveProperty("also_remembered_about_this"); expect(second).toMatchObject({ ok: true, changed_nothing_else: expect.any(String), also_remembered_about_this: [{ id: first.id, statement: "We want beef for the main course." }] });
  const kept = (await couple.act("recall_decisions", { about: "food" })).preferences; expect(kept.map((p: any) => p.status)).toEqual(["current", "current"]);
});
