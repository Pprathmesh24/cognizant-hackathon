import { canonical, claimedIssuer, sha256, verify } from "../../../packages/genesis/src/index.ts";
import { assess, type Assessment, type FeedEntry, readEntry, subjectOf, type VendorChange } from "../../../packages/vow/src/changes.ts";
import type { AnswerKind } from "../../../packages/vow/src/checkup.ts";
import type { Menu, Result } from "../../../packages/vow/src/types.ts";
import { TenantDb } from "./db.ts";
import { actorLabel, recordChange, saveDetails } from "./details.ts";
import { type Actor, type Env, originOf, Refusal } from "./env.ts";
import { guardedFetch } from "./net.ts";
import { checkService } from "./services.ts";
import { type SiteRow, Wedding } from "./wedding.ts";

/**
 * Finding out that a business changed something, without a page open and without a model.
 * A signed notice is quick but can be lost. The business's public list is the truth, and is
 * read on a schedule. Both arrive at `note`, which stores a change only if it matters here.
 */
const KIND_OF: Record<string, AnswerKind> = { rooms: "rooms", coaches: "travel", venue: "venue", photography: "photography", caterer: "meals" };
const MINUTE = 60_000, SOON = 15 * MINUTE, CALM = 6 * 60 * MINUTE, DAY = 24 * 60 * MINUTE;
interface Row { id: string; vendor_key: string; version: number; subject: string; change: string; via: string; status: string; at: string }

const contextOf = async (w: Wedding, vendor: { key: string; name: string }) => {
  const [{ profile }, answers, guests, vendors] = [await w.row(), await w.answers(), await w.guests(), await w.vendors()];
  return { vendor, profile, answers, guests, names: Object.fromEntries(vendors.filter((v) => KIND_OF[v.key]).map((v) => [KIND_OF[v.key]!, v.name])) };
};

/** Stores one change if it matters to this wedding. Safe to repeat, and in any order. */
async function note(w: Wedding, vendor: { key: string; name: string }, e: FeedEntry, via: "notice" | "check"): Promise<"stored" | "repeated" | "older" | "not affected"> {
  const id = `${vendor.key}:${e.version}`, subject = subjectOf(e.change);
  const same = await w.db.all<Row>("SELECT * FROM vendor_changes WHERE tenant_id = ?1 AND vendor_key = ?2 AND subject = ?3", vendor.key, subject);
  if (same.some((r) => r.id === id)) return "repeated";
  const newer = same.some((r) => r.version > e.version), matters = !!assess(e.change, await contextOf(w, vendor));
  if (!matters && !same.some((r) => r.status === "open")) return "not affected";
  const [saved] = await w.db.batch([
    w.db.prepare("INSERT OR IGNORE INTO vendor_changes (tenant_id, id, vendor_key, version, subject, change, via, status, at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9)", id, vendor.key, e.version, subject, JSON.stringify(e.change), via, newer || !matters ? "replaced" : "open", new Date().toISOString()),
    w.db.prepare("UPDATE vendor_changes SET status = 'replaced', decided_at = ?5 WHERE tenant_id = ?1 AND vendor_key = ?2 AND subject = ?3 AND version < ?4 AND status = 'open'", vendor.key, subject, e.version, new Date().toISOString()),
    w.db.event("business_changed", { from: vendor.name, about: e.change.kind, version: e.version, via, late: newer || undefined }),
  ]);
  return !saved!.meta.changes ? "repeated" : newer ? "older" : "stored";
}

