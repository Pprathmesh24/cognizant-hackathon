// Checks our GitHub workflows without running them: pinned, no secrets on pull requests, a person before anything live.
import { readdirSync, readFileSync } from "node:fs";
const root = new URL("../", import.meta.url).pathname, KNOWN = ["actions/checkout", "actions/setup-node", "actions/upload-artifact", "hashicorp/setup-terraform", "aws-actions/configure-aws-credentials"];

/** Reads our own plain style of workflow. Anything it does not recognise is a problem, not something to skip. */
export function problems(name, text) {
  const bad = [], say = (line, why) => bad.push(`${name}:${line} ${why}`), rows = text.split("\n").map((t, i) => ({ n: i + 1, t: t.replace(/\s+$/, ""), in: t.search(/\S/) })).filter((r) => r.t && !/^\s*#/.test(r.t));
  const block = (key, from = rows, depth = 0) => { const i = from.findIndex((r) => r.in === depth && r.t.trim().split(":")[0] === key); if (i < 0) return null; let j = i + 1; while (j < from.length && from[j].in > depth) j++; return { n: from[i].n, own: from[i].t.trim().slice(key.length + 1).trim(), rows: from.slice(i + 1, j) }; };
  if (/\t|<<:|\s&\w|:\s*\*\w/.test(text)) say(1, "uses tabs, anchors or merges, which this check cannot follow");
  const on = block("on"), starts = on ? (on.own ? [on.own] : on.rows.filter((r) => r.in === 2).map((r) => r.t.trim().split(":")[0])) : [];
  if (!starts.length || starts.some((s) => !["pull_request", "push", "workflow_dispatch"].includes(s))) say(on?.n ?? 1, `may only start from a pull request, a push to main or by hand, not ${starts.join(", ") || "nothing"}`);
  if (starts.includes("push") && !/^ {2}push:\n {4}branches: \[main\]$/m.test(text)) say(on.n, "may run on a push only to main");
  const top = block("permissions"); if (!top || top.own || top.rows.map((r) => r.t.trim()).join() !== "contents: read") say(top?.n ?? 1, "must start from contents: read only");
  const jobs = block("jobs"); if (!jobs) say(1, "has no jobs");
  for (const head of jobs?.rows.filter((r) => r.in === 2) ?? []) {
    const job = block(head.t.trim().replace(/:$/, ""), jobs.rows, 2), all = job.rows, body = all.map((r) => r.t).join("\n"), direct = (k) => all.find((r) => r.in === 4 && r.t.trim().startsWith(`${k}:`)), id = head.t.trim();
    if (!direct("timeout-minutes")) say(head.n, `${id} has no time limit`); if (direct("runs-on")?.t.trim() !== "runs-on: ubuntu-24.04") say(head.n, `${id} must name one runner version`);
    if (direct("uses")) say(head.n, `${id} calls another workflow, which this check cannot follow`);
    const live = /\bsecrets\b|id-token|--live|\bterraform\s+(apply|destroy)/.test(body), gate = direct("environment");
    if (live && !gate) say(head.n, `${id} can change something live but waits for nobody`); if (live && starts.some((s) => s !== "workflow_dispatch")) say(head.n, `${id} can start by itself and must have no secrets`);
    if (/terraform\s+(apply|destroy)/.test(body)) say(head.n, `${id} applies Terraform. That is done by the owner, not here`);
    for (const r of block("permissions", all, 4)?.rows ?? []) if (!["contents: read", "actions: read", "id-token: write"].includes(r.t.trim())) say(r.n, `asks for ${r.t.trim()}`); if (block("permissions", all, 4)?.own) say(head.n, `${id} has permissions in a form this check cannot follow`);
    let run = -1;
    for (const [i, r] of all.entries()) {
      const t = r.t.trim().replace(/^- /, ""), uses = /^uses:\s*(\S+)(.*)$/.exec(t);
      if (uses) {
        const [, what, note] = uses, [action, ref] = what.split("@");
        if (!KNOWN.includes(action)) say(r.n, `uses ${action}, which is not on our list`); if (!/^[0-9a-f]{40}$/.test(ref ?? "")) say(r.n, `${action} is not fixed to one commit`); if (!/#\s*v\d+\.\d+\.\d+/.test(note)) say(r.n, `${action} does not say which version it is`);
        if (action === "actions/checkout" && !/persist-credentials: false/.test(all.slice(i, i + 4).map((x) => x.t).join())) say(r.n, "leaves a repository sign-in behind");
      }
      if (/^run:/.test(t)) run = r.in + (/^\s*- /.test(r.t) ? 2 : 0); else if (r.in <= run) run = -1;
      if (run >= 0 && /\$\{\{/.test(t)) say(r.n, "puts outside text straight into a command. Pass it through env"); if (run >= 0 && /(curl|wget)\b.*\|\s*(ba|z)?sh/.test(t)) say(r.n, "runs a script straight from the internet");
      if (/continue-on-error|self-hosted/.test(t)) say(r.n, "is not allowed here");
    }
  }
  return bad;
}
export const dockerProblems = (text) => text.split("\n").flatMap((l, i) => (/^FROM\s/.test(l) && !/@sha256:[0-9a-f]{64}(\s|$)/.test(l) ? [`Dockerfile:${i + 1} is not fixed to one image`] : /^\s*(ARG|ENV)\b.*(SECRET|TOKEN|KEY|PASSWORD)/i.test(l) ? [`Dockerfile:${i + 1} may hold a secret`] : /^ADD\s+http/.test(l) ? [`Dockerfile:${i + 1} fetches from an address`] : [])).concat(/^USER (?!root)/m.test(text) ? [] : ["Dockerfile runs as root"]);
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const dir = `${root}.github/workflows/`, files = readdirSync(dir), bad = [...files.flatMap((f) => problems(f, readFileSync(dir + f, "utf8"))), ...dockerProblems(readFileSync(`${root}infra/docker/Dockerfile`, "utf8"))];
  for (const b of bad) console.log(`FAIL  ${b}`); if (!bad.length) for (const f of [...files, "Dockerfile"]) console.log(`PASS  ${f}`); process.exit(bad.length ? 1 : 0);
}
