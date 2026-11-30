'use strict';
// An income and expenditure statement worked out from imported bank statements: monthly averages over whole
// months, grouped the way such statements usually are, with debts and regular bills. It's OpenSafe's own layout
// (not an official form such as the Standard Financial Statement), for CMS, benefits, debt advice or a landlord.
// Money is in pence.

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gbp = (p) => (p < 0 ? '−' : '') + '£' + (Math.abs(p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthName = (k) => new Date(k + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const longDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const GROUPS = [
  ['Home and bills', ['Rent or mortgage', 'Council tax', 'Energy', 'Water', 'Phone and internet', 'TV and subscriptions', 'Insurance', 'Home']],
  ['Living costs', ['Groceries', 'Eating out', 'Clothes', 'Health', 'Children', 'Pets', 'Gifts', 'Hobbies', 'Holidays', 'Cash']],
  ['Travel', ['Fuel and transport', 'Car and bike']]
];
const PER_MONTH = { week: 52 / 12, '2weeks': 26 / 12, '4weeks': 13 / 12, month: 1, quarter: 1 / 3, half: 1 / 6, year: 1 / 12 };

/** The figures: whole months covered by the statements (the latest `months` of them). */
function figures(b, today, months = 3) {
  const kind = Object.fromEntries(b.categories.map(c => [c.id, c.kind])), cname = Object.fromEntries(b.categories.map(c => [c.id, c.name]));
  const txs = (b.transactions || []).filter(t => t.date && Number.isFinite(t.amount));
  if (!txs.length) return null;
  const first = txs.reduce((m, t) => t.date < m ? t.date : m, '9999'), last = txs.reduce((m, t) => t.date > m ? t.date : m, '');
  const dim = (k) => new Date(Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)), 0)).getUTCDate();
  const keys = []; let k = last.slice(0, 7);
  if (Number(last.slice(8, 10)) < dim(k) - 2) k = shift(k, -1);
  const firstFull = Number(first.slice(8, 10)) > 3 ? shift(first.slice(0, 7), 1) : first.slice(0, 7);
  while (keys.length < months && k >= firstFull) { keys.unshift(k); k = shift(k, -1); }
  if (!keys.length) return { months: 0 };
  const inWin = new Set(keys), n = keys.length;
  const income = {}, spend = {}; let saved = 0;
  for (const t of txs) {
    if (!inWin.has(t.date.slice(0, 7))) continue;
    const parts = Array.isArray(t.splits) && t.splits.length ? t.splits : [{ amount: t.amount, categoryId: t.categoryId }];
    for (const p of parts) {
      const kd = kind[p.categoryId];
      if (kd === 'transfer') continue;
      if (kd === 'savings' || t.goalId) { saved -= p.amount; continue; }
      if (p.amount > 0) { const key = kd === 'income' ? (require('./budget').tidyName(t.description) || 'Income') : 'Other money in'; income[key] = (income[key] || 0) + p.amount; }
      else { const key = p.categoryId ? (cname[p.categoryId] || 'Other') : 'Not sorted into a category'; spend[key] = (spend[key] || 0) - p.amount; }
    }
  }
  const avg = (o) => Object.entries(o).map(([name, v]) => ({ name, monthly: Math.round(v / n) })).filter(x => x.monthly).sort((a, b) => b.monthly - a.monthly);
  const inc = avg(income), sp = avg(spend);
  const groups = GROUPS.map(([g, names]) => ({ name: g, lines: sp.filter(x => names.includes(x.name)) })).concat([{ name: 'Other spending', lines: sp.filter(x => !GROUPS.some(([, names]) => names.includes(x.name))) }]).filter(g => g.lines.length);
  const totalIn = inc.reduce((a, x) => a + x.monthly, 0), totalOut = sp.reduce((a, x) => a + x.monthly, 0);
  const bills = (b.regular || []).filter(r => r.kind !== 'income').map(r => ({ name: r.name, amount: r.amount, every: r.every, monthly: Math.round(r.amount * (PER_MONTH[r.every] || 1)) })).sort((a, b2) => b2.monthly - a.monthly);
  const debts = (b.debts || []).filter(d => d.balance > 0).map(d => ({ name: d.name, balance: d.balance, minimum: d.minimum || 0, apr: d.apr || '' }));
  const accounts = [...new Set(txs.filter(t => inWin.has(t.date.slice(0, 7))).map(t => t.account).filter(Boolean))];
  return { months: n, from: keys[0], to: keys[n - 1], income: inc, groups, totalIn, totalOut, saved: Math.round(saved / n), left: totalIn - totalOut - Math.round(saved / n), bills, debts, accounts,
    unsorted: (sp.find(x => x.name === 'Not sorted into a category') || {}).monthly || 0 };
}
function shift(k, n) { const d = new Date(k + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); }

