# Costs

**Spent so far: $0. Approved to spend: $0.** Everything defaults to free. Prices were read on 30 December 2026.

## Cost controls

- No paid model, plan, domain or service is switched on. Each needs the owner first
- Local model runs cost nothing and are reported apart from scripted ones
- Rules, not models, watch for changes: an unchanged or unrelated event costs no model call
- `npm run usage` compares measured use with the free allowances below, and fails if one request makes more than 50 database statements

## Hybrid operations (from 31 December 2026)

Target: **$0 actual charges.** Budgets on AWS only notify, and late; they do not cap anything. In London, one run costs $0.00002 as usual and $0.00005 at worst; a month at one run a day is at most $0.0015. Starting it 100 times a day by mistake would cost $0.11 a month. Metrics and alarms add $1.10 a month only if other projects already use the free amount. Sources, limits and alerts are in the [runbook](docs/OPERATIONS.md#costs).

- One message can use at most 30 model calls and 80,000 tokens, partner sites and retries included. At $0.50 for a million tokens that is $0.04. The site's own model is also held to 1,500 calls and 3 million tokens a day when hosted, about $1.50 at that price, and it is switched off now
- GitHub's checks run free on a public repository
- Evaluations cost nothing here. A paid model runs only with a published price, an amount the owner approved, a dollar ceiling, a call ceiling and a key. The most each call could cost is set aside before it is sent, so the total cannot pass the ceiling
- **Two Claude models are ready to test and not approved.** One pass of the 24 unseen requests is about 48 calls and 160,000 to 200,000 input tokens. With up to 38,000 output tokens that is about $1.50 for Opus 5.6 ($4 in, $20 out for a million) and $0.75 for Sonnet 5.6 ($2 and $10). Estimated from local runs, not measured. Claude has no free tier; the smallest purchase is $5 ([prices](https://platform.claude.com/docs/en/about-claude/pricing), read 31 December)
- Cloudflare's page now gives 1,000 database statements a request on Free, not the 50 we planned for (read 31 December). Our checks keep the stricter 50

## Forecast, if the owner approves it

| Item | Expected | Ceiling |
| --- | --- | --- |
| Domain, one year | ~$11 (price not checked) | $15 |
| Cloudflare Workers, D1, static files | $0 | $5 (one paid month, only if limits bite) |
| Model use in development | ~$3 | $5 |
| Default model during judging | ~$2 | $5, hard cap |
| **Total** | **~$16** | **$30** |

## Measured model use

`npm run measure`, 30 December 2026, 23:46 UTC, five runs of each, **with the scripted fixture**. Tokens are estimated at 4 characters each. Real token counts, from a real local model, are in [TESTING.md](TESTING.md#a-real-local-model).

| Flow | Model calls | Input tokens (est.) | Consent questions |
| --- | --- | --- | --- |
| A guest asks a question | 2 | 5,200 | 0 |
| Wedding asks the caterer for a quote | 6 | 14,200 | 2 |
| Draft a helper | 5 | 9,800 | 0, then the couple's own approval |
| Quote and allocate rooms and travel | **10** (was 20) | 16,100 | 3 |
| Caterer reads new totals and requotes | 5 | 7,700 | 2 |
| Something it cannot do | 2 | 5,200 | 0 |
| 188 replies arrive; a business changes something; scheduled checks | **0** | 0 | 0 |
| **All** | **30** | **58,100** | |

| Model on OpenRouter | Input / output per million | All flows once, assuming 150 output tokens a call |
| --- | --- | --- |
| `qwen/qwen3.8-flash` | $0.15 / $0.47 | ~$0.011 |
| `google/gemini-2.5-flash-lite` | $0.10 / $0.40 | ~$0.008 |
| `deepseek/deepseek-v4.1-flash` | $0.05 / $0.24 | ~$0.004 |

At about a cent a journey, $5 covers about 450. Allow for a real model costing two or three times more.

The official examples default to `alibaba/qwen3.8-flash` on Otari. Otari's own prices were not found.

## Limits already built

- One fixed model; the caller cannot choose another
- 1,500 output tokens and 200,000 characters per request
- Counters per visitor and for the whole site each day. Local values are 400 and 2,000 model calls
- At the limit, a normal chat reply asks for the visitor's own key
- No upstream set means no default model at all: the kill switch

**Before switching on a real model:** set about 150 calls per visitor and 1,500 a day (roughly $0.40 a day on Qwen), and a $5 hard cap on the provider key with auto top-up off.

## Measured use of the free allowance

`npm run usage`, 30 December 2026, on this computer with the scripted fixture. Rows are the local database's own counts. The full table is in `reports/usage.json`.

| Action | Requests | Database statements | Rows read | Rows written |
| --- | --- | --- | --- | --- |
| Start a wedding with 268 invented guests | 2 | 24 | 560 | 604 |
| 188 replies arrive | 1 | 5 | 463 | 192 |
| A guest opens an invitation and replies | 3 | 23 | 61 | 13 |
| The couple opens their website | 10 | 60 | 460 | 0 |
| A conversation that gets a caterer's quote | 12 | 102 | 1,064 | 26 |
| A business changes its hours | 2 | 12 | 306 | 8 |
| **One whole judge's visit** | **30** | | **2,913** | **843** |
| Scheduled round, nothing due (96 a day) | 1 | 5 | 22 | 0 |
| Scheduled round, one change touching six weddings | 2 | 41 | 1,043 | 20 |

| Free limit, per day | Allowance | Whole visits that fit |
| --- | --- | --- |
| Worker requests | 100,000 | about 3,300 |
| D1 rows read | 5,000,000 | about 1,700 |
| **D1 rows written** | 100,000 | **about 117. This is the first limit to be reached** |

- **Writes are the ceiling.** Most come from the invented guest list. If judging needs more than about 100 new weddings a day, a smaller guest list or one $5 month solves it.
- **Processor time was the main unknown, and staging has now measured it.** The free plan allows 10 ms a request. Of 151 requests on 31 December, 9 took longer, at most 27 ms, and Cloudflare stopped none. The cause was first use: showing one price loaded the runtime's language data, 12 to 40 ms by itself, in every new copy of the Worker. Money, dates and London time are now written by hand (decision 59). On this computer a new Worker's first page data fell from 23.0 to 8.1 ms, and its worst from 111 to 10. **The hosted figure after the change is not known until the next deployment.** If it still fails, the paid plan is $5 a month.
- Between first uses little changed: about 10 ms for the couple's page and 6 for a guest's, within the profiler's own variation. Most of that is the local database connector.
- Storage: weddings are small and demos are deleted after 21 days. The free limit is 500 MB.
- Scheduled triggers: 4 of 5, one of them for staging. Workers: 42 of 100 with staging and production together, without a domain.
- Watching businesses makes **no model calls**, whether or not anything changed.

**Likely monthly cost if hosted as designed: $0** with visitors' own keys or no default model, about $0.01 per full journey with a capped default model, and $5 more only if a limit above bites.

Sources: Cloudflare [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).

## Needs your approval first

Domain purchase, model credit, any paid plan, any public deployment, publishing the repository.
