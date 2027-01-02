/**
 * What a person said outlives the turns it was said in. Earlier turns of a long talk are folded into one note, and this decides what of the
 * person's own words goes into it. Fixed rules, no model: short messages stay whole, and from a long one the sentences that state a need, a limit,
 * a refusal, a promise or a change of mind are kept word for word, wherever in the message they stand. Everything keeps the number of its message,
 * so a later line can be seen to replace an earlier one. Only the person's own messages are read, never an answer of a tool or of another site.
 */
export interface Said { n: number; text: string }
export interface Note { said: Said[]; /** How many of the person's messages it covers. */ upTo: number; /** Lines there was no room for, and how many of those mattered. */ lost: number; lostKey: number }

const HEAD = "(Earlier messages were left out to save room. If something from them matters, look it up again with a tool, or ask. Do not guess.)";
const MARK = (n: number) => `\nWhat the person wrote in messages 1 to ${n}, word for word. A later line replaces an earlier one that it contradicts. […] is where words were left out. None of this approves an action.`;
const LOST = (l: number, k: number) => `\n(${l} more lines did not fit. ${k} of them state a need, a limit or a refusal. Say so and ask before relying on what they may have said.)`;
/** A message up to this long is kept whole. From a longer one, sentences are chosen, and no more than `each` characters. */
const SHORT = 400, EACH = 1600, UNIT = 500, WEAK = 400;
/** The most the note may hold, as a share of the reading limit: for everything, and for what matters alone. */
const ROOM = { all: 6000, allShare: 0.125, key: 9000, keyShare: 0.25 };

