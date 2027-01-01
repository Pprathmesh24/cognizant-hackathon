// Juniper & Rye: an independent caterer on its own Worker and its own database. It shares only
// the official browser runtime and the public protocol with other sites. It imports nothing from
// Vow or Genesis.
import { DEFINITIONS } from "../public/action-definitions.js";
import { DIETS, DISHES, describe, EXTRAS, isBusy, pounds, PRICES, quote } from "./kitchen.mjs";

const DAY = 86_400_000;
const text = (t) => new TextEncoder().encode(t);
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const un64 = (s) => Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
const token = (n = 18) => b64(crypto.getRandomValues(new Uint8Array(n)));
const hash = async (t) => b64(await crypto.subtle.digest("SHA-256", text(t)));
const id = (prefix) => `${prefix}-${[...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const now = () => new Date().toISOString();
const seconds = () => Math.floor(Date.now() / 1000);
const isRef = (v) => typeof v === "string" && /^https?:\/\/[a-z0-9.:-]{3,120}$/.test(v);
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const nice = (s) => String(s).replaceAll("_", " ");
/** On a domain shared with other sites, only the host itself can set a "__Host-" cookie. Elsewhere the names stay as they were. */
const cookieName = (env, name) => (env.SHARED_DOMAIN === "1" ? `__Host-${name}` : name);
const SLOTS = ["11:00", "15:00"], KITCHEN = "Our kitchen, Mill Lane";
class No extends Error {}

const jwkOf = (env) => JSON.parse(env.SIGNING_KEY);
async function signed(env, claims) {
  const key = await crypto.subtle.importKey("jwk", jwkOf(env), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const part = (v) => b64(text(JSON.stringify(v)));
  const body = `${part({ alg: "ES256", typ: "JWT" })}.${part({ iss: env.ORIGIN, iat: seconds(), jti: token(), ...claims })}`;
  return `${body}.${b64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, text(body)))}`;
}

// A person's approval of one exact write: signed by us, short-lived, and used once.
const stable = (v) => (Array.isArray(v) ? `[${v.map(stable).join()}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join()}}` : JSON.stringify(v) ?? "null");
const macKey = async (env) => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", text(`approval:${jwkOf(env).d}`)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
async function approve(env, what) {
  const body = b64(text(JSON.stringify({ ...what, id: token(), until: seconds() + 600 })));
  return `${body}.${b64(await crypto.subtle.sign("HMAC", await macKey(env), text(body)))}`;
}
async function approved(env, given, what) {
  try {
    const [body, mac] = String(given ?? "").split(".");
    if (!(await crypto.subtle.verify("HMAC", await macKey(env), un64(mac), text(body)))) return null;
    const a = JSON.parse(new TextDecoder().decode(un64(body)));
    return a.until > seconds() && a.who === what.who && a.action === what.action && a.input === what.input ? a.id : null;
  } catch { return null; }
}

const quoteRow = async (c) => {
  const row = await c.db.prepare("SELECT * FROM quotes WHERE id = ?").bind(String(c.args.quote_id)).first();
  if (!row || row.event_ref !== c.ref) throw new No("We have no such quote for this event.");
  return row;
};
const receipt = async (c, row, more) => (isRef(row.event_ref) ? { meal_receipt: await signed(c.env, { typ: "receipt", aud: row.event_ref, exp: seconds() + 21 * 86_400, kind: "meals", id: row.id, request: JSON.parse(row.request), quote: JSON.parse(row.body), total: row.total, valid_until: row.valid_until, ...more }) } : undefined);
// Mains we do not serve now, for one event. An address can pass to another event, so the client's code is compared when we have it. The newest change for each dish decides.
const withdrawn = async (db, ref, code) => (await db.prepare("SELECT item, available, MAX(version) FROM menu_changes WHERE for_ref IS NULL OR (for_ref = ?1 AND (?2 = '' OR client_code IS NULL OR client_code = ?2)) GROUP BY item").bind(ref, String(code ?? "")).all()).results.filter((r) => !r.available).map((r) => r.item);
const named = async (ref) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", text(ref)))].map((b) => b.toString(16).padStart(2, "0")).join("");
const entry = async (r) => ({ version: r.version, at: r.at, ...(r.for_ref ? { for: await named(r.for_ref) } : {}), kind: "menu", item: r.item, available: !!r.available });
const codeIn = (row) => JSON.parse(row.request ?? "{}").client_code ?? "";
// Quotes this desk may see: its own, and those whose request carried the code the client gave us.
const VISIBLE = "event_ref = ?1 AND (desk = ?2 OR (?3 <> '' AND json_extract(request, '$.client_code') = ?3))";
/** Tells a client's site, once. If it is missed, our public list still has it. */
async function tell(env, ref, change) {
  const u = new URL(ref), local = env.ORIGIN.startsWith("http:") && (u.hostname.endsWith(".localhost") || u.hostname === "127.0.0.1");
  if (!local && (u.protocol !== "https:" || u.port || !u.hostname.includes(".") || /^[\d.]+$|(^|\.)(local|internal|localhost)$/.test(u.hostname))) return false;
  const notice = await signed(env, { typ: "notice", aud: ref, exp: seconds() + 600, entry: change });
  try { const r = await fetch(`${ref}/api/vendor-events`, { method: "POST", redirect: "manual", signal: AbortSignal.timeout(4000), headers: { "content-type": "application/json" }, body: JSON.stringify({ notice }) }); await r.body?.cancel(); return r.status === 200; } catch { return false; }
}
async function save(c, q, { ref, request, version = null, asOf = null, source }) {
  const row = { id: id("JR"), event_ref: ref, request: JSON.stringify(request), body: JSON.stringify(q), total: q.total, valid_until: new Date(Date.now() + 21 * DAY).toISOString() };
  await c.db.prepare("INSERT INTO quotes (id, event_ref, day, meals, client_version, as_of, source, request, body, total, valid_until, created_at, desk) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(row.id, ref, q.date, q.meals, version, asOf, source, row.request, row.body, q.total, row.valid_until, now(), c.desk ?? null).run();
  return row;
}

/** New figures from a client's site, checked against our own list of clients. */
async function newTotals(c) {
  if (!c.desk) throw new No("Only our own staff can update a client's quote.");
  const t = c.sly.meal_totals;
  const client = t && isRef(t.event_ref) ? await c.db.prepare("SELECT * FROM clients WHERE desk = ? AND origin = ?").bind(c.desk, t.event_ref).first() : null;
  if (!client) throw new No("No approved totals came back from a client on our list, so nothing was changed.");
  const before = await c.db.prepare(`SELECT meals, total, request FROM quotes WHERE ${VISIBLE} ORDER BY created_at DESC, rowid DESC LIMIT 1`).bind(t.event_ref, c.desk, client.code).first();
  // Totals carry no dietary counts, so those stay as they last told us.
  const was = before?.request ? JSON.parse(before.request) : {};
  const q = quote({ by_menu: t.by_menu, by_diet: was.by_diet, extras: was.extras, date: isDay(t.date) ? t.date : null, withdrawn: await withdrawn(c.db, t.event_ref, client.code) });
  if (!q.ok) throw new No(q.reason);
  if (q.meals !== t.confirmed_meals) throw new No("The client's menu counts do not add up to its total.");
  return { t, client, before, q, request: { ...was, ...t } };
}

const ACTIONS = {
  get_menus: async (c, gone) => (gone = await withdrawn(c.db, c.ref), { ok: true, mains: Object.entries(PRICES).filter(([k]) => !gone.includes(k)).map(([k, p]) => ({ menu: k, dish: DISHES.find((d) => d.id === k).name, per_head: pounds(p) })), also_included: DISHES.filter((d) => !PRICES[d.id]).map((d) => d.name), extras: Object.entries(EXTRAS).map(([k, e]) => ({ id: k, name: e.name, per_head: pounds(e.price) })), plates_made_apart: Object.entries(DIETS).filter(([, d]) => d.price).map(([k, d]) => ({ need: k, extra_per_plate: pounds(d.price) })), rules: "One server for every 12 guests, a kitchen fee, 30 guests minimum, 4% off food from 100 meals." }),
  find_dishes: ({ args }) => {
    const dishes = DISHES.filter((d) => !(args.avoid ?? []).some((a) => d.contains.includes(a)) && (!args.diet || d.diets.includes(args.diet)));
    return { ok: true, dishes: dishes.map((d) => ({ name: d.name, contains: d.contains, suits: d.diets })), caution: "Made in one kitchen that handles nuts, gluten and shellfish. Speak to us about any severe allergy." };
  },
  check_date: ({ args }) => ({ ok: true, date: args.day, free: !isBusy(args.day), ...(isBusy(args.day) ? { reason: "We are already cooking for another wedding that day." } : {}) }),
  quote_menu: async (c) => {
    const { args, sly } = c, req = sly.meal_request;
    const by_menu = req ? req.by_menu : { beef: args.beef, trout: args.trout, garden: args.garden, children: args.children };
    const extras = args.extras ?? (Array.isArray(req?.extras) ? req.extras : []), date = isDay(req?.date ?? args.day) ? (req?.date ?? args.day) : null;
    const by_diet = req?.by_diet ?? Object.fromEntries(Object.keys(DIETS).filter((k) => args[k]).map((k) => [k, args[k]]));
    const q = quote({ by_menu: by_menu ?? {}, by_diet, extras, date, withdrawn: await withdrawn(c.db, c.ref, req?.client_code) });
    if (!q.ok) return q;
    const row = await save(c, q, { ref: c.ref, request: req ? { ...req, extras } : { by_menu, by_diet, extras, date }, version: req?.version, asOf: req?.as_of, source: req ? "counts sent with the request" : "typed counts" });
    return { ok: true, quote_id: row.id, ...describe(q), valid_until: row.valid_until.slice(0, 10), sly_data: req ? await receipt(c, row, { status: "quote" }) : undefined };
  },
  reserve_meal: async (c) => {
    const row = await quoteRow(c), done = (code, repeated) => receipt(c, row, { status: "booked", code }).then((sly_data) => ({ ok: true, simulated: true, code, quote_id: row.id, total: pounds(row.total), repeated, sly_data }));
    const same = await c.db.prepare("SELECT code FROM bookings WHERE quote_id = ? AND status = 'booked'").bind(row.id).first();
    if (same) return done(same.code, true);
    if (row.valid_until < now()) throw new No("That quote has expired. Ask for a new one.");
    const counts = JSON.parse(row.body).counts, gone = (await withdrawn(c.db, row.event_ref, codeIn(row))).find((k) => counts[k] > 0);
    if (gone) throw new No(`We no longer serve the ${gone} main, so this quote no longer holds. Ask for a new one.`);
    if (row.day && isBusy(row.day)) throw new No("We are now cooking for another wedding that day.");
    const code = id("MEAL");
    try {
      // A new booking takes the place of this event's earlier one, in one step.
      await c.db.batch([
        c.db.prepare("UPDATE bookings SET status = 'cancelled' WHERE event_ref = ? AND event_ref <> 'walk-in' AND status = 'booked'").bind(row.event_ref),
        c.db.prepare("INSERT INTO bookings VALUES (?,?,?,'booked',?)").bind(code, row.id, row.event_ref, now()),
      ]);
    } catch { throw new No("This was booked at the same moment by someone else. Look again."); }
    return done(code, false);
  },
  cancel_meal: async (c) => {
    const r = await c.db.prepare("UPDATE bookings SET status = 'cancelled' WHERE code = ? AND event_ref = ? AND status = 'booked'").bind(String(c.args.code), c.ref).run();
    return r.meta.changes ? { ok: true, simulated: true, code: c.args.code, status: "cancelled" } : { ok: false, reason: "We have no live booking with that code for this event." };
  },
  check_tasting: async (c) => {
    const taken = (await c.db.prepare("SELECT slot FROM tastings WHERE visitor = ? AND day = ?").bind(c.visitor, c.args.day).all()).results.map((r) => r.slot);
    return { ok: true, day: c.args.day, free: [0, 1].includes(new Date(c.args.day).getUTCDay()) ? [] : SLOTS.filter((s) => !taken.includes(s)), where: KITCHEN };
  },
  list_tasting_times: async (c) => {
    const first = Math.max(Date.parse(isDay(c.args.from) ? c.args.from : now().slice(0, 10)), Date.parse(now().slice(0, 10)) + DAY), days = Array.from({ length: c.args.days ?? 21 }, (_, i) => new Date(first + i * DAY).toISOString().slice(0, 10));
    const taken = new Set((await c.db.prepare("SELECT day, slot FROM tastings WHERE visitor = ?").bind(c.visitor).all()).results.map((r) => `${r.day} ${r.slot}`));
    // The kitchen is closed to visitors on Sundays and Mondays.
    const slots = days.filter((d) => ![0, 1].includes(new Date(d).getUTCDay())).flatMap((d) => SLOTS.map((slot) => ({ day: d, slot }))).filter((s) => !taken.has(`${s.day} ${s.slot}`));
    return { ok: true, free: slots.slice(0, 12).map((s) => `${s.day} ${s.slot}`), more: Math.max(0, slots.length - 12), where: KITCHEN, sly_data: isRef(c.ref) ? { tasting_offer: await signed(c.env, { typ: "offer", kind: "tasting", aud: c.ref, exp: seconds() + 86_400, slots }) } : undefined };
  },
  book_tasting: async (c) => {
    const { day, slot, people } = c.args;
    if (day <= now().slice(0, 10)) throw new No("Choose a day after today.");
    if ([0, 1].includes(new Date(day).getUTCDay())) throw new No("We hold no tastings on Sundays and Mondays.");
    const done = async (code, repeated) => ({ ok: true, simulated: true, code, day, slot, people, repeated, sly_data: isRef(c.ref) ? { tasting_receipt: await signed(c.env, { typ: "receipt", kind: "tasting", aud: c.ref, exp: seconds() + 21 * 86_400, code, day, slot, people, where: KITCHEN }) } : undefined });
    const same = await c.db.prepare("SELECT code FROM tastings WHERE visitor = ? AND day = ? AND slot = ?").bind(c.visitor, day, slot).first();
    if (same) return done(same.code, true);
    const code = id("TASTE");
    await c.db.batch([...(isRef(c.visitor) ? [c.db.prepare("DELETE FROM tastings WHERE visitor = ?").bind(c.visitor)] : []), c.db.prepare("INSERT INTO tastings VALUES (?,?,?,?,?,?)").bind(code, day, slot, people, c.visitor, now())]);
    return done(code, false);
  },
  requote_client: async (c) => {
    const { t, client, before, q, request } = await newTotals(c);
    const row = await save(c, q, { ref: t.event_ref, request, version: t.version, asOf: t.as_of, source: "latest totals read from the client's site" });
    return { ok: true, quote_id: row.id, client: client.name, ...describe(q), client_version: t.version, as_of: t.as_of, before: before ? { meals: before.meals, total: pounds(before.total) } : null };
  },
};
const REVIEWS = {
  reserve_meal: async (c) => {
    const row = await quoteRow(c), q = JSON.parse(row.body), was = await c.db.prepare("SELECT b.code, b.quote_id, q.request FROM bookings b JOIN quotes q ON q.id = b.quote_id WHERE b.event_ref = ? AND b.event_ref <> 'walk-in' AND b.status = 'booked'").bind(row.event_ref).first();
    return { title: `Reserve dinner with Juniper & Rye: ${pounds(row.total)}`, lines: [`${q.meals} meals${q.date ? ` on ${q.date}` : ""}`, ...(Number.isInteger(JSON.parse(row.request).serve_at) ? [`Dinner served at ${String(Math.floor(JSON.parse(row.request).serve_at / 60)).padStart(2, "0")}:${String(JSON.parse(row.request).serve_at % 60).padStart(2, "0")}`] : []), ...Object.entries(q.counts).filter(([, n]) => n).map(([k, n]) => `${n} ${k}`), ...(q.extras.length ? [`Extras: ${q.extras.map((e) => EXTRAS[e].name).join("; ")}`] : []), `Quote ${row.id}`, ...(was && was.quote_id !== row.id ? [codeIn(was) === codeIn(row) ? `This replaces booking ${was.code}.` : "This replaces an earlier booking made from this address."] : []), "A simulated booking. No money moves."] };
  },
  cancel_meal: async (c) => {
    const b = await c.db.prepare("SELECT b.code, q.meals, q.total FROM bookings b JOIN quotes q ON q.id = b.quote_id WHERE b.code = ? AND b.event_ref = ? AND b.status = 'booked'").bind(String(c.args.code), c.ref).first();
    if (!b) throw new No("We have no live booking with that code for this event.");
    return { title: `Cancel booking ${b.code}?`, lines: [`${b.meals} meals, ${pounds(b.total)}`, "This cannot be undone."] };
  },
  book_tasting: ({ args }) => ({ title: "Book this tasting?", lines: [`${args.day} at ${args.slot}, ${args.people} people`, "Our kitchen, Mill Lane", "A simulated booking."] }),
  requote_client: async (c) => {
    const { client, before, q, t } = await newTotals(c);
    return { title: `Save a new quote for ${client.name}?`, lines: [`${q.meals} meals for ${pounds(q.total)}`, before ? `It was ${before.meals} meals at ${pounds(before.total)}.` : "This is their first quote.", `From their site's version ${t.version}`] };
  },
};
/** A small check of arguments against our own published schema. */
function wrong(schema, v, at = "input") {
  if (schema.type === "object") {
    if (!v || typeof v !== "object" || Array.isArray(v)) return `${at} must be an object`;
    for (const k of Object.keys(v)) if (!Object.hasOwn(schema.properties, k)) return `${k} is not a field here`;
    for (const k of schema.required ?? []) if (v[k] === undefined) return `${k} is missing`;
    for (const [k, x] of Object.entries(v)) { const p = wrong(schema.properties[k], x, k); if (p) return p; }
  } else if (schema.type === "array") {
    if (!Array.isArray(v) || v.length > (schema.maxItems ?? 20)) return `${at} must be a short list`;
    for (const x of v) { const p = wrong(schema.items, x, at); if (p) return p; }
  } else if (schema.type === "integer") { if (!Number.isInteger(v) || v < (schema.minimum ?? -Infinity) || v > (schema.maximum ?? Infinity)) return `${at} must be a whole number in range`; }
  else if (typeof v !== "string" || v.length > 200 || (schema.enum && !schema.enum.includes(v)) || (schema.format === "date" && !isDay(v))) return `${at} is not valid`;
  return null;
}

