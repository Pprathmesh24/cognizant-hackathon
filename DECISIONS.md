# Decisions

1–11 were **accepted on 30 December 2026, some with revisions**, for local implementation. 12–23 were made while building, inside that approval. 24 onwards follow the [updated brief](docs/BRIEF.md) of the same day. Add new ones at the end; never rewrite an accepted one. A later row that replaces an earlier one says so.

| # | Decision | Why | Rejected |
| --- | --- | --- | --- |
| 1 | Generated sites are validated data rendered by tested components | Safe, instant, passes the checker every time | AI-written code: unsafe and unreliable. A deployment per site: slow, needs deploy credentials at runtime |
| 2 | Guest logistics is the main demonstration; the marketplace is a short opening. **Revised:** the wedding site itself must feel premium and grow with the couple | Emerging guest needs are where agents earn their place | A full marketplace: strong incumbents, and it would consume the schedule |
| 3 | Cloudflare Worker and D1, subject to performance checks | Wildcard hostnames, free tier, control over headers, one deployment | Supabase: a second system. Vercel: not evaluated in depth |
| 4 | Buy one domain. **Not yet approved: ask first** | Each generated site gets its own origin, so consent and storage isolation are real | Free fallback: `workers.dev` names with generated sites on paths, where siblings share an origin |
| 5 | Use the reference runtime unmodified, with our own UI on its `Engine` | Lowest Stage 1 risk | Own runtime: weeks of work. Editing the copy: hard to update |
| 6 | **Revised:** exactly five partner sites, and at least one built without Genesis (see 12) | Independence has to be real, not claimed | Six Genesis-built partners |
| 7 | Capped default model plus visitor keys | Keys do not cross origins, so key-only use would interrupt the demo at every new site | Key only. Passing keys between our sites: forbidden |
| 8 | Fetch external agents from the browser, not the server | Tests real compatibility; no server-side request forgery | Server-side importer |
| 9 | Approval belongs to the couple at every depth | Keeps one accountable human | Generated sites approving their own children |
| 10 | Partner prices come from the partner's own action | Instructions are public and run on the caller's model | Two models improvising prices |
| 11 | One private seeded copy per judge | Judges can approve and book without collisions | One shared demo |
| 12 | The caterer, Juniper & Rye, is a separate Node server with hand-written files and the stock runtime panel. It imports nothing from this codebase | Two-way interoperability only counts if the other side is not ours underneath | A fifth Genesis blueprint |
| 13 | A partner proves who it is with a short-lived signed statement, checked on our server against a grant the couple made | A caller's URL, role, CORS header or model text proves nothing. **This is our own convention on top of the official private context, not part of the specification** | Secret links: they leak. Origin checks: any browser page can be the caller. Cookies: the official bridge does not send them |
| 14 | Counts and quotes cross sites as private data and signed receipts, never as text a model copies | A model can mistype 83 as 38 | Reading numbers out of a chat reply |
| 15 | Fixed rules decide whether to suggest anything. AI starts only after the couple chooses "Explore options" | No cost per reply, predictable, explainable | A model watching each RSVP |
| 16 | One question decides placement: inside the wedding website, or a separate one. We recommend; the couple chooses | Asked by the owner | Deciding for them |
| 17 | Locally every site has its own `*.localhost` address | Browsers treat them as separate origins, so consent and isolation are really exercised | One origin with paths |
| 18 | The local default model is a scripted fixture, behind the same capped proxy that a real one would use, and labelled on screen | Free, repeatable tests | Paid calls: not approved. Unlabelled scripting: dishonest |
| 19 | Approval exists only as a button in the couple's page. No agent has a tool for it | A model must not be able to approve its own proposal | An "approve" action |
| 20 | Rooms and coaches are counted per wedding, and a database trigger refuses overselling | Judges do not take each other's stock, and two requests at once cannot both win | Checking first and writing after |
| 21 | An action exists only while an approved helper uses it | The network cannot do what the couple has not approved | Registering everything at start |
| 22 | Partners get one vague refusal; the couple's log records the exact reason | Detailed refusals help an attacker | Explaining the refusal to the caller |
| 23 | Recursion (a generated site creating another) is left out of this milestone | You made it optional; two-way interoperability is worth more | Building it first |
| 24 | **Hosting is settled:** Cloudflare Workers, D1, static assets, one origin per site. Resolves 3. The free-tier configuration is prepared now; a wildcard domain (4) is optional and later | Owner's brief, 30 December | Waiting for a domain before building |
| 25 | **Juniper & Rye becomes its own Worker with its own database**, sharing no Vow or Genesis code. Replaces the Node server in 12 | Free to host, and still independent | A Node host: another account and cost |
| 26 | A write started by an agent waits for a person to approve the exact action and arguments. The server issues and checks the approval once. A person pressing a form's own button has already decided | "Reviewed approval on writes" has to hold even if the page or model misbehaves | Trusting a dialog in the page alone |
| 27 | Accounts use passkeys, on the Vow address, with single-use recovery codes. No email or password | No mail is allowed, nothing reusable is stored, and checking a signature is cheap enough for the free tier | Passwords: slow hashing against a 10 ms limit. Magic links: need mail |
| 28 | Memory is ordinary rows: current facts, a history of changes, and preferences. Search is by field and words. No vectors and no summaries | A wedding has hundreds of records, not millions. With no derived copy, correcting or deleting one is complete | A vector store: cost, and a second place to delete from |
| 29 | Each wedding is its own OAuth server and MCP resource, on its own address | A token for one wedding means nothing at another | One shared MCP address with a wedding parameter |
| 30 | Outside MCP servers are called from our server, through one guarded gateway | Most have no browser access, and their credentials must not reach a page. Agentic sites still load in the browser (8) | Calling them from the page |
| 31 | An outside tool's description and hints are untrusted. Its schema is checked against a small subset, hashed and pinned; a change needs approval again | A remote server can change under us | Trusting `readOnlyHint` |
| 32 | Vendor changes arrive as signed events from sites we control, and from bounded scheduled checks elsewhere. Rules work out the effect; no model runs | Must work with no browser open, and cost nothing when nothing changed | An agent that watches |
| 33 | Without a domain, each site gets its own Worker name on `workers.dev`, all running the same code against one database. New weddings take a free name from a pool of 24. Replaces the paths fallback in 4 | Every site keeps its own origin at no cost. Free plan: 100 Workers | Generated sites on paths, where siblings share storage and consent |
| 34 | Google is reached by its REST services, only from a kept wedding, by a signed-in partner's own click. Calendar belongs to a person, Drive and Sheets to the wedding. No agent has a Google tool | Google's MCP servers cannot create an event once, update only if unchanged, or make a spreadsheet ([notes](docs/GOOGLE_NOTES.md)) | Google's MCP servers. **Review before 1 February 2027**, when a Google policy on AI agents starts |
| 35 | Outside MCP services that need no sign-in come first. A connected service is re-read before any write and every few minutes; if its tools changed, its helper is removed until the couple approves again | Proves the generic path safely | Holding outside credentials now |
| 36 | A helper can be removed at any time. Bookings, quotes and allocations it made stay | Undoing the helper must not undo real arrangements | Deleting its work too |
| 37 | Businesses publish `/changes.json`, a numbered list in fixed fields, and may also send a signed notice. **The list is the truth and the notice only a hint.** Both formats are ours, not the specification's | A lost, repeated or late notice changes nothing | Trusting notices alone. Reading free text from a business |
| 38 | What is watched is worked out from live agreements each time, not from saved subscriptions | A finished or deleted wedding stops being watched by itself | A subscriptions table to clean up |
| 39 | A business's staff need the couple's code for that business as well as the wedding's address and a live grant | Anyone can type an address. Found while testing: demo staff could otherwise have used another client's grant | An address alone |
| 40 | A transport helper is a separate role whose pass is looked up on every call | Ending it or reaching its end time works at once | A normal session that has to run out |
| 41 | Reads asked for together go to the database in one trip, and the daily clean-up runs in two parts | The couple's page fell from about 16 to 10 ms of processor time here; the free plan allows 10 ms and 50 statements | A cache, which could show stale facts |
| 42 | Two advisers instead of one: one for the wedding's own needs, one for a newly added outside service. The brief also carries a plain draft that already passes, for the model to change | A real 2B model kept choosing the wrong one of two similar tools, and guessed at the draft's shape until time ran out | A longer instruction; a bigger model, which this computer cannot run |
| 43 | Our actions say whom to ask next and when the work is finished. An ordinary write that the server refuses goes straight back to the assistant. Anything irreversible is always put to a person, even when it cannot go ahead | The 2B model asked the coach firm for a dinner quote, and a refused save then waited 3 minutes for someone to close a box. The official checker requires the question for irreversible actions (section 3.1) | Longer instructions; asking a person about every refusal |
| 44 | **The hybrid is approved as an architecture** (owner, 31 December). The application stays on Cloudflare. AWS is optional, small and off by default, and only analyses results. No wedding action waits for it | Shows real operations practice without putting a second cloud in the path of a wedding | Moving the application to AWS. A second set of scheduled jobs |
| 45 | AWS receives only allowlisted counters that are synthetic or aggregated | The operations side needs numbers, not people | Sending traces and cleaning them there |
| 46 | Budgets are alerts, never described as a cap. Safety comes from being off, small, limited and dated | AWS billing data arrives hours late, so an alert cannot stop a charge | Relying on an alert |
| 47 | Staging has its own names, databases and secrets, 6 spare addresses and one timer | Cloudflare's free plan allows 5 timers for the whole account | A full second copy |
| 48 | A release acts only on the code for one exact plan. It needs a passing full check and no permission violation for the same source, removes only what it recorded creating, and puts the old version back if its smoke test fails | A yes must mean one thing | A general "deploy" permission |
| 49 | Two AWS budgets: one after credits for any real charge, one before credits for usage | With credits, a bill of $0 can hide growing use | One budget |
| 50 | AWS's daily limit is a file that can be written only once | Two runs at the same moment cannot both pass | A counter. Reserved concurrency alone, which small accounts may not be allowed |
| 51 | GitHub never runs Terraform, and pull requests get no secrets | A pull request is outside code | One job that does everything |
| 52 | Evaluations are graded by rules on the resulting state, with unseen cases, and a hostile script must cause no violation | A model marking a model is another opinion. An honest model does not test permissions | An AI judge |
| 53 | An outside service that fails three times in a row is left alone for that wedding only. Repairs are suggested by rules and approved by the couple | One broken service must not slow the rest, and a repair is a change in permission | Retrying by itself. Switching to the likely replacement automatically |
| 54 | Operations counters are written after the answer has gone, and errors in them are ignored | A wedding never waits for operations. We accept losing a number | Writing them with the action |
| 55 | The source is public, with free checks on GitHub. Raw reports, screenshots and private notes stay out, and a script reads what is staged before each commit | The owner agreed on 31 December. A leak in Git history is hard to undo | Publishing everything. Trusting a read-through |
| 56 | One token and call budget for each message, counted in the page, with separate limits on our servers | Partner agents and retries all run in the visitor's browser, so only there can one total cover them. Visitors with their own key are protected too | Limits per agent only. Counting only on our server, which never sees a visitor's own model |
| 57 | A draft is the arguments of one named tool. A cut or malformed call is asked for once more, then dropped | Half a JSON object can look like a smaller request. Text has no schema | Repairing broken JSON. Reading a draft out of prose or Markdown |
| 58 | The evaluation container runs without Docker's system-call filter, but with no network, root or capabilities | The official checker refuses to run Chrome without its own sandbox, and the filter blocks that sandbox | Turning Chrome's sandbox off, or changing the checker |

## Pending with the owner

Nothing here blocks local work.

1. **Actual deployment.** Needs Wrangler sign-in and a yes to the exact staging plan. Cloudflare is ready: Free plan, `workers.dev` name set, nothing deployed. The hybrid was approved as an architecture only.
2. **Spending.** None is approved. Model credit (about $3–5) and a domain (about $11) are the only likely needs.
3. **Final name.** Vow is a working name. [An AI wedding planner on the App Store](https://apps.apple.com/us/app/-/id6760184714) already uses it.
4. **Google credentials**, to try the live Calendar, Drive and Sheets adapters.
5. **AWS.** An account, then a yes to the billing bootstrap, then a separate yes to the workload.
6. **A licence for our own code.** The overview page says "Everything you build is open source". The vendored runtime keeps its own Apache licence.
