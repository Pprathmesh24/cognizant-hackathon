import { randomToken } from "../../../packages/genesis/src/index.ts";
import { clock, type Result } from "../../../packages/vow/src/types.ts";
import type { TenantDb } from "./db.ts";
import { type Actor, originOf, Refusal } from "./env.ts";
import { entryLink } from "./sessions.ts";
import type { Call, Wedding } from "./wedding.ts";

/** Help with pick-ups for a limited time. The pass is looked up on every call, so ending it works at once. */
export interface Pass { id: string; name: string; trips: string; starts_at: string; ends_at: string; revoked_at: string | null }
export const livePass = (db: TenantDb, id: string | null, now = new Date().toISOString()) =>
  db.one<Pass>("SELECT * FROM passes WHERE tenant_id = ?1 AND id = ?2 AND revoked_at IS NULL AND starts_at <= ?3 AND ends_at > ?3", id ?? "", now);

export async function givePass(w: Wedding, body: Record<string, any>): Promise<Result> {
  const name = String(body.name ?? "").trim(), trips = (await w.answers()).coach?.quote.trips ?? [], when = body.when === "day" ? "day" : "now", hours = Number(body.hours ?? 24);
  if (!/^[\p{L}][\p{L} ]{0,23}$/u.test(name)) throw new Refusal("Give the helper's first name.", 400);
  if (!trips.length) throw new Refusal("There are no pick-ups yet. Ask the coach firm for a quote first.", 409);
  const asked = (Array.isArray(body.trips) ? body.trips.map(String) : trips.map((t) => t.id)).filter((id: string) => trips.some((t) => t.id === id));
  if (!asked.length) throw new Refusal("Choose at least one pick-up.", 400);
  if (when === "now" && !(hours > 0 && hours <= 72)) throw new Refusal("Choose up to 72 hours.", 400);
  const day = (await w.row()).profile.date, now = Date.now();
  const [from, to] = when === "day" ? [`${day}T00:00:00.000Z`, `${day}T23:59:59.000Z`] : [new Date(now).toISOString(), new Date(now + hours * 3_600_000).toISOString()];
  if (Date.parse(to) <= now) throw new Refusal("That day has passed.", 400);
  if (((await w.db.one<{ n: number }>("SELECT COUNT(*) AS n FROM passes WHERE tenant_id = ?1 AND revoked_at IS NULL AND ends_at > ?2", new Date(now).toISOString()))?.n ?? 0) >= 5) throw new Refusal("Five helpers is the most at one time.", 409);
  const id = `ps_${randomToken(9)}`, label = (await w.row()).label;
  await w.db.batch([
    w.db.prepare("INSERT INTO passes (tenant_id, id, name, trips, starts_at, ends_at, created_at) VALUES (?1,?2,?3,?4,?5,?6,?7)", id, name, JSON.stringify(asked), from, to, new Date(now).toISOString()),
    w.db.prepare("UPDATE sites SET version = version + 1 WHERE tenant_id = ?1 AND kind = 'wedding'"), w.db.event("helper_invited", { what: "pick-ups", trips: asked.length, until: to }),
  ]);
  w.forget();
  return { ok: true, id, until: to, link: `${originOf(w.env, label)}/#enter=${await entryLink(w.db, label, "helper", id, (Date.parse(to) - now) / 3_600_000)}` };
}

export async function endPass(w: Wedding, id: string): Promise<Result> {
  const done = await w.db.run("UPDATE passes SET revoked_at = ?3 WHERE tenant_id = ?1 AND id = ?2 AND revoked_at IS NULL", id, new Date().toISOString());
  if (!done) throw new Refusal("There is no such helper.", 404);
  await w.db.batch([
    ...["sessions", "entry_links"].map((t) => w.db.prepare(`DELETE FROM ${t} WHERE tenant_id = ?1 AND role = 'helper' AND subject = ?2`, id)),
    w.db.prepare("UPDATE sites SET version = version + 1 WHERE tenant_id = ?1 AND kind = 'wedding'"), w.db.event("helper_ended", { what: "pick-ups" }),
  ]);
  w.forget(); return { ok: true };
}

