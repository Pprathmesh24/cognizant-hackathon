# Vow and Genesis: architecture

**Part A is what runs now**, locally, against local stand-ins where an outside service is needed. **Part B is what is not built or not proven yet.** When something in Part B works, move it to Part A. Reasons are in [DECISIONS.md](DECISIONS.md), evidence in [TESTING.md](TESTING.md).

# Part A: what runs now (30 December 2026)

## 1. The idea in one paragraph

An agentic site is data (a manifest, a network file) plus a fixed browser runtime, so a network can grow by writing a validated record. Fixed rules notice an unmet need. If the couple chooses to explore it, an agent drafts a **blueprint**. The server checks and corrects it, the couple approves that exact version, and it becomes a module in their site or a new site of its own. Every site can call, and be called by, others through the official peer protocol.

## 2. Limits that shape the design

| Limit | Consequence |
| --- | --- |
| Agents run only while a page is open | No background agents, and we claim none. A caterer's page asks when someone presses a button |
| A partner's agents run in the **caller's** browser, on the caller's model | Prices, stock and permissions sit behind the partner's own server |
| 4 partner calls per message, 1 per partner, 24 agent calls, 90 s | One helper asks hotels and coaches once each |
| Browser storage is per origin | A visitor's key does not follow them between sites, and we never pass it |
| A cross-site write opens the partner's own window | Each business confirms its own booking |
| The bridge sends no cookies | A partner must prove itself another way (section 6) |

## 3. System

```mermaid
flowchart TB
  subgraph Edge["Worker vow, with its own D1. Many addresses"]
    V[Vow: opening and accounts]
    W[Wedding site]
    T[Generated travel site]
    P[Rooms, coaches, venue, photography]
  end
  J["Juniper & Rye, caterer<br/>separate Worker and D1, no shared code"]
  X[Any outside agentic site]
  A[Outside assistant] -->|MCP, OAuth, read-only| W
  W -->|MCP, through one guarded gateway| M[Service the couple added]
  W -->|a person's click| G[Google Calendar, Drive, Sheets]
  W <-->|quotes, and fresh totals| J
  W --> P & T & X
  T --> P & W
  J -. signed change notice .-> W
  P -. signed change notice .-> W
```

Plain arrows between sites are peer calls. They happen in the visitor's browser, after a consent card. Labelled MCP, Google and dotted arrows go from server to server. The Worker serves files, stores data and enforces rules. It does not run or coordinate agents.

```text
packages/genesis/     growth rules, blueprint, policy, compiler, signatures. No wedding terms
packages/vow/         wedding rules, hotel and coach pricing, planning, demo data
apps/edge/            Worker: routing, permissions, model proxy, database
apps/shell/           React interface for every site the Worker serves
partners/juniper/     the independent caterer, with its own Worker and database
partners/florist/     an optional MCP-only florist, used to prove that unknown services can be added
vendor/agentic-web/   official runtime and checker, unmodified, with checksums
tools/                build, local stack, scripted fixture, Google stand-in, checker, measurements
```

Stack: TypeScript, Zod, Cloudflare Worker and D1, React and Vite, Vitest and Playwright. Juniper & Rye is plain JavaScript with no dependencies.

## 4. Growing

**Notice.** Rules count replies. A need is raised at 10 people. No model is involved.

**Choose the smallest response.** Each step needs a reason the one before is not enough.

| Response | When |
| --- | --- |
| Nothing | Settled, or too few people |
| Ordinary software | Counting and record keeping |
| The existing agent | One business can meet it |
| A new helper | Several businesses, with answers that affect each other |

**Ask.** The couple can explore, be reminded later, say it is arranged or managed elsewhere, hand it to someone, or dismiss it. The choice is kept, so the same suggestion does not return, and it can be switched back on. Someone who is handling a need keeps control of it.

**Place.** One question: "Would you prefer to manage this within your wedding website or create a separate dedicated website?" We recommend one and say why.

**Draft, check, approve.**

```mermaid
sequenceDiagram
  actor Couple
  participant B as Wedding page
  participant S as Server
  participant N as New site
  Couple->>B: Explore options, then where it should live
  B->>S: Adviser agent reads the brief (counts only)
  B->>S: Drafts a blueprint
  S->>S: Check shape, policy and text. Replace every number with the real one
  S-->>Couple: Draft, reasons, limits, corrections
  Couple->>S: Approve this version (SHA-256)
  alt Inside the wedding website
    S->>S: Add agents and actions to the network
  else Separate website
    S->>N: Staged at its own address
    B->>N: Load it across origins with the official runtime
    B->>S: Loaded. Server re-checks the files, then links it
  end
```

