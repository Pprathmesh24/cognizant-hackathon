import { costOf, type Price } from "./allowance.ts";
import { fitContext } from "./context.ts";
import { explain, type Failure, failure, ModelFailure, passing } from "./failures.ts";
import type { Handover } from "./handover.ts";
import { providerFetch } from "./providers.ts";

/**
 * Token and call budgets for one message and everything it sets off: every agent, every retry and
 * every partner's network. Fixed code counts; no model is asked. Estimates are characters / 3, and
 * the provider's own numbers replace them when it reports any.
 */
export type TaskKind = "chat" | "tool" | "partner" | "draft";
export interface Budgets { tasks: Record<TaskKind, { input: number; output: number; calls: number }>; workflow: { calls: number; tokens: number }; retries: number }

/**
 * Ceilings, not targets: only what is used is paid for. Models that think before answering count that as output.
 * Measured with Claude Sonnet 5.6 on 1 January 2027: no reply came near its limit, and 12,000 of reading made long talks forget what the person had said.
 */
export const BUDGETS: Budgets = {
  tasks: {
    chat: { input: 24_000, output: 3_000, calls: 12 },
    tool: { input: 12_000, output: 3_000, calls: 14 },
    partner: { input: 10_000, output: 1_500, calls: 14 },
    // The configuration of a new agent or site is longer than any answer.
    draft: { input: 16_000, output: 6_000, calls: 6 },
  },
  workflow: { calls: 30, tokens: 160_000 },
  retries: 1,
};
/** No setting may go above these. */
const MOST = { input: 60_000, output: 8_000, calls: 60, tokens: 400_000, retries: 2 };

/** Reads an operator's changes, such as {"workflow":{"calls":20}}. Anything unknown or out of range is an error, never ignored. */
export function readBudgets(text: string | undefined): Budgets {
  if (!text?.trim()) return BUDGETS;
  const given = JSON.parse(text), next = structuredClone(BUDGETS) as Record<string, any>;
  const merge = (to: Record<string, any>, from: unknown, path: string) => {
    if (!from || typeof from !== "object" || Array.isArray(from)) throw new Error(`${path || "budgets"} must be an object`);
    for (const [k, v] of Object.entries(from)) {
      const at = path ? `${path}.${k}` : k; if (!Object.hasOwn(to, k)) throw new Error(`${at} is not a budget`);
      if (typeof to[k] === "object") { merge(to[k], v, at); continue; }
      const least = k === "retries" ? 0 : 1; if (!Number.isInteger(v) || (v as number) < least || (v as number) > MOST[k as keyof typeof MOST]) throw new Error(`${at} must be a whole number from ${least} to ${MOST[k as keyof typeof MOST]}`);
      to[k] = v;
    }
  };
  merge(next, given, ""); return next as Budgets;
}

/**
 * Characters for each token. The usual 4 is for plain English. Measured on 1 January 2027 over 172 calls to Claude Sonnet 5.6,
 * which are mostly tool descriptions and JSON, 4 counted a quarter too few. With 3 the total is right within 5 percent, and large calls come out slightly high.
 */
export const CHARS_PER_TOKEN = 3;
export const tokensIn = (characters: number) => Math.ceil(characters / CHARS_PER_TOKEN);
export const estimateTokens = (value: unknown) => tokensIn((typeof value === "string" ? value : JSON.stringify(value) ?? "").length);
/** A limit was reached or a reply was unusable. The words are ours, so a person sees what happened and not a model's version of it. */
export class BudgetStop extends Error { override name = "BudgetStop"; }
interface Ticket { kind: TaskKind; input: number; output: number; open: boolean }
const NAMES: Record<TaskKind, string> = { chat: "talking to you", tool: "helpers", partner: "partner sites", draft: "drafting" };
const LEAST_REPLY = 64;
/** The same agent asking the same tool the same thing this often is going round in circles. */
const REPEATS = 5;

/** The running total for one message. Room is set aside before a call, so calls made at the same moment cannot pass the limit together. */
export class Workflow {
  readonly budgets: Budgets; calls = 0; tokens = 0; measured = 0; retries = 0; stopped: string | null = null;
  private held = 0; private heldUsd = 0; readonly kinds: Record<TaskKind, { calls: number; input: number; output: number }>;
  /** What this message has cost so far, when the price is known. `usd` is the most it may cost. */
  spent = 0; fitted: string[] = []; /** A call to the model that failed for good, and how often one was sent again because the service was busy or away. */ failure: Failure | null = null; resent = 0; private asked = new Map<string, number>(); readonly price: Price | null; readonly usd: number | null;
  constructor(budgets: Budgets = BUDGETS, { price = null, usd = null }: { price?: Price | null; usd?: number | null } = {}) { this.budgets = budgets; this.price = price; this.usd = usd; const none = () => ({ calls: 0, input: 0, output: 0 }); this.kinds = { chat: none(), tool: none(), partner: none(), draft: none() }; }

