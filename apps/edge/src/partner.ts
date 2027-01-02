import { type Claims, randomToken, type Review, sign } from "../../../packages/genesis/src/index.ts";
import { type CoachQuote, describeCoach, PLACES, planTrips, VEHICLES } from "../../../packages/vow/src/coach.ts";
import { describePhotos, DELIVERY, freePhotographers, PACKAGES, PHOTOGRAPHERS, type PhotoQuote, quotePhotography } from "../../../packages/vow/src/photography.ts";
import { type PartnerKey, PARTNERS } from "../../../packages/vow/src/sites.ts";
import { describeStay, HOTELS, otherChoice, quoteStay, roomsLeft, STAY_POLICIES, stockKey, type StayQuote } from "../../../packages/vow/src/stay.ts";
import { clock, type EventRequest, money, type Pickup, type Result, type RoomRequest, type TravelRequest } from "../../../packages/vow/src/types.ts";
import { describeVenue, HOUSE_RULES, otherDates, quoteVenue, SPACES, type VenueQuote, venueTaken } from "../../../packages/vow/src/venue.ts";
import { type Env, originOf, Refusal } from "./env.ts";
import { houseHours } from "./notices.ts";

export interface PartnerCall { env: Env; partner: PartnerKey; args: Record<string, any>; sly: Record<string, any>; requestId: string }

const QUOTE_DAYS = 14;
type AnyQuote = StayQuote | CoachQuote | VenueQuote | PhotoQuote;
type Stock = Map<string, { quantity: number; capacity: number }>;

/** What differs between the four desks. Everything about quoting and booking is shared. */
const DESKS: Record<PartnerKey, { kind: string; receipt: string; quote: string; booking: string; holds: (q: any) => Stock; lines: (q: any) => string[] }> = {
  rooms: {
    kind: "rooms", receipt: "room_receipt", quote: "LR", booking: "ROOM", lines: (q: StayQuote) => describeStay(q).hotels,
    holds: (q: StayQuote) => new Map(q.lines.map((l) => {
      const [hotel, room] = l.key.split(":") as [string, "double" | "single" | "step_free"];
      return [stockKey(hotel, room), { quantity: l.rooms, capacity: HOTELS.find((h) => h.id === hotel)!.rooms[room].count }];
    })),
  },
  coaches: {
    kind: "travel", receipt: "travel_receipt", quote: "MC", booking: "RIDE", lines: (q: CoachQuote) => describeCoach(q).trips,
    holds: (q: CoachQuote) => {
      const items: Stock = new Map();
      for (const v of q.trips.flatMap((t) => t.vehicles)) items.set(v.key, { quantity: (items.get(v.key)?.quantity ?? 0) + 1, capacity: VEHICLES.find((x) => x.id === v.key)!.fleet });
      return items;
    },
  },
  venue: {
    kind: "venue", receipt: "venue_receipt", quote: "FH", booking: "HOUSE", holds: () => new Map([["house", { quantity: 1, capacity: 1 }]]),
    lines: (q: VenueQuote) => [`${q.date}, ${q.guests} guests, ${clock(q.starts)} to ${clock(q.ends)}`, ...describeVenue(q).spaces, `Deposit ${money(q.deposit)}`],
  },
  photography: {
    kind: "photography", receipt: "photo_receipt", quote: "FF", booking: "PHOTO", lines: (q: PhotoQuote) => [`${q.date}, ${q.name}`, `${q.photographers} photographer${q.photographers > 1 ? "s" : ""}, ${clock(q.from)} to ${clock(q.until)}`],
    holds: (q: PhotoQuote) => new Map([["photographer", { quantity: q.photographers, capacity: freePhotographers(q.date) }]]),
  },
};
const code = (prefix: string) => `${prefix}-${[...crypto.getRandomValues(new Uint8Array(6))].map((b) => "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"[b % 32]).join("")}`;

/** Which event the stock is counted for. It only separates demo visitors; it grants nothing. */
export function eventRef(sly: Record<string, any>): string {
  const ref = sly.event_ref ?? sly.room_request?.event_ref ?? sly.travel_request?.event_ref ?? sly.event_request?.event_ref;
  return typeof ref === "string" && /^https?:\/\/[a-z0-9.:-]{3,120}$/.test(ref) ? ref : "walk-in";
}

