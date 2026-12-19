import { readFileSync } from 'node:fs';
import { check, hash, hex } from '../../pilot/freeze.mjs';
import { isMain } from '../../src/is-main.mjs';

const bytes = readFileSync(new URL('../../examples/roadmap/review-2.0-v1.json', import.meta.url));
export const cardsSha256 = hash(bytes);
check(
  cardsSha256 === 'bf77d2b2491fe1cfe263b8c511a4f0772167dee636312836c95dbbfa35aee013',
  'CARDS_CHANGED'
);
const cards = JSON.parse(bytes);

function ballot(record, answer) {
  check(
    record.cardsSha256 === cardsSha256 &&
      record.answerSha256 === answer &&
      typeof record.reviewer === 'string' &&
      record.reviewer.trim() &&
      record.reviewer === record.reviewer.trim(),
    'INVALID_BINDING'
  );
  check(Array.isArray(record.checks) && record.checks.length === 4, 'INVALID_CHECKS');
  return [...record.checks, record.veto].map(({ value, basis }) => {
    check(
      value === null || (typeof value === 'boolean' && typeof basis === 'string' && basis.trim()),
      'MISSING_BASIS'
    );
    return value;
  });
}

export function review({ answers, votes, decisions = [] }) {
  const byId = new Map(cards.map((c) => [c.id, { votes: [] }]));
  for (const { id, answerSha256 } of answers) {
    const item = byId.get(id);
    check(item && !item.answer && hex(answerSha256), 'INVALID_ANSWER');
    item.answer = answerSha256;
  }
  for (const v of votes) {
    const item = byId.get(v.id);
    check(
      item?.answer && item.votes.length < 2 && !item.votes.some((x) => x.reviewer === v.reviewer),
      'INVALID_VOTE'
    );
    item.votes.push({ reviewer: v.reviewer, values: ballot(v, item.answer) });
  }
  for (const d of decisions) {
    const item = byId.get(d.id);
    check(
      item?.votes.length === 2 &&
        !item.decision &&
        !item.votes.some((v) => v.reviewer === d.reviewer),
      'INVALID_DECISION'
    );
    item.decision = ballot(d, item.answer);
    check(!item.decision.includes(null), 'INCOMPLETE_DECISION');
  }
  const rows = cards.map(({ id }) => {
    const { answer, votes, decision } = byId.get(id);
    const initial = votes.map((v) => v.values);
    const [a, b] = initial;
    const disputed = !!b && a.some((x, i) => x === null || x !== b[i]);
    check(!decision || disputed, 'UNDISPUTED');
    const final = decision ?? (b && !disputed ? a : null);
    const blocked = (a?.[4] === true && b?.[4] === true) || final?.[4] === true;
    check(!blocked || !decision || decision[4], 'CONFIRMED_VETO');
    const status = !answer
      ? 'missingAnswer'
      : !b
        ? 'missingVote'
        : blocked
          ? 'blocked'
          : !final
            ? 'pending'
            : 'scored';
    return {
      id,
      status,
      initial,
      disputed,
      decision: decision ?? null,
      score: status === 'scored' ? final.slice(0, 4).filter(Boolean).length : null
    };
  });
  return {
    planned: cards.length,
    counts: Object.fromEntries(
      ['missingAnswer', 'missingVote', 'pending', 'blocked', 'scored'].map((k) => [
        k,
        rows.filter((r) => r.status === k).length
      ])
    ),
    rows
  };
}
if (isMain(import.meta))
  console.log(JSON.stringify(review(JSON.parse(readFileSync(process.argv[2]))), null, 2));
