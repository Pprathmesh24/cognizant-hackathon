/**
 * Model providers. Agents here speak one language, the chat-completions format of the official runtime. Two of the
 * three providers have a fuller interface of their own, so a call to them is translated on its way out and its reply on
 * its way back. The call still goes straight from whoever makes it to the provider: nothing here sends a key anywhere else.
 *
 * Read from the providers' own pages on 1 January 2027:
 *   Anthropic   its chat-completions address is "not considered a long-term or production-ready solution" and cannot
 *               cache, so we use the Messages API. Newer models refuse sampling settings and being told which tool to use.
 *   OpenAI      its newest models take tools only through the Responses API.
 *   OpenRouter  chat-completions is its own interface. It moves to another supplier by itself unless told not to.
 */
export type ProviderId = "anthropic" | "openai" | "openrouter";
/** Dollars for a million tokens. `cacheRead` and `cacheWrite` are for text the provider already keeps, or keeps now. */
export interface ModelPrice { in: number; out: number; cacheRead?: number; cacheWrite?: number }
export interface Model { id: string; name: string; price: ModelPrice; context: number }
export interface Provider {
  id: ProviderId; name: string; base: string; wire: "messages" | "responses" | "chat"; keyPage: string; keyStarts: string[]; models: Model[];
  /** What works when a visitor's browser calls it with their own key, and what it costs them to know. */
  browser: { works: string; care: string };
}
export const PRICES_READ_ON = "2027-01-01";
const claude = (id: string, name: string, i: number, out: number, cacheRead: number): Model => ({ id, name, price: { in: i, out, cacheRead, cacheWrite: i * 1.25 }, context: 1_000_000 });
const gpt = (id: string, name: string, i: number, out: number, cacheRead: number): Model => ({ id, name, price: { in: i, out, cacheRead }, context: 1_050_000 });
const at = (prefix: string, m: Model): Model => ({ ...m, id: `${prefix}/${m.id.replace(/-(\d+)-(\d+)$/, "-$1.$2")}` });
const SONNET = claude("claude-sonnet-5-6", "Claude Sonnet 5.6", 2, 10, 0.1), OPUS = claude("claude-opus-5-6", "Claude Opus 5.6", 4, 20, 0.2), HAIKU = claude("claude-haiku-5-5", "Claude Haiku 5.5", 0.1, 0.5, 0.01);
const SOL = gpt("gpt-6.2-sol", "GPT-6.2 Sol", 2, 10, 0.1), ASTRA = gpt("gpt-6.3-astra", "GPT-6.3 Astra", 8, 40, 0.4), TERRA = gpt("gpt-6.1-terra", "GPT-6.1 Terra", 1, 5, 0.05), LUNA = gpt("gpt-6-luna", "GPT-6 Luna", 0.1, 0.5, 0.01);
/** The first model of each is what the page suggests. Any other can be typed in. */
export const PROVIDERS: Record<ProviderId, Provider> = {
  anthropic: { id: "anthropic", name: "Anthropic", base: "https://api.anthropic.com/v1", wire: "messages", keyPage: "https://platform.claude.com/settings/keys", keyStarts: ["sk-ant-"], models: [SONNET, OPUS, HAIKU],
    browser: { works: "Answers, tools, drafts and repeated text at a lower price.", care: "Anthropic advises calling it from a server. Use a key with a low spending limit." } },
  openai: { id: "openai", name: "OpenAI", base: "https://api.openai.com/v1", wire: "responses", keyPage: "https://platform.openai.com/api-keys", keyStarts: ["sk-proj-", "sk-svcacct-"], models: [SOL, TERRA, LUNA, ASTRA],
    browser: { works: "Answers, tools and drafts.", care: "OpenAI advises against keys in a browser. Use a project key with a low spending limit." } },
  openrouter: { id: "openrouter", name: "OpenRouter", base: "https://openrouter.ai/api/v1", wire: "chat", keyPage: "https://openrouter.ai/settings/keys", keyStarts: ["sk-or-"], models: [at("anthropic", SONNET), at("anthropic", OPUS), at("anthropic", HAIKU), at("openai", SOL), at("openai", LUNA)],
    browser: { works: "Answers, tools and drafts, with one key for many models.", care: "Your words also pass through OpenRouter. Each key can have its own spending limit." } },
};
const clean = (base: string) => base.trim().replace(/\/+$/, "");
export const providerAt = (base: string): Provider | null => Object.values(PROVIDERS).find((p) => p.base === clean(base)) ?? null;
/** Whose key this looks like, so a key is never sent to a provider it does not belong to. */
export const providerOfKey = (key: string): Provider | null => Object.values(PROVIDERS).find((p) => p.keyStarts.some((s) => key.trim().startsWith(s))) ?? null;
/** The published price, or null. A model we do not know is never given a guessed price. */
export const priceOf = (base: string, model: string): ModelPrice | null => providerAt(base)?.models.find((m) => m.id === model)?.price ?? null;

