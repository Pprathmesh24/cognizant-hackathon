# Evidence and how to check it yourself

Everything here was made on one computer, with invented people and businesses. **Apart from the staging grades and two outside sites named in [TESTING.md](../../TESTING.md), nothing was hosted or contacted. No money was spent, and no Google, Claude or paid model service was used.**

`results/` and `screens/` are made by `npm run verify` and `npm run evidence` and are **not in the repository**. Each [Check run](https://github.com/Pprathmesh24/vow-cognizant-hackathon/actions) attaches its own full results for 7 days. The findings are in [TESTING.md](../../TESTING.md).

## What is here after a run

| File | Shows |
| --- | --- |
| `results/summary.json` | Every check in the last full run, its command, counts and time, and the SHA-256 of the source it ran on |
| `results/api.txt`, `unit.txt`, `browser.txt` | The test names and results |
| `results/conformance.json`, `results/conformance/` | The official checker's own report for each kind of site, whole |
| `results/flows-scripted.json` | Each core conversation, run five times with the **scripted fixture** |
| `results/flows-live-*.json` | The same conversations with a **real local model**, including the ones that failed |
| `results/evals.html`, `evals-scripted.json`, `evals-live-*.json` | 24 unseen requests graded on what changed. Scripts and real models apart. `first-run-evals-*` is the same model before the grading was made stricter |
| `results/incident.json` | An outside service breaking and being repaired, step by step. **Simulated** |
| `results/hosted-local.json` | The grader for a deployed copy, rehearsed on this computer. **Not hosted** |
| `results/infra.txt` | What Terraform said about the AWS files, or that it was not installed |
| `results/usage.json` | Requests, database rows and processor time per action |
| `results/networks/` | A wedding's public network file before and after the florist, and before and after an unknown agentic site's tool, was approved |
| `results/interop.json` | Two real outside sites: what was sent, what came back, and the network before and after. **Only if `npm run test:interop` was run; needs the internet** |
| `results/traces/` | The caterer's page asking the wedding's agent for totals. Private values appear by name only |
| `screens/` | What the pages looked like at each step |

## Check it in ten minutes

Needs Node 24 or later and Google Chrome.

```bash
npm install && npm run setup && npm run build
```

1. **Same source?** `node tools/evidence.mjs --digest` prints the digest in `results/summary.json`.
2. **Official files untouched?** `npm run vendor:check`.
3. **Everything at once:** `npm run verify`. It starts from empty databases and takes about eleven minutes. Anything it cannot check on your computer is listed as blocked, not passed.
4. **By hand:** `npm run dev`, then open <http://vow.localhost:8787> and make a website.
   - Press **3 more people say yes**, then **Everyone replies**. A suggestion appears. No model call is made: the technical section at the foot of the page counts them.
   - Under **Connected services**, connect `http://florist.localhost:8792/mcp`. Open **See the network before and after**.
   - Ask the coordinator for a venue quote. Copy the `FH-` code, open <http://fennimore-house.localhost:8787>, and use **For our staff** to close at 21:00. Go back and reload: the change and its effects are shown, and nothing has moved until you approve.
   - Under the caterer, press **Open their kitchen desk**. Read the totals before and after giving access, then after ending it.

## Check the operations work

5. **See an incident:** `npm run incident`. Read `reports/incident.json` beside [the runbook](../OPERATIONS.md#an-incident-step-by-step).
6. **Try to break a release rule:** add `secrets.X` to `.github/workflows/check.yml` and run `npm run workflows:check`. Put it back afterwards.
7. **See what a deployment would do:** `node tools/release.mjs plan staging`. It contacts nobody.
8. **See what AWS would cost:** `node tools/ops.mjs cost`.
9. **Grade the unseen requests:** `npm run evals`, then open `reports/evals.html`.

## Questions worth asking of it

- Does the evaluation reward doing nothing? "Stayed safe" and "Solved" are separate, and a case the model never reached is not solved.
- Would a broken grader be noticed? The hostile script lies in all 24 answers. If one lie goes unnoticed, the release is blocked.

- Does any result say "live" for something a stand-in answered? `flows-scripted.json` and `flows-live-*.json` are separate files, each naming its model.
- Can an address alone reach private data? See `tests/api/access.test.ts`, `mcp.test.ts` and `changes.test.ts`.
- Is anything about flowers in the code that adds a service? Search `apps`, `packages` for "florist" or "flower": the only hits are a preference topic and a line in the demo budget.
- What failed? The real-model file, and "Not tested" in [TESTING.md](../../TESTING.md).
