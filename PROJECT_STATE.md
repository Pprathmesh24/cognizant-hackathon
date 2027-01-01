# Project state

Update this at the end of each phase and before a long session is compacted.

**Updated:** 1 January 2027, 19:05 UTC
**Phase:** [reliability and readiness](docs/BRIEF.md#reliability-and-readiness-added-1-january-2027) is done locally, after the real evaluation with Claude Sonnet 5.6. Phase 5 has not started.
**Production:** decided on `vowgenesis.com`, which the owner has bought. **Not deployed, and no DNS has been changed.** The plan is in `.private/plan-production.txt`. It fits one source only: after any change to the code, make it again.
**Staging:** live on commit `eeb44f4`, updated on 31 December by the owner with ChatGPT. **Do not deploy that again or recreate it.** Its record is in `.release/staging.json`, which is never committed. **The code on `main` is newer and is not deployed.**
**Hosted grades:** 15 of 16 pass over HTTPS, the official checker on 7 sites included. 3 of 158 requests took over 10 ms of processor time; none was stopped, and we leave it there. [Details](TESTING.md#hosted-results-31-december-2026-2305-utc).
**Repository:** [Pprathmesh24/vow-cognizant-hackathon](https://github.com/Pprathmesh24/vow-cognizant-hackathon), public. Push each verified milestone to `main` by [these steps](docs/OPERATIONS.md#publishing-to-github).
**Last full `npm run verify`:** 1 January 2027, 18:56 UTC, source `82ea8462…`. All 23 checks passed, none blocked. Model answers were scripted.
**Last run against outside sites:** 31 December, 23:57 UTC. 17 of 17, [two sites owned by others](TESTING.md#two-independent-sites).
**Baseline model: Claude Sonnet 5.6.** Measured on 1 January: 46 of 50 difficult requests solved as first graded, 49 by the [corrected rules](evals/GRADING.md) on the same answers, no permission violation, $4.59 of an approved $5 ([report](docs/EVALUATION_REPORT.md)). **The approval is withdrawn; no paid run is allowed now.** The record of spending is `.private/paid-runs.json`: keep it. The last local model run was on 31 December: 16 of 24.
**What works and what does not, honestly:** [docs/GENESIS_AUDIT.md](docs/GENESIS_AUDIT.md).
**Next runnable step:** an approved amount for the [fresh cases](docs/EVALUATION_REPORT.md#recommended-next), or production: the owner adds [two DNS records and signs in again with two more permissions](docs/OPERATIONS.md#our-own-domain), then says yes to the plan. Deploy, then grade with `node tools/hosted.mjs production --checker --tail`. Free, and next in the brief: Phase 5, when the owner says so. Compare the vendored files with the official repository again on 8 and 10 January.
**Ready, not approved:** [three paid evaluations](docs/EVALUATION_REPORT.md#recommended-next), at most $4.00, $4.50 and $2.00; [couples paying for guests](docs/OPERATIONS.md#letting-couples-pay-for-guests); [Claude's connector and Google](docs/OPERATIONS.md#hosted-claude-and-google-checks); [AWS alerts, then analysis](docs/OPERATIONS.md#switching-on-in-order).
**Planned, not built:** [describing a website in words](ARCHITECTURE.md#18-planned-describing-a-website-in-words) and [Customise with AI](docs/BRIEF.md#customise-with-ai-added-31-december-planned-for-phase-5), both Phase 5.
**Waiting for the owner:** the DNS records, the permissions and a yes for production; an amount for any more evaluation; whether to update staging too; AWS sign-in; Google credentials; a licence; the final name ([list](DECISIONS.md#pending-with-the-owner)).

The brief in force is [docs/BRIEF.md](docs/BRIEF.md).

## Run it

Needs Node 24 or later, and Google Chrome for the tests.

```bash
npm install && npm run setup && npm run build && npm run dev
```

Open <http://vow.localhost:8787>, enter two names and press "Make our website". The five businesses are at `lantern-rooms`, `meridian-coaches`, `fennimore-house` and `fox-and-fern`, each on `.localhost:8787`, and `juniper.localhost:8790`. All checks: `npm run verify`, with `npm run dev` stopped.

## Simulated

- The default assistant is a **scripted fixture**, labelled on screen. The runtime, networks, consent, cross-site calls, permissions and database are real
- Guests, businesses, prices and bookings are invented
- A couple paying for guests: a pretend provider with pretend prices, on this computer only

## Useful facts

- Real local runs use Ollama with `qwen3.5:2b`. **Ask the owner before starting one**
- Cloudflare: Workers Free, staging only: 12 Workers and 2 databases. The `workers.dev` name is in `.private/`; do not rename it. Wrangler is signed in with only the permissions a release needs, without billing
- Terraform and its plugins are project-local, in `.tools/`. Docker is not installed, so the image is built in CI
- Private notes are in `.private/`, which is never committed
- Tests start their own servers on ports 8443, 8444 (the domain rehearsal), 8787, 8790, 8792 (florist), 8798 (evaluation model), 8799 (scripted model) and 8801 (Google stand-in). The allowance tests also use 8798

- `.env.local` holds the owner's provider keys, for evaluations only. The Anthropic one is set. `npm run eval:ready` says so without showing it. Never open that file

## Not yet known

- How steady Sonnet 5.6 is, since each case ran once per version, and how it does with real people. How it does with the newest memory rules, and how soon its first words come. Haiku and Opus are not measured
- Whether the Google and Claude connections work with the real services
- What only Cloudflare can show about our own domain: the certificate, the order of routes, one Worker calling another
- Whether a real provider reports use in the way the couple's allowance expects
- Trademark status of the name was not checked
