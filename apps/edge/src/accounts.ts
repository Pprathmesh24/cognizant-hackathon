import { randomToken, sha256 } from "../../../packages/genesis/src/index.ts";
import { DETAILS } from "../../../packages/vow/src/details.ts";
import type { Result } from "../../../packages/vow/src/types.ts";
import { TenantDb } from "./db.ts";
import { type Env, originOf, Refusal } from "./env.ts";
import { ALGORITHMS, type Attempt, challengeHash, checkCreated, checkSignature, importKey, readAttempt } from "./passkey.ts";
import { startWedding } from "./platform.ts";
import { wipeTenants } from "./purge.ts";
import { cookie, entryLink, readCookie } from "./sessions.ts";

/** Accounts sign in on Vow's own address with a passkey. We never hold a password, an email or a reusable secret. */
const DAY = 86_400_000, FOR = 30 * DAY, RENEW_UNDER = 20 * DAY, AT_MOST = 180 * DAY;
export const FOREVER = "9999-12-31T00:00:00.000Z";
const iso = (ms: number) => new Date(ms).toISOString();
const first = (v: unknown) => { try { return DETAILS.partnerA.parse(v); } catch (e) { throw new Refusal((e as Error).message, 400); } };
type Out = { body: Result; cookies?: string[] };
export interface Me { id: string; name: string }

const cookieFor = (env: Env, token: string, age: number) => cookie(env, "a", token, age);
async function openSession(env: Env, account: string): Promise<string[]> {
  const token = randomToken(), now = Date.now();
  await env.DB.prepare("INSERT INTO account_sessions (token_hash, account_id, created_at, expires_at) VALUES (?,?,?,?)").bind(await sha256(token), account, iso(now), iso(now + FOR)).run();
  return [cookieFor(env, token, FOR / 1000)];
}
/** Who is signed in, and a fresh cookie when the session is due for renewal. */
export async function whoIsAccount(request: Request, env: Env): Promise<{ me: Me | null; hash: string; cookies: string[] }> {
  const token = readCookie(env, request, "a"), hash = token ? await sha256(token) : "", now = Date.now();
  const s = token ? await env.DB.prepare("SELECT a.id, a.name, s.created_at, s.expires_at FROM account_sessions s JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = ? AND s.expires_at > ?").bind(hash, iso(now)).first<any>() : null;
  if (!s) return { me: null, hash, cookies: [] };
  const until = Math.min(now + FOR, Date.parse(s.created_at) + AT_MOST);
  if (Date.parse(s.expires_at) - now > RENEW_UNDER || until <= Date.parse(s.expires_at)) return { me: { id: s.id, name: s.name }, hash, cookies: [] };
  await env.DB.prepare("UPDATE account_sessions SET expires_at = ? WHERE token_hash = ?").bind(iso(until), hash).run();
  return { me: { id: s.id, name: s.name }, hash, cookies: [cookieFor(env, token!, Math.floor((until - now) / 1000))] };
}

