import type { AnswerKind, Answers } from "./checkup.ts";
import { isDay, minutesOf } from "./details.ts";
import type { WeddingProfile } from "./seed.ts";
import { clock, type Guest, type Menu } from "./types.ts";

/**
 * Changes a business announces. This small feed format is our own extension, not part of the
 * competition's specification: a version number, and typed facts. Free text is never read.
 */
export type VendorChange =
  | { kind: "hours"; date: string; closes: number; music_ends: number }
  | { kind: "menu"; item: Menu; available: boolean; from: string | null }
  /** Seen from outside: a site without a feed published a different network. */
  | { kind: "site" };
export interface FeedEntry { version: number; at: string; for: string | null; change: VendorChange }
const MAINS: Menu[] = ["beef", "trout", "garden", "children"];

/** Reads one announced change. Anything we do not understand exactly is ignored, not guessed. */
export function readEntry(v: any): FeedEntry | null {
  if (!v || typeof v !== "object" || !Number.isSafeInteger(v.version) || v.version < 1 || typeof v.at !== "string" || Number.isNaN(Date.parse(v.at)) || (v.for !== undefined && !/^[0-9a-f]{64}$/.test(String(v.for)))) return null;
  const head = { version: v.version, at: new Date(v.at).toISOString(), for: v.for === undefined ? null : String(v.for) };
  try {
    if (v.kind === "hours" && isDay(v.date)) { const closes = minutesOf(v.closes), music_ends = minutesOf(v.music_ends); return music_ends <= closes && closes >= 12 * 60 ? { ...head, change: { kind: "hours", date: v.date, closes, music_ends } } : null; }
    if (v.kind === "menu" && MAINS.includes(v.item) && typeof v.available === "boolean" && (v.from === undefined || isDay(v.from))) return { ...head, change: { kind: "menu", item: v.item, available: v.available, from: v.from ?? null } };
  } catch { /* a time that is not a time */ }
  return null;
}
/** Two changes about the same subject replace each other. */
export const subjectOf = (c: VendorChange) => (c.kind === "hours" ? `hours:${c.date}` : c.kind === "menu" ? `menu:${c.item}` : "site");

export interface Affected { about: AnswerKind | "day"; who: string; was: string; now: string; agreed: "booked" | "quote" | null }
export type Proposal = { kind: "day"; endsAt: number; schedule: WeddingProfile["schedule"] } | { kind: "menu"; item: Menu; options: Array<{ to: Menu; moves: Array<{ menu: Menu; guests: number }> }> } | { kind: "back"; item: Menu };
export interface Assessment { title: string; affected: Affected[]; unaffected: string[]; proposal: Proposal | null; note: string }
export interface Context { vendor: { key: string; name: string }; names: Partial<Record<AnswerKind, string>>; profile: WeddingProfile; answers: Answers; guests: Pick<Guest, "status" | "menu" | "diet">[] }

const DANCING = 120;
/**
 * Fits the day into shorter hours. The last part keeps two hours before the music stops, and a
 * part before it gives up at most a third of its time. The ceremony and everything before never move.
 */
export function fitDay(p: WeddingProfile, closes: number, music: number): { endsAt: number; schedule: WeddingProfile["schedule"] } | null {
  const s = p.schedule.map((x) => ({ ...x })), was = p.schedule, last = s.length - 1;
  const endsAt = Math.min(p.endsAt, closes);
  if (last >= 0) {
    const need = Math.min(DANCING, Math.max(30, p.endsAt - was[last]!.at));
    let latest = Math.min(endsAt, music) - need;
    for (let i = last; i >= 0 && s[i]!.at > latest; i--) {
      if (was[i]!.at <= p.ceremonyAt) return null;
      s[i]!.at = Math.floor(latest / 5) * 5;
      if (i > 0) latest = s[i]!.at - Math.max(30, Math.ceil(((was[i]!.at - was[i - 1]!.at) * 2) / 3));
    }
  }
  return endsAt > p.ceremonyAt ? { endsAt, schedule: s } : null;
}
export const dinnerAt = (p: WeddingProfile) => p.schedule.find((x) => /\b(dinner|meal|supper|lunch|breakfast|feast)\b/i.test(x.what))?.at ?? null;