  stop(why: string): never { this.stopped ??= why; throw new BudgetStop(why); }
  open(kind: TaskKind, input: number): Ticket {
    const { tasks, workflow } = this.budgets, task = tasks[kind], used = this.kinds[kind], left = workflow.tokens - this.tokens - this.held - input;
    if (this.calls >= workflow.calls) this.stop(`This request reached its limit of ${workflow.calls} model calls.`);
    if (used.calls >= task.calls) this.stop(`This request reached its limit of ${task.calls} model calls for ${NAMES[kind]}.`);
    if (input > task.input) this.stop(`This step needs about ${input} tokens of reading. The limit for ${NAMES[kind]} is ${task.input}.`);
    if (left < Math.min(LEAST_REPLY, task.output)) this.stop(`This request reached its limit of ${workflow.tokens} tokens.`);
    const output = Math.min(task.output, left);
    if (this.price && this.usd !== null && this.spent + this.heldUsd + this.cost(input, output) > this.usd) this.stop(`This request reached its limit of $${this.usd.toFixed(2)}.`);
    this.heldUsd += this.cost(input, output); this.calls++; used.calls++; this.held += input + output;
    return { kind, input, output, open: true };
  }
  private cost(input: number, output: number, read = 0, write = 0) { return this.price ? costOf(this.price, { input, output, read, write }) / 1e6 : 0; }
  /** Counts a tool call, and stops a model that only repeats itself. */
  again(agent: string, name: string, args: string | undefined) { const k = `${agent}\n${name}\n${args ?? ""}`, n = (this.asked.get(k) ?? 0) + 1; this.asked.set(k, n); if (n >= REPEATS) this.stop(`The assistant asked for the same thing ${n} times without getting further, so it was stopped.`); }
  /** Without the provider's numbers, a call that may have been charged counts in full. */
  close(t: Ticket, usage?: { input?: number; output?: number; read?: number; write?: number; measured?: boolean } | null) {
    if (!t.open) return; t.open = false; this.held -= t.input + t.output; this.heldUsd -= this.cost(t.input, t.output);
    const input = usage?.input ?? t.input, output = usage?.output ?? t.output, used = this.kinds[t.kind];
    this.tokens += input + output; this.spent += this.cost(input, output, usage?.read, usage?.write); used.input = Math.max(used.input, input); used.output = Math.max(used.output, output); if (usage?.measured) this.measured++;
  }
  report() { return { calls: this.calls, tokens: this.tokens, measured_calls: this.measured, retries: this.retries, resent: this.resent, failed: this.failure?.kind ?? null, stopped: this.stopped, made_room: this.fitted, usd: this.price ? this.spent : null, largest: this.kinds, limits: this.budgets }; }
}

export interface ModelReply { content: string; toolCalls: Array<{ function: { name: string; arguments?: string } }>; finishReason?: string | null; model?: string | null; usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number } } | null }
export interface ModelRequest { messages: any[]; tools?: any[]; [k: string]: any }
interface Client { chat: (r: any) => Promise<ModelReply> }
const plain = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);
const isObject = (text: string | undefined) => { if (!text) return true; try { return plain(JSON.parse(text)); } catch { return false; } };

/** Why a reply must not be used, or null. A cut or malformed tool call never runs, because half an argument can still look like a request. */
export function unusable(r: ModelReply, must: string | null = null): string | null {
  // A list of calls whose end never came may lack some of them.
  const cut = r.finishReason === "length" || r.finishReason === "max_tokens" || (r.finishReason === null && r.toolCalls.length > 0);
  if (cut && (r.toolCalls.length || must || !r.content.trim())) return "was cut short";
  if (r.toolCalls.some((t) => !isObject(t.function.arguments))) return "was not valid JSON";
  if (must && (r.toolCalls.length !== 1 || r.toolCalls[0]!.function.name !== must)) return "was not the draft it had to be";
  return null;
}

/** Sends one call with an output limit, and for a draft the one tool it must fill in. The client itself takes neither, so its request is completed on the way out. */
function send(client: Client, r: ModelRequest, max: number, must: string | null, field: string, seen: { wait?: number }): Promise<ModelReply> {
  const real = globalThis.fetch, spoken = providerFetch(real);
  globalThis.fetch = ((url: any, init: any) => spoken(url, { ...init, body: JSON.stringify({ ...JSON.parse(init.body), [field]: max, ...(must ? { tool_choice: { type: "function", function: { name: must } } } : {}) }) }).then((a) => { if (!a.ok) seen.wait = Number(a.headers.get("retry-after")) * 1000 || undefined; return a; })) as typeof fetch;
  // The client reaches fetch before it first waits, so nothing else on the page ever sees this.
  try { return client.chat(r); } finally { globalThis.fetch = real; }
}

/** What the page may show while a message is being worked on. */
export interface Live { /** The front agent's words so far in this step. Empty when a new step begins. */ words?: (text: string) => void; /** A call failed and will be sent again. */ again?: (f: Failure) => void; pause?: (ms: number, signal?: AbortSignal) => Promise<void> }
/** Waits before a call is sent again. Two more tries, and never longer than a person would sit through. */
const WAITS = [1000, 4000], LONGEST_WAIT = 10_000;
const rest = (ms: number, signal?: AbortSignal) => new Promise<void>((done, no) => { const t = setTimeout(() => { signal?.removeEventListener("abort", stop); done(); }, ms), stop = () => { clearTimeout(t); no(signal!.reason); }; if (signal?.aborted) stop(); else signal?.addEventListener("abort", stop, { once: true }); });