If data changed after the draft, or the version differs, approval is refused. Without a model, a rule-built draft is offered and labelled as such.

## 5. The blueprint

The only thing AI writes when growing. It holds a title, purpose, agents with one duty each, chosen capabilities, partners and a reason. It cannot hold code, HTML, links, credentials or instructions.

Limits: only listed capabilities and connected partners; no loops or unreachable agents; required capabilities must be present; at most 6 generated sites, 3 levels deep. Counts, times and budgets written by the model are replaced with the server's.

**Is it just a template?** The behaviours are tested components. The agents, duties, capabilities, partners and limits come from the couple's situation. Rooms alone gives a different network from rooms with travel, and a few guests give none. Both are tests.

## 6. Being called by another site

Vow, every wedding and every generated site publish a manifest, network file and action bridge that any site can read. A wedding's address for other agents looks like `https://<wedding>/wedding`, and the page has a button to copy it.

Public files hold no guest data, and anyone may ask the public questions. Meal totals need approval:

```mermaid
sequenceDiagram
  actor Staff as Caterer's staff
  participant K as Caterer's page
  participant KS as Caterer's server
  participant A as Wedding agent (runs in the caterer's page)
  participant WS as Wedding server
  Staff->>K: Get latest numbers
  K->>KS: Signed-in staff ask for a proof for this client
  KS-->>K: Signed statement: who, for which wedding, 5 minutes at most, once
  K->>Staff: Consent card
  Staff->>K: Contact them
  K->>A: Request, with the proof as private data
  A->>WS: get_meal_totals
  WS->>WS: Check signature, wedding, expiry, grant, scope, first use
  WS-->>A: Total, count per menu, version, time
  A-->>K: Totals returned as private data
  K->>KS: Reprice by the caterer's own rules
```

- The couple's browser fetches the caterer's public key when connecting, and it is pinned. Access is a separate choice: one wedding, one scope, read-only, 30 days, ended at any time.
- The proof travels in the official `sly_data` channel, so no model sees it and traces show only its name. **The proof format is ours, not part of the specification.** Another builder would have to follow it to read totals; public questions need nothing.
- No write is offered to partners at all.
- A signed proof is a bearer credential for up to five minutes. It works once, for one wedding.
- It must also carry the code the couple gave that business. Knowing a wedding's address is not enough.

Quotes come back the other way as signed receipts. The wedding server checks the signature and that the quote matches what it asked for before saving. If the plan later changes, quotes that no longer fit are flagged.

## 7. Connecting any outside site

The couple pastes an address. Their browser loads the site with the official runtime, shows its agents and actions, and names any fault. Its scripts never run in our page: its actions run in a frame on its own address. After "Connect" it joins the wedding's network, and each contact asks first.

## 8. Data and permissions

Every wedding row carries a tenant, and the data layer adds the tenant to each query. A demo is a private seeded copy, deleted after 21 days by a daily job. A couple can keep it: they create an account with a passkey, and it then stays until they delete it.

| Who | How they prove it | What they reach |
| --- | --- | --- |
| Public | Nothing | Story, schedule, venue |
| Partner in a couple | Demo link, or passkey and a session for that wedding | Everything there. Only they approve |
| Guest | Personal invitation link | Own reply, room and trip |
| Friend with a task | One-use link | That task |
| Pick-up helper | One-use link with an end time, looked up on every call | Times, places, vehicles and counts of the pick-ups they were given |
| Business | Signed proof, the couple's code, and a live grant | Approved meal totals |
| Outside assistant | OAuth token for that wedding | Granted scopes, read-only |
| Any model | Nothing | Can ask. Can never approve |

- The server re-checks role, tenant, arguments and state on every action. The model has no authority.
- Entry links carry a one-time token in the part of the address browsers do not send. It becomes a cookie for that site only.
- Bookings are safe to repeat, and a database trigger refuses to oversell. Money is in whole pence.
- Guest notes never reach the adviser, which sees counts only.

## 9. Models

| Mode | What happens |
| --- | --- |
| Visitor's key | Straight from the browser to their provider. Never sent to our server or another site |
| Site's default | Our proxy: one fixed model, capped output and daily limits. **Locally this is a scripted fixture, labelled on screen** |
| None | Replies, planning, approval, sharing and rule-built drafts still work. Partner quotes need an assistant |

