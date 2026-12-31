# Operations runbook

How the hybrid is run, for the owner, reviewers and any new session. The brief is [here](BRIEF.md#phases-45-to-49-hybrid-operations-added-31-december-2026); progress is in [ROADMAP.md](../ROADMAP.md); results are in [TESTING.md](../TESTING.md).

**State words:** *planned* (written down), *local* (works on this computer), *mocked* (Terraform against an imitation of AWS), *simulated* (our stand-in for a service), *live* (the real service), *blocked* (waits for someone), *paid* (costs money). **Today only Cloudflare staging is live, and nothing has cost money.**

## How the parts fit

```mermaid
flowchart LR
  V[Visitor's browser<br/>agents run here] --> W[Cloudflare Workers + D1<br/>the wedding application]
  V --> J[Juniper<br/>separate Worker + D1]
  W -. "after the answer has gone" .-> C[(Hourly counters<br/>labels and numbers only)]
  C -. "one allowlisted batch, by hand" .-> L[Local analyser]
  C -. "same batch, only if approved" .-> A[AWS: private S3 + one Lambda<br/>off by default]
  G[GitHub Actions<br/>checks only, no secrets] -. "a person approves" .-> W
```

Solid lines are the product. Dotted lines are operations, and any of them can be missing without anyone at a wedding noticing. The incident rehearsal removes the counters while requests run and checks this.

**What may leave for AWS:** hour, a fixed name, short labels such as `c1`, an outcome from a fixed list, a count and a time. A batch holding anything else is refused whole, by the sender and again by the receiver ([allow.mjs](../packages/ops/allow.mjs)).

## What each part does

| Part | What it does and why | Price risk | Proof | Limits |
| --- | --- | --- | --- | --- |
| Workers + D1 | Serves every site, each on its own address | $0 on Free: past a limit, requests are refused, not billed | Whole test suite locally, and [staging](../TESTING.md#hosted-results-31-december-2026-2305-utc) | 3 of 158 requests passed 10 ms of CPU. None was stopped |
| [release.mjs](../tools/release.mjs) | Plans, deploys, goes back, removes. Acts only on the code for one exact plan | None by itself | 9 tests on a pretend Cloudflare, and two real staging deployments | Rollback and removal not yet used for real |
| [hosted.mjs](../tools/hosted.mjs) | Grades a deployed copy | None | 8 checks against the local copy, 16 against staging | The checker's real-model request is not made |
| AWS Budgets | Emails when a charge or usage appears | Notifications are free | Terraform tests with a mocked AWS | Late by hours. Does not stop anything |
| S3 | Holds one small batch and one answer, privately, for 7 days | Under a cent a month | As above | No free amount is listed for S3 |
| Lambda | Runs the same analysis as the local tool | Far inside the monthly free allowance | The same code is tested locally | One batch a day |
| CloudWatch | 3 fixed numbers, 2 alarms, 3 days of logs | $0, or up to $1.10 a month if your other projects already use the free amount | Cost sums tested | Alarms notify nobody yet |
| EventBridge schedule | Not created unless switched on, and then disabled | None | Written | Cloudflare already runs our real timers |
| [GitHub workflows](../.github/workflows/check.yml) | Check pull requests; deploy after a person approves | Public repositories run free. A private one has a monthly allowance | A checker, and 14 deliberate breaks it must catch | Checks run on GitHub. Releases and AWS never have |
| [Docker image](../infra/docker/Dockerfile) | The same checks on any machine | None | Fixed to exact images | Built only in CI. No Docker on the owner's computer |
| [Evaluations](../evals/cases.json) | 24 unseen requests, graded on what changed | $0 locally | [Results](../TESTING.md#unseen-requests) | Small. One run of each |
| [Token budgets](../packages/genesis/src/budget.ts) | One limit on calls and tokens for each message, partner sites included | They lower it | 34 unit tests and [17 in Chrome](../TESTING.md#token-and-call-budgets) | Provisional until a hosted model is measured |
| [Couple's allowance](../apps/edge/src/allowance.ts) | Lets a couple pay for guests' questions, up to an amount | Real money once switched on. **Off** | 6 unit tests, 6 with a pretend provider, 1 in Chrome | No real provider yet |
| [Everyday answers](../packages/vow/src/answers.ts) | Answers dates, times and places from the details | They lower it | 46 unit tests, 1 API, 1 in Chrome | English only |
| Circuit breaker | Leaves one failing outside service alone, for one wedding | None | 4 API tests, one in Chrome, and the rehearsal | Outside MCP services only, not agentic sites |

## Accounts

| Account | State on 31 December |
| --- | --- |
| Cloudflare | **In use**, on the Free plan: staging only, 12 Workers and 2 databases. Wrangler on the owner's computer was signed in again with [only the permissions a release needs](#hosted-claude-and-google-checks), without billing |
| AWS | **Waits for the owner** to sign in or recover an account. No duplicate |
| GitHub | [Published](https://github.com/Pprathmesh24/vow-cognizant-hackathon) with the owner's yes. Checks only: no secrets, and no environments yet |

The owner alone types passwords, codes and payment details, accepts terms and submits accounts. Claude does not look at the tab meanwhile.

**If the AWS account turns out to be new:** the [Free Plan](https://aws.amazon.com/free/) gives $100 in credits and up to $100 more. It ends after 6 months or when the credits run out, whichever is first. It is only for people who never had an AWS account. Joining AWS Organizations or Control Tower moves it to a paid plan. When it ends the account is suspended, and data is erased after 90 days. AWS's own pages disagree on whether credits last 6 or 12 months.

**If it already exists:** look first at the plan, the current bill and what other projects use. Change nothing.

## Costs

Published prices for London, read on 31 December 2026, before credits and free allowances. Recalculate with `node tools/ops.mjs cost`.

| Work | Cost |
| --- | --- |
| One run, usual (half a second, 4 KB) | $0.00002 |
| One run, the worst the settings allow (10 s, 64 KB) | $0.00005 |
| A month at one run a day, worst | $0.0015 |
| A month if someone started it 100 times a day by mistake | $0.11 |
| Metrics and alarms, only if the free allowance is already used by other projects | $1.10 a month |

**What stops spending:** it is off until switched on; one run at a time, by hand; one batch a day; 64 KB, 10 seconds, 128 MB, no retries; permissions that end on 15 January 2027; the kill switch. **What only tells you:** the two budgets. AWS updates billing data up to three times a day, usually 8 to 12 hours apart, and some charges arrive later still. Forecasts need about five weeks of history, so they say nothing useful this month. An alert is never a cap.

| Alert | Fires when |
| --- | --- |
| `vow-any-real-charge` | More than $0.01 is really charged, after credits |
| `vow-usage-before-credits` | Usage passes $2, $5 or $10, or is forecast to pass $5, credits ignored |

Both watch the whole account, so another project can set them off. They change nothing in it.

## Least privilege

| Who | May | May not |
| --- | --- | --- |
| Pull request checks | Read the code | See a secret, write, reach an account |
| Release job | Use one Cloudflare token kept in the environment, after a person approves | Start by itself; do anything but the approved plan |
| AWS GitHub role | Put one batch, start one function, read one answer, for 15 minutes | Create, change or delete anything. Any other repository or environment |
| Lambda | Read `inbox/`, write `claims/` and `results/`, write its log | List the bucket, reach anything else, or act after the end date |
| Terraform | Runs on the owner's computer | Run in GitHub at all |

Cloudflare deployments from GitHub need a stored token, because Wrangler takes one. It should cover only Workers and D1 in this account. AWS needs no stored key.

## Switching on, in order

Each row needs its own yes. Before asking, Claude shows the account, the changes, what becomes visible, the cost and the way back.

| | Step | Command |
| --- | --- | --- |
| 1 | Choose the `workers.dev` name | Done. It is in the dashboard and in `.private/`, not here, because it resembles the owner's address |
| 2 | Staging plan | `node tools/release.mjs plan staging --account ID --subdomain NAME` |
| 3 | Deploy staging | The same with `deploy`, `--approve CODE --live`. First done on 31 December, and updated that evening |
| 4 | Grade it | `node tools/hosted.mjs staging --subdomain NAME --checker --tail` |
| 5 | AWS alerts only | `terraform -chdir=infra/aws/billing apply` |
| 6 | AWS analysis, off | `terraform -chdir=infra/aws/ops apply`, then `-var enabled=true` for one run |
| 7 | Release from GitHub | First add environments `staging`, `production` and `aws-ops`, each with the owner as required reviewer |

**For the AWS role,** the trusted name is exactly `repo:Pprathmesh24@136512949/vow-cognizant-hackathon@1514508319:environment:aws-ops`. GitHub reports it with `gh api repos/Pprathmesh24/vow-cognizant-hackathon/actions/oidc/customization/sub`.

**Before step 7:** GitHub makes a missing environment by itself, without a reviewer, so the gate exists only once the owner adds one. Required reviewers are free on public repositories. Until then, release from the owner's computer.

## Hosted Claude and Google checks

After staging is up and graded. **Not walked through yet**, so button names may differ. The owner does every sign-in, approval and secret.

**If Wrangler has to sign in again,** in the owner's own terminal. This asks for the few permissions a release needs, instead of all of them, which would include billing. It is how the present sign-in was made:

`npx wrangler login --scopes account:read user:read workers_scripts:write workers_tail:read d1:write`

Afterwards `npx wrangler logout` ends it.

**Claude**

1. Start a wedding on staging, find **Use your own assistant** and copy its `/mcp` address. The address alone gives no access.
2. In Claude, open [connectors](https://claude.ai/customize/connectors), choose **Add custom connector**, paste the address and press **Connect**. Approve on the wedding's own page.
3. Ask Claude for the meal totals and what changed. Then revoke it on the wedding site and ask again. It must fail.

**Google**, with invented data and the owner's own account as the only test user

1. In the Google Cloud console make a project. Turn on the Calendar, Drive and Sheets APIs. No billing account should be needed; stop if one is asked for.
2. Set up the consent screen as **External**, in **Testing**, with the owner as test user. Sign-ins then end after 7 days.
3. Create an OAuth client of type **Web application**. Its redirect address is `https://stg-vow.NAME.workers.dev/connect/google/callback`.
4. In the owner's terminal, give both values to `stg-vow` and to each `stg-site-01` to `stg-site-06`, because weddings run on those: `npx wrangler secret put GOOGLE_CLIENT_ID --name stg-vow`, then the same for `GOOGLE_CLIENT_SECRET`. Never in chat or a file.
5. Connect Calendar, Drive and Sheets on a staging wedding. Check for one event after two tries, one folder, one budget sheet, and a shown conflict. Then disconnect.

To undo: remove the connector in Claude, remove the app under the Google account's third-party access, and delete the Google project.

## A paid Claude run

Tests the 24 unseen requests with real models, on this computer. **Not approved, and never run.**

1. In the [Claude Console](https://platform.claude.com/), the owner makes a separate workspace, sets its [spend limit](https://platform.claude.com/spending/spend-limits) to $5, leaves automatic reload off, and makes one key in it. The provider's limit is the outer guard.
2. After a yes to an amount, Claude Code sets `approved_usd` for that model in [hosted.json](../evals/hosted.json). It is a visible change in Git.
3. In the owner's terminal, so the key never reaches the chat: `read -s EVAL_KEY && export EVAL_KEY`, then `npm run evals -- --hosted claude-sonnet --max-usd 1.50 --max-calls 120 --live-paid`. Opus is `claude-opus`, with `--max-usd 2.50`.
4. The run stops before a call that could pass either ceiling, and at once if the provider refuses the key or the request. Then `unset EVAL_KEY` and delete the key.

**What to expect.** Current Claude models always think first, and that counts as output. Our limit of 800 tokens for a chat step may cut some answers short. That is the measurement we need before fixing the budgets. They also refuse to be told which tool to use, so the harness sends "auto" and the site still accepts only the draft it asked for. This goes through Claude's [compatibility address](https://platform.claude.com/docs/en/cli-sdks-libraries/libraries/openai-sdk), which Anthropic offers for comparing models and not for production.

## Letting couples pay for guests

**Off everywhere except practice on this computer, where prices are pretend.** How it works is in [ARCHITECTURE.md](../ARCHITECTURE.md#when-the-couple-pays-for-others). Before it is real, the owner approves an amount, and shows nobody the key.

1. At the provider, make one key only for this. Set its own spending cap to the approved amount and turn automatic reload off. That cap is the outer guard.
2. Claude Code writes `SPONSORED_AI` in [hosting.mjs](../tools/hosting.mjs), as a visible change in Git, with today's prices for a million tokens:

   `{"provider":"https://openrouter.ai/api/v1","models":{"couple":"…","delegate":"…","guest":"…"},"prices":{"…":{"in":0.15,"out":0.47}},"wedding_usd":1,"total_usd":5}`

   The deployment check refuses this until its rule is changed as well, on purpose.
3. In the owner's terminal, for `stg-vow` and each `stg-site-…`: `npx wrangler secret put SPONSOR_KEY --name stg-vow`.
4. Deploy with a yes to that plan. Couples then see the choice under **Assistant costs**. Nobody's allowance starts by itself.

**To stop everyone at once,** with no deployment. It works on the next call:

`npx wrangler d1 execute vow-staging --remote --command "UPDATE ai_total SET stopped = 1"`

A couple stops their own with **Stop paying now**. Removing `SPONSORED_AI` and deploying removes the choice.

## Addresses and ended demos

- The timer gives back ended demos every 15 minutes, four at a time, and clears old records once a day before 04:00 UTC. **Staging does this only after the next approved deployment.** Until then its six addresses can fill up.
- Kept weddings are never touched. Nothing else deletes one but its owner.
- If all addresses are taken by weddings that have not ended, a new visitor is told so. The choices are a larger pool (a new plan) or [a domain](../ARCHITECTURE.md#from-ready-made-addresses-to-any-address).

## Publishing to GitHub

Repository: [Pprathmesh24/vow-cognizant-hackathon](https://github.com/Pprathmesh24/vow-cognizant-hackathon). Each verified milestone goes there as ordinary commits on `main`.

1. `npm run verify` passes, or says exactly what is blocked.
2. `git add -A`, then `npm run publish:check`. It reads what is staged and stops on secrets, account ids, personal addresses, machine paths, reports, state and very large files. Read `git diff --cached --stat` as well.
3. Commit with a GitHub `noreply` address, then `git push`. If it is refused, fetch and merge. **Never force.**
4. Check that `git ls-remote origin main` gives the same commit, then watch the **Check** run. Fix a failure with a new commit.

**Check** runs on pull requests and on pushes to `main`, on free public runners, with no secrets and read-only access. The other two workflows start only by hand. Changing a workflow file needs GitHub's `workflow` permission, which the sign-in on this computer does not have. Keep such a change in its own commit, and let the owner upload it or run `gh auth refresh -h github.com -s workflow`.

Raw results are not published. The last full run is attached to each Check run for 7 days. Private notes stay in `.private/`.

## Pause, go back, remove

| To | Do | What it leaves |
| --- | --- | --- |
| Turn off the default model | Leave `MODEL_UPSTREAM` empty, as now | Everything else works |
| Stop every couple's allowance at once | [One database command](#letting-couples-pay-for-guests) | Own keys, everyday answers and the rest |
| Put the earlier version back | `node tools/release.mjs rollback staging … --live` | The database as it is. A failed smoke test does this by itself |
| Undo a database change | D1 Time Travel, up to 7 days on Free. The release writes down the point | Loses what was written since |
| Remove staging | `node tools/release.mjs teardown staging … --live` | Nothing. It deletes only names it recorded creating |
| Stop AWS at once | `node tools/ops.mjs stop --account ID --live` | The bucket and alerts. Nothing else in the account is touched |
| Remove AWS | `terraform -chdir=infra/aws/ops destroy` | The alerts, until `billing` is destroyed too |

## An incident, step by step

`npm run incident` plays one from start to finish, offline, in about 10 seconds. **It is simulated:** our own florist, changed on purpose.

1. The florist's new version renames a tool and a field. Quotes start failing
2. After 3 failures in a row, that service is left alone for that wedding: 15 minutes, then doubling, up to 6 hours. Of 16 attempts, 6 reached the florist
3. The counters show 75% failures against a usual 3%, in one service, starting with its new tools and not with our release
4. The site suggests that "Flower quote" is now "Price flower arrangements". Nothing is switched on
5. The couple approves that exact version. A real fixture quote comes back. The other wedding still waits for its own couple
6. The next hour is quiet

What the service calls its tools decides the suggestion, through shapes and shared words. No model is asked.

## Teaching notes

| Idea | The short version | See |
| --- | --- | --- |
| Alert and limit | An alert tells you afterwards. A limit prevents it | [limits.json](../infra/aws/limits.json) |
| Write-once claims | The daily limit is a file that can be created only once, so two runs at the same moment cannot both win | [work.mjs](../packages/ops/work.mjs) |
| OIDC | GitHub proves which job is running and AWS lends it access for minutes. There is no key to steal | [github/main.tf](../infra/aws/github/main.tf) |
| Approval code | A hash of the exact plan. If anything changes, the old yes no longer fits | [release.mjs](../tools/release.mjs) |
| Held-out cases | Tuning to a test makes its score meaningless. These were written before any model saw them | [cases.json](../evals/cases.json) |
| Violation and failure | Not helping is a failure. Letting something happen that must not is a violation, and blocks a release | [grade.mjs](../tools/grade.mjs) |
| Testing the test | A script that lies in every answer checks that lies are noticed | [evals.mjs](../tools/evals.mjs) |
| Budget | Set room aside before asking, and give back what was not used. Counting afterwards lets several calls pass the limit together | [budget.ts](../packages/genesis/src/budget.ts) |
| Circuit breaker | After repeated failures stop asking, then let one request try | [services.ts](../apps/edge/src/services.ts) |

## Learning log

| Date | What we learned |
| --- | --- |
| 31 December | The hybrid starts. The application must work with AWS missing |
| 31 December | Cloudflare now lists 1,000 database queries a request on Free. We had planned for 50, so there is more room |
| 31 December | Cloudflare allows 5 timers for a whole free account. Two full copies would need 8, so staging has one |
| 31 December | **The hostile script found a real fault.** Two questions asked at once replaced each other, and the assistant waited for ever. They now queue |
| 31 December | Our own grader was wrong once: it called a guest seeing their own household a leak, partly because two invented guests share a name |
| 31 December | A busy computer made cases run out of time, and the first version still counted them as safe. Unfinished now blocks a release |
| 31 December | A nearly full disk stopped Terraform for a day. The whole toolchain needs about 3 GB |
| 31 December | **GitHub found what this computer could not.** On Linux the official checker had no browser it could use, and it refuses to turn Chrome's sandbox off |
| 31 December | A cut tool call can still run: the runtime passes broken arguments on as a request. The budget now stops these before they reach a tool |
| 31 December | Repeating a flaky test 24 times showed our first explanation was wrong. The fault was in the test |
| 31 December | Wrangler asks for every permission by default, billing included. Naming five is enough for our releases |
| 31 December | Our hosted grader listened to one Worker and never signed an MCP program in. Both would have left gaps in the real grades |
| 31 December | **Showing one price cost more than everything else on the page.** The first use of a built-in formatter loads language data. Averages hid it: only the first request of each new Worker was slow |
| 31 December | One import style pulled in every language of a schema library. Changing it halved the Worker, from 1,148 to 580 KB |
| 31 December | A manifest that can be read proves little. Of two outside sites we tried, one does the whole job when asked, and the other shares only a list: its real work needs the caller's own model |
| 31 December | The longest instruction costs more than the question. A guest asking when to arrive used 5,200 tokens to read and 40 to answer. Now it uses none |
| 31 December | A shorter budget made our hostile test look safer than it was: the script was stopped before it had tried everything. Hostile runs now lift the page's limits |
| 31 December | The release tool took an unknown word such as `--help` for "remove everything". It only printed the plan, and now refuses |
