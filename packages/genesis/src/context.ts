import { estimateTokens } from "./budget.ts";
import { withoutThoughts } from "./providers.ts";

/**
 * Fits one model call into its reading limit. While a call fits, nothing is changed, so a provider can go on reusing
 * what it has kept. When it does not, room is made in a fixed order, from what matters least:
 *   1. an answer that a later call repeated word for word
 *   2. long lists and long texts inside older tool answers, and only then in newer ones
 *   3. whole earlier turns, oldest first, with a note that they are gone and what the person wrote in them, when it was short
 *   4. tools that have nothing to do with the request, but only when the tools themselves take most of the room
 * Never touched: the instructions, what the person just asked, whether an answer was a yes or a refusal and why, and
 * every number, price, time, code and permission that is not deep inside a long list. Conversation is not where facts live. They are in the site's
 * records, so what is left out can be looked up again. Fixed rules only; no model writes a summary.
 */
export interface Fitted { messages: any[]; tools: any[]; before: number; after: number; steps: string[] }
const count = (v: unknown) => estimateTokens(v);
const OLD_TURNS = "(Earlier messages were left out to save room. If something from them matters, look it up again with a tool, or ask. Do not guess.)";
/** What a person asked for or forbade may be written nowhere else, so their short messages outlive the turns they were in. Long ones are mostly pasted text. */
const SAID = { each: 400, all: 3000 }, MARK = "\nWhat the person wrote in them, word for word:\n";
const gone = (said: string[]) => { const kept: string[] = []; let room = SAID.all; for (const s of [...said].reverse()) if (s.length <= SAID.each && s.length <= room) { kept.unshift(s); room -= s.length; } return OLD_TURNS + (kept.length ? MARK + kept.map((s) => `- ${s}`).join("\n") : ""); };
const isNote = (m: any) => m.role === "user" && typeof m.content === "string" && m.content.startsWith(OLD_TURNS);
const saidIn = (m: any): string[] => { const at = m.content.indexOf(MARK); return at < 0 ? [] : m.content.slice(at + MARK.length).split(/\n(?=- )/).map((l: string) => l.slice(2)); };
/**
 * Shortens a conversation between two messages, before it grows too long. The official runtime drops everything beyond its newest 24 messages
 * without a word, and one at a time, so a provider could no longer reuse what it had kept. This folds a good part at once, which then stays as it is for several turns.
 */
export function foldTurns(history: any[], limit: number, { most = 20, leave = 12 } = {}): any[] {
  if (history.length <= most && count(history) <= limit * 0.6) return history;
  let at = history.length, size = 0; for (let i = at - 1; i > 0 && history.length - i <= leave; i--) { size += count(history[i]); if (size > limit * 0.3) break; if (history[i].role === "user" && !isNote(history[i])) at = i; }
  const old = history.slice(0, at); return [{ role: "user", content: gone(old.filter((m) => m.role === "user" && typeof m.content === "string").flatMap((m) => (isNote(m) ? saidIn(m) : [m.content.trim()]))) }, ...history.slice(at)];
}
const SAME = "(The same answer came again later, below.)";
/** How much of a list and of a text is kept. Tried in order, so nothing is shortened more than it needs to be. */
const LEVELS: Array<[list: number, text: number]> = [[40, 2000], [20, 800], [8, 300], [3, 160]];

const cutText = (s: string, most: number) => (s.length <= most ? s : `${s.slice(0, Math.ceil(most * 0.7))} […${s.length - most} characters left out…] ${s.slice(-Math.floor(most * 0.3))}`);
/** Keys and single values all stay. A list says how long it really was, so a part of it is never taken for the whole. */
function shrink(v: any, [list, text]: [number, number], depth = 0): any {
  if (typeof v === "string") { if (depth < 4 && /^\s*[[{]/.test(v)) try { return JSON.stringify(shrink(JSON.parse(v), [list, text], depth + 1)); } catch { /* plain words */ } return cutText(v, text); }
  if (Array.isArray(v)) return v.length <= list ? v.map((x) => shrink(x, [list, text], depth)) : [...v.slice(0, list).map((x) => shrink(x, [list, text], depth)), `${v.length - list} more of ${v.length} are not shown here. Do not count or add up this list.`];
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== null && x !== "").map(([k, x]) => [k, /^(reason|error|why|note)$/.test(k) ? x : shrink(x, [list, text], depth)]));
  return v;
}
/** The answer as it first was. Shortening always starts from it, so "3 more of 90" stays true however often it happens. */
const FIRST = new WeakMap<object, any>();
const shorten = (m: any, level: [number, number]) => { const from = FIRST.get(m) ?? m, content = shrink(typeof from.content === "string" ? from.content : JSON.stringify(from.content), level); if (content.length >= String(m.content).length) return m; const next = { ...from, content }; FIRST.set(next, from); return next; };
const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);

