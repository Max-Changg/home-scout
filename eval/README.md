# Home Scout analysis pilot

The same 20 synthetic prompts scored **20/20 with the plan schema alone and 20/20 with the added [YAML](../analytics/homes.yaml)**. The plans and statuses were identical. This pilot found no accuracy gain from YAML.

Each condition used one batch on gpt-6.3-astra through Codex CLI 0.179.0. The fifth wording of each [case](cases.ts) was reserved for this run. The other 80 phrasings have no model scores. Only questions, task instructions, the output schema and optionally the YAML went into the prompt. Candidate sales, expected plans and results stayed local.

| Check | Schema | Schema + YAML |
| --- | ---: | ---: |
| Calculation, grouping and order on six synthetic sales | 15/15 | 15/15 |
| Unsupported, including a write request | 3/3 | 3/3 |
| Needs clarification | 2/2 | 2/2 |

Run from the repository root to replay the recorded predictions offline and exercise guardrails.

```sh
npx tsx eval/pilot.ts --replay
npx vitest run tests/analytics.test.ts
```

Replay checks a SHA-256 digest of the exact prompt and output schema in each report. [Scoring](score.ts) requires the correct status and, for supported requests, the expected ordered rows and plan after applying ranking defaults. Numeric tolerance is 1e-8. A different calculation that happens to return the right rows fails separately. Tests with hand-written plans verify the engine independently of the model.

To evaluate another wording, `npx tsx eval/pilot.ts --live 1` uses the signed-in Codex CLI and consumes model allowance. Choose 1 through 5. Each missing report causes one generation. Existing reports are replayed. Keep fresh comparisons on the same model and CLI version.

These cases measure planning over a prefiltered set. They do not measure filter extraction, ChatGPT tool selection, multi-turn behavior or how the model explains the result. The paired batches share a small set of intents and give no estimate of run-to-run variation.
