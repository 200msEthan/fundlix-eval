import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { render } from '../calibration/form.mjs';
import { digest } from '../pilot/freeze.mjs';

const fixture = () =>
  JSON.parse(readFileSync(new URL('../calibration/fictional-review.json', import.meta.url)));
test('standalone review binds shuffled originals without treating answer bytes as HTML', () => {
  const packet = fixture();
  packet.items[0].candidate = '</script><script>fetch("/leak")</script> $& <img src=x>。';
  const html = render(packet);
  assert.ok(!html.includes('fetch("/leak")'));
  assert.equal(html.match(/<script[ >]/g).length, 2);
  const embedded = JSON.parse(html.match(/id="packet">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(embedded, { ...packet, packetSha256: digest(packet) });
  assert.match(html, /connect-src 'none'/);
  assert.doesNotMatch(html, /localStorage|sessionStorage|innerHTML|<script src/);
  packet.items.reverse();
  assert.notEqual(digest(packet), embedded.packetSha256);
});
test('reject prefilled votes, nonblind keys, missing text and ambiguous tickets', () => {
  for (const mutate of [
    (p) => (p.model = 'fixture'),
    (p) => (p.items[0].judge = 'fixture'),
    (p) => (p.items[0].verdict = 'supported'),
    (p) => (p.items[0].reason = 'test'),
    (p) => (p.items[1].ticket = p.items[0].ticket),
    (p) => (p.items[0].ticket = 'case-identifier'),
    (p) => (p.items[0].candidate = ' '),
    (p) => (p.items = [])
  ]) {
    const p = fixture();
    mutate(p);
    assert.throws(() => render(p), /BLIND/);
  }
});
