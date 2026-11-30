'use strict';
// 2.48: spending habits learned from statements, tips from them, and the text the secretary reads.
const test = require('node:test');
const assert = require('node:assert');
const B = require('../src/budget');
const { habits, habitsText } = require('../src/habits');

function data() {
  const cats = B.DEFAULT_CATEGORIES.map(c => Object.assign({}, c));
  const id = (n) => cats.find(c => c.name === n).id;
  const tx = []; let k = 0;
  const add = (date, amount, description, cat, extra) => tx.push(Object.assign({ id: 't' + (++k), date, amount, description, categoryId: cat ? id(cat) : '', account: 'Starling' }, extra || {}));
  for (const m of ['2026-08', '2026-09', '2026-10']) {
    add(m + '-01', 150000, 'VETERANS UK', 'Income');
    add(m + '-01', -65000, 'LANDLORD', 'Rent or mortgage', { billId: 'r1' }); // a bill: left out
    for (const d of ['02', '03', '04', '05', '06', '15', '22']) add(`${m}-${d}`, -2500, 'TESCO STORES 22' + d, 'Groceries');
    for (const d of ['07', '09', '11', '12', '14', '16', '19', '21', '23', '25', '26', '28']) add(`${m}-${d}`, -900, 'TESCO EXPRESS', 'Groceries');
    for (const d of ['02', '03', '04', '05', '06']) add(`${m}-${d}`, -1800, 'JUST EAT', 'Eating out');
    add(m + '-10', -20000, 'SAVINGS POT', 'Savings');
  }
  // this month so far: food running high
  for (const d of ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10']) add('2026-11-' + d, -4000, 'TESCO STORES', 'Groceries');
  return { categories: cats, transactions: tx };
}

test('habits: usual month, places, when, this month, tips', () => {
  const h = habits(data(), '2026-11-10', {});
  assert.equal(h.months, 3);
  assert.equal(h.from, '2026-08'); assert.equal(h.to, '2026-10');
  const g = h.categories.find(r => r.name === 'Groceries');
  assert.equal(g.usual, 7 * 2500 + 12 * 900);
  assert.ok(!h.categories.some(r => r.name === 'Rent or mortgage' || r.name === 'Savings'), 'bills and savings left out');
  assert.equal(g.soFar, 40000);
  assert.ok(g.pace > g.usual);
  assert.equal(h.places[0].name, 'TESCO STORES'); // numbers in the description don't split the shop
  assert.equal(h.places[0].visits, 7);
  assert.ok(h.payday.share >= 40, 'most spent in the week after payday: ' + h.payday.share);
  assert.equal(h.eatingOut.times, 5);
  const keys = h.tips.map(t => t.key.split(':')[0]);
  for (const k of ['eatout', 'grocerytrips', 'payday', 'pace', 'top']) assert.ok(keys.includes(k), k + ' tip');
  const eat = h.tips.find(t => t.key === 'eatout');
  assert.equal(eat.yearly, Math.round(9000 / 3 * 12));
  // a hidden tip stays hidden until its date
  assert.ok(!habits(data(), '2026-11-10', { eatout: '2027-02-08' }).tips.some(t => t.key === 'eatout'));
  assert.ok(habits(data(), '2027-03-10', { eatout: '2027-02-08' }).tips.some(t => t.key === 'eatout'));
  const text = habitsText(h, { leftover: { months: 3, perMonth: 12345 } });
  assert.match(text, /From 3 whole months/);
  assert.match(text, /- Groceries: £283\.00; £400\.00 so far/);
  assert.match(text, /Left over at the end of the month, on average: £123\.45/);
});

test('habits: nothing to learn from yet', () => {
  assert.equal(habits({ categories: [], transactions: [] }, '2026-11-30'), null);
  const one = habits({ categories: B.DEFAULT_CATEGORIES, transactions: [{ date: '2026-11-20', amount: -500, description: 'X' }] }, '2026-11-30');
  assert.equal(one.months, 0);
  assert.equal(habitsText(one), '');
});

test('the secretary is told to use only these figures and not to recommend products', () => {
  const ai = require('../src/ai');
  const m = ai.moneyPrompt('Usual month in all: £500.00.', '');
  assert.match(m[0].content, /Never invent amounts/);
  assert.match(m[0].content, /Don't name or recommend banks, cards, loans/);
  assert.match(m[0].content, /MoneyHelper/);
  assert.match(ai.moneyPrompt('x', 'why so much on food?')[1].content, /Question: why so much on food\?/);
});
