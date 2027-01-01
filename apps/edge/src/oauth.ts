import { b64url, digestOf, randomToken, sha256, signApproval, checkApproval } from "../../../packages/genesis/src/index.ts";
import { type Actor, type Env, originOf, Refusal } from "./env.ts";
import { keyFor } from "./keys.ts";
import { guardedFetch, publicUrl } from "./net.ts";
import { whoIs } from "./sessions.ts";
import type { Wedding } from "./wedding.ts";

/** What an outside assistant can be allowed to read. Plain words, because the couple reads them. */
export const SCOPES: Record<string, { text: string; delegate: boolean }> = {
  "wedding.schedule": { text: "The date, venue and schedule, and what has changed in them", delegate: true },
  "wedding.meals": { text: "How many meals are confirmed, by dish, and dietary needs as counts", delegate: false },
  "wedding.travel": { text: "How many rooms and pick-ups are needed, as counts", delegate: true },
  "wedding.vendors": { text: "Which businesses are connected, and what is quoted or booked", delegate: false },
  "wedding.budget": { text: "The budget, what is paid and what is still owed", delegate: false },
};
const HOUR = 3_600_000, GRANT_DAYS = 90;
const iso = (ms: number) => new Date(ms).toISOString();
const OPEN = { "access-control-allow-origin": "*", "cache-control": "no-store" };
const fail = (error: string, description: string, status = 400) => Response.json({ error, error_description: description }, { status, headers: OPEN });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const resourceOf = (w: Wedding) => `${originOf(w.env, w.site.label)}/mcp`;

export function oauthMetadata(w: Wedding, path: string): object | null {
  const issuer = originOf(w.env, w.site.label);
  if (path === "/.well-known/oauth-protected-resource" || path === "/.well-known/oauth-protected-resource/mcp") return { resource: `${issuer}/mcp`, authorization_servers: [issuer], scopes_supported: Object.keys(SCOPES), bearer_methods_supported: ["header"], resource_name: "Wedding planning" };
  if (path === "/.well-known/oauth-authorization-server" || path === "/.well-known/openid-configuration") return {
    issuer, authorization_endpoint: `${issuer}/oauth/authorize`, token_endpoint: `${issuer}/oauth/token`, revocation_endpoint: `${issuer}/oauth/revoke`, response_types_supported: ["code"], grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], revocation_endpoint_auth_methods_supported: ["none"], client_id_metadata_document_supported: true, authorization_response_iss_parameter_supported: true, scopes_supported: Object.keys(SCOPES),
  };
  return null;
}

