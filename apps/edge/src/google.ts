import { b64url, canonical, randomToken, sha256, unb64url } from "../../../packages/genesis/src/index.ts";
import type { Result } from "../../../packages/vow/src/types.ts";
import { type Actor, type Env, originOf, Refusal } from "./env.ts";
import { keyFor } from "./keys.ts";
import { allow, type ConnectionRow } from "./services.ts";
import type { Wedding } from "./wedding.ts";

/** Google sign-in, tokens and calls. A person starts every call: no agent has a Google tool. */
const G = "https://www.googleapis.com/auth/";
export const SERVICES = {
  calendar: { name: "Google Calendar", perPerson: true, scopes: { [`${G}calendar.freebusy`]: "See when you are busy, never what for", [`${G}calendar.app.created`]: "Make one wedding calendar, and add to that calendar only" } },
  drive: { name: "Google Drive", perPerson: false, scopes: { [`${G}drive.file`]: "Add files to a folder it makes. It cannot see your other files" } },
  sheets: { name: "Google Sheets", perPerson: false, scopes: { [`${G}drive.file`]: "Make one budget spreadsheet and keep it up to date. It cannot see your other files" } },
} as const;
export type Service = keyof typeof SERVICES;
export const isService = (v: unknown): v is Service => typeof v === "string" && Object.hasOwn(SERVICES, v);

/** live: real Google, once the owner adds credentials. standin: a local practice server. off: not set up. */
export function setup(env: Env) {
  if (env.SCHEME === "http" && env.GOOGLE_STANDIN) { const b = env.GOOGLE_STANDIN; return { mode: "standin" as const, id: "standin-client", secret: "standin-secret", auth: `${b}/o/oauth2/v2/auth`, token: `${b}/token`, revoke: `${b}/revoke`, api: b, sheets: b }; }
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) return { mode: "live" as const, id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET, auth: "https://accounts.google.com/o/oauth2/v2/auth", token: "https://oauth2.googleapis.com/token", revoke: "https://oauth2.googleapis.com/revoke", api: "https://www.googleapis.com", sheets: "https://sheets.googleapis.com" };
  return { mode: "off" as const };
}
const on = (env: Env) => { const s = setup(env); if (s.mode === "off") throw new Refusal("Google is not set up on this site yet.", 409); return s; };

const text = (t: string) => new TextEncoder().encode(t);
/** Tokens are encrypted for one wedding and one connection, so a copied row is useless elsewhere. */
async function seal(env: Env, about: string, value: unknown) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return `${b64url(iv)}.${b64url(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: text(about) }, await keyFor(env, "vault"), text(JSON.stringify(value))))}`;
}
async function unseal<T>(env: Env, about: string, sealed: string): Promise<T> {
  const [iv, body] = sealed.split(".") as [string, string];
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64url(iv), additionalData: text(about) }, await keyFor(env, "vault"), unb64url(body)))) as T;
}
interface Tokens { access: string; until: number; refresh: string }
const about = (w: Wedding, id: string) => `${w.db.tenant}:${id}`;
export const idFor = (service: Service, account: string) => (SERVICES[service].perPerson ? `${service}:${account}` : service);
const callback = (env: Env) => `${originOf(env, "vow")}/connect/google/callback`;

/** Only a kept wedding with a signed-in partner: a disposable demo must not hold a lasting key. */
export function needPerson(actor: Actor): string {
  if (actor.role !== "couple" || !actor.kept || !actor.account) throw new Refusal("Keep this wedding with an account first. A disposable demo cannot hold access to Google.");
  return actor.account;
}

