// Starts the whole local system: Worker with D1, the independent caterer, and the scripted fixture.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
const root = new URL("../", import.meta.url).pathname;

export async function startStack({ fresh = false, quiet = true, state = fresh ? ".wrangler/test-state" : ".wrangler/state", vars = {}, onLine } = {}) {
  const env = { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1", NO_COLOR: "1", CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false" };
  for (const port of [8787, 8790, 8792, 8799, 8801]) {
    if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) throw new Error(`Port ${port} is in use. Is the app already running?`);
  }
  const juniper = `${root}partners/juniper`, edge = `${root}apps/edge`;
  if (fresh) for (const d of [edge, juniper]) rmSync(`${d}/${state}`, { recursive: true, force: true });
  spawnSync("node", [`${root}tools/setup.mjs`], { stdio: "ignore" }); // adds only what is missing
  if (!existsSync(`${edge}/public/index.html`) || !existsSync(`${juniper}/dist/index.html`)) { const b = spawnSync("npm", ["run", "-s", "build"], { cwd: root, stdio: "inherit" }); if (b.status) throw new Error("Build failed."); }
  const wrangler = `${root}node_modules/.bin/wrangler`;
  for (const [cwd, name] of [[edge, "vow"], [juniper, "juniper"]]) {
    const migrated = spawnSync(wrangler, ["d1", "migrations", "apply", name, "--local", "--persist-to", state], { cwd, env, encoding: "utf8" });
    if (migrated.status) throw new Error(migrated.stdout + migrated.stderr);
  }
  const children = [];
  const run = (name, command, args, cwd, extra = {}) => {
    const child = spawn(command, args, { cwd, env: { ...env, ...extra }, stdio: ["ignore", "pipe", "pipe"], detached: true });
    child.log = "";
    for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { child.log = (child.log + d).slice(-20_000); if (!quiet) process.stdout.write(`[${name}] ${d}`); if (onLine) { const lines = ((s.rest ?? "") + d).split("\n"); s.rest = lines.pop(); for (const l of lines) onLine(name, l); } });
    children.push(child);
    return child;
  };
  const more = (names) => names.flatMap(([from, to]) => (vars[from] ? ["--var", `${to}:${vars[from]}`] : []));
  run("fixture", "node", [`${root}tools/scripted-model.mjs`], root);
  // Optional extras: a florist that offers only MCP, and practice versions of Google's services.
  run("florist", "node", [`${root}partners/florist/serve.mjs`, "8792"], root);
  run("google-standin", "node", [`${root}tools/google-standin.mjs`, "8801"], root);
  // Two Workers with two databases, as they would be when hosted.
  run("juniper", wrangler, ["dev", "--port", "8790", "--inspector-port", "9231", "--persist-to", state, "--show-interactive-dev-session=false", ...more([["base", "MODEL_BASE"], ["name", "MODEL_NAME"]])], juniper);
  const worker = run("worker", wrangler, ["dev", "--test-scheduled", "--port", "8787", "--persist-to", state, "--show-interactive-dev-session=false", "--var", "GOOGLE_STANDIN:http://127.0.0.1:8801", ...more([["base", "MODEL_UPSTREAM"], ["name", "MODEL_NAME"], ["usage", "USAGE_LOG"], ["limit", "MODEL_DAILY_LIMIT"], ["limit", "MODEL_VISITOR_LIMIT"], ["tokens", "MODEL_DAILY_TOKENS"], ["budgets", "MODEL_BUDGETS"], ["pool", "SITE_POOL"], ["sponsored", "SPONSORED_AI"], ["sponsor_key", "SPONSOR_KEY"]])], edge);
  const stop = () => { for (const c of children) { try { process.kill(-c.pid, "SIGTERM"); } catch {} } };
  process.once("exit", stop); // also when the calling script breaks
  const ready = async (url) => { for (let i = 0; i < 300; i++) { if (await fetch(url).then((r) => r.ok, () => false)) return; await new Promise((f) => setTimeout(f, 100)); } stop(); throw new Error(`${url} did not start.\n${worker.log}`); };
  await Promise.all([ready("http://vow.localhost:8787/api/state"), ready("http://juniper.localhost:8790/agent-manifest.json"), ready("http://127.0.0.1:8799/v1/models"), ready("http://florist.localhost:8792/"), ready("http://127.0.0.1:8801/standin/state")]);
  return { stop, worker };
}