const PLANT: Array<Guest["diet"]> = ["vegetarian", "vegan"];
/** What a change means for one wedding, from its own records. Null means it does not matter to them. */
export function assess(c: VendorChange, x: Context): Assessment | null {
  const { profile: p, answers: a } = x, name = (k: AnswerKind) => x.names[k] ?? k;
  if (c.kind === "site") return { title: `${x.vendor.name} changed what its assistant can do`, affected: [], unaffected: [], proposal: null, note: "Nothing was agreed through it that we track. Look again before you rely on an earlier answer." };

  if (c.kind === "hours") {
    if (x.vendor.key !== "venue" || c.date !== p.date || !a.venue) return null;
    const last = p.schedule.at(-1), agreedLater = a.venue.quote.ends > c.closes;
    if (!agreedLater && p.endsAt <= c.closes && (!last || last.at + 30 <= c.music_ends)) return null;
    const fit = fitDay(p, c.closes, c.music_ends), next = fit ? { ...p, ...fit } : null, end = fit?.endsAt ?? c.closes;
    const affected: Affected[] = [], fine: string[] = [];
    if (p.endsAt !== end) affected.push({ about: "day", who: "Your day", was: `ends ${clock(p.endsAt)}`, now: `ends ${clock(end)}`, agreed: null });
    for (const [i, s] of (next?.schedule ?? []).entries()) if (s.at !== p.schedule[i]!.at) affected.push({ about: "day", who: s.what, was: clock(p.schedule[i]!.at), now: clock(s.at), agreed: null });
    affected.push({ about: "venue", who: name("venue"), was: `${a.venue.status === "booked" ? "booked" : "quoted"} until ${clock(a.venue.quote.ends)}`, now: `closes ${clock(c.closes)}`, agreed: a.venue.status });
    const home = (a.coach?.request as { leave_at?: number } | undefined)?.leave_at;
    if (a.coach && home !== undefined && home !== end) affected.push({ about: "travel", who: name("travel"), was: `takes guests home at ${clock(home)}`, now: `needed at ${clock(end)}`, agreed: a.coach.status }); else if (a.coach) fine.push(name("travel"));
    if (a.photography && a.photography.quote.until > end) affected.push({ about: "photography", who: name("photography"), was: `there until ${clock(a.photography.quote.until)}`, now: `must leave by ${clock(end)}`, agreed: a.photography.status }); else if (a.photography) fine.push(name("photography"));
    const ate = (a.meals?.request as { serve_at?: number } | undefined)?.serve_at ?? dinnerAt(p), eat = next && dinnerAt(next);
    if (a.meals && ate !== null && eat !== null && ate !== eat) affected.push({ about: "meals", who: name("meals"), was: `serves at ${clock(ate)}`, now: `needed at ${clock(eat)}`, agreed: a.meals.status }); else if (a.meals) fine.push(name("meals"));
    if (a.stay) fine.push(name("rooms"));
    return { title: `${x.vendor.name} now closes at ${clock(c.closes)} on your day`, affected, unaffected: fine, proposal: fit && { kind: "day", ...fit },
      note: fit ? "Approving changes only your own plan. No business is told or rebooked until you ask each one." : "Your day does not fit into these hours without moving the ceremony, so we suggest nothing. Speak to the house, or change the times yourself." };
  }

  if (x.vendor.key !== "caterer" || (c.from && c.from > p.date)) return null;
  if (c.available) return p.menusGone.includes(c.item) ? { title: `${x.vendor.name} serves the ${c.item} main again`, affected: [], unaffected: [], proposal: { kind: "back", item: c.item }, note: "Approving lets guests choose it again. Nobody's choice changes." } : null;
  const eating = x.guests.filter((g) => g.status === "yes" && g.menu === c.item);
  if (!eating.length) return null;
  const plant = eating.filter((g) => PLANT.includes(g.diet)).length;
  const options = MAINS.filter((m) => m !== c.item && m !== "children").map((to) => ({ to, moves: to === "garden" || !plant ? [{ menu: to, guests: eating.length }] : [{ menu: to, guests: eating.length - plant }, { menu: "garden" as Menu, guests: plant }].filter((m) => m.guests) })).filter((o) => c.item !== "garden" || !plant);
  return { title: `${x.vendor.name} no longer serves the ${c.item} main`, unaffected: [], proposal: options.length ? { kind: "menu", item: c.item, options } : null,
    affected: [{ about: "meals", who: name("meals"), was: `${eating.length} guests chose ${c.item}`, now: "needs another choice", agreed: a.meals?.status ?? null }],
    note: options.length ? "Approving changes these guests' choice here, and they can still change it. The caterer is not told until you ask for a new quote." : "Some of these guests eat no meat or fish and nothing else on this menu suits them. Speak to the caterer." };
}