const capped = async (request: Request, env: Env, what: string, limit: number) => {
  const day = iso(Date.now()).slice(0, 10), who = (await sha256(`${day}:${request.headers.get("cf-connecting-ip") ?? "local"}`)).slice(0, 24);
  const r = await env.DB.prepare("INSERT INTO usage (day, bucket, count) VALUES (?, ?, 1) ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count").bind(day, `${what}:${who}`).first<{ count: number }>();
  if ((r?.count ?? 0) > limit) throw new Refusal("Too many attempts today. Please try again tomorrow.", 429);
};
async function useChallenge(env: Env, challenge: string, purpose: string) {
  const row = await env.DB.prepare("DELETE FROM challenges WHERE hash = ? AND purpose = ? AND expires_at > ? RETURNING account_id").bind(await challengeHash(challenge), purpose, iso(Date.now())).first<{ account_id: string | null }>();
  if (!row) throw new Refusal("That took too long, or was already used. Please try again.");
  return row.account_id;
}
export async function makeLink(env: Env, purpose: "device" | "partner" | "keep", ids: { account?: string; tenant?: string }, minutes: number) {
  const token = randomToken();
  await env.DB.batch([
    // A new link of the same kind replaces any earlier one.
    env.DB.prepare("DELETE FROM account_links WHERE purpose = ? AND account_id IS ? AND tenant_id IS ?").bind(purpose, ids.account ?? null, ids.tenant ?? null),
    env.DB.prepare("INSERT INTO account_links (token_hash, purpose, account_id, tenant_id, expires_at) VALUES (?,?,?,?,?)").bind(await sha256(token), purpose, ids.account ?? null, ids.tenant ?? null, iso(Date.now() + minutes * 60_000)),
  ]);
  return `${originOf(env, "vow")}/#${purpose}=${token}`;
}
async function takeLink(env: Env, purpose: string, token: unknown) {
  const now = iso(Date.now());
  const row = await env.DB.prepare("UPDATE account_links SET used_at = ? WHERE token_hash = ? AND purpose = ? AND used_at IS NULL AND expires_at > ? RETURNING account_id, tenant_id").bind(now, await sha256(String(token ?? "")), purpose, now).first<{ account_id: string | null; tenant_id: string | null }>();
  if (!row) throw new Refusal("This link has expired or was already used.");
  return row;
}
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789";
const code = () => Array.from({ length: 4 }, () => [...crypto.getRandomValues(new Uint8Array(5))].map((b) => LETTERS[b % LETTERS.length]).join("")).join("-");
async function newCodes(env: Env, account: string) {
  const codes = Array.from({ length: 8 }, code), hashes = await Promise.all(codes.map((c) => sha256(c)));
  return { codes, statements: [env.DB.prepare("DELETE FROM recovery_codes WHERE account_id = ?").bind(account), env.DB.prepare("INSERT INTO recovery_codes (code_hash, account_id) SELECT value, ? FROM json_each(?)").bind(account, JSON.stringify(hashes))] };
}
const deviceName = (v: unknown) => String(v ?? "").replace(/[^\p{L}\p{N} .()-]/gu, "").trim().slice(0, 40) || "This device";
async function storeKey(env: Env, a: Attempt, purpose: string, account: string, device: unknown) {
  const read = await readAttempt(a, { type: "webauthn.create", origin: originOf(env, "vow") });
  const owner = await useChallenge(env, read.challenge, purpose);
  if (owner !== null && owner !== account) throw new Refusal("That passkey was started by someone else.");
  checkCreated(read.auth, read.flags, a.id);
  if (!ALGORITHMS.includes(Number(a.alg))) throw new Refusal("This kind of passkey is not supported.", 400);
  await importKey(String(a.key), Number(a.alg));
  return env.DB.prepare("INSERT INTO passkeys (id, account_id, public_key, alg, sign_count, device, created_at) VALUES (?,?,?,?,?,?,?)").bind(a.id, account, a.key, Number(a.alg), read.count, deviceName(device), iso(Date.now()));
}

export async function accountState(env: Env, me: Me | null) {
  if (!me) return null;
  const [weddings, keys, codes] = await env.DB.batch<any>([
    env.DB.prepare(`SELECT m.role, w.label, (SELECT group_concat(a.name, ' and ') FROM members x JOIN accounts a ON a.id = x.account_id WHERE x.tenant_id = m.tenant_id) AS partners,
      (SELECT json_extract(value, '$') FROM facts f WHERE f.tenant_id = m.tenant_id AND f.key = 'partnerA') AS a, (SELECT json_extract(value, '$') FROM facts f WHERE f.tenant_id = m.tenant_id AND f.key = 'partnerB') AS b,
      (SELECT json_extract(value, '$') FROM facts f WHERE f.tenant_id = m.tenant_id AND f.key = 'date') AS date FROM members m JOIN weddings w ON w.tenant_id = m.tenant_id WHERE m.account_id = ? ORDER BY m.joined_at`).bind(me.id),
    env.DB.prepare("SELECT id, device, created_at, last_used_at FROM passkeys WHERE account_id = ? ORDER BY created_at").bind(me.id),
    env.DB.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE account_id = ? AND used_at IS NULL").bind(me.id),
  ]);
  return { name: me.name, weddings: weddings!.results, passkeys: keys!.results, codesLeft: codes!.results[0].n };
}

