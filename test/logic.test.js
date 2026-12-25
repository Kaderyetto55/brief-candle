// Run with: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const W = require('../lib.js');
const S = p => ({ ...W.DEFAULTS, ...p });
const at = (...a) => new Date(...a).getTime();
const day = (sec, extra = 0) => ({ ...W.emptyDay(), sites: { 'x.com': sec }, extra });

test('the day turns over at 4 am', () => {
  assert.equal(W.dayKey(at(2026, 11, 25, 3, 59)), '2026-12-24');
  assert.equal(W.dayKey(at(2026, 11, 25, 4, 0)), '2026-12-25');
  assert.deepEqual(W.lastDays(at(2027, 0, 1, 12), 3), ['2026-12-30', '2026-12-31', '2027-01-01']);
});
test('sites match on whole domains only', () => {
  const s = S({ custom: ['example.com'] });
  assert.equal(W.siteFor('www.youtube.com', s).key, 'youtube.com');
  assert.equal(W.siteFor('mobile.twitter.com', s).key, 'x.com');
  assert.equal(W.siteFor('netflix.com', s), null); // ends in "x.com"
  assert.equal(W.siteFor('news.example.com', s).key, 'example.com');
  assert.equal(W.siteFor('www.linkedin.com', s), null); // off by default
});
test('what to show', () => {
  const now = at(2026, 5, 1, 12), settings = S();
  const v = (used, ago = 0) => ({ planned: 600, used, last: now - ago });
  assert.equal(W.decide({ settings, now }), 'open');
  assert.equal(W.decide({ settings, now, day: day(60), session: v(60) }), 'run');
  assert.equal(W.decide({ settings, now, day: day(60), session: v(60, 16 * 60000) }), 'open');
  assert.equal(W.decide({ settings, now, day: day(600), session: v(600) }), 'checkin');
  assert.equal(W.decide({ settings, now, day: day(2700), session: v(10) }), 'out');
  assert.equal(W.decide({ settings, now, day: day(2700, 600), session: v(10) }), 'run');
  assert.equal(W.decide({ settings: S({ askOnOpen: false }), now }), 'run');
  assert.equal(W.decide({ settings: S({ snoozeUntil: now + 1 }), now, day: day(9999) }), 'off');
});
test('life arithmetic', () => {
  const now = at(2026, 0, 1), death = now + 1000 * W.DAY;
  // 2 hours of a 16 hour waking day is one eighth
  assert.equal(W.lifeCost(7200, death, now).wakingDays, 125);
  assert.equal(new Date(W.deathDate(S({ birth: '1990-06-15', expectedAge: 80 }))).getFullYear(), 2070);
});
test('pace ignores the unfinished day once there is a finished one', () => {
  const now = at(2026, 5, 10, 12);
  assert.deepEqual(W.pace({ '2026-06-10': day(100) }, now), { sec: 100, basis: 'today' });
  // 8th = 600, 9th = nothing recorded = 0
  assert.deepEqual(W.pace({ '2026-06-08': day(600), '2026-06-10': day(100) }, now), { sec: 300, basis: 2 });
});
test('domains and labels', () => {
  assert.equal(W.cleanDomain(' https://www.Example.com/feed?x=1 '), 'example.com');
  assert.equal(W.cleanDomain('not a site'), null);
  assert.equal(W.cleanDomain('localhost'), null);
  assert.equal(W.ordinal(11), '11th'); assert.equal(W.ordinal(22), '22nd');
  assert.equal(W.mins(30), 'under 1 min'); assert.equal(W.mins(3720), '1 h 2 min');
  assert.equal(W.countdown(90061000), '1 day 01:01:01');
  assert.ok(W.isMessages('x.com', '/messages/1') && !W.isMessages('x.com', '/home'));
});
