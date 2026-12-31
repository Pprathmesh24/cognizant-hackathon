import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { expect, it } from "vitest";
// @ts-expect-error plain JavaScript tool
import { invented, send } from "../../tools/ops.mjs";
// @ts-expect-error plain JavaScript tool
import { dockerProblems, problems } from "../../tools/workflow-check.mjs";
const dir = ".github/workflows/", at = (f: string) => readFileSync(dir + f, "utf8"), check = at("check.yml"), release = at("release.yml"), aws = at("aws-ops.yml");

it("our workflows and image pass", () => { for (const f of readdirSync(dir)) expect(problems(f, at(f))).toEqual([]); expect(dockerProblems(readFileSync("infra/docker/Dockerfile", "utf8"))).toEqual([]); });
it.each<[string, string, [string | RegExp, string], RegExp]>([
  ["an action that can move", check, [/@3d3c42e5\w+/, "@v7"], /not fixed to one commit/], ["an unknown action", check, ["actions/setup-node@", "someone/setup@"], /not on our list/],
  ["starting on outside code with our rights", check, ["  pull_request:", "  pull_request_target:"], /may only start/], ["a timer", aws, ["  workflow_dispatch:", "  schedule:\n    - cron: '0 0 * * *'"], /may only start/],
  ["a push to any branch", check, ["    branches: [main]\n", ""], /only to main/], ["a push to another branch", check, ["[main]", "[main, dev]"], /only to main/], ["a secret on a pull request", check, ["- run: npm test", "- run: npm test\n        env:\n          K: ${{ secrets.K }}"], /must have no secrets/], ["write access", check, ["contents: read", "contents: write"], /contents: read only/],
  ["a sign-in on a pull request", check, ["    timeout-minutes: 10", "    timeout-minutes: 10\n    permissions:\n      id-token: write"], /start by itself/], ["no person before a deploy", release, ["    environment: ${{ inputs.environment }}\n", ""], /waits for nobody/],
  ["no person before AWS", aws, ["    environment: aws-ops\n", ""], /waits for nobody/], ["text from outside inside a command", release, ['get "$TARGET"', "get ${{ inputs.environment }}"], /straight into a command/],
  ["no time limit", check, ["    timeout-minutes: 10\n", ""], /no time limit/], ["a sign-in left behind", check, ["persist-credentials: false", "persist-credentials: true"], /sign-in behind/],
  ["applying Terraform", release, ["- run: npm run build", "- run: terraform apply -auto-approve"], /applies Terraform/], ["a script from the internet", check, ["- run: npm test", "- run: curl https://x.example/a | sh"], /from the internet/],
])("the check refuses %s", (_n, text, [a, b], why) => { const changed = text.replace(a, b); expect(changed).not.toBe(text); expect(problems("x.yml", changed).join("\n")).toMatch(why); });
it("an image that can move, or runs as root, is refused", () => { expect(dockerProblems("FROM node:24\nUSER app")).toHaveLength(1); expect(dockerProblems(`FROM node@sha256:${"a".repeat(64)}`)).toEqual(["Dockerfile runs as root"]); });

it("the plan goes to the person approving, with a code that stands for it", () => {
  const d = mkdtempSync(".deploy/t-"), env = { ...process.env, GITHUB_STEP_SUMMARY: `${d}/s`, GITHUB_OUTPUT: `${d}/o` }, r = spawnSync("node", ["tools/release.mjs", "plan", "staging", "--account", "a".repeat(32), "--subdomain", "example-owner", "--summary"], { env, encoding: "utf8" });
  try { expect(r.status).toBe(0); const code = /^approval=([0-9a-f]{16})$/m.exec(readFileSync(`${d}/o`, "utf8"))![1]!; expect(readFileSync(`${d}/s`, "utf8")).toContain(code); expect(r.stdout).toMatch(/Nothing was contacted/); } finally { rmSync(d, { recursive: true }); }
});
it("one invented batch goes out once, and to the right account only", async () => {
  const calls: string[][] = [], run = async (a: string[]) => { calls.push(a); return { code: 0, out: a[0] === "sts" ? '{"Account":"123456789012"}' : "", err: "" }; }, o = { name: "run-1", run, write: () => {}, read: () => '{"done":true,"incidents":1}' };
  expect(await send({ ...o, account: "123456789012" } as any)).toEqual({ done: true, incidents: 1 }); expect(calls.map((c) => c[1])).toEqual(["get-caller-identity", "put-object", "invoke"]);
  calls.length = 0; await expect(send({ ...o, account: "999999999999" } as any)).rejects.toThrow(/different account/); expect(calls).toHaveLength(1); expect(invented()).not.toMatch(/http|@|guest/i);
});
