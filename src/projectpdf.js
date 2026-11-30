'use strict';
// A project (or a case's plan) as a printable page: the mind map drawn, then as a list, the choices with their
// scores, the steps, the money, the notes and the photos. Turned into a PDF by main.js (renderHtmlToPdf).
const P = require('./plan');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gbp = (p) => (p < 0 ? '−' : '') + '£' + (Math.abs(p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ukDate = (d) => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';

/** The mind map as an SVG picture, sized to fit the page width. */
function mapSvg(plan) {
  const nodes = plan.map.nodes;
  const short = (t) => t.length > 34 ? t.slice(0, 32) + '…' : t;
  const w = (n) => Math.max(60, short(n.text).length * 7 + 26);
  const depth = (n) => { let d = 0, c = n; while (c && c.parent && d < 10) { c = nodes.find(x => x.id === c.parent); d++; } return d; };
  const minX = Math.min(...nodes.map(n => n.x - w(n) / 2)) - 10, maxX = Math.max(...nodes.map(n => n.x + w(n) / 2)) + 10;
  const minY = Math.min(...nodes.map(n => n.y)) - 30, maxY = Math.max(...nodes.map(n => n.y)) + 30;
  const lines = nodes.filter(n => n.parent).map(n => { const p = nodes.find(x => x.id === n.parent); return p ? `<line x1="${p.x}" y1="${p.y}" x2="${n.x}" y2="${n.y}"/>` : ''; }).join('');
  const boxes = nodes.map(n => { const d = depth(n), ww = w(n);
    return `<g class="d${Math.min(d, 2)}${n.done ? ' done' : ''}"><rect x="${n.x - ww / 2}" y="${n.y - 15}" width="${ww}" height="30" rx="15"/><text x="${n.x}" y="${n.y + 4.5}">${esc(short(n.text))}${n.done ? ' ✓' : ''}</text></g>`; }).join('');
  return `<svg class="map" viewBox="${minX} ${minY} ${maxX - minX} ${maxY - minY}" xmlns="http://www.w3.org/2000/svg"><g class="lines">${lines}</g>${boxes}</svg>`;
}
function outlineHtml(plan) {
  const nodes = plan.map.nodes;
  const walk = (n) => { const kids = nodes.filter(x => x.parent === n.id); return kids.length ? `<ul>${kids.map(k => `<li>${esc(k.text)}${k.done ? ' <b>(done)</b>' : ''}${walk(k)}</li>`).join('')}</ul>` : ''; };
  return nodes[0] ? walk(nodes[0]) : '';
}

/**
 * info: { title, kind, status, aim, items: [names], docs: [titles], tx: [{ date, description, amount }], photos: [{ src, caption, about }], caseName }
 */
function html(plan, info, today) {
  plan = P.normPlan(plan, info.title);
  const st = P.planStats(plan, today);
  const tx = info.tx || [], fromMoney = -tx.reduce((a, t) => a + t.amount, 0), spent = st.spent + fromMoney;
  const nodeName = (id) => (plan.map.nodes.find(n => n.id === id) || {}).text || '';
  const tasks = plan.tasks.slice().sort((a, b) => (a.done - b.done) || (a.due || '9999').localeCompare(b.due || '9999'));
  const css = `body{font:10.5pt/1.45 'Segoe UI',Arial,sans-serif;color:#1d2522;margin:0}h1{font-size:20pt;margin:0 0 2px}h2{font-size:13pt;margin:22px 0 6px;border-bottom:1.5px solid #1f5a4e;padding-bottom:3px;color:#1f5a4e;page-break-after:avoid}
    .sub{color:#5b6762}.aim{margin:8px 0;font-size:11.5pt}.stats{display:flex;gap:22px;margin:10px 0;padding:8px 12px;background:#f1f5f3;border-radius:8px}.stats b{display:block;font-size:13pt}
    table{border-collapse:collapse;width:100%;margin:4px 0}td,th{border:1px solid #cfd8d4;padding:4px 6px;text-align:left;vertical-align:top}th{background:#eef3f1;font-weight:600}td.n{text-align:right;white-space:nowrap}
    .done td{color:#6b7772}.done td.t{text-decoration:line-through}.late{color:#b3261e;font-weight:600}
    svg.map{width:100%;max-height:150mm;margin:4px 0}svg.map .lines line{stroke:#9fb3ac;stroke-width:2}svg.map rect{fill:#fff;stroke:#7f978f;stroke-width:1.5}svg.map text{font:12px 'Segoe UI',Arial,sans-serif;text-anchor:middle;fill:#1d2522}
    svg.map .d0 rect{fill:#1f5a4e;stroke:#1f5a4e}svg.map .d0 text{fill:#fff;font-weight:700}svg.map .d1 rect{stroke:#1f5a4e;stroke-width:2}svg.map .done text{fill:#6b7772}
    .opt{border:1px solid #cfd8d4;border-radius:6px;padding:6px 10px;margin:6px 0;page-break-inside:avoid}.opt.picked{border:2px solid #256b3a;background:#f0f8f2}.pro{color:#256b3a}.con{color:#b3261e}
    .notes{white-space:pre-wrap;border:1px solid #cfd8d4;border-radius:6px;padding:8px 10px}.photos{display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px}.photos figure{margin:0;page-break-inside:avoid}.photos img{width:100%;border-radius:4px}.photos figcaption{font-size:9pt;color:#5b6762}
    .foot{margin-top:24px;color:#8a9590;font-size:8.5pt}ul{margin:2px 0 2px 18px;padding:0}`;
  const choices = plan.choices.map(c => { const best = P.bestOptions(c);
    return `<h3>${esc(c.q || 'A choice')}</h3>${c.options.map(o => { const sc = P.optionScore(o);
      return `<div class="opt${c.picked === o.id ? ' picked' : ''}"><b>${esc(o.name)}</b> · score ${sc > 0 ? '+' : ''}${sc}${c.picked === o.id ? ' · <b>chosen</b>' : best.includes(o.id) ? ' · best score' : ''}
        <ul>${o.points.map(x => `<li class="${x.side}">${x.side === 'con' ? 'Con' : 'Pro'} (${['', 'small', 'medium', 'big'][x.w]}): ${esc(x.text)}</li>`).join('')}</ul></div>`; }).join('')}`; }).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>${esc(info.title)}</title><style>${css}</style></head><body>
    <h1>${esc(info.title)}</h1><div class="sub">${esc([info.caseName ? 'Plan for the case' : 'Project', info.kind, info.status && info.status !== 'Active' ? info.status : ''].filter(Boolean).join(' · '))} · printed ${ukDate(today)}</div>
    ${info.aim ? `<p class="aim"><b>Aim:</b> ${esc(info.aim)}</p>` : ''}
    <div class="stats"><div>Steps<b>${st.done} of ${st.tasks} done</b></div>${st.budget ? `<div>Budget<b>${gbp(st.budget)}</b></div>` : ''}<div>Spent<b>${gbp(spent)}</b></div>${st.budget ? `<div>Left<b>${gbp(st.budget - spent)}</b></div>` : ''}${st.overdue ? `<div>Overdue<b class="late">${st.overdue}</b></div>` : ''}</div>
    ${(info.items || []).length ? `<p><b>Items:</b> ${info.items.map(esc).join(' · ')}</p>` : ''}${(info.docs || []).length ? `<p><b>Documents:</b> ${info.docs.map(esc).join(' · ')}</p>` : ''}
    ${plan.map.nodes.length > 1 ? `<h2>Mind map</h2>${mapSvg(plan)}<h3>As a list</h3>${outlineHtml(plan)}` : ''}
    ${plan.choices.length ? `<h2>Pros and cons</h2>${choices}` : ''}
    ${tasks.length ? `<h2>Steps</h2><table><tr><th></th><th>Step</th><th>Part</th><th>By</th><th>Cost</th><th>Who</th></tr>${tasks.map(t => `<tr class="${t.done ? 'done' : ''}"><td>${t.done ? '✓' : '☐'}</td><td class="t">${esc(t.text)}</td><td>${esc(nodeName(t.node))}</td><td class="${!t.done && t.due && t.due < today ? 'late' : ''}">${ukDate(t.due)}</td><td class="n">${t.cost ? gbp(t.cost) : ''}</td><td>${esc(t.who)}</td></tr>`).join('')}</table>` : ''}
    ${plan.spend.length || tx.length || st.budget ? `<h2>Money</h2><p>Budget ${st.budget ? gbp(st.budget) : 'not set'} · steps add up to ${gbp(st.estimate)} · spent ${gbp(spent)}${st.budget ? ` · left ${gbp(st.budget - spent)}` : ''}</p>
      ${plan.spend.length || tx.length ? `<table><tr><th>Date</th><th>What</th><th>Amount</th></tr>${plan.spend.map(x => ({ date: x.date, what: x.text, amount: x.amount })).concat(tx.map(t => ({ date: t.date, what: t.description + ' (bank)', amount: -t.amount }))).sort((a, b) => (a.date || '').localeCompare(b.date || '')).map(x => `<tr><td>${ukDate(x.date)}</td><td>${esc(x.what)}</td><td class="n">${gbp(x.amount)}</td></tr>`).join('')}</table>` : ''}` : ''}
    ${plan.notes ? `<h2>Notes</h2><div class="notes">${esc(plan.notes)}</div>` : ''}
    ${(info.photos || []).length ? `<h2>Photos</h2><div class="photos">${info.photos.map(f => `<figure><img src="${f.src}" alt=""><figcaption>${esc([f.caption, f.about, ukDate(String(f.addedAt || '').slice(0, 10))].filter(Boolean).join(' · '))}</figcaption></figure>`).join('')}</div>` : ''}
    <div class="foot">Made with OpenSafe.</div></body></html>`;
}
module.exports = { html, mapSvg };