/** Everything under /api/account on Vow's own address. */
export async function accountPost(request: Request, env: Env, path: string, body: Record<string, any>): Promise<Out> {
  const { me, hash } = await whoIsAccount(request, env), db = env.DB, now = iso(Date.now());
  const need = () => { if (!me) throw new Refusal("Sign in first.", 401); return me; };
  const mine = async () => {
    const row = await db.prepare("SELECT m.role, m.tenant_id, w.label FROM members m JOIN weddings w ON w.tenant_id = m.tenant_id WHERE m.account_id = ? AND w.label = ?").bind(need().id, String(body.label ?? "")).first<{ role: string; tenant_id: string; label: string }>();
    if (!row) throw new Refusal("That is not one of your weddings.", 404);
    return row;
  };
  switch (path) {
    case "options": {
      await capped(request, env, "passkey", 200);
      const purpose = ["register", "login", "add"].find((p) => p === body.purpose);
      if (!purpose) throw new Refusal("Unknown request.", 400);
      let account: string | null = purpose === "add" ? me?.id ?? null : null;
      if (purpose === "add" && !account) {
        const link = await db.prepare("SELECT account_id FROM account_links WHERE token_hash = ? AND purpose = 'device' AND used_at IS NULL AND expires_at > ?").bind(await sha256(String(body.token ?? "")), now).first<{ account_id: string }>();
        if (!link) throw new Refusal("This link has expired or was already used.");
        account = link.account_id;
      }
      const challenge = randomToken(32);
      await db.prepare("INSERT INTO challenges (hash, purpose, account_id, expires_at) VALUES (?,?,?,?)").bind(await challengeHash(challenge), purpose, account, iso(Date.now() + 300_000)).run();
      const name = account ? (await db.prepare("SELECT name FROM accounts WHERE id = ?").bind(account).first<{ name: string }>())?.name : undefined;
      return { body: { ok: true, challenge, rp: new URL(originOf(env, "vow")).hostname, algorithms: ALGORITHMS, name } };
    }
    case "register": {
      await capped(request, env, "accounts", env.SCHEME === "http" ? 500 : 10);
      const id = `ac_${randomToken(12)}`, name = first(body.name), key = await storeKey(env, body.attempt ?? {}, "register", id, body.device), { codes, statements } = await newCodes(env, id);
      await db.batch([db.prepare("INSERT INTO accounts (id, name, created_at) VALUES (?,?,?)").bind(id, name, now), key, ...statements]);
      return { body: { ok: true, name, recovery_codes: codes }, cookies: await openSession(env, id) };
    }
    case "login": {
      const a = (body.attempt ?? {}) as Attempt, read = await readAttempt(a, { type: "webauthn.get", origin: originOf(env, "vow") });
      await useChallenge(env, read.challenge, "login");
      const key = await db.prepare("SELECT account_id, public_key, alg, sign_count FROM passkeys WHERE id = ?").bind(String(a.id ?? "")).first<any>();
      if (!key || !(await checkSignature(a, read, key.public_key, key.alg))) throw new Refusal("That passkey is not known here.");
      // A counter that goes backwards means the passkey was copied. The condition also covers two sign-ins at once.
      const moved = await db.prepare("UPDATE passkeys SET sign_count = ?, last_used_at = ? WHERE id = ? AND ((sign_count = 0 AND ? = 0) OR sign_count < ?)").bind(read.count, now, a.id, read.count, read.count).run();
      if (!moved.meta.changes) throw new Refusal("That passkey looks copied, so it was refused. Use a recovery code.");
      return { body: { ok: true }, cookies: await openSession(env, key.account_id) };
    }
    case "recover": {
      await capped(request, env, "recover", 20);
      const used = await db.prepare("UPDATE recovery_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL RETURNING account_id").bind(now, await sha256(String(body.code ?? "").trim().toLowerCase())).first<{ account_id: string }>();
      if (!used) throw new Refusal("That code is not valid, or was already used.");
      return { body: { ok: true, next: "Add a passkey on this device." }, cookies: await openSession(env, used.account_id) };
    }
    case "add": {
      let account = me?.id;
      if (!account) account = (await takeLink(env, "device", body.token)).account_id!;
      await (await storeKey(env, body.attempt ?? {}, "add", account, body.device)).run();
      return { body: { ok: true }, cookies: me ? [] : await openSession(env, account) };
    }
    case "device-link": return { body: { ok: true, link: await makeLink(env, "device", { account: need().id }, 10), minutes: 10 } };
    case "codes": { const { codes, statements } = await newCodes(env, need().id); await db.batch(statements); return { body: { ok: true, recovery_codes: codes } }; }
    case "remove-passkey": {
      const done = await db.prepare("DELETE FROM passkeys WHERE id = ? AND account_id = ? AND (SELECT COUNT(*) FROM passkeys WHERE account_id = ?) > 1").bind(String(body.id ?? ""), need().id, need().id).run();
      if (!done.meta.changes) throw new Refusal("Keep at least one passkey.", 409);
      return { body: { ok: true } };
    }
    case "leave": { if (hash) await db.prepare("DELETE FROM account_sessions WHERE token_hash = ?").bind(hash).run(); return { body: { ok: true }, cookies: [cookieFor(env, "", 0)] }; }
    case "leave-everywhere": {
      await db.batch(["account_sessions", "sessions", "entry_links"].map((t) => db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(need().id)));
      return { body: { ok: true }, cookies: [cookieFor(env, "", 0)] };
    }
    case "create": {
      need();
      const made = await startWedding(env, { partner_a: body.partner_a, partner_b: body.partner_b, style: body.style }, need().id);
      return { body: { ok: true, open: made.open } };
    }
    case "keep": {
      // The demo becomes this account's wedding, and every anonymous way in ends.
      const link = await takeLink(env, "keep", body.token), tenant = link.tenant_id!, t = new TenantDb(db, tenant);
      const [kept] = await db.batch([
        db.prepare("UPDATE tenants SET persistent = 1, expires_at = ? WHERE id = ? AND persistent = 0 AND expires_at > ?").bind(FOREVER, tenant, now),
        t.prepare("INSERT INTO members (tenant_id, account_id, role, joined_at) VALUES (?1,?2,'owner',?3)", need().id, now),
        t.prepare("DELETE FROM sessions WHERE tenant_id = ?1 AND role = 'couple'"), t.prepare("DELETE FROM entry_links WHERE tenant_id = ?1 AND role = 'couple'"),
        t.event("kept", {}),
      ]);
      if (!kept!.meta.changes) throw new Refusal("This wedding has expired or is already kept.", 409);
      return { body: { ok: true, open: await openWedding(env, tenant, need()) } };
    }
    case "join": {
      const who = need(), link = await takeLink(env, "partner", body.token), t = new TenantDb(db, link.tenant_id!);
      const done = await t.run("INSERT OR IGNORE INTO members (tenant_id, account_id, role, joined_at) VALUES (?1,?2,'partner',?3)", who.id, now);
      if (!done) throw new Refusal("This wedding already has two partners.", 409);
      await t.event("partner_joined", { name: who.name }).run();
      return { body: { ok: true, open: await openWedding(env, link.tenant_id!, who) } };
    }
    case "open": { const w = await mine(); return { body: { ok: true, open: await openWedding(env, w.tenant_id, need()) } }; }
    case "delete": {
      const { id } = need();
      if (await db.prepare("SELECT 1 FROM members WHERE account_id = ? AND role = 'owner'").bind(id).first()) throw new Refusal("Delete the weddings you own first.", 409);
      await db.batch([...["members", "sessions", "entry_links", "account_links", "account_sessions", "recovery_codes", "challenges", "passkeys"].map((t) => db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).bind(id)), db.prepare("DELETE FROM accounts WHERE id = ?").bind(id)]);
      return { body: { ok: true }, cookies: [cookieFor(env, "", 0)] };
    }
  }
  throw new Refusal("Not found.", 404);
}

/** Carries the account to the wedding's own address with a link that works once, for ten minutes. */
async function openWedding(env: Env, tenant: string, me: Me) {
  const t = new TenantDb(env.DB, tenant), w = await t.one<{ label: string }>("SELECT label FROM weddings WHERE tenant_id = ?1");
  if (!w) throw new Refusal("No such wedding.", 404);
  return `${originOf(env, w.label)}/#enter=${await entryLink(t, w.label, "couple", me.name, 1 / 6, me.id)}`;
}

/** Deletes a kept wedding and everything about it. The owner types its name first. */
export async function deleteWedding(env: Env, tenant: string) {
  await env.DB.batch(wipeTenants(env, "id = ?", tenant));
}
