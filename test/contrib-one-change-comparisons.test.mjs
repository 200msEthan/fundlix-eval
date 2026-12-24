import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { freezeSelection } from '../src/frozen-selection.mjs';
import { planMatrix } from '../src/comparison-matrix.mjs';

const guide = readFileSync(new URL('../docs/starter/one-change-comparisons.md', import.meta.url), 'utf8');
const book = {
  schema: 'fundlix-eval-cases@1',
  cases: [{
    id: 'synthetic-comparison',
    version: '1',
    prompt: 'A fictional case used only to demonstrate a comparison plan.',
    rubric: {
      version: '1',
      passPoints: 1,
      criteria: [{ id: 'example-answer', label: 'Gives the example answer', points: 1, acceptedLines: ['Example answer'] }],
      redLines: [],
    },
  }],
};
const selection = freezeSelection(book, {
  schema: 'fundlix-eval-strata@1',
  strata: [{ id: 'example', count: 1, candidates: ['synthetic-comparison'] }],
}, 'one-change-example');
const config = {
  schema: 'fundlix-eval-matrix-config@1',
  candidates: [
    { id: 'agent-a-model-x', agent: 'agent-a', model: 'fixture/model-x-v1' },
    { id: 'agent-a-model-y', agent: 'agent-a', model: 'fixture/model-y-v1' },
    { id: 'agent-b-model-y', agent: 'agent-b', model: 'fixture/model-y-v1' },
  ],
};

test('one-change matrix plans separate model and agent comparisons and exclude a two-factor change', () => {
  const plan = planMatrix(book, selection, config);

  assert.equal(plan.state, 'planned-only');
  assert.deepEqual(plan.comparisons, [
    { left: 'agent-a-model-x', right: 'agent-a-model-y', factor: 'model' },
    { left: 'agent-a-model-y', right: 'agent-b-model-y', factor: 'agent' },
  ]);
  assert.deepEqual(plan.excluded, [{
    left: 'agent-a-model-x',
    right: 'agent-b-model-y',
    reason: 'agent-and-model-both-differ',
  }]);
  assert.deepEqual(plan.caseIds, ['synthetic-comparison']);
  assert.equal(plan.plannedResultSlots, 3);
});

test('the guide explains frozen selection, attribution, and plan-only status', () => {
  const prose = guide.replace(/\s+/g, ' ');
  for (const statement of [
    'A frozen selection fixes the selected cases',
    'the agent and model changed together',
    'It is a matrix plan, not an evaluation result.',
    'Neither model ran.',
    'Agent A | Model X',
    'Agent A | Model Y',
    'Agent B | Model Y',
    'agent-and-model-both-differ',
  ]) assert.ok(prose.includes(statement), statement);
});
