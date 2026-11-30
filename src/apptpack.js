'use strict';
// An appointment pack: one PDF to take to an assessment, a hearing or a meeting. A front page (when, where, the case,
// your questions, what to bring with tick boxes, the key points of the letter that set it up, the latest events in the
// case), then the letters you choose, through the bundle builder. Everything comes from what's recorded in OpenSafe.

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const longDate = (d) => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
const ukDate = (d) => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const lines = (t) => String(t || '').split(/\r?\n/).map(s => s.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter(Boolean);

/**
 * a: the appointment; letter: the library entry it came from (or null); rows: the case's latest chronology rows
 * ({ date, kind, title, who, text }); attached: [{ title, from, date }] the letters that follow in the pack; me: { name }.
 */
function frontHtml({ a, letter = null, rows = [], attached = [], me = {}, today }) {
  const css = `body{font:10.5pt/1.45 'Segoe UI',Arial,sans-serif;color:#1d2522;margin:0}h1{font-size:19pt;margin:0 0 2px}
    h2{font-size:12.5pt;margin:16px 0 5px;color:#1f5a4e;border-bottom:1.5px solid #1f5a4e;padding-bottom:2px;page-break-after:avoid}
    .when{font-size:13pt;font-weight:600;margin:4px 0 0}.sub{color:#5b6762}table{border-collapse:collapse;width:100%}td{border-bottom:1px solid #d9e0dd;padding:3px 6px;vertical-align:top}
    td.d{white-space:nowrap;width:78px;color:#5b6762}ol,ul{margin:4px 0 0 20px;padding:0}li{margin:0 0 5px}ul.tick{list-style:none;margin-left:0}ul.tick li:before{content:'☐  ';font-size:12pt}
    .ans{border-bottom:1px dotted #9aa5a1;height:16px;margin:2px 0 6px}.note{font-size:9pt;color:#5b6762}.pt b{color:#1f5a4e}`;
  const qs = lines(a.questions), bring = lines(a.bring);
  const KIND = { received: 'Received', sent: 'Sent', call: 'Phone call', complaint: 'Complaint' };
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Appointment pack</title><style>${css}</style></head><body>
    <h1>${esc(a.title)}</h1>
    <div class="when">${esc(longDate(a.date))}${a.time ? `, ${esc(a.time)}${a.endTime ? '–' + esc(a.endTime) : ''}` : ''}</div>
    <div class="sub">${[a.where && 'At ' + esc(a.where), a.caseName && 'Case: ' + esc(a.caseName), me.name && 'For ' + esc(me.name)].filter(Boolean).join(' · ')}</div>
    ${a.notes ? `<h2>Notes</h2><p>${esc(a.notes).replace(/\n/g, '<br>')}</p>` : ''}
    ${qs.length ? `<h2>My questions and what I want to say</h2><ol>${qs.map(q => `<li>${esc(q)}<div class="ans"></div></li>`).join('')}</ol>` : ''}
    ${bring.length ? `<h2>To bring</h2><ul class="tick">${bring.map(b => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}
    ${letter ? `<h2>The letter about it</h2><p><b>${esc(letter.title)}</b>${letter.from ? ' from ' + esc(letter.from) : ''}${letter.docDate ? ', ' + esc(ukDate(letter.docDate)) : ''}${letter.ref ? ' · Ref ' + esc(letter.ref) : ''}</p>
      ${(letter.points || []).filter(p => !p.hidden).length ? `<ul>${letter.points.filter(p => !p.hidden).slice(0, 8).map(p => `<li class="pt"><b>${esc(p.label)}:</b> ${esc(p.text)}</li>`).join('')}</ul>` : ''}` : ''}
    ${rows.length ? `<h2>What's happened lately in ${esc(a.caseName)}</h2><table>${rows.map(r => `<tr><td class="d">${esc(ukDate(r.date))}</td><td><b>${esc(KIND[r.kind] || r.kind)}:</b> ${esc(r.title)}${r.who ? ' (' + esc(r.who) + ')' : ''}</td></tr>`).join('')}</table>` : ''}
    ${attached.length ? `<h2>In this pack</h2><ol>${attached.map(x => `<li>${esc(x.title)}${x.from ? ' — ' + esc(x.from) : ''}${x.date ? ', ' + esc(ukDate(x.date)) : ''}</li>`).join('')}</ol>` : ''}
    <h2>Afterwards</h2><p class="note">Who you saw, what was said, and anything they promised:</p><div class="ans"></div><div class="ans"></div><div class="ans"></div><div class="ans"></div>
    <p class="note" style="margin-top:14px">Made by OpenSafe on ${esc(ukDate(today))} from what's recorded in it. Check the dates and details against the letters.</p>
  </body></html>`;
}
module.exports = { frontHtml, lines };
