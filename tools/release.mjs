// Plans, deploys, checks, rolls back and removes one environment on Cloudflare.
//   node tools/release.mjs plan production --account <id>                     the same for our own domain
//   node tools/release.mjs plan staging --account <id> --subdomain <name>     what would change, and its approval code. Contacts nobody
//   node tools/release.mjs deploy staging ... --approve <code> --live         needs the owner's yes to that exact plan
//   node tools/release.mjs rollback|teardown staging ... --approve <code> --live
// Without --live it stops after showing the plan. Tests pass their own runner, so every path is rehearsed without an account.
import { spawn } from "node:child_process";
import { createHash, generateKeyPairSync, randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { digest } from "./evidence.mjs";
import dns from "node:dns";
import tls from "node:tls";
import { badRoute, ENVIRONMENTS, hosting, root } from "./hosting.mjs";

const sha = (v) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
export class Stopped extends Error {}

/** Migrations a rollback of the code cannot live with, because they remove or rename something. */
export const removing = (files) => files.filter(({ sql }) => /\b(DROP\s+(TABLE|COLUMN)|RENAME)\b/i.test(sql.replace(/--.*$/gm, ""))).map((f) => f.name);
const migrations = (dir) => readdirSync(root + dir).filter((f) => f.endsWith(".sql")).sort().map((f) => ({ name: `${dir}/${f}`, sql: readFileSync(`${root}${dir}/${f}`, "utf8") }));

/** Everything the owner needs to see before saying yes. The code at the end stands for exactly this. */
export function plan(what, { env, account, subdomain, state = null, source = digest() }) {
  // Anything unknown once fell through to the plan that removes everything.
  if (!["deploy", "rollback", "teardown"].includes(what)) throw new Error(`There is no "${what}". Choose plan, deploy, rollback or teardown.`);
  const h = hosting({ env, subdomain, ids: state?.ids });
  const files = [...migrations("apps/edge/migrations"), ...migrations("partners/juniper/migrations")], fresh = files.filter((f) => !state?.migrations?.includes(f.name));
  const routes = h.configs.flatMap((c) => (c.routes ?? []).map((r) => `${r.pattern} to ${c.name}`)), wrong = h.configs.flatMap((c) => c.routes ?? []).map((r) => [r.pattern, badRoute(r)]).find(([, why]) => why);
  if (wrong) throw new Error(`Cloudflare would refuse the route ${wrong[0]}: ${wrong[1]}.`);
  const body = {
    action: what, environment: env, account, source,
    changes: what === "deploy" ? { workers: h.names.map((n) => `${state?.versions?.[n] ? "update" : "create"} ${n}`), databases: Object.values(h.databases).map((d) => `${state ? "migrate" : "create"} ${d}`), migrations: fresh.map((f) => f.name), secrets: state ? "keep" : "make new ones, in memory only", timers: h.configs.flatMap((c) => c.triggers.crons.map((t) => `${c.name}: ${t}`)), ...(h.domain ? { routes } : {}) }
      : what === "rollback" ? { workers: Object.entries(state?.previous ?? {}).map(([n, v]) => `${n} back to ${v}`), databases: "left as they are", ...(h.domain ? { routes: "left as they are" } : {}) }
      : { workers: (state ? Object.keys(state.versions) : []).map((n) => `delete ${n}`), databases: state ? Object.values(h.databases).map((d) => `delete ${d} and all data in it`) : [], ...(h.domain ? { routes: routes.map((r) => `remove ${r}`) } : {}) },
    ...(h.domain ? { domain: { name: h.domain, records_the_owner_adds_first: h.records.map((r) => `${r.type} ${r.name} ${r.content}, proxied (${r.covers})`), this_tool_changes_dns: false, certificate: "the free Universal certificate covers the bare domain and one level below it", other_copy: "staging keeps its own addresses, Workers and databases, and is not touched" } } : {}),
    exposure: what === "deploy" ? { public_addresses: Object.values(h.hosts), ...(h.domain ? { and_any_address: `https://NAME.${h.domain}, one for each wedding and each extra site` } : { and_a_pool_of: h.names.filter((n) => /site-\d/.test(n)).length }), data: "invented guests and businesses only", default_model: "off", bookings_and_mail: "simulated; nothing is sent" } : "none added",
    cost: "$0 on the Workers Free plan. When a free limit is reached Cloudflare refuses requests; it does not bill",
    undo: what === "deploy" ? (removing(fresh).length && state ? `code goes back with "rollback", but these migrations remove something, so the database must also be restored by Time Travel: ${removing(fresh).join(", ")}` : `"rollback" puts the earlier version back; "teardown" removes everything listed here${h.domain ? ". To take the domain off the air at once, the owner deletes its two records" : ""}`) : what === "rollback" ? "deploy again" : "cannot be undone; deploy again for an empty copy",
  };
  return { ...body, approval: sha(body).slice(0, 16), h };
}

/** A real Wrangler. Secrets go in through its input, never on a command line or in a file. */
export const wrangler = (account) => (args, input) => new Promise((done) => {
  const child = spawn(`${root}node_modules/.bin/wrangler`, args, { cwd: root, env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: account, CI: "1", WRANGLER_SEND_METRICS: "false", NO_COLOR: "1" } });
  let out = "", err = ""; child.stdout.on("data", (d) => (out += d)); child.stderr.on("data", (d) => (err += d)); child.on("error", (e) => (err += e.message));
  child.on("close", (code) => done({ code, out, err })); child.stdin.end(input ?? "");
});
const makeSecrets = () => {
  const key = () => { const { kty, crv, x, y, d } = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ format: "jwk" }); return { kty, crv, x, y, d }; };
  return { edge: { PARTNER_KEYS: JSON.stringify(Object.fromEntries(["rooms", "coaches", "venue", "photography"].map((k) => [k, key()]))), SITE_SECRET: randomBytes(32).toString("base64url") }, juniper: { SIGNING_KEY: JSON.stringify(key()) } };
};
const store = (env, dir) => ({ file: `${dir}/${env}.json`, read() { return existsSync(this.file) ? JSON.parse(readFileSync(this.file, "utf8")) : null; }, write(s) { mkdirSync(dir, { recursive: true }); writeFileSync(this.file, JSON.stringify(s, null, 2)); }, remove() { rmSync(this.file, { force: true }); } });