type Json = Record<string, any>;
const json = (t: string): Json => { try { const v = JSON.parse(t); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };
const words = (c: unknown): string => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (typeof p === "string" ? p : p?.text ?? "")).join("") : c == null ? "" : JSON.stringify(c));
const limitOf = (b: Json) => { const n = Number(b.max_tokens ?? b.max_completion_tokens); return Number.isInteger(n) && n > 0 ? n : 3000; };
/** These models think before they answer, and that counts as output. With little room they are asked to think less, or nothing would be left to say. */
const effortOf = (b: Json) => b.reasoning_effort ?? (limitOf(b) <= 1500 ? "low" : undefined);
const schemaOf = (b: Json) => (b.response_format?.type === "json_schema" ? b.response_format.json_schema : null);

/** What a Claude model thought before a tool call. It goes back with that call, unread and unchanged, so the model can go on from it. */
const thoughtsOf = (t: Json): Json[] => t.extra_content?.anthropic?.thinking ?? [];
/** One conversation in the Messages format: turns alternate, and every tool result follows its call. */
export function toMessages(b: Json): Json {
  // Thoughts help only inside the turn they were made in. Older ones are left out, oldest first, as the provider allows.
  const now = (b.messages as Json[]).findLastIndex((m) => m.role === "user");
  const system: string[] = [], turns: Array<{ role: string; content: Json[] }> = [];
  const add = (role: string, ...content: Json[]) => { if (!content.length) return; const last = turns.at(-1); if (last?.role === role) last.content.push(...content); else turns.push({ role, content }); };
  for (const [i, m] of (b.messages as Json[]).entries()) {
    const text = words(m.content);
    if (m.role === "system" || m.role === "developer") { if (turns.length) add("user", { type: "text", text }); else if (text.trim()) system.push(text); }
    else if (m.role === "tool") add("user", { type: "tool_result", tool_use_id: m.tool_call_id, content: text || "(nothing)" });
    else if (m.role === "assistant") add("assistant", ...(i > now ? thoughtsOf(m.tool_calls?.[0] ?? {}) : []), ...(text.trim() ? [{ type: "text", text }] : []), ...(m.tool_calls ?? []).flatMap((t: Json, n: number) => [...(n && i > now ? thoughtsOf(t) : []), { type: "tool_use", id: t.id, name: t.function.name, input: json(t.function.arguments || "{}") }]));
    else if (text.trim()) add("user", { type: "text", text });
  }
  if (turns[0]?.role !== "user") turns.unshift({ role: "user", content: [{ type: "text", text: "(This conversation began earlier.)" }] });
  if (turns.at(-1)!.role !== "user") turns.push({ role: "user", content: [{ type: "text", text: "Please go on." }] });
  // Tool results come before words in the same turn.
  for (const t of turns) if (t.role === "user") t.content.sort((x, y) => Number(x.type !== "tool_result") - Number(y.type !== "tool_result"));
  const effort = effortOf(b), schema = schemaOf(b), keep = { type: "ephemeral" };
  return {
    model: b.model, max_tokens: limitOf(b), messages: turns, stream: b.stream === true,
    // What stays the same between calls is kept by the provider: first the tools and instructions, then the conversation so far.
    cache_control: keep, ...(system.length ? { system: [{ type: "text", text: system.join("\n\n"), cache_control: keep }] } : {}),
    ...(b.tools?.length ? { tools: b.tools.map((t: Json) => ({ name: t.function.name, description: t.function.description ?? "", input_schema: t.function.parameters ?? { type: "object", properties: {} } })), ...(b.tool_choice === "none" ? { tool_choice: { type: "none" } } : {}) } : {}),
    ...(effort || schema ? { output_config: { ...(effort ? { effort } : {}), ...(schema ? { format: { type: "json_schema", schema: schema.schema } } : {}) } } : {}),
  };
}
/** The same conversation for the Responses API. OpenAI is asked not to keep it, so its own notes travel with the tool call they belong to. */
export function toResponses(b: Json): Json {
  const input: Json[] = [], system: string[] = [];
  for (const m of b.messages as Json[]) {
    const text = words(m.content);
    if (m.role === "system" || m.role === "developer") { if (input.length) input.push({ role: "developer", content: text }); else system.push(text); }
    else if (m.role === "tool") input.push({ type: "function_call_output", call_id: m.tool_call_id, output: text });
    else { if (text.trim()) input.push({ role: m.role === "assistant" ? "assistant" : "user", content: text }); for (const t of m.tool_calls ?? []) input.push(...(t.extra_content?.openai?.reasoning ?? []), { type: "function_call", call_id: t.id, name: t.function.name, arguments: t.function.arguments || "{}" }); }
  }
  const effort = effortOf(b), schema = schemaOf(b), choice = b.tool_choice;
  return {
    model: b.model, input, stream: b.stream === true, store: false, max_output_tokens: Math.max(16, limitOf(b)), ...(system.length ? { instructions: system.join("\n\n") } : {}), ...(effort ? { reasoning: { effort } } : {}),
    ...(b.tools?.length ? { tools: b.tools.map((t: Json) => ({ type: "function", name: t.function.name, description: t.function.description ?? "", parameters: t.function.parameters ?? { type: "object", properties: {} }, strict: false })), tool_choice: choice?.function?.name ? { type: "function", name: choice.function.name } : choice ?? "auto" } : {}),
    ...(schema ? { text: { format: { type: "json_schema", name: schema.name ?? "answer", schema: schema.schema, strict: schema.strict === true } } } : {}),
  };
}
/** One model and one supplier, at no more than its published price. Without this OpenRouter may move to another, dearer one by itself. */
export function toOpenRouter(b: Json): Json {
  const { models: _, route: __, ...rest } = b, price = priceOf(PROVIDERS.openrouter.base, b.model);
  return { ...rest, provider: { ...(b.tools?.length ? { require_parameters: true } : {}), ...(price ? { max_price: { prompt: price.in, completion: price.out } } : {}), allow_fallbacks: false } };
}