/** The tools most likely to be needed: those already used, those that must be there, and those whose description shares words with the request. */
export function chooseTools(tools: any[], request: string, used: Set<string>, room: number): any[] {
  const want = [...words(request)], score = (t: any) => { const has = [...words(`${t.function.name.replaceAll("_", " ")} ${t.function.description ?? ""}`)]; return want.filter((w) => has.some((h) => h === w || (h.length > 4 && w.length > 4 && (h.startsWith(w) || w.startsWith(h))))).length; };
  const ranked = tools.map((t, i) => ({ t, i, s: used.has(t.function.name) ? Infinity : score(t) })).sort((a, b) => b.s - a.s || a.i - b.i), keep = new Set<number>(); let taken = 0;
  for (const r of ranked) { const size = count(r.t); if (r.s !== Infinity && taken + size > room) continue; taken += size; keep.add(r.i); }
  return tools.filter((_, i) => keep.has(i));
}

export function fitContext(given: { messages: any[]; tools?: any[] }, limit: number, { keep = [] as string[] } = {}): Fitted {
  let messages = given.messages, tools = given.tools ?? []; const before = count([messages, tools]), steps: string[] = [], size = () => count([messages, tools]), fits = () => size() <= limit;
  // A provider's notes that are tied to the exact conversation cannot be used once any of it has changed.
  const done = (): Fitted => { if (steps.length) messages = withoutThoughts(messages); return { messages, tools, before, after: size(), steps }; };
  if (fits()) return done();
  const from = () => messages.findLastIndex((m) => m.role === "user"), note = (s: string, next: any[]) => { if (count(next) < count(messages)) { messages = next; steps.push(s); } };

  const last = new Map<string, number>(); messages.forEach((m, i) => { if (m.role === "tool") last.set(`${m.name} ${m.content}`, i); });
  note("repeated answers", messages.map((m, i) => (m.role === "tool" && String(m.content).length > SAME.length && last.get(`${m.name} ${m.content}`) !== i ? { ...m, content: SAME } : m)));
  // A provider's own notes belong to the turn they were made in.
  note("notes from earlier turns", messages.map((m, i) => (i < from() && m.tool_calls?.some((t: any) => t.extra_content) ? { ...m, tool_calls: m.tool_calls.map(({ extra_content: _, ...t }: any) => t) } : m)));
  for (const level of LEVELS) { if (fits()) return done(); note(`earlier answers to ${level[0]}`, messages.map((m, i) => (m.role === "tool" && i < from() ? shorten(m, level) : m))); }
  // The newest answers are what the next step depends on, so they are shortened last, and no further than the third level.
  const newest = () => messages.findLastIndex((m) => m.role === "assistant");
  for (const level of LEVELS.slice(0, 3)) { if (fits()) return done(); note(`answers in this turn to ${level[0]}`, messages.map((m, i) => (m.role === "tool" && i > from() && i < newest() ? shorten(m, level) : m))); }
  const said = messages.filter(isNote).flatMap(saidIn);
  while (!fits()) {
    const start = messages.findIndex((m) => m.role !== "system" && !isNote(m)), next = messages.findIndex((m, i) => i > start && m.role === "user" && !isNote(m)); if (start < 0 || next < 0 || start >= from()) break;
    said.push(...messages.slice(start, next).filter((m) => m.role === "user" && typeof m.content === "string").map((m) => m.content.trim()));
    messages = [...messages.slice(0, start).filter((m) => !isNote(m)), { role: "user", content: gone(said) }, ...messages.slice(next)]; if (!steps.includes("earlier turns")) steps.push("earlier turns");
  }
  if (!fits() && count(tools) > limit / 2) {
    const used = new Set([...keep, ...messages.slice(from()).flatMap((m) => (m.tool_calls ?? []).map((t: any) => t.function.name))]), some = chooseTools(tools, String(messages[from()]?.content ?? ""), used, Math.max(limit / 2, limit - count(messages)));
    if (some.length < tools.length) { steps.push(`${some.length} of ${tools.length} tools`); tools = some; }
  }
  for (const level of LEVELS.slice(0, 3)) { if (fits()) return done(); note(`newest answers to ${level[0]}`, messages.map((m, i) => (m.role === "tool" && i > from() ? shorten(m, level) : m))); }
  return done();
}
