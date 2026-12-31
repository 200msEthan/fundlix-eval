# Preview the scoring modes of a casebook

See how each case will be scored before you send any question to a respondent. The preview is offline and only reads the casebook: no model, no API key, no network.

派发题目之前，先查看每道题会怎样评分。脚本离线运行，只读取题库，不调用模型，也不需要密钥。

From the repository root:

```sh
node examples/scoring-mode-preview/preview.mjs
```

This uses the four invented cases in [`cases.json`](cases.json). To preview your own casebook, add its path to the command.

| Case | `declaredMode` | `effectiveMode` | `ruleScore` | `semanticReview` | `redLines` |
| --- | --- | --- | --- | --- | --- |
| `kite-count` | `null` | `offline` | yes | no | no |
| `lamp-hours` | `offline` | `offline` | yes | no | yes |
| `pond-story` | `llm` | `llm` | **no** | yes | yes |
| `bakery-note` | `both` | `both` | yes | yes | no |

- `declaredMode` is `null` when the rubric has no `review` declaration, as in older casebooks. The evaluator treats such a case as `offline`.
- `ruleScore` is true when the rubric has point criteria. Only an `llm` case can leave them out. Its report then has no points, and its verdict stays `unscored` unless a red line blocks it.
- `semanticReview` is true for `llm` and `both`: a completed answer also needs a separate review of its meaning.
- `redLines` is true when the rubric has red lines. They are checked in every mode, also without a rule score.
- `summary` has the number of cases for each effective mode, without a declaration, and without a rule score.

The casebook is checked with the evaluator's own validation. An invalid one, for example with an unknown mode, prints the error and exits with code 2. The file is read as strictly as by the formal CLI: a repeated JSON key or a file above 2 MiB is refused too.

The output has case IDs, but no prompts, accepted lines, red-line phrases or review criteria. It describes what the casebook declares. It is not a score or a review result, and it does not replace the review that is needed after the answers arrive.
