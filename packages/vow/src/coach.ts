import { type Catalogue, clock, date, int, money, obj, type Pickup, pick, str, type TravelRequest } from "./types.ts";

/** Meridian Coaches: a fictional coach firm. */
export interface Vehicle { id: string; name: string; seats: number; stepFree: number; fleet: number; base: number; perMile: number }
export const VEHICLES: Vehicle[] = [
  { id: "coach", name: "49-seat coach", seats: 49, stepFree: 2, fleet: 2, base: 42_000, perMile: 290 },
  { id: "midi", name: "29-seat midi coach", seats: 29, stepFree: 1, fleet: 3, base: 31_000, perMile: 230 },
  { id: "access", name: "14-seat accessible minibus", seats: 14, stepFree: 4, fleet: 2, base: 24_000, perMile: 190 },
  { id: "mini", name: "16-seat minibus", seats: 16, stepFree: 0, fleet: 4, base: 19_000, perMile: 170 },
];
export const PLACES = {
  airport: { name: "Birmingham Airport", miles: 55, minutes: 75 },
  station: { name: "Kingham station", miles: 9, minutes: 22 },
} as const;
const BOARDING = 15;
const MAX_WAIT = 45;

export interface Trip { id: string; place: Pickup["place"]; from: string; departs: number; arrives: number; passengers: number; step_free: number; longest_wait: number; vehicles: Array<{ key: string; name: string; seats: number; step_free: number }>; price: number }
export interface CoachQuote { trips: Trip[]; passengers: number; vehicles: number; total: number; leave_at?: number }

/** Combine nearby arrivals where nobody waits too long and everyone is still on time. */
export function planTrips(req: Pick<TravelRequest, "arrive_by" | "leave_at" | "pickups">, taken: Record<string, number>): { ok: true; quote: CoachQuote } | { ok: false; reason: string } {
  const left: Record<string, number> = Object.fromEntries(VEHICLES.map((v) => [v.id, v.fleet - (taken[v.id] ?? 0)]));
  const groups: Pickup[][] = [];
  for (const p of [...req.pickups].filter((p) => p.passengers > 0).sort((a, b) => (a.place < b.place ? -1 : a.place > b.place ? 1 : 0) || a.ready_at - b.ready_at)) {
    const last = groups.at(-1);
    const seats = (last ?? []).reduce((n, x) => n + x.passengers, 0) + p.passengers;
    if (last && last[0]!.place === p.place && p.ready_at - last[0]!.ready_at <= MAX_WAIT && seats <= 49 && onTime(p, req.arrive_by)) last.push(p);
    else groups.push([p]);
  }
  if (!groups.length) return { ok: false, reason: "Give at least one pick-up with passengers." };
  const trips: Trip[] = [];
  for (const group of groups) {
    const place = PLACES[group[0]!.place];
    const readyAt = Math.max(...group.map((g) => g.ready_at));
    const departs = readyAt + BOARDING;
    const arrives = departs + place.minutes;
    if (arrives > req.arrive_by) return { ok: false, reason: `A pick-up ready at ${clock(readyAt)} from ${place.name} would arrive at ${clock(arrives)}, after ${clock(req.arrive_by)}.` };
    const passengers = group.reduce((n, g) => n + g.passengers, 0);
    const stepFree = group.reduce((n, g) => n + g.step_free, 0);
    const choice = cheapest(passengers, stepFree, left, place.miles);
    if (!choice) return { ok: false, reason: `Not enough free vehicles for ${passengers} passengers from ${place.name}, ${stepFree} of them step-free.` };
    for (const [id, n] of Object.entries(choice.counts)) left[id]! -= n;
    trips.push({
      id: `${group[0]!.place}-${departs}`, place: group[0]!.place, from: place.name, departs, arrives, passengers, step_free: stepFree,
      longest_wait: readyAt - Math.min(...group.map((g) => g.ready_at)) + BOARDING,
      vehicles: VEHICLES.flatMap((v) => Array.from({ length: choice.counts[v.id] ?? 0 }, () => ({ key: v.id, name: v.name, seats: v.seats, step_free: v.stepFree }))),
      price: choice.price,
    });
  }
  return { ok: true, quote: { trips, passengers: trips.reduce((n, t) => n + t.passengers, 0), vehicles: trips.reduce((n, t) => n + t.vehicles.length, 0), total: trips.reduce((n, t) => n + t.price, 0), ...(req.leave_at === undefined ? {} : { leave_at: req.leave_at }) } };
}

