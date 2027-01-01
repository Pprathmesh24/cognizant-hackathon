import { PARTNERS } from "../../../packages/vow/src/sites.ts";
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

/** Names no wedding may have: ours, the businesses', and those that mail, certificates and browsers treat as special. */
const RESERVED = new Set(["vow", "www", "juniper", "juniper-and-rye", ...Object.values(PARTNERS).map((p) => p.host), ..."account accounts admin api app assets auth autoconfig autodiscover billing blog cdn demo dev docs email ftp genesis help hostmaster imap localhost login mail mcp mta-sts mx ns1 ns2 oauth pop postmaster preview production root security signin smtp stage staging static status support test webmaster wpad".split(" ")]);
/** "ab--" at the start is how other alphabets are written in addresses, so a look-alike cannot be made that way either. */
export const isReserved = (label: string) => RESERVED.has(label) || /^(..--|-|stg-)|-$/.test(label);
const LETTERS = "abcdefghjkmnpqrstuvwxyz23456789", ending = () => [...crypto.getRandomValues(new Uint8Array(7))].map((b) => LETTERS[b % 31]).join("");
/** An address nobody can guess from two names. It keeps to what a host name allows, and to one level, which the free certificate covers. */
export const madeUp = (...words: string[]) => `${words.join("-").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 55).replace(/-+$/, "") || "wedding"}-${ending()}`;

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
  // With a domain the next try is the same words with a new ending.
  for (let label = first, i = 0; ; label = await pickLabel(env, madeUp(wanted.replace(/-[a-z0-9]{5,7}$/, ""))), i++) {
    try { if (isReserved(label)) throw new Error("UNIQUE constraint failed: sites.label (reserved)"); await save(label); return label; }
    catch (e) { if (i >= 3 || !/UNIQUE constraint failed: sites\.label/.test(String(e))) throw e; }
  }
}
