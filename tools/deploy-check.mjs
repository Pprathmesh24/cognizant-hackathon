// Writes the hosting configuration and checks it with Wrangler's dry run. Nothing is uploaded and no account is used.
//   node tools/deploy-check.mjs                      free plan, no domain: every site gets its own Worker name
//   node tools/deploy-check.mjs --domain example.com one Worker behind a wildcard, once a domain exists
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { hosting, root } from "./hosting.mjs";

const run = promisify(execFile), out = `${root}.deploy/`;
const at = process.argv.indexOf("--domain"), domain = at > 0 ? process.argv[at + 1] : null;
const live = hosting({ domain }), staging = hosting({ env: "staging", domain }), configs = [...live.configs, ...staging.configs];
rmSync(out, { recursive: true, force: true }); mkdirSync(out);
for (const c of configs) writeFileSync(`${out}${c.name}.jsonc`, JSON.stringify(c, null, 2));

const results = [];
const check = (ok, text) => { results.push({ ok, text }); console.log(`${ok ? "PASS" : "FAIL"}  ${text}`); };
// Every pool Worker has the same code, so one of them stands for all.
await Promise.all(configs.filter((c) => ["vow", "site-01", "juniper-and-rye", "stg-vow", "stg-juniper-and-rye"].includes(c.name)).map(async (c) => {
  try {
    await run(`${root}node_modules/.bin/wrangler`, ["deploy", "--dry-run", "--config", `${out}${c.name}.jsonc`, "--outdir", `${out}build/${c.name}`], { cwd: root, env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" } });
    const file = `${out}build/${c.name}/${c.name.endsWith("juniper-and-rye") ? "worker" : "index"}.js`, gz = gzipSync(readFileSync(file)).length, bytes = statSync(file).size;
    check(gz < 3_000_000, `${c.name} builds: ${Math.round(bytes / 1024)} KB, ${Math.round(gz / 1024)} KB compressed (free limit 3 MB)`);
    // Our own limit. One careless import once doubled the Worker, and every new copy of it has to read all of it.
    check(bytes < 700_000, `${c.name} stays under 700,000 bytes of code: ${bytes}`);
  } catch (e) { check(false, `${c.name}: ${(e.stderr || e.message).slice(-1500)}`); }
}));
check(configs.length <= 100, `${configs.length} Workers, staging and production together (free limit 100)`);
check(configs.reduce((n, c) => n + c.triggers.crons.length, 0) <= 5, `${configs.reduce((n, c) => n + c.triggers.crons.length, 0)} scheduled triggers (free limit 5)`);
check(!live.names.some((n) => staging.names.includes(n)) && !Object.values(live.databases).some((d) => Object.values(staging.databases).includes(d)), "staging and production share no Worker and no database");
const text = JSON.stringify(configs);
check(!/localhost|127\.0\.0\.1|"http:/.test(text), "no local or unencrypted address in the hosted configuration");
check(!/PARTNER_KEYS|SPONSOR_KEY|SITE_SECRET|SIGNING_KEY|MODEL_KEY/.test(text), "no secret in the configuration");
check(!/USAGE_LOG|GOOGLE_STANDIN/.test(text), "no measuring or stand-in setting in the hosted configuration");
check(configs.every((c) => !(c.vars.MODEL_UPSTREAM || c.vars.MODEL_BASE || c.vars.SPONSORED_AI)), "no paid model switched on, for us or for a couple's guests");
console.log("Still needed before a real deployment, by the owner: approval, an account, real database ids, and secrets. Nothing was uploaded.");
process.exit(results.every((r) => r.ok) ? 0 : 1);
