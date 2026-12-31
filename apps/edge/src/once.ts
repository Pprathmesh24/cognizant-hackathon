import { type Env, Refusal } from "./env.ts";
import type { Result } from "../../../packages/vow/src/types.ts";

/**
 * Runs a write at most once for one request key. A repeat gets the first answer. If the first
 * attempt never finished, the honest answer is that it may have happened.
 */
export async function once(env: Env, scope: string, key: string, action: string, run: () => Promise<Result> | Result): Promise<Result> {
  const claimed = await env.DB.prepare("INSERT OR IGNORE INTO action_log (scope, request_key, action, state, at) VALUES (?,?,?,'started',?)").bind(scope, key, action, new Date().toISOString()).run();
  if (!claimed.meta.changes) {
    const first = await env.DB.prepare("SELECT action, state, result FROM action_log WHERE scope = ? AND request_key = ?").bind(scope, key).first<{ action: string; state: string; result: string | null }>();
    if (first?.action !== action) return { ok: false, reason: "This request was already used for something else." };
    return first.state === "done" ? { ...(JSON.parse(first.result!) as Result), repeated: true } : { ok: false, status: "unknown", reason: "This was already sent and may have happened. Check the page before trying again." };
  }
  let result: Result;
  try { result = await run(); } catch (error) {
    if (!(error instanceof Refusal)) throw error; // stays "started": we do not know what happened
    result = { ok: false, reason: error.message };
  }
  await env.DB.prepare("UPDATE action_log SET state = 'done', result = ? WHERE scope = ? AND request_key = ?").bind(JSON.stringify(result), scope, key).run();
  return result;
}