/** A notice from a business. Its signature and address decide, never where the request came from. */
export async function receiveNotice(w: Wedding, body: Record<string, any>): Promise<Result> {
  const token = String(body.notice ?? ""), issuer = token.length < 4000 ? claimedIssuer(token) : null;
  const vendor = (await w.vendors()).find((v) => v.public_key && new URL(v.site_url).origin === issuer);
  const claims = vendor ? await verify(token, JSON.parse(vendor.public_key!)) : null, now = Date.now() / 1000;
  if (!claims || claims.typ !== "notice" || claims.aud !== (await w.origin()) || claims.exp < now || claims.iat > now + 60 || claims.exp - claims.iat > 900 || !w.isOurs(claims.iat)) throw new Refusal("This notice could not be verified, so it was ignored.");
  const entry = readEntry(claims.entry);
  if (!entry || (entry.for && entry.for !== (await sha256(await w.origin())))) throw new Refusal("This notice is not one this site understands.", 400);
  const result = await note(w, vendor!, entry, "notice");
  // A notice never moves the feed's own version. The next check reads the list, so a lost or skipped one is found.
  return { ok: true, result };
}

export interface ChangeView { id: string; from: string; at: string; via: string; assessment: Assessment; hash: string }
/** What each open change means now, worked out from today's records. */
export async function openChanges(w: Wedding): Promise<ChangeView[]> {
  const rows = await w.db.all<Row>("SELECT * FROM vendor_changes WHERE tenant_id = ?1 AND status = 'open' ORDER BY at DESC LIMIT 10"), out: ChangeView[] = [];
  if (!rows.length) return out;
  const vendors = await w.vendors();
  for (const r of rows) {
    const vendor = vendors.find((v) => v.key === r.vendor_key); if (!vendor) continue;
    const assessment = assess(JSON.parse(r.change) as VendorChange, await contextOf(w, vendor));
    if (assessment) out.push({ id: r.id, from: vendor.name, at: r.at, via: r.via, assessment, hash: await sha256(canonical({ id: r.id, assessment })) });
  }
  return out;
}

/** The same changes in words, for the couple's assistant. It can tell them, and cannot decide. */
export const toDecide = async (w: Wedding) => (await openChanges(w)).map((c) => ({ from: c.from, heard: c.at.slice(0, 10), change: c.assessment.title, affects: c.assessment.affected.map((a) => `${a.who}: was ${a.was}, now ${a.now}${a.agreed ? ` (${a.agreed === "booked" ? "booked" : "quoted"})` : ""}`), status: "waiting for the couple, who decide on this page" }));

/** The couple's decision about exactly what they were shown. Only this wedding's own plan changes. */
export async function decideChange(w: Wedding, actor: Actor, body: Record<string, any>): Promise<Result> {
  const c = (await openChanges(w)).find((x) => x.id === String(body.id ?? ""));
  if (!c) throw new Refusal("This change is no longer waiting for you.", 409);
  const settle = (status: "applied" | "dismissed") => w.db.prepare("UPDATE vendor_changes SET status = ?3, decided_at = ?4 WHERE tenant_id = ?1 AND id = ?2 AND status = 'open'", c.id, status, new Date().toISOString());
  if (body.decision === "dismiss") { await w.db.batch([settle("dismissed"), w.db.event("change_decided", { from: c.from, decision: "handled by the couple" })]); return { ok: true }; }
  if (body.decision !== "apply") throw new Refusal("Choose what to do.", 400);
  if (body.hash !== c.hash) return { ok: false, code: "changed", reason: "Something changed since you looked. Read it again before you approve." };
  const p = c.assessment.proposal, why = c.assessment.title;
  if (!p) throw new Refusal("There is nothing to approve here.", 409);
  const seen = new Map((await w.details()).map((d) => [d.key, d.version]));
  if (p.kind === "back") {
    const r = await saveDetails(w, actor, { changes: [{ key: "menusGone", value: (await w.row()).profile.menusGone.filter((m) => m !== p.item), version: seen.get("menusGone") ?? 0 }], reason: why }, "business notice");
    if (!r.ok) return r;
  } else if (p.kind === "day") {
    const r = await saveDetails(w, actor, { changes: [{ key: "endsAt", value: p.endsAt, version: seen.get("endsAt") ?? 0 }, { key: "schedule", value: p.schedule, version: seen.get("schedule") ?? 0 }], reason: why }, "business notice");
    if (!r.ok) return r;
  } else {
    const to = p.options.find((o) => o.to === body.to); if (!to) throw new Refusal("Choose one of the other mains.", 400);
    const gone = [...new Set([...(await w.row()).profile.menusGone, p.item])] as Menu[], at = new Date().toISOString();
    await w.db.batch([
      w.db.prepare("UPDATE guests SET menu = CASE WHEN diet IN ('vegetarian','vegan') THEN 'garden' ELSE ?3 END WHERE tenant_id = ?1 AND menu = ?2 AND status = 'yes'", p.item, to.to),
      w.db.prepare("UPDATE weddings SET rsvp_version = rsvp_version + 1, rsvp_changed_at = ?2 WHERE tenant_id = ?1", at),
      recordChange(w.db, { key: `menu.${p.item}`, old: JSON.stringify(`${to.moves.reduce((n, m) => n + m.guests, 0)} guests chose ${p.item}`), new: JSON.stringify(`Moved to ${to.moves.map((m) => `${m.menu} (${m.guests})`).join(" and ")}`), reason: why, source: "business notice", actor: actorLabel(actor) }),
    ]);
    w.forget();
    await saveDetails(w, actor, { changes: [{ key: "menusGone", value: gone, version: seen.get("menusGone") ?? 0 }], reason: why }, "business notice");
  }
  await w.db.batch([settle("applied"), w.db.event("change_decided", { from: c.from, decision: "approved" })]);
  w.forget();
  return { ok: true, no_longer_fits: await w.conflicts() };
}

