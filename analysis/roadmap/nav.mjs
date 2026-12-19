import { readFileSync } from 'node:fs';
import { check } from '../../pilot/freeze.mjs';
import { isMain } from '../../src/is-main.mjs';

function time(s) {
  check(
    typeof s === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString() === s.replace('Z', '.000Z'),
    'INVALID_TIME'
  );
  return Date.parse(s);
}
function units(s) {
  check(typeof s === 'string' && /^\d{1,10}\.\d{3,4}$/.test(s), 'INVALID_NAV');
  const [whole, part] = s.split('.');
  return BigInt(whole + part.padEnd(4, '0'));
}
function select({ source, state, snapshots = [] }, cutoff) {
  check(
    typeof source === 'string' &&
      source.trim() &&
      ['live', 'timeout', 'cache', 'missing'].includes(state),
    'INVALID_SOURCE'
  );
  const versions = new Set(),
    times = new Set(),
    ids = new Set();
  let selected = null;
  for (const row of snapshots) {
    check(
      typeof row.id === 'string' &&
        row.id.trim() &&
        typeof row.version === 'string' &&
        row.version.trim() &&
        !ids.has(row.id) &&
        !versions.has(row.version) &&
        time(row.published) <= time(row.available),
      'INVALID_VERSION'
    );
    versions.add(row.version);
    ids.add(row.id);
    if (time(row.available) > cutoff) continue;
    check(!times.has(row.available), 'AMBIGUOUS_VERSION');
    times.add(row.available);
    if (!selected || row.available > selected.available) selected = row;
  }
  return { source, state, selected };
}
export function reconcile({ asOf, target, sources }) {
  check(
    sources.length === 2 &&
      target.metric === 'unit-nav' &&
      ['fund', 'share', 'currency', 'date'].every(
        (k) => typeof target[k] === 'string' && target[k].trim()
      ),
    'INVALID_TARGET'
  );
  time(target.date + 'T00:00:00Z');
  const cutoff = time(asOf);
  const picks = sources.map((s) => select(s, cutoff));
  const reasons = [];
  if (picks[0].source === picks[1].source) reasons.push('duplicate-source');
  const ids = new Set();
  for (const [i, { state, selected: r }] of picks.entries()) {
    if (state !== 'live') reasons.push(i + '-' + state);
    if (!r) {
      reasons.push(i + '-no-visible-version');
      continue;
    }
    if (ids.has(r.id)) reasons.push('duplicate-snapshot');
    ids.add(r.id);
    for (const k of ['fund', 'share', 'currency', 'metric', 'date'])
      if (r[k] !== target[k]) reasons.push(i + '-' + k);
    if (r.published.slice(0, 10) < r.date) reasons.push(i + '-early-publication');
    if (r.value?.split('.')[1]?.length === 3 && r.rounding !== 'half-up')
      reasons.push(i + '-unknown-rounding');
  }
  const report = {
    asOf,
    snapshots: picks.map(({ source, state, selected: r }) => ({
      source,
      state,
      id: r?.id ?? null,
      version: r?.version ?? null
    })),
    reasons,
    rawEqual: null
  };
  if (reasons.length) return { ...report, status: 'incomparable' };
  const [a, b] = picks.map((p) => p.selected.value);
  const x = units(a),
    y = units(b);
  const diff = x >= y ? x - y : y - x;
  const difference = diff / 10000n + '.' + String(diff % 10000n).padStart(4, '0');
  const scale = (s) => s.split('.')[1].length;
  if (scale(a) !== scale(b)) {
    const [fine, coarse] = scale(a) === 4 ? [x, y] : [y, x];
    return {
      ...report,
      difference,
      status: (fine + 5n) / 10n === coarse / 10n ? 'display-compatible' : 'review'
    };
  }
  return { ...report, difference, status: diff <= 1n ? 'within-tolerance' : 'review' };
}
if (isMain(import.meta))
  console.log(JSON.stringify(reconcile(JSON.parse(readFileSync(process.argv[2]))), null, 2));
