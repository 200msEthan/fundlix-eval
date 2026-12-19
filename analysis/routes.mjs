// Offline only. Freeze a fresh cross-provider cohort before accepting any evidence.
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { check, digest, hash, hex, plan, suite, suiteSha256 } from '../pilot/freeze.mjs';
import { grade } from '../pilot/report.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { describe } from './paired.mjs';

const roles = ['claude', 'gpt', 'deepseek'];
const keys = (obj, names) => obj && typeof obj === 'object' && !Array.isArray(obj) &&
  Object.keys(obj).length === names.length && names.every(k => Object.hasOwn(obj, k));
const slug = x => typeof x === 'string' && /^[a-z0-9][a-z0-9.-]{0,47}$/.test(x);
const controlKeys = ['harnessSha256', 'systemPromptSha256', 'toolsSha256', 'decodingSha256',
  'limitsSha256'];
const orders = roles.map((_, i) => [...roles.slice(i), ...roles.slice(0, i)]);
orders.push(...orders.map(order => [...order].reverse()));

export function freezeRoutes(config) {
  check(keys(config, ['schema', 'population', 'studyId', 'controls', 'routes']) &&
    config.schema === 'fundlix-route-config@1' && slug(config.studyId) &&
    ['operator-capture', 'synthetic-fixture'].includes(config.population) &&
    keys(config.controls, controlKeys) && Object.values(config.controls).every(hex) &&
    keys(config.routes, roles), 'INVALID_PROTOCOL');
  const plans = {};
  for (const role of roles) {
    const route = config.routes[role];
    if (route === null) {
      plans[role] = null;
      continue;
    }
    check(keys(route, ['provider', 'revision']) && slug(route.provider) && slug(route.revision) &&
      route.revision.startsWith(role + '-') && !/(?:^|-)(latest|auto|default)$/.test(route.revision),
      'INVALID_ROUTE');
    plans[role] = plan({
      id: 'route-' + role, agent: 'single', model: route.provider + '/' + route.revision,
      configSha256: digest(config), sourceType: config.population
    });
  }
  return {
    schema: 'fundlix-route-plan@1', suiteSha256, config: structuredClone(config), plans,
    order: suite.book.cases.map(({ id }, i) => ({ caseId: id, roles: [...orders[i % 6]] }))
  };
}

export function compareRoutes(frozen, captures) {
  check(isDeepStrictEqual(frozen, freezeRoutes(frozen.config)), 'CHANGED_PROTOCOL');
  check(keys(captures, ['schema', 'planSha256', 'evidence']) &&
    captures.schema === 'fundlix-route-evidence@1' && captures.planSha256 === digest(frozen) &&
    keys(captures.evidence, roles), 'CAPTURE_BINDING');
  const reports = {}, pairs = [];
  for (const role of roles) {
    const ticket = frozen.plans[role], envelope = captures.evidence[role];
    if (envelope === null) {
      reports[role] = { status: ticket ? 'NO_CAPTURE' : 'NO_ROUTE', planned: frozen.order.length,
        missing: frozen.order.length, accuracy: null, report: null };
      continue;
    }
    check(ticket, 'UNPLANNED_ROUTE');
    const { report } = grade(ticket, envelope);
    const route = frozen.config.routes[role];
    check(report.unknownReason === null &&
      report.observed.providerSha256 === hash(route.provider) &&
      report.observed.modelRevisionSha256 === hash(route.revision) &&
      ['systemPromptSha256', 'toolsSha256', 'decodingSha256'].every(
        k => report.observed[k] === frozen.config.controls[k]), 'ROUTE_OR_CONTROL_MISMATCH');
    reports[role] = { status: 'RECORDED', planned: report.summary.planned,
      missing: report.summary.missing, accuracy: report.summary.completed ? report.summary.accuracy : null,
      report };
  }
  for (const [i, left] of roles.entries()) {
    for (const right of roles.slice(i + 1)) {
      const a = reports[left].report, b = reports[right].report;
      const stats = a && b ? describe(a.rows, b.rows) : null;
      pairs.push({ left, right, scheduled: frozen.order.length,
        unpaired: stats?.unpaired ?? frozen.order.length, stats });
    }
  }
  return { schema: 'fundlix-route-comparison@1', population: frozen.config.population,
    planSha256: digest(frozen), evidenceSha256: digest(captures), suiteSha256,
    planned: frozen.order.length * roles.length, reports, pairs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [cmd, ...paths] = process.argv.slice(2);
    check((cmd === 'freeze' && paths.length === 1) ||
      (cmd === 'compare' && paths.length === 2), 'USAGE');
    const args = await Promise.all(paths.map(async p => (await readJson(p)).doc));
    process.stdout.write(selectionJson(cmd === 'freeze' ? freezeRoutes(...args) : compareRoutes(...args)));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_INPUT');
    process.exitCode = 2;
  }
}
