import { type Catalogue, clock, date, int, money, obj, pick, type RoomRequest, str } from "./types.ts";

/** Lantern Rooms: a group booking desk for three small hotels. All fictional. */
export type RoomKind = "double" | "single" | "step_free";
export interface Hotel { id: string; name: string; miles: number; rooms: Record<RoomKind, { count: number; price: number }>; note: string }

export const HOTELS: Hotel[] = [
  { id: "lantern", name: "The Lantern Inn", miles: 1.5, note: "Low beams and a big garden. Step-free rooms open onto the courtyard.", rooms: { double: { count: 16, price: 11_800 }, single: { count: 6, price: 9_200 }, step_free: { count: 3, price: 11_800 } } },
  { id: "mill", name: "Millrace House", miles: 3, note: "Fifteen rooms above the river. No lift.", rooms: { double: { count: 11, price: 14_200 }, single: { count: 4, price: 10_800 }, step_free: { count: 0, price: 0 } } },
  { id: "lodge", name: "Signal Lodge", miles: 6, note: "Plain, quiet and next to the station. Lift to every floor.", rooms: { double: { count: 18, price: 8_600 }, single: { count: 8, price: 7_400 }, step_free: { count: 6, price: 8_600 } } },
];

export const STAY_POLICIES = {
  check_in: clock(15 * 60), check_out: clock(11 * 60),
  cancellation: "Free until 28 days before arrival. After that, the first night is charged.",
  group_discount: "8% from 10 rooms, 12% from 20 rooms.",
  hold: "A quote holds nothing. Rooms are held only once you reserve.",
  children: "Cots are free. Children under 12 share a parent's room at no charge.",
};

export type Stock = Record<string, number>;
export const stockKey = (hotel: string, kind: RoomKind) => `${hotel}:${kind}`;

/** Rooms left once existing reservations are taken off. */
export function roomsLeft(taken: Stock) {
  return HOTELS.map((h) => ({
    ...h,
    left: Object.fromEntries((Object.keys(h.rooms) as RoomKind[]).map((k) => [k, Math.max(0, h.rooms[k].count - (taken[stockKey(h.id, k)] ?? 0))])) as Record<RoomKind, number>,
  }));
}

export interface StayLine { key: string; hotel: string; kind: RoomKind; rooms: number; price: number }
export interface StayQuote { lines: StayLine[]; rooms: number; hotels: number; subtotal: number; discount: number; total: number }

/** Fill step-free needs first, then everything else, in the visitor's order of preference. */
export function quoteStay(need: Pick<RoomRequest, "doubles" | "singles" | "step_free" | "nights">, taken: Stock, prefer: "price" | "nearest" = "price"): { ok: true; quote: StayQuote } | { ok: false; reason: string } {
  const lines: StayLine[] = [];
  const hotels = roomsLeft(taken);
  for (const [kind, wanted] of [["step_free", need.step_free], ["double", need.doubles], ["single", need.singles]] as Array<[RoomKind, number]>) {
    let left = wanted;
    const order = [...hotels].filter((h) => h.left[kind] > 0).sort((a, b) => (prefer === "price" ? a.rooms[kind].price - b.rooms[kind].price : a.miles - b.miles));
    for (const h of order) {
      const rooms = Math.min(left, h.left[kind]);
      if (rooms <= 0) continue;
      lines.push({ key: stockKey(h.id, kind), hotel: h.name, kind, rooms, price: h.rooms[kind].price });
      left -= rooms;
    }
    if (left > 0) return { ok: false, reason: `Only ${wanted - left} of the ${wanted} ${kind.replace("_", "-")} rooms asked for are free.` };
  }
  const rooms = lines.reduce((n, l) => n + l.rooms, 0);
  if (!rooms) return { ok: false, reason: "Ask for at least one room." };
  const subtotal = lines.reduce((n, l) => n + l.rooms * l.price * need.nights, 0);
  const discount = Math.round(subtotal * (rooms >= 20 ? 0.12 : rooms >= 10 ? 0.08 : 0));
  return { ok: true, quote: { lines, rooms, hotels: new Set(lines.map((l) => l.hotel)).size, subtotal, discount, total: subtotal - discount } };
}

