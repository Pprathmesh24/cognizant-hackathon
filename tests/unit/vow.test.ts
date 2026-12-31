import { describe, expect, it } from "vitest";
import { planTrips, VEHICLES } from "../../packages/vow/src/coach.ts";
import { buildPlan, mealTotals, roomRequest, travelRequest } from "../../packages/vow/src/logistics.ts";
import { defaultProfile, seedGuests } from "../../packages/vow/src/seed.ts";
import { quoteStay } from "../../packages/vow/src/stay.ts";
import type { Guest } from "../../packages/vow/src/types.ts";

const guests: Guest[] = seedGuests().map((g) => ({ ...g, ...g.reply }));
const profile = defaultProfile();
const now = new Date("2027-01-02T10:00:00Z");
const rooms = roomRequest(guests, profile, "http://w", 3), travel = travelRequest(guests, profile, "http://w", 3);
const stayQuote = quoteStay(rooms, {}), coachQuote = planTrips(travel, {});
const wrap = (quote: any, request: any, over = {}) => ({ id: "Q", status: "quote" as const, version: 3, validUntil: "2027-02-01T00:00:00Z", request, quote, ...over });
const plan = (over: any = {}) => buildPlan({ guests, profile, eventRef: "http://w", version: 3, stay: stayQuote.ok ? wrap(stayQuote.quote, rooms) : null, coach: coachQuote.ok ? wrap(coachQuote.quote, travel) : null, now, ...over });

describe("requests carry counts, never people", () => {
  it("adds up", () => {
    expect(rooms.guests).toBe(75);
    expect(travel.pickups.reduce((n, p) => n + p.passengers, 0)).toBe(65);
    const text = JSON.stringify([rooms, travel, mealTotals(guests, { eventRef: "http://w", version: 3, asOf: "x", date: "d" })]);
    for (const g of guests) expect(text).not.toContain(g.name);
  });
  it("menu counts equal confirmed meals", () => { const m = mealTotals(guests, { eventRef: "", version: 1, asOf: "", date: "" }); expect(Object.values(m.by_menu).reduce((a, b) => a + b)).toBe(m.confirmed_meals); });
});

describe("coach planning", () => {
  if (!coachQuote.ok) throw new Error(coachQuote.reason);
  const q = coachQuote.quote;
  it("seats everyone, keeps step-free places and arrives in time", () => {
    expect(q.passengers).toBe(65);
    for (const t of q.trips) {
      expect(t.vehicles.reduce((n, v) => n + v.seats, 0)).toBeGreaterThanOrEqual(t.passengers);
      expect(t.vehicles.reduce((n, v) => n + v.step_free, 0)).toBeGreaterThanOrEqual(t.step_free);
      expect(t.arrives).toBeLessThanOrEqual(13 * 60 + 30);
    }
  });
  it("never uses more vehicles than the fleet has", () => { for (const v of VEHICLES) expect(q.trips.flatMap((t) => t.vehicles).filter((x) => x.key === v.id).length).toBeLessThanOrEqual(v.fleet); });
  it("refuses a pick-up that would be late", () => expect(planTrips({ arrive_by: 810, pickups: [{ place: "airport", ready_at: 760, passengers: 4, step_free: 0 }] }, {})).toMatchObject({ ok: false }));
  it("refuses when the fleet is taken", () => expect(planTrips(travel, { coach: 2, midi: 3, access: 2, mini: 4 }).ok).toBe(false));
});

describe("the plan", () => {
  it("passes when rooms, seats, timing and budget all fit", () => { const p = plan(); expect(p.checks.filter((c) => !c.ok)).toEqual([]); expect(p.assignments.filter((a) => a.room)).toHaveLength(75); expect(p.assignments.filter((a) => a.trip)).toHaveLength(65); });
  it("fails over budget", () => expect(plan({ profile: { ...profile, travelBudget: 100_000 } }).checks.find((c: any) => c.name === "Budget")!.ok).toBe(false));
  it("fails when replies changed after the quote", () => { const more = guests.map((g) => (g.status === "no" ? { ...g, status: "yes" as const, needsRoom: true } : g)); expect(plan({ guests: more }).ready).toBe(false); });
  it("fails on an expired quote", () => expect(plan({ now: new Date("2027-03-01") }).ready).toBe(false));
  it("does not double-count step-free rooms", () => expect(rooms.step_free).toBeGreaterThan(0));
});
it("room quotes stop at what is free", () => expect(quoteStay({ doubles: 60, singles: 0, step_free: 0, nights: 1 }, {})).toMatchObject({ ok: false }));