/** Everything some wedding still relies on. Worked out from live agreements, so an old one stops being watched by itself. */
const WATCHED = `SELECT v.tenant_id, v.key, v.name, v.site_url, v.peer_url FROM vendors v
  JOIN tenants t ON t.id = v.tenant_id AND t.expires_at > ?1 JOIN facts d ON d.tenant_id = v.tenant_id AND d.key = 'date' AND json_extract(d.value, '$') >= substr(?1, 1, 10)
  WHERE v.status = 'connected' AND (v.key LIKE 'ext_%' OR v.key = 'caterer' OR EXISTS (SELECT 1 FROM partner_answers a WHERE a.tenant_id = v.tenant_id AND a.kind = CASE v.key WHEN 'coaches' THEN 'travel' ELSE v.key END AND (a.status = 'booked' OR a.valid_until > ?1)))`;
interface Feed { id: string; scope: string; url: string; kind: "feed" | "site" | "service"; version: number; etag: string | null; digest: string | null; quiet: number; fails: number }

/** Brings the list of feeds up to date: one for each public address, one for each wedding's own outside service. */
async function refreshList(env: Env, at: string) {
  const watched = (await env.DB.prepare(`SELECT DISTINCT site_url FROM (${WATCHED})`).bind(at).all<{ site_url: string }>()).results.map((r) => new URL(r.site_url).href);
  const own = (await env.DB.prepare("SELECT c.id, c.tenant_id FROM connections c JOIN tenants t ON t.id = c.tenant_id AND t.expires_at > ? WHERE c.kind = 'mcp' AND c.status = 'active'").bind(at).all<{ id: string; tenant_id: string }>()).results;
  const want = JSON.stringify([...watched.map((url) => ({ id: `public ${url}`, scope: "public", url, kind: "feed" })), ...own.map((c) => ({ id: `${c.tenant_id} ${c.id}`, scope: c.tenant_id, url: c.id, kind: "service" }))]);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM feeds WHERE id NOT IN (SELECT json_extract(value, '$.id') FROM json_each(?))").bind(want),
    env.DB.prepare("INSERT OR IGNORE INTO feeds (id, scope, url, kind, next_at) SELECT json_extract(value,'$.id'), json_extract(value,'$.scope'), json_extract(value,'$.url'), json_extract(value,'$.kind'), ?2 FROM json_each(?1)").bind(want, at),
  ]);
}