export async function startGoogle(w: Wedding, actor: Actor, session: string, service: unknown): Promise<Result> {
  const account = needPerson(actor), g = on(w.env);
  if (!isService(service)) throw new Refusal("No such service.", 400);
  const id = idFor(service, account), now = await w.db.one<ConnectionRow>("SELECT * FROM connections WHERE tenant_id = ?1 AND id = ?2", id);
  if (now?.status === "active") throw new Refusal("That is already connected.", 409);
  if (now && now.account_id !== account && now.status === "broken") throw new Refusal("Your partner connected this. They can reconnect it, or you can disconnect it first.", 409);
  const state = `${w.site.label}.${randomToken(24)}`, verifier = randomToken(48);
  const pending = JSON.stringify({ state: await sha256(state), session, until: Date.now() + 600_000 }), secret = await seal(w.env, `${about(w, id)}:pkce`, verifier);
  // Reconnecting keeps what we made before, such as the calendar, so nothing is made twice.
  await w.db.run(`INSERT INTO connections (tenant_id, id, kind, name, account_id, status, secret, scopes, data, created_at) VALUES (?1,?2,?3,?4,?5,'pending',?6,?7,json_object('start', json(?8)),?9)
    ON CONFLICT (tenant_id, id) DO UPDATE SET status = 'pending', account_id = excluded.account_id, secret = excluded.secret, data = json_set(COALESCE(connections.data, '{}'), '$.start', json(?8)), problem = NULL`, id, service, SERVICES[service].name, account, secret, "[]", pending, new Date().toISOString());
  const url = new URL(g.auth);
  for (const [k, v] of Object.entries({ client_id: g.id, redirect_uri: callback(w.env), response_type: "code", scope: Object.keys(SERVICES[service].scopes).join(" "), state, access_type: "offline", prompt: "consent", code_challenge: b64url(await crypto.subtle.digest("SHA-256", text(verifier))), code_challenge_method: "S256" })) url.searchParams.set(k, v);
  return { ok: true, url: url.href };
}

