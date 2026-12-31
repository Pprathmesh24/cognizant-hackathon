export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  BASE_HOST: string;
  SCHEME: string;
  CATERER_URL: string;
  /** Empty turns the site-funded default model off. */
  MODEL_UPSTREAM: string;
  MODEL_NAME: string;
  MODEL_DAILY_LIMIT: string;
  MODEL_VISITOR_LIMIT: string;
  /** Tokens the default model may use in a day, counted before each call. */
  MODEL_DAILY_TOKENS: string;
  /** Changes to the budgets in Genesis, as JSON. Empty means none. */
  MODEL_BUDGETS?: string;
  BYOK_ROUTER: string;
  /** Without a wildcard domain: how many ready-made addresses there are, as "site:24" for site-01 to site-24. Empty means any address works. */
  SITE_POOL?: string;
  /** Put before every address, such as "stg-", so staging and production can never share a name. */
  SITE_PREFIX?: string;
  /** Which release this is, for operations counters. */
  RELEASE?: string;
  /** Work to finish after the answer has been sent. Set for each request. */
  LATER?: (work: Promise<unknown>) => void;
  /** Google sign-in. Unset until the owner creates credentials. The stand-in address works only on a developer's machine. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_STANDIN?: string;
  /** Prints database use for each request. Only for measuring on a developer's machine. */
  USAGE_LOG?: string;
  /** Secrets. MODEL_KEY is unset locally. */
  MODEL_KEY?: string;
  PARTNER_KEYS: string;
  /** Signs approvals and encrypts connection tokens. At least 32 characters. */
  SITE_SECRET: string;
}
export const originOf = (env: Env, label: string) => `${env.SCHEME}://${env.SITE_PREFIX ?? ""}${label}.${env.BASE_HOST}`;

export function poolOf(env: Env): string[] {
  const [, name, n] = /^([a-z]{2,20}):(\d{1,2})$/.exec(env.SITE_POOL ?? "") ?? [];
  return name ? Array.from({ length: Number(n) }, (_, i) => `${name}-${String(i + 1).padStart(2, "0")}`) : [];
}
/** The address for a new site: the one asked for, or a free ready-made one where hosting has no wildcard. */
export async function pickLabel(env: Env, wanted: string): Promise<string> { return chooseLabel(env, wanted, poolOf(env).length ? (await freeLabels(env).all<{ label: string }>()).results : []); }
export const freeLabels = (env: Env) => env.DB.prepare("SELECT value AS label FROM json_each(?) WHERE value NOT IN (SELECT label FROM sites)").bind(JSON.stringify(poolOf(env)));
export function chooseLabel(env: Env, wanted: string, results: Array<{ label: string }>): string {
  if (!poolOf(env).length) return wanted;
  if (!results.length) throw new Refusal("Every demonstration address is in use. Please try again tomorrow.", 503);
  return results[crypto.getRandomValues(new Uint32Array(1))[0]! % results.length]!.label;
}

export type Role = "public" | "couple" | "guest" | "delegate" | "vendor" | "helper";
export interface Actor { role: Role; subject: string | null; account?: string; owner?: boolean; kept?: boolean }

export class Refusal extends Error {
  constructor(message: string, readonly status = 403) { super(message); }
}
