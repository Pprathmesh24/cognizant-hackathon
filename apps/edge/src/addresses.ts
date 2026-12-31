import { type Env, poolOf, Refusal } from "./env.ts";
import { reclaim } from "./purge.ts";

/**
 * Which address a new site gets. With a wildcard domain it is the one asked for. Without one, hosting has a fixed set of
 * ready-made addresses, and each is free when no site row holds it. The row's primary key is what decides between two
 * people asking at once: the second finds it taken and tries another.
 */
export const freeLabels = (env: Env) => env.DB.prepare("SELECT value AS label FROM json_each(?) WHERE value NOT IN (SELECT label FROM sites)").bind(JSON.stringify(poolOf(env)));
const FULL = "Every demonstration address is in use. One comes free when a demonstration ends or is deleted. Please try again later.";
const any = <T>(list: T[]) => list[crypto.getRandomValues(new Uint32Array(1))[0]! % list.length]!;

/** A free address. If there is none, ended demonstrations are cleared first. */
export async function pickLabel(env: Env, wanted: string, known?: Array<{ label: string }>): Promise<string> {
  if (!poolOf(env).length) return wanted;
  let free = known ?? (await freeLabels(env).all<{ label: string }>()).results;
  if (!free.length && (await reclaim(env)).weddings) free = (await freeLabels(env).all<{ label: string }>()).results;
  if (!free.length) throw new Refusal(FULL, 503);
  return any(free).label;
}
/** Saves a new site, and tries another address if someone else took this one in between. */
export async function settle(env: Env, wanted: string, first: string, save: (label: string) => Promise<unknown>): Promise<string> {
  for (let label = first, i = 0; ; label = await pickLabel(env, wanted), i++) {
    try { await save(label); return label; }
    catch (e) { if (i >= 3 || !poolOf(env).length || !/UNIQUE constraint failed: sites\.label/.test(String(e))) throw e; }
  }
}
