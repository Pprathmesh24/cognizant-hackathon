import { isPublicKey, publicPart, randomToken, type Review } from "../../../packages/genesis/src/index.ts";
import { BUDGET_LINES, defaultProfile, seedGuests, type WeddingProfile } from "../../../packages/vow/src/seed.ts";
import { type PartnerKey, PARTNERS } from "../../../packages/vow/src/sites.ts";
import type { Result } from "../../../packages/vow/src/types.ts";
import { TenantDb } from "./db.ts";
import { freeLabels, pickLabel, settle } from "./addresses.ts";
import { type Env, originOf, Refusal } from "./env.ts";
import { entryRow } from "./sessions.ts";

const first = (value: unknown) => {
  const name = String(value ?? "").trim();
  if (!/^[\p{L}][\p{L}' -]{0,23}$/u.test(name)) throw new Refusal("Use first names of up to 24 letters.", 400);
  return name;
};
const ascii = (name: string) => name.normalize("NFKD").replace(/[^a-zA-Z]/g, "").toLowerCase().slice(0, 12) || "us";

export const catererPeer = (env: Env) => `${env.CATERER_URL.replace(/\/$/, "")}/juniper_and_rye`;

export const reviewStart = (args: Record<string, unknown>): Review => ({ title: `Create a website for ${first(args.partner_a)} and ${first(args.partner_b)}?`, lines: ["A private demonstration with invented guests.", "Deleted after 21 days."] });

/** The invented guest list is the same for every demo and belongs to nobody, so it is written out once. */
let invented: string | undefined;
const inventedGuests = () => (invented ??= JSON.stringify(seedGuests()));

/** One private demo wedding: its own tenant, address, guests and budget. */
export async function startWedding(env: Env, args: Record<string, unknown>, account: string | null = null): Promise<Result> {
  const partnerA = first(args.partner_a), partnerB = first(args.partner_b);
  const style = (["dusk", "meadow", "ink"] as const).find((s) => s === args.style) ?? "dusk";
  const day = new Date().toISOString().slice(0, 10);
  // Three trips in all: count and look for a free address, save everything together, then record the answer.
  const [made, free] = await env.DB.batch<any>([env.DB.prepare("INSERT INTO usage (day, bucket, count) VALUES (?, 'weddings', 1) ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count").bind(day), freeLabels(env)]);
  if ((made!.results[0]?.count ?? 0) > 300) throw new Refusal("The demo has made enough weddings for today. Please try tomorrow.", 429);

  const tenant = `t_${randomToken(12)}`;
  const wanted = `${ascii(partnerA)}-${ascii(partnerB)}-${[...crypto.getRandomValues(new Uint8Array(5))].map((b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31]).join("")}`;
  const first_ = await pickLabel(env, wanted, free!.results);
  const profile: WeddingProfile = defaultProfile({ partnerA, partnerB, style });
  if (partnerA !== "Asha" || partnerB !== "Tom") profile.story = ["This is where your story goes. Tell guests how you met.", "Add the moments that matter to you.", "Then say what you hope the day will feel like."];
  const now = new Date();
  const keys = JSON.parse(env.PARTNER_KEYS) as Record<PartnerKey, JsonWebKey>;
  const db = new TenantDb(env.DB, tenant);
  const vendor = (key: PartnerKey, purpose: string, contact: string) => {
    const p = PARTNERS[key], origin = originOf(env, p.host);
    return { key, name: p.brand, purpose, site: `${origin}/`, peer: `${origin}/${p.network}`, contact, pub: JSON.stringify(publicPart(keys[key])) };
  };
  const vendors = [
    vendor("venue", "Venue", "events@fennimore-house.example"), vendor("photography", "Photography", "hello@fox-and-fern.example"),
    vendor("rooms", "Rooms for guests", "groups@lantern-rooms.example"), vendor("coaches", "Guest travel", "desk@meridian-coaches.example"),
  ];
  let token = "";
  const label = await settle(env, wanted, first_, async (label) => {
   const made = await entryRow(db, label, "couple", null, 2, account); token = made.token;
   await db.batch([
    env.DB.prepare("INSERT INTO tenants (id, created_at, expires_at, persistent) VALUES (?,?,?,?)").bind(tenant, now.toISOString(), account ? "9999-12-31T00:00:00.000Z" : new Date(now.getTime() + 21 * 86_400_000).toISOString(), account ? 1 : 0),
    ...(account ? [db.prepare("INSERT INTO members (tenant_id, account_id, role, joined_at) VALUES (?1,?2,'owner',?3)", account, now.toISOString())] : []),
    db.prepare("INSERT INTO sites (tenant_id, label, kind, depth, status, created_at) VALUES (?1,?2,'wedding',1,'active',?3)", label, now.toISOString()),
    db.prepare("INSERT INTO weddings (tenant_id, label, rsvp_changed_at) VALUES (?1,?2,?3)", label, now.toISOString()),
    db.prepare("INSERT INTO facts (tenant_id, key, value, updated_at) SELECT ?1, json_extract(value,'$[0]'), json_extract(value,'$[1]'), ?3 FROM json_each(?2)", JSON.stringify(Object.entries(profile).map(([k, v]) => [k, JSON.stringify(v)])), now.toISOString()),
    db.prepare(`INSERT INTO guests (tenant_id, id, name, household, status, menu, travel, ready_at, needs_room, step_free, wave, simulated_reply, diet)
      SELECT ?1, json_extract(value,'$.id'), json_extract(value,'$.name'), json_extract(value,'$.household'), json_extract(value,'$.status'), json_extract(value,'$.menu'), json_extract(value,'$.travel'), json_extract(value,'$.readyAt'), json_extract(value,'$.needsRoom'), json_extract(value,'$.stepFree'), json_extract(value,'$.wave'), json_extract(value,'$.reply'), json_extract(value,'$.diet') FROM json_each(?2)`, inventedGuests()),
    db.prepare("INSERT INTO budget_lines (tenant_id, id, label, planned, spent) SELECT ?1, json_extract(value,'$.id'), json_extract(value,'$.label'), json_extract(value,'$.planned'), json_extract(value,'$.spent') FROM json_each(?2)", JSON.stringify(BUDGET_LINES)),
    db.prepare("INSERT INTO vendors (tenant_id, key, name, purpose, site_url, peer_url, contact, public_key) SELECT ?1, json_extract(value,'$.key'), json_extract(value,'$.name'), json_extract(value,'$.purpose'), json_extract(value,'$.site'), json_extract(value,'$.peer'), json_extract(value,'$.contact'), json_extract(value,'$.pub') FROM json_each(?2) ORDER BY json_each.key", JSON.stringify(vendors)),
    made.row,
    db.event("created", { label }),
   ]);
  });
  const url = originOf(env, label);
  return { ok: true, website: `${url}/`, open: `${url}/#enter=${token}`, note: account ? "Invented guests. Kept until you delete it." : "Invented guests. Private to you. Deleted after 21 days." };
}

/** Demo only: the next wave of invented guests replies, through the same columns a real reply uses. */
export async function replyWave(db: TenantDb, wave: number): Promise<Result> {
  if (wave !== 2 && wave !== 3) throw new Refusal("Unknown wave.", 400);
  const [changed] = await db.batch([
    db.prepare(`UPDATE guests SET status = json_extract(simulated_reply,'$.status'), menu = json_extract(simulated_reply,'$.menu'), diet = json_extract(simulated_reply,'$.diet'), travel = json_extract(simulated_reply,'$.travel'), ready_at = json_extract(simulated_reply,'$.readyAt'), needs_room = json_extract(simulated_reply,'$.needsRoom'), step_free = json_extract(simulated_reply,'$.stepFree')
      WHERE tenant_id = ?1 AND wave <= ?2 AND status = 'pending'`, wave),
    db.prepare("UPDATE weddings SET rsvp_version = rsvp_version + 1, rsvp_changed_at = ?2 WHERE tenant_id = ?1", new Date().toISOString()),
    db.event("simulated_replies", { wave }),
  ]);
  return { ok: true, replies: changed?.meta.changes ?? 0 };
}

export interface NewVendor { site_url?: unknown; network?: unknown; name?: unknown; purpose?: unknown; public_key?: unknown }

/** Saves a site the couple's browser has already loaded and checked. The server never fetches it. */
export async function connectVendor(env: Env, db: TenantDb, input: NewVendor): Promise<Result> {
  let url: URL;
  try { url = new URL(String(input.site_url)); } catch { throw new Refusal("Give the site's full address.", 400); }
  const local = env.SCHEME === "http" && (url.hostname.endsWith(".localhost") || ["localhost", "127.0.0.1"].includes(url.hostname));
  if (!(url.protocol === "https:" || local) || url.username || url.password || url.search || url.hash) throw new Refusal("The address must be a plain https link.", 400);
  const network = String(input.network ?? "");
  if (!/^[\w-]{1,80}$/.test(network)) throw new Refusal("That site has no usable network name.", 400);
  const purpose = ["catering", "rooms", "travel", "photography", "venue", "other"].find((p) => p === input.purpose);
  if (!purpose) throw new Refusal("Say what this site is for.", 400);
  const name = String(input.name ?? "").replace(/[^\p{L}\p{N} &'.,-]/gu, "").trim().slice(0, 60) || url.hostname;
  const key = input.public_key ? (isPublicKey(input.public_key) ? JSON.stringify(publicPart(input.public_key)) : null) : null;
  const base = url.href.endsWith("/") ? url.href : `${url.href}/`;
  const count = await db.one<{ n: number }>("SELECT COUNT(*) AS n FROM vendors WHERE tenant_id = ?1");
  if ((count?.n ?? 0) >= 12) throw new Refusal("This wedding already has twelve businesses connected.", 409);
  const vendorKey = purpose === "catering" ? "caterer" : `ext_${randomToken(6).replace(/[^a-zA-Z0-9]/g, "x")}`;
  await db.batch([
    // A different caterer must not inherit the last one's access.
    db.prepare("UPDATE grants SET revoked_at = ?3 WHERE tenant_id = ?1 AND vendor_key = ?2 AND revoked_at IS NULL", vendorKey, new Date().toISOString()),
    db.prepare("INSERT OR REPLACE INTO vendors (tenant_id, key, name, purpose, site_url, peer_url, public_key) VALUES (?1,?2,?3,?4,?5,?6,?7)", vendorKey, name, purpose, base, `${base}${network}`, key),
    db.prepare("UPDATE sites SET version = version + 1 WHERE tenant_id = ?1 AND kind = 'wedding'"),
    db.event("connected", { name, purpose, origin: url.origin, can_prove_identity: !!key }),
  ]);
  return { ok: true, key: vendorKey, name, can_prove_identity: !!key };
}
