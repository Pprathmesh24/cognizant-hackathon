import { canonical } from "../../genesis/src/index.ts";
import type { CoachQuote } from "./coach.ts";
import type { StayQuote } from "./stay.ts";
import { clock, type DietTotals, type EventRequest, type Guest, type MealTotals, type Menu, money, type Pickup, type RoomRequest, type TravelRequest } from "./types.ts";
import type { WeddingProfile } from "./seed.ts";

const coming = (guests: Guest[]) => guests.filter((g) => g.status === "yes");

export function facts(guests: Guest[]) {
  const yes = coming(guests);
  const count = (test: (g: Guest) => boolean) => yes.filter(test).length;
  return {
    invited: guests.length,
    confirmed: yes.length,
    declined: guests.filter((g) => g.status === "no").length,
    waiting: guests.filter((g) => g.status === "pending").length,
    need_rooms: count((g) => g.needsRoom),
    arrive_air: count((g) => g.travel === "air"),
    arrive_train: count((g) => g.travel === "train"),
    step_free: count((g) => g.stepFree && (g.needsRoom || g.travel === "air" || g.travel === "train")),
  };
}
export type Facts = ReturnType<typeof facts>;

export function mealTotals(guests: Guest[], meta: { eventRef: string; version: number; asOf: string; date: string }): MealTotals {
  const by: Record<Menu, number> = { beef: 0, trout: 0, garden: 0, children: 0 };
  const yes = coming(guests);
  for (const g of yes) by[g.menu ?? "garden"]++;
  return { event_ref: meta.eventRef, version: meta.version, as_of: meta.asOf, date: meta.date, confirmed_meals: yes.length, by_menu: by };
}

export function dietTotals(guests: Guest[]): DietTotals {
  const by: DietTotals = {};
  for (const g of coming(guests)) if (g.diet) by[g.diet] = (by[g.diet] ?? 0) + 1;
  return by;
}

export const eventRequest = (guests: Guest[], profile: WeddingProfile, eventRef: string, version: number): EventRequest => ({
  event_ref: eventRef, version, date: profile.date, guests: Math.max(2, coming(guests).length), starts: profile.arriveBy, ends: profile.endsAt,
});

function households(guests: Guest[]) {
  const map = new Map<string, Guest[]>();
  for (const g of guests) map.set(g.household, [...(map.get(g.household) ?? []), g]);
  return [...map.values()];
}

/** Each household shares rooms, two to a room. A household with a step-free need gets a step-free room. */
export function roomParties(guests: Guest[]) {
  return households(coming(guests).filter((g) => g.needsRoom)).flatMap((home) => {
    const rooms: Array<{ kind: "double" | "single" | "step_free"; guests: Guest[] }> = [];
    const sorted = [...home].sort((a, b) => Number(b.stepFree) - Number(a.stepFree));
    for (let i = 0; i < sorted.length; i += 2) {
      const party = sorted.slice(i, i + 2);
      rooms.push({ kind: party.some((g) => g.stepFree) ? "step_free" : party.length === 1 ? "single" : "double", guests: party });
    }
    return rooms;
  });
}

export function roomRequest(guests: Guest[], profile: WeddingProfile, eventRef: string, version: number): RoomRequest {
  const parties = roomParties(guests);
  const n = (kind: string) => parties.filter((p) => p.kind === kind).length;
  return { event_ref: eventRef, version, check_in: profile.date, nights: 1, doubles: n("double"), singles: n("single"), step_free: n("step_free"), guests: parties.reduce((s, p) => s + p.guests.length, 0) };
}

const placeOf = (g: Guest): Pickup["place"] | null => (g.travel === "air" ? "airport" : g.travel === "train" ? "station" : null);

export function travelRequest(guests: Guest[], profile: WeddingProfile, eventRef: string, version: number): TravelRequest {
  const map = new Map<string, Pickup>();
  for (const g of coming(guests)) {
    const place = placeOf(g);
    if (!place || g.readyAt === null) continue;
    const key = `${place}:${g.readyAt}`;
    const p = map.get(key) ?? { place, ready_at: g.readyAt, passengers: 0, step_free: 0 };
    p.passengers++;
    if (g.stepFree) p.step_free++;
    map.set(key, p);
  }
  return { event_ref: eventRef, version, date: profile.date, arrive_by: profile.arriveBy, leave_at: profile.endsAt, pickups: [...map.values()].sort((a, b) => a.ready_at - b.ready_at) };
}

export interface StoredQuote<T> { id: string; status: "quote" | "booked"; code?: string; version: number; validUntil: string; request: unknown; quote: T }