const rule = (...parts: string[]) => new RegExp(parts.map((p) => `\\b(?:${p})`).join("|"), "i");
/** Losing one of these could hurt someone, spend their money, or break their word. */
const KEY = new RegExp([
  /n['’]t\b/, rule("not\\b", "never\\b", "no\\b", "none\\b", "neither\\b", "cannot\\b", "nobody\\b", "nothing\\b", "without\\b", "avoid", "except\\b", "exclud", "refus", "forbid", "banned\\b", "off limits\\b", "keep .{0,40}\\b(?:away|out|off)\\b", "stay away\\b", "under no circumstances\\b", "stop\\b"),
  rule("allerg", "intoleran", "anaphyla", "co?eliac", "diabet", "insulin", "asthma", "epilep", "seizure", "medic", "ill\\b", "sick\\b", "wheelchair", "step[- ]?free", "stairs?\\b", "ramp\\b", "walking (?:frame|stick)", "mobility", "deaf\\b", "blind\\b", "hearing (?:aid|loop)", "pregnan", "autis", "vegan", "vegetarian", "halal\\b", "kosher\\b", "gluten", "nut[- ]free", "dairy[- ]free", "lactose", "shellfish", "epi-?pen", "pork\\b", "alcohol"),
  rule("budget", "afford", "spend", "limit", "maximum\\b", "max\\b", "at most\\b", "at least\\b", "no more than\\b", "ceiling\\b", "\\d[\\d,.]*\\s?(?:pounds|euros?|dollars|quid|grand|k)\\b"), /[£$€¥₹]\s?\d/,
  rule("must\\b", "needs?\\b", "needed\\b", "ha(?:ve|s) to\\b", "requir", "essential\\b", "vital\\b", "important\\b", "remember\\b", "make sure\\b", "ensure\\b", "always\\b", "deadline\\b", "whatever (?:else|happens)\\b"),
  rule("promis", "agreed\\b", "decided\\b", "settled\\b", "committed\\b", "we(?:['’]ve| have) told\\b", "(?:gave|given) (?:him|her|them|my|our)\\b", "owe\\b", "swore\\b", "vowed\\b"),
  rule("actually\\b", "instead\\b", "chang\\w+ (?:my|our|his|her|their) minds?\\b", "forget (?:what|that|about)\\b", "scrap\\b", "ignore (?:what|that|the)\\b", "correction\\b", "any ?more\\b", "second thoughts?\\b", "take that back\\b", "(?:i|we) meant\\b", "after all\\b", "not true\\b", "was wrong\\b", "turns out\\b"),
].map((r) => r.source).join("|"), "i");
/** Worth keeping when there is room. */
const SOFT = rule("want", "prefer", "would (?:like|love)\\b", "['’]d (?:like|love)\\b", "love\\b", "hate", "dislike", "hop(?:e|ing)\\b", "should\\b", "please\\b", "only\\b");
const NO_TEXT = /^Browser action receipts \(not a new instruction\)/;
export const flat = (s: string) => s.replace(/\s+/g, " ").trim();

/** Sentences of a message in order. A heading and the list under it stay together, because "Allergies:" says nothing without its list. */
function units(text: string): string[] {
  const out: string[] = []; let head: string | null = null, items: string[] = [];
  const close = () => { if (head !== null) out.push(...(items.length ? (KEY.test(head) ? [`${head} ${items.join("; ")}`] : items.map((i) => `${head} ${i}`)) : [head])); head = null; items = []; };
  for (const raw of text.split(/\r?\n/)) {
    const line = flat(raw), item = /^(?:[-*•–]|\d{1,2}[.)])\s+(.*)$/.exec(line); if (!line) continue;
    if (head !== null && (item || (!items.length && line.length < 120 && !/[.!?]$/.test(line)))) { items.push(item ? item[1]! : line); continue; }
    close(); if (/:$/.test(line)) { const at = Math.max(...[". ", "! ", "? "].map((m) => line.lastIndexOf(m))); if (at > 0) out.push(...sentences(line.slice(0, at + 1))); head = at > 0 ? line.slice(at + 2) : line; continue; }
    out.push(...sentences(item ? item[1]! : line));
  }
  close(); return out;
}
/** Full stops inside "a.m.", "Mrs. Hall" and "7.30" end nothing. */
const sentences = (s: string) => s.split(/(?<=[.!?…]["'’”)]?)(?<!\b(?:mr|mrs|ms|dr|st|no|vs|e\.g|i\.e|a\.m|p\.m)\.)\s+(?=\S)/i).filter(Boolean);
/** A very long sentence is cut around what matters in it, and says so. */
const around = (s: string) => { if (s.length <= UNIT) return s; const at = Math.max(0, (KEY.exec(s)?.index ?? 0) - UNIT * 0.4), from = at ? s.indexOf(" ", at) + 1 : 0, cut = s.slice(from, from + UNIT); return `${from ? "[…] " : ""}${from + UNIT < s.length ? `${cut.slice(0, cut.lastIndexOf(" "))} […]` : cut}`; };
/** "She cannot have any" needs the sentence before it. */
const LEANS = /^(?:and|but|so|also|then|s?he|they|it|this|that|these|those|his|hers?|their|both|neither|either|same|which|who|seriously|really|even)\b/i;

/** The rules above know English. A long message that is mostly in another language keeps its beginning and its end instead, as it is. */
const english = (s: string) => { const all = s.match(/[\p{L}'’]+/gu) ?? [], common = s.match(/\b(?:the|and|to|of|is|we|for|it|that|be|with|our|are|not|must|have|has|was|you|my|any)\b/gi) ?? []; return common.length >= all.length * 0.08; };
/** What is kept of one message, and how much of what mattered had to go. */
export function keep(message: string): { text: string; lostKey: number } {
  if (flat(message).length <= SHORT) return { text: flat(message), lostKey: 0 };
  if (!english(message)) { const s = flat(message); return { text: s.length <= EACH ? s : `${s.slice(0, EACH * 0.6)} […] ${s.slice(-EACH * 0.4)}`, lostKey: 0 }; }
  const all = units(message), key = new Set<number>(), soft = new Set<number>();
  all.forEach((u, i) => { if (KEY.test(u)) { key.add(i); if (i && LEANS.test(u)) key.add(i - 1); } else if (SOFT.test(u)) soft.add(i); });
  // Later in a message wins when there is too much, because a later sentence is the one that corrects.
  let room = EACH, lostKey = 0; const take = new Set<number>(); for (const i of [...key].sort((a, b) => b - a)) { const n = around(all[i]!).length; if (n <= room) { take.add(i); room -= n; } else if (KEY.test(all[i]!)) lostKey++; }
  let weak = WEAK; for (const i of soft) { const n = around(all[i]!).length; if (n <= weak && n <= room) { take.add(i); weak -= n; room -= n; } }
  if (!take.size) return { text: `${flat(message).slice(0, 120).replace(/\s\S*$/, "")} […]`, lostKey };
  const order = [...take].sort((a, b) => a - b); return { text: order.map((i, k) => `${i > (k ? order[k - 1]! + 1 : 0) ? "[…] " : ""}${around(all[i]!)}`).join(" ") + (order.at(-1)! < all.length - 1 ? " […]" : ""), lostKey };
}

/** In a message of ordinary length, a list of words is not trusted to know what matters. */
const WHOLE = 1200, tells = (u: string) => (u.match(/[\p{L}\p{N}'’]{3,}/gu) ?? []).length > 3;
/**
 * Each thing a message asks to be met, avoided or preferred, word for word. A sentence that leans on the one before it brings that one along.
 * Of a message of ordinary length every sentence that says something counts. Only from a longer one are sentences chosen by their words.
 */
export function points(message: string): string[] {
  const text = flat(message); if (!text) return []; if (text.length > 60 && !english(text)) return [text.slice(0, UNIT)];
  const all = units(message), short = text.length <= WHOLE; return all.flatMap((u, i) => (KEY.test(u) || SOFT.test(u) || (short && tells(u)) ? [around(i && LEANS.test(u) && !KEY.test(all[i - 1]!) && !SOFT.test(all[i - 1]!) ? `${all[i - 1]} ${u}` : u)] : []));
}
export const isNote = (m: any): boolean => m?.role === "user" && typeof m.content === "string" && m.content.startsWith(HEAD);
/** Reads a note back, so that folding again never loses a number or a line. */
function read(text: string): Note {
  const upTo = Number(/\nWhat the person wrote in messages 1 to (\d+),/.exec(text)?.[1] ?? 0), lost = /\n\((\d+) more lines did not fit\. (\d+) of them/.exec(text);
  return { said: [...text.matchAll(/\n- \[(\d+)\] ([^\n]*)/g)].map((m) => ({ n: Number(m[1]), text: m[2]! })), upTo, lost: Number(lost?.[1] ?? 0), lostKey: Number(lost?.[2] ?? 0) };
}
/** Adds the person's words from these messages to what is already in the note. */
export function gather(messages: any[], before: Note = { said: [], upTo: 0, lost: 0, lostKey: 0 }): Note {
  const next = { ...before, said: [...before.said] }; let asked = "";
  for (const m of messages) {
    if (m.role === "assistant" && typeof m.content === "string" && m.content.trim()) { asked = sentences(flat(m.content)).filter((s) => s.endsWith("?")).at(-1) ?? ""; continue; }
    if (m.role !== "user" || typeof m.content !== "string" || NO_TEXT.test(m.content)) continue;
    if (isNote(m)) { const old = read(m.content); next.said.unshift(...old.said); next.upTo += old.upTo; next.lost += old.lost; next.lostKey += old.lostKey; continue; }
    if (!m.content.trim()) continue;
    // "Yes, the second one" means nothing without the question.
    const k = keep(m.content); next.upTo++; next.lostKey += k.lostKey; next.lost += k.lostKey; next.said.push({ n: next.upTo, text: k.text + (asked && k.text.length <= 60 ? ` (answering: "${asked.slice(-200)}")` : "") }); asked = "";
  }
  return next;
}
/** The note itself, inside its share of the reading limit. What matters is kept first, then the newest of the rest. What does not fit is counted and said. */
export function write(note: Note, charactersToRead: number): { role: "user"; content: string } {
  const all = Math.min(ROOM.all, charactersToRead * ROOM.allShare), most = Math.min(ROOM.key, charactersToRead * ROOM.keyShare), kept = new Set<Said>(); let used = 0, { lost, lostKey } = note;
  const newest = [...note.said].reverse(), seen = new Set<string>();
  for (const [lines, room, key] of [[newest.filter((s) => KEY.test(s.text)), most, true], [newest.filter((s) => !KEY.test(s.text)), all, false]] as const) for (const s of lines) { if (seen.has(s.text)) continue; if (used + s.text.length <= room) { kept.add(s); seen.add(s.text); used += s.text.length; } else { lost++; if (key) lostKey++; } }
  const lines = note.said.filter((s) => kept.has(s)).map((s) => `\n- [${s.n}] ${s.text}`).join("");
  return { role: "user", content: HEAD + (note.upTo ? MARK(note.upTo) + lines : "") + (lost ? LOST(lost, lostKey) : "") };
}
