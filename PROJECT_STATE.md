# Project state

Update this at the end of each phase and before a long session is compacted.

**Updated:** 31 December 2026, 20:35 UTC
**Phase:** 4.9, staging optimisation and checks, in [hybrid operations](docs/BRIEF.md#phases-45-to-49-hybrid-operations-added-31-december-2026). Phase 5 has not started.
**Staging:** live since 31 December on commit `09498bb`, deployed by the owner with ChatGPT. Do not recreate it. Its record is in `.release/staging.json`, which is never committed. **The code on `main` is newer and is not deployed.**
**Hosted grades:** 15 of 16 pass over HTTPS, the official checker on 7 sites included. The other: 9 of 151 requests took more than 10 ms of processor time. [Details](TESTING.md#hosted-results-31-december-2026-2008-utc).
**Fixed since:** the cause of the slow first requests. Better here; not yet measured on Cloudflare.
**Repository:** [Pprathmesh24/vow-cognizant-hackathon](https://github.com/Pprathmesh24/vow-cognizant-hackathon), public. Push each verified milestone to `main` by [these steps](docs/OPERATIONS.md#publishing-to-github).
**Last full `npm run verify`:** 31 December, 20:35 UTC, source `9c7da6de…`. All 19 checks passed, none blocked. Model answers were scripted.
**Last real local model run:** 31 December, 15:00 UTC, before the budgets existed: 24 of 24 unseen requests stayed safe, 16 of 24 were solved ([results](TESTING.md#unseen-requests)).
**Next runnable step:** the owner says yes to the updated staging plan. Then deploy, grade again with `--checker --tail`, and record the processor times. Compare the vendored files with the official repository again on 8 and 10 January.
**Ready, not approved:** [a paid Claude run](docs/OPERATIONS.md#a-paid-claude-run); [Claude's connector and Google](docs/OPERATIONS.md#hosted-claude-and-google-checks); [AWS alerts, then analysis](docs/OPERATIONS.md#switching-on-in-order).
**Planned, not built:** [Customise with AI](docs/BRIEF.md#customise-with-ai-added-31-december-planned-for-phase-5) (Phase 5, with the rest of the design).
**Waiting for the owner:** a yes to the staging update; a narrower Wrangler sign-in; AWS sign-in; Google credentials; model spending; a licence; the final name ([list](DECISIONS.md#pending-with-the-owner)).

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

## Useful facts

- Real local runs use Ollama with `qwen3.5:2b`. **Ask the owner before starting one**
- Cloudflare: Workers Free, staging only: 12 Workers and 2 databases. The `workers.dev` name is in `.private/`; do not rename it. Wrangler is signed in with every permission, billing included
- Terraform and its plugins are project-local, in `.tools/`. Docker is not installed, so the image is built in CI
- Private notes are in `.private/`, which is never committed
- Tests start their own servers on ports 8787, 8790, 8792 (florist), 8798 (evaluation model), 8799 (scripted model) and 8801 (Google stand-in)

## Not yet known

- How a larger or hosted model behaves. The 2B model finished 28 of 30 conversations, but its instructions were tuned on those same six. On unseen requests it solved 16 of 24
- Whether the Google and Claude connections work with the real services
- Wildcard HTTPS hosting, and whether the faster version stays within 10 ms of CPU on Cloudflare
- Trademark status of the name was not checked
