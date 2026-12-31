// Runs a command against a fresh copy of the local system, then stops it.
import { spawn } from "node:child_process";
import { startStack } from "./stack.mjs";
const { stop } = await startStack({ fresh: true, vars: { pool: process.env.TEST_SITE_POOL } });
const child = spawn(process.argv[2], process.argv.slice(3), { stdio: "inherit", env: { ...process.env, PATH: `${process.cwd()}/node_modules/.bin:${process.env.PATH}` } });
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { child.kill(); stop(); process.exit(1); });
child.on("exit", (code) => { stop(); process.exit(code ?? 1); });
