import type { CoachQuote } from "./coach.ts";
import { same, type StoredQuote } from "./logistics.ts";
import type { PhotoQuote } from "./photography.ts";
import type { WeddingProfile } from "./seed.ts";
import type { StayQuote } from "./stay.ts";
import { clock, type EventRequest, type MealTotals, type RoomRequest, type TravelRequest } from "./types.ts";
import type { VenueQuote } from "./venue.ts";

export type AnswerKind = "venue" | "photography" | "meals" | "rooms" | "travel";
export const KIND_NAMES: Record<AnswerKind, string> = { venue: "Venue", photography: "Photography", meals: "Dinner", rooms: "Rooms", travel: "Coaches" };
export interface Answers { stay: StoredQuote<StayQuote> | null; coach: StoredQuote<CoachQuote> | null; meals: StoredQuote<any> | null; venue: StoredQuote<VenueQuote> | null; photography: StoredQuote<PhotoQuote> | null }
export interface Current { event: EventRequest; meals: MealTotals & { serve_at?: number }; rooms: RoomRequest; travel: TravelRequest }

/** Something agreed earlier that no longer fits what is true now. */
export interface Conflict { about: AnswerKind; id: string; status: "quote" | "booked"; what: string; kind: "changed" | "expired" | "clash" }

/** Compares each saved answer with today's facts, and with each other. No model is involved. */
export function checkup(profile: WeddingProfile, a: Answers, now: Current, at: Date): Conflict[] {
  const out: Conflict[] = [];
  const add = (about: AnswerKind, q: StoredQuote<unknown>, kind: Conflict["kind"], what: string) => out.push({ about, id: q.id, status: q.status, kind, what });
  const each: Array<[AnswerKind, StoredQuote<unknown> | null, unknown, string]> = [
    ["venue", a.venue, now.event, "date, hours or guest count"], ["photography", a.photography, now.event, "date, hours or guest count"],
    ["meals", a.meals && { ...a.meals, request: mealsOnly(a.meals.request) }, mealsOnly((a.meals?.request as any)?.serve_at === undefined ? { ...now.meals, serve_at: undefined } : now.meals), "date, meal counts or serving time"],
    ["rooms", a.stay, now.rooms, "rooms needed or date"], ["travel", a.coach, now.travel, "pick-ups or times needed"],
  ];
  for (const [about, q, want, what] of each) {
    if (!q) continue;
    if (q.status === "quote" && new Date(q.validUntil) <= at) add(about, q, "expired", "The quote has expired.");
    else if (!same(q.request, want)) add(about, q, "changed", `The ${what} changed after this was ${q.status === "booked" ? "booked" : "quoted"}.`);
  }
  const house = a.venue?.quote.hours;
  if (a.venue && house) {
    if (profile.endsAt > house.closes) add("venue", a.venue, "clash", `Your day ends at ${clock(profile.endsAt)}, but the house closes at ${clock(house.closes)}.`);
    const late = profile.schedule.filter((s) => s.at >= house.closes);
    if (late.length) add("venue", a.venue, "clash", `${late.map((s) => s.what).join(" and ")} would start after the house closes.`);
  }
  if (a.photography) {
    const missed = profile.schedule.filter((s) => s.at >= a.photography!.quote.until && s.at < profile.endsAt);
    if (missed.length) add("photography", a.photography, "clash", `The photographers leave at ${clock(a.photography.quote.until)}, before ${missed.map((s) => s.what.toLowerCase()).join(" and ")}.`);
  }
  return out;
}

const mealsOnly = (m: any) => ({ date: m?.date, confirmed_meals: m?.confirmed_meals, by_menu: m?.by_menu, ...(m?.serve_at === undefined ? {} : { serve_at: m.serve_at }) });
