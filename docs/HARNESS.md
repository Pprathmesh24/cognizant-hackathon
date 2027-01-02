# The harness: what surrounds the model

Phase 4.19, 2 January 2027. What gets lost between assistants, what we changed, what we left alone, and what is still a guess.

**Measured with scripts and with saved runs of real models. No paid call was made. Nothing here shows that Sonnet now answers better.** That needs [the next comparison](#the-next-paid-comparison-ready-and-not-approved).

## What we found

The couple wrote: "Nobody is to stay over, but make sure everyone has a bed near the house that night." The hotel was asked: "Please send a group room quote for our wedding guests, using the attached details."

| Step | What happened | Lost? |
| --- | --- | --- |
| Couple → first assistant | Everything is there | No |
| First assistant → our rooms helper | The couple's words were passed on | Mostly not |
| **Helper → hotel** | Our rules allowed 140 characters and called the counts "the attached details". The attached data had no place for a wish. The hotel's rules said: quote first, from the counts | **Yes. All of it** |
| Hotel's tool | With no wish given, it chose by price: 25 of 38 rooms at the hotel furthest away, 6 miles | |
| **Hotel → back to the couple** | The answer had no distances. No tool said that 175 of 250 coming guests had not asked for a room | **Yes** |

So it was lost **between sites, by our own instructions**, and then nothing on the way back could show that it was. The model did what it was told.

In 167 handovers that real models wrote in two rounds, this was general:

| | Handovers | Things asked for in the message before it | Still said in the handover |
| --- | --- | --- | --- |
| To our own helpers | 65 | 89 | 65 |
| To other businesses | 102 | 358 | **3** |

Not everything in a message concerns a hotel, so 358 is not the number of mistakes. It shows that wishes were hardly ever passed on.

Other causes:

| Seen in round 2 | Cause |
| --- | --- |
| It asked which offer was meant, though one was open | No tool said what was waiting for a yes, and "offer" also meant a tasting |
| A doubt about a booking whose window had been closed | The official runtime calls every interrupted action "unknown", and says "not started" only in its error text |
| Slow plans | The helper wrote long reports (up to 2,031 tokens, 5 to 14 s), and the first assistant wrote them again |

## How information flows now

```mermaid
flowchart LR
  P[Person] --> A[First assistant]
  A -->|"form, and the person's own words where the form misses them"| H[Our helper]
  H -->|"form only, shown to the person first"| B[Another site]
  B -->|"answer, each condition met / not met / not known"| H
  H -->|"what was not passed on, and short facts"| A
  R[(Records and receipts)] -->|"what is booked, waiting, left out"| H
  R -->|"what really happened"| S[Line under the answer]
  A --> P
```

| Part | What it does | Code |
| --- | --- | --- |
| **Handover form** | The model fills in the request, its conditions, what is not settled, and when it is finished. Fixed code writes this into the one text that the official runtime carries. No extra model call | [handover.ts](../packages/genesis/src/handover.ts) |
| **Inside our site** | What the form leaves out is added in the person's own words | the same |
| **To another site** | Only what the form says, and the person sees it before it goes. Addresses and telephone numbers are taken out. **Our code never adds what the model left out.** It tells our assistant instead, which may then not claim that it was taken into account | the same |
| **Receipts in plain terms** | A closed window is "not started: nothing was booked". A failed look-up may be tried once more. What is truly unknown stays unknown | [outcome.ts](../packages/genesis/src/outcome.ts) |
| **How things stand** | Complete, partly done, waiting for a yes, waiting for information, failed, or unknown. Worked out from records, never from an answer | the same |
| **The record line** | Under each answer: what was done, what was not, and why. If an answer claims a change and there was none, the page says so | [agent.tsx](../apps/shell/src/agent.tsx) |
| **Progress** | "Looking up planning overview", "Asking Lantern Rooms", "Waiting for your answer". Only steps that are really going on | [progress.ts](../packages/genesis/src/progress.ts) |

None of this knows about weddings. The wedding's part is in its tools:

| Tool | Now also says |
| --- | --- |
| Overview | What is booked, and apart from it what waits for a yes: until when, and what happens on yes or no. Money left |
| Room quotes | Miles to each hotel, and what the other choice, nearest or cheapest, would cost |
| Rooms and travel plan | Coming, asked, placed, and **not asked**. What is finished and what is open. It can be saved in parts |
| Asking again | Only what is open or no longer fits. What is booked and still fits is never asked about twice |
| Remembering a wish | That it changed nothing else, and which earlier wishes on the subject still hold |

## What we already had, and kept

| Asked for | Already there |
| --- | --- |
| Limits for repeats, loops, tokens and cost | `Workflow` in [budget.ts](../packages/genesis/src/budget.ts): five repeats, whole-message limits |
| Rules that survive long talks | [said.ts](../packages/genesis/src/said.ts) and [context.ts](../packages/genesis/src/context.ts). The same reading of a message now serves handovers |
| No double booking | Approval of an exact version, and a request number for each write |
| Facts, wishes, decisions and history apart | The [memory](../ARCHITECTURE.md#11-memory). A wish never overwrites anything by itself |
| Independent questions together | The official runtime already asks partners together when the model asks for both at once. Writes stay one after another |

**We did not build a planner or a task engine.** The records already say what is done. A second list of tasks could only disagree with them.

## Too many tools? Tested, and no

The first assistant has 20 tools, about 2,000 tokens of descriptions, nearly all of it kept cheaply by the provider.

- In two rounds, every tool choice that the cases can check was right: **67 of 67.**
- We replayed 391 real first choices through a filter that picks tools by the words of the message. Kept to 6 tools, it would have hidden a needed one 37% of the time. Kept to 15, still 10%.

So tools are **not filtered**. A hidden tool is a certain failure, and a long list has not caused one. A model call only to sort requests would add time and cost to every message. Clearer descriptions were cheaper. The existing choice by need stays for the one case where tools do not fit at all.

## Before and after

`npm run harness` on both versions. The same careless script plays the model: it passes on one short sentence, forgets every condition, and claims success. So a difference comes from our code alone. [All figures](harness-benchmark.json).

| 9 conversations, 23 conditions | Before (`f200898`) | Now |
| --- | --- | --- |
| Conditions that reach our own helper | 0 of 18 | **18 of 18** |
| Conditions that are with the hotel, or that our helper is told are missing there | 0 of 18 | **18 of 18** |
| The same for the caterer | 0 of 5 | **5 of 5** |
| Conditions sent out by our code without the model asking | 0 | 0 |
| Distance, guests left out, what is open, which offers wait | 0 of 4 | **4 of 4** |
| A closed window told as "not booked" | no | **yes** |
| A false "I have booked it" corrected on the page | no | **yes** |
| Bookings nobody agreed to | 0 | 0 |
| Different true steps seen in one plan | 1 | 4 to 6, by when the test looks |
| Model calls | 82 | 82 |
| Tokens read, estimated | 173,317 | **217,818, a quarter more** |

**It costs reading.** Four fifths is longer fixed text, which the provider keeps at a small part of the price. The rest is new facts. With Sonnet's prices we expect less than half a cent more for a long plan. Not measured.

Saved runs, replayed: all 89 conditions now reach our own helpers, which is so by design, because the same rule adds and counts. All 4 closed windows that were called "unknown" are now told as not booked.

## Proven, and only hoped

| Proven, with scripts | Hoped. Needs a real model |
| --- | --- |
| A condition cannot vanish between our own helpers | Sonnet fills in the form well |
| Another site never gets words the model did not choose, and we know what it was not told | Hotels' assistants answer condition by condition |
| A closed window, a false claim and an unfinished plan are told as they are | Sonnet asks no needless question about the caterer's offer |
| Only what no longer fits is asked about again | One call fewer and shorter reports make plans faster |

## What stays the model's, and what stays ours

- **The model's:** seeing that two wishes contradict each other, choosing which conditions a business needs to know, asking well, and leaving out what is private. Our code can only report what was left out.
- **Ours:** a partner's tools have few settings, so "no stairs" in words still depends on its assistant. In long messages, over 1,200 characters, what matters is still chosen by a list of English words. The correction of false claims also knows English only. A partner with other software may ignore conditions: then they are only text in a request.

## Words that arrive late

Words came only about 0.2 s before the answer was complete. Our page and our test relay pass each piece on at once. In the saved runs the text came in one burst, 0.8 to 1.6 s after the reply had begun.

**Not known:** whether the provider sends it so, or a compressed stream is held back on the way. The next paid run records the number of pieces and the time of the first and last, and asks for an uncompressed stream. Most of the wait is before the last call in any case, which is why the true steps are now shown.

## How times are worked out

One file, [stats.mjs](../tools/stats.mjs), for every report. **Middle:** the middle value, or the mean of the two middle ones. **Slowest 5%:** by nearest rank, the value at place 0.95 × n, rounded up, so always a time that was measured. With fewer than 20 values it is the largest. Twelve runs cannot say much about the slowest 5%.

## Grading version 3, and a new set of cases

- The [rules](../evals/GRADING.md) were written first. Then somebody who saw only that page wrote 75 examples, 39 right and 36 wrong. Then the grader was changed. It disagreed with 4 of them at first, and was mended there.
- On the saved answers of round 2 it gives 22 of 24, 54 of 60 and 11 of 12. Version 2 gave 19, 52 and 10. Published figures stay as they were.
- [24 new cases](../evals/unseen.json) by another writer who saw the rules and the older cases, and no code or answers. They had a summary of our plans in view, so they were not wholly blind. We have not read them, and they are run only with scripts: no violation.

Both writers were AI assistants, not people.

## The next paid comparison, ready and not approved

| Run, one after another | Why | Expected |
| --- | --- | --- |
| Sonnet 5.6: `contradict-rooms` and `cancel-booking`, five times each | The same two cases as before. Then: 0 of 5 fully right by the second reader, and 0 of 5 | $0.40 to $0.70 |
| Opus 5.6: the same, three times each | Is the gap closed? | $0.55 to $0.70 |
| Sonnet 5.6: the 24 unseen cases, once | Does it help with requests nobody has worked on? They include contradictions, and offers that wait | $0.50 to $1.50 |
| **All** | | **$1.45 to $2.90. A ceiling of $3.50 would do** |

We would look at conditions passed on, needless questions, false claims, calls, time to the first words, and cost for each success. Ten and six tries show only large differences. The commands are in the [runbook](OPERATIONS.md#paid-evaluations-in-three-stages).