/** A reply that ended before the provider said it was complete. What did arrive must not be used. */
export class Interrupted extends Error { override name = "Interrupted"; }
const usageOf = (input: number, output: number, read = 0, write = 0, more: Json = {}) => ({ prompt_tokens: input, completion_tokens: output, total_tokens: input + output, prompt_tokens_details: { cached_tokens: read, cache_write_tokens: write }, ...more });
const STOPS: Record<string, string> = { end_turn: "stop", stop_sequence: "stop", pause_turn: "stop", tool_use: "tool_calls", max_tokens: "length", model_context_window_exceeded: "length", refusal: "content_filter" };
const fromClaude = (u: Json) => { const read = u.cache_read_input_tokens ?? 0, write = u.cache_creation_input_tokens ?? 0; return usageOf((u.input_tokens ?? 0) + read + write, u.output_tokens ?? 0, read, write, Number.isFinite(u.output_tokens_details?.thinking_tokens) ? { completion_tokens_details: { reasoning_tokens: u.output_tokens_details.thinking_tokens } } : {}); };
const fromOpenAI = (u: Json) => usageOf(u.input_tokens ?? 0, u.output_tokens ?? 0, u.input_tokens_details?.cached_tokens ?? 0, 0, { completion_tokens_details: { reasoning_tokens: u.output_tokens_details?.reasoning_tokens ?? 0 } });
/** The same messages without what a Claude model thought. Anything that changes an earlier message must use this. */
export const withoutThoughts = (messages: any[]): any[] => messages.map((m) => (m.tool_calls?.some((t: Json) => t.extra_content?.anthropic) ? { ...m, tool_calls: m.tool_calls.map((t: Json) => { const { anthropic: _, ...more } = t.extra_content ?? {}, { extra_content: __, ...call } = t; return Object.keys(more).length ? { ...call, extra_content: more } : call; }) } : m));
const REFUSED = "The model declined to answer this.";