/**
 * @param {{ env: string, account: string, subdomain: string, approve?: string, run: Function, smoke?: Function, gate?: Function, log?: Function, dir?: string, source?: string }} o
 */
export async function act(what, { env, account, subdomain, approve, run, smoke, ready: names = domainReady, gate = releaseGate, log = console.log, dir = `${root}.release`, source }) {
  if (!/^[0-9a-f]{32}$/.test(account ?? "") || (!ENVIRONMENTS[env]?.domain && !/^[a-z0-9-]{1,63}$/.test(subdomain ?? ""))) throw new Stopped("Give the account id, and for staging its workers.dev name.");
  const s = store(env, dir), state = s.read();
  if (state && state.account !== account) throw new Stopped("This environment was deployed to another account.");
  const p = plan(what, { env, account, subdomain, state, ...(source ? { source } : {}) }), { h } = p;
  if (approve !== p.approval) throw new Stopped(`Not approved. The code for this exact plan is ${p.approval}.`);
  const must = async (args, input) => { const r = await run(args, input); if (r.code) throw new Error(`wrangler ${args.slice(0, 3).join(" ")} failed: ${(r.err || r.out).slice(-400)}`); return r.out; };
  const json = async (args) => JSON.parse(await must(args)), current = async (name) => (await json(["deployments", "status", "--name", name, "--json"])).versions.sort((a, b) => b.percentage - a.percentage)[0].version_id;
  const backTo = async (versions, why) => { for (const [name, v] of Object.entries(versions)) { await must(["rollback", v, "--name", name, "--yes", "--message", why]); log(`put back ${name}`); } };

  if (what === "rollback") {
    if (!state?.previous || !Object.keys(state.previous).length) throw new Stopped("There is no earlier version to go back to.");
    await backTo(state.previous, "Owner asked for a rollback"); s.write({ ...state, versions: { ...state.versions, ...state.previous }, previous: null, status: "rolled back" });
    return { ok: true, status: "rolled back" };
  }
  if (what === "teardown") {
    if (!state) throw new Stopped("Nothing was deployed from here, so there is nothing of ours to remove.");
    // Only names this tool wrote down when it made them. Anything else in the account is never touched.
    for (const name of Object.keys(state.versions)) { await must(["delete", name, "--force"]); delete state.versions[name]; s.write(state); log(`deleted ${name}`); }
    for (const [k, d] of Object.entries(h.databases)) if (state.ids[k]) { await must(["d1", "delete", d, "--skip-confirmation"]); delete state.ids[k]; s.write(state); log(`deleted ${d}`); }
    s.remove(); return { ok: true, status: "removed" };
  }

  const ready = gate(p.source); if (!ready.ok) throw new Stopped(`Not releasable: ${ready.why}`);
  const there = await names(h); if (!there.ok) throw new Stopped(`The domain is not ready: ${there.why}. Nothing was changed.`);
  const next = state ?? { env, account, subdomain, ids: {}, versions: {}, migrations: [], bookmarks: {} }, unfinished = !state || state.status === "incomplete", before = {};
  if (!state) {
    // A name that is already taken belongs to someone's other project.
    const have = await json(["d1", "list", "--json"]), clash = have.filter((d) => Object.values(h.databases).includes(d.name)).map((d) => d.name);
    for (const n of h.names) if (!(await run(["deployments", "status", "--name", n, "--json"])).code) clash.push(n);
    if (clash.length) throw new Stopped(`Already in this account, and not made by this tool: ${clash.join(", ")}. Nothing was changed.`);
  }
  for (const [k, d] of Object.entries(h.databases)) if (!next.ids[k]) { await must(["d1", "create", d, "--location", "weur"]); next.ids[k] = (await json(["d1", "list", "--json"])).find((x) => x.name === d).uuid; s.write({ ...next, status: "incomplete" }); log(`created ${d}`); }
  const { configs } = hosting({ env, subdomain, ids: next.ids, release: p.source.slice(0, 12) }), folder = `${root}.deploy/`; mkdirSync(folder, { recursive: true });
  for (const c of configs) writeFileSync(`${folder}${c.name}.jsonc`, JSON.stringify(c, null, 2));
  if (!unfinished) for (const n of Object.keys(next.versions)) before[n] = await current(n);
  try {
    for (const [k, d] of Object.entries(h.databases)) {
      const config = `${folder}${k === "edge" ? configs[0].name : configs.at(-1).name}.jsonc`;
      if (!unfinished) next.bookmarks[k] = (await json(["d1", "time-travel", "info", d, "--json", "--config", config])).bookmark;
      await must(["d1", "migrations", "apply", d, "--remote", "--config", config]);
    }
    next.migrations = [...migrations("apps/edge/migrations"), ...migrations("partners/juniper/migrations")].map((f) => f.name);
    const secrets = unfinished || Object.keys(next.versions).length < configs.length ? makeSecrets() : null;
    if (secrets && !unfinished) throw new Error("New Workers need the shared keys, which are kept nowhere. Take the environment down and deploy it again.");
    for (const c of configs) {
      await must(["deploy", "--config", `${folder}${c.name}.jsonc`, "--message", `source ${p.source.slice(0, 12)}`]);
      if (secrets) await must(["secret", "bulk", "--name", c.name], JSON.stringify(c.name.endsWith("juniper-and-rye") ? secrets.juniper : secrets.edge));
      next.versions[c.name] = await current(c.name); s.write({ ...next, status: "incomplete" }); log(`deployed ${c.name}`);
    }
    const seen = await smoke(h.hosts); if (!seen.ok) throw new Error(`The smoke test failed: ${seen.why}`);
  } catch (e) {
    // Asks what is really running, because a deploy can succeed and its answer still be lost.
    const changed = {}; for (const [n, v] of Object.entries(before)) if ((await current(n).catch(() => null)) !== v) changed[n] = v;
    if (!unfinished) { await backTo(changed, "The new version failed its checks"); s.write({ ...next, versions: { ...next.versions, ...changed }, previous: null, status: "rolled back" }); return { ok: false, status: "rolled back", why: e.message }; }
    s.write({ ...next, status: "incomplete" });
    return { ok: false, status: "incomplete", why: `${e.message} There was no earlier version, so nothing was put back. Fix it and deploy again, or take it down.` };
  }
  s.write({ ...next, previous: before, source: p.source, status: "live", at: new Date().toISOString() });
  return { ok: true, status: "live", hosts: h.hosts };
}

