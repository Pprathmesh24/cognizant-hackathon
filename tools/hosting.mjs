// The hosting configuration, as data. Staging and production differ in name, databases and size, and share nothing.
import { readFileSync } from "node:fs";
export const root = new URL("../", import.meta.url).pathname;
const strip = (s) => JSON.parse(s.replace(/^\s*\/\/.*$/gm, ""));
export const ENVIRONMENTS = {
  // Few addresses and one timer: Cloudflare's free plan allows 5 timers for the whole account. Staging is emptied by taking it down.
  staging: { prefix: "stg-", databases: { edge: "vow-staging", juniper: "juniper-staging" }, pool: 6, crons: { edge: ["*/15 * * * *"], juniper: [] } },
  production: { prefix: "", databases: { edge: "vow", juniper: "juniper" }, pool: 24, crons: null },
};
const EMPTY = "00000000-0000-0000-0000-000000000000";

/** @returns {{ names: string[], configs: any[], hosts: Record<string,string>, databases: Record<string,string> }} */
export function hosting({ env = "production", domain = null, subdomain = "your-account", ids = {}, pool, release = "unreleased" } = {}) {
  const e = ENVIRONMENTS[env]; if (!e) throw new Error(`Choose staging or production, not "${env}".`);
  const edge = strip(readFileSync(`${root}apps/edge/wrangler.jsonc`, "utf8")), juniper = strip(readFileSync(`${root}partners/juniper/wrangler.jsonc`, "utf8"));
  const base = domain ?? `${subdomain}.workers.dev`, size = pool ?? e.pool, p = e.prefix;
  const caterer = domain ? `${p}juniper.${base}` : `${p}juniper-and-rye.${base}`;
  // The first flag lets our Worker fetch a neighbour's public address, as any outside site would.
  const common = { compatibility_flags: ["global_fetch_strictly_public"], observability: { enabled: true } };
  // The default model stays off until spending is approved.
  const vars = { ...edge.vars, BASE_HOST: base, SCHEME: "https", SITE_PREFIX: p, RELEASE: release, CATERER_URL: `https://${caterer}`, MODEL_UPSTREAM: "", MODEL_NAME: "none", MODEL_DAILY_LIMIT: "1500", MODEL_VISITOR_LIMIT: "150", MODEL_DAILY_TOKENS: "3000000", SITE_POOL: domain ? "" : `site:${size}` };
  const site = (name, crons) => ({ ...edge, ...common, name, main: "../apps/edge/src/index.ts", vars, triggers: { crons },
    assets: { ...edge.assets, directory: "../apps/edge/public" }, d1_databases: edge.d1_databases.map((d) => ({ ...d, database_name: e.databases.edge, database_id: ids.edge ?? EMPTY, migrations_dir: "../apps/edge/migrations" })),
    ...(domain ? { workers_dev: false, routes: [{ pattern: `${p}*.${domain}/*`, zone_name: domain }] } : { workers_dev: true }) });
  const labels = domain ? ["vow"] : ["vow", "lantern-rooms", "meridian-coaches", "fennimore-house", "fox-and-fern", ...Array.from({ length: size }, (_, i) => `site-${String(i + 1).padStart(2, "0")}`)];
  const configs = labels.map((n) => site(p + n, n === "vow" ? (e.crons?.edge ?? edge.triggers.crons) : []));
  configs.push({ ...juniper, ...common, name: `${p}${juniper.name}`, main: "../partners/juniper/src/worker.mjs", triggers: { crons: e.crons?.juniper ?? juniper.triggers.crons }, assets: { ...juniper.assets, directory: "../partners/juniper/dist" },
    d1_databases: juniper.d1_databases.map((d) => ({ ...d, database_name: e.databases.juniper, database_id: ids.juniper ?? EMPTY, migrations_dir: "../partners/juniper/migrations" })),
    vars: { ...juniper.vars, ORIGIN: `https://${caterer}`, MODEL_BASE: "", MODEL_NAME: "none" }, ...(domain ? { workers_dev: false, routes: [{ pattern: `${caterer}/*`, zone_name: domain }] } : { workers_dev: true }) });
  const at = (label) => `https://${p}${label}.${base}`;
  return { names: configs.map((c) => c.name), configs, databases: e.databases, hosts: { vow: at("vow"), rooms: at("lantern-rooms"), coaches: at("meridian-coaches"), venue: at("fennimore-house"), photos: at("fox-and-fern"), juniper: `https://${caterer}` } };
}
