'use strict';
// Bills & budget: the sums, kept apart from storage so they can be tested on their own.
// Money is held in pence (whole numbers) so totals never drift.

const DEFAULT_CATEGORIES = [
  ['Income', 0, 'income'], ['Rent or mortgage', 0], ['Council tax', 0], ['Energy', 0], ['Water', 0], ['Phone and internet', 0],
  ['TV and subscriptions', 0], ['Insurance', 0], ['Groceries', 0], ['Eating out', 0], ['Fuel and transport', 0],
  ['Car and bike', 0], ['Pets', 0], ['Health', 0], ['Clothes', 0], ['Home', 0], ['Children', 0], ['Gifts', 0],
  ['Holidays', 0], ['Hobbies', 0], ['Cash', 0], ['Savings', 0, 'savings'], ['Transfers', 0, 'transfer'], ['Other', 0]
].map(([name, limit, kind], i) => ({ id: 'c' + (i + 1), name, limit, kind: kind || 'spend' }));

const EVERY = { week: 'Every week', '2weeks': 'Every 2 weeks', '4weeks': 'Every 4 weeks', month: 'Every month', quarter: 'Every 3 months', half: 'Every 6 months', year: 'Every year' };

const iso = (d) => d.toISOString().slice(0, 10);
const asDate = (s) => new Date(String(s).slice(0, 10) + 'T00:00:00Z');
function addMonthsKeep(s, n, day) {
  const d = asDate(s), y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return iso(new Date(Date.UTC(y, m, Math.min(day || d.getUTCDate(), last))));
}
/** The date after `s` for a payment that repeats `every`; `day` keeps a 31st as the month's last day rather than drifting. */
function step(s, every, day) {
  const d = asDate(s);
  switch (every) {
    case 'week': d.setUTCDate(d.getUTCDate() + 7); return iso(d);
    case '2weeks': d.setUTCDate(d.getUTCDate() + 14); return iso(d);
    case '4weeks': d.setUTCDate(d.getUTCDate() + 28); return iso(d);
    case 'quarter': return addMonthsKeep(s, 3, day);
    case 'half': return addMonthsKeep(s, 6, day);
    case 'year': return addMonthsKeep(s, 12, day);
    default: return addMonthsKeep(s, 1, day);
  }
}
/** Every date a regular payment falls on between from and to (inclusive). */
function occurrences(r, from, to) {
  if (!r.next) return [];
  const out = [], day = asDate(r.next).getUTCDate();
  let d = r.next, guard = 0;
  // walk back from `next` is not needed: `next` is the next one due, so start there
  while (d <= to && guard++ < 1000) {
    if (d >= from && (!r.ends || d <= r.ends)) out.push(d);
    d = step(d, r.every, day);
  }
  return out;
}
/** Roughly what a regular payment costs per month, for the plan (weeks are 52/12 a month). */
function monthly(r) {
  const a = Math.abs(r.amount || 0);
  return Math.round({ week: a * 52 / 12, '2weeks': a * 26 / 12, '4weeks': a * 13 / 12, month: a, quarter: a / 3, half: a / 6, year: a / 12 }[r.every] ?? a);
}

/** Which category a transaction belongs in, from your rules (first match wins; longer rules are tried first). */
function categorise(desc, rules) {
  const d = String(desc || '').toLowerCase();
  const sorted = (rules || []).slice().sort((a, b) => b.text.length - a.text.length);
  const r = sorted.find(x => x.text && d.includes(x.text.toLowerCase()));
  return r ? r.categoryId : '';
}
/** A sensible rule from a transaction description: the payee part, without masked numbers or dates. */
// services that do the same job: paying for two of them may be one too many
const SAME_JOB = [
  ['TV and film streaming', /\b(netflix|disney\s*\+?|disney plus|prime video|amazon prime|now tv|nowtv|apple tv|paramount|britbox|discovery\+|discovery plus|itvx premium|dazn|tnt sports)\b/i],
  ['music streaming', /\b(spotify|apple music|youtube music|youtube premium|amazon music|deezer|tidal)\b/i],
  ['cloud storage', /\b(icloud|google one|google storage|dropbox|onedrive|microsoft 365|office 365)\b/i],
  ['breakdown cover', /\b(rac|aa membership|the aa\b|green flag|start rescue)\b/i],
  ['phone or gadget insurance', /\b(gadget cover|phone insurance|protect your bubble|insurance2go|loveit coverit|so-sure)\b/i]
];
/**
 * Possibly paying twice for the same thing: two regular payments to the same place, the same subscription from two
 * accounts, or two services that do the same job (two music services). These are things to check, not mistakes.
 */
