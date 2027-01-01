// Looks for the owner's own model keys anywhere they must not be: what is published, what browsers are given, what is
// deployed, and every report and log. It compares in memory and says only yes or no, never what a key is.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { allKeys, readiness } from "./env-local.mjs";
const root = new URL("../", import.meta.url).pathname, keys = allKeys().map((k) => Buffer.from(k)), bad = [];
// The evaluation container has the files but no repository, so there the rule itself is read instead of asking Git.
const repo = existsSync(`${root}.git`), ignored = repo ? spawnSync("git", ["check-ignore", "-q", ".env.local"], { cwd: root }).status === 0 : /^\.env\*$/m.test(readFileSync(`${root}.gitignore`, "utf8")); if (!ignored) bad.push(".env.local could be committed");
const walk = (d) => (existsSync(root + d) ? readdirSync(root + d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "node_modules" ? [] : walk(`${d}/${e.name}`)) : e.isFile() ? [`${d}/${e.name}`] : [])) : []);
const tracked = repo ? spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 27 }).stdout.split("\0").filter(Boolean)
  : readdirSync(root, { withFileTypes: true }).flatMap((e) => (e.isFile() ? [e.name] : e.isDirectory() && e.name !== "node_modules" ? walk(e.name) : [])).filter((f) => f !== ".env.local");
const files = new Set([...tracked, ...["apps/edge/public", "apps/edge/.wrangler", "apps/edge/.deploy", "partners/juniper/dist", "partners/juniper/.wrangler", "partners/juniper/.deploy", ".deploy", ".wrangler", ".release", "reports", "test-results", "playwright-report", "docs/evidence"].flatMap(walk), "apps/edge/.dev.vars", "partners/juniper/.dev.vars"]); let read = 0;
for (const f of files) { if (!existsSync(root + f) || !statSync(root + f).isFile()) continue; read++; if (keys.length && keys.some((k) => readFileSync(root + f).includes(k))) bad.push(`${f} holds one of the keys`); }
if (Object.values(process.env).some((v) => keys.some((k) => v?.includes(k.toString())))) bad.push("a key is in this process's environment");
for (const b of bad) console.log(`FAIL  ${b}`); const r = readiness();
if (!bad.length) console.log(`PASS  ${keys.length ? `${keys.length} key(s), found in none of ${read} files: published, built, deployed, stored or reported` : `no key is set here, so there is nothing to find (${read} files)`}`); if (r.private === false) console.log("NOTE  other accounts on this computer can read .env.local. To stop that: chmod 600 .env.local");
process.exit(bad.length ? 1 : 0);
