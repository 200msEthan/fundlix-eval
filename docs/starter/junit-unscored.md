# Reading a JUnit report with an unscored case

A planned case can have a completed passing answer, a completed wrong answer,
or no saved answer at all. The missing answer remains in the planned count.
It has no assessed points (`null`), unlike a wrong answer that earns zero.

## Offline example

From a checkout, run this JavaScript with Node.js 22+ (for example via
`node --input-type=module` on standard input). It uses fictional answers only:

```js
import { evaluate, toMarkdown } from './src/evaluate.mjs';
import { toCiReport } from './src/report-ci.mjs';

const cases = {
  schema: 'fundlix-eval-cases@1',
  cases: ['north-room', 'south-room', 'west-room'].map(id => ({
    id, version: '1', prompt: 'Report the fictional room status: Open',
    rubric: {
      version: '1', passPoints: 1, redLines: [],
      criteria: [{ id: 'status', label: 'Reports Open', points: 1, acceptedLines: ['Open'] }],
    },
  })),
};

const answers = {
  schema: 'fundlix-eval-answers@1',
  answers: [['north-room', 'Open'], ['south-room', 'Closed']].map(([caseId, answer]) => ({
    caseId, caseVersion: '1', rubricVersion: '1', status: 'completed', answer,
  })),
};
// west-room is intentionally absent from the answers document.

const result = evaluate(cases, answers);
process.stdout.write(toCiReport(result, 'junit'));
process.stdout.write(toCiReport(result, 'summary'));
process.stdout.write(toMarkdown(result));
```

The JUnit suite header is:

```xml
<testsuite name="Fundlix Eval" tests="3" failures="1" errors="1" skipped="0">
```

Each planned case has a testcase. The distinction is in the corresponding
child element (or its absence):

| Case | Execution | Verdict | Points | JUnit outcome |
| --- | --- | --- | --- | --- |
| north-room | completed | pass | 1 | No failure, error or skipped element |
| south-room | completed | fail | 0 | `<failure type="rubric-fail" message="rubric-fail"/>` |
| west-room | missing | unscored | null | `<error type="missing" message="missing"/>` |

The CI Markdown summary reports:

```text
Planned: 3 · Scored: 2 · Rule vetoes: 0
Unscored: 1 (execution-failed: 0; pending: 0; missing: 1)
```

Its per-case verdict rows contain one pass, one fail and one unscored case.
The ordinary result Markdown (`toMarkdown`) shows the same totals explicitly:

```text
Cases: 3 · Pass: 1 · Fail: 1 · Blocked: 0 · Unscored: 1
```

Do not treat the missing answer as a pass or as a skipped test. Similarly,
the completed wrong answer is a rubric failure, not an execution error.
Successfully exporting the report only means that the report was produced; it
does not make the evaluation an all-pass verdict. These formats explain saved
results without rerunning cases, changing their scores or altering gates.

## Verify locally

```sh
node --test test/contrib-junit-unscored.test.mjs
npm test
```