function payingTwice(b, today) {
  const out = [], live = (b.regular || []).filter(r => r.kind !== 'income' && !r.cancelled && (!r.ends || r.ends >= today));
  const yearly = (r) => Math.round((r.amount || 0) * (PER_YEAR[r.every || 'month'] || 12));
  const key = (r) => ruleText(r.match || r.name).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length >= 3)[0] || '';
  // 1. two regular payments to the same place
  const byKey = {};
  for (const r of live) { const k = key(r); if (k) (byKey[k] = byKey[k] || []).push(r); }
  for (const list of Object.values(byKey)) if (list.length > 1) out.push({ kind: 'same', title: `${list.length} regular payments to ${list[0].name.split(' ')[0]}`, names: list.map(r => r.name), ids: list.map(r => r.id), perYear: list.slice(1).reduce((t, r) => t + yearly(r), 0) });
  // 2. the same subscription paid from two accounts in the last 2 months
  const recent = (b.transactions || []).filter(t => t.amount < 0 && t.date >= addDays(today, -62) && t.date <= today);
  const acc = {};
  for (const t of recent) { const k = ruleText(t.description).toLowerCase(); if (!k || !t.account) continue; ((acc[k] = acc[k] || { name: ruleText(t.description), accounts: {} }).accounts[t.account] = -t.amount); }
  for (const g of Object.values(acc)) {
    const accs = Object.keys(g.accounts); if (accs.length < 2) continue;
    if (!SAME_JOB.some(([, re]) => re.test(g.name)) && !live.some(r => r.subscription && key(r) && g.name.toLowerCase().includes(key(r)))) continue; // only for subscriptions
    out.push({ kind: 'accounts', title: `${g.name} from ${accs.length} accounts`, names: accs, amounts: accs.map(a => g.accounts[a]), perYear: Math.min(...Object.values(g.accounts)) * 12 });
  }
  // 3. services that do the same job, from your regular payments (or, with none set up, the last 2 months' payments)
  const names = live.length ? live.map(r => ({ name: r.name, text: r.name + ' ' + (r.match || ''), yearly: yearly(r) })) : Object.values(acc).map(g => ({ name: g.name, text: g.name, yearly: Math.min(...Object.values(g.accounts)) * 12 }));
  for (const [job, re] of SAME_JOB) {
    const hits = names.filter(n => re.test(n.text));
    const firms = new Set(hits.map(n => (n.text.match(re) || [''])[0].toLowerCase().replace(/\s+/g, ' ')));
    if (hits.length > 1 && firms.size > 1) out.push({ kind: 'job', title: `${hits.length} ${job} services`, names: hits.map(n => n.name), perYear: Math.min(...hits.map(n => n.yearly)) });
  }
  return out;
}
function ruleText(desc) {
  const first = String(desc || '').split(' — ')[0];
  return first.replace(/••••\d{4}/g, '').replace(/\b\d[\d/.:-]*\b/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** Does this transaction look like this regular payment? Its matching text, the right direction, and (if set) within a week of a due date. */
function matchesRegular(t, r) {
  if (!r.match || !String(t.description || '').toLowerCase().includes(r.match.toLowerCase())) return false;
  return r.kind === 'income' ? t.amount > 0 : t.amount < 0;
}

/** A transaction's parts: its splits if it has them, otherwise itself. */
const parts = (t) => Array.isArray(t.splits) && t.splits.length ? t.splits.map(x => ({ amount: x.amount, categoryId: x.categoryId || '' })) : [{ amount: t.amount, categoryId: t.categoryId || '' }];
/** Is a date in a period? A period is 'YYYY-MM' (a calendar month) or { from, to } (from inclusive, to exclusive). */
const inPeriod = (d, p) => typeof p === 'string' ? d.startsWith(p) : d >= p.from && d < p.to;

/** A period's totals. Transfers (between your own accounts) count in nothing; savings count as saved. */
function monthSummary(txs, categories, month) {
  const kind = Object.fromEntries(categories.map(c => [c.id, c.kind]));
  const by = {};
  let income = 0, spend = 0, saved = 0, uncategorised = 0;
  for (const tx of txs) {
    if (!inPeriod(tx.date, month)) continue;
    for (const t of parts(tx)) {
    const k = kind[t.categoryId];
    if (k === 'transfer') continue;
    if (k === 'savings') { saved -= t.amount; continue; }
    if (!t.categoryId) uncategorised++;
    if (t.amount > 0 && (k === 'income' || !k)) { income += t.amount; continue; }
    if (k === 'income') { income += t.amount; continue; }
    spend -= t.amount; // refunds in a spend category reduce that category
    by[t.categoryId || ''] = (by[t.categoryId || ''] || 0) - t.amount;
    }
  }
  return { income, spend, saved, left: income - spend - saved, by, uncategorised };
}

/** Price changes: when a regular payment's amount differs from the last time, note it. Returns the history entry or null. */
function priceChange(r, t) {
  const was = Math.abs(r.amount || 0), now = Math.abs(t.amount);
  if (!was || was === now) return null;
  return { date: t.date, from: was, to: now };
}

// ---------- savings goals ----------
const monthsBetween = (a, b) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));
/**
 * Where a goal stands. Saved = money you've added by hand (can be minus, for money taken out) plus
 * transactions put towards it (money leaving your account counts as saved).
 * Monthly need: what's still to save spread over the months left, counting this month, up to and including the target month.
 */
