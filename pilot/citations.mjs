import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { check, digest, hash } from './freeze.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';

const bytes = readFileSync(new URL('../examples/pilot/citation-v1.json', import.meta.url));
export const bookSha256 = hash(bytes);
check(
  bookSha256 === '9239da2134a83fb443f84d4bd129ff79e17fc7692567aa64ebd4a01c3215d526',
  'CITATION_BOOK_CHANGED'
);
const book = JSON.parse(bytes);
const sources = new Map(
  book.sources.map(([id, revision, page, published, available, period, text]) => {
    const key = id + '@' + revision;
    const start = Buffer.byteLength(text.split('｜')[0] + '｜');
    const end = Buffer.byteLength(text);
    const spanSha256 = hash(Buffer.from(text).subarray(start, end));
    const binding = {
      key,
      page,
      published,
      available,
      period,
      start,
      end,
      spanSha256,
      sourceSha256: hash(text)
    };
    return [key, { binding, text }];
  })
);
const bind = (key) => structuredClone(sources.get(key).binding);
const eligible = (b) =>
  [b.available, b.published].every((x) => Date.parse(x) <= Date.parse(book.asOf));
const labels = ['supported', 'contradicted', 'unsupported', 'indeterminate'];

export function catalog() {
  return {
    schema: 'fundlix-citation-catalog@1',
    bookSha256,
    asOf: book.asOf,
    sources: structuredClone([...sources.values()])
  };
}

export function example() {
  return {
    schema: 'fundlix-citation-observations@1',
    bookSha256,
    cases: book.cases.map((c) => ({
      id: c.id,
      retrieved: [...new Set([...c.required, ...c.claims.flatMap((x) => x[2])])].map(bind),
      claims: c.claims.map(([id, text, refs]) => ({ id, text, citations: refs.map(bind) }))
    }))
  };
}

function index(rows, allowed) {
  check(Array.isArray(rows), 'EXPECTED_LIST');
  const result = new Map();
  for (const row of rows) {
    check(row && allowed.includes(row.id) && !result.has(row.id), 'UNKNOWN_OR_DUPLICATE_ID');
    result.set(row.id, row);
  }
  return result;
}

function references(list) {
  check(Array.isArray(list), 'EXPECTED_REFERENCES');
  const keys = new Set();
  for (const item of list) {
    check(
      item && isDeepStrictEqual(item, sources.get(item.key)?.binding) && !keys.has(item.key),
      'INVALID_SOURCE_BINDING'
    );
    keys.add(item.key);
  }
  return keys;
}

const rate = (hits, total) => ({ hits, total, rate: total ? hits / total : null });

export function assess(input) {
  check(
    input?.schema === 'fundlix-citation-observations@1' && input.bookSha256 === bookSha256,
    'BOOK_BINDING'
  );
  const observations = index(
    input.cases,
    book.cases.map((c) => c.id)
  );
  let expected = 0,
    hits = 0,
    known = 0,
    observed = 0;
  const counts = Object.fromEntries(labels.map((x) => [x, 0]));
  const cases = book.cases.map((c) => {
    const obs = observations.get(c.id);
    const retrieved = obs && obs.retrieved !== null ? references(obs.retrieved) : null;
    expected += c.required.length;
    const found = c.required.filter((k) => retrieved?.has(k));
    hits += found.length;
    if (retrieved) known += c.required.length;
    const claims = index(
      obs ? obs.claims : [],
      c.claims.map((x) => x[0])
    );
    const rows = c.claims.map(([id, text, refs, label, rationale]) => {
      const row = claims.get(id);
      if (!row) return { id, state: 'missing' };
      observed++;
      check(
        typeof row.text === 'string' && row.text.trim() && row.text.isWellFormed(),
        'CLAIM_TEXT'
      );
      const cited = references(row.citations);
      const viaRetrieval =
        !cited.size || retrieved === null ? null : [...cited].every((k) => retrieved.has(k));
      const unavailable = row.citations.filter((b) => !eligible(b)).map((b) => b.key);
      const base = { id, viaRetrieval, unavailable };
      if (unavailable.length) return { ...base, state: 'unavailable' };
      if (!cited.size) return { ...base, state: 'uncited' };
      if (row.text !== text || !isDeepStrictEqual(cited, new Set(refs)))
        return { ...base, state: 'review' };
      counts[label]++;
      return { ...base, state: 'assessed', label, rationale };
    });
    return { id: c.id, required: [...c.required], found: retrieved ? found : null, claims: rows };
  });
  const planned = cases.flatMap((c) => c.claims).length;
  const assessed = Object.values(counts).reduce((a, b) => a + b, 0);
  return {
    schema: 'fundlix-citation-report@1',
    bookSha256,
    inputSha256: digest(input),
    asOf: book.asOf,
    retrieval: {
      known,
      unknown: expected - known,
      recall: rate(hits, expected),
      onKnown: rate(hits, known)
    },
    fidelity: {
      planned,
      observed,
      assessed,
      counts,
      supported: rate(counts.supported, planned),
      onAssessed: rate(counts.supported, assessed)
    },
    cases
  };
}

export function blind(input) {
  assess(input);
  const packets = [];
  for (const obs of input.cases) {
    const task = book.cases.find((c) => c.id === obs.id);
    for (const claim of obs.claims) {
      const record = {
        question: task.question,
        asOf: book.asOf,
        claim: claim.text,
        citations: claim.citations.map((b) => structuredClone(sources.get(b.key)))
      };
      packets.push({ ticket: digest([obs.id, claim.id, record]), ...record });
    }
  }
  return {
    schema: 'fundlix-citation-blind@1',
    bookSha256,
    packets: packets.sort((a, b) => a.ticket.localeCompare(b.ticket))
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, path, ...extra] = process.argv.slice(2);
  check(
    !extra.length &&
      ((['example', 'catalog'].includes(cmd) && !path) ||
        (['grade', 'blind'].includes(cmd) && path)),
    'USAGE'
  );
  const input = path ? (await readJson(path)).doc : example();
  process.stdout.write(
    selectionJson(
      cmd === 'catalog'
        ? catalog()
        : cmd === 'grade'
          ? assess(input)
          : cmd === 'blind'
            ? blind(input)
            : input
    )
  );
}