/** Only the weddings one change could touch, picked by the database before any of them is loaded. */
async function touched(env: Env, site: string, e: FeedEntry, at: string, most: number) {
  const c = e.change, more = c.kind === "hours" ? "AND w.key = 'venue' AND EXISTS (SELECT 1 FROM facts f WHERE f.tenant_id = w.tenant_id AND f.key = 'date' AND json_extract(f.value,'$') = ?4)"
    : c.kind === "menu" ? "AND w.key = 'caterer' AND (EXISTS (SELECT 1 FROM guests g WHERE g.tenant_id = w.tenant_id AND g.status = 'yes' AND g.menu = ?4) OR EXISTS (SELECT 1 FROM facts f, json_each(f.value) m WHERE f.tenant_id = w.tenant_id AND f.key = 'menusGone' AND m.value = ?4))" : "AND ?4 = ''";
  const { results } = await env.DB.prepare(`SELECT w.tenant_id, w.key, w.name, s.label, t.created_at AS since FROM (${WATCHED}) w JOIN sites s ON s.tenant_id = w.tenant_id AND s.kind = 'wedding' JOIN tenants t ON t.id = w.tenant_id
    WHERE w.site_url = ?2 AND NOT EXISTS (SELECT 1 FROM vendor_changes x WHERE x.tenant_id = w.tenant_id AND x.id = w.key || ':' || ?3) ${more} LIMIT 200`)
    .bind(at, site, String(e.version), c.kind === "hours" ? c.date : c.kind === "menu" ? c.item : "").all<{ tenant_id: string; key: string; name: string; label: string; since: string }>();
  // A change for one event names it by its address. An older one was for whoever had the address before.
  const mine = []; for (const r of results) if (!e.for || (e.at >= r.since && (await sha256(originOf(env, r.label))) === e.for)) mine.push(r);
  return { now: mine.slice(0, most), left: Math.max(0, mine.length - most) };
}
const load = async (env: Env, tenant: string) => { const db = new TenantDb(env.DB, tenant), site = await db.one<SiteRow>("SELECT s.*, t.created_at AS since, t.paused_at FROM sites s JOIN tenants t ON t.id = s.tenant_id WHERE s.tenant_id = ?1 AND s.kind = 'wedding'"); return site && new Wedding(env, db, site); };

export interface Report { feeds: number; checked: number; unchanged: number; changes: number; weddings: number; failed: number; model_calls: 0 }
/** One scheduled round, kept inside the free limits: a few feeds, a few weddings, and the rest next time. */
export async function checkFeeds(env: Env, now = new Date(), most = { feeds: 5, weddings: 3 }): Promise<Report> {
  const at = now.toISOString(), report: Report = { feeds: 0, checked: 0, unchanged: 0, changes: 0, weddings: 0, failed: 0, model_calls: 0 }; let room = most.weddings;
  await refreshList(env, at);
  const due = (await env.DB.prepare("SELECT * FROM feeds WHERE next_at <= ? ORDER BY next_at LIMIT ?").bind(at, most.feeds).all<Feed>()).results; report.feeds = due.length;
  for (const f of due) {
    const next = { ...f, problem: null as string | null, wait: SOON };
    try {
      report.checked++;
      if (f.kind === "service") {
        const w = await load(env, f.scope); if (w) await checkService(w, f.url);
        next.quiet++; report.unchanged++;
      } else {
        const r = await readFeed(env, f, next);
        if (!r.length) { next.quiet++; report.unchanged++; } else next.quiet = 0;
        for (const e of r) {
          const { now: some, left } = await touched(env, f.url, e, at, room);
          for (const t of some) { const w = await load(env, t.tenant_id); room--; if (w && (await note(w, t, e, "check")) === "stored") report.weddings++; }
          if (left) { next.wait = 0; break; } // the rest at the next round, from this same version
          next.version = e.version; report.changes++;
        }
        if (next.version < f.version) next.version = f.version;
      }
      next.fails = 0; if (next.wait) next.wait = Math.min(CALM, SOON * 2 ** Math.min(next.quiet, 6));
    } catch (e) {
      report.failed++; next.fails = f.fails + 1; next.problem = e instanceof Refusal ? e.message.slice(0, 200) : "It could not be read."; next.wait = Math.min(DAY, SOON * 2 ** Math.min(next.fails, 8)); next.etag = f.etag;
      if (!(e instanceof Refusal)) console.error(e);
    }
    await env.DB.prepare("UPDATE feeds SET kind = ?, version = ?, etag = ?, digest = ?, quiet = ?, fails = ?, problem = ?, checked_at = ?, next_at = ? WHERE id = ?")
      .bind(next.kind, next.version, next.wait ? next.etag : null, next.digest, next.quiet, next.fails, next.problem, at, new Date(now.getTime() + next.wait).toISOString(), f.id).run();
  }
  return report;
}

