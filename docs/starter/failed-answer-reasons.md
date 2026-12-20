# Safe failure reasons for saved answers

When a case fails to produce an answer, `@fundlix/eval` treats the two execution
paths differently:

| Path | What happens to the failure text |
| --- | --- |
| `runEvaluation(cases, callback)` | Caught exceptions are replaced with the fixed generic reason `"Answer callback failed"`. The raw exception message is not written to `answers` or `report`. |
| Offline CLI (`evaluate CASES.json ANSWERS.json OUTPUT_DIR`) | A saved answer's `reason` string is copied verbatim into `result.json` (`executionFailure`) and Markdown-escaped into `result.md` (`Execution failure: ...`). It is **not** automatically redacted. |

Because offline scoring retains `reason` as supplied, an adapter that exports
saved answers must replace raw exceptions, stack traces, or process logs with a
short public label (for example, `"Local source unavailable"`) **before**
writing `ANSWERS.json`.

## Example

```js
import { runEvaluation } from '@fundlix/eval/core';

const { answers, report } = await runEvaluation(cases, async () => {
  throw new Error('FictionalLocalDetail');
});
// answers.answers[0].reason === 'Answer callback failed'
// report.results[0].executionFailure === 'Answer callback failed'
// report.results[0].status === 'failed'
// report.results[0].verdict === 'unscored'
// report.results[0].points === null
```

For offline saved answers, write a safe public reason instead of raw error output:

```json
{
  "schema": "fundlix-eval-answers@1",
  "answers": [
    {
      "caseId": "lantern-envelope",
      "caseVersion": "1",
      "rubricVersion": "1",
      "status": "failed",
      "reason": "Local source unavailable"
    }
  ]
}
```

## Verify locally

```sh
node --test test/contrib-failed-answer-reasons.test.mjs
npm test
```
