'use strict';
// Your spending habits, learned from your own imported statements (worked out again after every import):
// a usual month for each category, where the money goes, when it goes (the week after payday, weekends),
// how this month is going, and tips that follow from them, each with the sum it's based on.
// Only everyday spending is looked at: bills, transfers, savings and money put towards goals are left out.
// Money is in pence. Months are calendar months.

const { payeeKey } = require('./budget');
const monthKey = (d) => d.slice(0, 7);
const daysIn = (key) => new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)).getUTCDate();
const median = (a) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

function habits(b, today, hidden) {
  const cats = b.categories || [], kind = Object.fromEntries(cats.map(c => [c.id, c.kind])), cname = Object.fromEntries(cats.map(c => [c.id, c.name]));
  const all = (b.transactions || []).filter(t => t.date && Number.isFinite(t.amount));
  if (!all.length) return null;
  const first = all.reduce((m, t) => t.date < m ? t.date : m, '9999'), last = all.reduce((m, t) => t.date > m ? t.date : m, '');
  // whole months covered by the statements (the first and last count if they're nearly complete)
  const months = [];
  for (let k = monthKey(first); k <= monthKey(last); k = (() => { const d = new Date(k + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); })()) {
    if (k === monthKey(first) && Number(first.slice(8, 10)) > 3) continue;
    if (k === monthKey(last) && Number(last.slice(8, 10)) < daysIn(k) - 2) continue;
    if (k >= monthKey(today)) continue;
    months.push(k);
  }
  const use = months.slice(-6), inUse = new Set(use);
  const everyday = (t) => t.amount < 0 && !t.billId && !t.goalId && !['transfer', 'savings', 'income'].includes(kind[t.categoryId]);
  const spend = all.filter(everyday);
  const out = { months: use.length, from: use[0] || '', to: use[use.length - 1] || '', first, last, categories: [], places: [], tips: [] };
  if (!use.length) return out;
  const win = spend.filter(t => inUse.has(monthKey(t.date)));
  // a usual month for each category
  const byCat = {};
  for (const t of win) { const c = t.categoryId || ''; const m = byCat[c] = byCat[c] || {}; m[monthKey(t.date)] = (m[monthKey(t.date)] || 0) - t.amount; }
  const nowKey = monthKey(today), live = last >= nowKey + '-01'; // this month's spending is only known if a statement reaches into it
  const dayNow = Number(today.slice(8, 10)), dim = daysIn(nowKey);
  for (const [c, m] of Object.entries(byCat)) {
    const usual = median(use.map(k => m[k] || 0));
    if (usual < 500) continue; // under £5 a month: not worth a line
    const row = { id: c, name: c ? (cname[c] || 'Other') : 'No category', usual };
    if (live) { row.soFar = -spend.filter(t => (t.categoryId || '') === c && monthKey(t.date) === nowKey).reduce((a, t) => a + t.amount, 0); row.pace = dayNow >= 7 ? Math.round(row.soFar / Math.min(dayNow, Number(last.slice(8, 10)) || dayNow) * dim) : null; }
    out.categories.push(row);
  }
  out.categories.sort((a, b) => b.usual - a.usual);
  out.usualTotal = out.categories.reduce((a, r) => a + r.usual, 0);
  // where the money goes
  const byPlace = {};
  for (const t of win) { const k = payeeKey(t.description); if (k.length < 3) continue; const p = byPlace[k] = byPlace[k] || { key: k, name: String(t.description).split(' — ')[0].replace(/\s+\S*\d\S*/g, '').trim().slice(0, 40), total: 0, count: 0, category: cname[t.categoryId] || '' }; p.total -= t.amount; p.count++; }
  out.places = Object.values(byPlace).map(p => ({ name: p.name, category: p.category, perMonth: Math.round(p.total / use.length), visits: Math.round(p.count / use.length * 10) / 10, average: Math.round(p.total / p.count) }))
    .filter(p => p.perMonth >= 1000).sort((a, b) => b.perMonth - a.perMonth).slice(0, 8);
  // when: the week after payday, and weekends
  const total = win.reduce((a, t) => a - t.amount, 0);
  const income = all.filter(t => t.amount > 0 && (kind[t.categoryId] === 'income' || (!t.categoryId && t.amount >= 30000)) && inUse.has(monthKey(t.date)));
  const paydays = use.map(k => income.filter(t => monthKey(t.date) === k).sort((a, b) => b.amount - a.amount)[0]).filter(Boolean).map(t => t.date);
  if (paydays.length >= 2 && total > 0) {
    const after = win.filter(t => paydays.some(p => { const d = dayDiff(p, t.date); return d >= 0 && d <= 6; })).reduce((a, t) => a - t.amount, 0);
    out.payday = { share: Math.round(after * 100 / total), days: Math.round(median(paydays.map(p => Number(p.slice(8, 10))))) };
  }
  if (total > 0) out.weekend = Math.round(win.filter(t => [0, 6].includes(new Date(t.date + 'T00:00:00Z').getUTCDay())).reduce((a, t) => a - t.amount, 0) * 100 / total);
  const catNamed = (n) => cats.find(c => c.name.toLowerCase() === n.toLowerCase());
  const countIn = (c) => c ? win.filter(t => t.categoryId === c.id).length / use.length : 0;
  const eat = catNamed('Eating out'), groc = catNamed('Groceries');
  const eatUsual = eat ? (out.categories.find(r => r.id === eat.id) || {}).usual || 0 : 0;
  if (eat) out.eatingOut = { perMonth: eatUsual, times: Math.round(countIn(eat) * 10) / 10 };
  if (groc) { const g = win.filter(t => t.categoryId === groc.id); out.groceries = { trips: Math.round(g.length / use.length * 10) / 10, average: g.length ? Math.round(-g.reduce((a, t) => a + t.amount, 0) / g.length) : 0, small: g.filter(t => -t.amount < 1500).length / use.length }; }

  // tips that follow from them
  const tips = [], add = (t) => { if (!(hidden && hidden[t.key] && hidden[t.key] > today)) tips.push(t); };
  if (eat && out.eatingOut.times >= 4 && eatUsual >= 4000) add({ key: 'eatout', title: 'Eating out and takeaways', text: `About ${out.eatingOut.times} times a month, usually ${gbpS(eatUsual)} a month. Cutting it by a third would save about ${gbpS(Math.round(eatUsual / 3 * 12))} a year.`, yearly: Math.round(eatUsual / 3 * 12) });
  if (out.groceries && out.groceries.trips >= 12) { const topUp = Math.round(-win.filter(t => groc && t.categoryId === groc.id && -t.amount < 1500).reduce((a, t) => a + t.amount, 0) / use.length);
    add({ key: 'grocerytrips', title: 'Lots of trips for food', text: `About ${out.groceries.trips} food shops a month, ${gbpS(out.groceries.average)} on average${topUp ? `, including about ${gbpS(topUp)} a month in small top-up shops under £15` : ''}. A weekly shop from a list means fewer top-ups${topUp ? `: half as many would save about ${gbpS(Math.round(topUp / 2 * 12))} a year` : ''}.`, yearly: topUp ? Math.round(topUp / 2 * 12) : 0 }); }
  if (out.payday && out.payday.share >= 40) add({ key: 'payday', title: 'Most of it goes in the week after payday', text: `${out.payday.share}% of your everyday spending is in the 7 days after money comes in (an even spread would be about 23%). Moving what you mean to save on payday itself, before it's spent, and spending from what's left, usually helps.`, yearly: 0 });
  if (out.weekend != null && out.weekend >= 50) add({ key: 'weekend', title: 'Weekends cost the most', text: `${out.weekend}% of your everyday spending is on Saturdays and Sundays (two days out of seven would be about 29%). Deciding a weekend amount in advance is one way to keep it in check.`, yearly: 0 });
  for (const r of out.categories) if (r.pace != null && r.usual >= 2000 && r.pace > r.usual * 1.2 && r.pace - r.usual >= 3000) add({ key: 'pace:' + r.id + ':' + nowKey, title: `${r.name} is running high this month`, text: `${gbpS(r.soFar)} so far, on course for about ${gbpS(r.pace)} against your usual ${gbpS(r.usual)}.`, yearly: 0, category: r.id });
  const top = out.places[0];
  if (top && out.places.length >= 3 && out.usualTotal && top.perMonth * 100 / out.usualTotal >= 20) add({ key: 'top:' + payeeKey(top.name), title: `${top.name} takes ${Math.round(top.perMonth * 100 / out.usualTotal)}% of your everyday spending`, text: `About ${gbpS(top.perMonth)} a month over ${top.visits} visits (${gbpS(top.average)} a time). Spending 10% less there would save about ${gbpS(Math.round(top.perMonth * 0.1 * 12))} a year.`, yearly: Math.round(top.perMonth * 0.1 * 12) });
  out.tips = tips;
  return out;
}
const gbpS = (p) => '£' + (Math.abs(p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 0, maximumFractionDigits: 0 });

