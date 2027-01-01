// The hosting configuration, as data. Staging and production differ in name, databases and address, and share nothing.
//   staging     one Worker for each ready-made address on workers.dev. It needs no domain, so it stays as the fallback
//   production  one Worker behind a wildcard on our own domain, with Vow itself at the bare domain
import { readFileSync } from "node:fs";
export const root = new URL("../", import.meta.url).pathname;
const strip = (s) => JSON.parse(s.replace(/^\s*\/\/.*$/gm, ""));
export const ENVIRONMENTS = {
  // Few addresses. Cloudflare's free plan allows 5 timers for the whole account, so each copy has one for each of its two Workers.
  staging: { prefix: "stg-", databases: { edge: "vow-staging", juniper: "juniper-staging" }, pool: 6, domain: null, crons: null },
  production: { prefix: "", databases: { edge: "vow", juniper: "juniper" }, pool: 0, domain: "vowgenesis.com", crons: null },
};
const EMPTY = "00000000-0000-0000-0000-000000000000";

/**
 * The routes for one domain. Cloudflare accepts a wildcard only as the first character of a host name, so "stg-*.domain"
 * is not a route and a prefixed copy cannot live there. "*.domain" leaves out the bare domain, so that is listed too.
 * Where two routes match, the more specific wins, which is how Juniper keeps its own address.
 */
export function routesOf(domain) {
  const on = (pattern) => ({ pattern, zone_name: domain });
  return { vow: [on(`${domain}/*`), on(`*.${domain}/*`)], juniper: [on(`juniper.${domain}/*`)] };
}
/** Why Cloudflare would refuse a route, or null. */
export function badRoute({ pattern, zone_name }) {
  const [host, ...path] = pattern.split("/"), rest = host.replace(/^\*\.?/, "");
  if (rest.includes("*")) return "a wildcard may only be the first character of the host name";
  if (rest !== zone_name && !rest.endsWith(`.${zone_name}`)) return "it is not on this domain";
  if (/^\*[^.]/.test(host)) return "without a dot it would also match other people's domains";
  if (path.join("/") !== "*") return "it must cover every path";
  return null;
}
/** What the owner adds once. Routes need a proxied record to work, and nothing behind it is ever contacted: 100:: is the address for discarding. */
export const recordsOf = (domain) => [{ type: "AAAA", name: "@", content: "100::", proxied: true, covers: domain }, { type: "AAAA", name: "*", content: "100::", proxied: true, covers: `*.${domain}` }];

/** @returns {{ names: string[], configs: any[], hosts: Record<string,string>, databases: Record<string,string> }} */
export function hosting({ env = "production", domain: other, subdomain = "your-account", ids = {}, pool, release = "unreleased" } = {}) {
  const e = ENVIRONMENTS[env]; if (!e) throw new Error(`Choose staging or production, not "${env}".`);
  const domain = other === undefined ? e.domain : other;
  if (domain && e.prefix) throw new Error(`${env} keeps its own addresses. A wildcard cannot follow "${e.prefix}", so it cannot share ${domain}.`);
  if (domain && !/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(domain)) throw new Error("That is not a domain name.");
  const routes = domain ? routesOf(domain) : null;
  const edge = strip(readFileSync(`${root}apps/edge/wrangler.jsonc`, "utf8")), juniper = strip(readFileSync(`${root}partners/juniper/wrangler.jsonc`, "utf8"));
  const base = domain ?? `${subdomain}.workers.dev`, size = pool ?? e.pool, p = e.prefix;
  const caterer = domain ? `juniper.${base}` : `${p}juniper-and-rye.${base}`;
  // The first flag lets our Worker fetch a neighbour's public address, as any outside site would.
  const common = { compatibility_flags: ["global_fetch_strictly_public"], observability: { enabled: true } };
  // The default model stays off until spending is approved.
  const vars = { ...edge.vars, BASE_HOST: base, SCHEME: "https", SITE_PREFIX: p, RELEASE: release, CATERER_URL: `https://${caterer}`, MODEL_UPSTREAM: "", MODEL_NAME: "none", MODEL_DAILY_LIMIT: "1500", MODEL_VISITOR_LIMIT: "150", MODEL_DAILY_TOKENS: "3000000", SPONSORED_AI: "", SITE_POOL: domain ? "" : `site:${size}`, APEX: domain ? "1" : "" };
  const site = (name, crons) => ({ ...edge, ...common, name, main: "../apps/edge/src/index.ts", vars, triggers: { crons },
    assets: { ...edge.assets, directory: "../apps/edge/public" }, d1_databases: edge.d1_databases.map((d) => ({ ...d, database_name: e.databases.edge, database_id: ids.edge ?? EMPTY, migrations_dir: "../apps/edge/migrations" })),
    ...(domain ? { workers_dev: false, routes: routes.vow } : { workers_dev: true }) });
  const labels = domain ? ["vow"] : ["vow", "lantern-rooms", "meridian-coaches", "fennimore-house", "fox-and-fern", ...Array.from({ length: size }, (_, i) => `site-${String(i + 1).padStart(2, "0")}`)];
  const configs = labels.map((n) => site(p + n, n === "vow" ? (e.crons?.edge ?? edge.triggers.crons) : []));
  configs.push({ ...juniper, ...common, name: `${p}${juniper.name}`, main: "../partners/juniper/src/worker.mjs", triggers: { crons: e.crons?.juniper ?? juniper.triggers.crons }, assets: { ...juniper.assets, directory: "../partners/juniper/dist" },
    d1_databases: juniper.d1_databases.map((d) => ({ ...d, database_name: e.databases.juniper, database_id: ids.juniper ?? EMPTY, migrations_dir: "../partners/juniper/migrations" })),
    vars: { ...juniper.vars, ORIGIN: `https://${caterer}`, MODEL_BASE: "", MODEL_NAME: "none", SHARED_DOMAIN: domain ? "1" : "" }, ...(domain ? { workers_dev: false, routes: routes.juniper } : { workers_dev: true }) });
  const at = (label) => `https://${p}${label}.${base}`;
  return { domain, records: domain ? recordsOf(domain) : [], names: configs.map((c) => c.name), configs, databases: e.databases, hosts: { vow: domain ? `https://${domain}` : at("vow"), rooms: at("lantern-rooms"), coaches: at("meridian-coaches"), venue: at("fennimore-house"), photos: at("fox-and-fern"), juniper: `https://${caterer}` } };
}
