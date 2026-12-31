import { randomToken, sha256, sign } from "../../../packages/genesis/src/index.ts";
import { minutesOf } from "../../../packages/vow/src/details.ts";
import { type PartnerKey, PARTNERS } from "../../../packages/vow/src/sites.ts";
import { clock, type Result } from "../../../packages/vow/src/types.ts";
import { HOUSE_HOURS, type HouseHours, hoursOn } from "../../../packages/vow/src/venue.ts";
import { type Env, originOf, Refusal } from "./env.ts";
import { guardedFetch } from "./net.ts";

/** The businesses' side: a public list of changes with a version, and a signed notice to the event concerned. */
interface Row { version: number; at: string; for_ref: string | null; change: string }
/** An event is named only by a hash, so the public list does not say who the customers are. */
const shown = async (r: Row) => ({ version: r.version, at: r.at, ...(r.for_ref ? { for: await sha256(r.for_ref) } : {}), ...(JSON.parse(r.change) as object) });

export async function changeFeed(env: Env, partner: PartnerKey, request: Request, url: URL): Promise<Response> {
  const top = (await env.DB.prepare("SELECT MAX(version) AS v FROM vendor_notices WHERE partner = ?").bind(partner).first<{ v: number | null }>())?.v ?? 0, tag = `"v${top}"`;
  const headers = { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-cache", etag: tag, "x-content-type-options": "nosniff" };
  if (request.headers.get("if-none-match") === tag) return new Response(null, { status: 304, headers });
  const after = Math.max(0, Math.floor(Number(url.searchParams.get("after")) || 0));
  const { results } = await env.DB.prepare("SELECT version, at, for_ref, change FROM vendor_notices WHERE partner = ? AND version > ? ORDER BY version LIMIT 50").bind(partner, after).all<Row>();
  return new Response(JSON.stringify({ format: "business-changes/1", about: "An extension of ours, not part of the agentic web specification.", version: top, changes: await Promise.all(results.map(shown)) }), { headers });
}

/** The house's hours on a day, for one event: the newest change that applies, or the usual hours. */
export async function houseHours(env: Env, day: string, ref: string): Promise<HouseHours> {
  const r = await env.DB.prepare("SELECT change FROM vendor_notices WHERE partner = 'venue' AND subject = ? AND (for_ref IS NULL OR for_ref = ?) ORDER BY version DESC LIMIT 1").bind(`hours:${day}`, ref).first<{ change: string }>();
  if (!r) return hoursOn(day);
  const c = JSON.parse(r.change); return { opens: HOUSE_HOURS.opens, closes: minutesOf(c.closes), music_ends: minutesOf(c.music_ends) };
}

/** Our own staff change one event's closing time. The quote or booking code names the event, as it would at a real desk. */
export async function changeHours(env: Env, body: Record<string, any>): Promise<Result> {
  const code = String(body.code ?? "").trim().toUpperCase();
  if (!/^(FH|HOUSE)-[A-Z0-9]{6}$/.test(code)) throw new Refusal("Give the quote or booking code, such as FH-4F2K9Q.", 400);
  const row = await env.DB.prepare("SELECT q.event_ref, q.day FROM partner_quotes q WHERE q.partner = 'venue' AND (q.id = ?1 OR q.id = (SELECT quote_id FROM partner_bookings WHERE partner = 'venue' AND code = ?1))").bind(code).first<{ event_ref: string; day: string }>();
  if (!row) throw new Refusal("We have no quote or booking with that code.", 404);
  let closes: number; try { closes = minutesOf(body.closes); } catch (e) { throw new Refusal((e as Error).message, 400); }
  if (closes < 17 * 60) throw new Refusal("We never close before 17:00.", 400);
  const change = { kind: "hours", date: row.day, closes: clock(closes), music_ends: clock(closes - 30) }, at = new Date().toISOString();
  const saved = await env.DB.prepare("INSERT INTO vendor_notices (partner, version, at, for_ref, subject, change) SELECT 'venue', COALESCE(MAX(version), 0) + 1, ?, ?, ?, ? FROM vendor_notices WHERE partner = 'venue' RETURNING version")
    .bind(at, row.event_ref, `hours:${row.day}`, JSON.stringify(change)).first<{ version: number }>();
  const told = await tell(env, "venue", row.event_ref, await shown({ version: saved!.version, at, for_ref: row.event_ref, change: JSON.stringify(change) }));
  return { ok: true, simulated: true, ...change, version: saved!.version, told, note: told ? "Their website has been told." : "Their website did not answer. It will see the change when it next checks our list." };
}

/** A signed notice, sent once. If it is lost, the public list still has the change. */
async function tell(env: Env, partner: PartnerKey, ref: string, entry: object): Promise<boolean> {
  if (!/^https?:\/\//.test(ref)) return false;
  const now = Math.floor(Date.now() / 1000), key = (JSON.parse(env.PARTNER_KEYS) as Record<PartnerKey, JsonWebKey>)[partner];
  const notice = await sign({ typ: "notice", iss: originOf(env, PARTNERS[partner].host), aud: ref, iat: now, exp: now + 600, jti: randomToken(), entry }, key);
  try { return (await guardedFetch(env, `${ref}/api/vendor-events`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ notice }) }, { ms: 4000, bytes: 4000 })).status === 200; } catch { return false; }
}