/** The habits as plain text, for the secretary. */
function habitsText(h, check) {
  if (!h || !h.months) return '';
  const gbp = (p) => '£' + (Math.abs(p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const L = [`From ${h.months} whole month${h.months === 1 ? '' : 's'} of bank statements (${h.from} to ${h.to}), everyday spending only (bills, transfers and savings left out).`,
    `Usual month in all: ${gbp(h.usualTotal)}.`, 'By category (usual month' + (h.categories.some(r => r.pace != null) ? '; this month so far, and on course for' : '') + '):',
    ...h.categories.map(r => `- ${r.name}: ${gbp(r.usual)}${r.soFar != null ? `; ${gbp(r.soFar)} so far${r.pace != null ? `, on course for ${gbp(r.pace)}` : ''}` : ''}`),
    'Where the money goes (a month):', ...h.places.map(p => `- ${p.name}${p.category ? ` (${p.category})` : ''}: ${gbp(p.perMonth)} a month, ${p.visits} visit${p.visits === 1 ? '' : 's'} a month, ${gbp(p.average)} a time`)];
  if (h.payday) L.push(`Share of everyday spending in the 7 days after money comes in: ${h.payday.share}%.`);
  if (h.weekend != null) L.push(`Share on Saturdays and Sundays: ${h.weekend}%.`);
  if (h.eatingOut) L.push(`Eating out: ${h.eatingOut.times} times a month, ${gbp(h.eatingOut.perMonth)}.`);
  if (h.groceries) L.push(`Food shops: ${h.groceries.trips} a month, ${gbp(h.groceries.average)} on average.`);
  if (check) {
    if (check.leftover) L.push(`Left over at the end of the month, on average: ${gbp(check.leftover.perMonth)} (over ${check.leftover.months} months).`);
    if (check.fees && check.fees.list) L.push(`Bank charges and interest: about ${gbp(check.fees.perYear)} a year.`);
    for (const r of (check.rising || []).slice(0, 5)) L.push(`Going up: ${r.name} from ${gbp(r.was)} to ${gbp(r.now)} a month.`);
    for (const r of (check.bills || []).slice(0, 8)) L.push(`Bill: ${r.name}, ${gbp(r.yearly)} a year${r.risen ? `, up ${r.risen.pct}%` : ''}${r.subscription ? ' (subscription)' : ''}.`);
  }
  return L.join('\n');
}
module.exports = { habits, habitsText, median };
