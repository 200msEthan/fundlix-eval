# Comparing agents or models one change at a time

A useful comparison changes one factor at a time. Hold the frozen case selection
and rubric constant, then compare candidates that differ in only their agent or
their model.

The small example below uses fictional labels and a synthetic case:

| Candidate | Agent | Model |
| --- | --- | --- |
| `agent-a-model-x` | Agent A | Model X |
| `agent-a-model-y` | Agent A | Model Y |
| `agent-b-model-y` | Agent B | Model Y |

`planMatrix` identifies the first two as a **model comparison**: Agent A is
shared, and only the model changes. It identifies the second and third as an
**agent comparison**: Model Y is shared, and only the agent changes.

The first and third candidates change both agent and model. Their comparison is
excluded with reason `agent-and-model-both-differ`. If an outcome differed, this
pair could not attribute the difference to either factor: the agent and model
changed together.

## Keep the selection frozen

A frozen selection fixes the selected cases from a casebook and selection plan,
including the casebook identity and rubric version. Every candidate in the
matrix plan uses those same cases. This keeps the comparison denominator
consistent; changing the cases between candidates would introduce another
source of difference.

## A plan is not a result

`planMatrix` verifies the frozen selection and describes eligible comparisons,
excluded pairs, and planned answer slots. It does not contain evaluated
answers, scores, or measured outcomes. **It is a matrix plan, not an evaluation
result. Neither model ran.** A plan alone cannot show which candidate performed
better.

## Verify locally

```sh
node --test test/contrib-one-change-comparisons.test.mjs
npm test
```
