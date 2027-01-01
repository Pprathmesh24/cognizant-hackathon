import type { Result } from "../../../packages/vow/src/types.ts";
import { type Actor, type Env, Refusal } from "./env.ts";
import { whoIs } from "./sessions.ts";
import type { Wedding } from "./wedding.ts";

/**
 * Closed for now is not deleted. The address, replies, agreements and permissions all stay, and nobody but the couple can
 * read or change anything until they open it again. Only deleting gives the address back.
 */
const COUPLE = new Set(["/api/wedding/pause", "/api/wedding/delete", "/api/memory", "/api/memory/export"]);
const ANYONE = new Set(["/", "/index.html", "/favicon.svg", "/api/enter", "/api/leave"]);
export async function pausedAnswer(request: Request, url: URL, w: Wedding): Promise<Record<string, unknown> | null> {
  const path = url.pathname, closed = { ok: false, code: "paused", reason: "This website is closed for now. The couple can open it again." };
  if (ANYONE.has(path)) return null;
  if (path !== "/api/state" && !COUPLE.has(path)) return closed;
  const { actor } = await whoIs(w.env, request, w.db, w.site.label);
  if (actor.role === "couple") return null;
  return path === "/api/state" ? { kind: "paused" } : closed;
}
export async function setPaused(env: Env, w: Wedding, actor: Actor, paused: boolean): Promise<Result> {
  if (actor.kept && !actor.owner) throw new Refusal("Only the person who keeps this wedding can close or open it.");
  const { meta } = await env.DB.prepare(`UPDATE tenants SET paused_at = ? WHERE id = ? AND paused_at IS ${paused ? "" : "NOT "}NULL`).bind(paused ? new Date().toISOString() : null, w.db.tenant).run();
  if (meta.changes) await w.db.event(paused ? "website_closed" : "website_opened", {}).run();
  return { ok: true, paused };
}
