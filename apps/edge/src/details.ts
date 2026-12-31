import { DETAILS, isDetail, timesFit } from "../../../packages/vow/src/details.ts";
import type { WeddingProfile } from "../../../packages/vow/src/seed.ts";
import { money, type Result } from "../../../packages/vow/src/types.ts";
import type { TenantDb } from "./db.ts";
import { type Actor, Refusal } from "./env.ts";
import type { Wedding } from "./wedding.ts";

export const actorLabel = (a: Actor) => (a.role === "couple" ? (a.subject ?? "couple") : `${a.role}:${a.subject ?? ""}`);
export const cleanReason = (v: unknown) => String(v ?? "").replace(/[<>]/g, "").trim().slice(0, 300) || null;

/** One row of history. */
export const recordChange = (db: TenantDb, c: { key: string; old: string | null; new: string | null; reason: string | null; source: string; actor: string }) =>
  db.prepare("INSERT INTO changes (tenant_id, key, old_value, new_value, reason, source, actor, at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)", c.key, c.old, c.new, c.reason, c.source, c.actor, new Date().toISOString());

/**
 * Changes details one or more at a time. The page says which version it was looking at, so two
 * people editing the same thing get a conflict instead of one silently losing.
 */
export async function saveDetails(w: Wedding, actor: Actor, body: Record<string, any>, source = "page"): Promise<Result> {
  const asked = Array.isArray(body.changes) ? body.changes.slice(0, 16) : [];
  if (!asked.length) throw new Refusal("Nothing to change.", 400);
  const now = new Map((await w.details()).map((d) => [d.key, d]));
  const { profile } = await w.row();
  const next: WeddingProfile = { ...profile };
  const edits: Array<{ key: keyof WeddingProfile; value: unknown; seen: number }> = [];
  for (const c of asked) {
    const key = String(c?.key ?? "");
    if (!isDetail(key)) throw new Refusal("That detail cannot be changed here.", 400);
    let value: unknown;
    try { value = DETAILS[key].parse(c.value); } catch (e) { throw new Refusal(`${DETAILS[key].label}: ${(e as Error).message}`, 400); }
    const current = now.get(key);
    if (JSON.stringify(current?.value) === JSON.stringify(value)) continue;
    if (Number(c.version) !== (current?.version ?? 0)) return { ok: false, code: "conflict", key, reason: `${DETAILS[key].label} was changed by someone else to "${DETAILS[key].show(current?.value as never)}". Look at it again before saving.` };
    (next as any)[key] = value;
    edits.push({ key, value, seen: current?.version ?? 0 });
  }
  if (!edits.length) return { ok: true, changed: [] };
  const odd = timesFit(next);
  if (odd) throw new Refusal(odd, 400);
  const at = new Date().toISOString(), why = cleanReason(body.reason);
  const results = await w.db.batch(edits.flatMap(({ key, value, seen }) => [
    // History first, on the same condition, so a lost race leaves no false history.
    w.db.prepare(`INSERT INTO changes (tenant_id, key, old_value, new_value, reason, source, actor, at) SELECT ?1, ?2, (SELECT value FROM facts WHERE tenant_id = ?1 AND key = ?2), ?3, ?4, ?5, ?6, ?7
      WHERE COALESCE((SELECT version FROM facts WHERE tenant_id = ?1 AND key = ?2), 0) = ?8`, key, JSON.stringify(value), why, source, actorLabel(actor), at, seen),
    w.db.prepare(`INSERT INTO facts (tenant_id, key, value, version, updated_at) VALUES (?1,?2,?3,1,?4)
      ON CONFLICT (tenant_id, key) DO UPDATE SET value = excluded.value, version = facts.version + 1, updated_at = excluded.updated_at WHERE facts.version = ?5`, key, JSON.stringify(value), at, seen),
  ]));
  const saved = edits.filter((_, i) => results[i * 2 + 1]!.meta.changes > 0).map((e) => e.key);
  if (next.travelBudget !== profile.travelBudget) await w.db.run("UPDATE budget_lines SET planned = ?2 WHERE tenant_id = ?1 AND id = 'travel'", next.travelBudget);
  w.forget();
  if (saved.length < edits.length) return { ok: false, code: "conflict", saved, reason: "Someone else changed one of these at the same moment. Look again before saving." };
  return { ok: true, changed: saved, no_longer_fits: await w.conflicts() };
}

/** One budget line. The amount the page showed must still be the amount we hold. */
export async function saveBudget(w: Wedding, actor: Actor, body: Record<string, any>, source = "page"): Promise<Result> {
  const id = String(body.id ?? ""), field = body.field === "spent" ? "spent" : "planned", value = Number(body.value), was = Number(body.was);
  const line = await w.db.one<{ label: string; planned: number; spent: number }>("SELECT label, planned, spent FROM budget_lines WHERE tenant_id = ?1 AND id = ?2", id);
  if (!line) throw new Refusal("There is no such budget line.", 404);
  if (!Number.isSafeInteger(value) || value < 0 || value > 100_000_000) throw new Refusal("Give an amount between £0 and £1,000,000.", 400);
  if (id === "travel" && field === "planned") {
    const d = (await w.details()).find((x) => x.key === "travelBudget");
    if (line.planned !== was) return { ok: false, code: "conflict", reason: `${line.label} is now ${money(line.planned)}. Look at it again before saving.` };
    return saveDetails(w, actor, { changes: [{ key: "travelBudget", value, version: d?.version ?? 0 }], reason: body.reason }, source);
  }
  const [, saved] = await w.db.batch([
    w.db.prepare(`INSERT INTO changes (tenant_id, key, old_value, new_value, reason, source, actor, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE EXISTS (SELECT 1 FROM budget_lines WHERE tenant_id = ?1 AND id = ?9 AND ${field} = ?3)`,
      `budget.${id}.${field}`, was, value, cleanReason(body.reason), source, actorLabel(actor), new Date().toISOString(), id),
    w.db.prepare(`UPDATE budget_lines SET ${field} = ?3 WHERE tenant_id = ?1 AND id = ?2 AND ${field} = ?4`, id, value, was),
  ]);
  if (!saved!.meta.changes) return { ok: false, code: "conflict", reason: `${line.label} is now ${money(line[field])}. Look at it again before saving.` };
  return { ok: true, id, field, value };
}
