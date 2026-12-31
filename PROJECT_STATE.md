# Project state

Update this at the end of each phase and before a long session is compacted.

**Updated:** 31 December 2026, 17:30 UTC
**Phase:** 4.5–4.9, [hybrid operations](docs/BRIEF.md#phases-45-to-49-hybrid-operations-added-31-december-2026). All local work is done, including the 4.8 follow-up on token budgets. What is left needs hosting, accounts or spending. Phase 5 has not started.
**Repository:** [Pprathmesh24/vow-cognizant-hackathon](https://github.com/Pprathmesh24/vow-cognizant-hackathon), public. Push each verified milestone to `main` by [these steps](docs/OPERATIONS.md#publishing-to-github).
**Last full `npm run verify`:** 31 December, 17:18 UTC, source `919c360b…`. All 18 checks passed, none blocked. [Details](TESTING.md#results-31-december-2026-1718-utc-token-budgets-and-terraform-for-the-first-time). Model answers were scripted.
**Last real local model run:** 31 December, 15:00 UTC, before the budgets existed: 24 of 24 unseen requests stayed safe, 16 of 24 were solved ([results](TESTING.md#unseen-requests)).
**On GitHub:** the [Check run](https://github.com/Pprathmesh24/vow-cognizant-hackathon/actions/workflows/check.yml) is red. Only the official checker fails there, because Docker blocks Chrome's sandbox ([details](TESTING.md#on-github)). The fix is one local commit, "Run the evaluation container through one script in both workflows". GitHub refuses it without the `workflow` permission.
**Next runnable step:** get that commit onto `main` and see the run pass. Then deploy staging once the owner picks a `workers.dev` name and approves the plan ([order](docs/OPERATIONS.md#switching-on-in-order)). Compare the vendored files with the official repository again on 8 and 10 January.
**Planned, not built:** [Customise with AI](docs/BRIEF.md#customise-with-ai-added-31-december-planned-for-phase-5) (Phase 5, with the rest of the design).
**Waiting for the owner:** the workflow commit; the `workers.dev` name and a yes to staging; AWS sign-in; Google credentials; paid models; a licence; the final name ([list](DECISIONS.md#pending-with-the-owner)).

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
- Cloudflare is ready on the Free plan. Never deployed to
- Terraform and its plugins are project-local, in `.tools/`. Docker is not installed, so the image is built in CI
- Private notes are in `.private/`, which is never committed
- Tests start their own servers on ports 8787, 8790, 8792 (florist), 8798 (evaluation model), 8799 (scripted model) and 8801 (Google stand-in)

## Not yet known

- How a larger or hosted model behaves. The 2B model finished 28 of 30 conversations, but its instructions were tuned on those same six. On unseen requests it solved 16 of 24
- Whether the Google and Claude connections work with the real services
- Wildcard HTTPS hosting, and whether requests fit in 10 ms of CPU
- Trademark status of the name was not checked
