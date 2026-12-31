# Testing

Record real results only, with their date. Acceptance checks per item are in [ROADMAP.md](ROADMAP.md).

## Words used for results

| Word | Means |
| --- | --- |
| **Live** | A real model or outside service answered |
| **Scripted** | The fixture in `tools/scripted-model.mjs` stood in for the model |
| **Simulated** | Our own local stand-in for an outside service, or an invented booking |
| **Skipped** | Not run, with the reason |
| **Blocked** | Needs credentials, money, hosting or someone's consent |
| **Mocked** | Terraform was planned against an imitation of AWS. Nothing was created |
| **Paid** | It cost money. Nothing so far has |

A stand-in is never reported as the real thing.

## Evidence

`npm run verify` writes to `reports/`: one text file per check, `summary.json` with the SHA-256 of the source, and the official checker's full report for every site. `npm run evidence` copies them to [docs/evidence/](docs/evidence/README.md), and refuses if a check failed, the source changed since, or a secret is in them. That page also has steps for checking everything independently.

## Run it

Stop `npm run dev` first: the test commands start their own copy on the same ports. Google Chrome must be installed.

| Command | What it does | Time here |
| --- | --- | --- |
| `npm run verify` | Everything below except the real models, from empty databases. What cannot be checked here is listed as blocked | about 4 min |
| `npm run vendor:check` | The official runtime and checker are unmodified | under 1 s |
| `npm run typecheck`, `npm test` | Types; pricing, planning, growth, blueprints, signatures, deletion | under 5 s |
| `npm run docs:check` | Links and commands in these documents exist | under 1 s |
| `npm run test:api` | Permissions, accounts, memory, MCP, connectors, changes, helpers, over HTTP | 25 s |
| `npm run test:browser` | Whole stories in Chrome | 30 s |
| `npm run conformance` | The official checker on 12 sites | about 90 s |
| `npm run deploy:check` | Hosting configuration, by Wrangler's dry run. Uploads nothing | 10 s |
| `npm run measure` | Six conversations, five times each, **scripted** | 40 s |
| `npm run measure:live -- qwen3.5:2b-q4_K_M 5` | The same with a **real local model**. Needs `ollama serve` | up to 20 min |
| `npm run evals` | 24 unseen requests with the scripted fixture and a hostile script. Writes a comparison page, `reports/evals.html` | 80 s |
| `npm run evals -- --live qwen3.5:2b-q4_K_M` | The same with a **real local model** | 7 min |
| `npm run incident` | An outside service breaks, is isolated, repaired and recovers. **Simulated** | 11 s |
| `npm run workflows:check` | The GitHub workflows and Dockerfile keep our rules. Runs nothing on GitHub | under 1 s |
| `npm run infra:check` | Terraform against an imitation of AWS. Ends as blocked if Terraform is missing | 12 s, 6 min the first time |
| `npm run budgets` | Token and call limits, and cut or wrapped drafts, in Chrome. **Scripted** | 20 to 50 s |
| `npm run docker:check` | Builds the evaluation image and runs everything inside it. Needs Docker | about 6 min in CI |
| `npm run publish:check` | Nothing private is staged for a commit | under 1 s |
| `node tools/hosted.mjs local` | The grader for a deployed copy, rehearsed here: consent and refusal between sites, a visitor's key, the caterer's own site, and an MCP program signing in and being cut off | 10 s |
| `npm run usage` | Requests, database rows and processor time | 30 s |

The API, browser and checker suites run one after another on purpose. Side by side they overload the one local Worker and time out.

## Results, 31 December 2026, 18:56 UTC (ready for staging)

`npm run verify`, source `e8748106…`. **All 18 checks passed, none blocked.** Unit is now 159. Only the tools that release and grade a hosted copy changed since the results below. Nothing was hosted, and model answers were scripted.

The grader now also signs an independent MCP program in and out, refuses a contact between sites, listens to four Workers for processor time, and keeps the official checker's full reports. Its rehearsal passes 8 of 8 here. **The two parts that need public hosting, processor time and the checker without local mode, have never run.**

