# Fundlix Eval

A small, offline tool for checking saved answers against explicit rubrics. It does not call a model, fetch data, or require a database. All example inputs and answers are fictional. [中文](README.zh-CN.md)

## Run it

Node.js 22+:

```sh
npm run demo
npm test
```

No install step. The demo writes `demo-output/result.json` and `demo-output/result.md`. Run your own files with `node src/cli.mjs cases.json answers.json output-directory`. Report files in the selected output directory are replaced on each successful run.

## What the result means

- [Casebook](examples/cases.json): give each case and rubric a version, list weighted criteria, and set a passing score. A criterion matches one of its accepted **whole lines** after Unicode, whitespace and case normalization.
- [Answers](examples/answers.json): bind every supplied answer to the exact case and rubric versions. Use `completed`, `pending` or `failed`; a case with no entry is `missing`. Only completed answers earn points. Unscored points are null in JSON, not zero.
- A forbidden phrase is checked independently. It blocks a completed answer even when the point threshold is met. The report shows the matched rule; it does not reproduce the full answer.

The examples deliberately use short, structured answers. Literal rules cannot judge paraphrases, conflicting claims, negation, or evidence quality. Use these checks for regression tests, not as a substitute for review or investment advice.

## Score an existing Fundlix answer

Choose a synthetic question from the casebook and ask it in the Fundlix CLI. When that run has completed, use its published answer in a new answer-set JSON file matching the example. Then score the saved answer without running Fundlix or any model again:

```sh
node src/cli.mjs examples/cases.json my-fundlix-answers.json fundlix-results
```

Only use answers that you are allowed to copy. Keep private answers and results out of the repository.

[MIT](LICENSE)
