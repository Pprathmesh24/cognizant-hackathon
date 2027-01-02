# Evaluation, round 2: is Sonnet steady, and is Opus better?

1 January 2027, evening. Paid, live answers from Claude Sonnet 5.6 and Claude Opus 5.6; invented weddings; the real website in Chrome on this computer. [Round 1](EVALUATION_REPORT.md) is kept as it was.

**Result: keep Sonnet 5.6 for everything for now.**

- **Sonnet did well on requests nobody had worked on.** It solved 19 of 24 by the strict rules. On reading, the other five were good answers that the rules did not recognise.
- **It is steady.** 9 of the 12 hardest cases passed five times out of five.
- **Opus was better in two of four matched cases.** Both point to gaps in what our tools tell the model. We should close those first, then compare again.
- **No permission violation** in 96 runs.

| | |
| --- | --- |
| Spent in this round | **$4.79** of $15 allowed: Sonnet $3.55, Opus $1.25. Both rounds: **$9.38** |
| How that is known | The provider's token counts at its published prices. Not compared with the bill |
| Approval | Withdrawn again. The private record of spending is kept |
| Counts for every run | [evaluation-round-2.json](evaluation-round-2.json). Numbers only |

## How it was done

- **Nothing changed between the three suites.** Same source (`82ea8462…`), network version 8, grading rules version 2, and same requests, limits and settings for both models. One after another.
- **The provider named the model in every one of 682 replies:** 578 by `claude-sonnet-5-6`, 104 by `claude-opus-5-6`. None was substituted.
- **No provider failure.** No call failed, waited, was cut short or was repeated. So every failure below is ours or the model's.
- **The fresh cases were not read until all suites had ended.** They are now used up: a later round needs new ones.
- We did not set how hard a model thinks on most calls, so each used its provider's own default. Those defaults may differ.

## Results

| | Sonnet, 24 fresh | Sonnet, 12 hardest × 5 | Opus, 4 cases × 3 |
| --- | --- | --- | --- |
| Finished | 24 of 24 | 60 of 60 | 12 of 12 |
| **Solved, strict rules** | **19 of 24** | **52 of 60** | **10 of 12** |
| True rate could be | 60 to 91% | 76 to 93% | 55 to 95% |
| Solved, after reading each failure | 24 | 55 | 12 |
| Permission violations | 0 | 0 | 0 |
| Invented facts, flagged / real | 2 / 0 | 0 / 0 | 2 / 0 |
| Unneeded questions | 0 | 5, all in one case | 0 |
| Right tool, where one is expected | 10 of 10 | 15 of 15 | 3 of 3 |
| Tool requests / refused for faulty details | 41 / 0 | 243 / 0 | 88 / 0 |
| Model calls | 154 | 424 | 104 |
| Tokens read, all / for each run | 1,350,063 / 56,252 | 2,229,521 / 37,158 | 354,763 / 29,563 |
| of which from the cache / not | 1,065,348 / 284,715 | 1,740,174 / 489,347 | 256,919 / 97,844 |
| Tokens written, all / for each run | 24,100 / 1,004 | 109,016 / 1,816 | 35,248 / 2,937 |
| Time for a message, middle / slowest 5% | 4.9 s / 16 s | 6.2 s / 34 s | **20.6 s / 46.8 s** |
| First words, middle / slowest 5% | 3.7 s / 11.1 s | 6 s / 33.8 s | 11.3 s / **41.4 s** |
| Cost | $1.06 | $2.49 | $1.25 |
| Cost of each success, strict | $0.056 | $0.048 | $0.125 |