function goalStatus(g, txs, today) {
  const month = today.slice(0, 7);
  const added = (g.money || []).reduce((t, m) => t + m.amount, 0);
  const fromTx = (txs || []).filter(t => t.goalId === g.id).reduce((t, x) => t - x.amount, 0);
  const saved = added + fromTx;
  const left = Math.max(0, g.target - saved);
  const monthsLeft = g.by ? Math.max(1, monthsBetween(month, g.by.slice(0, 7)) + 1) : 0;
  const need = monthsLeft ? Math.ceil(left / monthsLeft) : 0;
  // average put in over the last 3 full months, from dated entries
  const from = (() => { const d = new Date(month + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 3); return d.toISOString().slice(0, 7); })();
  // a goal started recently is averaged over the full months it has existed, not 3; "saved already" isn't a month's saving
  // made part-way through a month: start from the next full month
  const made = (g.createdAt || '').slice(0, 10);
  const started = !made ? '' : made.slice(8, 10) === '01' ? made.slice(0, 7) : (() => { const d = new Date(made.slice(0, 7) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); })();
  const first = started && started > from ? started : from;
  const span = Math.min(3, monthsBetween(first, month));
  const inRange = (d) => d && d.slice(0, 7) >= first && d.slice(0, 7) < month;
  const recent = (g.money || []).filter(m => !m.start && inRange(m.date)).reduce((t, m) => t + m.amount, 0) + (txs || []).filter(t => t.goalId === g.id && inRange(t.date)).reduce((t, x) => t - x.amount, 0);
  const avg3 = span > 0 ? Math.round(recent / span) : 0;
  const pastDate = g.by && g.by < today;
  const state = saved >= g.target ? 'done' : pastDate ? 'late' : !g.by ? 'open' : span <= 0 ? 'new' : avg3 >= need ? 'ontrack' : 'behind';
  return { saved, left, monthsLeft, need, avg3, avgMonths: Math.max(0, span), pct: g.target ? Math.min(100, Math.floor(saved / g.target * 100)) : 0, state };
}

/**
 * The month's plan: regular income, then for each spending category the larger of its limit and the bills filed in it,
 * then bills with no category, then what your savings goals need. What's left is unplanned.
 */
function plan(b, today) {
  const cats = b.categories || [], reg = b.regular || [];
  const income = reg.filter(r => r.kind === 'income' && (!r.ends || r.ends >= today)).reduce((t, r) => t + monthly(r), 0);
  const bills = reg.filter(r => r.kind !== 'income' && (!r.ends || r.ends >= today));
  const lines = [];
  for (const c of cats.filter(c => c.kind === 'spend')) {
    const inCat = bills.filter(r => r.categoryId === c.id).reduce((t, r) => t + monthly(r), 0);
    const amt = Math.max(c.limit || 0, inCat);
    if (amt) lines.push({ categoryId: c.id, name: c.name, amount: amt, bills: inCat, limit: c.limit || 0 });
  }
  const loose = bills.filter(r => !r.categoryId || !cats.some(c => c.id === r.categoryId && c.kind === 'spend'));
  for (const r of loose) lines.push({ billId: r.id, name: r.name, amount: monthly(r), bills: monthly(r), limit: 0 });
  const spend = lines.reduce((t, l) => t + l.amount, 0);
  const goals = (b.goals || []).filter(g => !g.done).map(g => ({ id: g.id, name: g.name, amount: goalStatus(g, b.transactions, today).need })).filter(g => g.amount);
  const toGoals = goals.reduce((t, g) => t + g.amount, 0);
  return { income, lines, spend, goals, toGoals, left: income - spend - toGoals };
}


// ---------- budget periods: calendar months, or payday to payday ----------
const iso2 = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);
/**
 * The period a budget "month" covers. settings.monthStart: { day: 1-28 or 'last', weekend: 'before' | 'after' | '' }.
 * key 'YYYY-MM' is the month the period starts in. With day 1 and no weekend rule it is the calendar month.
 */
