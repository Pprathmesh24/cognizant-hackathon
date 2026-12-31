import { type Catalogue, clock, date, int, money, obj, pick, str } from "./types.ts";

/** Fennimore House: a fictional wedding venue that also takes bookings from other couples. */
export type SpaceId = "orangery" | "garden" | "barn";
export const SPACES: Array<{ id: SpaceId; name: string; seated: number; use: string; price: number }> = [
  { id: "orangery", name: "The orangery", seated: 270, use: "Ceremonies, with level access", price: 180_000 },
  { id: "garden", name: "The walled garden", seated: 300, use: "Outdoor ceremonies and drinks. Moves to the orangery if wet", price: 120_000 },
  { id: "barn", name: "The long barn", seated: 260, use: "Dinner and dancing, with a sound limiter", price: 420_000 },
];
/** Minutes after midnight. Midnight itself is 1440. */
export interface HouseHours { opens: number; music_ends: number; closes: number }
export const HOUSE_HOURS: HouseHours = { opens: 9 * 60, music_ends: 23 * 60 + 30, closes: 24 * 60 };
const SUNDAY_CLOSE = 22 * 60 + 30;
const HOUSE_FEE = 260_000, STAFF_EACH_50 = 38_000;

export const HOUSE_RULES = {
  access: "Suppliers may arrive from 09:00 and must leave by closing time.",
  music: "Amplified music stops half an hour before closing.",
  sundays: `Sundays close at ${clock(SUNDAY_CLOSE)}.`,
  candles: "Candles must be in glass. No sky lanterns.",
  deposit: "A quarter of the price is due on booking, and the rest 60 days before.",
  cancellation: "The deposit is kept. From 60 days before, the full price is due.",
};

/** The house's own diary: dates other couples have taken. */
const TAKEN = ["2027-06-05", "2027-06-19", "2027-06-26", "2027-07-10", "2027-09-04"];
export const venueTaken = (day: string) => TAKEN.includes(day);
export const isSunday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay() === 0;
export function hoursOn(day: string, usual: HouseHours = HOUSE_HOURS): HouseHours {
  if (!isSunday(day) || usual.closes <= SUNDAY_CLOSE) return usual;
  return { ...usual, closes: SUNDAY_CLOSE, music_ends: SUNDAY_CLOSE - 30 };
}
/** The nearest free Saturdays, so a refusal comes with something to choose from. */
export function otherDates(day: string, booked: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = [];
  for (let i = 1; out.length < 3 && i < 200; i++) {
    const d = new Date(Date.parse(`${day}T12:00:00Z`) + i * 86_400_000);
    const s = d.toISOString().slice(0, 10);
    if (d.getUTCDay() === 6 && !venueTaken(s) && !booked.has(s)) out.push(s);
  }
  return out;
}

export interface VenueNeed { date: string; guests: number; starts: number; ends: number; spaces?: SpaceId[] }
export interface VenueQuote { date: string; guests: number; spaces: Array<{ id: SpaceId; name: string; price: number }>; house: number; staff: number; total: number; deposit: number; hours: HouseHours; starts: number; ends: number }

export function quoteVenue(need: VenueNeed, usual: HouseHours = HOUSE_HOURS): { ok: true; quote: VenueQuote } | { ok: false; reason: string } {
  const wanted = SPACES.filter((s) => (need.spaces?.length ? need.spaces : ["orangery", "garden", "barn"]).includes(s.id));
  if (!wanted.length) return { ok: false, reason: "Choose at least one space." };
  const small = wanted.find((s) => s.id !== "garden" && s.seated < need.guests);
  if (small) return { ok: false, reason: `${small.name} seats ${small.seated}, and you have ${need.guests} guests.` };
  const hours = hoursOn(need.date, usual);
  if (need.starts < hours.opens) return { ok: false, reason: `The house opens at ${clock(hours.opens)}.` };
  if (need.ends > hours.closes) return { ok: false, reason: `Your day ends at ${clock(need.ends)}, but the house closes at ${clock(hours.closes)} on that date.` };
  const staff = Math.ceil(need.guests / 50) * STAFF_EACH_50;
  const total = wanted.reduce((n, s) => n + s.price, 0) + HOUSE_FEE + staff;
  return { ok: true, quote: { date: need.date, guests: need.guests, spaces: wanted.map(({ id, name, price }) => ({ id, name, price })), house: HOUSE_FEE, staff, total, deposit: Math.round(total / 4), hours, starts: need.starts, ends: need.ends } };
}
export const describeVenue = (q: VenueQuote) => ({
  date: q.date, guests: q.guests, spaces: q.spaces.map((s) => `${s.name}, ${money(s.price)}`), house_fee: money(q.house), staff: money(q.staff),
  music_ends: clock(q.hours.music_ends), closes: clock(q.hours.closes), deposit: money(q.deposit), total: money(q.total),
});

const reads = ["event_ref", "event_request"];
export const VENUE_CAPABILITIES: Catalogue = {
  list_spaces: { name: "list_spaces", effect: "read", share: "public", input: obj(), description: "List the ceremony, drinks and dinner spaces with how many each seats, access and hire price." },
  check_venue_date: { name: "check_venue_date", effect: "read", share: "public", reads, input: obj({ date: date("The date, YYYY-MM-DD.") }, ["date"]), description: "Say whether the house is free on a date and when it closes that day. If it is taken, gives the next free Saturdays." },
  quote_venue: {
    name: "quote_venue", effect: "read", share: "public", reads, writes: ["venue_receipt"], keepsRecord: true,
    input: obj({ date: date("The date, YYYY-MM-DD."), guests: int("How many guests.", 2, 300), starts: str("When guests arrive, HH:MM.", 5), ends: str("When the day ends, HH:MM.", 5), spaces: { type: "array", maxItems: 3, items: pick("A space.", SPACES.map((s) => s.id)), description: "Which spaces. All three when left out." } }),
    description: "Price the house for a date, guest count and hours, and save the quote for 14 days. Holds nothing. When the calling site attached its own event details, those are used and the fields here can be left out.",
  },
  get_house_rules: { name: "get_house_rules", effect: "read", share: "public", input: obj(), description: "Read supplier access times, music limits, Sunday closing, candles, deposit and cancellation terms." },
  reserve_venue: { name: "reserve_venue", effect: "irreversible", share: "public", reads, writes: ["venue_receipt"], input: obj({ quote_id: str("The quote's id, such as FH-4F2K9Q.", 20) }, ["quote_id"]), description: "Reserve the house for a saved quote. A simulated booking. Fails if the date has gone since." },
  look_up_venue_booking: { name: "look_up_venue_booking", effect: "read", reads: ["event_ref"], input: obj({ code: str("The booking code.", 20) }, ["code"]), description: "Look up a simulated venue booking by its code." },
  cancel_venue_booking: { name: "cancel_venue_booking", effect: "irreversible", reads: ["event_ref"], input: obj({ code: str("The booking code.", 20) }, ["code"]), description: "Cancel a simulated venue booking and free the date." },
};
