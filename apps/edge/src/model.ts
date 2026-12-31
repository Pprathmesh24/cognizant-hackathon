import { sha256 } from "../../../packages/genesis/src/index.ts";
import type { Env } from "./env.ts";

const MAX_BODY = 200_000;
const MAX_OUTPUT = 1500;

/** A normal model reply, so a visitor sees a sentence in the chat rather than an error. */
function say(text: string, stream: boolean) {
  const base = { id: "vow-notice", object: "chat.completion", created: Math.floor(Date.now() / 1000), model: "notice" };
  if (!stream) return Response.json({ ...base, choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }] });
  const chunk = (delta: object, finish: string | null) => `data: ${JSON.stringify({ ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return new Response(`${chunk({ role: "assistant", content: text }, null)}${chunk({}, "stop")}data: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
}

/**
 * The site-funded default model. It uses only our own provider key, never a visitor's: a
 * visitor's key goes straight from their browser to the router they chose.
 */
export async function modelProxy(request: Request, env: Env): Promise<Response> {
  const text = await request.text();
  if (text.length > MAX_BODY) return Response.json({ error: { message: "Request too large." } }, { status: 413 });
  let body: Record<string, any>;
  try { body = JSON.parse(text); } catch { return Response.json({ error: { message: "Invalid JSON." } }, { status: 400 }); }
  const stream = body.stream === true;
  if (!env.MODEL_UPSTREAM) return say("This site has no default model switched on. Open Model settings and add your own key to talk to the assistant. Everything else on the page works without it.", stream);

  const day = new Date().toISOString().slice(0, 10);
  const visitor = (await sha256(`${day}:${request.headers.get("cf-connecting-ip") ?? "local"}`)).slice(0, 24);
  const bump = (bucket: string) => env.DB.prepare("INSERT INTO usage (day, bucket, count) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count").bind(day, bucket);
  const [all, mine] = await env.DB.batch<{ count: number }>([bump("model"), bump(`model:${visitor}`)]);
  if ((all?.results[0]?.count ?? 0) > Number(env.MODEL_DAILY_LIMIT) || (mine?.results[0]?.count ?? 0) > Number(env.MODEL_VISITOR_LIMIT)) {
    return say("The free allowance for today is used up. Open Model settings and add your own key to carry on. It goes straight from your browser to your provider.", stream);
  }
  const { messages, tools, tool_choice, temperature, stream_options } = body;
  const upstream = await fetch(`${env.MODEL_UPSTREAM.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(env.MODEL_KEY ? { authorization: `Bearer ${env.MODEL_KEY}` } : {}) },
    body: JSON.stringify({ model: env.MODEL_NAME, messages, tools, tool_choice, temperature, stream, ...(stream && stream_options ? { stream_options } : {}), max_tokens: MAX_OUTPUT }),
  }).catch(() => null);
  if (!upstream?.ok) return say("The default model did not answer. Please try again, or add your own key in Model settings.", stream);
  return new Response(upstream.body, { headers: { "content-type": upstream.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
}