/**
 * Before anything is changed on a domain: do its records exist and lead to Cloudflare, and is there a certificate for
 * the bare domain and for any name below it? It only asks, from outside, what any visitor's browser would.
 */
export async function domainReady(h, { resolve = lookup, hello = handshake } = {}) {
  if (!h.domain) return { ok: true };
  const any = `check-${randomBytes(4).toString("hex")}.${h.domain}`, missing = [];
  for (const [i, host] of [h.domain, any].entries()) if (!(await resolve(host))) { const r = h.records[i]; missing.push(`${r.type} ${r.name} ${r.content}, proxied`); }
  if (missing.length) return { ok: false, why: `${h.domain} still needs: ${missing.join("; ")}` };
  for (const host of [h.domain, any]) if (!(await hello(host))) return { ok: false, why: `no valid certificate yet for ${host === any ? `*.${h.domain}` : host}. Cloudflare issues it by itself; try again later` };
  return { ok: true };
}
const lookup = async (host) => (await Promise.all([4, 6].map((f) => new Promise((d) => dns.lookup(host, { family: f }, (e, a) => d(e ? null : a)))))).some(Boolean);
const handshake = (host) => new Promise((done) => { const s = tls.connect({ host, port: 443, servername: host, timeout: 8000 }, () => { done(s.authorized); s.end(); }); s.on("error", () => done(false)); s.on("timeout", () => { done(false); s.destroy(); }); });

