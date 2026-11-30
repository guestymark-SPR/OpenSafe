'use strict';
// The Calendar on paper: a month (A4 landscape grid) or a week (a list by day), from calendarEvents().

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = (d) => d.toISOString().slice(0, 10);
const gbp = (p) => '£' + (Math.abs(p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const KIND = { appt: ['Appointment', '#2f6fb0'], letter: ['From a letter', '#6b55b5'], reminder: ['Reminder', '#b8487a'], bill: ['Bill', '#c0392b'], income: ['Income', '#1f7a5a'] };
const label = (x) => (x.time ? x.time + ' ' : '') + (x.kind === 'bill' || x.kind === 'income' ? `${x.title} ${x.kind === 'income' ? '+' : '−'}${gbp(x.amount)}` : x.title);

/** The days a printout covers: a whole month (Monday to Sunday weeks) or one week from Monday. */
function span(mode, day) {
  if (mode === 'week') { const s = new Date(day + 'T00:00:00Z'); s.setUTCDate(s.getUTCDate() - ((s.getUTCDay() + 6) % 7)); const e = new Date(s); e.setUTCDate(s.getUTCDate() + 6); return [iso(s), iso(e)]; }
  const first = new Date(day.slice(0, 7) + '-01T00:00:00Z'), s = new Date(first); s.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
  const last = new Date(first); last.setUTCMonth(last.getUTCMonth() + 1); last.setUTCDate(0);
  const e = new Date(last); e.setUTCDate(last.getUTCDate() + (6 - ((last.getUTCDay() + 6) % 7)));
  return [iso(s), iso(e)];
}
function html({ mode, day, events, kinds, name = '' }) {
  const [from, to] = span(mode, day), want = new Set(kinds && kinds.length ? kinds : Object.keys(KIND));
  const ev = events.filter(x => want.has(x.kind) && x.date >= from && x.date <= to), by = {};
  for (const x of ev) (by[x.date] = by[x.date] || []).push(x);
  const days = []; for (let d = new Date(from + 'T00:00:00Z'); iso(d) <= to; d.setUTCDate(d.getUTCDate() + 1)) days.push(iso(d));
  const fmt = (d, o) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', Object.assign({ timeZone: 'UTC' }, o));
  const title = mode === 'week' ? `Week of ${fmt(from, { day: 'numeric', month: 'long', year: 'numeric' })}` : fmt(day.slice(0, 7) + '-01', { month: 'long', year: 'numeric' });
  const key = Object.entries(KIND).filter(([k]) => want.has(k)).map(([, [l, c]]) => `<span><i style="background:${c}"></i>${l}</span>`).join('');
  const chip = (x, long) => `<div class="e" style="border-color:${KIND[x.kind][1]}">${esc(label(x))}${long && x.sub ? `<small>${esc(x.sub)}</small>` : ''}</div>`;
  const page = mode === 'week' ? '@page{size:A4 portrait;margin:12mm}' : '@page{size:A4 landscape;margin:10mm}';
  const css = `${page}body{font:9.5pt/1.3 'Segoe UI',Arial,sans-serif;color:#1d2522;margin:0}h1{font-size:17pt;margin:0}.top{display:flex;justify-content:space-between;align-items:flex-end;margin-bottom:6px}
    .key{font-size:8.5pt;color:#5b6762}.key span{margin-left:10px}.key i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:4px}
    table{width:100%;border-collapse:collapse;table-layout:fixed}th{font-size:9pt;text-align:left;padding:2px 4px;color:#5b6762}td{border:1px solid #c9d1ce;vertical-align:top;height:${mode === 'week' ? 'auto' : Math.floor(168 / Math.max(4, days.length / 7)) + 'mm'};padding:3px;overflow:hidden}
    td.o{color:#9aa5a1}td .n{font-weight:700;font-size:10pt}.e{border-left:3px solid;padding:0 0 0 4px;margin:2px 0;font-size:8.5pt;overflow:hidden;page-break-inside:avoid}.e small{display:block;color:#5b6762}
    .day{border-bottom:1px solid #c9d1ce;padding:6px 0;page-break-inside:avoid}.day h2{font-size:11.5pt;margin:0 0 3px}.none{color:#9aa5a1;font-size:9pt}.notes{height:22px;border-bottom:1px dotted #c9d1ce}`;
  let body;
  if (mode === 'week') body = days.map(d => `<div class="day"><h2>${esc(fmt(d, { weekday: 'long', day: 'numeric', month: 'long' }))}</h2>${(by[d] || []).map(x => chip(x, true)).join('') || '<div class="none">Nothing</div>'}<div class="notes"></div></div>`).join('');
  else {
    const m = day.slice(0, 7), rows = [];
    for (let i = 0; i < days.length; i += 7) rows.push(`<tr>${days.slice(i, i + 7).map(d => `<td class="${d.slice(0, 7) === m ? '' : 'o'}"><div class="n">${+d.slice(8)}</div>${(by[d] || []).slice(0, 6).map(x => chip(x)).join('')}${(by[d] || []).length > 6 ? `<div class="e">+${by[d].length - 6} more</div>` : ''}</td>`).join('')}</tr>`);
    body = `<table><tr>${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(w => `<th>${w}</th>`).join('')}</tr>${rows.join('')}</table>`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${esc(title)}</title><style>${css}</style></head><body>
    <div class="top"><h1>${esc(title)}${name ? ` <span class="key">· ${esc(name)}</span>` : ''}</h1><div class="key">${key}</div></div>${body}</body></html>`;
}
module.exports = { html, span, KIND };