/** Google only accepts one fixed return address, so Vow passes the answer on to the wedding named in it. */
export function forwardGoogle(env: Env, url: URL, known: boolean): Response {
  const label = /^([a-z0-9-]{3,63})\.[\w-]{20,}$/.exec(url.searchParams.get("state") ?? "")?.[1];
  if (!label || !known) return new Response("That sign-in was not started here.", { status: 400 });
  const to = new URL(`${originOf(env, label)}/connect/google/finish`);
  for (const k of ["state", "code", "error"]) if (url.searchParams.has(k)) to.searchParams.set(k, url.searchParams.get(k)!);
  return new Response(null, { status: 303, headers: { location: to.href, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
export async function finishGoogle(w: Wedding, actor: Actor, session: string | null, q: URLSearchParams): Promise<string> {
  const account = needPerson(actor), g = on(w.env), hash = await sha256(q.get("state") ?? "");
  const c = (await w.db.all<ConnectionRow>("SELECT * FROM connections WHERE tenant_id = ?1 AND status = 'pending' AND account_id = ?2", account)).find((x) => JSON.parse(x.data ?? "{}").start?.state === hash);
  const start = c && JSON.parse(c.data!).start;
  // The same person, in the same browser, within ten minutes, once. Otherwise someone could be led to connect their account to a stranger's wedding.
  if (!c || start.session !== session || start.until < Date.now()) throw new Refusal("That sign-in was not started here, or took too long. Please try again.", 400);
  const service = c.kind as Service, stop = async (why: string) => {
    await w.db.batch([c.approved_at ? w.db.prepare("UPDATE connections SET status = 'broken', secret = NULL, data = json_remove(data, '$.start'), problem = ?3 WHERE tenant_id = ?1 AND id = ?2", c.id, why) : w.db.prepare("DELETE FROM connections WHERE tenant_id = ?1 AND id = ?2", c.id)]);
    return why;
  };
  const claimed = await w.db.run("UPDATE connections SET data = json_remove(data, '$.start') WHERE tenant_id = ?1 AND id = ?2 AND json_extract(data, '$.start.state') = ?3", c.id, hash);
  if (!claimed) throw new Refusal("That sign-in was already used.", 409);
  if (q.get("error") || !q.get("code")) return stop("You did not allow access, so nothing was connected.");
  const verifier = await unseal<string>(w.env, `${about(w, c.id)}:pkce`, c.secret!);
  const r = await post(g.token, { grant_type: "authorization_code", code: q.get("code")!, client_id: g.id, client_secret: g.secret, redirect_uri: callback(w.env), code_verifier: verifier });
  if (!r.body?.access_token || !r.body.refresh_token) return stop("Google did not complete the sign-in. Please try again.");
  const given = String(r.body.scope ?? "").split(" "), wanted = Object.keys(SERVICES[service].scopes);
  if (!wanted.every((s) => given.includes(s))) { await post(g.revoke, { token: r.body.refresh_token }).catch(() => null); return stop(`${SERVICES[service].name} needs every permission on the list to work, so nothing was connected.`); }
  await w.db.batch([
    w.db.prepare("UPDATE connections SET status = 'active', secret = ?3, scopes = ?4, approved_at = ?5, checked_at = ?5, problem = NULL WHERE tenant_id = ?1 AND id = ?2", c.id, await seal(w.env, about(w, c.id), { access: r.body.access_token, until: Date.now() + (Number(r.body.expires_in) - 60) * 1000, refresh: r.body.refresh_token } satisfies Tokens), JSON.stringify(wanted), new Date().toISOString()),
    w.db.event("service_connected", { service: SERVICES[service].name, how: g.mode === "standin" ? "local stand-in, not Google" : "Google" }),
  ]);
  return "";
}
async function post(url: string, body: Record<string, string>) {
  const r = await fetch(url, { method: "POST", body: new URLSearchParams(body), redirect: "manual", signal: AbortSignal.timeout(8000) });
  return { status: r.status, body: (await r.json().catch(() => null)) as any };
}

export async function active(w: Wedding, service: Service, account: string): Promise<ConnectionRow> {
  const c = await w.db.one<ConnectionRow>("SELECT * FROM connections WHERE tenant_id = ?1 AND id = ?2", idFor(service, account));
  if (c?.status !== "active") throw new Refusal(c?.status === "broken" ? `${SERVICES[service].name} needs reconnecting.` : `Connect ${SERVICES[service].name} first.`, 409);
  return c;
}
export interface Answer { status: number; body: any; etag: string | null }
/** One call to Google for one connection. It renews access when due, and says plainly when access has ended. */
export async function google(w: Wedding, c: ConnectionRow, method: string, path: string, o: { json?: unknown; raw?: BodyInit; type?: string; ifMatch?: string } = {}): Promise<Answer> {
  const g = on(w.env);
  await allow(w, c.id, 200);
  const ended = async (): Promise<never> => {
    await w.db.batch([w.db.prepare("UPDATE connections SET status = 'broken', secret = NULL, problem = 'Access ended at Google.' WHERE tenant_id = ?1 AND id = ?2", c.id), w.db.event("service_ended", { service: c.name })]);
    throw new Refusal(`Access to ${c.name} has ended. Reconnect it to carry on.`, 409);
  };
  const t = await unseal<Tokens>(w.env, about(w, c.id), c.secret!);
  const renew = async () => {
    const r = await post(g.token, { grant_type: "refresh_token", refresh_token: t.refresh, client_id: g.id, client_secret: g.secret });
    if (r.body?.error === "invalid_grant") return ended();
    if (!r.body?.access_token) throw new Refusal(`${c.name} could not be reached. Nothing was changed.`, 502);
    Object.assign(t, { access: r.body.access_token, until: Date.now() + (Number(r.body.expires_in) - 60) * 1000 }); c.secret = await seal(w.env, about(w, c.id), t);
    await w.db.run("UPDATE connections SET secret = ?3 WHERE tenant_id = ?1 AND id = ?2 AND status = 'active'", c.id, c.secret);
  };
  if (t.until <= Date.now()) await renew();
  const base = path.startsWith("/v4/") ? g.sheets : g.api;
  const send = () => fetch(`${base}${path}`, { method, redirect: "manual", signal: AbortSignal.timeout(20_000), headers: { authorization: `Bearer ${t.access}`, ...(o.json ? { "content-type": "application/json" } : o.type ? { "content-type": o.type } : {}), ...(o.ifMatch ? { "if-match": o.ifMatch } : {}) }, body: o.json ? JSON.stringify(o.json) : o.raw });
  let r: Response;
  try { r = await send(); if (r.status === 401) { await r.body?.cancel(); await renew(); r = await send(); } } catch (e) {
    if (e instanceof Refusal) throw e;
    throw new Refusal(`${c.name} did not answer${method === "GET" ? "" : ", so we do not know if it was saved. Trying again is safe"}.`, 502);
  }
  if (r.status === 401) return ended();
  const body = (await r.json().catch(() => null)) as any;
  return { status: r.status, body, etag: body?.etag ?? r.headers.get("etag") };
}
/** For a call that has to work. Google's own words never reach the page. */
export async function must(w: Wedding, c: ConnectionRow, ...rest: Parameters<typeof google> extends [any, any, ...infer R] ? R : never): Promise<Answer> {
  const r = await google(w, c, ...rest);
  if (r.status >= 200 && r.status < 300) return r;
  throw new Refusal(r.status === 403 || r.status === 429 ? `${c.name} refused for now. Nothing was changed.` : `${c.name} could not do that. Nothing was changed.`, 502);
}
export const keepData = (w: Wedding, c: ConnectionRow, data: object) => { c.data = JSON.stringify({ ...JSON.parse(c.data ?? "{}"), ...data }); return w.db.run("UPDATE connections SET data = ?3, checked_at = ?4 WHERE tenant_id = ?1 AND id = ?2", c.id, c.data, new Date().toISOString()); };

export async function checkGoogle(w: Wedding, actor: Actor, id: string): Promise<Result> {
  needPerson(actor);
  const c = await w.db.one<ConnectionRow>("SELECT * FROM connections WHERE tenant_id = ?1 AND id = ?2 AND kind <> 'mcp'", id);
  if (c?.status !== "active") throw new Refusal("That is not connected.", 409);
  const now = new Date();
  if (c.kind === "calendar") await must(w, c, "POST", "/calendar/v3/freeBusy", { json: { timeMin: now.toISOString(), timeMax: new Date(now.getTime() + 3_600_000).toISOString(), items: [{ id: "primary" }] } });
  else await must(w, c, "GET", "/drive/v3/files/generateIds?count=1");
  await w.db.run("UPDATE connections SET checked_at = ?3, problem = NULL WHERE tenant_id = ?1 AND id = ?2", id, now.toISOString());
  return { ok: true, answered: "It answered, and access works." };
}
/** Ends access at Google where we safely can, then forgets the keys. Things already saved in Google stay there. */
export async function endGoogle(w: Wedding, rows: ConnectionRow[]): Promise<boolean> {
  const g = setup(w.env); let all = true;
  for (const c of rows) if (c.secret && c.status === "active" && g.mode !== "off") {
    try { const t = await unseal<Tokens>(w.env, about(w, c.id), c.secret); all = (await post(g.revoke, { token: t.refresh })).status === 200 && all; } catch { all = false; }
  }
  if (rows.length) await w.db.batch(rows.flatMap((c) => [w.db.prepare("DELETE FROM connections WHERE tenant_id = ?1 AND id = ?2", c.id), w.db.event("service_removed", { service: c.name })]));
  return all;
}
export async function removeGoogle(w: Wedding, actor: Actor, id: string): Promise<Result> {
  const account = needPerson(actor), c = await w.db.one<ConnectionRow>("SELECT * FROM connections WHERE tenant_id = ?1 AND id = ?2 AND kind <> 'mcp'", id);
  if (!c) throw new Refusal("That is not connected.", 404);
  if (c.kind === "calendar" && c.account_id !== account && !actor.owner) throw new Refusal("Only the person whose calendar it is can do that.");
  const ended = await endGoogle(w, [c]);
  return { ok: true, note: ended ? "Access has ended. Anything already saved in Google stays there." : "We have forgotten the access. Google did not confirm, so also check your Google account's list of connected apps." };
}
export const digest = (v: unknown) => sha256(canonical(v));

export async function googleView(w: Wedding, actor: Actor) {
  const rows = await w.db.all<ConnectionRow & { person: string | null }>("SELECT c.*, a.name AS person FROM connections c LEFT JOIN accounts a ON a.id = c.account_id WHERE c.tenant_id = ?1 AND c.kind <> 'mcp'"), { mode } = setup(w.env);
  return {
    mode, ready: !!actor.kept && !!actor.account,
    services: (Object.keys(SERVICES) as Service[]).map((s) => ({ service: s, name: SERVICES[s].name, permissions: Object.values(SERVICES[s].scopes), connections: rows.filter((r) => r.kind === s && (r.status !== "pending" || r.account_id === actor.account)).map((r) => { const d = JSON.parse(r.data ?? "{}"); return { id: r.id, status: r.status === "pending" && (d.start?.until ?? 0) < Date.now() ? "unfinished" : r.status, person: r.person, mine: r.account_id === actor.account, problem: r.problem, checkedAt: r.checked_at, link: d.link ?? null, folder: d.folderName ?? null, files: (d.files ?? []).filter((f: any) => f.done).map((f: any) => ({ name: f.name, kind: f.kind, link: f.link, at: f.at })), syncedAt: d.syncedAt ?? null }; }) })),
  };
}
