import { randomToken } from "../../../packages/genesis/src/index.ts";
import { DETAILS, isDetail } from "../../../packages/vow/src/details.ts";
import { KIND_NAMES } from "../../../packages/vow/src/checkup.ts";
import { money, type Result } from "../../../packages/vow/src/types.ts";
import { actorLabel, cleanReason } from "./details.ts";
import { type Actor, Refusal } from "./env.ts";
import { toDecide } from "./watch.ts";
import type { Wedding } from "./wedding.ts";

/**
 * Memory is plain rows: current facts, a history of changes, and preferences. There is no summary,
 * index or vector copy, so correcting or forgetting something leaves nothing behind.
 */
export const TOPICS = ["food", "music", "photos", "flowers", "guests", "travel", "budget", "style", "other"] as const;
const MOST = 8;
const NEEDS: Record<string, string> = { stay: "Rooms for guests", arrivals: "Guest travel" };

export function labelOf(key: string, budget: Map<string, string> = new Map()): string {
  if (isDetail(key)) return DETAILS[key].label;
  const [group, id, field] = key.split(".") as [string, string?, string?];
  if (group === "budget") return `Budget for ${(budget.get(id!) ?? id!).toLowerCase()}, ${field}`;
  if (group === "agreed") return KIND_NAMES[id as keyof typeof KIND_NAMES] ?? id!;
  if (group === "decision") return `Who handles ${(NEEDS[id!] ?? id!).toLowerCase()}`;
  return key.replaceAll("_", " ");
}
export function showValue(key: string, raw: string | null): string | null {
  if (raw === null) return null;
  if (key.startsWith("budget.")) return money(Number(raw));
  try { const v = JSON.parse(raw); return isDetail(key) ? DETAILS[key].show(v as never) : String(v); } catch { return raw; }
}

interface Change { seq: number; key: string; old_value: string | null; new_value: string | null; reason: string | null; source: string; actor: string; at: string; forgotten_at: string | null; last: number }
interface Preference { id: string; topic: string; statement: string | null; source: string; actor: string; at: string; status: "current" | "superseded" | "forgotten"; replaced_by: string | null }
const words = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
const STOP = new Set("the and did does was were why what when who has have had our your for this that with from about change changed".split(" "));

