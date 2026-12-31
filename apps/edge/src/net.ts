import { type Env, Refusal } from "./env.ts";

/** Names that never belong to a public service. */
const PRIVATE = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|example|invalid|onion|arpa)$/i;

/**
 * An address our server may call on someone's behalf: public, encrypted and named. Plain local
 * addresses work only on a developer's own machine, where this site itself is not encrypted.
 */
export function publicUrl(env: Env, value: unknown): URL {
  let url: URL;
  try { url = new URL(String(value ?? "")); } catch { throw new Refusal("That is not a web address.", 400); }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (url.username || url.password || url.hash) throw new Refusal("Leave sign-in details and fragments out of the address.", 400);
  if (env.SCHEME === "http" && (host === "127.0.0.1" || host === "localhost" || host.endsWith(".localhost")) && url.protocol === "http:") return url;
  if (url.protocol !== "https:") throw new Refusal("The address must start with https.", 400);
  if (url.port && url.port !== "443") throw new Refusal("Only the standard port is allowed.", 400);
  if (/^[\d.]+$/.test(host) || /^0x/i.test(host) || host.includes(":") || host.startsWith("[") || !host.includes(".") || PRIVATE.test(host)) throw new Refusal("Only public named addresses are allowed.", 400);
  return url;
}

/** One bounded call: no redirects, a time limit, and a limit on what we will read. */
export async function guardedFetch(env: Env, value: unknown, init: RequestInit = {}, limits: { ms?: number; bytes?: number } = {}): Promise<{ status: number; headers: Headers; text: string }> {
  const url = publicUrl(env, value), { ms = 8000, bytes = 100_000 } = limits;
  let r: Response;
  try { r = await fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(ms) }); }
  catch { throw new Refusal(`${url.host} could not be reached.`, 502); }
  if (r.status >= 300 && r.status < 400 && r.status !== 304) { await r.body?.cancel(); throw new Refusal(`${url.host} tried to send us somewhere else, so we stopped.`, 502); }
  const reader = r.body?.getReader(), parts: Uint8Array[] = []; let size = 0;
  try {
    while (reader) {
      const { done, value: part } = await reader.read();
      if (done) break;
      size += part.length;
      if (size > bytes) { await reader.cancel(); throw new Refusal(`${url.host} sent too much, so we stopped.`, 502); }
      parts.push(part);
    }
  } catch (e) { if (e instanceof Refusal) throw e; throw new Refusal(`${url.host} stopped answering.`, 502); }
  const all = new Uint8Array(size); let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return { status: r.status, headers: r.headers, text: new TextDecoder().decode(all) };
}
