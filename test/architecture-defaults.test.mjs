import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest, hash, hex, plan, suite, suiteSha256 } from '../pilot/freeze.mjs';

for (const [file, model] of [
  ['astra-stopped', 'gpt-6.3-astra'],
  ['terra', 'gpt-6.1-terra']
]) {
  test(
    file + ' binds 30 planned pairs, separates intermediate work and counts missing outcomes',
    () => {
      const raw = readFileSync(
        new URL('../pilot/results/' + file + '.json', import.meta.url),
        'utf8'
      );
      const d = JSON.parse(raw);
      assert.doesNotMatch(
        raw,
        /"(?:runId|answer|trace|requestId|original|apiKey|prompt|text)"\s*:|sk-proj-|\/Users\//i
      );
      assert.equal(d.schema, 'fundlix-architecture-defaults@1');
      assert.equal(d.controls.model, model);
      assert.equal(d.controls.suiteSha256, suiteSha256);
      assert.equal(d.controls.runtime, 'project defaults');
      assert.equal(d.matrix.plannedResultSlots, 60);
      assert.equal(d.matrix.selectionSha256, digest(suite.selection));
      assert.ok(hex(d.bindingsSha256) && hex(d.preflightSha256));
      const { left, right, pair, byGroup } = d.report;
      assert.equal(d.report.axis, 'agent');
      assert.equal(d.report.unverifiedControls, true);
      for (const [i, arm] of [left, right].entries()) {
        const { agent, id, model: route } = d.matrix.candidates[i];
        assert.equal(agent, i ? 'team' : 'single');
        assert.equal(route, 'openai/' + model);
        const candidate = {
          id,
          agent,
          model: route,
          sourceType: 'operator-capture',
          configSha256: digest(d.controls)
        };
        assert.equal(arm.planSha256, digest(plan(candidate)));
        assert.equal(arm.observed.modelRevisionSha256, hash(model));
        assert.equal(arm.observed.decodingSha256, null);
        assert.deepEqual(
          arm.rows.map((r) => r.caseId),
          suite.book.cases.map((c) => c.id)
        );
        const { summary: s, rows } = arm;
        const count = (f) => rows.filter(f).length;
        assert.equal(s.planned, 30);
        assert.equal(
          s.passed,
          count((r) => r.verdict === 'pass')
        );
        assert.equal(s.accuracy, s.passed / 30);
        for (const state of ['completed', 'missing', 'failed', 'timeout'])
          assert.equal(
            s[state],
            count((r) => r.status === state)
          );
        assert.equal(s.attempted, 30 - s.missing);
        assert.equal(
          s.abstentionRate,
          s.completed ? count((r) => r.abstained) / s.completed : null
        );
        assert.equal(s.costMicrosUsd.total, null);
        const times = rows
          .map((r) => r.latencyMs)
          .filter(Number.isInteger)
          .sort((a, b) => a - b);
        const at = (q) => times[Math.ceil(q * times.length) - 1] ?? null;
        assert.deepEqual(s.latencyMs, { observed: times.length, p50: at(0.5), p95: at(0.95) });
        rows.forEach((r, j) => {
          assert.equal(
            r.verdict,
            r.status !== 'completed'
              ? 'unscored'
              : r.value && r.basis && r.references
                ? 'pass'
                : 'fail'
          );
          assert.equal(!!d.usage[agent][j], r.status === 'completed');
          if (i && r.status === 'completed') assert.ok(d.usage.analyst[j]);
        });
      }
      assert.equal(d.verifiedOriginals, Object.values(d.usage).flat().filter(Boolean).length);
      assert.equal(d.forwarded, d.usage.analyst.filter(Boolean).length);
      assert.equal(d.workMarkers, left.summary.attempted + right.summary.attempted + d.forwarded);
      const tally = {};
      for (const [i, x] of left.rows.entries()) {
        const y = right.rows[i];
        const t = (tally[x.group] ??= { leftWins: 0, rightWins: 0, ties: 0, unpaired: 0 });
        if ([x, y].some((r) => r.verdict === 'unscored')) t.unpaired++;
        else if (x.verdict === y.verdict) t.ties++;
        else if (x.verdict === 'pass') t.leftWins++;
        else t.rightWins++;
      }
      assert.deepEqual(tally, byGroup);
      assert.equal(
        pair.scoredOnBoth,
        30 - Object.values(tally).reduce((n, t) => n + t.unpaired, 0)
      );
      if (file === 'astra-stopped') {
        assert.equal(d.stopped, 'operator-cost');
        assert.equal(d.workMarkers, 27);
        assert.equal(pair.scoredOnBoth, 8);
        assert.equal(left.summary.missing, 21);
        assert.equal(right.summary.missing, 20);
        assert.equal(right.summary.failed, 2);
      } else {
        assert.equal(d.stopped, undefined);
        assert.equal(left.summary.attempted, 30);
        assert.equal(right.summary.attempted, 30);
      }
    }
  );
}
