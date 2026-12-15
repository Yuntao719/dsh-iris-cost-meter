import assert from 'node:assert/strict';

const mod = await import(new URL('../cost.js', import.meta.url));
const def = mod.costProjectionDefinition;

function msg(time, usage, source = { provider: 'deepseek-official', model: 'deepseek-flash' }, turn = 1, step = 1) {
  return { type: 'assistant/message', seq: 10, time, data: { turn, step, usage, message: { source } } };
}
const at = iso => Date.parse(iso);
const OFFPEAK = at('2026-12-15T22:00:00+08:00');
const PEAK = at('2026-12-16T10:00:00+08:00');

// time rules
assert.equal(mod.isPeakAt(PEAK), true);
assert.equal(mod.isPeakAt(OFFPEAK), false);
assert.equal(mod.isPeakAt(at('2026-12-16T11:59:59+08:00')), true);
assert.equal(mod.isPeakAt(at('2026-12-16T12:00:00+08:00')), false);
assert.equal(mod.isPeakAt(at('2026-12-16T14:00:00+08:00')), true);
assert.equal(mod.isPeakAt(at('2026-12-16T18:00:00+08:00')), false);
assert.equal(mod.isPeakAt(at('2026-12-19T10:00:00+08:00')), false, 'Saturday is off-peak');
assert.equal(mod.isPeakAt(at('2026-10-01T10:00:00+08:00')), false, 'National Day holiday is off-peak');
assert.equal(mod.isPeakAt(at('2027-02-08T10:00:00+08:00')), false, '2027 Spring Festival is off-peak');
assert.equal(mod.isPeakAt(at('2026-09-29T10:00:00+08:00')), true, 'ordinary Tuesday 10:00 is peak');

// exact cost of one off-peak request
let s = def.init({}, 0);
s = def.apply(s, msg(OFFPEAK, { inputTokens: 234, cacheReadTokens: 288000, outputTokens: 203, cacheWriteTokens: 0 }));
assert.equal(s.totalNano, 6806000);
assert.equal(def.wire.view(s).totalNano, 6806000);
assert.equal(def.wire.view(s).dayKey, '2026-12-15');
// same usage again at same step -> same reference, no double count (attempt -> message replacement)
const s2 = def.apply(s, msg(OFFPEAK, { inputTokens: 234, cacheReadTokens: 288000, outputTokens: 203, cacheWriteTokens: 0 }));
assert.equal(s2, s);

// replacement: an attempt with smaller usage then a final message with larger usage
let r = def.init({}, 0);
r = def.apply(r, { type: 'request/context', seq: 0, time: PEAK, data: { provider: 'deepseek-official', model: 'deepseek-flash' } });
r = def.apply(r, { type: 'assistant/attempt', seq: 1, time: PEAK, data: { turn: 2, step: 4, stream: [{ type: 'chunk', time: PEAK, chunk: { type: 'usage', usage: { inputTokens: 100, outputTokens: 10 } } }] } });
assert.equal(r.dayKey, '2026-12-16');
assert.ok(r.totalNano > 0);
const afterAttempt = r.totalNano;
r = def.apply(r, { ...msg(PEAK, { inputTokens: 200, outputTokens: 20 }, { provider: 'deepseek-official', model: 'deepseek-flash' }, 2, 4), seq: 2 });
assert.equal(r.totalNano, 200 * 2000 + 20 * 8000, 'replaced attempt cost with final message cost');
assert.notEqual(r.totalNano, afterAttempt);
// retry opens a fresh slot, same step adds again
r = def.apply(r, { type: 'llm/retry-started', seq: 3, time: PEAK, data: { turn: 2, step: 4 } });
r = def.apply(r, { ...msg(PEAK, { inputTokens: 200, outputTokens: 20 }, { provider: 'deepseek-official', model: 'deepseek-flash' }, 2, 4), seq: 4 });
assert.equal(r.totalNano, 2 * (200 * 2000 + 20 * 8000));
// compaction summary adds
r = def.apply(r, { type: 'compaction/summary', seq: 5, time: PEAK, data: { provider: 'deepseek-official', model: 'deepseek-flash', usage: { inputTokens: 50, outputTokens: 5 } } });
assert.equal(r.totalNano, 2 * (200 * 2000 + 20 * 8000) + 50 * 2000 + 5 * 8000);

// day rollover: yesterday's amount not in today's bucket, total preserved
let d = def.init({}, 0);
d = def.apply(d, { ...msg(OFFPEAK, { inputTokens: 1000, outputTokens: 100 }), seq: 1 });
assert.equal(d.dayKey, '2026-12-15');
const day1 = d.totalNano;
const beforeMidnight = at('2026-12-16T00:00:00+08:00');
d = def.apply(d, { ...msg(beforeMidnight, { inputTokens: 1000, outputTokens: 100 }, { provider: 'deepseek-official', model: 'deepseek-flash' }, 2, 1), seq: 2, time: beforeMidnight });
assert.equal(d.dayKey, '2026-12-16');
assert.ok(d.totalNano > day1);
assert.equal(d.dayNano, 1000 * 1000 + 100 * 4000);

// unknown model -> not priced, marked unpriced
let u = def.init({}, 0);
u = def.apply(u, msg(OFFPEAK, { inputTokens: 10, outputTokens: 1 }, { provider: 'mystery', model: 'not-a-model' }));
assert.equal(u.totalNano, 0);
assert.equal(u.unpriced, 1);
assert.equal(def.wire.view(u).unpriced, true);

// inherited prefix skipped for forked sessions
let f = def.init({}, 100);
f = def.apply(f, { ...msg(OFFPEAK, { inputTokens: 1000, outputTokens: 100 }), seq: 10 });
assert.equal(f.totalNano, 0, 'inherited event ignored');
f = def.apply(f, { ...msg(OFFPEAK, { inputTokens: 1000, outputTokens: 100 }), seq: 100 });
assert.equal(f.totalNano, 1000 * 1000 + 100 * 4000, 'own event after fork counted');

console.log('all cost model tests passed');
