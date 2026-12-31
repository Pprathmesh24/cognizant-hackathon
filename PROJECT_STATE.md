# Project state

Update this at the end of each phase and before a long session is compacted.

**Updated:** 31 December 2026, 15:15 UTC
**Phase:** 4.5–4.9, [hybrid operations](docs/BRIEF.md#phases-45-to-49-hybrid-operations-added-31-december-2026). Everything that can be built and tested on this computer is done, except running Terraform. Phase 5 has not started.
**Last full `npm run verify`:** 31 December, 15:06 UTC, source `7f7a34e6…`. 16 checks passed, 1 blocked (Terraform is not installed). 94 unit, 75 API and 20 browser tests, the official checker on 12 of 12 kinds of site. Model answers in it were scripted. [Details](TESTING.md#results-31-december-2026-1506-utc-phases-45-to-49).
**Last real local model run:** 31 December, 15:00 UTC, on unseen requests: 24 of 24 stayed safe, 16 of 24 solved ([results](TESTING.md#unseen-requests)). On the six tuned conversations it was 28 of 30.
**Next runnable step:** with the owner's yes, get Terraform and run `npm run infra:check`. With a `workers.dev` name and a yes, deploy staging and grade it ([order](docs/OPERATIONS.md#switching-on-in-order)). Compare the vendored files with the official repository again on 8 and 10 January.
**Planned, not built:** [token and call budgets](docs/BRIEF.md#48-follow-up-token-and-call-budgets-added-31-december-planned) (4.8 follow-up) and [Customise with AI](docs/BRIEF.md#customise-with-ai-added-31-december-planned-for-phase-5) (Phase 5, with the rest of the design).
**Blockers:** Terraform needs a download and about 1 GB on a nearly full disk. AWS waits for the owner to sign in. Nothing is approved to go live. Google credentials, paid models and the final name also wait on the owner ([list](DECISIONS.md#pending-with-the-owner)).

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