/** The booking this request would replace, if the calling site says it already holds one. */
const replacing = (call: PartnerCall, request: unknown) => {
  const given = (request as { replaces?: unknown } | undefined)?.replaces, mine = new RegExp(`^${DESKS[call.partner].booking}-[A-Z0-9]{6}$`);
  return (Array.isArray(given) ? given : [given]).find((c): c is string => typeof c === "string" && mine.test(c)) ?? "";
};

async function taken(call: PartnerCall, day: string, except = "") {
  const rows = await call.env.DB.prepare("SELECT item, SUM(quantity) AS n FROM stock_holds WHERE partner = ? AND event_ref = ? AND day = ? AND code <> ? GROUP BY item").bind(call.partner, eventRef(call.sly), day, except).all<{ item: string; n: number }>();
  return Object.fromEntries(rows.results.map((r) => [r.item, r.n]));
}

const nightsFrom = (first: string, nights: number) => Array.from({ length: nights }, (_, i) => new Date(Date.parse(first) + i * 86_400_000).toISOString().slice(0, 10));

async function takenAcross(call: PartnerCall, first: string, nights: number, except = "") {
  const all = await Promise.all(nightsFrom(first, nights).map((d) => taken(call, d, except)));
  const most: Record<string, number> = {};
  for (const day of all) for (const [k, n] of Object.entries(day)) most[k] = Math.max(most[k] ?? 0, n);
  return most;
}

async function receipt(call: PartnerCall, body: Record<string, unknown>) {
  const { kind } = DESKS[call.partner];
  const now = Math.floor(Date.now() / 1000);
  const keys = JSON.parse(call.env.PARTNER_KEYS) as Record<PartnerKey, JsonWebKey>;
  const claims: Claims = { typ: "receipt", iss: originOf(call.env, PARTNERS[call.partner].host), aud: eventRef(call.sly), iat: now, exp: now + QUOTE_DAYS * 86_400, jti: randomToken(), kind, ...body };
  return sign(claims, keys[call.partner]);
}

