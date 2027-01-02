import { DECLINED, explainReceipt, type Ledger } from "./outcome.ts";
import { points, flat } from "./said.ts";

/**
 * What must not get lost when one assistant hands work to another.
 *
 * The official runtime carries one thing between assistants: the text in `request`. So the model fills in a short form (the request, its conditions,
 * what is not settled, when it is finished), and fixed code writes that form into `request` before the runtime sends it. No extra model call is made,
 * and any site that reads plain text can still be asked. Two rules differ by who is asked:
 *   - an assistant on the same site may see everything the person said, so a need, limit or refusal that the form leaves out is added word for word
 *   - another site gets only what the form says, which the person sees and agrees to first. What was left out is never sent. Our own assistant is told, so it cannot claim otherwise
 */
export const CONDITIONS = "conditions";
// Kept short, because every assistant that may be asked carries it in every call. The limits are kept in `texts` below.
const list = (description: string) => ({ type: "array", items: { type: "string" }, description });
/** The form for an assistant on the same site. It is part of the published network. */
export const handoverForm = () => ({
  type: "object",
  properties: {
    request: { type: "string", description: "What is wanted, with every detail." },
    [CONDITIONS]: list("All that it must meet, avoid or prefer, in the person's words."),
    unsettled: list("Contradictions, and what is not decided."),
    done_when: { type: "string", description: "What the answer must show." },
  },
  required: ["request", CONDITIONS],
});
/** The same for another site. The runtime offers a partner with `request` alone, so this is added on the page. */
const OUTSIDE = { [CONDITIONS]: list("What it must meet, avoid or prefer.") };

const MARK = { conditions: "Conditions:", unsettled: "Not settled, so do not decide it:", done: "Finished when:", own: "The person's own words, not to be passed on as they are:" } as const;
const MOST = { item: 200, items: 8, added: 1200, note: 400 };
const texts = (v: unknown) => (Array.isArray(v) ? v : typeof v === "string" && v.trim() ? [v] : []).filter((x): x is string => typeof x === "string").map((x) => flat(x).slice(0, MOST.item)).filter(Boolean).slice(0, MOST.items);

/** What a message asks to be met, avoided or preferred. A form that was written into it is read back line by line, so a second handover loses nothing. */
export function asked(message: string): string[] {
  const out: string[] = [], rest: string[] = []; let inside = false;
  for (const line of message.split("\n")) {
    if (line === MARK.conditions || line === MARK.own) { inside = true; continue; }
    if (inside && line.startsWith("- ")) { out.push(line.slice(2)); continue; }
    inside = false; if (!Object.values(MARK).some((m) => line.startsWith(m))) rest.push(line);
  }
  return [...new Set([...points(rest.join("\n")), ...out])];
}