/** New entries from a business's list, oldest first. A site without a list is watched by its published network instead. */
async function readFeed(env: Env, f: Feed, next: Feed): Promise<FeedEntry[]> {
  if (f.kind === "feed") {
    const r = await guardedFetch(env, new URL(`changes.json?after=${f.version}`, f.url).href, { headers: { accept: "application/json", ...(f.etag ? { "if-none-match": f.etag } : {}) } }, { ms: 5000, bytes: 60_000 });
    if (r.status === 304) return [];
    let body: any = null; try { body = JSON.parse(r.text); } catch { /* not a list */ }
    if (r.status === 200 && body?.format === "business-changes/1" && Array.isArray(body.changes)) {
      next.etag = r.headers.get("etag")?.slice(0, 200) ?? null;
      const seen = new Map<number, FeedEntry>(); for (const c of body.changes.slice(0, 50)) { const e = readEntry(c); if (e && e.version > f.version) seen.set(e.version, e); }
      const top = Number(body.version), known = [...seen.values()].sort((a, b) => a.version - b.version);
      // Kinds of change we do not know are passed over, so they are not read again.
      if (!known.length && Number.isSafeInteger(top) && top > f.version && body.changes.length < 50) next.version = top;
      return known;
    }
    if (r.status >= 500) throw new Refusal("It is not answering properly.", 502);
    next.kind = "site"; next.etag = null;
  }
  const r = await guardedFetch(env, new URL("agent-manifest.json", f.url).href, { headers: next.etag ? { "if-none-match": next.etag } : {} }, { ms: 5000, bytes: 200_000 });
  if (r.status === 304) return [];
  if (r.status !== 200) throw new Refusal("Its agent files can't be read.", 502);
  const digest = await sha256(r.text), before = f.digest; next.etag = r.headers.get("etag")?.slice(0, 200) ?? null; next.digest = digest;
  return before && before !== digest ? [{ version: f.version + 1, at: new Date().toISOString(), for: null, change: { kind: "site" } }] : [];
}

/** What this wedding sees about being kept informed. */
export async function watching(w: Wedding) {
  // Public feeds belong to no wedding. Asking through the wedding's own connection lets this share the page's one trip.
  const [vendors, feeds] = await Promise.all([w.vendors(), w.db.all<{ url: string; kind: string; checked_at: string | null; problem: string | null }>("SELECT url, kind, checked_at, problem FROM feeds WHERE scope = 'public' AND EXISTS (SELECT 1 FROM vendors WHERE tenant_id = ?1)")]);
  return vendors.flatMap((v) => { const f = feeds.find((x) => x.url === new URL(v.site_url).href); return f ? [{ name: v.name, how: f.kind === "feed" ? "its list of changes" : "its published agent files", checkedAt: f.checked_at, problem: f.problem }] : []; });
}
