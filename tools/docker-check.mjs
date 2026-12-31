// Builds the evaluation image and runs every check inside it, as CI does. Results land in reports/.
// The official checker never turns Chrome's own sandbox off, and that sandbox needs system calls Docker's default filter blocks.
// So the filter is lifted, and the container is held more tightly elsewhere: no network, no root, no capabilities, no way to gain any.
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync } from "node:fs";
const root = new URL("../", import.meta.url).pathname, reports = `${root}reports`;
if (spawnSync("docker", ["version"], { stdio: "ignore" }).status !== 0) { console.log("BLOCKED  Docker is not running here, so the image was not built."); process.exit(2); }
const go = (args) => { const r = spawnSync("docker", args, { cwd: root, stdio: "inherit" }); if (r.status) process.exit(r.status ?? 1); };
mkdirSync(reports, { recursive: true }); if (process.env.CI) chmodSync(reports, 0o777); // the image's own user must be able to write here
go(["build", "-f", "infra/docker/Dockerfile", "-t", "vow-check", "."]);
go(["run", "--rm", "--init", "--shm-size=1g", "--network=none", "--cap-drop=ALL", "--security-opt=no-new-privileges", "--security-opt=seccomp=unconfined", "-v", `${reports}:/app/reports`, "vow-check"]);
