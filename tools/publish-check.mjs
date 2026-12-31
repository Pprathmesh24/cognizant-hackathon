// Reads exactly what is staged for a commit and stops on anything private. Run it before every commit; see docs/OPERATIONS.md.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
const root = new URL("../", import.meta.url).pathname, git = (...a) => spawnSync("git", a, { cwd: root, maxBuffer: 1 << 28 }).stdout;
const PATHS = /(^|\/)(\.private|\.tools|\.wrangler|\.deploy|\.release|\.release-kept|\.terraform|\.build|\.test-output|node_modules|dist|reports|test-results|playwright-report)\/|(^|\/)(\.DS_Store|\.dev\.vars|\.env[^/]*|id_[a-z0-9]+)$|\.(tfstate.*|tfvars|pem|key|p12|sqlite.*|log)$|^docs\/evidence\/(results|screens)\/|^apps\/edge\/public\/|^partners\/juniper\/data\//;
const WORDS = [[/\/Users\/\w|\/home\/(?!runner|pwuser)\w+\/|\/private\/(tmp|var)\/|[A-Z]:\\Users\\/, "a machine path"], [/-----BEGIN [A-Z ]*PRIVATE KEY/, "a private key"], [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/, "an AWS key"], [/\bgh[pousr]_\w{20,}|\bgithub_pat_\w{20,}/, "a GitHub token"], [/\bsk-(?!or-v1-test-only)[\w-]{20,}/, "a model key"], [/\bAIza[\w-]{30,}|\bya29\.[\w-]{10,}|\bGOCSPX-[\w-]{10,}/, "a Google key"], [/\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/, "a signed token"], [/#(enter|code)=[\w-]{16,}/, "a private link"], [/"d":\s*"[\w-]{40,}"/, "a private signing key"], [/account(_id|Id|\/|["' :=-]+)["' :=]*[0-9a-f]{32}\b/i, "a Cloudflare account"], [/\b(?!(\d)\1{11}|123456789012)\d{12}\b(?=.{0,40}(account|arn))|arn:aws:\w*:[\w-]*:(?!(\d)\3{11}|123456789012)\d{12}/i, "an AWS account"], [/[\w.+-]+@(?!example\.|users\.noreply\.github\.com|anthropic\.com)(gmail|googlemail|outlook|hotmail|icloud|yahoo|proton(mail)?)\.\w+|[\w.+-]+@[\w.-]+\.ac\.uk/i, "a personal address"]];
export const pathProblem = (p) => PATHS.test(p), textProblems = (text, own = []) => [...WORDS.filter(([r]) => r.test(text)).map(([, why]) => why), ...(own.some((o) => text.includes(o)) ? ["something on this computer's own private list"] : [])];
if (process.argv[1] === new URL(import.meta.url).pathname) {
  // Real identifiers are listed only in a file that is never committed, together with this computer's own names.
  const list = `${root}.private/never-publish.txt`, own = [userInfo().username, homedir(), ...(existsSync(list) ? readFileSync(list, "utf8").split("\n").map((l) => l.trim()) : [])].filter((s) => s.length > 5 && !["runner", "pwuser"].includes(s)), bad = [];
  const all = process.argv.includes("--all"), files = String(all ? git("ls-files", "-z") : git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z")).split("\0").filter(Boolean);
  for (const f of files) {
    if (pathProblem(f)) bad.push(`${f} must stay out of the repository`); const bytes = git("show", `:${f}`); if (bytes.length > 2_000_000) bad.push(`${f} is ${Math.round(bytes.length / 1e6)} MB`);
    if (!f.startsWith("vendor/")) for (const why of textProblems(bytes.toString("latin1"), own)) bad.push(`${f} holds ${why}`);
  }
  const who = String(git("config", "user.email")).trim(); if (!process.env.CI && !who.endsWith("@users.noreply.github.com")) bad.push("the commit address is not a GitHub noreply address");
  for (const b of bad) console.log(`FAIL  ${b}`); if (!bad.length) console.log(`PASS  ${files.length} files, nothing private found`); process.exit(bad.length ? 1 : 0);
}
