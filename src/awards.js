'use strict';
// Benefits, pensions and compensation awards: what you're awarded, how often it's paid, the award period and
// review date, and whether each payment arrived in your bank statements as expected. Money in pence.

const B = require('./budget');
const TYPES = ['Benefit', 'Pension', 'Compensation', 'Other'];
const EVERY = ['week', '2weeks', '4weeks', 'month', 'quarter', 'year', 'once'];
const day = 864e5, diffDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / day);

/** Payments that look like this award: money in whose description has its words. */
function paymentsOf(a, txs) {
  const m = String(a.match || '').toLowerCase().trim(); if (!m) return [];
  return (txs || []).filter(t => t.amount > 0 && String(t.description || '').toLowerCase().includes(m)).sort((x, y) => x.date.localeCompare(y.date));
}

/**
 * Check an award against the statements: each payment that was due, between the first payment (or the award start)
 * and the end of the statements, is received (within 5 days, same amount), different (another amount), or missing.
 */
function check(a, txs, today) {
  const pays = paymentsOf(a, txs);
  const lastStatement = (txs || []).reduce((m, t) => t.date > m ? t.date : m, '');
  const out = { payments: pays.slice(-12).reverse(), expected: [], received: 0, different: 0, missing: 0, last: pays[pays.length - 1] || null, next: '', changed: null };
  if (a.every === 'once') { out.paid = pays.some(p => p.amount === a.amount || !a.amount); return out; }
  // from the first payment found (or the date given, if that's earlier), so the schedule lines up with real payments
  const start = [a.firstPay, pays[0] && pays[0].date].filter(Boolean).sort()[0] || a.from;
  if (start && a.amount) {
    const dom = Number(start.slice(8, 10)); let d = start, guard = 0;
    const used = new Set();
    while (d <= lastStatement && guard++ < 400) {
      if ((!a.from || d >= B.addDays(a.from, -5)) && (!a.to || d <= B.addDays(a.to, 5)) && diffDays(d, lastStatement) >= 3) {
        const near = pays.filter(p => !used.has(p.id) && Math.abs(diffDays(d, p.date)) <= 5).sort((x, y) => Math.abs(diffDays(d, x.date)) - Math.abs(diffDays(d, y.date)))[0];
        const state = !near ? 'missing' : near.amount === a.amount ? 'received' : 'different';
        if (near) used.add(near.id);
        out.expected.push({ date: d, state, paid: near ? near.amount : 0, paidOn: near ? near.date : '' });
        out[state]++;
      }
      d = B.step(d, a.every, dom);
    }
    let n = start; guard = 0; while (n < today && guard++ < 1000) n = B.step(n, a.every, dom);
    if (!a.to || n <= a.to) out.next = n;
    out.expected = out.expected.slice(-12);
    // the latest payment is a different amount to the award: it may have gone up or down
    if (out.last && out.last.amount !== a.amount) out.changed = { from: a.amount, to: out.last.amount, on: out.last.date };
  }
  // how far through the award, and the review
  if (a.from && a.to) out.through = Math.max(0, Math.min(100, Math.round(diffDays(a.from, today) * 100 / Math.max(1, diffDays(a.from, a.to)))));
  if (a.review) out.reviewIn = diffDays(today, a.review);
  if (a.to) out.endsIn = diffDays(today, a.to);
  out.lastStatement = lastStatement;
  return out;
}
const PER_YEAR = { week: 52, '2weeks': 26, '4weeks': 13, month: 12, quarter: 4, year: 1, once: 0 };
const yearly = (a) => (a.amount || 0) * (PER_YEAR[a.every] || 0);

/** Income in Bills & income that looks like a benefit, pension or compensation, not tracked as an award yet. */
const LOOKS = /\b(dwp|pip|universal credit|uc|esa|jsa|carer'?s allowance|attendance allowance|child benefit|hmrc|tax credit|pension|spva|veterans uk|afcs|gip|afps|edp|armed forces|state pension|dla|council tax (reduction|support)|housing benefit)\b/i;
function suggestions(regular, awards) {
  const tracked = new Set((awards || []).map(a => a.regularId).filter(Boolean));
  return (regular || []).filter(r => r.kind === 'income' && !tracked.has(r.id) && LOOKS.test(r.name + ' ' + (r.match || '')));
}
module.exports = { TYPES, EVERY, paymentsOf, check, yearly, suggestions, PER_YEAR };
