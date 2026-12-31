// On GitHub, carries what a release wrote down (names, versions, ids; never a secret) from one run to the next.
//   node tools/release-state.mjs get|keep staging
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
const [what, env] = process.argv.slice(2), root = new URL("../", import.meta.url).pathname, file = `${root}.release/${env}.json`, kept = `${root}.release-kept`;
if (!["staging", "production"].includes(env)) { console.error("Choose staging or production."); process.exit(1); }
if (what === "keep") {
  mkdirSync(kept, { recursive: true }); // an empty record says: there is nothing of ours there now
  if (existsSync(file)) copyFileSync(file, `${kept}/${env}.json`); else writeFileSync(`${kept}/${env}.json`, "null"); process.exit(0);
}
const gh = (...a) => { const r = spawnSync("gh", a, { encoding: "utf8" }); if (r.status) { console.error(r.stderr); process.exit(1); } return r.stdout; };
const found = JSON.parse(gh("api", `repos/${process.env.GITHUB_REPOSITORY}/actions/artifacts?name=release-state-${env}&per_page=1`)).artifacts[0];
if (!found) { console.log("Nothing was released from here before."); process.exit(0); }
// Without its record a release could take another project's names for its own, so a lost record stops everything.
if (found.expired) { console.error("The record of the last release has expired. Release from the computer that keeps a copy."); process.exit(1); }
mkdirSync(kept, { recursive: true }); gh("run", "download", String(found.workflow_run.id), "--name", `release-state-${env}`, "--dir", kept);
const text = readFileSync(`${kept}/${env}.json`, "utf8"); if (text.trim() !== "null") { mkdirSync(`${root}.release`, { recursive: true }); writeFileSync(file, text); }