/** A release needs a full passing check of this exact source, with no permission violation in the evaluations. */
export function releaseGate(source) {
  const read = (f) => (existsSync(`${root}reports/${f}`) ? JSON.parse(readFileSync(`${root}reports/${f}`, "utf8")) : null), v = read("summary.json"), e = read("evals-scripted.json");
  if (!v?.passed || v.source_sha256 !== source) return { ok: false, why: "npm run verify has not passed for this exact source" };
  if (!e || e.source_sha256 !== source) return { ok: false, why: "the evaluations have not run for this exact source" };
  if (e.gate?.ok !== true) return { ok: false, why: `the evaluations block it: ${e.gate?.why ?? "no verdict"}` };
  return { ok: true };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const [what = "plan", env = "staging"] = process.argv.slice(2), opt = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
  const account = opt("account") ?? "0".repeat(32), subdomain = opt("subdomain") ?? "your-account", state = store(env, `${root}.release`).read(), action = what === "plan" ? (opt("for") ?? "deploy") : what;
  const { h, ...shown } = plan(action, { env, account, subdomain, state }); console.log(JSON.stringify(shown, null, 2)); void h;
  // On GitHub: the plan goes on the run's page, where the person approving reads it, and its code goes to the next job.
  if (process.argv.includes("--summary")) { appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Approve this and nothing else\n\n\`\`\`json\n${JSON.stringify(shown, null, 2)}\n\`\`\`\n`); appendFileSync(process.env.GITHUB_OUTPUT, `approval=${shown.approval}\n`); }
  if (what === "plan" || !process.argv.includes("--live")) { console.log("\nNothing was contacted or changed."); process.exit(0); }
  try {
    const { smoke, reachable } = await import("./hosted.mjs"), r = await act(action, { env, account, subdomain, approve: opt("approve"), run: wrangler(account), smoke: async (h) => { const up = await reachable(h); return up.ok ? smoke(h) : up; } });
    console.log(r); process.exit(r.ok ? 0 : 1);
  } catch (e) { console.error(e.message); process.exit(1); }
}