const only = async (call: Call) => {
  const pass = !call.shared && call.actor.role === "helper" ? await livePass(call.w.db, call.actor.subject) : null;
  if (!pass) throw new Refusal("This is only for a pick-up helper whose time has not ended.");
  return pass;
};
/** Times, places and counts. No names, contacts, codes or prices are read here, so none can leak. */
export async function pickupSheet(w: Wedding, pass: Pick<Pass, "trips">) {
  const mine = JSON.parse(pass.trips) as string[], log = await w.db.all<{ trip: string; status: string; late: number; at: string }>("SELECT trip, status, late, at FROM pickup_log WHERE tenant_id = ?1");
  return ((await w.answers()).coach?.quote.trips ?? []).filter((t) => mine.includes(t.id)).map((t) => {
    const l = log.find((x) => x.trip === t.id);
    return { trip: t.id, from: t.from, leaves: clock(t.departs), arrives: clock(t.arrives), passengers: t.passengers, step_free: t.step_free, vehicles: t.vehicles.map((v) => v.name), status: l?.status ?? "not started", minutes_late: l?.late ?? 0, reported_at: l?.at ?? null };
  });
}
export async function getPickupSheet(call: Call): Promise<Result> {
  const pass = await only(call), { profile: p } = await call.w.row();
  return { ok: true, day: p.date, to: `${p.venue}, ${p.place}`, needed_by: clock(p.arriveBy), pickups: await pickupSheet(call.w, pass), your_access_ends: pass.ends_at };
}
const STATUS = { waiting: "waiting for guests", on_the_way: "on the way", arrived: "arrived", late: "running late" } as const;
async function report(call: Call) {
  const pass = await only(call), trip = (await pickupSheet(call.w, pass)).find((t) => t.trip === call.args.trip), status = call.args.status as keyof typeof STATUS;
  if (!trip) throw new Refusal("That pick-up is not one of yours.");
  return { pass, trip, status: STATUS[status], late: status === "late" ? Number(call.args.minutes_late ?? 0) : 0 };
}
export const reviewPickup = async (call: Call) => { const r = await report(call); return { title: "Report this pick-up?", lines: [`From ${r.trip.from}, due to leave ${r.trip.leaves}`, r.late ? `${r.status}, by about ${r.late} minutes` : r.status, "The couple sees this. Nobody else is told."] }; };
export async function reportPickup(call: Call): Promise<Result> {
  const r = await report(call);
  await call.w.db.batch([
    call.w.db.prepare("INSERT INTO pickup_log (tenant_id, trip, status, late, who, at) VALUES (?1,?2,?3,?4,?5,?6) ON CONFLICT (tenant_id, trip) DO UPDATE SET status = excluded.status, late = excluded.late, who = excluded.who, at = excluded.at", r.trip.trip, r.status, r.late, r.pass.name, new Date().toISOString()),
    call.w.db.event("pickup_reported", { status: r.status }),
  ]);
  return { ok: true, trip: r.trip.trip, status: r.status, minutes_late: r.late };
}
export async function passesView(w: Wedding) {
  const now = new Date().toISOString();
  return (await w.db.all<Pass>("SELECT * FROM passes WHERE tenant_id = ?1 ORDER BY created_at DESC LIMIT 10")).map((p) => ({ id: p.id, name: p.name, trips: (JSON.parse(p.trips) as string[]).length, startsAt: p.starts_at, endsAt: p.ends_at, state: p.revoked_at ? "ended" : p.ends_at <= now ? "expired" : p.starts_at > now ? "not started" : "active" }));
}
/** The wedding's network has a pick-up agent only while someone holds a pass. */
export const anyPass = async (w: Wedding) => !!(await w.db.one("SELECT id FROM passes WHERE tenant_id = ?1 AND revoked_at IS NULL AND starts_at <= ?2 AND ends_at > ?2 LIMIT 1", new Date().toISOString()));
export type { Actor };
