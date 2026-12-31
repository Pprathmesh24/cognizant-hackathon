import type { WeddingProfile } from "./seed.ts";
import { clock, longDate } from "./types.ts";

/**
 * Everyday questions answered from the couple's own details, with no model. A question counts only when
 * every word in it is understood. One unknown word, as in "can we change the date", and the assistant gets it.
 */
export type Topic = "date" | "arrive" | "ceremony" | "ends" | "venue" | "dress" | "schedule" | "moment";
export interface Asked { topics: Topic[]; moment?: string }

const set = (s: string) => new Set(s.split(" "));
const SMALL = set("a an the is are be on at of for to in and or do does will should would i we us our your their this there wedding day big please hi hello hey exactly held happen go get take place start starts begin begins starting guest guests everyone people actually");
const ASKING = set("what when where which time"), PLACE = set("venue address location"), DRESS = set("dress wear wearing attire outfit code"), PLAN = set("schedule timetable programme program itinerary happens happening"), ENDS = set("end ends finish finishes over"), COMING = set("arrive arriving arrival");
/** Words for one part of the day, and the word to look for in the couple's own plan. */
const MOMENTS: Record<string, string> = { ceremony: "ceremony", vows: "ceremony", reception: "reception", dinner: "dinner", meal: "dinner", speeches: "speeches", drinks: "drinks", dancing: "dancing", photographs: "photograph", photos: "photograph", cake: "cake" };

export function understand(question: string, first = true): Asked | null {
  const text = question.toLowerCase().replace(/[’']s\b/g, " is").replace(/\b(can|could) you (please )?tell (me|us)\b/g, " ").replace(/\bdo you know\b/g, " ").replace(/\bget married\b|\bgetting married\b/g, " wedding ");
  if (question.length > 120 || /[^a-z\s?.,!-]/.test(text)) return null;
  const words = text.split(/[^a-z]+/).filter(Boolean), has = (s: Set<string>) => words.some((w) => s.has(w)), topics: Topic[] = [];
  // "It" is safe only as an opening question. Later it may mean something the assistant just said.
  const known = (w: string) => SMALL.has(w) || ASKING.has(w) || w === "date" || (w === "it" && first) || [PLACE, DRESS, PLAN, ENDS, COMING].some((s) => s.has(w)) || Object.hasOwn(MOMENTS, w);
  if (!words.length || words.length > 18 || !words.every(known)) return null;
  const when = words.includes("when") || words.includes("time"), where = words.includes("where"), moments = [...new Set(words.filter((w) => Object.hasOwn(MOMENTS, w)).map((w) => MOMENTS[w]!))];
  if (!has(ASKING) && !words.every((w) => SMALL.has(w) || w === "date" || PLACE.has(w) || DRESS.has(w) || PLAN.has(w))) return null;
  if (moments.length > 1 || (moments.length && has(ENDS))) return null;
  if (words.includes("date") || /\b(what|which) day\b/.test(text)) topics.push("date");
  if (has(COMING)) { if (!when || where) return null; topics.push("arrive"); }
  if (moments.length) { if (!when && !where) return null; topics.push(moments[0] === "ceremony" ? "ceremony" : "moment"); }
  if (has(ENDS)) { if (!when) return null; topics.push("ends"); }
  if (has(DRESS)) { if (when || where || (words.includes("code") && !words.includes("dress"))) return null; topics.push("dress"); }
  if (has(PLAN)) topics.push("schedule");
  if (has(PLACE) || (where && !topics.length)) topics.push("venue");
  // Only "when is the wedding" is left.
  if (!topics.length && when && (words.includes("wedding") || words.includes("it"))) topics.push(...(words.includes("when") ? ["date" as const] : []), ...(words.includes("time") || words.some((w) => /^(start|begin)/.test(w)) ? ["arrive" as const, "ceremony" as const] : []));
  if (words.includes("time") && words.includes("it") && !words.some((w) => /^(start|begin|end|finish|over)/.test(w))) return null; // "What time is it?"
  return topics.length ? { topics: [...new Set(topics)], ...(topics.includes("moment") ? { moment: moments[0] } : {}) } : null;
}

export const TOPICS: readonly Topic[] = ["date", "arrive", "ceremony", "ends", "venue", "dress", "schedule", "moment"];
/** Built from the details as they are now. Null when they do not say, so the assistant can try. */
export function answerFrom(p: WeddingProfile, { topics, moment }: Asked): string | null {
  const say: Record<Topic, () => string | null> = {
    date: () => `The wedding is on ${longDate(p.date)}.`,
    arrive: () => `Please arrive by ${clock(p.arriveBy)}.`,
    ceremony: () => { const s = p.schedule.find((x) => x.at === p.ceremonyAt); return `The ceremony starts at ${clock(p.ceremonyAt)}${s ? `. Where: ${s.where}` : ""}.`; },
    ends: () => `The day ends at ${clock(p.endsAt)}.`,
    venue: () => `${p.venue}, ${p.address || p.place}.`,
    dress: () => (p.dressCode ? `Dress code: ${p.dressCode.replace(/\.$/, "")}.` : "The couple have not given a dress code."),
    schedule: () => p.schedule.map((s) => `${clock(s.at)} ${s.what}, ${s.where}`).join("; ") + ".",
    moment: () => {
      const found = p.schedule.filter((s) => moment && s.what.toLowerCase().includes(moment)); if (found.length) return found.map((s) => `${s.what}: ${clock(s.at)}, ${s.where}.`).join(" ");
      if (moment !== "reception") return null; const after = p.schedule.filter((s) => s.at > p.ceremonyAt);
      return after.length ? `The plan does not call anything a reception. After the ceremony: ${after.map((s) => `${clock(s.at)} ${s.what}, ${s.where}`).join("; ")}.` : null;
    },
  };
  const parts = topics.map((t) => say[t]()); return parts.length && parts.every(Boolean) ? parts.join(" ") : null;
}