export const milesTo = (l: StayLine) => HOTELS.find((h) => h.id === l.key.split(":")[0])?.miles ?? null;
/** How far guests would sleep from the house: the nearest and the farthest hotel, and how many rooms are in each. */
export const distances = (q: StayQuote) => [...new Map(q.lines.map((l) => [l.hotel, { hotel: l.hotel, miles: milesTo(l), rooms: q.lines.filter((x) => x.hotel === l.hotel).reduce((n, x) => n + x.rooms, 0) }])).values()].sort((a, b) => (a.miles ?? 99) - (b.miles ?? 99));
export const describeStay = (q: StayQuote) => ({
  rooms: q.rooms,
  hotels: q.lines.map((l) => `${l.rooms} ${l.kind.replace("_", "-")} at ${l.hotel}, ${milesTo(l)} miles from Fennimore House, ${money(l.price)} a night each`),
  discount: money(q.discount), total: money(q.total),
});
/** What was put first, and what the other choice would mean, so nobody has to ask twice to compare. */
export function otherChoice(need: Parameters<typeof quoteStay>[0], taken: Stock, chosen: "price" | "nearest", q: StayQuote) {
  const other = quoteStay(need, taken, chosen === "price" ? "nearest" : "price"), put = chosen === "price" ? "lowest price first" : "nearest first";
  if (!other.ok || JSON.stringify(other.quote.lines.map((l) => [l.key, l.rooms]).sort()) === JSON.stringify(q.lines.map((l) => [l.key, l.rooms]).sort())) return { chosen_by: put, other_choice: "the same rooms" };
  return { chosen_by: put, other_choice: { chosen_by: chosen === "price" ? "nearest first" : "lowest price first", rooms_by_distance: distances(other.quote).map((d) => `${d.rooms} at ${d.miles} miles`), total: money(other.quote.total), note: "Not quoted. Ask for a new quote to get it." } };
}

const request = { event_ref: ["event_ref", "room_request"] };
export const STAY_CAPABILITIES: Catalogue = {
  list_hotels: { name: "list_hotels", effect: "read", share: "public", input: obj(), description: "List the hotels, how far each is from Fennimore House, their room types, prices and step-free rooms." },
  check_rooms: { name: "check_rooms", effect: "read", share: "public", reads: request.event_ref, input: obj({ check_in: date("First night, YYYY-MM-DD.") }, ["check_in"]), description: "Show how many rooms of each type are free at each hotel on a night." },
  quote_group_rooms: {
    name: "quote_group_rooms", effect: "read", keepsRecord: true, share: "public", reads: request.event_ref, writes: ["room_receipt"],
    input: obj({ check_in: date("First night, YYYY-MM-DD."), nights: int("Number of nights.", 1, 7), doubles: int("Double rooms.", 0, 60), singles: int("Single rooms.", 0, 30), step_free: int("Step-free rooms.", 0, 20), prefer: pick("What matters most.", ["price", "nearest"]) }),
    description: "Price a group of rooms across the hotels, with each hotel's distance from Fennimore House, and save the quote for 14 days. Set prefer from what the request asks for: nearest if guests should sleep close by, otherwise price. Holds nothing. When the calling site attached its own room counts, those are used and the numbers here can be left out.",
  },
  get_stay_policies: { name: "get_stay_policies", effect: "read", share: "public", input: obj(), description: "Read check-in and check-out times, cancellation, group discounts and children's policy." },
  reserve_rooms: { name: "reserve_rooms", effect: "irreversible", share: "public", reads: request.event_ref, writes: ["room_receipt"], input: obj({ quote_id: str("The quote's id, such as LR-4F2K9Q.", 20) }, ["quote_id"]), description: "Reserve every room in a saved quote. A simulated booking. Fails if a room has gone since." },
  look_up_room_booking: { name: "look_up_room_booking", effect: "read", reads: ["event_ref"], input: obj({ code: str("The booking code.", 20) }, ["code"]), description: "Look up a simulated room booking by its code." },
  cancel_room_booking: { name: "cancel_room_booking", effect: "irreversible", reads: ["event_ref"], input: obj({ code: str("The booking code.", 20) }, ["code"]), description: "Cancel a simulated room booking and release its rooms." },
};
