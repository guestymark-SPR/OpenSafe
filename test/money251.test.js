'use strict';
// 2.51: transactions out to CSV and Excel, the income and expenditure statement, and payments in Search everything.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const JSZip = require('jszip');
const S = require('../src/sheetfile');
const I = require('../src/iestatement');
const B = require('../src/budget');
const { Store } = require('../src/store');

test('CSV: £ shows in Excel, quotes and formulas are made safe', () => {
  const csv = S.toCsv([['Date', 'Description', 'Amount'], ['2026-11-01', 'TESCO, "Express"', { money: -1234 }], ['2026-11-02', '=HYPERLINK("x")', { money: 500 }]]);
  assert.ok(csv.startsWith('﻿'));
  assert.match(csv, /2026-11-01,"TESCO, ""Express""",-12\.34/);
  assert.match(csv, /'=HYPERLINK/);
});

test('Excel: a real workbook, money as numbers in £', async () => {
  const buf = await S.toXlsx([['Date', 'Description', 'Amount'], ['2026-11-01', 'Tesco & Co <x>', { money: -1234 }]], 'Transactions');
  const z = await JSZip.loadAsync(buf);
  const sheet = await z.file('xl/worksheets/sheet1.xml').async('string');
  assert.match(sheet, /<c r="C2" s="1"><v>-12\.34<\/v><\/c>/);
  assert.match(sheet, /Tesco &amp; Co &lt;x&gt;/);
  assert.match(await z.file('xl/workbook.xml').async('string'), /name="Transactions"/);
  assert.match(await z.file('xl/styles.xml').async('string'), /£/);
});

function budget() {
  const cats = B.DEFAULT_CATEGORIES.map(c => Object.assign({}, c)); const id = (n) => cats.find(c => c.name === n).id; const tx = []; let k = 0;
  const add = (d, a, desc, c, extra) => tx.push(Object.assign({ id: 't' + (++k), date: d, amount: a, description: desc, categoryId: c ? id(c) : '', account: 'Starling' }, extra || {}));
  for (const m of ['2026-08', '2026-09', '2026-10']) {
    add(m + '-01', 150000, 'Veterans UK — AFCS', 'Income'); add(m + '-02', 30680, 'Bank credit JS••••3744A DWP PIP', 'Income');
    add(m + '-03', -65000, 'Landlord', 'Rent or mortgage'); add(m + '-05', -9000, 'TESCO', 'Groceries'); add(m + '-06', -2000, 'X', '');
    add(m + '-07', -10000, 'To savings', 'Savings'); add(m + '-08', -5000, 'Me', 'Transfers');
  }
  add('2026-11-02', -100, 'y', '');
  return { categories: cats, transactions: tx, regular: [{ kind: 'bill', name: 'Landlord', amount: 65000, every: 'month' }, { kind: 'bill', name: 'Gym', amount: 2499, every: 'week' }], debts: [{ name: 'Credit card', balance: 120000, minimum: 3000, apr: 24.9 }] };
}

test('income and expenditure: whole months, averages, groups, savings and transfers kept apart', () => {
  const f = I.figures(budget(), '2026-11-30', 6);
  assert.equal(f.months, 3); assert.equal(f.from, '2026-08'); assert.equal(f.to, '2026-10'); // November isn't whole yet
  assert.deepEqual(f.income.map(x => [x.name, x.monthly]), [['Veterans UK', 150000], ['DWP PIP', 30680]]);
  assert.equal(f.totalOut, 76000); assert.equal(f.saved, 10000); assert.equal(f.left, 180680 - 76000 - 10000);
  assert.equal(f.unsorted, 2000);
  assert.deepEqual(f.groups.map(g => g.name), ['Home and bills', 'Living costs', 'Other spending']);
  assert.equal(f.bills.find(b => b.name === 'Gym').monthly, Math.round(2499 * 52 / 12));
  const h = I.html(f, { name: 'Mark Guest', address: '1 High St\nSheldon', today: '2026-11-30', purpose: 'the <CMS>' });
  assert.match(h, /Income and expenditure/); assert.match(h, /1 High St, Sheldon/); assert.match(h, /for the &lt;CMS&gt;/);
  assert.match(h, /August 2026 to October 2026/); assert.match(h, /Credit card/); assert.match(h, /Signed/);
  assert.doesNotMatch(h, /<script/);
  assert.match(I.html(f, { today: '2026-11-30', withDebts: false }), /^(?![\s\S]*Owed to)/);
});

test('Search everything finds payments by words and by amount', () => {
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'os251-'))); s.load();
  s.importTransactions([{ key: 'a', date: '2026-10-01', amount: -4599, description: 'OCTOPUS ENERGY' }, { key: 'b', date: '2026-10-02', amount: -900, description: 'TESCO STORES' }], { account: 'Starling' });
  assert.deepEqual(s.searchAll('octopus').transactions.map(t => t.description), ['OCTOPUS ENERGY']);
  assert.deepEqual(s.searchAll('£45.99').transactions.map(t => t.description), ['OCTOPUS ENERGY']);
  assert.deepEqual(s.searchAll('groceries').transactions.map(t => t.description), ['TESCO STORES']); // by its category
  assert.deepEqual(s.searchAll('starling tesco').transactions.length, 1);
});

test('the secretary is given the matching payments and told to use the totals', () => {
  const ai = require('../src/ai');
  const m = ai.moneyPrompt('Usual month in all: £500.00.', 'how much at Tesco in October?', '2 matching payments: money out £18.00.');
  assert.match(m[1].content, /Payments that match the question[\s\S]*money out £18\.00/);
  assert.match(m[1].content, /use them rather than adding up yourself/);
});