/** Saves a quote and signs it for the site that asked. */
async function quoted(call: PartnerCall, q: { day: string; nights?: number; attached: unknown; request: object; quote: AnyQuote; shown: Record<string, unknown> }): Promise<Result> {
  const desk = DESKS[call.partner], id = code(desk.quote), total = q.quote.total;
  const validUntil = new Date(Date.now() + QUOTE_DAYS * 86_400_000).toISOString();
  await call.env.DB.prepare("INSERT INTO partner_quotes (partner, id, event_ref, day, nights, request, quote, total, valid_until, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .bind(call.partner, id, eventRef(call.sly), q.day, q.nights ?? 1, JSON.stringify(q.request), JSON.stringify(q.quote), total, validUntil, new Date().toISOString()).run();
  return { ok: true, quote_id: id, based_on: q.attached ? "details attached by the calling site" : "numbers in the request", ...q.shown, valid_until: validUntil.slice(0, 10), holds_nothing_yet: true, ...(q.attached ? { next: "The quote is finished. Reply now with its id, total and date, and say for each condition in the request whether this meets it. Do not quote again." } : {}),
    sly_data: { [desk.receipt]: await receipt(call, { status: "quote", id, request: q.request, quote: q.quote, total, valid_until: validUntil }) } };
}

const minutes = (hhmm: unknown): number => {
  const m = /^([01]\d|2[0-4]):([0-5]\d)$/.exec(String(hhmm ?? ""));
  if (!m) throw new Refusal("Give times as HH:MM.", 400);
  return Number(m[1]) * 60 + Number(m[2]);
};
const futureDay = (day: unknown): string => {
  if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Refusal("Give the date as YYYY-MM-DD.", 400);
  if (day < new Date().toISOString().slice(0, 10)) throw new Refusal("That date has passed.", 400);
  return day;
};
const count = (n: unknown, max: number) => {
  const v = Number(n ?? 0);
  if (!Number.isInteger(v) || v < 0 || v > max) throw new Refusal("A count is out of range.", 400);
  return v;
};

interface QuoteRow { id: string; event_ref: string; day: string; nights: number; request: string; quote: string; total: number; valid_until: string }
interface BookingRow { code: string; quote_id: string; event_ref: string; status: string }

async function findQuote(call: PartnerCall): Promise<QuoteRow> {
  const row = await call.env.DB.prepare("SELECT * FROM partner_quotes WHERE partner = ? AND id = ?").bind(call.partner, String(call.args.quote_id)).first<QuoteRow>();
  if (!row || row.event_ref !== eventRef(call.sly)) throw new Refusal("There is no such quote for this event.");
  return row;
}

/** Every line in one transaction. The table's trigger refuses it if any item would oversell. */
async function reserve(call: PartnerCall): Promise<Result> {
  const { env, partner } = call;
  const db = env.DB, desk = DESKS[partner], ref = eventRef(call.sly);
  const row = await findQuote(call);
  const quote = JSON.parse(row.quote);
  const answer = async (b: { code: string }, repeated: boolean): Promise<Result> => ({
    ok: true, simulated: true, code: b.code, quote_id: row.id, total: money(row.total), repeated,
    sly_data: { [desk.receipt]: await receipt(call, { status: "booked", id: row.id, code: b.code, request: JSON.parse(row.request), quote, total: row.total, valid_until: row.valid_until }) },
  });
  const existing = () => db.prepare("SELECT code, quote_id, event_ref, status FROM partner_bookings WHERE partner = ?1 AND (request_key = ?2 OR (quote_id = ?3 AND status = 'booked'))").bind(partner, call.requestId, row.id).first<BookingRow>();
  const before = await existing();
  if (before) return before.quote_id === row.id && before.status === "booked" ? answer(before, true) : { ok: false, reason: "This request was already used." };
  if (partner === "venue") {
    const { closes } = await houseHours(env, row.day, ref);
    if (quote.ends > closes) return { ok: false, reason: `The house now closes at ${clock(closes)} that day, so this quote no longer holds. Ask for a new one.` };
  }
  if (new Date(row.valid_until) < new Date()) return { ok: false, reason: "This quote has expired. Ask for a new one." };

  const bookingCode = code(desk.booking), old = replacing(call, JSON.parse(row.request)), now = new Date().toISOString();
  try {
    await db.batch([
      // A changed booking gives back the old one's stock in the same transaction, so there is never a gap or a double.
      ...(old ? [db.prepare("DELETE FROM stock_holds WHERE partner = ? AND event_ref = ? AND code = ?").bind(partner, ref, old), db.prepare("UPDATE partner_bookings SET status = 'cancelled' WHERE partner = ? AND event_ref = ? AND code = ?").bind(partner, ref, old)] : []),
      db.prepare("INSERT INTO partner_bookings (partner, code, quote_id, event_ref, status, request_key, created_at) VALUES (?,?,?,?,'booked',?,?)").bind(partner, bookingCode, row.id, ref, call.requestId, now),
      ...nightsFrom(row.day, row.nights).flatMap((day) => [...desk.holds(quote)].map(([item, x]) =>
        db.prepare("INSERT INTO stock_holds (partner, code, event_ref, day, item, quantity, capacity) VALUES (?,?,?,?,?,?,?)").bind(partner, bookingCode, ref, day, item, x.quantity, x.capacity))),
    ]);
  } catch (error) {
    // A parallel copy of the same request may have won. Give its answer rather than a second booking.
    const winner = await existing();
    if (winner?.status === "booked" && winner.quote_id === row.id) return answer(winner, true);
    if (String(error).includes("SOLD_OUT")) return { ok: false, reason: "Something in this quote has been taken since. Ask for a new quote." };
    throw error;
  }
  return answer({ code: bookingCode }, false);
}
async function reviewReserve(call: PartnerCall): Promise<Review> {
  const row = await findQuote(call), old = replacing(call, JSON.parse(row.request));
  return { title: `Reserve with ${PARTNERS[call.partner].brand}: ${money(row.total)}`, lines: [...DESKS[call.partner].lines(JSON.parse(row.quote)), `Quote ${row.id}`, ...(old ? [`This replaces booking ${old}.`] : []), "A simulated booking. No money moves."] };
}

async function lookUp(call: PartnerCall): Promise<Result> {
  const b = await call.env.DB.prepare("SELECT b.code, b.status, b.quote_id, q.day, q.total, b.event_ref FROM partner_bookings b JOIN partner_quotes q ON q.partner = b.partner AND q.id = b.quote_id WHERE b.partner = ? AND b.code = ?").bind(call.partner, String(call.args.code).toUpperCase()).first<any>();
  return b && b.event_ref === eventRef(call.sly) ? { ok: true, simulated: true, code: b.code, status: b.status, date: b.day, total: money(b.total) } : { ok: false, reason: "No booking with that code for this event." };
}

async function cancel(call: PartnerCall): Promise<Result> {
  const found = await lookUp(call);
  if (!found.ok) return found;
  if (found.status === "cancelled") return { ok: true, code: found.code, status: "cancelled", repeated: true };
  await call.env.DB.batch([
    call.env.DB.prepare("UPDATE partner_bookings SET status = 'cancelled' WHERE partner = ? AND code = ?").bind(call.partner, found.code),
    call.env.DB.prepare("DELETE FROM stock_holds WHERE partner = ? AND code = ?").bind(call.partner, found.code),
  ]);
  return { ok: true, code: found.code, status: "cancelled" };
}

async function reviewCancel(call: PartnerCall): Promise<Review> {
  const b = await lookUp(call);
  if (!b.ok) throw new Refusal(String(b.reason));
  return { title: `Cancel booking ${b.code}?`, lines: [`${b.date}, ${b.total}`, "What it held is given back at once. This cannot be undone."] };
}
export const PARTNER_REVIEWS: Record<string, (call: PartnerCall) => Promise<Review>> = {
  reserve_rooms: reviewReserve, reserve_vehicles: reviewReserve, reserve_venue: reviewReserve, reserve_photographer: reviewReserve,
  cancel_room_booking: reviewCancel, cancel_travel_booking: reviewCancel, cancel_venue_booking: reviewCancel, cancel_photo_booking: reviewCancel,
};

/** A date, guest count and hours, from the calling site's attached details or typed in. */
function eventNeed(call: PartnerCall) {
  const attached = call.sly.event_request as EventRequest | undefined, a = call.args;
  if (!attached && !(a.date && a.guests && a.starts && a.ends)) throw new Refusal("Give the date, the number of guests, and when the day starts and ends.");
  const need = attached
    ? { date: futureDay(attached.date), guests: count(attached.guests, 600), starts: count(attached.starts, 1440), ends: count(attached.ends, 1440) }
    : { date: futureDay(a.date), guests: count(a.guests, 600), starts: minutes(a.starts), ends: minutes(a.ends) };
  return { attached, need, request: attached ?? { ...need, event_ref: eventRef(call.sly), version: 0 } };
}

type Handler = (call: PartnerCall) => Promise<Result> | Result;

export const PARTNER_HANDLERS: Record<PartnerKey, Record<string, Handler>> = {
  rooms: {
    list_hotels: () => ({ ok: true, hotels: HOTELS.map((h) => ({ name: h.name, miles: h.miles, about: h.note, doubles: `${h.rooms.double.count} at ${money(h.rooms.double.price)}`, singles: `${h.rooms.single.count} at ${money(h.rooms.single.price)}`, step_free: h.rooms.step_free.count ? `${h.rooms.step_free.count} at ${money(h.rooms.step_free.price)}` : "none" })) }),
    check_rooms: async (call) => {
      const day = futureDay(call.args.check_in);
      return { ok: true, date: day, free: roomsLeft(await taken(call, day)).map((h) => ({ hotel: h.name, doubles: h.left.double, singles: h.left.single, step_free: h.left.step_free })) };
    },
    get_stay_policies: () => ({ ok: true, ...STAY_POLICIES }),
    quote_group_rooms: async (call) => {
      const attached = call.sly.room_request as RoomRequest | undefined;
      const src = attached ?? call.args;
      const need = { check_in: futureDay(src.check_in), nights: Math.max(1, count(src.nights ?? 1, 7)), doubles: count(src.doubles, 60), singles: count(src.singles, 30), step_free: count(src.step_free, 20) };
      // What the couple's own site attached comes first. Otherwise it is what the desk read in the request.
      const gone = await takenAcross(call, need.check_in, need.nights, replacing(call, attached)), prefer = (attached?.prefer ?? call.args.prefer) === "nearest" ? "nearest" as const : "price" as const, result = quoteStay(need, gone, prefer);
      if (!result.ok) return result;
      const request = attached ?? { ...need, event_ref: eventRef(call.sly), version: 0 };
      return quoted(call, { day: need.check_in, nights: need.nights, attached, request, quote: result.quote, shown: { ...describeStay(result.quote), ...otherChoice(need, gone, prefer, result.quote) } });
    },
    reserve_rooms: reserve, look_up_room_booking: lookUp, cancel_room_booking: cancel,
  },
  coaches: {
    list_vehicles: () => ({ ok: true, vehicles: VEHICLES.map((v) => ({ name: v.name, seats: v.seats, step_free_places: v.stepFree, in_fleet: v.fleet, price: `${money(v.base)} plus ${money(v.perMile)} a mile` })) }),
    list_pickup_places: () => ({ ok: true, places: Object.values(PLACES).map((p) => ({ name: p.name, miles: p.miles, driving_time: `${p.minutes} minutes` })), combining: "Arrivals at the same place within 45 minutes share a vehicle when everyone still arrives on time. Boarding takes 15 minutes." }),
    check_vehicles: async (call) => {
      const day = futureDay(call.args.date);
      const gone = await taken(call, day);
      return { ok: true, date: day, free: VEHICLES.map((v) => ({ vehicle: v.name, free: v.fleet - (gone[v.id] ?? 0), of: v.fleet })) };
    },
    quote_group_travel: async (call) => {
      const attached = call.sly.travel_request as TravelRequest | undefined;
      if (!attached && !call.args.pickups) return { ok: false, reason: "Give the date, latest arrival and at least one pick-up." };
      const pickups: Pickup[] = (attached?.pickups ?? call.args.pickups).slice(0, 12).map((p: any) => ({ place: p.place, ready_at: attached ? count(p.ready_at, 1439) : minutes(p.ready_at), passengers: count(p.passengers, 98), step_free: count(p.step_free, 12) }));
      if (pickups.some((p) => !(p.place in PLACES))) return { ok: false, reason: "We collect from Birmingham Airport and Kingham station." };
      const day = futureDay(attached?.date ?? call.args.date);
      const arriveBy = attached ? count(attached.arrive_by, 1439) : minutes(call.args.arrive_by);
      const result = planTrips({ arrive_by: arriveBy, ...(attached?.leave_at === undefined ? {} : { leave_at: count(attached.leave_at, 1440) }), pickups }, await taken(call, day, replacing(call, attached)));
      if (!result.ok) return result;
      const request = attached ?? { event_ref: eventRef(call.sly), version: 0, date: day, arrive_by: arriveBy, pickups };
      return quoted(call, { day, attached, request, quote: result.quote, shown: { latest_arrival_asked: clock(arriveBy), ...describeCoach(result.quote) } });
    },
    reserve_vehicles: reserve, look_up_travel_booking: lookUp, cancel_travel_booking: cancel,
  },
  venue: {
    list_spaces: () => ({ ok: true, spaces: SPACES.map((x) => ({ name: x.name, seats: x.seated, use: x.use, price: money(x.price) })) }),
    check_venue_date: async (call) => {
      const day = futureDay(call.args.date), mine = (await taken(call, day)).house ?? 0, hours = await houseHours(call.env, day, eventRef(call.sly));
      const free = !venueTaken(day) && !mine;
      return { ok: true, date: day, free, ...(mine ? { note: "You have already booked this date." } : {}), closes: clock(hours.closes), music_ends: clock(hours.music_ends), ...(free ? {} : { free_saturdays: otherDates(day) }) };
    },
    quote_venue: async (call) => {
      const { attached, need, request } = eventNeed(call);
      if (venueTaken(need.date) || (await taken(call, need.date, replacing(call, attached))).house) return { ok: false, reason: `The house is taken on ${need.date}. The next free Saturdays are ${otherDates(need.date).join(", ")}.` };
      const result = quoteVenue({ ...need, spaces: call.args.spaces }, await houseHours(call.env, need.date, eventRef(call.sly)));
      return result.ok ? quoted(call, { day: need.date, attached, request, quote: result.quote, shown: describeVenue(result.quote) }) : result;
    },
    get_house_rules: () => ({ ok: true, ...HOUSE_RULES }),
    reserve_venue: reserve, look_up_venue_booking: lookUp, cancel_venue_booking: cancel,
  },
  photography: {
    list_photo_packages: () => ({ ok: true, packages: PACKAGES.map((x) => ({ id: x.id, name: x.name, hours: x.hours, includes: x.includes, price: money(x.price) })), second_photographer: "Added above 150 guests." }),
    check_photographers: async (call) => {
      const day = futureDay(call.args.date);
      return { ok: true, date: day, free: freePhotographers(day, (await taken(call, day)).photographer ?? 0), of: PHOTOGRAPHERS.length };
    },
    quote_photography: async (call) => {
      const { attached, need, request } = eventNeed(call);
      const result = quotePhotography({ ...need, package: call.args.package }, (await taken(call, need.date, replacing(call, attached))).photographer ?? 0);
      return result.ok ? quoted(call, { day: need.date, attached, request, quote: result.quote, shown: describePhotos(result.quote) }) : result;
    },
    get_photo_terms: () => ({ ok: true, ...DELIVERY }),
    reserve_photographer: reserve, look_up_photo_booking: lookUp, cancel_photo_booking: cancel,
  },
};