const onTime = (p: Pickup, by: number) => p.ready_at + BOARDING + PLACES[p.place].minutes <= by;

function cheapest(passengers: number, stepFree: number, left: Record<string, number>, miles: number) {
  let best: { counts: Record<string, number>; price: number } | null = null;
  const walk = (i: number, seats: number, access: number, price: number, counts: Record<string, number>) => {
    if (best && price >= best.price) return;
    if (seats >= passengers && access >= stepFree && price > 0) { best = { counts: { ...counts }, price }; return; }
    const v = VEHICLES[i];
    if (!v) return;
    for (let n = 0; n <= Math.max(0, left[v.id] ?? 0); n++) walk(i + 1, seats + n * v.seats, access + n * v.stepFree, price + n * (v.base + v.perMile * miles), n ? { ...counts, [v.id]: n } : counts);
  };
  walk(0, 0, 0, 0, {});
  return best as { counts: Record<string, number>; price: number } | null;
}

export const describeCoach = (q: CoachQuote) => ({
  passengers: q.passengers, vehicles: q.vehicles,
  trips: q.trips.map((t) => `${t.passengers} from ${t.from}: leaves ${clock(t.departs)}, arrives ${clock(t.arrives)}, ${t.vehicles.map((v) => v.name).join(" and ")}, ${money(t.price)}`),
  ...(q.leave_at === undefined ? {} : { home: `The same vehicles take everyone back to where they were collected, at ${clock(q.leave_at)}. Included. They do not stop at hotels.` }), total: money(q.total),
});

const pickupFields = { place: pick("Where from.", Object.keys(PLACES)), ready_at: str("When they are ready to leave, HH:MM.", 5), passengers: int("How many people.", 1, 98), step_free: int("How many need step-free access.", 0, 12) };
export const COACH_CAPABILITIES: Catalogue = {
  list_vehicles: { name: "list_vehicles", effect: "read", share: "public", input: obj(), description: "List the vehicles with seats, step-free places and hire price." },
  list_pickup_places: { name: "list_pickup_places", effect: "read", share: "public", input: obj(), description: "List pick-up places with distance and driving time to Fennimore House, and how pick-ups are combined." },
  check_vehicles: { name: "check_vehicles", effect: "read", share: "public", reads: ["event_ref", "travel_request"], input: obj({ date: date("Travel date, YYYY-MM-DD.") }, ["date"]), description: "Show how many of each vehicle are free on a date." },
  quote_group_travel: {
    name: "quote_group_travel", effect: "read", keepsRecord: true, share: "public", reads: ["event_ref", "travel_request"], writes: ["travel_receipt"],
    input: obj({ date: date("Travel date, YYYY-MM-DD."), arrive_by: str("Latest arrival, HH:MM.", 5), pickups: { type: "array", maxItems: 8, items: obj(pickupFields, ["place", "ready_at", "passengers"]), description: "Groups to collect." } }),
    description: "Plan vehicles and times for groups of guests, price them and save the quote for 14 days. Holds nothing. When the calling site attached its own pick-up counts, those are used and the fields here can be left out.",
  },
  reserve_vehicles: { name: "reserve_vehicles", effect: "irreversible", share: "public", reads: ["event_ref", "travel_request"], writes: ["travel_receipt"], input: obj({ quote_id: str("The quote's id, such as MC-7H2M4T.", 20) }, ["quote_id"]), description: "Reserve every vehicle in a saved quote. A simulated booking. Fails if a vehicle has gone since." },
  look_up_travel_booking: { name: "look_up_travel_booking", effect: "read", reads: ["event_ref"], input: obj({ code: str("The booking code.", 20) }, ["code"]), description: "Look up a simulated coach booking by its code." },
  cancel_travel_booking: { name: "cancel_travel_booking", effect: "irreversible", reads: ["event_ref"], input: obj({ code: str("The booking code.", 20) }, ["code"]), description: "Cancel a simulated coach booking and release its vehicles." },
};