**Budgets.** Every message has one budget. Its helpers, retries and partner sites' agents all draw on it, because partner agents run in the same browser on the same model. [budget.ts](packages/genesis/src/budget.ts) counts; no model is asked.

| Kind of call | Reading | Reply | Calls |
| --- | --- | --- | --- |
| Talking to the visitor | 12,000 tokens | 800 | 12 |
| Our own helpers | 12,000 | 800 | 14 |
| Partner sites' agents | 10,000 | 800 | 14 |
| Drafting an agent or site | 14,000 | 3,000 | 6 |
| **Whole message** | | **80,000 in all** | **30** |

- **These numbers are provisional.** They come from scripted runs and one small local model, whose largest message used about 32,000 tokens and 14 calls. Hosted models must be measured first. `MODEL_BUDGETS` changes them; a wrong setting is refused, not ignored.
- Room is set aside before each call, so calls made together cannot pass a limit together. The provider's own counts replace our estimates when it reports them.
- A tool call that was cut short or is not one JSON object never runs. It is asked for once more, then the message stops with our own words.
- **A draft is only ever the arguments of one named tool, as JSON.** Markdown, explanations and prose are never read as a draft. The server then checks the schema and rules, and the couple approves.
- Running out cannot skip an approval: approvals are checked on the server, and each write happens whole or not at all.
- The page enforces the message budget, so someone who changes the page spends only their own key. For the site's own model the servers also limit each reply, each visitor's calls, and calls and tokens per day.
- The runtime is unmodified. The page hands it a model client with the budget around it.
- Juniper's own page has the runtime's limits and its own server's limits, not this message budget, because it shares no code with us.

## 10. Who owns which data

| Data | Owner | Kept in | Leaves only as |
| --- | --- | --- | --- |
| Wedding facts, guests, history, preferences | The wedding (tenant) | Vow's D1, tenant on every row | Approved counts, or an export by the couple |
| Accounts and passkeys | The person | Vow's D1, not tenant data | Never |
| Hotel, coach, venue and photography stock, quotes, bookings | That business | Vow's D1, separate tables, no tenant access | Quotes and signed receipts |
| Kitchen clients, quotes, dishes | Juniper & Rye | **Its own D1, in its own Worker** | Quotes, receipts and signed change notices |
| Google tokens, MCP credentials | The person who connected | Encrypted rows; the key is a Worker secret | Only to that service |
| Visitor's model key | The visitor | Their browser | Straight to their provider |

## 11. Memory

Four kinds of record, all ordinary rows ([decision 28](DECISIONS.md)). `memory.ts` and `details.ts`.

| Record | Rule |
| --- | --- |
| **Fact** | One current value per key, with a version. The only source of truth |
| **Change** | Old value, new value, reason, source, who, when. Never edited |
| **Preference** | A statement, who said it and where. Can be corrected or withdrawn |
| **Working context** | Built for one question from the records above, permission first, with a size limit. Never stored |

Lifecycle: *proposed → current → superseded → forgotten or expired*. Two people editing the same version get a conflict, not a silent overwrite. Forgetting removes the value from the fact, its history and any preference that quotes it, and leaves only a note that something was removed. Demos expire after 21 days. Persistent weddings stay until the couple deletes them.

## 12. MCP: two directions, kept apart

| | Inbound | Outbound |
| --- | --- | --- |
| Who calls | An outside assistant calls a wedding | A wedding calls a service the couple added |
| Address | `/mcp` on the wedding's own origin | One guarded gateway in our Worker |
| Authority | OAuth token for that wedding, with scopes. Read-only | The couple's connection, and approval for each write |
| Trusts | Nothing but the token, checked on every call | Nothing the server says about itself |
| Separate from | Visitor model keys and partner proofs | The same |

Agent-to-agent calls between agentic sites stay on the official browser protocol. MCP sits beside it and does not replace it. **Specification features:** network files, manifests, the bridge, private context, MCP. **Our extensions:** the partner proof, signed receipts, change notices, blueprints.

### Adding a service nobody here has seen

The couple pastes an MCP address. Our gateway (`net.ts`) refuses private networks, odd ports and redirects, and limits time, size and number of calls. The tools' schemas are checked against a small safe subset and hashed. The same adviser and blueprint rules as in section 4 draft a helper limited to the chosen tools. After approval it joins the network, with a form built from the schema. Nothing is redeployed and no code is generated. The florist and a second service with renamed tools go through the same code.