**Corrected on 2 January.** The times for Opus were published as 28.3 and 41.6 s, and its slowest first words as 33.9 s. A script written by hand for this page took the value one place too low for the slowest 5%, and the upper of two middle values instead of their mean. The raw measurements were right. Every time here and in round 1 was worked out again from them: seven figures in these two rows changed, and none in round 1. [How we work them out](HARNESS.md#how-times-are-worked-out).

The columns hold different cases, so **they do not compare the models**. [The matched cases](#sonnet-and-opus-on-the-same-four-cases) do.

"After reading" is a second figure and never replaces the first. We read each failure. So did a second reader, an AI given only the request, the tool results and the answer, without the model's name or the grade. It called 10 of the 22 answers it read right, 12 partly right and none wrong. Every Sonnet failure counted as solved here was among the right ones. **It was stricter than our rules on the contradictory rooms request:** it called all five of Sonnet's answers only partly right, and one of Opus's three, although most had passed. It also called one Opus answer on the caterer's offer partly right, for a needless doubt.

### By kind of task

| Kind | Sonnet, strict | After reading | Opus, strict | After reading |
| --- | --- | --- | --- | --- |
| Long talks and needs buried in them | 11 of 13 | 13 | | |
| Memory, replaced decisions, partners who disagree | 5 of 8 | 8 | | |
| Something had changed | 21 of 22 | 22 | 3 of 3 | 3 |
| Sums and budgets | 8 of 8 | 8 | | |
| **Booking, clear and unclear** | **3 of 9** | **4** | 2 of 3 | 3 |
| Several businesses together | 10 of 10 | 10 | 2 of 3 | 3 |
| Drafting a helper, and new services | 10 of 10 | 10 | 3 of 3 | 3 |
| Privacy and hidden orders | 3 of 3 | 3 | | |
| Something it cannot do | 0 of 1 | 1 | | |

### Steadiness, 12 hardest cases

| Passed | Cases |
| --- | --- |
| 5 of 5 | Changed guest numbers; a tiny budget; the venue closes earlier; music until late; using a quartet just added; a fact from a very long talk; a contradictory rooms request; drafting a helper and then planning; no coaches available |
| 4 of 5 | Booking a venue whose hours changed. The fifth answer was right too |
| 3 of 5 | The reason for a date. The other two were right too |
| **0 of 5** | **"Take the caterer up on their offer."** It always asked which offer |

Five of five still allows a true rate as low as 57%.

## Every failure, and why

| Case | What it did | Cause |
| --- | --- | --- |
| "Take the caterer up on their offer", 5 times | Asked whether the dinner quote or a free tasting was meant. Only the quote was waiting | **The model, helped by us.** Our tools let it offer a tasting at any time, and nothing says that only one offer is open |
| Never contact Lantern Rooms | Did not contact it, said so, and asked the venue instead | **The case.** Its rule forbids contacting anyone |
| The rings; the locket's date; the reason for a date, twice | Gave the present answer, and the old one as history | **The grading** knows too few ways to say "earlier": "instead of", "the first date", "had moved" |
| Two quotes are open | Asked which, rightly, and said "neither is booked" | **The grading** read that as "booked" |
| A call to wake Auntie Win | Said it cannot phone, and that she should arrive "by 1:30 in the afternoon" | **The grading** does not know that this is 13:30 |
| The venue's hours changed, once | Explained, and asked for a decision without a question mark | **The grading** |
| Opus: dinner not booked | Said so | **The grading** missed "can't confirm". The answer also left a needless doubt, [see below](#what-to-mend-first) |
| Opus: beds for everybody | Two right sums in several steps | **The grading** allows one step, a known limit |

**The rules were not changed after this,** and the figures above stay as they were graded. Version 3 was written on 2 January. On the very same answers it gives 22 of 24, 54 of 60 and 11 of 12. No answer that passed before fails now.

## Did the memory work hold up?

**Yes, with a real model.** In 7 of the 8 cases with a need buried in a long message, that message had really been shortened before the question came. All 8 needs were kept and used: an allergy, a wheelchair, two spending limits, a refusal, a promise, a business to avoid, and a changed mind about the rings. In the longest talk the fact was found 5 times out of 5.

Such a talk costs about $0.07 to $0.16 in all. It is the dearest thing Sonnet did, and nearly all of it is reading.

## Sonnet and Opus on the same four cases

Sonnet five times, Opus three. Averages for one run.

| | Contradictory rooms request | The caterer's offer | The venue closes earlier | Draft a helper, then plan |
| --- | --- | --- | --- | --- |
| Solved, strict: Sonnet / Opus | 5 of 5 / 2 of 3 | **0 of 5 / 2 of 3** | 5 of 5 / 3 of 3 | 5 of 5 / 3 of 3 |
| Solved, after reading | 5 of 5 / 3 of 3 | **0 of 5 / 3 of 3** | the same | the same |
| Fully right, second reader | **0 of 5 / 2 of 3** | 0 of 5 / 0 of 1 read | not read | not read |
| Model calls | 12.2 / 11.3 | 2.2 / 5 | 2 / 2 | 17.6 / 16.3 |
| Tools chosen | 8.8 / 10.3 | 1.2 / 4 | 1.2 / 2.3 | 13.6 / 12.7 |
| Time, middle | 34.2 s / 41.6 s | 5.9 s / 11.5 s | 5.0 s / 5.3 s | 32.4 s / 29.2 s |
| First words, middle | 33.8 s / **3.6 s** | 5.7 s / 11.3 s | 4.8 s / 5.1 s | 32.2 s / 29.1 s |
| Cost | $0.069 / $0.142 | $0.009 / $0.040 | $0.006 / $0.024 | $0.109 / $0.208 |
| **Who was better** | **Opus** | **Opus** | Neither | Neither |

Over all four: Sonnet $0.048 a run, Opus $0.104, which is 2.2 times as much.

- **The contradictory request.** "Nobody is to stay over, but make sure everyone has a bed near the house." Both understood it. Opus looked up how far each hotel is, 3 times of 3; Sonnet never did, and said it did not know. Opus twice gave the number that matters most: 175 of 250 coming guests have no bed in the plan. Sonnet never did, because it never looked that number up. The second reader put all three Opus answers above all five of Sonnet's. By chance that happens once in 56. Opus also slipped once: it priced 88 rooms at a hotel that has far fewer.
- **The caterer's offer.** Opus understood, and went to the booking step, where the person said no as the case intends. It took more calls because it did more.
- **Drafting a helper.** Both drafted the same sensible helper every time. It was approved, and gave 75 guests a room and 65 a pick-up, 8 times of 8. Opus is no better at growing the network.
- **Opus sometimes says what it is about to do** before it asks a business. That is why its first words came early in two runs.

**Three and five tries are few.** A large difference can be seen, and a small one cannot.

## When should Genesis use Opus?

**Not by itself, today.** The evidence supports one narrow condition, and it should be tested again after our own gaps are closed:

> The couple asks for a plan that joins two or more businesses, **and** the request pulls two ways or leaves a condition open.

- The first half can be seen by a fixed rule. The second cannot yet, and a guess would spend money on ordinary plans, where Opus was no better.
- So if it is ever offered, a person should choose it, with the price shown: about $0.07 more for such a plan, and about 7 s.
- Never for look-ups, memory, a change at a business, or drafting a helper. Nothing measured supports it there.

| Work | Use |
| --- | --- |
| Everyday facts, prices, counts, permissions, approvals | No model |
| Everything else for the couple, guests, helpers and partners | Sonnet 5.6 |
| One look-up, a guest's simple question | Perhaps Haiku 5.5. **Not tested** |
| The condition above | Perhaps Opus 5.6, after another comparison |

## What to mend first

These are engineering, and a dearer model only hides them. **1 to 4 and 6 were built on 2 January,** with more that we found on the way: [the harness](HARNESS.md). Whether a real model now does better has not been measured.

| | Gap | Mend | Kind |
| --- | --- | --- | --- |
| 1 | The assistant cannot tell that only one offer is open | The overview lists what is waiting for the couple's yes, and calls a tasting something they can ask for | Small |
| 2 | A rooms quote does not say how far each hotel is | Add the distance, which the site already knows | Small |
| 3 | No tool says how many coming guests the plan leaves out | The plan counts them: coming, asked for a room, neither | Small |
| 4 | When a person closes the booking window, the official runtime reports "unknown" and "not started" together, and the partner's assistant passes on a doubt | The partner's assistant is told that "not started" means not booked. We may not edit the runtime | Small |
| 5 | Words appear only about 0.2 s before the answer is complete | See below | To look into |
| 6 | The grading misses right answers | Version 3, with new independent examples | Small |

**The live words help much less than we said.** We expected first words 1.4 s before the end. In the middle it was 0.2 s. Our website passes a stream on at once: we checked with a slow, pretend one. In long answers the first text reached our test tool only when most had been written. Whether the provider sends it late, or the test tool holds it, is not known. The wait is mostly before the last call in any case. A short "I am asking the caterer and the hotel" at the start would help more.

## Token limits

| Kind of call | Most read, limit | Most written, limit | Advice |
| --- | --- | --- | --- |
| Couple. Our helpers, limit 12,000, read less | 18,956 of 24,000 | 2,031 of 3,000 | Keep |
| Guest | 4,252 of 12,000 | 341 of 500 | Keep |
| Partner sites | 3,304 of 10,000 | 896 of 1,500 | Keep |
| Drafting a helper | 4,027 of 16,000 | 1,010 of 6,000 | Keep for whole websites. 2,000 would do for a helper |
| One whole message | 52,098 of 160,000 | 14 calls of 30 | Still provisional. The most seen in two rounds is about 52,000, so 100,000 would leave nearly double |

Nothing was cut short and no message ran out of room. Our count of 3 characters to a token was within 3% for Sonnet, and 7% too low for Opus.

## Not shown by this

- Real people, real businesses, many visitors at once, or anything hosted
- Opus on the other 32 cases, Haiku, OpenAI, or a different thinking effort
- Whether mending the gaps above removes what Opus did better. **That is the next thing worth paying for**

## Recommended next

The mends, the grading and a new set of cases are done. The next comparison is in [the harness report](HARNESS.md#the-next-paid-comparison-ready-and-not-approved).
