'use strict';
// 2.52: benefits, pensions and compensation: payments checked against statements, reminders, and Bills & income.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const A = require('../src/awards');
const { Store } = require('../src/store');

const tx = (date, amount, description, id) => ({ id: id || date + amount, date, amount, description, account: 'Starling' });

test('payments arrive, come late, change amount or go missing', () => {
  const a = { name: 'PIP', amount: 30680, every: '4weeks', match: 'DWP PIP', firstPay: '2026-07-06' };
  const txs = [tx('2026-07-06', 30680, 'DWP PIP 1'), tx('2026-08-04', 30680, 'DWP PIP 2'), /* 31 Aug missing */ tx('2026-09-29', 31000, 'BANK CREDIT DWP PIP'), tx('2026-10-27', 31000, 'DWP PIP'), tx('2026-11-20', -500, 'TESCO')];
  const c = A.check(a, txs, '2026-11-25');
  assert.deepEqual(c.expected.map(x => x.state), ['received', 'received', 'missing', 'different', 'different']);
  assert.equal(c.missing, 1);
  assert.deepEqual(c.changed, { from: 30680, to: 31000, on: '2026-10-27' });
  assert.equal(c.next, '2026-12-21'); // every 28 days from 6 July
  assert.equal(A.yearly(a), 30680 * 13);
  const once = A.check({ name: 'AFCS lump sum', amount: 1550000, every: 'once', match: 'AFCS' }, [tx('2026-11-10', 1550000, 'VETERANS UK AFCS')], '2026-11-25');
  assert.ok(once.paid);
});

test('awards: saved, kept in Bills & income once, reminders, suggestions, delete', () => {
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'osaw-'))); s.load();
  s.importTransactions([tx('2026-10-01', 145000, 'VETERANS UK AFPS', 'a'), tx('2026-11-01', 145000, 'VETERANS UK AFPS', 'b')].map((t, i) => Object.assign(t, { key: 'k' + i })), { account: 'Starling' });
  const sug0 = A.suggestions([{ id: 'r1', kind: 'income', name: 'Veterans UK', match: 'VETERANS UK' }, { id: 'r2', kind: 'income', name: 'Wages', match: 'ACME' }], []);
  assert.deepEqual(sug0.map(r => r.id), ['r1']);
  const a = s.saveAward({ name: 'Armed Forces pension', payer: 'Veterans UK', type: 'Pension', amount: 145000, every: 'month', match: 'AFPS', firstPay: '2026-10-01', from: '2026-05-01', review: '2026-12-15', to: '2027-01-31' });
  const reg = s.budget().regular.find(r => r.id === a.regularId);
  assert.ok(reg && reg.kind === 'income' && reg.awardId === a.id);
  assert.equal(s.budget().transactions.filter(t => t.billId === reg.id).length, 2); // its payments are matched to it
  s.saveAward(Object.assign({}, a, { amount: 150000 }));
  assert.equal(s.budget().regular.filter(r => r.awardId === a.id).length, 1);
  assert.equal(s.budget().regular.find(r => r.awardId === a.id).amount, 150000);
  const rem = s.reminders(new Date('2026-11-25T12:00:00Z'), 30).filter(r => r.awardId);
  assert.deepEqual(rem.map(r => r.kind).sort(), ['Award ends: renew or ask what happens next', 'Award review']);
  const v = s.awardsView('2026-11-25')[0];
  assert.equal(v.check.received, 0); assert.equal(v.check.different, 1); // the award is now £1,500, the payment was £1,450 (the one on the statement's last day isn't judged yet)
  s.saveAward(Object.assign({}, s.awards()[0], { inPlan: false }));
  assert.equal(s.budget().regular.filter(r => r.awardId === a.id).length, 0);
  s.deleteAward(a.id); assert.equal(s.awards().length, 0);
  assert.throws(() => s.saveAward({ name: '' }), /name/);
});
