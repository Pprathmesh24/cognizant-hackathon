import { describe, expect, it } from "vitest";
// @ts-expect-error plain JavaScript tool
import { pathProblem, textProblems } from "../../tools/publish-check.mjs";
// Built from pieces, so this file does not itself look like a leak.
const j = (...p: string[]) => p.join("");
describe("what may be published", () => {
  it.each([".private/NOTES.md", "apps/edge/.dev.vars", "infra/aws/ops/terraform.tfstate", "infra/aws/ops/terraform.tfstate.backup", "reports/summary.json", "docs/evidence/results/api.txt", ".tools/terraform", "partners/juniper/data/x", "a/.DS_Store", "x.pem", ".env.local", "apps/edge/.wrangler/state/v3/d1/x.sqlite"])("keeps %s out", (p) => expect(pathProblem(p)).toBe(true));
  it.each(["README.md", "infra/aws/ops/.terraform.lock.hcl", "apps/edge/src/index.ts", "docs/evidence/README.md", "packages/genesis/src/tools.ts"])("lets %s in", (p) => expect(pathProblem(p)).toBe(false));
  it.each([["a machine path", j("/Us", "ers/someone/x")], ["a private key", j("-----BEGIN ", "PRIVATE KEY-----")], ["an AWS key", j("AK", "IAABCDEFGHIJKLMNOP")], ["a GitHub token", j("gh", "o_abcdefghijklmnopqrstuvwxyz")], ["a model key", j("sk-", "or-v1-0123456789abcdef0123456789")], ["a personal address", j("someone@gm", "ail.com")], ["a Cloudflare account", j('"account_id": "', "0123456789abcdef".repeat(2), '"')], ["an AWS account", j("arn:aws:iam:", ":210987654321:role/x")]])("notices %s", (why, text) => expect(textProblems(text)).toContain(why));
  it("uses this computer's own list, and leaves invented values alone", () => { expect(textProblems("id 77-real-77", ["77-real-77"])).toHaveLength(1); expect(textProblems("one@example.com sk-or-v1-test-only-not-a-real-key arn:aws:iam::123456789012:role/x https://claude.ai")).toEqual([]); });
});
