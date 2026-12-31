import type { WeddingProfile } from "./seed.ts";
import { clock, longDate, money } from "./types.ts";

/** The details a couple can change. Each says how to check a value and how to show it. */
type Key = Exclude<keyof WeddingProfile, never>;
const text = (max: number, min = 1) => (v: unknown) => {
  const s = String(v ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  if (s.length < min || s.length > max) throw new Error(`Use ${min} to ${max} characters.`);
  return s;
};
const name = (v: unknown) => { const s = text(24)(v); if (!/^[\p{L}][\p{L}' -]*$/u.test(s)) throw new Error("Use a first name."); return s; };
export const minutesOf = (v: unknown, max = 1440) => {
  if (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max) return v as number;
  const m = /^([01]?\d|2[0-4]):([0-5]\d)$/.exec(String(v ?? ""));
  const n = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  if (!(n >= 0 && n <= max)) throw new Error("Give the time as HH:MM.");
  return n;
};
export const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
const whole = (max: number) => (v: unknown) => { const n = Number(v); if (!Number.isSafeInteger(n) || n < 0 || n > max) throw new Error(`Give a whole number up to ${max}.`); return n; };

export const DETAILS: { [K in Key]: { label: string; parse: (v: unknown) => WeddingProfile[K]; show: (v: WeddingProfile[K]) => string } } = {
  partnerA: { label: "First partner", parse: name, show: String },
  partnerB: { label: "Second partner", parse: name, show: String },
  date: {
    label: "Date", show: longDate,
    parse: (v) => { const d = String(v ?? ""); if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)) || new Date(d).toISOString().slice(0, 10) !== d || d < "2027-01-01" || d > "2035-12-31") throw new Error("Give a real date from 2027 on."); return d; },
  },
  venue: { label: "Venue", parse: text(80), show: String },
  place: { label: "Place", parse: text(80), show: String },
  address: { label: "Venue address", parse: text(120, 0), show: (v) => v || "not given" },
  dressCode: { label: "Dress code", parse: text(80, 0), show: (v) => v || "not given" },
  ceremonyAt: { label: "Ceremony", parse: (v) => minutesOf(v), show: clock },
  arriveBy: { label: "Guests arrive by", parse: (v) => minutesOf(v), show: clock },
  endsAt: { label: "The day ends", parse: (v) => minutesOf(v), show: clock },
  style: { label: "Look", show: String, parse: (v) => { if (!["dusk", "meadow", "ink"].includes(String(v))) throw new Error("Choose a look from the list."); return v as WeddingProfile["style"]; } },
  travelBudget: { label: "Limit for guest rooms and travel", parse: whole(10_000_000), show: money },
  menuExtras: { label: "Menu extras", show: (v) => v.join(", ").replaceAll("_", " ") || "none", parse: (v) => { if (!Array.isArray(v) || v.length > 6 || v.some((x) => !/^[a-z_]{2,40}$/.test(String(x)))) throw new Error("Choose extras from the menu."); return [...new Set(v.map(String))]; } },
  menusGone: { label: "Mains no longer served", show: (v) => v.join(", ") || "none", parse: (v) => { if (!Array.isArray(v) || v.length > 4 || v.some((x) => !["beef", "trout", "garden", "children"].includes(String(x)))) throw new Error("Choose from the list."); return [...new Set(v as WeddingProfile["menusGone"])]; } },
  story: { label: "Your story", show: (v) => v.join(" "), parse: (v) => { if (!Array.isArray(v) || v.length > 6) throw new Error("Use up to six paragraphs."); return v.map((s) => text(400, 0)(s)).filter(Boolean); } },
  schedule: {
    label: "The day", show: (v) => v.map((s) => `${clock(s.at)} ${s.what}`).join(", "),
    parse: (v) => {
      if (!Array.isArray(v) || !v.length || v.length > 14) throw new Error("Give one to fourteen moments.");
      return v.map((s: any) => ({ at: minutesOf(s?.at), what: text(60)(s?.what), where: text(60)(s?.where) })).sort((a, b) => a.at - b.at);
    },
  },
};
export const isDetail = (k: string): k is Key => Object.hasOwn(DETAILS, k);

/** Checks that involve more than one detail. */
export function timesFit(p: WeddingProfile): string | null {
  if (p.arriveBy > p.ceremonyAt) return "Guests would arrive after the ceremony starts.";
  if (p.ceremonyAt >= p.endsAt) return "The day would end before the ceremony.";
  return null;
}