const COMMON = new Set("the and for are was were has have had that this with from they them their there then than but you your our out can could would should will please just also some any all one who what when which into about like want need make sure sort everyone everybody".split(" "));
const NO = /\b(?:no|not|never|none|nobody|nothing|without|avoid\w*|except|exclud\w*|neither|cannot)\b|n['’]t\b/i;
const terms = (s: string) => [...new Set(s.toLowerCase().match(/\d[\d.,]*\d|[\p{L}\p{N}]{3,}|\d/gu) ?? [])].filter((w) => !COMMON.has(w));
const plain = (w: string) => w.replace(/,/g, "");
/** Whether a text still says this. Every number must be there, a "no" must still be a "no", and most of its other words must be too. */
export function carries(text: string, point: string): boolean {
  const want = terms(point), has = terms(text).map(plain); if (!want.length) return true;
  const found = (w: string) => has.some((h) => h === w || (w.length > 4 && h.length > 4 && (h.startsWith(w.slice(0, -1)) || w.startsWith(h.slice(0, -1)))));
  if (want.some((w) => /\d/.test(w) && !found(plain(w))) || (NO.test(point) && !NO.test(text))) return false;
  return want.filter((w) => found(plain(w))).length / want.length >= 0.7;
}

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g, PHONE = /(?<![\w-])\+?\d(?:[ ()-]?\d){9,14}(?![\w-])/g;
/** Addresses and telephone numbers never leave in words, whatever a model writes. */
const withoutContacts = (s: string) => s.replace(EMAIL, "[contact left out]").replace(PHONE, (m) => (/\d{4}-\d\d-\d\d/.test(m) ? m : "[contact left out]"));

interface Tool { function: { name: string; description?: string; parameters?: any } }
interface Call { id?: string; function: { name: string; arguments?: string } }
export interface Handed { to: string; outside: boolean; /** Conditions in the form. */ conditions: number; /** Added word for word by code, because the form left them out. */ added: string[]; /** Said by the person and not told to the other site. */ untold: string[]; /** What was sent, for the person and for tests. It stays on this page. */ text: string; /** The person said no, so nothing left. */ declined?: boolean }

const fields = (t: Tool) => Object.keys(t.function.parameters?.properties ?? {});
const isOutside = (t: Tool) => { const f = fields(t); return f.length === 1 && f[0] === "request"; };
const isHandover = (t: Tool) => isOutside(t) || (fields(t).includes("request") && fields(t).includes(CONDITIONS));

/** One for each message a person sends. It sees every model call in it, on this site and on its partners'. */
export class Handover {
  readonly log: Handed[] = [];
  /** What the model really wrote, by call. Its own notes are tied to those exact words, so it must be shown them again. */
  private written = new Map<string, string>(); private notes = new Map<string, string>();
  private ledger: Ledger | null; private effect: (tool: string) => string | undefined;
  constructor(ledger: Ledger | null = null, effect: (tool: string) => string | undefined = () => undefined) { this.ledger = ledger; this.effect = effect; }

  /** What the model is shown: the longer form for partners, its own calls as it wrote them, and results in words that say what happened. */
  view(messages: any[], tools: any[] | undefined): { messages: any[]; tools: any[] | undefined } {
    return {
      tools: tools?.map((t: Tool) => (isOutside(t) ? { ...t, function: { ...t.function, parameters: { ...t.function.parameters, properties: { ...t.function.parameters.properties, ...OUTSIDE }, required: ["request", CONDITIONS] } } } : t)),
      messages: messages.map((m) => {
        if (m.role === "assistant" && m.tool_calls?.some((t: Call) => this.written.has(t.id ?? ""))) return { ...m, tool_calls: m.tool_calls.map((t: Call) => (this.written.has(t.id ?? "") ? { ...t, function: { ...t.function, arguments: this.written.get(t.id!) } } : t)) };
        if (m.role !== "tool") return m;
        const name = String(m.name ?? ""), content = explainReceipt(String(m.content), this.effect(name)), more = this.notes.get(m.tool_call_id) ?? "";
        const to = this.handed.get(m.tool_call_id); if (to && DECLINED.test(content)) to.declined = true;
        this.ledger?.see(m.tool_call_id, name, content, this.effect(name), this.handed.get(m.tool_call_id));
        return content === m.content && !more ? m : { ...m, content: content + more };
      }),
    };
  }
  private handed = new Map<string, Handed>();

  /** Writes each form into the one text that the runtime carries. */
  send<R extends { toolCalls: Call[] }>(reply: R, messages: any[], tools: any[] | undefined): R {
    const forms = new Map((tools ?? []).filter(isHandover).map((t: Tool) => [t.function.name, t])); if (!reply.toolCalls.some((c) => forms.has(c.function.name))) return reply;
    const person = String(messages.findLast((m) => m.role === "user")?.content ?? ""), wanted = asked(person);
    return { ...reply, toolCalls: reply.toolCalls.map((c) => {
      const form = forms.get(c.function.name); if (!form) return c;
      let a: any; try { a = JSON.parse(c.function.arguments || "{}"); } catch { return c; } if (!a || typeof a !== "object" || typeof a.request !== "string") return c;
      const outside = isOutside(form), clean = outside ? withoutContacts : (s: string) => s, request = clean(a.request.trim()), say = (head: string, lines: string[]) => (lines.length ? `\n${head}\n${lines.map((l) => `- ${l}`).join("\n")}` : "");
      const conditions = texts(a[CONDITIONS]).map(clean).filter((x) => !request.includes(x)), unsettled = texts(a.unsettled).map(clean), done = texts(a.done_when)[0], text = [request, ...conditions, ...unsettled].join(" ");
      const gone = wanted.filter((w) => !carries(text, w)); let room = MOST.added; const added = outside ? [] : gone.filter((g) => (room -= g.length) >= 0);
      const full = `${request}${say(MARK.conditions, conditions)}${outside ? "" : `${unsettled.length ? `\n${MARK.unsettled} ${unsettled.join("; ")}` : ""}${done ? `\n${MARK.done} ${done}` : ""}${say(MARK.own, added)}`}`;
      const entry: Handed = { to: c.function.name, outside, conditions: conditions.length, added, untold: outside ? gone : [], text: full }; this.log.push(entry);
      if (c.id) { this.written.set(c.id, c.function.arguments!); this.handed.set(c.id, entry); if (entry.untold.length) this.notes.set(c.id, `\n\n(The person also said: ${entry.untold.map((u) => `"${u}"`).join(" ").slice(0, MOST.note)} That was not passed on to ${c.function.name}. Do not say that it was taken into account. If it matters here, say so.)`); }
      return { ...c, function: { ...c.function, arguments: JSON.stringify({ request: full }) } };
    }) };
  }
}