/** The program asking is known only by a document at its own address. We read it, bounded, each time. */
async function readClient(env: Env, id: string) {
  const url = publicUrl(env, id);
  if (url.pathname === "/" || url.href !== id) throw new Refusal("The program asking did not identify itself properly.", 400);
  const r = await guardedFetch(env, id, { headers: { accept: "application/json" } }, { ms: 5000, bytes: 5120 });
  let doc: any; try { doc = JSON.parse(r.text); } catch { doc = null; }
  if (r.status !== 200 || !doc || doc.client_id !== id || !Array.isArray(doc.redirect_uris) || (doc.token_endpoint_auth_method ?? "none") !== "none") throw new Refusal("The program asking did not identify itself properly.", 400);
  return { name: String(doc.client_name ?? url.host).replace(/[^\p{L}\p{N} .,()&'-]/gu, "").slice(0, 60) || url.host, redirects: doc.redirect_uris.map(String) as string[] };
}
const loopback = (u: URL) => u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname);
/** An exact match, except that a program on the person's own computer may use any port. */
function allowedRedirect(asked: string, listed: string[]) {
  if (listed.includes(asked)) { const u = new URL(asked); return u.protocol === "https:" || loopback(u); }
  try { const a = new URL(asked); return loopback(a) && listed.some((l) => { const b = new URL(l); return loopback(b) && a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search; }); } catch { return false; }
}

interface Ask { client: string; name: string; redirect: string; challenge: string; state: string; scopes: string[] }
async function readAsk(w: Wedding, q: URLSearchParams): Promise<Ask> {
  const client = q.get("client_id") ?? "", { name, redirects } = await readClient(w.env, client), redirect = q.get("redirect_uri") ?? "";
  // Until this passes we never redirect, so nobody can use this page to send people elsewhere.
  if (!allowedRedirect(redirect, redirects)) throw new Refusal("The program asked to return to an address it has not listed.", 400);
  if (q.get("response_type") !== "code") throw new Refusal("That kind of request is not supported.", 400);
  if (q.get("code_challenge_method") !== "S256" || !/^[\w-]{43}$/.test(q.get("code_challenge") ?? "")) throw new Refusal("The program asking did not protect its request.", 400);
  if (q.get("resource") !== resourceOf(w)) throw new Refusal("The program asked for a different address than this one.", 400);
  const wanted = (q.get("scope") ?? "").split(" ").filter((s) => Object.hasOwn(SCOPES, s));
  return { client, name, redirect, challenge: q.get("code_challenge")!, state: (q.get("state") ?? "").slice(0, 1000), scopes: wanted.length ? [...new Set(wanted)] : Object.keys(SCOPES) };
}
const page = (title: string, body: string, status = 200, formTo = "") => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title>
<style>body{font:1.05rem/1.6 system-ui,sans-serif;max-width:34rem;margin:3rem auto;padding:0 1.2rem;color:#2a2024;background:#fffaf7}h1{font-size:1.6rem;line-height:1.25}label{display:block;padding:.5rem 0;border-top:1px solid #dccfca}button{font:inherit;padding:.6rem 1.1rem;margin:1rem .6rem 0 0;border-radius:.4rem;border:1px solid #7d2e3b;background:#7d2e3b;color:#fff;cursor:pointer}button.no{background:#fff;color:#7d2e3b}</style><main><h1>${esc(title)}</h1>${body}</main></html>`,
  { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "same-origin", "x-content-type-options": "nosniff", "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${formTo}; frame-ancestors 'none'; base-uri 'none'` } });

/** Who may let an assistant in, and to what. A guest cannot; a friend with a task can share only that kind of thing. */
async function mayGrant(w: Wedding, actor: Actor): Promise<string[]> {
  if (actor.role === "couple") return Object.keys(SCOPES);
  if (actor.role === "delegate" && [...(await w.suggestions()).values()].some((s) => s.owner === actor.subject)) return Object.keys(SCOPES).filter((s) => SCOPES[s]!.delegate);
  return [];
}

export async function authorizePage(request: Request, w: Wedding, url: URL): Promise<Response> {
  const { actor, session } = await whoIs(w.env, request, w.db, w.site.label);
  let ask: Ask; try { ask = await readAsk(w, url.searchParams); } catch (e) { return page("This request cannot continue", `<p>${esc((e as Error).message)}</p>`, 400); }
  const may = await mayGrant(w, actor);
  if (!session || !may.length) return page("Sign in to your wedding first", `<p>${actor.role === "guest" || actor.role === "vendor" ? "Only the couple can connect an assistant to this wedding." : `Open your wedding in another tab, signed in as one of the couple, then reload this page. You can sign in at <a href="${esc(originOf(w.env, "vow"))}/#account">Vow</a>.`}</p>`, 403);
  const offered = ask.scopes.filter((s) => may.includes(s));
  const token = await signApproval({ scope: `oauth:${w.db.tenant}:${session.hash}`, action: "authorize", digest: await digestOf({ ...ask, offered }, {}), jti: randomToken(), exp: Math.floor(Date.now() / 1000) + 600 }, await keyFor(w.env, "approval"));
  const back = new URL(ask.redirect);
  return page(`Let ${ask.name} read your wedding plans?`, `<p>This is for ${esc(await w.brand())}. It can read, and can change nothing. It never sees guest names, contact details or notes.</p>
<p>The program says it is <strong>${esc(ask.name)}</strong>, from <strong>${esc(new URL(ask.client).host)}</strong>. You will be sent back to <strong>${esc(back.host)}</strong>.</p>
<form method="post" action="/oauth/decide"><input type="hidden" name="q" value="${esc(url.searchParams.toString())}"><input type="hidden" name="token" value="${esc(token)}">
${offered.map((s) => `<label><input type="checkbox" name="scope" value="${s}" checked> ${esc(SCOPES[s]!.text)}</label>`).join("")}
<p>Access ends after ${GRANT_DAYS} days, or as soon as you end it on your planning page.</p><button name="choice" value="allow">Allow</button><button class="no" name="choice" value="deny">Don't allow</button></form>`, 200, back.origin);
}

export async function decide(request: Request, w: Wedding): Promise<Response> {
  const form = new URLSearchParams((await request.text()).slice(0, 20_000)), { actor, session } = await whoIs(w.env, request, w.db, w.site.label);
  if (!session) throw new Refusal("Sign in first.", 401);
  const ask = await readAsk(w, new URLSearchParams(form.get("q") ?? "")), may = await mayGrant(w, actor), offered = ask.scopes.filter((s) => may.includes(s));
  const ok = await checkApproval(form.get("token") ?? "", await keyFor(w.env, "approval"), { scope: `oauth:${w.db.tenant}:${session.hash}`, action: "authorize", digest: await digestOf({ ...ask, offered }, {}) }, new Date());
  if (!ok.ok) return page("Please start again", "<p>That page was open too long, or was changed. Start again from the assistant.</p>", 400);
  const back = new URL(ask.redirect); if (ask.state) back.searchParams.set("state", ask.state);
  back.searchParams.set("iss", originOf(w.env, w.site.label));
  const go = () => new Response(null, { status: 303, headers: { location: back.href, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  const scopes = form.getAll("scope").filter((s) => offered.includes(s));
  if (form.get("choice") !== "allow" || !scopes.length) { back.searchParams.set("error", "access_denied"); return go(); }
  const code = randomToken(32), id = `as_${ok.jti.slice(0, 12)}`, now = Date.now();
  const [made] = await w.db.batch([
    // The id comes from the page's own token, so pressing Allow twice makes one grant.
    w.db.prepare("INSERT OR IGNORE INTO oauth_grants (tenant_id, id, client_id, client_name, scopes, role, subject, account_id, created_at, expires_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)", id, ask.client, ask.name, JSON.stringify(scopes), actor.role, actor.subject, actor.account ?? null, iso(now), iso(now + GRANT_DAYS * 24 * HOUR)),
  ]);
  if (!made!.meta.changes) return page("Already decided", "<p>You have already answered this. Start again from the assistant if you need to.</p>", 409);
  await w.db.batch([
    w.db.prepare("INSERT INTO oauth_secrets (tenant_id, secret_hash, grant_id, kind, redirect_uri, challenge, expires_at) VALUES (?1,?2,?3,'code',?4,?5,?6)", await sha256(code), id, ask.redirect, ask.challenge, iso(now + 120_000)),
    w.db.event("assistant_allowed", { to: ask.name, scopes }),
  ]);
  back.searchParams.set("code", code);
  return go();
}

export const revokeGrant = (w: Wedding, id: string) => w.db.batch([
  w.db.prepare("UPDATE oauth_grants SET revoked_at = ?3 WHERE tenant_id = ?1 AND id = ?2 AND revoked_at IS NULL", id, iso(Date.now())), w.db.prepare("DELETE FROM oauth_secrets WHERE tenant_id = ?1 AND grant_id = ?2", id),
]);

async function issue(w: Wedding, grant: { id: string; scopes: string; expires_at: string }): Promise<Response> {
  const access = randomToken(32), refresh = randomToken(32), now = Date.now(), until = Math.min(now + HOUR, Date.parse(grant.expires_at));
  await w.db.batch([
    w.db.prepare("DELETE FROM oauth_secrets WHERE tenant_id = ?1 AND grant_id = ?2 AND (kind = 'access' OR expires_at <= ?3)", grant.id, iso(now)),
    w.db.prepare("INSERT INTO oauth_secrets (tenant_id, secret_hash, grant_id, kind, expires_at) VALUES (?1,?2,?3,'access',?4)", await sha256(access), grant.id, iso(until)),
    w.db.prepare("INSERT INTO oauth_secrets (tenant_id, secret_hash, grant_id, kind, expires_at) VALUES (?1,?2,?3,'refresh',?4)", await sha256(refresh), grant.id, grant.expires_at),
  ]);
  return Response.json({ access_token: access, token_type: "Bearer", expires_in: Math.floor((until - now) / 1000), refresh_token: refresh, scope: (JSON.parse(grant.scopes) as string[]).join(" ") }, { headers: OPEN });
}

export async function tokenEndpoint(request: Request, w: Wedding, path: string): Promise<Response> {
  const f = new URLSearchParams((await request.text()).slice(0, 10_000)), now = iso(Date.now());
  const type = path === "/oauth/revoke" ? "revoke" : f.get("grant_type"), kind = type === "authorization_code" ? "code" : "refresh";
  const secret = f.get(type === "revoke" ? "token" : kind === "code" ? "code" : "refresh_token");
  if (type === "revoke") {
    const s = secret ? await w.db.one<{ grant_id: string }>("SELECT grant_id FROM oauth_secrets WHERE tenant_id = ?1 AND secret_hash = ?2", await sha256(secret)) : null;
    if (s) { await revokeGrant(w, s.grant_id); await w.db.event("assistant_ended", { by: "the assistant" }).run(); }
    return new Response(null, { status: 200, headers: OPEN });
  }
  if (type !== "authorization_code" && type !== "refresh_token") return fail("unsupported_grant_type", "Use authorization_code or refresh_token.");
  if (!secret || (f.get("resource") !== null && f.get("resource") !== resourceOf(w))) return fail(secret ? "invalid_target" : "invalid_request", secret ? "That token is for a different address." : "Something is missing.");
  const row = await w.db.one<any>(`SELECT s.*, g.client_id, g.scopes, g.expires_at AS grant_until, g.revoked_at FROM oauth_secrets s JOIN oauth_grants g ON g.tenant_id = s.tenant_id AND g.id = s.grant_id WHERE s.tenant_id = ?1 AND s.secret_hash = ?2 AND s.kind = ?3`, await sha256(secret), kind);
  const dead = () => fail("invalid_grant", "That code or token is not valid any more.");
  if (!row || row.client_id !== f.get("client_id") || row.revoked_at || row.expires_at <= now || row.grant_until <= now) return dead();
  if (kind === "code") {
    const verifier = f.get("code_verifier") ?? "";
    if (row.redirect_uri !== f.get("redirect_uri") || !/^[\w.~-]{43,128}$/.test(verifier) || b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))) !== row.challenge) return dead();
  }
  const first = await w.db.run("UPDATE oauth_secrets SET used_at = ?3 WHERE tenant_id = ?1 AND secret_hash = ?2 AND used_at IS NULL", await sha256(secret), now);
  // Used twice means somebody else has a copy, so the whole access ends.
  if (!first) { await revokeGrant(w, row.grant_id); await w.db.event("assistant_ended", { by: "a repeated token" }).run(); return dead(); }
  return issue(w, { id: row.grant_id, scopes: row.scopes, expires_at: row.grant_until });
}

export interface Assistant { grant: string; name: string; scopes: string[]; role: "couple" | "delegate" }
/** Checked on every call: the token, its grant, this wedding, and that whoever allowed it still could. */
export async function assistantFrom(request: Request, w: Wedding): Promise<Assistant | null> {
  const token = /^Bearer ([\w-]{20,200})$/.exec(request.headers.get("authorization") ?? "")?.[1], now = iso(Date.now());
  if (!token) return null;
  const g = await w.db.one<any>(`SELECT g.*, t.persistent, m.role AS member FROM oauth_secrets s JOIN oauth_grants g ON g.tenant_id = s.tenant_id AND g.id = s.grant_id JOIN tenants t ON t.id = s.tenant_id LEFT JOIN members m ON m.tenant_id = s.tenant_id AND m.account_id = g.account_id
    WHERE s.tenant_id = ?1 AND s.secret_hash = ?2 AND s.kind = 'access' AND s.expires_at > ?3 AND g.revoked_at IS NULL AND g.expires_at > ?3`, await sha256(token), now);
  if (!g || (g.role === "couple" && g.persistent && !g.member)) return null;
  const may = await mayGrant(w, { role: g.role, subject: g.subject });
  const scopes = (JSON.parse(g.scopes) as string[]).filter((s) => may.includes(s));
  return scopes.length ? { grant: g.id, name: g.client_name, scopes, role: g.role } : null;
}
