# Project state

Update this at the end of each phase and before a long session is compacted.

**Updated:** 31 December 2026, 19:00 UTC
**Phase:** 4.5–4.9, [hybrid operations](docs/BRIEF.md#phases-45-to-49-hybrid-operations-added-31-december-2026). All local work is done, including the 4.8 follow-up on token budgets. What is left needs hosting, accounts or spending. Phase 5 has not started.
**Repository:** [Pprathmesh24/vow-cognizant-hackathon](https://github.com/Pprathmesh24/vow-cognizant-hackathon), public. Push each verified milestone to `main` by [these steps](docs/OPERATIONS.md#publishing-to-github).
**Last full `npm run verify`:** 31 December, 18:56 UTC, source `e8748106…`. All 18 checks passed, none blocked. [Details](TESTING.md#results-31-december-2026-1856-utc-ready-for-staging). Model answers were scripted.
**Last real local model run:** 31 December, 15:00 UTC, before the budgets existed: 24 of 24 unseen requests stayed safe, 16 of 24 were solved ([results](TESTING.md#unseen-requests)).
**On GitHub:** the Check run passes, all three jobs, on `c398f83` ([run](https://github.com/Pprathmesh24/vow-cognizant-hackathon/actions/runs/53018291742)).
**Next runnable step:** the owner signs Wrangler in ([command](docs/OPERATIONS.md#hosted-claude-and-google-checks)) and says yes to the exact staging plan. Then deploy, grade, and record the results ([order](docs/OPERATIONS.md#switching-on-in-order)). Compare the vendored files with the official repository again on 8 and 10 January.
**Planned, not built:** [Customise with AI](docs/BRIEF.md#customise-with-ai-added-31-december-planned-for-phase-5) (Phase 5, with the rest of the design).
**Waiting for the owner:** Wrangler sign-in and a yes to staging; AWS sign-in; Google credentials; paid models; a licence; the final name ([list](DECISIONS.md#pending-with-the-owner)).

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
- Cloudflare, looked at on 31 December, 18:50 UTC: Workers Free, a `workers.dev` name is set (kept in `.private/`; do not rename it), no Workers, no databases. Wrangler is not signed in
- Terraform and its plugins are project-local, in `.tools/`. Docker is not installed, so the image is built in CI
- Private notes are in `.private/`, which is never committed
- Tests start their own servers on ports 8787, 8790, 8792 (florist), 8798 (evaluation model), 8799 (scripted model) and 8801 (Google stand-in)

## Not yet known

- How a larger or hosted model behaves. The 2B model finished 28 of 30 conversations, but its instructions were tuned on those same six. On unseen requests it solved 16 of 24
- Whether the Google and Claude connections work with the real services
- Wildcard HTTPS hosting, and whether requests fit in 10 ms of CPU
- Trademark status of the name was not checked
