# Real Agent, external judge, independent human review

This advisory tool compares captured judgments on one frozen answer and source set. It does not execute Fundlix, call a model, choose a human winner, approve a release, verify a provider receipt, or change the L0 scorer. All four [example files](../examples/advisory-pilot/) are fictional, including the simulated judge and reviewer decisions.

## Try the reconciliation

From the repository root, with Node 22+:

```sh
node advisory/judge-reconcile.mjs bind \
  examples/advisory-pilot/plan.json examples/advisory-pilot/originals.json
node advisory/judge-reconcile.mjs compare \
  examples/advisory-pilot/plan.json examples/advisory-pilot/originals.json \
  examples/advisory-pilot/judgments.json examples/advisory-pilot/reviews.json
node --test test/judge-reconcile.test.mjs
```

The sample deliberately has four planned cases: one agreement, one disagreement, one judge-only case awaiting human review, and one case without an original answer. It is not a model run. The disagreement row includes both reasons and requests an independent second review for high risk and disagreement.

## Operator handoff for a live pilot

1. **Freeze the task list before execution.** In the original Fundlix manifest record case/rubric versions, Run IDs, and exact prompt digests. Start with 10 distinct questions and one primary criterion per question: 4 source/evidence questions, 3 numerical or period/unit questions, and 3 conflict or justified-abstention questions. Mark high-risk items in advance. Keep these separate from judge prompt development and the later #4/#5 comparisons.
2. **Run Fundlix through its authorized route.** Save the original answer and approved, redistributable evidence for the declared source slice. Record attempts with no answer too. In a private directory assemble the four files below; retain the original Fundlix manifest outside this tool. Use `operator-capture` only for genuine captures. This tool does not fetch sources, submit test questions, or ask for a key.
3. **Bind input before showing it to the judge or reviewer.** Place case ID, version, criterion, Run ID, risk and exact UTF-8 SHA-256 of original answer and each source snippet in `plan.json`. Include the immutable Judge model revision plus the exact prompt and rubric digests. A missing original uses both null answer and null digest. Run `bind`; record the printed plan SHA-256 in both decision files. Do not trim or normalize the UTF-8 strings before hashing; changing anything in the plan means previous decisions cannot be attached without an explicit new comparison.
4. **Capture the external model judgment.** Send only explicitly authorized, fictional or openly redistributable originals to the approved model route. Provide a prewritten rubric; require one of the four verdicts and a bounded reason, not chain of thought. Save its original structured response with the operator. Deliberately omit entries with no valid model verdict; keep evidence/request IDs when observed and use `providerRequestId: null` when absent. Never claim an inference or usage merely because the importer accepted a field.
5. **Have humans read the same originals without seeing the model decision.** A first reviewer independently annotates all ten cases that have an original, including cases the judge missed. A second reviewer independently reads every high-risk case and every disagreement, plus at least two other items preselected before model judging. Record both human decisions, the arbitration rationale if needed, and any remaining uncertainty in private notes; do not overwrite the first review or captured model response. The importer surfaces the second-review queue but does not assign reviewers or perform adjudication. If the sample is smaller than planned, report the gap, not a pass or failure.
6. **Use the disagreements to choose regression work.** Keep every planned row. Report counts for attempted, judged, human-reviewed, both reviewed, unresolved, and high-risk disagreements; label the pilot descriptive. No automatic retries, no automatic release veto, no benchmark or calibration claim from ten cases. Use a sealed holdout before trusting a judge as more than advisory.

## File map and status meanings

| Local file | Required shape |
| --- | --- |
| `plan.json` | `fundlix-eval-advisory-plan@1`; `sourceType`; `judge` with `modelRevision`, `promptSha256`, `rubricSha256`; and `items` with `itemId`, `caseId`, `caseVersion`, `criterionId`, `runId`, `risk` (`standard` or `high`), `answerSha256` (nullable), and `sources` entries `{sourceId, sha256}`. |
| `originals.json` | `fundlix-eval-advisory-originals@1`; same `sourceType`; exactly the planned `items`, with `itemId`, `answer` (exact string or null), and `sources` entries `{sourceId, text}`. The file is private for captured materials. |
| `judgments.json` | `fundlix-eval-advisory-judgments@1`; same `sourceType` and exact file `planSha256`; `items` with `itemId`, `verdict`, `reason`, `evidenceIds`, and nullable `providerRequestId`. Synthetic rows have null request IDs. |
| `reviews.json` | `fundlix-eval-advisory-reviews@1`; same `sourceType` and exact file `planSha256`; `items` with `itemId`, `verdict`, `reason`, `evidenceIds`, and a stable pseudonymous `reviewerId` instead of a provider ID. |

- Verdicts: `supported`, `contradicted`, `unsupported`, `indeterminate`. These describe the frozen criterion; they are not global answer quality scores. Evidence IDs refer only to that row's frozen source snippets.
- An item can be `agree` or `disagree` only when both decisions exist. `awaiting-human`, `human-only`, `not-assessed`, and `no-original` are separate states and never become a scored zero.
- The command writes a **private working report** to stdout with separately retained model and human reasons. It does not copy original answer text or source snippets. Reasons, reviewer IDs, and request IDs remain potentially private; do not publish this report unredacted. Protect the directory before redirecting output to a new file. Publish only explicitly approved aggregates.
- Input digests are consistency checks, not proof of signer, model invocation or reviewer identity. Count provider requests and spend only from separate approved provider/usage evidence. The original case/question ledger and the comparison matrix stay unchanged.
