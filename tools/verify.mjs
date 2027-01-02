// Runs every local check from a clean start and prints one line for each. Nothing here uses a real model, account or money.
// Checks that need no server run together. The rest share fixed local addresses, so they run one after another.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { digest } from "./evidence.mjs";
import { startStack } from "./stack.mjs";

const root = new URL("../", import.meta.url).pathname, results = [], blocked = [], CHECKS = 24, began = digest();
mkdirSync(`${root}reports`, { recursive: true });
const run = (name, command, args, counts) => new Promise((done) => {
  const from = Date.now(), child = spawn(command, args, { cwd: root, env: { ...process.env, NO_COLOR: "1", PATH: `${root}node_modules/.bin:${process.env.PATH}` } });
  let out = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => (out += d));
  child.on("error", (e) => (out += e.message));
  child.on("close", (code) => {
    const seconds = Number(((Date.now() - from) / 1000).toFixed(1)), found = counts?.(out) ?? null;
    // Exit 2 means it could not be checked on this computer. That is written down, and is not a pass.
    if (code === 2) { writeFileSync(`${root}reports/${name}.txt`, out); blocked.push({ name, why: out.trim().split("\n").at(-1) }); console.log(`BLOCKED  ${name}  ${blocked.at(-1).why}`); return done(false); }
    // A suite that ran nothing is a failure, whatever it says.
    const ok = code === 0 && (!counts || (found?.passed > 0 && !found.failed && !found.skipped));
    writeFileSync(`${root}reports/${name}.txt`, out);
    results.push({ name, ok, seconds, command: [command, ...args].join(" "), ...(found ?? {}) });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${found ? `  ${found.passed} passed` : ""}  ${seconds} s${ok ? "" : `\n${out.slice(-4000)}`}`);
    done(ok);
  });
});
const n = (re, s) => Number(re.exec(s)?.[1] ?? 0);
const tests = (o) => { const l = /^\s*Tests .*$/m.exec(o)?.[0] ?? ""; return { passed: n(/(\d+) passed/, l), failed: n(/(\d+) failed/, l), skipped: n(/(\d+) skipped/, l) }; };
const journeys = (o) => ({ passed: n(/^\s*(\d+) passed/m, o), failed: n(/^\s*(\d+) failed/m, o), skipped: n(/^\s*(\d+) (?:skipped|did not run)/m, o) + n(/^\s*(\d+) flaky/m, o) });
const lines = (o) => ({ passed: (o.match(/^PASS /gm) ?? []).length, failed: (o.match(/^FAIL /gm) ?? []).length, skipped: 0 });

const first = await Promise.all([
  run("vendor", "npm", ["run", "-s", "vendor:check"]), run("types", "tsc", ["--noEmit"]), run("unit", "vitest", ["run", "tests/unit"], tests), run("docs", "node", ["tools/docs-check.mjs"], lines),
  run("workflows", "node", ["tools/workflow-check.mjs"], lines), run("infra", "node", ["tools/infra-check.mjs"], lines),
  run("build", "npm", ["run", "-s", "build"]),
]);
if (first.at(-1)) {
  await run("deploy-dry-run", "node", ["tools/deploy-check.mjs"], lines); await run("keys", "node", ["tools/keys-check.mjs"], lines);
  const { stop } = await startStack({ fresh: true });
  try {
    await run("api", "vitest", ["run", "tests/api"], tests);
    await run("browser", "playwright", ["test"], journeys);
    await run("conformance", "node", ["tools/conformance.mjs"], lines);
  } finally { stop(); await new Promise((r) => setTimeout(r, 1500)); }
  // These start their own copies, so each begins from empty databases.
  await run("addresses", "npm", ["run", "-s", "test:addresses"], tests); await new Promise((r) => setTimeout(r, 1500));
  await run("allowance", "npm", ["run", "-s", "test:allowance"], tests); await new Promise((r) => setTimeout(r, 1500));
  await run("restart", "node", ["tools/restart-check.mjs"], lines); await new Promise((r) => setTimeout(r, 1500));
  await run("flows-scripted", "node", ["tools/flows.mjs"], (o) => ({ passed: (o.match(/^ok /gm) ?? []).length, failed: (o.match(/^no /gm) ?? []).length, skipped: 0 })); await new Promise((r) => setTimeout(r, 1500));
  await run("usage", "node", ["tools/usage.mjs"]); await new Promise((r) => setTimeout(r, 1500));
  await run("cold-start", "node", ["tools/cold.mjs", "3"], lines); await new Promise((r) => setTimeout(r, 1500));
  await run("budgets", "node", ["tools/budgets.mjs"], lines); await new Promise((r) => setTimeout(r, 1500));
  await run("incident", "node", ["tools/incident.mjs"], lines); await new Promise((r) => setTimeout(r, 1500));
  await run("harness", "node", ["tools/harness.mjs"], lines); await new Promise((r) => setTimeout(r, 1500));
  await run("hosted-rehearsal", "node", ["tools/hosted.mjs", "local"]); await new Promise((r) => setTimeout(r, 1500));
  await run("evals", "node", ["tools/evals.mjs"]); await new Promise((r) => setTimeout(r, 1500));
  await run("domain", "node", ["tools/domain-check.mjs"], lines);
}
const same = began === digest(), ok = results.length + blocked.filter((b) => b.name === "infra").length === CHECKS && results.every((r) => r.ok) && same;
if (!same) console.log("FAIL  The source changed while the checks ran, so the results do not describe one version.");
writeFileSync(`${root}reports/summary.json`, JSON.stringify({ at: new Date().toISOString(), command: "npm run verify", passed: ok, source_sha256: began, source_unchanged_during_run: same, model: "scripted fixture, not a live model", outside_services: "local stand-ins; no Google, Claude or paid service was used", node: process.version, results, blocked }, null, 2));
console.log(ok ? `\nEverything that could be checked here passed.${blocked.length ? ` Not checked: ${blocked.map((b) => b.name).join(", ")}.` : ""}` : "\nSomething failed."); process.exit(ok ? 0 : 1);
