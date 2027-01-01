import { providerFetch, sha256, tokensIn } from "../../../packages/genesis/src/index.ts";
import { type Paid, reserve } from "./allowance.ts";
import type { Env } from "./env.ts";
import { whoIs } from "./sessions.ts";
import type { Target } from "./target.ts";

const MAX_BODY = 200_000;
/** The most one reply may hold. The page asks for less; only a draft may be longer. */
const MAX_OUTPUT = 3000, MAX_DRAFT = 6000;

/** A normal model reply, so a visitor sees a sentence in the chat rather than an error. */
function say(text: string, stream: boolean) {
  const base = { id: "vow-notice", object: "chat.completion", created: Math.floor(Date.now() / 1000), model: "notice" };
  if (!stream) return Response.json({ ...base, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }] });
  const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return new Response(`${chunk({ role: "assistant", content: text }, null)}${chunk({}, "stop")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
}

/** The provider asked us to slow down and charged nothing. The page waits and sends the same call again. It learns nothing else of what the provider said. */
function busy(r: Response) {
  const wait = Number(r.headers.get("retry-after")); void r.body?.cancel().catch(() => {});
  return Response.json({ error: { message: "Too many requests just now." } }, { status: 429, headers: wait > 0 && wait <= 60 ? { "retry-after": String(Math.ceil(wait)) } : {} });
}

/**
 * The site-funded default model. It uses only our own provider key, never a visitor's: a
 * visitor's key goes straight from their browser to the router they chose. When a couple has
 * offered to pay for this person's questions, their allowance comes first.
 */
export async function modelProxy(request: Request, env: Env, target: Target): Promise<Response> {
  const text = await request.text();
  if (text.length > MAX_BODY) return Response.json({ error: { message: "Request too large." } }, { status: 413 });
  let body: Record<string, any>;
  try { body = JSON.parse(text); } catch { return Response.json({ error: { message: "Invalid JSON." } }, { status: 400 }); }
  const stream = body.stream === true;
  const drafting = Array.isArray(body.tools) && body.tools.some((t: any) => /^website_propose_/.test(String(t?.function?.name))), ip = request.headers.get("cf-connecting-ip") ?? "local";
  if (target.kind === "tenant" && env.SPONSORED_AI) {
    const { actor, session } = await whoIs(target.w.env, request, target.w.db, target.w.site.label), paid = await reserve(target.w, actor, session?.hash ?? null, ip, body, new TextEncoder().encode(text).length, drafting);
    // Used up means stopped. It never moves on to somebody else's money.
    if (typeof paid === "string") return say(paid, stream);
    if (paid) return callPaid(paid, body, stream, env);
  }
  if (!env.MODEL_UPSTREAM) return say("This site has no default model switched on. Open Model settings and add your own key to talk to the assistant. Everything else on the page works without it.", stream);

  const day = new Date().toISOString().slice(0, 10);
  const visitor = (await sha256(`${day}:${ip}`)).slice(0, 24);
  const bump = (bucket: string) => env.DB.prepare("INSERT INTO usage (day, bucket, count) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count").bind(day, bucket);
  const most = drafting ? MAX_DRAFT : MAX_OUTPUT;
  const wanted = Number(body.max_tokens ?? body.max_completion_tokens), max_tokens = Number.isInteger(wanted) && wanted > 0 ? Math.min(wanted, most) : MAX_OUTPUT;
  // Counted in full before the call, so a day's use cannot pass the limit while calls are running.
  const tokens = env.DB.prepare("INSERT INTO usage (day, bucket, count) VALUES (?, 'tokens', ?) ON CONFLICT DO UPDATE SET count = count + excluded.count RETURNING count").bind(day, tokensIn(text.length) + max_tokens);
  const [all, mine, spent] = await env.DB.batch<{ count: number }>([bump("model"), bump(`model:${visitor}`), tokens]);
  if ((spent?.results[0]?.count ?? 0) > Number(env.MODEL_DAILY_TOKENS) || (all?.results[0]?.count ?? 0) > Number(env.MODEL_DAILY_LIMIT) || (mine?.results[0]?.count ?? 0) > Number(env.MODEL_VISITOR_LIMIT)) {
    return say("The free allowance for today is used up. Open Model settings and add your own key to carry on. It goes straight from your browser to your provider.", stream);
  }
  const { messages, tools, tool_choice, temperature, stream_options } = body;
  const upstream = await providerFetch(fetch)(`${env.MODEL_UPSTREAM.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(env.MODEL_KEY ? { authorization: `Bearer ${env.MODEL_KEY}` } : {}) },
    body: JSON.stringify({ model: env.MODEL_NAME, messages, tools, tool_choice, temperature, stream, ...(stream && stream_options ? { stream_options } : {}), max_tokens }),
  }).catch(() => null);
  if (upstream?.status === 429) return busy(upstream);
  if (!upstream?.ok) return say("The default model did not answer. Please try again, or add your own key in Model settings.", stream);
  return new Response(upstream.body, { headers: { "content-type": upstream.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
}

async function callPaid(paid: Paid, body: Record<string, any>, stream: boolean, env: Env): Promise<Response> {
  const { messages, tools, tool_choice } = body;
  const later = (work: Promise<unknown>) => { const quiet = work.catch((e) => console.error(e)); env.LATER?.(quiet); return quiet; };
  const up = await providerFetch(fetch)(`${paid.provider}/chat/completions`, {
    method: "POST", signal: AbortSignal.timeout(120_000), headers: { "content-type": "application/json", ...(paid.key ? { authorization: `Bearer ${paid.key}` } : {}) },
    body: JSON.stringify({ model: paid.model, messages, ...(tools?.length ? { tools, ...(tool_choice ? { tool_choice } : {}) } : {}), stream, ...(stream ? { stream_options: { include_usage: true } } : {}), max_tokens: paid.maxOutput }),
  }).catch(() => null);
  if (!up?.ok || !up.body) { await paid.settle(up && up.status >= 400 && up.status < 500 ? "refused" : "unknown"); if (up?.status === 429) return busy(up); await up?.body?.cancel(); return say("The model did not answer. Please try again in a moment.", stream); }
  // The reply passes straight through. Only its end is kept, because that is where the provider says what it counted.
  let tail = "", settled = false; const decode = new TextDecoder(), settle = (how: Parameters<Paid["settle"]>[0]) => { if (settled) return; settled = true; void later(paid.settle(how)); };
  const pass = new TransformStream<Uint8Array, Uint8Array>({
    transform(part, out) { tail = (tail + decode.decode(part, { stream: true })).slice(-4000); out.enqueue(part); },
    flush() { settle({ text: tail }); },
  });
  void later(up.body.pipeTo(pass.writable).catch(() => settle("unknown")));
  return new Response(pass.readable, { headers: { "content-type": up.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
}
