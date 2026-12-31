# Hackathon requirements (verified 30 Dec 2026)

**Official requirements only.** Product choices are in [docs/BRIEF.md](docs/BRIEF.md) and [DECISIONS.md](DECISIONS.md). Where a table has a column about Vow, that column is our choice, not a rule.

Sources: [rules](https://cognizant-agenticweb.devpost.com/rules), [overview](https://cognizant-agenticweb.devpost.com/), [17 Dec FAQ](https://cognizant-agenticweb.devpost.com/updates/48335-office-hour-dec-17-summary-faq), [24 Nov Q&A](https://cognizant-agenticweb.devpost.com/updates/47965-office-hour-nov-24-9am-pt-q-a-summary), Devpost forum, and [the official repo](https://github.com/cognizant-ai-labs/agentic-web) at commit `7d00d2b`. Checked again later on 30 December: that is still the latest commit. Check once more on 8 and 10 January. Where sources conflict, **the rules win**.

## Dates

| Event | UTC |
| --- | --- |
| Internal target | 9 Jan 2027 |
| Submission closes | 11 Jan 2027, 16:00 |
| Judging | 11 Jan 18:00 to 19 Jan 01:00 (18 Jan 17:00 PT) |
| Site must stay live | Through 19 Jan 01:00; longer if we win |

The Devpost entry cannot change after the deadline. The site can, but late changes may not be seen.

## Stage 1: pass/fail

Judges run `conformance/check_site.mjs` against **the exact URL submitted**. Partner sites are not contacted.

| Official requirement | How Vow meets it (our choice) |
| --- | --- |
| HTTPS, `agent-manifest.json` at the submitted folder, `Access-Control-Allow-Origin: *` | Served by the Worker |
| Each network has `name`, `front_man`, `hocon`; at most 20 per manifest | One network per site |
| Network file is resolved data; every tool reference resolves | Compiler guarantees it |
| `sly_data` rules name their fields; `true` and `"*"` fail | Compiler emits lists only |
| No API key in public files or page scripts | Keys live in Worker secrets |
| The page itself runs the network on a model, in the browser | Reference runtime |
| Chat or start button findable, with no sign-in wall | Assistant opens from a visible button, with `data-agent-check` marks |
| An agent calls a grounded capability | Site actions |
| Irreversible actions ask first, and nothing runs after "No" | Runtime dialog plus server check |
| Visitor key goes only to the model router | Never through our Worker |
| No bot challenge | Cloudflare bot protection stays off |

## Spec version

The rules fix the spec "as of the start of the Submission Period", which was Profile **0.2**. The repo now has **0.3**. We diffed them: only the version, date, two links and typos changed. Target 0.3.

## Submission package

- Public URL, text description, one or more screenshots.
- YouTube video, public, **under 2 minutes**, showing the real site in a browser, with the entrant explaining it.
- No third-party trademarks or unlicensed music.
- Optional: community tools we built. These count towards Potential Impact.
- If we use Otari: the account email and a sentence or two of feedback.

## Stage 2: four equal criteria

Technological Implementation, Design, Potential Impact, Quality of the Idea. Ties break in that order.

What organisers said they value:

- Usefulness first. A site whose normal interface is already simple "gains little from an agent".
- Unique use cases earn extra points; entries are grouped by use case.
- Security and injection resistance count, and should be described in the submission.
- A labelled persona switch for two-role flows is encouraged.
- Judges read the form first, then the video, then try the site.

## Where guidance conflicts

| Topic | Conflict between official sources | Our choice |
| --- | --- | --- |
| Visitor key via our server | FAQ: never, or disqualified. Spec §4 allows a same-origin CORS proxy, and an organiser agreed on the forum | Never do it |
| Video narration | Overview: "not AI generated". Organiser confirmed on the forum that synthetic voice-over is fine | Use your own voice |
| Who pays for models | 24 Nov: sites shouldn't supply tokens. FAQ and forum: a capped, publisher-funded default is acceptable | Capped default plus visitor key |
| Backend database | "No server-side code" principle. Organiser confirmed a hosted database behind site actions fits | Agents in the browser, data behind actions |

## Explicitly allowed

Building our own partner sites, made-up companies and labelled synthetic data, AI coding tools, and partners on separate base paths rather than separate origins.