/**
 * The same model client, inside a budget. `must` names the one tool a reply has to fill in when an agent
 * draft is due: its arguments are the draft, as JSON, and any other words are dropped.
 */
export function withBudget<C extends Client>(client: C, workflow: Workflow, kind: (r: ModelRequest) => TaskKind, must: (r: ModelRequest) => string | null = () => null, live: Live = {}, handover: Handover | null = null): C {
  let field = "max_tokens";
  const chat = async (given: ModelRequest): Promise<ModelReply> => {
    const r = handover ? { ...given, ...handover.view(given.messages, given.tools) } : given, task = kind(r), due = must(r); let force = due, note: string | null = null, tries = 0, adjusted = 0, sent = 0, share = 1;
    const fail = (f: Failure, cause?: unknown): never => { workflow.failure ??= f; throw new ModelFailure(f, cause); };
    for (;;) {
      // Room is made only for this step's own limit. When the whole request runs out, it stops and says so.
      const limit = Math.floor(workflow.budgets.tasks[task].input * share), fit = fitContext({ messages: r.messages, tools: r.tools }, limit - (note ? 80 : 0), { keep: due ? [due] : [] }); if (fit.steps.length) workflow.fitted.push(`${task}: ${fit.before} to ${fit.after} tokens (${fit.steps.join(", ")})`);
      const messages = note ? [...fit.messages, { role: "user", content: note }] : fit.messages, ticket = workflow.open(task, estimateTokens([messages, fit.tools])); let reply: ModelReply; const seen: { wait?: number } = {}; let said = "";
      const shown = r.onContentDelta && live.words ? { onContentDelta: (t: string) => { said += t; live.words!(said); r.onContentDelta(t); } } : {}; if (r.onContentDelta) live.words?.("");
      try { reply = await send(client, { ...r, ...shown, messages, ...(r.tools ? { tools: fit.tools } : {}) }, ticket.output, force, field, seen); }
      catch (e) {
        const status = Number((e as { status?: number }).status), refused = status >= 400 && status < 500; workflow.close(ticket, refused ? { input: 0, output: 0 } : null);
        // Some providers name the limit differently, and some cannot be told which tool to use. The rules for the reply stay the same.
        // A connection that broke after the first words was an answer that stopped halfway.
        const known = explain(e), f = known.kind === "down" && said ? failure("interrupted") : known;
        if (f.kind === "other" && status === 400 && adjusted++ < 2) { if (field === "max_tokens" && /max_completion_tokens/.test(String((e as { body?: string }).body))) { field = "max_completion_tokens"; continue; } if (force) { force = null; continue; } }
        // Stopped on purpose: by the person, or by the message's own clock.
        if (r.signal?.aborted || (e as Error).name === "AbortError") throw e;
        // This model reads less than we allow. Make more room, once.
        if (f.kind === "too_long" && share === 1) { share = 0.5; workflow.retries++; continue; }
        if (!passing(f) || sent >= WAITS.length) fail(f, e);
        workflow.resent++; live.again?.(f); await (live.pause ?? rest)(Math.min(LONGEST_WAIT, Math.max(WAITS[sent++]!, seen.wait ?? 0)), r.signal); continue;
      }
      const u = reply.usage, known = Number.isFinite(u?.prompt_tokens) && Number.isFinite(u?.completion_tokens);
      workflow.close(ticket, known ? { input: u!.prompt_tokens!, output: u!.completion_tokens!, read: u!.prompt_tokens_details?.cached_tokens, write: u!.prompt_tokens_details?.cache_write_tokens, measured: true } : { input: ticket.input, output: estimateTokens([reply.content, reply.toolCalls]) });
      // A site's own notice, such as "the free allowance is used up", is for the person. Trying again would not help.
      if (reply.model === "notice") { if (due) workflow.stop(reply.content); fail({ kind: "notice", what: reply.content.slice(0, 400), todo: "" }); }
      if (reply.finishReason === "content_filter" && !reply.content.trim()) fail(failure("declined"));
      const bad = unusable(reply, due);
      if (!bad) for (const t of reply.toolCalls) workflow.again(String(r.messages[0]?.content ?? "").slice(0, 200), t.function.name, t.function.arguments);
      if (!bad) return due ? { ...reply, content: "" } : (reply.finishReason === "length" || reply.finishReason === null) && reply.content ? { ...reply, content: `${reply.content.trimEnd()}… (This answer was cut short.)` } : handover ? handover.send(reply, given.messages, given.tools) : reply;
      if (tries++ >= workflow.budgets.retries) workflow.stop(`${task === "draft" ? "The draft" : "A step"} ${bad}${tries > 1 ? `, ${tries} times` : ""}. It was not used.`);
      workflow.retries++; note = `Your last reply ${bad}. Send only the tool call, complete and shorter, with arguments that are one JSON object. No Markdown and no explanation.`;
    }
  };
  return Object.create(client, { chat: { value: chat } }) as C;
}