const HEAD = { "content-type": "application/json", "x-content-type-options": "nosniff", "cache-control": "no-store" };
const OPEN = { "access-control-allow-origin": "*", "cache-control": "no-cache" };
const send = (status, body, headers = {}) => new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...HEAD, ...headers } });
const cookies = (q) => Object.fromEntries((q.headers.get("cookie") ?? "").split(/;\s*/).filter(Boolean).map((c) => c.split(/=(.*)/s).slice(0, 2)));
async function deskOf(q, env) {
  const t = cookies(q)[cookieName(env, "staff")];
  return t ? ((await env.DB.prepare("SELECT desk FROM staff WHERE token_hash = ? AND expires_at > ?").bind(await hash(t), now()).first())?.desk ?? null) : null;
}

/** page: our own pages. shared: another site through the bridge. The -review forms change nothing. */
async function act(q, env, door, name, body) {
  const def = DEFINITIONS.find((d) => d.name === name), shared = door.startsWith("shared"), review = door.endsWith("review");
  if (!def || (shared && def.pageOnly)) throw new No("That is only for our own page.");
  const args = body.args ?? {}, bad = wrong(def.inputSchema, args);
  if (bad) throw new No(`${bad}.`);
  const sly = Object.fromEntries((def.slyData?.reads ?? []).filter((k) => body.sly_data?.[k] !== undefined).map((k) => [k, body.sly_data[k]]));
  const said = sly.event_ref ?? sly.meal_request?.event_ref, own = cookies(q)[cookieName(env, "visitor")], headers = {};
  let visitor = shared ? (isRef(said) ? said : "shared") : own;
  if (!visitor) { visitor = token(12); headers["set-cookie"] = `${cookieName(env, "visitor")}=${visitor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000${env.ORIGIN.startsWith("https") ? "; Secure" : ""}`; }
  const desk = shared ? null : await deskOf(q, env);
  const c = { env, db: env.DB, args, sly, visitor, desk, ref: isRef(said) ? said : "walk-in" };
  if (def.effect === "read") {
    if (review || (q.method === "GET" && def.keepsRecord)) throw new No("That cannot be read this way.");
    return send(200, await ACTIONS[name](c), headers);
  }
  const what = { who: desk ?? visitor, action: name, input: await hash(stable({ args, sly })) };
  if (review) return send(200, { ok: true, ...(await REVIEWS[name](c)), approval: await approve(env, what) }, headers);
  const once = await approved(env, body.approval, what);
  if (!once) throw new No("A person must review this first. Nothing was changed.");
  const claim = await env.DB.prepare("INSERT OR IGNORE INTO requests (scope, key, action, at) VALUES (?,?,?,?)").bind(what.who, once, name, now()).run();
  if (!claim.meta.changes) {
    const first = await env.DB.prepare("SELECT result FROM requests WHERE scope = ? AND key = ?").bind(what.who, once).first();
    return send(200, first?.result ? { ...JSON.parse(first.result), repeated: true } : { ok: false, status: "unknown", reason: "This was already sent and may have happened. Check before trying again." });
  }
  let result;
  try { result = await ACTIONS[name](c); } catch (e) { if (!(e instanceof No)) throw e; result = { ok: false, reason: e.message }; }
  await env.DB.prepare("UPDATE requests SET result = ? WHERE scope = ? AND key = ?").bind(JSON.stringify(result), what.who, once).run();
  return send(200, result, headers);
}

