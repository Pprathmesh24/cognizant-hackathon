import { type Catalogue, clock, date, int, money, obj, pick, str } from "./types.ts";

/** Fox and Fern: two fictional photographers who sometimes work together. */
export type PackageId = "short" | "full" | "film";
export const PACKAGES: Array<{ id: PackageId; name: string; hours: number; price: number; includes: string }> = [
  { id: "short", name: "The ceremony", hours: 4, price: 98_000, includes: "One photographer, 200 edited pictures" },
  { id: "full", name: "The whole day", hours: 9, price: 178_000, includes: "One photographer, 450 edited pictures, an online gallery" },
  { id: "film", name: "Whole day with film", hours: 9, price: 268_000, includes: "One photographer, 450 pictures, and a six-minute film" },
];
const SECOND = 62_000, EXTRA_HOUR = 18_500, LATEST = 23 * 60;
/** Each photographer's other jobs. */
const DIARY: Record<string, string[]> = { Ines: ["2027-06-05", "2027-06-19", "2027-07-03"], Marlow: ["2027-06-19", "2027-06-26", "2027-07-10"] };
export const PHOTOGRAPHERS = Object.keys(DIARY);
export const freePhotographers = (day: string, booked = 0) => Math.max(0, PHOTOGRAPHERS.filter((p) => !DIARY[p]!.includes(day)).length - booked);

export const DELIVERY = {
  sneak_peek: "20 pictures within three days.", gallery: "The full gallery within six weeks.",
  rights: "You may print and share everything. We ask before using a picture ourselves.",
  meals: "We bring our own food unless you would like to feed us.", cancellation: "Free until 60 days before. After that, half is due.",
};

export interface PhotoNeed { date: string; guests: number; starts: number; ends: number; package?: PackageId }
export interface PhotoQuote { date: string; package: PackageId; name: string; photographers: number; from: number; until: number; extra_hours: number; price: number; total: number }

/** Above 150 guests one person cannot cover both the group pictures and the room. */
export function quotePhotography(need: PhotoNeed, booked = 0): { ok: true; quote: PhotoQuote } | { ok: false; reason: string } {
  const p = PACKAGES.find((x) => x.id === (need.package ?? "full"))!;
  const photographers = need.guests > 150 && p.id !== "short" ? 2 : 1;
  const free = freePhotographers(need.date, booked);
  if (free < photographers) return { ok: false, reason: free === 0 ? "Both of us are working elsewhere that day." : `${need.guests} guests need two photographers, and only one of us is free that day.` };
  if (need.ends <= need.starts) return { ok: false, reason: "The day must end after it starts." };
  const from = Math.max(6 * 60, need.starts - 60);
  const until = Math.min(need.ends, LATEST, from + 13 * 60);
  const extra = p.id === "short" ? 0 : Math.max(0, Math.ceil((until - from) / 60) - p.hours);
  const leaves = p.id === "short" ? from + p.hours * 60 : until;
  return { ok: true, quote: { date: need.date, package: p.id, name: p.name, photographers, from, until: leaves, extra_hours: extra, price: p.price, total: p.price + (photographers - 1) * SECOND + extra * EXTRA_HOUR } };
}
export const describePhotos = (q: PhotoQuote) => ({ date: q.date, package: q.name, photographers: q.photographers, there: `${clock(q.from)} to ${clock(q.until)}`, extra_hours: q.extra_hours, total: money(q.total) });

const reads = ["event_ref", "event_request"];
export const PHOTO_CAPABILITIES: Catalogue = {
  list_photo_packages: { name: "list_photo_packages", effect: "read", share: "public", input: obj(), description: "List the photography packages with hours, what is included and price." },
  check_photographers: { name: "check_photographers", effect: "read", share: "public", reads, input: obj({ date: date("The date, YYYY-MM-DD.") }, ["date"]), description: "Show how many photographers are free on a date." },
  quote_photography: {
    name: "quote_photography", effect: "read", share: "public", reads, writes: ["photo_receipt"], keepsRecord: true,
    input: obj({ date: date("The date, YYYY-MM-DD."), guests: int("How many guests.", 2, 600), starts: str("When guests arrive, HH:MM.", 5), ends: str("When the day ends, HH:MM.", 5), package: pick("Which package.", PACKAGES.map((p) => p.id)) }),
    description: "Price photography for a date and hours, with a second photographer when there are many guests, and save the quote for 14 days. Holds nothing. When the calling site attached its own event details, those are used and only the package is needed.",
  },
  get_photo_terms: { name: "get_photo_terms", effect: "read", share: "public", input: obj(), description: "Read delivery times, picture rights, meals and cancellation terms." },
  reserve_photographer: { name: "reserve_photographer", effect: "irreversible", share: "public", reads, writes: ["photo_receipt"], input: obj({ quote_id: str("The quote's id, such as FF-4F2K9Q.", 20) }, ["quote_id"]), description: "Reserve the photographers in a saved quote. A simulated booking. Fails if someone has been booked since." },
  look_up_photo_booking: { name: "look_up_photo_booking", effect: "read", reads: ["event_ref"], input: obj({ code: str("The booking code.", 20) }, ["code"]), description: "Look up a simulated photography booking by its code." },
  cancel_photo_booking: { name: "cancel_photo_booking", effect: "irreversible", reads: ["event_ref"], input: obj({ code: str("The booking code.", 20) }, ["code"]), description: "Cancel a simulated photography booking." },
};
