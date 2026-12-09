# Generation cost & speed (measured 2026-12-09)

Local runs against the real OpenAI API, C1 unless noted. "Per validated" = all
attempts' cost divided by the accepted items (rejections are paid for too).

## Reviewer reasoning effort (same 24 stored reading/writing items)

| effort | cost / review | median time | max time | agreement with stored verdicts |
|---|---|---|---|---|
| high (old) | $0.0121 | 19 s | 59 s | 19/24 |
| **medium (new, scored tasks)** | **$0.0070** | **12 s** | 27 s | 18/24 |
| low (new, writing prompts only) | $0.0049 | 5 s | 9 s | 18/24, but accepted 2 MCQ/CTW items "high" rejected |

High vs medium differed on 3 of 24 items, in both directions — the same
spread as high vs the stored verdicts (run-to-run noise).

## Pipeline, 6 task types × 2 (read_daily_life, complete_the_words, build_a_sentence, write_email, listen_choose_response, listen_conversation)

| setup | accepted | per validated | median / max time per attempt |
|---|---|---|---|
| old: generator medium, reviewer high, flex tier | 9/12 | $0.038 | 35 s / 129 s |
| **new: reviewer medium (low for writing prompts), default tier on demand** | 10/12 | **$0.031** | **24 s / 97 s** |
| new + generator low | 9/12 | $0.032 | 34 s / 87 s — more rejections, not adopted |

The flex tier halves the generator's price but queues requests; it is kept
for bank fills (nobody waits) and skipped for on-demand/targeted items.

## Complete the Words: format fix

The generator used to choose 10 "target" words with 2–3-letter prefixes. ETS
defines the task as a C-test: after an intact first sentence, the second half
of every second word is removed. The reviewer knew this and rejected most
items for the format. Now the generator writes only the paragraph and the app
applies the rule (`cTestCuts`), so the format is exact; the reviewer's other
valid fills are stored as accepted alternatives instead of causing rejections,
and its notes become the explanation. A deterministic check catches a cut
word that is given away elsewhere in the text before any review is paid.

| | accepted | per validated | median time |
|---|---|---|---|
| before (this session's runs) | 1/4 | ≈ $0.14 | 96 s |
| **after (B2 + C1)** | **7/8** | **$0.023** | **22 s** |

## Listening audio

Clips are recorded 4 at a time instead of one after another
(announcement: 3.6 s for all clips).

## Still expensive

Academic talks (~$0.07–0.10 and ~2 min per attempt; 1 in 4 accepted in
these runs). Time per step: generate ≈ 38 s, review ≈ 18 s, repair ≈ 45 s,
second review ≈ 15 s. Rejections are mostly one weak question
(distractor or a stem that gives the answer away).
