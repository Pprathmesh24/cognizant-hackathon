import { type Env, Refusal } from "./env.ts";
import { guardedFetch } from "./net.ts";

/**
 * A small MCP client for services we do not control. It tries the 2026-07-28 revision first and
 * falls back to the older handshake. Every call is bounded, and nothing is ever retried by itself.
 */
const MODERN = "2026-07-28", META = "io.modelcontextprotocol/", CLIENT = { name: "vow", version: "1.0.0" };
export interface Session { modern: boolean; version: string; id?: string; service: string }

async function rpc(env: Env, url: string, method: string, params: Record<string, unknown> | undefined, s: Partial<Session> & { modern: boolean }, notify = false) {
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  if (s.version) headers["mcp-protocol-version"] = s.version;
  if (s.id) headers["mcp-session-id"] = s.id;
  if (s.modern) { headers["mcp-method"] = method; if (method === "tools/call") headers["mcp-name"] = String(params!.name); }
  const meta = s.modern ? { _meta: { [`${META}protocolVersion`]: s.version, [`${META}clientInfo`]: CLIENT, [`${META}clientCapabilities`]: {} } } : {};
  const r = await guardedFetch(env, url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", ...(notify ? {} : { id: 1 }), method, params: { ...params, ...meta } }) }, { ms: 8000, bytes: 120_000 });
  let m: any = null;
  if (/text\/event-stream/.test(r.headers.get("content-type") ?? "")) {
    for (const block of r.text.split(/\r?\n\r?\n/)) { try { const d = JSON.parse(block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("\n")); if (d?.id === 1) m = d; } catch { /* not a message */ } }
  } else { try { m = JSON.parse(r.text); } catch { /* reported below */ } }
  return { status: r.status, session: r.headers.get("mcp-session-id") ?? undefined, result: m?.result, error: m?.error as { code: number; message: string } | undefined };
}
const signIn = (status: number) => { if (status === 401 || status === 403) throw new Refusal("That service asks you to sign in. Vow can connect only services that need no sign-in for now.", 409); };

export async function openService(env: Env, url: string): Promise<Session> {
  const host = new URL(url).host, now = await rpc(env, url, "server/discover", {}, { modern: true, version: MODERN });
  signIn(now.status);
  if (now.result?.supportedVersions?.includes(MODERN)) return { modern: true, version: MODERN, service: String(now.result._meta?.[`${META}serverInfo`]?.title ?? now.result._meta?.[`${META}serverInfo`]?.name ?? host) };
  const old = await rpc(env, url, "initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: CLIENT }, { modern: false });
  signIn(old.status);
  const version = old.result?.protocolVersion;
  if (!["2025-11-25", "2025-06-18", "2025-03-26"].includes(version)) throw new Refusal("That address does not answer as an MCP service.", 502);
  const s: Session = { modern: false, version, id: old.session, service: String(old.result.serverInfo?.title ?? old.result.serverInfo?.name ?? host) };
  await rpc(env, url, "notifications/initialized", undefined, s, true);
  return s;
}
export async function listTools(env: Env, url: string, s: Session): Promise<unknown[]> {
  const out: unknown[] = []; let cursor: string | undefined;
  for (let page = 0; page < 3; page++) {
    const r = await rpc(env, url, "tools/list", cursor ? { cursor } : {}, s);
    if (!Array.isArray(r.result?.tools)) throw new Refusal("That service did not list its tools.", 502);
    out.push(...r.result.tools);
    if (typeof r.result.nextCursor !== "string") break;
    cursor = r.result.nextCursor;
  }
  return out;
}
export async function callTool(env: Env, url: string, s: Session, name: string, args: unknown): Promise<{ ok: boolean; answer: unknown; reason?: string; fault?: boolean }> {
  const r = await rpc(env, url, "tools/call", { name, arguments: args }, s);
  if (r.error || !r.result) return { ok: false, answer: null, fault: true, reason: `The service answered with an error${r.error ? ` (${r.error.code})` : ""}.` };
  if (r.result.resultType && r.result.resultType !== "complete") return { ok: false, answer: null, fault: true, reason: "The service asked for more than this site supports." };
  const text = (Array.isArray(r.result.content) ? r.result.content : []).filter((c: any) => c?.type === "text").map((c: any) => String(c.text)).join("\n").slice(0, 4000);
  const data = r.result.structuredContent, answer = data && JSON.stringify(data).length <= 6000 ? data : text;
  return r.result.isError ? { ok: false, answer: null, reason: text.slice(0, 200) || "The service could not do that." } : { ok: true, answer };
}