export interface Check { name: string; ok: boolean; detail: string }
export interface LogisticsPlan {
  ready: boolean;
  checks: Check[];
  cost: number;
  budget: number;
  assignments: Array<{ guestId: string; room?: string; trip?: string }>;
}

export const same = (a: unknown, b: unknown) => {
  const strip = (v: any) => { const { version, event_ref, replaces, ...rest } = v ?? {}; return canonical(rest); };
  return strip(a) === strip(b);
};

/** Validates partner answers against live replies, the clock and the budget, then allocates guests. */
export function buildPlan(input: { guests: Guest[]; profile: WeddingProfile; eventRef: string; version: number; stay: StoredQuote<StayQuote> | null; coach: StoredQuote<CoachQuote> | null; now: Date; handles?: { stay: boolean; arrivals: boolean } }): LogisticsPlan {
  const { guests, profile, stay, coach, now, handles = { stay: true, arrivals: true } } = input;
  const f = facts(guests);
  const rooms = roomRequest(guests, profile, input.eventRef, input.version);
  const travel = travelRequest(guests, profile, input.eventRef, input.version);
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
  const assignments = new Map<string, { guestId: string; room?: string; trip?: string }>();
  const put = (id: string, value: { room?: string; trip?: string }) => assignments.set(id, { guestId: id, ...assignments.get(id), ...value });
  const live = (q: StoredQuote<unknown>) => q.status === "booked" || new Date(q.validUntil) > now;

  if (handles.stay && f.need_rooms > 0) {
    if (!stay) add("Rooms", false, `${f.need_rooms} guests need rooms and there is no quote yet.`);
    else if (!same(stay.request, rooms)) add("Rooms", false, "Replies have changed since this room quote. Ask for a new one.");
    else if (!live(stay)) add("Rooms", false, "The room quote has expired.");
    else {
      add("Rooms", true, `${stay.quote.rooms} rooms in ${stay.quote.hotels} hotels for ${f.need_rooms} guests.`);
      const free = stay.quote.lines.map((l) => ({ ...l, left: l.rooms }));
      for (const party of roomParties(guests)) {
        const line = free.find((l) => l.kind === party.kind && l.left > 0);
        if (!line) { add("Room allocation", false, "A room type is short."); break; }
        line.left--;
        for (const g of party.guests) put(g.id, { room: `${line.hotel}, ${line.kind.replace("_", "-")}` });
      }
    }
  }
  const travellers = f.arrive_air + f.arrive_train;
  if (handles.arrivals && travellers > 0) {
    if (!coach) add("Pick-ups", false, `${travellers} guests need collecting and there is no quote yet.`);
    else if (!same(coach.request, travel)) add("Pick-ups", false, "Replies have changed since this coach quote. Ask for a new one.");
    else if (!live(coach)) add("Pick-ups", false, "The coach quote has expired.");
    else {
      const trips = coach.quote.trips;
      const seats = trips.every((t) => t.vehicles.reduce((n, v) => n + v.seats, 0) >= t.passengers);
      const access = trips.every((t) => t.vehicles.reduce((n, v) => n + v.step_free, 0) >= t.step_free);
      const last = Math.max(...trips.map((t) => t.arrives));
      add("Pick-ups", seats && trips.reduce((n, t) => n + t.passengers, 0) >= travellers, `${travellers} guests on ${trips.length} trips.`);
      add("Step-free travel", access, access ? "Every trip has the step-free places it needs." : "A trip is short of step-free places.");
      add("Arrival time", last <= profile.arriveBy, `Last coach arrives ${clock(last)}. Everyone should be there by ${clock(profile.arriveBy)} for a ${clock(profile.ceremonyAt)} start.`);
      const free = trips.map((t) => ({ ...t, left: t.passengers }));
      for (const g of coming(guests)) {
        const place = placeOf(g);
        if (!place || g.readyAt === null) continue;
        const trip = free.filter((t) => t.place === place && t.departs > g.readyAt! && t.left > 0).sort((a, b) => a.departs - b.departs)[0];
        if (!trip) { add("Seat allocation", false, "A guest has no seat."); break; }
        trip.left--;
        put(g.id, { trip: trip.id });
      }
    }
  }
  const cost = (handles.stay ? (stay?.quote.total ?? 0) : 0) + (handles.arrivals ? (coach?.quote.total ?? 0) : 0);
  add("Budget", cost <= profile.travelBudget, `${money(cost)} of the ${money(profile.travelBudget)} set aside.`);
  return { ready: checks.every((c) => c.ok), checks, cost, budget: profile.travelBudget, assignments: [...assignments.values()] };
}
