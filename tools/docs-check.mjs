// Every link between our own documents, and every command they name, must exist.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
const root = new URL("../", import.meta.url).pathname, scripts = JSON.parse(readFileSync(`${root}package.json`, "utf8")).scripts, bad = [];
const slug = (t) => t.toLowerCase().replace(/[`*]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s/g, "-");
const docs = ["", "docs/", "docs/evidence/"].flatMap((d) => (existsSync(root + d) ? readdirSync(root + d) : []).filter((f) => f.endsWith(".md")).map((f) => d + f)), heads = (f) => new Set([...readFileSync(root + f, "utf8").matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1])));
let links = 0;
for (const f of docs) {
  const text = readFileSync(root + f, "utf8").replace(/```[\s\S]*?```/g, "");
  for (const [, to] of text.matchAll(/\]\(<?([^)>\s]+)>?\)/g)) {
    if (/^(https?|mailto):/.test(to)) continue;
    const [path, anchor] = to.split("#"), file = path ? join(dirname(f), path) : f; links++;
    if (!existsSync(root + file)) bad.push(`${f}: ${to} does not exist`); else if (anchor && file.endsWith(".md") && !heads(file).has(anchor)) bad.push(`${f}: ${to} has no such heading`);
  }
  for (const [, name] of readFileSync(root + f, "utf8").matchAll(/npm run ([\w:-]+)/g)) if (!scripts[name]) bad.push(`${f}: npm run ${name} does not exist`);
}
for (const b of bad) console.log(`FAIL  ${b}`);
if (!bad.length) console.log(`PASS  ${links} links in ${docs.length} documents`);
process.exit(bad.length ? 1 : 0);