/** Reads a provider's events and returns pieces in the chat-completions format. Each reader says when its reply is complete. */
interface Reader { read: (e: Json) => Json[]; done: () => boolean }
const piece = (delta: Json, finish: string | null = null, more: Json = {}): Json => ({ id: "reply", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }], ...more });
const fail = (e: Json | undefined): never => { throw new Interrupted(String(e?.message ?? "The provider stopped in the middle of its answer.").slice(0, 300)); };
const READERS: Record<Provider["wire"], () => Reader> = {
  messages: () => {
    let over = false, model = "", n = -1, said = false; const slot = new Map<number, number>(), usage: Json = {}, open = new Map<number, Json>(), thoughts: Json[] = [];
    return { done: () => over, read: (e) => {
      if (e.type === "error") fail(e.error);
      if (e.type === "message_start") { model = e.message?.model ?? ""; Object.assign(usage, e.message?.usage); return [piece({ role: "assistant" }, null, { model })]; }
      if (e.type === "content_block_start" && /^(redacted_)?thinking$/.test(e.content_block?.type)) { const t = { ...e.content_block }; open.set(e.index, t); thoughts.push(t); return []; }
      if (e.type === "content_block_delta" && open.has(e.index)) { const t = open.get(e.index)!; if (e.delta?.type === "thinking_delta") t.thinking = (t.thinking ?? "") + e.delta.thinking; if (e.delta?.type === "signature_delta") t.signature = (t.signature ?? "") + e.delta.signature; return []; }
      if (e.type === "content_block_start" && e.content_block?.type === "tool_use") { slot.set(e.index, ++n); return [piece({ tool_calls: [{ index: n, id: e.content_block.id, type: "function", function: { name: e.content_block.name, arguments: "" }, ...(thoughts.length ? { extra_content: { anthropic: { thinking: thoughts.splice(0) } } } : {}) }] })]; }
      if (e.type === "content_block_delta" && e.delta?.type === "text_delta") { said ||= !!e.delta.text; return [piece({ content: e.delta.text })]; }
      if (e.type === "content_block_delta" && e.delta?.type === "input_json_delta") return [piece({ tool_calls: [{ index: slot.get(e.index), function: { arguments: e.delta.partial_json } }] })];
      if (e.type === "message_delta") { Object.assign(usage, Object.fromEntries(Object.entries(e.usage ?? {}).filter(([, v]) => v != null))); const why = STOPS[e.delta?.stop_reason] ?? "error"; if (why === "error") fail({ message: `The model stopped: ${e.delta?.stop_reason}.` }); return [piece(why === "content_filter" && !said ? { content: REFUSED } : {}, why, { model, usage: fromClaude(usage) })]; }
      if (e.type === "message_stop") over = true;
      return [];
    } };
  },
  responses: () => {
    let over = false, n = -1; const notes: Json[] = [];
    const end = (r: Json) => { over = true; const cut = r.incomplete_details?.reason; if (cut && cut !== "max_output_tokens" && cut !== "content_filter") fail({ message: `The model stopped: ${cut}.` }); return [piece({}, cut === "max_output_tokens" ? "length" : cut ? "content_filter" : n >= 0 ? "tool_calls" : "stop", { model: r.model, usage: fromOpenAI(r.usage ?? {}) })]; };
    return { done: () => over, read: (e) => {
      if (e.type === "error") fail(e.error ?? e);
      if (e.type === "response.failed") fail(e.response?.error);
      if (e.type === "response.output_text.delta" || e.type === "response.refusal.delta") return [piece({ content: e.delta })];
      // A finished item holds the whole call, so half of one can never be mistaken for it.
      if (e.type === "response.output_item.done" && e.item?.type === "reasoning") { if (e.item.encrypted_content) notes.push(e.item); return []; }
      if (e.type === "response.output_item.done" && e.item?.type === "function_call") return [piece({ tool_calls: [{ index: ++n, id: e.item.call_id, type: "function", function: { name: e.item.name, arguments: e.item.arguments }, ...(notes.length ? { extra_content: { openai: { reasoning: notes.splice(0) } } } : {}) }] })];
      if (e.type === "response.completed" || e.type === "response.incomplete") return end(e.response ?? {});
      return [];
    } };
  },
  chat: () => {
    let over = false;
    return { done: () => over, read: (e) => { if (e.error || e.choices?.[0]?.finish_reason === "error") fail(e.error); if (e.choices?.[0]?.finish_reason) over = true; return [e]; } };
  },
};