function html(f, { name = '', address = '', today, withDebts = true, withBills = true, purpose = '' } = {}) {
  const row = (a, b, cls = '') => `<tr class="${cls}"><td>${a}</td><td class="n">${b}</td></tr>`;
  const css = `body{font:10.5pt/1.45 'Segoe UI',Arial,sans-serif;color:#1d2522;margin:0}h1{font-size:19pt;margin:0}h2{font-size:12.5pt;margin:18px 0 4px;color:#1f5a4e;border-bottom:1.5px solid #1f5a4e;padding-bottom:2px;page-break-after:avoid}
    .who{margin:6px 0 2px}.sub{color:#5b6762}table{border-collapse:collapse;width:100%;margin:2px 0 6px;page-break-inside:avoid}td,th{border-bottom:1px solid #d9e0dd;padding:3px 6px;text-align:left}th{font-weight:600;background:#eef3f1}
    td.n,th.n{text-align:right;white-space:nowrap}tr.g td{font-weight:600;background:#f6f8f7}tr.t td{font-weight:700;border-top:2px solid #1d2522}.big{font-size:13pt}.neg{color:#b3261e}.note{font-size:9pt;color:#5b6762;margin-top:4px}
    .sign{margin-top:26px;display:flex;gap:40px}.sign div{flex:1;border-top:1px solid #1d2522;padding-top:3px;font-size:9pt;color:#5b6762}`;
  const groups = f.groups.map(g => row(esc(g.name), gbp(g.lines.reduce((a, x) => a + x.monthly, 0)), 'g') + g.lines.map(x => row('&nbsp;&nbsp;' + esc(x.name), gbp(x.monthly))).join('')).join('');
  const EV = { week: 'a week', '2weeks': 'every 2 weeks', '4weeks': 'every 4 weeks', month: 'a month', quarter: 'every 3 months', half: 'every 6 months', year: 'a year' };
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Income and expenditure</title><style>${css}</style></head><body>
    <h1>Income and expenditure</h1>
    ${name ? `<div class="who"><b>${esc(name)}</b>${address ? '<br>' + esc(address).replace(/\n/g, ', ') : ''}</div>` : ''}
    <div class="sub">Prepared on ${longDate(today)}${purpose ? ` for ${esc(purpose)}` : ''}. Monthly averages over ${f.months} whole month${f.months === 1 ? '' : 's'} (${monthName(f.from)}${f.months > 1 ? ' to ' + monthName(f.to) : ''}), worked out from bank statements${f.accounts.length ? ` (${esc(f.accounts.join(', '))})` : ''}.</div>
    <h2>Income (a month)</h2><table>${f.income.map(x => row(esc(x.name), gbp(x.monthly))).join('') || row('None in these months', gbp(0))}${row('Total income', gbp(f.totalIn), 't')}</table>
    <h2>Spending (a month)</h2><table>${groups || row('None in these months', gbp(0))}${row('Total spending', gbp(f.totalOut), 't')}</table>
    ${f.unsorted ? `<div class="note">${gbp(f.unsorted)} a month of spending wasn't sorted into a category.</div>` : ''}
    <h2>Summary (a month)</h2><table>${row('Income', gbp(f.totalIn))}${row('Spending', gbp(f.totalOut))}${f.saved ? row('Put into savings', gbp(f.saved)) : ''}${row(f.left < 0 ? '<span class="neg">Shortfall</span>' : 'Left over', `<span class="${f.left < 0 ? 'neg' : ''} big">${gbp(Math.abs(f.left))}</span>`, 't')}</table>
    ${withBills && f.bills.length ? `<h2>Regular bills</h2><table><tr><th>Bill</th><th class="n">Amount</th><th class="n">A month</th></tr>${f.bills.map(x => `<tr><td>${esc(x.name)}</td><td class="n">${gbp(x.amount)} ${EV[x.every] || ''}</td><td class="n">${gbp(x.monthly)}</td></tr>`).join('')}</table>` : ''}
    ${withDebts && f.debts.length ? `<h2>Debts</h2><table><tr><th>Owed to</th><th class="n">Balance</th><th class="n">Monthly payment</th><th class="n">Interest</th></tr>${f.debts.map(d => `<tr><td>${esc(d.name)}</td><td class="n">${gbp(d.balance)}</td><td class="n">${gbp(d.minimum)}</td><td class="n">${d.apr !== '' ? esc(d.apr) + '%' : ''}</td></tr>`).join('')}${`<tr class="t"><td>Total</td><td class="n">${gbp(f.debts.reduce((a, d) => a + d.balance, 0))}</td><td class="n">${gbp(f.debts.reduce((a, d) => a + d.minimum, 0))}</td><td></td></tr>`}</table>` : ''}
    <div class="note">These are averages of what went in and out of the accounts listed above, so a one-off payment in these months raises its line. Moves between your own accounts are left out.</div>
    <p style="margin-top:20px">I confirm that this is a true account of my income and spending, to the best of my knowledge.</p>
    <div class="sign"><div>Signed</div><div>Date</div></div>
  </body></html>`;
}
module.exports = { figures, html };
