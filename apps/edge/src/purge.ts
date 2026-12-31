import { type Env, originOf } from "./env.ts";

export const KEEP_DAYS = 21;
/** Every table that holds a wedding's data. A unit test compares this with the schema. */
export const TENANT_TABLES = ["guests", "sessions", "entry_links", "account_links", "suggestions", "proposals", "vendors", "grants", "used_proofs", "partner_answers", "budget_lines", "events", "facts", "changes", "preferences", "members", "vendor_changes", "passes", "pickup_log", "tasting", "connections", "oauth_secrets", "oauth_grants", "weddings", "sites"];

/** Statements that remove whole weddings: their own rows, saved answers to requests, and what our four demo businesses hold for them. */
export function wipeTenants(env: Env, which: string, ...params: string[]): D1PreparedStatement[] {
  const db = env.DB, [before, after] = originOf(env, "*").split("*") as [string, string];
  const refs = `SELECT ? || label || ? FROM sites WHERE tenant_id IN (SELECT id FROM tenants WHERE ${which})`;
  return [
    db.prepare(`DELETE FROM stock_holds WHERE event_ref IN (${refs})`).bind(before, after, ...params),
    db.prepare(`DELETE FROM partner_bookings WHERE event_ref IN (${refs})`).bind(before, after, ...params),
    db.prepare(`DELETE FROM partner_quotes WHERE event_ref IN (${refs})`).bind(before, after, ...params),
    db.prepare(`DELETE FROM vendor_notices WHERE for_ref IN (${refs})`).bind(before, after, ...params),
    db.prepare(`DELETE FROM feeds WHERE scope IN (SELECT id FROM tenants WHERE ${which})`).bind(...params),
    db.prepare(`DELETE FROM action_log WHERE EXISTS (SELECT 1 FROM sites s WHERE s.tenant_id IN (SELECT id FROM tenants WHERE ${which}) AND action_log.scope LIKE 'partner:%' AND substr(action_log.scope, -length(? || s.label || ?)) = ? || s.label || ?)`).bind(...params, before, after, before, after),
    db.prepare(`DELETE FROM action_log WHERE EXISTS (SELECT 1 FROM tenants t WHERE t.${which} AND substr(action_log.scope, 1, length(t.id) + 3) = 't:' || t.id || ':')`).bind(...params),
    ...TENANT_TABLES.map((t) => db.prepare(`DELETE FROM ${t} WHERE tenant_id IN (SELECT id FROM tenants WHERE ${which})`).bind(...params)),
    db.prepare(`DELETE FROM tenants WHERE ${which}`).bind(...params),
  ];
}

/** Runs once a day in two parts, because the free plan allows 50 database statements in one go: expired demo weddings, then old records of every kind. */
export async function purge(env: Env, now: Date, part: "all" | "weddings" | "records" = "all") {
  const db = env.DB, at = now.toISOString(), ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString(), old = ago(KEEP_DAYS);
  if (part !== "records") await db.batch(wipeTenants(env, "expires_at <= ?", at));
  if (part === "weddings") return;
  const drop = (sql: string, ...v: string[]) => db.prepare(sql).bind(...v);
  // Demo businesses forget after 21 days, unless a kept wedding still has the booking.
  const loose = "event_ref NOT IN (SELECT ? || s.label || ? FROM sites s JOIN tenants t ON t.id = s.tenant_id WHERE t.persistent = 1)", [before, after] = originOf(env, "*").split("*") as [string, string];
  await db.batch([
    drop("DELETE FROM action_log WHERE at <= ?", old),
    drop(`DELETE FROM stock_holds WHERE code IN (SELECT code FROM partner_bookings WHERE created_at <= ? AND ${loose})`, old, before, after),
    drop(`DELETE FROM partner_bookings WHERE created_at <= ? AND ${loose}`, old, before, after),
    drop(`DELETE FROM partner_quotes WHERE created_at <= ? AND ${loose}`, old, before, after),
    drop("DELETE FROM usage WHERE day <= ?", old.slice(0, 10)),
    drop("DELETE FROM ops_counters WHERE hour <= ?", old.slice(0, 13)),
    ...["sessions", "entry_links", "account_sessions", "account_links", "challenges", "used_proofs", "oauth_secrets", "oauth_grants"].map((t) => drop(`DELETE FROM ${t} WHERE expires_at <= ?`, at)),
    drop("DELETE FROM events WHERE at <= ?", ago(400)),
    drop("DELETE FROM changes WHERE at <= ?", ago(1100)),
    drop("DELETE FROM preferences WHERE status <> 'current' AND at <= ?", ago(400)),
  ]);
}