/** The few records that match, each marked as current or as an earlier choice. Never the whole history. */
export async function recall(w: Wedding, ask: { about?: string; words?: string }): Promise<Result> {
  const [changes, prefs, lines, details] = await Promise.all([
    w.db.all<Change>("SELECT c.*, c.seq = (SELECT MAX(seq) FROM changes WHERE tenant_id = ?1 AND key = c.key) AS last FROM changes c WHERE c.tenant_id = ?1 AND c.forgotten_at IS NULL ORDER BY c.seq DESC LIMIT 400"),
    w.db.all<Preference>("SELECT * FROM preferences WHERE tenant_id = ?1 AND status <> 'forgotten' ORDER BY at DESC LIMIT 200"),
    w.db.all<{ id: string; label: string }>("SELECT id, label FROM budget_lines WHERE tenant_id = ?1"), w.details(),
  ]);
  const budget = new Map(lines.map((l) => [l.id, l.label]));
  const want = [...words(`${ask.about ?? ""} ${ask.words ?? ""}`)].filter((x) => !STOP.has(x));
  const score = (text: string) => { const has = [...words(text)]; return want.reduce((n, x) => n + (has.some((h) => h === x || (x.length > 4 && (h.startsWith(x) || x.startsWith(h)) && h.length > 3)) ? 1 : 0), 0); };
  const pick = <T,>(rows: T[], text: (r: T) => string, most: number, now: (r: T) => boolean = () => true) => (want.length ? rows.map((r, i) => ({ r, i, s: score(text(r)) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || Number(now(b.r)) - Number(now(a.r)) || a.i - b.i).slice(0, most).map((x) => x.r) : rows.slice(0, most));
  const history = pick(changes, (c) => `${labelOf(c.key, budget)} ${c.key} ${showValue(c.key, c.new_value)} ${showValue(c.key, c.old_value)} ${c.reason ?? ""} ${c.actor}`, MOST + 1, (c) => !!c.last), liked = pick(prefs, (p) => `${p.topic} ${p.statement} ${p.actor}`, MOST + 1, (p) => p.status === "current");
  const facts = want.length ? pick(details.filter((d) => isDetail(d.key)), (d) => `${labelOf(d.key)} ${d.key}`, 4) : [];
  return {
    ok: true,
    now: facts.map((d) => ({ what: labelOf(d.key), value: showValue(d.key, JSON.stringify(d.value)), since: d.updated_at.slice(0, 10) })),
    history: history.slice(0, MOST).map((c) => ({ what: labelOf(c.key, budget), was: showValue(c.key, c.old_value), became: showValue(c.key, c.new_value), why: c.reason ?? "no reason was recorded", who: c.actor, when: c.at.slice(0, 10), status: c.last ? "this is the current choice" : "replaced later, no longer true" })),
    preferences: liked.slice(0, MOST).map((p) => ({ id: p.id, topic: p.topic, statement: p.statement, who: p.actor, when: p.at.slice(0, 10), status: p.status === "current" ? "current" : "replaced later, no longer true" })),
    changed_by_businesses: await toDecide(w),
    note: `Only matching records are shown. If the reason is not recorded, say so.${history.length > MOST || liked.length > MOST ? " More records match than are shown. Ask again with more exact words before saying there is nothing else." : ""}`,
  };
}

const clean = (v: unknown) => { const s = String(v ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim(); if (s.length < 3 || s.length > 200) throw new Refusal("Use 3 to 200 characters.", 400); return s; };
export function readPreference(body: Record<string, any>) {
  const topic = TOPICS.find((t) => t === body.topic) ?? "other";
  return { topic, statement: clean(body.statement), replaces: body.replaces ? String(body.replaces).slice(0, 40) : null };
}
export async function currentPreference(w: Wedding, id: string) {
  const p = await w.db.one<Preference>("SELECT * FROM preferences WHERE tenant_id = ?1 AND id = ?2 AND status = 'current'", id);
  if (!p) throw new Refusal("That preference has already changed. Look at the list again.", 409);
  return p;
}
export async function savePreference(w: Wedding, actor: Actor, body: Record<string, any>, source: string): Promise<Result> {
  const { topic, statement, replaces } = readPreference(body), id = `pf_${randomToken(9)}`, now = new Date().toISOString();
  if (replaces) await currentPreference(w, replaces);
  const [added] = await w.db.batch([
    // Only one correction of the same preference can win.
    w.db.prepare(`INSERT INTO preferences (tenant_id, id, topic, statement, source, actor, at, status) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, 'current'
      WHERE (?8 IS NULL OR EXISTS (SELECT 1 FROM preferences WHERE tenant_id = ?1 AND id = ?8 AND status = 'current')) AND (SELECT COUNT(*) FROM preferences WHERE tenant_id = ?1) < 300`, id, topic, statement, source, actorLabel(actor), now, replaces),
    ...(replaces ? [w.db.prepare("UPDATE preferences SET status = 'superseded', replaced_by = ?3 WHERE tenant_id = ?1 AND id = ?2 AND status = 'current' AND EXISTS (SELECT 1 FROM preferences WHERE tenant_id = ?1 AND id = ?3)", replaces, id)] : []),
  ]);
  if (!added!.meta.changes) throw new Refusal("That preference could not be saved. Look at the list again.", 409);
  // A wish never replaces another by itself, and never anything that was agreed. Both are said, so the assistant can ask instead of guessing.
  const others = await w.db.all<{ id: string; statement: string }>("SELECT id, statement FROM preferences WHERE tenant_id = ?1 AND topic = ?2 AND status = 'current' AND id <> ?3 ORDER BY at DESC LIMIT 4", topic, id);
  return { ok: true, saved: true, id, changed_nothing_else: "No booking, offer, reply, detail or budget was changed by this.", ...(others.length ? { also_remembered_about_this: others, note: "These still hold. If one of them contradicts the new one, ask which is right." } : {}) };
}

/** Forgets the words, not just the listing: the preference and every earlier version of it, or the past of one detail. */
export async function forget(w: Wedding, body: Record<string, any>): Promise<Result> {
  const id = String(body.id ?? ""), now = new Date().toISOString();
  if (body.kind === "preference") {
    const n = await w.db.run(`WITH RECURSIVE chain(id) AS (SELECT ?2 UNION SELECT p.id FROM preferences p JOIN chain c ON p.replaced_by = c.id WHERE p.tenant_id = ?1)
      UPDATE preferences SET statement = NULL, status = 'forgotten' WHERE tenant_id = ?1 AND id IN (SELECT id FROM chain)`, id);
    if (!n) throw new Refusal("There is nothing to forget.", 404);
    return { ok: true, forgotten: n };
  }
  if (!/^[\w.]{2,60}$/.test(id)) throw new Refusal("Choose something to forget.", 400);
  const n = await w.db.run("UPDATE changes SET old_value = NULL, new_value = NULL, reason = NULL, forgotten_at = ?3 WHERE tenant_id = ?1 AND key = ?2 AND forgotten_at IS NULL", id, now);
  if (!n) throw new Refusal("There is nothing to forget.", 404);
  return { ok: true, forgotten: n };
}

/** Everything the page shows under "What we remember". */
export async function remembered(w: Wedding): Promise<Result> {
  const [changes, prefs, lines] = await Promise.all([
    w.db.all<Change>("SELECT c.*, c.seq = (SELECT MAX(seq) FROM changes WHERE tenant_id = ?1 AND key = c.key) AS last FROM changes c WHERE c.tenant_id = ?1 AND c.forgotten_at IS NULL ORDER BY c.seq DESC LIMIT 100"),
    w.db.all<Preference>("SELECT * FROM preferences WHERE tenant_id = ?1 AND status <> 'forgotten' ORDER BY at DESC LIMIT 100"), w.db.all<{ id: string; label: string }>("SELECT id, label FROM budget_lines WHERE tenant_id = ?1"),
  ]);
  const budget = new Map(lines.map((l) => [l.id, l.label]));
  return {
    ok: true, topics: TOPICS, preferences: prefs,
    changes: changes.map((c) => ({ seq: c.seq, key: c.key, what: labelOf(c.key, budget), was: showValue(c.key, c.old_value), now: showValue(c.key, c.new_value), reason: c.reason, actor: c.actor, source: c.source, at: c.at, current: !!c.last })),
  };
}

/** The couple's own copy of everything held for this wedding. Secrets and hashes are left out. */
export async function exportAll(w: Wedding): Promise<Result> {
  const all = (sql: string) => w.db.all<any>(sql), parse = (rows: any[], ...keys: string[]) => rows.map((r) => ({ ...r, ...Object.fromEntries(keys.map((k) => [k, r[k] ? JSON.parse(r[k]) : r[k]])) }));
  const [details, changes, preferences, guests, budget, answers, vendors, grants, suggestions, proposals, events, sites, members, services, assistants] = await Promise.all([
    w.details(), all("SELECT key, old_value, new_value, reason, source, actor, at, forgotten_at FROM changes WHERE tenant_id = ?1 ORDER BY seq"), all("SELECT id, topic, statement, source, actor, at, status, replaced_by FROM preferences WHERE tenant_id = ?1 ORDER BY at"),
    all("SELECT id, name, household, status, menu, diet, travel, ready_at, needs_room, step_free, room, trip FROM guests WHERE tenant_id = ?1 ORDER BY id"), all("SELECT id, label, planned, spent FROM budget_lines WHERE tenant_id = ?1"),
    all("SELECT kind, id, status, code, total, request, quote, valid_until, recorded_at FROM partner_answers WHERE tenant_id = ?1"), all("SELECT key, name, purpose, site_url, contact FROM vendors WHERE tenant_id = ?1"),
    all("SELECT vendor_key, provider_origin, scopes, created_at, expires_at, revoked_at, last_used_at FROM grants WHERE tenant_id = ?1"), all("SELECT key, state, owner, snooze_until, placement, updated_at FROM suggestions WHERE tenant_id = ?1"),
    all("SELECT id, status, placement, blueprint, created_at, decided_at FROM proposals WHERE tenant_id = ?1"), all("SELECT at, kind, detail FROM events WHERE tenant_id = ?1 ORDER BY seq"), all("SELECT label, kind, status, created_at FROM sites WHERE tenant_id = ?1"),
    all("SELECT a.name, m.role, m.joined_at FROM members m JOIN accounts a ON a.id = m.account_id WHERE m.tenant_id = ?1"),
    all("SELECT kind, name, url, status, scopes, created_at, approved_at FROM connections WHERE tenant_id = ?1"), all("SELECT client_name, scopes, created_at, expires_at, revoked_at, last_used_at FROM oauth_grants WHERE tenant_id = ?1"),
  ]);
  return { ok: true, connected_services: services, assistants, exported_at: new Date().toISOString(), wedding: await w.brand(), details, changes, preferences, guests, budget, agreed: parse(answers, "request", "quote"), businesses: vendors, access_given: parse(grants, "scopes"), suggestions, proposals: parse(proposals, "blueprint"), log: parse(events, "detail"), sites, partners: members };
}
export { cleanReason };