const DOOR = /^\/api\/(page|page-review|shared|shared-review)\/([a-z_]{3,40})$/;
export default {
  async fetch(q, env) {
    const url = new URL(q.url), db = env.DB, door = DOOR.exec(url.pathname);
    try {
      // Plain http for this very host moves to https. Nothing else does, and a write is never repeated.
      if (q.method === "GET" && env.ORIGIN === `https://${url.host}` && url.protocol === "http:") return new Response(null, { status: 308, headers: { location: env.ORIGIN + url.pathname + url.search } });
      if (url.origin !== env.ORIGIN) return send(404, { error: "Unknown host." });
      if (q.method === "GET" && door) {
        // Browsers let only our own pages add this header.
        if (q.headers.get("x-kitchen") !== "1") return send(403, { ok: false, reason: "Requests must come from this site." });
        const read = (n) => { const v = q.headers.get(n); return v ? JSON.parse(new TextDecoder().decode(un64(v))) : {}; };
        return await act(q, env, door[1], door[2], { args: read("x-args"), sly_data: read("x-private") });
      }
      if (q.method === "POST") {
        if (q.headers.get("origin") !== env.ORIGIN) return send(403, { ok: false, reason: "Requests must come from this site." });
        if (url.pathname === "/llm/v1/chat/completions") return await model(q, env);
        const raw = await q.text();
        if (raw.length > 100_000) return send(413, { ok: false, reason: "That is too long." });
        const body = JSON.parse(raw || "{}");
        if (door) return await act(q, env, door[1], door[2], body);
        if (url.pathname === "/api/staff/enter") {
          // Demo sign-in: no password, invented staff. Each sign-in gets its own empty desk.
          const t = token(24);
          await db.prepare("INSERT INTO staff VALUES (?,?,?)").bind(await hash(t), token(9), new Date(Date.now() + DAY).toISOString()).run();
          return send(200, { ok: true }, { "set-cookie": `${cookieName(env, "staff")}=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${env.ORIGIN.startsWith("https") ? "; Secure" : ""}` });
        }
        const desk = await deskOf(q, env);
        if (!desk) return send(403, { ok: false, reason: "Staff only." });
        if (url.pathname === "/api/staff/clients") {
          let peer; try { peer = new URL(String(body.peer_url)); } catch { peer = null; }
          if (!peer || !isRef(peer.origin) || !/^\/[\w-]{1,80}$/.test(peer.pathname)) return send(400, { ok: false, reason: "Paste the wedding's assistant address, such as https://wedding.example/wedding." });
          await db.prepare("INSERT INTO clients (desk, id, origin, peer_url, name, added_at, code) VALUES (?,?,?,?,?,?,?) ON CONFLICT (desk, origin) DO UPDATE SET peer_url = excluded.peer_url, name = excluded.name, code = excluded.code")
            .bind(desk, id("C"), peer.origin, peer.origin + peer.pathname, String(body.name ?? peer.origin).replace(/[<>]/g, "").slice(0, 80), now(), /^[\w-]{1,40}$/.test(String(body.code ?? "")) ? String(body.code) : "").run();
          return send(200, { ok: true });
        }
        if (url.pathname === "/api/staff/proof") {
          // A two-minute, one-use statement of who we are, addressed to one client's site.
          const client = await db.prepare("SELECT origin, code FROM clients WHERE id = ? AND desk = ?").bind(String(body.client), desk).first();
          return client ? send(200, { ok: true, proof: await signed(env, { typ: "access", aud: client.origin, exp: seconds() + 120, code: client.code }) }) : send(404, { ok: false, reason: "No such client." });
        }
        if (url.pathname === "/api/staff/menu") {
          // Only for a client whose own code we hold, and only for that client's event: other demonstrations are not touched.
          const client = await db.prepare("SELECT origin, code FROM clients WHERE id = ? AND desk = ?").bind(String(body.client), desk).first();
          const known = client?.code && (await db.prepare("SELECT 1 AS yes FROM quotes WHERE event_ref = ? AND json_extract(request, '$.client_code') = ? LIMIT 1").bind(client.origin, client.code).first());
          if (!known) return send(200, { ok: false, reason: "Add this client with the code from their site, after they have asked us for a quote." });
          if (!Object.hasOwn(PRICES, body.item) || typeof body.available !== "boolean") return send(400, { ok: false, reason: "Choose one of our mains." });
          const row = await db.prepare("INSERT INTO menu_changes (at, item, available, for_ref, client_code) VALUES (?,?,?,?,?) RETURNING *").bind(now(), body.item, body.available ? 1 : 0, client.origin, client.code).first();
          const told = await tell(env, client.origin, await entry(row));
          return send(200, { ok: true, simulated: true, version: row.version, told, note: told ? "Their website has been told." : "Their website did not answer. It will see this when it next checks our list." });
        }
        return send(404, { ok: false, reason: "Not found." });
      }
      if (q.method === "OPTIONS") return send(204, null, { ...OPEN, "access-control-allow-methods": "GET" });
      if (q.method !== "GET" && q.method !== "HEAD") return send(405, { error: "Method not allowed." });
      if (url.pathname === "/api/staff/state") {
        const desk = await deskOf(q, env);
        if (!desk) return send(200, { staff: false });
        const clients = (await db.prepare("SELECT id, origin, peer_url, name, code FROM clients WHERE desk = ? ORDER BY added_at DESC LIMIT 20").bind(desk).all()).results;
        const lists = clients.length ? await db.batch(clients.map((c) => db.prepare(`SELECT id, meals, client_version, as_of, source, total, created_at FROM quotes WHERE ${VISIBLE} ORDER BY created_at DESC, rowid DESC LIMIT 6`).bind(c.origin, desk, c.code))) : [];
        return send(200, { staff: true, clients: clients.map(({ code, ...c }, i) => ({ ...c, has_code: !!code, quotes: lists[i].results.map((x) => ({ ...x, total: pounds(x.total) })) })) });
      }
      if (url.pathname === "/changes.json") {
        const top = (await db.prepare("SELECT MAX(version) AS v FROM menu_changes").first())?.v ?? 0, etag = `"m${top}"`, headers = { ...OPEN, etag };
        if (q.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
        const rows = (await db.prepare("SELECT * FROM menu_changes WHERE version > ? ORDER BY version LIMIT 50").bind(Math.max(0, Math.floor(Number(url.searchParams.get("after")) || 0))).all()).results;
        return send(200, { format: "business-changes/1", version: top, changes: await Promise.all(rows.map(entry)) }, headers);
      }
      if (url.pathname === "/.well-known/partner-key.json") { const { kty, crv, x, y } = jwkOf(env); return send(200, { version: 1, use: "Verifies signed requests and answers from this origin.", key: { kty, crv, x, y } }, OPEN); }
      return await file(q, env, url);
    } catch (error) {
      if (error instanceof No) return send(200, { ok: false, reason: error.message });
      if (error instanceof SyntaxError) return send(400, { ok: false, reason: "That request could not be read." });
      console.error(error);
      return send(500, { ok: false, reason: "Something went wrong in our kitchen's system." });
    }
  },
  /** Old demo records go after 21 days. */
  async scheduled(_, { DB }) {
    const old = new Date(Date.now() - 21 * DAY).toISOString();
    await DB.batch([
      ...["quotes", "bookings", "tastings"].map((t) => DB.prepare(`DELETE FROM ${t} WHERE created_at <= ?`).bind(old)),
      DB.prepare("DELETE FROM clients WHERE added_at <= ?").bind(old), DB.prepare("DELETE FROM menu_changes WHERE for_ref IS NOT NULL AND at <= ?").bind(old), DB.prepare("DELETE FROM requests WHERE at <= ?").bind(old), DB.prepare("DELETE FROM staff WHERE expires_at <= ?").bind(now()), DB.prepare("DELETE FROM usage WHERE day <= ?").bind(old.slice(0, 10)),
    ]);
  },
};

/** Our own default model, with a daily limit. A visitor's own key never comes here. */
async function model(q, env) {
  const raw = await q.text();
  if (raw.length > 200_000) return send(413, { error: { message: "Request too large." } });
  const { messages, tools, tool_choice, temperature, stream, max_tokens } = JSON.parse(raw), most = Number.isInteger(max_tokens) && max_tokens > 0 ? Math.min(max_tokens, 1000) : 1000;
  const say = (content) => { const m = { id: "notice", created: 0, model: "notice" };
    return stream ? new Response(`data: ${JSON.stringify({ ...m, choices: [{ index: 0, delta: { role: "assistant", content }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } }) : send(200, { ...m, choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }); };
  if (!env.MODEL_BASE) return say("Our assistant has no default model switched on. Add your own key to talk to it. The rest of this page works without it.");
  const add = (key, n) => env.DB.prepare("INSERT INTO usage VALUES (?, ?) ON CONFLICT DO UPDATE SET count = count + excluded.count RETURNING count").bind(key, n), day = now().slice(0, 10);
  const [used, tokens] = (await env.DB.batch([add(day, 1), add(`${day} tokens`, Math.ceil(raw.length / 4) + most)])).map((r) => r.results[0]);
  if (used.count > Number(env.MODEL_DAILY_LIMIT) || tokens.count > Number(env.MODEL_DAILY_TOKENS)) return say("Today's free allowance is used up. Add your own key to carry on.");
  const r = await fetch(`${env.MODEL_BASE}/chat/completions`, { method: "POST", headers: { "content-type": "application/json", ...(env.MODEL_KEY ? { authorization: `Bearer ${env.MODEL_KEY}` } : {}) }, body: JSON.stringify({ model: env.MODEL_NAME, messages, tools, tool_choice, temperature, stream, max_tokens: most }) }).catch(() => null);
  return r?.ok ? new Response(r.body, { headers: { "content-type": r.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } }) : say("Our assistant's model did not answer. Please try again.");
}

async function file(q, env, url) {
  const asset = await env.ASSETS.fetch(new Request(url, { method: q.method }));
  if (!asset.ok) return asset;
  const headers = new Headers(asset.headers), name = url.pathname;
  headers.set("cache-control", "no-cache"); headers.set("referrer-policy", "no-referrer"); headers.set("x-content-type-options", "nosniff");
  if (name.endsWith(".json")) {
    headers.set("access-control-allow-origin", "*"); headers.set("content-type", "application/json");
    const value = await asset.json();
    if (name === "/agent-manifest.json") value.llm_router.base_url = `${env.ORIGIN}/llm/v1`;
    if (name === "/juniper_and_rye.network.json") value.llm_config.model_name = env.MODEL_NAME;
    return new Response(JSON.stringify(value), { headers });
  }
  if ((headers.get("content-type") ?? "").includes("html")) {
    const bridge = name.startsWith("/bridge/"), local = env.ORIGIN.startsWith("https") ? "" : " http://*.localhost:* http://127.0.0.1:*";
    headers.set("content-security-policy", `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src 'self' blob:; connect-src ${bridge ? "'self'" : `'self' https:${local}`}; frame-src https:${local}; object-src 'none'; base-uri 'none'; frame-ancestors ${bridge ? "*" : "'none'"}`);
  }
  return new Response(asset.body, { headers });
}
