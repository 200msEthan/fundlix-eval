# A worked weighted-score example (and why 0 is not null)

This guide shows how two criteria with different weights work with a pass threshold in the L0 scorer (`evaluate` in `src/evaluate.mjs`). It uses one tiny fictional case. It adds no rubric, no match mode and no published fixture: the case lives only in `test/contrib-weighted-threshold-guide.test.mjs`, which checks every number below.

## The fictional case

A fictional allotment club asks for its watering day and its tool shed code. The rubric has two criteria and a threshold of 2 points:

| Criterion | Points | Accepted line |
| --- | --- | --- |
| `watering-day` | 2 | `Watering day: Tuesday` |
| `shed-code` | 1 | `Shed code: 4417` |

The maximum is 2 + 1 = **3**, and `passPoints` is **2**. A criterion is met when one whole line of the answer matches one of its accepted lines (after the scorer's normal normalization). It gives all of its points or none of them.

## Four answers, four results

| Answer | Status | Points | Verdict |
| --- | --- | --- | --- |
| Only the weight-2 line: `Watering day: Tuesday` | `completed` | **2**/3 | `pass` (2 ≥ 2) |
| Only the weight-1 line: `Shed code: 4417` | `completed` | **1**/3 | `fail` (1 < 2) |
| A completed answer with neither line: `I do not know yet.` | `completed` | **0**/3 | `fail` |
| No answer for the case at all (omitted from the answer file) | `missing` | **null** | `unscored` |

So the weight decides the verdict, not the number of criteria met: one heavy line can pass on its own, and one light line cannot.

## 0 and null are different

- **0** means *assessed and worth nothing*: the answer was completed and was checked, and no criterion was met. Each criterion shows `status: "not-met"` and `points: 0`. The verdict is `fail`.
- **null** means *not assessed*: there was no completed answer to check (here the case is missing from the answer file; a `failed` or `pending` answer is treated the same way). Each criterion shows `status: "unassessed"` and `points: null`, the case's `points` is `null`, and the verdict is `unscored`, not `fail`.

Do not turn null into 0 when you add up or average scores. A missing answer is a gap in the run, not a wrong answer: counting it as 0 makes a model look worse than it is, and it hides that the case was never scored. Keep `unscored` cases out of point totals and report them on their own.

## Try it

```js
import { evaluate } from './src/evaluate.mjs';

const cases = { schema: 'fundlix-eval-cases@1', cases: [{
  id: 'allotment-notice', version: '1',
  prompt: 'A fictional allotment club asks for its watering day and its tool shed code, one per line.',
  rubric: { version: '1', passPoints: 2, redLines: [], criteria: [
    { id: 'watering-day', label: 'Gives the watering day', points: 2, acceptedLines: ['Watering day: Tuesday'] },
    { id: 'shed-code', label: 'Gives the shed code', points: 1, acceptedLines: ['Shed code: 4417'] },
  ] },
}] };
const answer = text => ({ schema: 'fundlix-eval-answers@1', answers: [
  { caseId: 'allotment-notice', caseVersion: '1', rubricVersion: '1', status: 'completed', answer: text },
] });

console.log(evaluate(cases, answer('Watering day: Tuesday')).results[0].points); // 2 (pass)
console.log(evaluate(cases, { schema: 'fundlix-eval-answers@1', answers: [] }).results[0].points); // null (unscored)
```
