import { sha256 } from "../../../packages/genesis/src/index.ts";
import type { Env } from "./env.ts";

export type Outcome = "ok" | "refused" | "unreachable" | "bad_answer" | "changed" | "held_back";
/**
 * Adds one to a counter, after the answer has gone. It is never waited for and never fails a request:
 * operations may lose a number, but nobody's wedding waits for one.
 */
export function count(env: Env, host: string, schema: string | null, outcome: Outcome, ms: number) {
  const work = (async () => {
    await env.DB.prepare("INSERT INTO ops_counters (hour, name, slot, release, schema, outcome, count, ms) VALUES (?, 'connector_call', ?, ?, ?, ?, 1, ?) ON CONFLICT DO UPDATE SET count = count + 1, ms = ms + excluded.ms")
      .bind(new Date().toISOString().slice(0, 13), (await sha256(host)).slice(0, 12), env.RELEASE || "local", (schema ?? "none").slice(0, 12), outcome, Math.max(0, Math.round(ms))).run();
  })().catch(() => {});
  env.LATER?.(work);
}