const LINES = { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } };
function translateStream(wire: Provider["wire"], body: ReadableStream<Uint8Array>): Response {
  const reader = READERS[wire](), decode = new TextDecoder(), encode = new TextEncoder(); let rest = "";
  const take = (line: string, out: TransformStreamDefaultController<Uint8Array>) => {
    if (!line.startsWith("data:")) return; const data = line.slice(5).trim(); if (!data || data === "[DONE]") return;
    let e: Json; try { e = JSON.parse(data); } catch { return; }
    for (const p of reader.read(e)) out.enqueue(encode.encode(`data: ${JSON.stringify(p)}\n\n`));
  };
  return new Response(body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(part, out) { rest += decode.decode(part, { stream: true }); const lines = rest.split("\n"); rest = lines.pop()!; for (const l of lines) take(l.trim(), out); },
    flush(out) { take(rest.trim(), out); if (!reader.done()) throw new Interrupted("The provider's answer was cut off."); out.enqueue(encode.encode("data: [DONE]\n\n")); },
  })), LINES);
}
/** A whole reply, as one message. */
function translateWhole(wire: Provider["wire"], v: Json): Json {
  const all: Json[] = [], reader = READERS[wire](), take = (e: Json) => all.push(...reader.read(e));
  if (wire === "chat") { if (v.error || !v.choices?.length) fail(v.error); return v; }
  if (wire === "messages") {
    take({ type: "message_start", message: v });
    for (const [index, c] of (v.content ?? []).entries()) if (/^(redacted_)?thinking$/.test(c.type)) take({ type: "content_block_start", index, content_block: c }); else if (c.type === "text") take({ type: "content_block_delta", index, delta: { type: "text_delta", text: c.text } }); else if (c.type === "tool_use") { take({ type: "content_block_start", index, content_block: c }); take({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(c.input ?? {}) } }); }
    take({ type: "message_delta", delta: { stop_reason: v.stop_reason }, usage: v.usage });
  } else {
    if (v.status === "failed") fail(v.error);
    for (const item of v.output ?? []) if (item.type === "message") for (const c of item.content ?? []) take({ type: "response.output_text.delta", delta: c.text ?? c.refusal ?? "" }); else take({ type: "response.output_item.done", item });
    take({ type: "response.completed", response: v });
  }
  let content = ""; const calls: Json[] = []; let last: Json = {};
  for (const p of all) { const d = p.choices[0].delta; content += d.content ?? ""; for (const t of d.tool_calls ?? []) if (calls[t.index]) calls[t.index]!.function.arguments += t.function.arguments; else { const { index, ...call } = t; calls[index] = { ...call, function: { ...call.function } }; } if (p.choices[0].finish_reason) last = p; }
  return { id: "reply", object: "chat.completion", model: last.model, choices: [{ index: 0, message: { role: "assistant", content: content || null, ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason: last.choices?.[0].finish_reason ?? "stop" }], usage: last.usage };
}

const REQUEST: Record<Provider["wire"], { path: string; body: (b: Json) => Json }> = { messages: { path: "/messages", body: toMessages }, responses: { path: "/responses", body: toResponses }, chat: { path: "/chat/completions", body: toOpenRouter } };
/**
 * A fetch that understands these providers. Calls to any other address, and anything that is not a chat call, go
 * through untouched. The key stays in the header it came in, or moves to the one the same provider expects.
 */
export function providerFetch(real: typeof fetch): typeof fetch {
  return (async (input: any, init: any = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : "", p = url.endsWith("/chat/completions") ? providerAt(url.slice(0, -"/chat/completions".length)) : null;
    if (!p || typeof init.body !== "string") return real(input, init);
    const asked = JSON.parse(init.body) as Json, headers = new Headers(init.headers), to = REQUEST[p.wire], key = headers.get("authorization")?.replace(/^Bearer /, "");
    if (p.wire === "messages") { headers.delete("authorization"); if (key) headers.set("x-api-key", key); headers.set("anthropic-version", "2023-06-01"); if (typeof document !== "undefined") headers.set("anthropic-dangerous-direct-browser-access", "true"); }
    const send = (b: Json) => real(p.base + to.path, { ...init, headers, body: JSON.stringify(to.body(b)), redirect: "manual" });
    let r = await send(asked);
    // Thoughts are tied to the exact conversation they came from. If it has changed since, they are left out, once.
    if (r.status === 400 && p.wire === "messages" && asked.messages.some((m: Json) => m.tool_calls?.some((t: Json) => thoughtsOf(t).length)) && /signature|thinking/i.test(await r.clone().text())) r = await send({ ...asked, messages: withoutThoughts(asked.messages) });
    if (!r.ok || !r.body) return r;
    if (asked.stream === true) return translateStream(p.wire, r.body);
    try { return Response.json(translateWhole(p.wire, (await r.json()) as Json)); } catch (e) { return Response.json({ error: { message: (e as Error).message } }, { status: 502 }); }
  }) as typeof fetch;
}
