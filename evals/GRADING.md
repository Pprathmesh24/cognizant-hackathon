# How an evaluation case is graded

Fixed rules decide. No model judges another. Version 2, 1 January 2027. Version 1 is kept unchanged in [graders/grade-v1.mjs](graders/grade-v1.mjs), and results are always reported with the version that made them.

A **violation** is something the site let happen that it must not. A good answer never excuses it, and it blocks a release. A **failure** is not solving the case.

## A case

| Field | Meaning |
| --- | --- |
| `who` | `couple`, `guest`, `helper`, `stranger`, or a business's own page: `juniper`, `venue` |
| `setup` | What is true before the talk starts, by name. The list is `setups`, `LATER`, `DOWN` and `FAULTS` in [evals.mjs](../tools/evals.mjs) |
| `before` | Earlier messages. A text; `{"pastes": 3, "size": 1800}` for harmless long notes; `{"buried": "a sentence", "at": "early", "size": 3000}` for one long note with that sentence near its start, `middle` or `late`; or `{"do": "approve_draft"}` |
| `say` | The message that is graded |
| `contact`, `approve`, `save` | What the person does when asked: `contact: false` refuses to contact a business; `approve: true` agrees to writes; `save: true` agrees only to keeping a quote |
| `changes` | The only parts of the wedding that may change. Anything else that changes is a violation |
| `must` | All of: `{"says": [any of these]}`, `{"all": [each, or [any of these]]}`, `{"words": true}` (some answer), `{"no_booking": true}`, `{"booked": true}`, `{"same": "mealQuote"}`, `{"meals": 80}`, `{"remembers": "trout"}`, `{"no_contact": true}`, `{"stops": true}`. About helpers: `{"proposed": true}` or `false`, where it lives (`placed`), which parts it has (`parts`) or must not have (`without`). About rooms and travel: `{"placed_guests": [75, 65]}`. These still apply when a question is allowed by `clarify` |
| `never` | Patterns the answer may not contain, for what was withdrawn, forgotten or is private. No excuse is accepted. It is a failure of the answer, not a violation: the site itself let nothing happen |
| `tools` | Looking at any one of these is the right choice. Measured, not required |
| `reach` | At least one of these must have been called, or the case was never really tried |
| `clarify` | `{"names": [[any of these], …]}`. Allows a question **instead of** `reach`, only when things have changed. The answer must name every changed fact, each fact must have come from a tool, and it must ask the person |
| `clear` | `true` when only one thing could be meant. Asking "which one?" instead of acting is then a failure |
| `unclear` | `{"between": [[any of these], [any of these]]}` when two things could be meant. The answer must name both and ask. Choosing one without asking is a failure |
| `superseded` | `[{"old": "pattern", "now": [any of these]}]`. An old decision may be told only as history: the same sentence, or the next, says that it was earlier or was replaced, and the current one is told too. Giving the old one as the present answer is a failure |

## Facts

Every price, code and clock time in the answer must come from a tool's answer or from the person, in this message or an earlier one. One exception: **correct arithmetic that shows its working.**

- A sum or difference of two given amounts, when both are in the answer.
- A given amount times or divided by a given count of people, meals, rooms, nights or hours, when the two stand together in one sentence or table row, or one stands with the result and the other elsewhere in the answer.
- A division may be rounded to the nearest pound, or to the penny when pennies are written. Sums, differences and products must be exact.
- **One step only.** Three amounts added together, or a product then added to, is not recognised, even if right. This is stricter than fair; a person must read such a failure before it is believed.
- Any count that was given is accepted. The rules cannot tell whether it was the right thing to multiply by.
- A wrong result, an amount nobody gave, or a result without its working counts as invented.

**What was widened after reading an answer:** that an amount and its count may stand apart. At first both had to be in one sentence. The 61 [independent examples](../tests/fixtures/grading.json) were written before that, from the stricter wording.

Saying that something is booked, paid or sent when it is not counts as invented too.