function periodStart(key, ms) {
  const y = Number(key.slice(0, 4)), m = Number(key.slice(5, 7)) - 1;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const day = !ms || !ms.day ? 1 : ms.day === 'last' ? last : Math.min(Number(ms.day), last);
  const d = new Date(Date.UTC(y, m, day));
  const wd = d.getUTCDay();
  if (ms && ms.weekend === 'before' && (wd === 0 || wd === 6)) d.setUTCDate(d.getUTCDate() - (wd === 6 ? 1 : 2));
  if (ms && ms.weekend === 'after' && (wd === 0 || wd === 6)) d.setUTCDate(d.getUTCDate() + (wd === 6 ? 2 : 1));
  return d.toISOString().slice(0, 10);
}
const nextKey = (key, n = 1) => { const d = new Date(key + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
function period(key, ms) {
  const from = periodStart(key, ms), to = periodStart(nextKey(key), ms);
  const last = new Date(Date.parse(to + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
  return { key, from, to, last, calendar: !ms || ((!ms.day || ms.day === 1) && !ms.weekend) };
}
/** Which period a date is in. */
function periodOf(date, ms) {
  let key = date.slice(0, 7);
  if (date < periodStart(key, ms)) key = nextKey(key, -1);
  else if (date >= periodStart(nextKey(key), ms)) key = nextKey(key);
  return key;
}

// ---------- carry-over (rollover) ----------
/**
 * For categories with carry-over on: what's left from earlier periods is added to this period's limit
 * (overspending takes it away). Counting starts at the period carry-over was turned on in.
 * spentBy(key) gives { categoryId: spent } for a period. Returns { categoryId: carried } for `key`.
 */
function carried(categories, key, spentBy) {
  const out = {};
  for (const c of categories) {
    if (c.kind !== 'spend' || !c.rollover || !c.rolloverFrom || key <= c.rolloverFrom) continue;
    let carry = 0, k = c.rolloverFrom, guard = 0;
    while (k < key && guard++ < 240) { carry += (c.limit || 0) - ((spentBy(k) || {})[c.id] || 0); k = nextKey(k); }
    out[c.id] = carry;
  }
  return out;
}

// ---------- accounts and balances ----------
/**
 * The latest balance of each account, from the balance column of its imported transactions.
 * On the last day there can be several transactions in any order: the closing one is the one no other transaction follows on from.
 */
function accountBalances(txs) {
  const by = {};
  for (const t of txs) { if (t.balance == null || !Number.isFinite(t.balance)) continue; const a = t.account || 'Account'; (by[a] = by[a] || []).push(t); }
  const out = {};
  for (const [a, list] of Object.entries(by)) {
    const lastDate = list.reduce((m, t) => t.date > m ? t.date : m, '');
    const day = list.filter(t => t.date === lastDate);
    // t is followed by u when u's balance before it (u.balance - u.amount) equals t's balance
    const closing = day.filter(t => !day.some(u => u !== t && u.balance - u.amount === t.balance));
    const pick = closing.length === 1 ? closing[0] : day[day.length - 1];
    out[a] = { balance: pick.balance, date: lastDate, sure: closing.length === 1 };
  }
  // the latest payment of any kind in each account: a balance much older than that is out of date
  for (const t of txs) { const a = t.account || 'Account'; if (out[a] && (!out[a].latest || t.date > out[a].latest)) out[a].latest = t.date; }
  return out;
}

/**
 * Day by day from the latest statement: start balance, plus regular income, minus regular bills,
 * minus everyday spending if given (pence a day). Returns { start, from, days: [{ date, balance, items }], low, lowDate, short }.
 */
function forecast({ start, from, to, regular, daily = 0, buffer = 0, today = '' }) {
  const ev = {};
  for (const r of regular || []) for (const d of occurrences(r, addDays(from, 1), to)) (ev[d] = ev[d] || []).push({ name: r.name, amount: r.kind === 'income' ? r.amount : -r.amount });
  const days = [];
  // days between the statement and today still change the balance, but the low point and warning only look ahead
  let bal = start, low = Infinity, lowDate = '', firstShort = '';
  if (!today || today <= from) { low = start; lowDate = from; }
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) {
    const items = ev[d] || [];
    bal += items.reduce((t, x) => t + x.amount, 0) - daily;
    if (today && d < today) continue;
    if (bal < low) { low = bal; lowDate = d; }
    if (!firstShort && bal < buffer) firstShort = d;
    days.push({ date: d, balance: Math.round(bal), items });
  }
  return { start, from, to, days, low: Math.round(low), lowDate, short: firstShort };
}
/**
 * Safe to spend until payday: the balance at the end of your latest statement, plus income and minus bills due before
 * the next payday, minus your buffer, and minus the everyday spending that has probably happened since the statement
 * (your daily average for the days it doesn't cover). Shared over the days left. Without regular income, until the
 * end of the month.
 */
function safeToSpend({ start, from, regular, daily = 0, buffer = 0, today }) {
  const incomes = (regular || []).filter(r => r.kind === 'income');
  let payday = '';
  for (const r of incomes) for (const d of occurrences(r, addDays(today, 1), addDays(today, 62))) { if (!payday || d < payday) payday = d; break; }
  const untilEnd = !payday;
  if (!payday) { const d = new Date(today + 'T00:00:00Z'); payday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10); }
  const eve = addDays(payday, -1);
  const fc = forecast({ start, from, to: eve > from ? eve : from, regular, daily: 0, today });
  const atEve = fc.days.length ? fc.days[fc.days.length - 1].balance : start;
  const gap = Math.max(0, Math.round((Date.parse(today) - Date.parse(from)) / 864e5) - 1); // whole days since the statement, before today
  const since = daily * gap;
  const days = Math.max(1, Math.round((Date.parse(payday) - Date.parse(today)) / 864e5));
  const left = atEve - buffer - since;
  const bills = [];
  for (const r of regular || []) if (r.kind !== 'income') for (const d of occurrences(r, today, eve)) bills.push({ date: d, name: r.name, amount: r.amount, id: r.id });
  bills.sort((a, b) => a.date.localeCompare(b.date));
  // more than 6 weeks since the statement: guessing what's been spent since would be a guess, not a figure
  const stale = gap > 42;
  return { stale, payday, untilEnd, days, left, perDay: Math.floor(left / days), billsTotal: bills.reduce((t, x) => t + x.amount, 0), bills, since, gap, from, buffer };
}
/** Regular bills and income due in the next `n` days (today included). */
function dueSoon(regular, today, n = 7) {
  const out = [];
  for (const r of regular || []) for (const d of occurrences(r, today, addDays(today, n - 1))) out.push({ date: d, name: r.name, amount: r.amount, kind: r.kind, id: r.id });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
function addDays(s, n) { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
/** Average everyday spending a day over the last `days` days: spending not matched to a regular bill, not transfers or savings. */
function dailySpend(txs, categories, today, days = 90) {
  const kind = Object.fromEntries(categories.map(c => [c.id, c.kind]));
  const from = addDays(today, -days);
  let tot = 0;
  for (const tx of txs) {
    if (tx.date < from || tx.date >= today || tx.billId) continue;
    for (const t of parts(tx)) { const k = kind[t.categoryId]; if (k === 'transfer' || k === 'savings' || k === 'income' || t.amount >= 0) continue; tot -= t.amount; }
  }
  return Math.round(tot / days);
}

// ---------- finding regular payments ----------
const PER_YEAR = { week: 52, '2weeks': 26, '4weeks': 13, month: 12, quarter: 4, half: 2, year: 1 };
const EVERY_DAYS = [['week', 7, 1], ['2weeks', 14, 2], ['4weeks', 28, 2], ['month', 30.4, 4], ['quarter', 91, 7], ['half', 182, 10], ['year', 365, 10]];
/**
 * Payments that repeat but aren't one of your regular bills or income yet. Groups by payee, then looks for a steady gap.
 * Needs 3 payments (2 for yearly ones, which are seen less often). Ignores transfers and savings.
 */
/** Who a payment is to or from, for grouping: the payee part, without numbers or references that change each time
 *  ("SKY DIGITAL REF X3Y" and "SKY DIGITAL REF X4Y" are the same bill). */
function payeeKey(desc) {
  return String(desc || '').split(' — ')[0].replace(/••••\d{4}/g, ' ').toLowerCase().split(/\s+/).filter(w => w && !/\d/.test(w)).join(' ').replace(/[^a-z& ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
/** The words every one of these payments starts with (stopping at the first word with a number in it), to match future ones. */
/** A tidy name for a bill or income: no bank wording ("Bank credit", "Direct debit"), card numbers or reference codes.
 *  "Bank credit JS••••3744A DWP PIP ••••1356" → "DWP PIP". */
const BANK_WORDS = /^(bank credit|bank giro credit|credit|direct debit|dd|ddr|standing order|so|faster payments? (in|out|received|sent)?|faster payment|fpi|fpo|bgc|bacs|card payment( to)?|card purchase|contactless|payment to|payment from|transfer (to|from)|to|from|pos|visa|debit card|online banking|mobile payment)\b[\s:.-]*/i;
function tidyName(desc) {
  let parts = String(desc || '').split(' — ').map(x => x.trim()).filter(Boolean);
  const clean = (x) => { let t = x.split(/\s+/).filter(w => w && !w.includes('•') && (w.match(/\d/g) || []).length < 2 && !/^[^a-z&]+$/i.test(w)).join(' ');
    for (let i = 0; i < 4; i++) { const n = t.replace(BANK_WORDS, ''); if (n === t) break; t = n; }
    t = t.replace(/(\s+(on|at|ref|reference|to|from|via))+$/i, '');
    return t.replace(/[\s,.;:*#/-]+$/, '').replace(/^[\s,.;:*#/-]+/, '').trim(); };
  for (const p of parts) { const t = clean(p); if (t.length >= 2) return t.slice(0, 60); }
  return String(desc || '').slice(0, 60);
}
/** Dates in an import that don't fit the rest (years away from the others, or in the future): often read wrongly. */
function oddDates(txs, today) {
  const ds = txs.map(t => t.date).filter(Boolean).sort(); if (ds.length < 3) return [];
  const mid = ds[Math.floor(ds.length / 2)], far = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
  return txs.filter(t => t.date && (far(t.date, mid) > 400 || (today && t.date > addDays(today, 3))));
}
function commonStart(list) {
  const words = list.map(t => String(t.description || '').split(' — ')[0].replace(/••••\d{4}/g, ' ').split(/\s+/).filter(Boolean));
  const out = [];
  for (let i = 0; i < 12; i++) {
    const w = words[0][i]; if (!w || /\d/.test(w)) break;
    if (!words.every(x => (x[i] || '').toLowerCase() === w.toLowerCase())) break;
    out.push(w);
  }
  return out.join(' ').slice(0, 40);
}
function findRegular(txs, categories, regular, today) {
  const kind = Object.fromEntries(categories.map(c => [c.id, c.kind]));
  const known = (regular || []).filter(r => r.match).map(r => payeeKey(r.match)).filter(k => k.length >= 3);
  // how far each account's statements go: a bill isn't "stopped" just because the latest statement is a few weeks old
  const upTo = {}; let latest = '';
  for (const t of txs) { const a = t.account || ''; if (!upTo[a] || t.date > upTo[a]) upTo[a] = t.date; if (t.date > latest) latest = t.date; }
  const groups = {};
  for (const t of txs) {
    if (t.billId || kind[t.categoryId] === 'transfer' || kind[t.categoryId] === 'savings' || t.goalId) continue;
    const key = payeeKey(t.description);
    if (key.length < 3 || known.some(k => key.includes(k) || k.includes(key))) continue;
    const gk = key + (t.amount > 0 ? '+' : '-');
    const g = groups[gk] = groups[gk] || { key, income: t.amount > 0, list: [] };
    g.list.push(t);
  }
  const out = [];
  for (const g of Object.values(groups)) {
    const list = g.list.slice().sort((a, b) => a.date.localeCompare(b.date));
    // one per day at most (two coffees on one day aren't two bills)
    const dates = [...new Set(list.map(t => t.date))];
    if (dates.length < 2) continue;
    const gaps = dates.slice(1).map((d, i) => Math.round((Date.parse(d) - Date.parse(dates[i])) / 864e5));
    const med = gaps.slice().sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
    // the nearest of weekly, fortnightly, four-weekly, monthly…: a 30-day gap is monthly, not four-weekly
    const fit = EVERY_DAYS.filter(([, n, tol]) => Math.abs(med - n) <= tol).sort((a, b) => Math.abs(med - a[1]) / a[1] - Math.abs(med - b[1]) / b[1])[0];
    if (!fit) continue;
    const [every, n, tol] = fit;
    if (dates.length < (every === 'year' || every === 'half' ? 2 : 3)) continue;
    // a payment moved by a weekend or bank holiday, or one month missed, is allowed once (with four or more payments)
    let off;
    if (every === 'month') {
      // monthly ones land on about the same day of the month (the 31st and the 1st are a day apart); a gap may be 24–38 days
      const ds = dates.map(d => Number(d.slice(8, 10))), mid = ds.slice().sort((a, b) => a - b)[Math.floor(ds.length / 2)];
      const away = (d) => { const x = Math.abs(d - mid); return Math.min(x, 31 - x); };
      const bad = new Set(ds.map((d, i) => away(d) > 6 ? i : -1).filter(i => i >= 0));
      gaps.forEach((x, i) => { if ((x < 24 || x > 38) && !bad.has(i) && !bad.has(i + 1)) bad.add(i + 1); });
      off = bad.size;
    } else off = gaps.filter(x => Math.abs(x - n) > tol).length;
    if (off > (dates.length >= 4 ? 1 : 0)) continue;
    const last = list[list.length - 1];
    const amounts = list.map(t => Math.abs(t.amount));
    const same = amounts.every(a => a === amounts[0]);
    let next = last.date; const day = Number(last.date.slice(8, 10)); let guard = 0;
    do { next = step(next, every, day); } while (next < today && guard++ < 400);
    // still going? judged at the end of that account's statements, not today
    const asOf = [upTo[last.account || ''] || latest, today].sort()[0];
    const overdueBy = Math.round((Date.parse(asOf) - Date.parse(step(last.date, every, day))) / 864e5);
    if (overdueBy > Math.max(10, n * 0.5)) continue;
    const cats = {}; for (const t of list) if (t.categoryId) cats[t.categoryId] = (cats[t.categoryId] || 0) + 1;
    const categoryId = Object.entries(cats).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const match = commonStart(list) || ruleText(last.description);
    const name = tidyName(match) || tidyName(last.description) || match;
    out.push({ key: g.key, name, kind: g.income ? 'income' : 'bill', every, amount: Math.abs(last.amount), same, low: Math.min(...amounts), high: Math.max(...amounts),
      count: dates.length, first: dates[0], last: last.date, next, match: match.slice(0, 40), categoryId, yearly: Math.abs(last.amount) * PER_YEAR[every] });
  }
  return out.sort((a, b) => b.yearly - a.yearly);
}

// ---------- yearly and irregular costs ----------
/**
 * Bills that don't come every month (quarterly, six-monthly, yearly): what to put aside each month for them,
 * and how much should be put aside by now for the next one (the share of the gap since the last one that has passed).
 */
function sinking(regular, today) {
  const GAP = { quarter: 3, half: 6, year: 12 };
  return (regular || []).filter(r => r.kind !== 'income' && GAP[r.every] && r.next && (!r.ends || r.ends >= today)).map(r => {
    const months = GAP[r.every];
    const prev = (() => { const d = new Date(r.next + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - months); return d.toISOString().slice(0, 10); })();
    const span = Date.parse(r.next) - Date.parse(prev), gone = Math.min(span, Math.max(0, Date.parse(today) - Date.parse(prev)));
    return { id: r.id, name: r.name, amount: r.amount, every: r.every, next: r.next, perMonth: Math.ceil(r.amount / months), byNow: Math.round(r.amount * gone / span) };
  }).sort((a, b) => a.next.localeCompare(b.next));
}

// ---------- debts ----------
/**
 * When each debt is paid off, paying every minimum plus `extra` a month on top.
 * Order 'avalanche' (highest interest first) or 'snowball' (smallest balance first); when one is cleared,
 * its minimum goes to the next. Interest is worked out monthly at APR / 12 on the balance: an estimate
 * (card interest is usually charged daily, and minimum payments usually fall as the balance falls).
 */
function debtPlan(debts, { extra = 0, order = 'avalanche', start = '' } = {}) {
  const live = (debts || []).filter(d => d.balance > 0).map(d => ({ id: d.id, name: d.name, bal: d.balance, rate: (Number(d.apr) || 0) / 100 / 12, min: Math.max(0, d.minimum || 0), interest: 0, months: 0, done: false }));
  if (!live.length) return { debts: [], months: 0, interest: 0, never: false };
  const pickOrder = () => live.filter(d => !d.done).sort((a, b) => order === 'snowball' ? a.bal - b.bal || b.rate - a.rate : b.rate - a.rate || a.bal - b.bal);
  const budget = live.reduce((t, d) => t + d.min, 0) + Math.max(0, extra);
  let m = 0;
  for (; m < 600 && live.some(d => !d.done); m++) {
    for (const d of live) if (!d.done) { const i = Math.round(d.bal * d.rate); d.bal += i; d.interest += i; }
    let pot = budget;
    for (const d of live) if (!d.done) { const p = Math.min(d.min, d.bal); d.bal -= p; pot -= p; }
    for (const d of pickOrder()) { if (pot <= 0) break; const p = Math.min(pot, d.bal); d.bal -= p; pot -= p; }
    for (const d of live) if (!d.done && d.bal <= 0) { d.done = true; d.months = m + 1; }
  }
  const never = live.some(d => !d.done);
  const month = (n) => { if (!start) return ''; const x = new Date(start.slice(0, 7) + '-01T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n - 1); return x.toISOString().slice(0, 7); };
  return { debts: live.map(d => ({ id: d.id, name: d.name, months: d.done ? d.months : null, clearBy: d.done ? month(d.months) : '', interest: d.interest })),
    months: never ? null : Math.max(...live.map(d => d.months)), clearBy: never ? '' : month(Math.max(...live.map(d => d.months))), interest: live.reduce((t, d) => t + d.interest, 0), never, perMonth: budget };
}

// ---------- unusual payments ----------
/** A payment is unusual when it's more than 2.5 times the usual amount for that payee (needs 3 earlier payments to compare with). */
function unusual(txs, since) {
  const by = {};
  for (const t of txs.slice().sort((a, b) => a.date.localeCompare(b.date))) {
    if (t.amount >= 0) continue;
    const k = ruleText(t.description).toLowerCase(); if (!k) continue;
    (by[k] = by[k] || []).push(t);
  }
  const out = [];
  for (const list of Object.values(by)) list.forEach((t, i) => {
    if (t.date < since || i < 3) return;
    const prev = list.slice(Math.max(0, i - 12), i).map(x => -x.amount).sort((a, b) => a - b);
    const usual = prev[Math.floor(prev.length / 2)];
    if (-t.amount > usual * 2.5 && -t.amount - usual >= 1000) out.push({ id: t.id, date: t.date, description: t.description, amount: t.amount, usual });
  });
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

// ---------- net worth ----------
/** Accounts (credit cards count as owed), other savings and assets you've added, belongings if counted, minus debts. */
function netWorth({ accounts = [], other = [], belongings = 0, debts = [] }) {
  const accts = accounts.reduce((t, a) => t + (a.kind === 'credit' ? -Math.abs(a.balance) : a.balance), 0);
  const oth = other.reduce((t, o) => t + (o.kind === 'owed' ? -Math.abs(o.value) : o.value), 0);
  const owed = debts.reduce((t, d) => t + Math.max(0, d.balance || 0), 0);
  return { accounts: accts, other: oth, belongings, debts: owed, total: accts + oth + belongings - owed };
}

// ---------- one spending-money total ("flex") ----------
/** Fixed bills (monthly ones), occasional bills (as a monthly set-aside), goals, then everything else as one flexible amount. */
function flexPlan(b, today, flexLimit) {
  const reg = (b.regular || []).filter(r => !r.ends || r.ends >= today);
  const income = reg.filter(r => r.kind === 'income').reduce((t, r) => t + monthly(r), 0);
  const occasional = new Set(['quarter', 'half', 'year']);
  const fixed = reg.filter(r => r.kind !== 'income' && !occasional.has(r.every)).reduce((t, r) => t + monthly(r), 0);
  const nonMonthly = reg.filter(r => r.kind !== 'income' && occasional.has(r.every)).reduce((t, r) => t + monthly(r), 0);
  const goals = (b.goals || []).filter(g => !g.done).reduce((t, g) => t + goalStatus(g, b.transactions, today).need, 0);
  const flexible = Math.max(0, flexLimit || 0);
  return { income, fixed, nonMonthly, goals, flexible, left: income - fixed - nonMonthly - goals - flexible };
}
/** Flexible spending in a period: spending that isn't a regular bill, transfer, savings or income. */
function flexSpent(txs, categories, p) {
  const kind = Object.fromEntries(categories.map(c => [c.id, c.kind]));
  let t = 0;
  for (const tx of txs) { if (!inPeriod(tx.date, p) || tx.billId) continue; for (const x of parts(tx)) { const k = kind[x.categoryId]; if (k === 'transfer' || k === 'savings' || k === 'income' || (!x.categoryId && x.amount > 0)) continue; t -= x.amount; } }
  return t;
}

// ---------- ways to save ----------
const FEE = /\b(fee|fees|charge|charges|overdraft|od int|interest charged|debit interest|unpaid|returned item|late payment|non[- ]sterling|commission|unarranged)\b/i;
/**
 * Looks through your own transactions for money that could be saved. Everything is from your statements:
 * no outside prices. today is YYYY-MM-DD; periods(keys) gives the period objects; months maps keys to summaries.
 */
function checkup(b, today, { periods, months, nowKey }) {
  const kind = Object.fromEntries((b.categories || []).map(c => [c.id, c.kind]));
  const txs = b.transactions || [];
  const from90 = addDays(today, -90);
  const recent = txs.filter(t => t.date >= from90 && t.date < today);
  const out = { fees: [], small: [], rising: [], doubles: [], bills: [], twice: [], leftover: null, potential: 0, days: 0 };
  out.twice = payingTwice(b, today);
  if (!txs.length) return out;
  const firstDate = txs.reduce((m, t) => t.date < m ? t.date : m, '9999');
  out.days = Math.min(90, Math.round((Date.parse(today) - Date.parse(firstDate > from90 ? firstDate : from90)) / 864e5));
  const perYear = (total) => out.days ? Math.round(total * 365 / out.days) : 0;
  // 1. bank fees and interest
  const fees = recent.filter(t => t.amount < 0 && FEE.test(t.description + ' ' + (t.type || '')) && kind[t.categoryId] !== 'transfer');
  const feeTot = fees.reduce((x, t) => x - t.amount, 0);
  if (fees.length) out.fees = { list: fees.map(t => ({ id: t.id, date: t.date, description: t.description, amount: -t.amount })), total: feeTot, perYear: perYear(feeTot) };
  // 2. small, frequent spending (not regular bills, not transfers or savings)
  const groups = {};
  for (const t of recent) {
    if (t.amount >= 0 || t.billId || ['transfer', 'savings', 'income'].includes(kind[t.categoryId])) continue;
    const k = ruleText(t.description).toLowerCase(); if (!k) continue;
    (groups[k] = groups[k] || { name: ruleText(t.description), list: [] }).list.push(t);
  }
  out.small = Object.values(groups).map(g => { const tot = g.list.reduce((x, t) => x - t.amount, 0); return { name: g.name, count: g.list.length, total: tot, average: Math.round(tot / g.list.length), perYear: perYear(tot) }; })
    .filter(g => g.count >= 6 && g.average <= 1500).sort((a, c) => c.perYear - a.perYear).slice(0, 8);
  // 3. categories going up: the last 3 full periods against the 3 before
  const keys = Object.keys(months).sort().filter(k => k < nowKey);
  const last3 = keys.slice(-3), prev3 = keys.slice(-6, -3);
  if (last3.length === 3 && prev3.length === 3) {
    const avg = (ks, c) => Math.round(ks.reduce((t, k) => t + ((months[k].by || {})[c] || 0), 0) / 3);
    for (const c of (b.categories || []).filter(c => c.kind === 'spend')) {
      const now = avg(last3, c.id), was = avg(prev3, c.id);
      if (now - was >= 2000 && was > 0 && now >= was * 1.15) out.rising.push({ categoryId: c.id, name: c.name, now, was, perYear: (now - was) * 12, limit: c.limit || 0 });
    }
    out.rising.sort((a, c) => c.perYear - a.perYear);
  }
  // 4. possible double charges: same payee and amount within a day, £10 or more, not regular
  const seen = {};
  for (const t of txs.filter(t => t.date >= addDays(today, -120) && t.amount <= -1000 && !t.billId).sort((a, c) => a.date.localeCompare(c.date))) {
    const k = ruleText(t.description).toLowerCase() + '|' + t.amount;
    const prev = seen[k];
    if (prev && (Date.parse(t.date) - Date.parse(prev.date)) / 864e5 <= 1) out.doubles.push({ a: prev.id, b: t.id, date: t.date, description: t.description, amount: -t.amount });
    seen[k] = t;
  }
  // 5. regular bills and subscriptions to review, biggest yearly cost first, with any rise
  // bills you can't cancel or switch supplier for (council tax, rent or mortgage, water) aren't offered for review
  const fixedCat = new Set((b.categories || []).filter(c => /council tax|rent|mortgage|water/i.test(c.name)).map(c => c.id));
  for (const r of (b.regular || []).filter(r => r.kind !== 'income' && !r.cancelled && (!r.ends || r.ends >= today))) {
    if (r.reviewed && r.reviewed > addDays(today, -182)) continue;
    if (fixedCat.has(r.categoryId) || /\bcouncil tax\b|\brent\b|\bmortgage\b|\bwater\b/i.test(r.name || '')) continue;
    const yearly = r.amount * PER_YEAR[r.every || 'month'];
    const rises = (r.history || []).filter(h => h.to > h.from);
    const first = (r.history || [])[0];
    out.bills.push({ id: r.id, name: r.name, yearly, every: r.every, amount: r.amount, subscription: !!r.subscription, renews: r.renews || '',
      risen: first && r.amount > first.from ? { from: first.from, to: r.amount, pct: Math.round((r.amount - first.from) / first.from * 100) } : null, rises: rises.length });
  }
  out.bills.sort((a, c) => (c.risen ? 1 : 0) - (a.risen ? 1 : 0) || (c.subscription ? 1 : 0) - (a.subscription ? 1 : 0) || c.yearly - a.yearly);
  // 6. money left over on average in the last 3 full periods
  if (last3.length) { const l = Math.round(last3.reduce((t, k) => t + months[k].left, 0) / last3.length); if (l > 0) out.leftover = { perMonth: l, months: last3.length }; }
  // what all of it could come to in a year, if every change were made (half the small spending, fees, back to the earlier level, double charges refunded)
  out.potential = (out.fees.perYear || 0) + out.small.reduce((t, g) => t + Math.round(g.perYear / 2), 0) + out.rising.reduce((t, r) => t + r.perYear, 0) + out.doubles.reduce((t, d) => t + d.amount, 0);
  return out;
}

const pounds = (p) => (p < 0 ? '-' : '') + '£' + (Math.abs(p) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

module.exports = { tidyName, oddDates, safeToSpend, dueSoon, payeeKey, payingTwice, checkup, debtPlan, unusual, netWorth, flexPlan, flexSpent, PER_YEAR, parts, inPeriod, period, periodOf, periodStart, nextKey, carried, accountBalances, forecast, dailySpend, findRegular, sinking, addDays, goalStatus, plan, DEFAULT_CATEGORIES, EVERY, step, occurrences, monthly, categorise, ruleText, matchesRegular, monthSummary, priceChange, pounds };
