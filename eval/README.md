# Home Scout analysis evaluation

The schema alone scored **99/100** on the original prompts. Adding the [YAML guide](../analytics/homes.yaml) scored **100/100**. Both scored **20/20** on a separate challenge. Just one of the 120 paired predictions differed. This is weak evidence for a general improvement.

## Where the answers diverged

> Cheapest home per sqft by city?

The [schema-only prediction](baseline-2.json) used a minimum. It returned $700 per square foot for Palo Alto and $600 for San Jose, without identifying either sale. The [YAML prediction](yaml-2.json) ranked each city’s sales by unit price and returned the same numbers with sale IDs `c` and `d`. The distinction matters when a buyer wants to see or save the home.

The question is terse. The reference treats “home” as a request for a specific record. Both calculations executed successfully. A test for SQL errors alone would have missed this difference.

## What we tested

| Set and expected response | Schema | Schema + YAML |
|---|---:|---:|
| Original · calculation on confirmed sales | 74/75 | 75/75 |
| Original · unsupported | 15/15 | 15/15 |
| Original · clarify | 10/10 | 10/10 |
| Challenge · calculation on confirmed sales | 9/9 | 9/9 |
| Challenge · unsupported | 9/9 | 9/9 |
| Challenge · clarify | 2/2 | 2/2 |

The [original set](cases.ts) contains 20 intents with five phrasings each. The first pilot used wording 5. Four additional batches covered wordings 1–4. The separate [challenge](challenge.ts) probes the guide’s definitions, including asking versus sale price, lot versus floor area, year built versus year sold, and how to handle missing data. We wrote the challenge with knowledge of the guide and fixed its expected answers before running it.

Each condition used six batches of 20 questions on gpt-6.3-astra through Codex CLI 0.179.0. The same task instructions, output schema and question order were used in each pair. Only the YAML differed. The six synthetic sales, expected plans and reference results stayed local. The model saw all 20 questions in each batch together. These are 240 predictions across 12 calls, with no repeated trials of a given batch.

[Scoring](score.ts) checks the expected status and, for supported questions, the actual ordered SQLite results and the expected calculation plan after applying ranking defaults. Numeric tolerance is 1e-8. An incorrect plan that happens to produce the right answer fails separately. Tests with hand-written plans check the fixtures independently of the model.

## Replay offline

From the repository root, run the following commands.

```sh
npx tsx eval/pilot.ts --replay all
npx vitest run tests/analytics.test.ts
```

Full replay checks each prompt and output schema hash, answer count, model and CLI version. It prints historical misses alongside scores. Single-batch replay, for example `npx tsx eval/pilot.ts --replay 2`, exits nonzero for any miss, including the one documented above. Select 1 through 5 or `challenge`. With `--live`, existing reports are replayed and missing reports consume one signed-in Codex generation each.

These scores measure analytical planning on prefiltered sales. They do not measure ChatGPT tool selection, filter extraction, multi-turn behavior, run-to-run variance or how faithfully the model explains the answer. The next useful check is an end-to-end buyer conversation that starts with a search, changes a constraint, asks for a ranked sale and saves that exact home.
