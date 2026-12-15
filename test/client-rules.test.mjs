import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8');
const start = src.indexOf('const HOUR =');
const end = src.indexOf('function formatYuan');
const code = src.slice(start, end) + '\nreturn { isPeakAt, nextBoundary, dayKeyAt };';
const client = new Function(code)();
const host = await import(new URL('../cost.js', import.meta.url).href);

const times = [
  '2026-12-15T22:00:00+08:00', '2026-12-16T08:59:59+08:00', '2026-12-16T09:00:00+08:00',
  '2026-12-16T11:59:59+08:00', '2026-12-16T12:00:00+08:00', '2026-12-16T13:59:59+08:00',
  '2026-12-16T14:00:00+08:00', '2026-12-16T17:59:59+08:00', '2026-12-16T18:00:00+08:00',
  '2026-12-19T10:00:00+08:00', '2026-10-01T10:00:00+08:00', '2027-02-08T10:00:00+08:00',
  '2027-06-09T10:00:00+08:00', '2027-09-15T10:00:00+08:00', '2027-10-04T10:00:00+08:00',
];
for (const iso of times) {
  const ms = Date.parse(iso);
  assert.equal(client.isPeakAt(ms), host.isPeakAt(ms), 'client/host differ at ' + iso);
  assert.equal(client.dayKeyAt(ms), host.dayKeyAt(ms), 'day mismatch at ' + iso);
}
const at = iso => Date.parse(iso);
assert.equal(client.nextBoundary(at('2026-12-16T08:30:00+08:00')), at('2026-12-16T09:00:00+08:00'));
assert.equal(client.nextBoundary(at('2026-12-16T10:00:00+08:00')), at('2026-12-16T12:00:00+08:00'));
assert.equal(client.nextBoundary(at('2026-12-16T12:30:00+08:00')), at('2026-12-16T14:00:00+08:00'));
assert.equal(client.nextBoundary(at('2026-12-16T17:00:00+08:00')), at('2026-12-16T18:00:00+08:00'));
assert.equal(client.nextBoundary(at('2026-12-16T18:30:00+08:00')), at('2026-12-17T00:00:00+08:00'));
// Friday after close -> next relevant edge is Monday 09:00 (midnight wakeup is earlier but also valid)
assert.equal(client.nextBoundary(at('2026-12-18T18:30:00+08:00')), at('2026-12-19T00:00:00+08:00'));
assert.equal(client.nextBoundary(at('2026-12-19T00:00:00+08:00')), at('2026-12-20T00:00:00+08:00'));
assert.equal(client.nextBoundary(at('2026-12-20T00:00:00+08:00')), at('2026-12-21T00:00:00+08:00'));
assert.equal(client.nextBoundary(at('2026-12-21T00:00:00+08:00')), at('2026-12-21T09:00:00+08:00'));
// On a Thursday holiday at 10:00 it must not treat 12:00 as a pricing edge; next wake is midnight.
assert.equal(client.nextBoundary(at('2026-10-01T10:00:00+08:00')), at('2026-10-02T00:00:00+08:00'));
console.log('client time-rule tests passed');
