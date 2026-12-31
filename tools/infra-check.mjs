// Checks the AWS files with Terraform and a pretend AWS. It signs in nowhere and applies nothing.
// Ends with 2, not 0, when Terraform is not installed: not checked is not the same as passed.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
const root = new URL("../", import.meta.url).pathname, tool = existsSync(`${root}.tools/terraform`) ? `${root}.tools/terraform` : "terraform";
if (spawnSync(tool, ["version"]).status !== 0) { console.log("BLOCKED  Terraform is not installed here, so the AWS files were not checked by it."); process.exit(2); }
// No credentials reach it, so even a mistake could not touch an account.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^AWS_|TOKEN|SECRET/i.test(k))); Object.assign(env, { AWS_EC2_METADATA_DISABLED: "true", AWS_SHARED_CREDENTIALS_FILE: "/dev/null", AWS_CONFIG_FILE: "/dev/null", TF_IN_AUTOMATION: "1", CHECKPOINT_DISABLE: "1" });
// One shared copy of the plugins, inside this folder. Terraform checks each against its signed list.
if (existsSync(`${root}.tools/plugins`)) env.TF_PLUGIN_CACHE_DIR = `${root}.tools/plugins`;
let bad = 0; const go = (name, args) => { const r = spawnSync(tool, args, { cwd: root, env, encoding: "utf8" }); if (r.status) bad++; console.log(`${r.status ? "FAIL" : "PASS"}  ${name}${r.status ? `\n${r.stdout}${r.stderr}` : ""}`); return !r.status; };
go("format", ["fmt", "-check", "-recursive", "infra/aws"]);
for (const d of ["billing", "ops", "github"]) { const at = `-chdir=infra/aws/${d}`; if (go(`${d}: get ready`, [at, "init", "-backend=false", "-input=false", "-no-color"]) && go(`${d}: valid`, [at, "validate", "-no-color"])) go(`${d}: tests`, [at, "test", "-no-color"]); }
process.exit(bad ? 1 : 0);
