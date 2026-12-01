'use strict';
const test = require('node:test'), assert = require('node:assert');
const C = require('../src/compare');

const OLD = `Child Maintenance Service
Calculation date: 3 June 2026
We have used your gross weekly income of £712.50 to work out your payments.
Your weekly payment amount is £98.40.
Your first payment is due on 1 July 2026.
Shared care: 1 night a week.`;
const NEW = `Child Maintenance Service
Calculation date: 14 November 2026
We have used your gross weekly income of £356.10 to work out your payments.
Your weekly payment amount is £49.20.
Your first payment is due on 1 July 2026.
You can ask us to look at this decision again within 30 days. Arrears of £120.00 are now owed.`;

test('figures: money and dates with the words before them', () => {
  const f = C.figures(OLD);
  assert.deepEqual(f.filter(x => x.type === 'money').map(x => [x.value, x.label]), [[71250, 'We have used your gross weekly income of'], [9840, 'Your weekly payment amount is']]);
  assert.deepEqual(f.filter(x => x.type === 'date').map(x => x.value), ['2026-06-03', '2026-07-01']);
  assert.equal(C.figures('£1,234 and £5').map(x => x.value).join(), '123400,500');
});

test('diff: changes first, then figures only in one letter, then the same', () => {
  const rows = C.diff(OLD, NEW);
  const s = rows.map(r => `${r.change}:${r.a ? r.a.shown : '-'}→${r.b ? r.b.shown : '-'}`);
  assert.deepEqual(s, ['changed:£712.50→£356.10', 'changed:£98.40→£49.20', 'changed:3 June 2026→14 November 2026', 'only-b:-→£120.00', 'same:1 July 2026→1 July 2026']);
  assert.equal(rows[0].a.label, 'We have used your gross weekly income of');
  assert.match(rows[3].b.sentence, /Arrears/);
});
