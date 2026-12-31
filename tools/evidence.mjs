// Copies the last results into docs/evidence, with a digest of the source they describe. Stops if anything secret is in them.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
const root = new URL("../", import.meta.url).pathname;
const SOURCE = ["apps/edge/src", "apps/edge/migrations", "apps/edge/static", "apps/edge/wrangler.jsonc", "apps/shell", "packages", "partners", "tests", "tools", "vendor", "package.json", "package-lock.json", "tsconfig.json", "playwright.config.ts", "vitest.config.ts", "infra", "evals", ".github", ".dockerignore"];
const files = (p) => !existsSync(root + p) ? [] : statSync(root + p).isFile() ? [p] : readdirSync(root + p).filter((f) => !/^(node_modules|dist|\.wrangler|\.terraform|\.build|\.dev\.vars|\.DS_Store)$/.test(f)).flatMap((f) => files(`${p}/${f}`));
/** SHA-256 of every source file's own SHA-256 and path, in order. Results name it, so anyone can tell which version they describe. */
export const digest = () => createHash("sha256").update(SOURCE.flatMap(files).sort().map((f) => `${createHash("sha256").update(readFileSync(root + f)).digest("hex")}  ${f}\n`).join("")).digest("hex");

if (process.argv[1] === new URL(import.meta.url).pathname) {
  if (process.argv.includes("--digest")) { console.log(digest()); process.exit(0); }
  const summary = JSON.parse(readFileSync(`${root}reports/summary.json`, "utf8")), out = `${root}docs/evidence/`;
  if (!summary.passed || summary.source_sha256 !== digest()) { console.error("The last verification did not pass, or the source changed since. Run npm run verify first."); process.exit(1); }
  const secrets = [...["apps/edge/.dev.vars", "partners/juniper/.dev.vars"].filter((f) => existsSync(root + f)).flatMap((f) => [...readFileSync(root + f, "utf8").matchAll(/"d":\s*"([\w-]{20,})"|SITE_SECRET=["']?([\w+/=-]{16,})/g)].map((m) => m[1] ?? m[2]))];
  const all = readdirSync(`${root}reports`, { recursive: true }).filter((f) => statSync(`${root}reports/${f}`).isFile());
  for (const f of all.filter((f) => !f.endsWith(".png"))) {
    const text = readFileSync(`${root}reports/${f}`, "utf8"), bad = secrets.some((s) => text.includes(s)) ? "a secret" : /eyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/.test(text) ? "a signed proof" : /#(enter|code)=[\w-]{8,}/.test(text) ? "a private link" : null;
    if (bad) { console.error(`reports/${f} contains ${bad}. Nothing was copied.`); process.exit(1); }
  }
  mkdirSync(out, { recursive: true });
  for (const f of ["results", "screens"]) rmSync(out + f, { recursive: true, force: true });
  cpSync(`${root}reports`, `${out}results`, { recursive: true, filter: (f) => !f.includes("/reports/screens") }); if (existsSync(`${root}reports/screens`)) cpSync(`${root}reports/screens`, `${out}screens`, { recursive: true });
  console.log(`Copied ${all.length} files for source ${summary.source_sha256.slice(0, 12)}.`);
}