**When such a service fails.** Each answer is counted by kind after it has been sent (`counters.ts`): no wedding, address or words. A refusal of a request is not a fault. After three faults in a row the service is left alone for that wedding for 15 minutes, doubling to 6 hours; then one request may try. At the third fault its tools are read again. If they changed, the helper is switched off and a likely replacement for each lost tool is suggested, from its shape and words (`replacements` in Genesis). Only the couple can approve it. Other services, partners and weddings are unaffected.

**Questions wait their turn.** If two consent or approval questions come at once, the page asks them one after the other.

### Google

`google.ts` holds sign-in, encrypted tokens, expiry and withdrawal. `workspace.ts` holds the three tasks: find a tasting time free for both partners and the caterer and add it to each calendar once; put chosen files in one Drive folder; keep an approved budget in one sheet, showing conflicts instead of overwriting. Without credentials the page says "waiting for set-up". **Tested only against our own stand-in.**

## 13. How change flows

```mermaid
flowchart LR
  E[Signed notice from the business] --> V{Genuine and new?}
  L["Its public list, /changes.json<br/>read every 15 minutes to 6 hours"] --> V
  V -- no --> D[Ignore]
  V -- yes --> M{Does it touch this wedding?}
  M -- no --> D
  M -- yes --> S[Shown to the couple, with what it would change]
  S -->|approve this exact version| W[Change our own plan]
  W --> Q[Quotes that no longer fit are flagged]
  Q -->|the usual consent| B[Ask the business again]
```

- One read serves every wedding that uses the business. A quiet list is read less often, up to every 6 hours; a failing one waits up to a day. Outside MCP services are checked separately for each wedding.
- A site with no list is watched through its published agent files.
- A wedding is watched for only while it has a live agreement and its date is ahead.
- Rules find the effect and propose times. **No model runs, and no page needs to be open.** `watch.ts`, `notices.ts` and `packages/vow/src/changes.ts`.
- A quote whose terms the business has since changed cannot be booked.

## 14. Known gaps

- Only a staging copy is hosted, with invented data. No Google service, Claude connector or paid model has been used.
- A small local model finished 28 of 30 tuned conversations, and solved 16 of 24 unseen ones without doing anything it must not. Rooms and travel takes about a minute of the 90 seconds allowed ([results](TESTING.md#a-real-local-model)).
- "Kitchen staff" at Juniper & Rye and the house office are one-click demonstrations. A real business needs real sign-in.
- Outside MCP services that need sign-in are refused for now.
- The token budgets are not yet measured on a hosted model.
- The circuit breaker covers outside MCP services. Agentic partner sites are called from the browser, where the runtime's own time limits apply.
- Generated sites cannot create sites of their own. That is deliberate.
- Pictures are original illustrations, not photography.

# Part B: target

## 15. Where it will be deployed

| Unit | Contains | Addresses |
| --- | --- | --- |
| Worker `vow` + D1 `vow` | Vow, weddings, generated sites, four partner sites, MCP, scheduled checks | One Worker behind a wildcard if there is a domain. Otherwise the same code under one Worker name per site, with a pool of 24 for new weddings |
| Worker `juniper-and-rye` + its own D1 | The caterer | Its own address |

Both pass a deployment dry run on the free plan's limits (`npm run deploy:check`). A staging copy of each is live since 31 December; production is not deployed. See [DECISIONS.md](DECISIONS.md#pending-with-the-owner).

## 16. Hybrid operations (approved as an architecture on 31 December; the application has a staging copy; nothing in AWS is live)

```mermaid
flowchart LR
  subgraph CF["Cloudflare: the application"]
    W[Weddings and partners]
  end
  subgraph Here["This computer or CI"]
    E[Evaluations and incident checks] --> F{Allowlist:<br/>counters only}
    F --> L[Local analyser and dashboard]
  end
  F -. optional, off by default .-> S
  subgraph AWS["AWS, one region: optional"]
    S[Private S3] --> A[Lambda, one batch] --> M[CloudWatch]
  end
```

No arrow leads from AWS back to a wedding. Remove AWS and everything else still works. Details, limits and what is real so far are in the [runbook](docs/OPERATIONS.md).

## 17. Still to prove or build

- Over public HTTPS: Claude's connector, the live Google adapters, and processor time after the changes of 31 December.
- Phase 5: photo hero, invitation cards, gallery, the private dashboard's design, mobile and accessibility passes.