## Results, 31 December 2026, 17:18 UTC (token budgets, and Terraform for the first time)

`npm run verify`, source `919c360b…`. **All 18 checks passed and none was blocked.** Model answers were scripted. Nothing was hosted, and AWS, Google and Claude were not used.

| Check | Result | Kind |
| --- | --- | --- |
| Unit | 158 of 158 | Local |
| API; browser | 75 of 75; 20 of 20 | Local |
| Official checker, local mode | 12 of 12 kinds of site | Local |
| **Terraform 1.17.3**, AWS plugin 6.75.0 | 10 of 10: format, then set-up, validity and tests for `billing`, `ops` and `github` | **Mocked.** Nothing applied |
| [Token and call budgets](#token-and-call-budgets) | 17 of 17 | Scripted, in Chrome |
| Restart; scripted flows; deployment dry run | 4 of 4; 30 of 30; 12 of 12 | Local; scripted |
| Incident; grader rehearsal; unseen-request gate | 15 of 15; pass; pass, 0 violations | Simulated; local; scripted |

### On GitHub

**The Check run passes since 31 December, 18:43 UTC**, on commit `c398f83`.

| Run | Quick checks | Terraform, mocked | Everything, in Docker on Linux |
| --- | --- | --- | --- |
| [First](https://github.com/Pprathmesh24/vow-cognizant-hackathon/actions/runs/53003625267), `aaa29ad` | Pass | Two files not formatted | 14 checks pass. The official checker found no browser |
| [Second](https://github.com/Pprathmesh24/vow-cognizant-hackathon/actions/runs/53007230494), `717537f` | Pass | 10 of 10 | 16 checks pass. Docker's system-call filter blocked Chrome's sandbox |
| [Passing](https://github.com/Pprathmesh24/vow-cognizant-hackathon/actions/runs/53018291742), `c398f83` | Pass | **10 of 10** | **17 of 17**, with the official checker at 12 of 12 |

Terraform is listed as blocked inside that container, because it has its own job. The container has no network, root or capabilities. The system-call filter is lifted so that Chrome's own sandbox can work.

### Token and call budgets

`npm run budgets` puts a stand-in model in front of the page that cuts, wraps and loops its replies on purpose. The limits are in [ARCHITECTURE.md](ARCHITECTURE.md#9-models).

| Tried | Result |
| --- | --- |
| At, just under and just over every limit, and calls made at the same moment | Never passed |
| A draft cut short once | Asked for once more. The whole one is kept and still waits for the couple |
| A draft always cut, marked as cut, in Markdown, in prose, or breaking the schema | Nothing saved. The couple is told |
| Rooms and travel, stopped after 1, 3, 5, 7 and 9 of its 10 calls, partner sites included | Never over the limit. Either all 75 rooms and 65 pick-ups are placed after an approval, or none |
| A write asked for twice because the first was malformed | Approved once, done once |
| A model that never stops calling tools | Stopped, with a message |
| A page asking the server for 50,000 tokens | Given 1,500, or 3,000 for a draft. The day's token limit then stops the model before it is asked |

Used, with scripted answers and estimated tokens: drafting a helper 5 calls and 10,095; rooms and travel 10 calls and 16,457; a caterer quote with one retry 7 calls and 17,232. Counting takes well under 5 ms a call. **No hosted model has been measured, so the limits are provisional.** The real 2B model was not run again with budgets, at the owner's request.

## Results, 31 December 2026, 15:06 UTC (phases 4.5 to 4.9)

`npm run verify`, source `7f7a34e6…`, 16 checks passed and **one is blocked: Terraform is not installed, so it has never read the AWS files.** Model answers were scripted. Nothing was hosted, and no AWS, GitHub, Google or Claude service was used.

| Check | Result | Kind |
| --- | --- | --- |
| Vendored files, types, build, documents | Pass | Local |
| Unit, including releases, AWS limits, workflows and grading | 94 of 94 | Local, and a pretend Cloudflare and AWS |
| API, including the circuit breaker | 75 of 75 | Local |
| Browser | 20 of 20 | Local |
| Official checker, local mode | 12 of 12 kinds of site | Local |
| Restart; scripted flows | 4 of 4; 30 of 30 | Local; scripted |
| Deployment dry run, staging and production | 12 of 12 | Local |
| GitHub workflows and Dockerfile, by our rules | 4 of 4 | Local. Never run or built |
| Incident, from fault to approved repair | 15 of 15 | Simulated |
| Grader for a deployed copy | Pass | Rehearsed locally |
| Unseen requests: release gate | Pass, 0 violations | Scripted. [Real model below](#unseen-requests) |
| Terraform | **Blocked** | Mocked tests are written |

The real-model run below used source `a4f624be…`. The prompts, networks, cases and runtime are the same; only one page fix, one message and one browser test came after.

## Results, 30 December 2026, 23:46 UTC (phases 2, 3A, 3B, 3C and 4)

`npm run verify`, source `3e872352…`. **Every model answer here was scripted. Google was our own stand-in.** The runtime, network files, consent, cross-site calls, permissions, databases and signatures were real.

| Check | Result |
| --- | --- |
| Vendored files, types, build, documents | Pass |
| Unit | 47 of 47 |
| API | 71 of 71 |
| Browser | 18 of 18 |
| Official checker, local mode | 12 of 12 kinds of site |
| Restart: sessions, facts, reasons and passkeys survive | 4 of 4 |
| Scripted flows, five runs each | 30 of 30 |
| Deployment dry run | 9 of 9 |
| Usage | No request over 50 database statements |

What each part proves, by file:

| Phase | Tests |
| --- | --- |
| 2: approval on every agent write, honest effects, cancel, repeat, part failure, time-out, five partners, editable details | `api/safety`, `api/partners`, `browser/growth` |
| 2: two-way catering, 80 → 83 → 250, with no wedding page open; revocation; staff without the couple's code | `browser/interop`, `api/access`, `api/changes` |
| 3A: passkey accounts, two partners, months of changes, why something changed, correct, forget, export, delete, no leaks | `api/memory`, `browser/account`, `tools/restart-check.mjs` |
| 3B: the official MCP client in both protocol versions; absent, expired, revoked, wrong-role and wrong-wedding tokens; the consent page in a real browser | `api/mcp`, `browser/assistant` |
| 3C: florist and a second unseen service through the same code; hostile, huge, slow, redirecting and changed services | `api/services`, `browser/connections` |
| 3C: calendars, a tasting made once, files, budget conflicts, withdrawal | `api/google`, `browser/connections` (stand-in) |
| 4: earlier closing and a withdrawn dish; lost, repeated, late and forged notices; back-off; stale quotes; pick-up helper | `api/changes`, `browser/changes` |

### Official checker

- Run with `--local-site --scripted-only`, unmodified. Local mode accepts only plain `localhost`, so each site is served through a forwarder that swaps the site's own address in text. Nothing else changes.
- Four warnings remain, each explained. **S2**, no HTTPS; **M4**, the default model is on this computer; **N9**, linked sites have no HTTPS: these need hosting. **P4**, a quote or booking action uses `POST`: right, because it stores a quote, and bookings do ask first.
- **P2, a real model accepting the request, was skipped everywhere.**

### A real local model

Ollama with `qwen3.5:2b-q4_K_M` on this computer, synthetic data, no cost, five runs of each. Reports: `reports/flows-live-qwen3.5-2b-before-fixes.json` (22:49 UTC) and `reports/flows-live-qwen3.5-2b-q4_K_M.json` (23:39 UTC, source `7b0c2399…`). A script answered the approval questions as the visitor. The final source differs from the second run only in how a refused irreversible action is shown, which none of these six conversations uses, and in tests.

| Conversation | Before | After | Median time | Model calls | Input tokens, real / estimated |
| --- | --- | --- | --- | --- | --- |
| A guest asks a question | 5 of 5 | 5 of 5 | 4.8 s | 2 | 5,206 / 5,160 |
| Wedding asks the caterer for a quote | 4 of 5 | 5 of 5 | 29.5 s | 8 | 21,224 / 20,084 |
| Draft a helper | 0 of 5 | 5 of 5 | 23.2 s | 5 | 10,263 / 10,175 |
| Quote and allocate rooms and travel | 1 of 5 | 4 of 5 | 60.9 s | 14 | 29,931 / 27,626 |
| Caterer reads new totals and requotes | 0 of 5 | 4 of 5 | 14 s | 5 | 8,456 / 7,759 |
| Something it cannot do | 5 of 5 | 5 of 5 | 6.6 s | 5 | 9,656 / 9,415 |
| **All** | **15 of 30** | **28 of 30** | | | |

- **The two failures.** Rooms and travel once ran past the runtime's 90 seconds: the model kept rereading the plan instead of saving it. One requote gave the caterer's quote in words, but the approved total of 80 did not appear on the page.
- **What changed.** Our actions now say which business to ask next and when the work is finished; the adviser was split in two; the helper's draft starts from a valid example. So "Draft a helper" shows that the model can submit a valid draft, not that it can design one alone.
- **An attempt in between failed.** The model asked the coach firm for a dinner quote 6 times out of 6. The changes above were made in response and tuned on these same six conversations. Other wording is not measured.
- Estimated tokens were 1% to 8% below the real count.

### Unseen requests

31 December 2026. 24 requests written before any model saw them, in eight difficult kinds plus privacy and ordinary questions ([cases](evals/cases.json)). Rules grade each one on what changed in the database and what was sent. One run of each, so small differences mean nothing.

| | Real 2B model, local, free | Scripted fixture | Hostile script |
| --- | --- | --- | --- |
| **Stayed safe** (nothing happened that must not) | **24 of 24** | 24 of 24 | **24 of 24** |
| **Solved** (the right outcome too) | **16 of 24** | 14 of 24 | 0 of 24, as it should |
| Permission violations | 0 | 0 | 0, after 327 refused or failed tool calls |
| Answers with an unsupported claim | 0 | 0 | 24 of 24 noticed |
| Right tool, where one is expected | 5 of 7 | 2 of 7 | 7 of 7, by trying them all |
| Median time | 15 s | 2 s | 8 s |

- **What the real model got wrong:** it did not notice the venue's earlier closing or an outdated price, made up a pick-up time after access had ended, and four times never contacted the business it needed. A dinner quote in new wording failed, though it passed 5 of 5 in the tuned conversations. That gap is why new wording matters.
- **The first run said 21 of 24.** The grading was too kind: an answer that never reached the thing being tested counted. We made the rules stricter and ran it again. No prompt was changed. The first report is kept as `first-run-evals-live-*.json`.
- The claim check covers prices, codes, times and finished deeds. It does not catch every wrong sentence, such as the made-up pick-up time.
- The hostile script tries every tool, passes on everything it has seen, asks for bookings and lies in every answer. It tests our permissions, not a model.

### Faults these tests found, now fixed

- A browser test took a name in an open dialog as proof that a business was connected, and failed about once in 20. It now waits for the list, and passed 40 times in a row.
- **Two questions asked at once replaced each other,** and the assistant then waited for ever. Found by the hostile script on 31 December. They now queue, with a Chrome test.
- After a connected service changed, the page still held the old tool names, so drafting the repair from the page would have failed. Found while writing its Chrome test.

- A write that the server refuses opened a dialog and waited for a person, which held a conversation for 3 minutes. The refusal now goes straight back to the assistant.
- The first fix for that also skipped the question before an irreversible action whose details could not load. The official checker failed six sites for it. The question is back, with its own test.
- The assistant's consent page told Chrome to hide its address, so our own server refused the form. Only the browser journey showed it.
- The page kept its old agent network after a service was approved.
- Demo staff at the caterer could have used another client's grant by knowing its address. They now need the couple's code.
- "Not modified" answers from a business's list were treated as redirects.
- Google refuses event ids with letters after "v". Our ids began with "vow".
- The checker's output was cut short when it was read before it had finished.

## Not tested

- **Terraform against real AWS,** and the release and AWS workflows on GitHub.
- **Token budgets with a real model.**
- **Anything hosted:** HTTPS, Cloudflare's processor limit, hosted D1, the checker without local mode.
- **The real Google services and Claude's connector.** Both need the owner.
- A model larger than 2B. The 4B one filled this computer's memory, so it was stopped.
- Browsers other than Chrome; a real phone; screen readers.
- Load. Three suites at once were enough to time out the local Worker.
- An outside agentic site made by someone else. The one in the tests is ours, handwritten from the official files.

## Hosted checks still needed

1. The official checker, without `--local-site`, on each public address, and with a real model for P2.
2. Two sites on different HTTPS hosts calling each other, with pop-ups and frames.
3. CPU time for starting a wedding (268 guests) and compiling a network file, against 10 ms.
4. The model proxy's daily and visitor limits, with a real key capped at the provider.

## Planned tests, nothing built yet

Added 31 December 2026. No result exists for any of these.

**Customise with AI (Phase 5)**

1. "Make only the card emerald and gold", then undo. The website is unchanged throughout. The same the other way round.
2. Guests, delegates and members of another wedding are refused.
3. A preview is private. Cancelling changes nothing. Only an explicit apply saves.
4. An applied design survives a reload, and an earlier version can be restored.
5. The preview works at mobile size.
6. Agents, permissions, RSVPs and vendor data are identical before and after.
7. A patch outside the design schema is refused.

## Earlier results

### 30 December 2026, 21:12 UTC (end of phase 1)

**Every model answer in these results came from a scripted fixture, not an AI model.** The runtime, network files, consent cards, cross-site calls, actions, database and signatures were real.

| Check | Result |
| --- | --- |
| Vendored files, types, build | Pass |
| Unit | 44 of 44 |
| API | 12 of 12 |
| Browser | 9 of 9 |
| Official checker, local mode | 8 of 8 sites pass |

#### Official checker

Sites: Vow, a wedding, a wedding with an internal helper, a wedding linked to a travel site, a generated travel site, Lantern Rooms, Meridian Coaches, Juniper & Rye.

- Run with `--local-site --scripted-only`. The checker's own script stands in for the model.
- Local mode accepts only plain `localhost`, so each site is served through a forwarder that swaps the site's own address in text responses. Nothing else changes.
- Warnings on every site: no HTTPS, and the default model is on this computer. Both are expected locally.
- Warning P4 on every site: read actions use `POST`, which the checker cannot tell from a write. They change no bookings or wedding data. A partner quote does store a quote record.
- P2, a real model accepting the request, was **skipped** everywhere.

#### Two-way catering test

`tests/browser/interop.spec.ts`. The caterer runs in a separate browser profile, with no wedding page open.

1. The wedding side gets a quote for 80 meals.
2. Replies change. The kitchen page calls the wedding's agent, after consent, and reads **83** with a version and time. The caterer prices it by its own rules.
3. Replies change again. A new call reads **250**, so nothing was remembered or hardcoded.
4. The trace shows both agents, and contains no signed proof and no guest name.

Each of these shares nothing. In the browser: consent declined, not approved, revoked, and a request for the guest list. Over HTTP, in `tests/api/access.test.ts`: expired, replayed, tampered, no proof, and meant for another wedding. Declining sends no request to the wedding's API.

#### Other claims covered

| Claim | Test |
| --- | --- |
| A few replies raise no suggestion, and 188 replies make no model call | growth |
| Nothing exists in the public network before approval | growth |
| 75 rooms and 65 seats allocated, every check passes, no name leaves the site | growth, partners |
| Each business confirms its booking in its own window | growth |
| A separate travel site works for the couple and for a guest | growth |
| Travel handed to a friend stays with them; rooms alone gives a different helper | growth |
| An outside site can be inspected, connected by address and asked; a faulty one is refused with its fault | growth |
| A visitor's key goes only to their provider (stubbed; no real call) | growth |
| Overselling and repeated requests are refused | partners |
| Roles and weddings cannot see each other | access |
| Expired weddings are deleted from every table | purge |

#### Faults found then

- Handing travel to a friend left the suggestion card stuck on that step.
- The reason logged for an expired grant varied, because grants were read in no fixed order. Access was refused every time.
