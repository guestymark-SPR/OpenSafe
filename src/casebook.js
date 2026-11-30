'use strict';
// A case's chronology and summary, and "Ask your paperwork", all worked out on this PC from what's recorded:
// the letters (received and sent), phone calls, promises, replies, complaints and their dates.
// Nothing is written by AI and nothing is guessed: every line comes from something you recorded or OpenSafe
// read from a letter, and says which document it came from.

const complaints = require('./complaints');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ukDate = (s) => s ? new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const longDate = (s) => s ? new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
const dayNo = (s) => Math.round(Date.parse(s + 'T00:00:00Z') / 86400000);
const days = (a, b) => dayNo(b) - dayNo(a);
const dateOf = (e) => e.docDate || e.textDate || (e.createdAt || '').slice(0, 10);
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const firstWords = (t, n = 220) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s; };

/** The letter that answered a sent one: the next received letter in the case (as store._replyTo does). */
function replyTo(e, list) {
  const key = (x) => dateOf(x) + '|' + (x.createdAt || '');
  return list.filter(x => x.id !== e.id && !x.sent && !x.call && key(x) > key(e)).sort((a, b) => key(a).localeCompare(key(b)))[0] || null;
}

/**
 * Every event in the case, oldest first: { date, time, kind, who, title, ref, id, text, flags: [{ kind: 'late'|'missed'|'waiting'|'done'|'ok', text }] }
 * entries: the case's library entries (with call, posting, sent, actBy, expectBy, replyDone…); cps: its complaints.
 */
function chronology(entries, cps = [], today = new Date().toISOString().slice(0, 10)) {
  const list = entries.slice().sort((a, b) => (dateOf(a) + (a.call && a.call.time || '') + a.createdAt).localeCompare(dateOf(b) + (b.call && b.call.time || '') + b.createdAt));
  const rows = [];
  for (const e of list) {
    const d = dateOf(e), flags = [];
    if (e.call) {
      const c = e.call;
      let text = `${c.direction === 'in' ? 'They phoned you' : 'You phoned them'}${c.person ? `, spoke to ${c.person}` : ''}${c.minutes ? ` (${plural(c.minutes, 'minute')})` : ''}${e.ref ? `, call ref ${e.ref}` : ''}.`;
      if (e.notes) text += ' ' + firstWords(e.notes).replace(/([^.!?…])$/, '$1.');
      if (c.promise) text += ` Promised: ${c.promise}.`;
      if (e.actBy) flags.push(e.actDone ? { kind: 'done', text: `Promise kept (due ${ukDate(e.actBy)})` } : e.actBy < today ? { kind: 'missed', text: `Promise broken: due ${ukDate(e.actBy)}, ${plural(days(e.actBy, today), 'day')} ago` } : { kind: 'waiting', text: `Promised by ${ukDate(e.actBy)}` });
      rows.push({ date: d, time: c.time || '', kind: 'call', who: e.from, title: e.title, ref: e.ref, id: e.id, text, flags });
      continue;
    }
    if (e.sent) {
      const p = e.posting || {};
      let text = p.method ? `Sent by ${p.method}${p.tracking ? ` (${p.tracking})` : ''}` : '';
      if (p.deliveredOn) text += `${text ? ', ' : ''}delivered ${ukDate(p.deliveredOn)}${p.signedBy ? `, signed for by ${p.signedBy}` : ''}`;
      if (text) text += '.';
      const from = p.deliveredOn || p.postedOn || d;
      const rep = e.replyDone ? null : replyTo(e, list);
      if (rep) {
        const took = days(from, dateOf(rep));
        const late = e.expectBy && dateOf(rep) > e.expectBy ? days(e.expectBy, dateOf(rep)) : 0;
        flags.push(late ? { kind: 'late', text: `Replied ${ukDate(dateOf(rep))}, after ${plural(took, 'day')}: ${plural(late, 'day')} late` } : { kind: 'ok', text: `Replied ${ukDate(dateOf(rep))}, after ${plural(took, 'day')}` });
      } else if (e.replyDone) flags.push({ kind: 'ok', text: 'Reply received' });
      else if (e.expectBy) flags.push(e.expectBy < today ? { kind: 'missed', text: `No reply: due ${ukDate(e.expectBy)}, now ${plural(days(e.expectBy, today), 'day')} overdue` } : { kind: 'waiting', text: `Reply due ${ukDate(e.expectBy)}` });
      else flags.push({ kind: 'waiting', text: `No reply yet (${plural(days(from, today), 'day')})` });
      rows.push({ date: d, time: '', kind: 'sent', who: e.from, title: e.title, ref: e.ref, id: e.id, text, flags });
      continue;
    }
    let text = e.notes ? firstWords(e.notes) : '';
    if (e.actBy) flags.push(e.actDone ? { kind: 'done', text: `You acted by ${ukDate(e.actBy)}` } : e.actBy < today ? { kind: 'missed', text: `Your deadline passed: ${ukDate(e.actBy)}` } : { kind: 'waiting', text: `You must reply or act by ${ukDate(e.actBy)}` });
    const points = (e.points || []).filter(p => !p.hidden).map(p => ({ kind: p.kind, label: p.label, text: p.text, date: p.date || '', key: p.key }));
    rows.push({ date: d, time: '', kind: 'received', who: e.from, title: e.title, ref: e.ref, id: e.id, text, flags, points });
  }
  for (const c of cps) {
    let st; try { st = complaints.status(c, today); } catch (_) { continue; }
    for (const s of st.steps) {
      if (!s.startedOn) continue;
      const flags = [];
      if (s.replyOn) flags.push(s.dueReply && s.replyOn > s.dueReply ? { kind: 'late', text: `Replied ${ukDate(s.replyOn)}: ${plural(days(s.dueReply, s.replyOn), 'day')} late` } : { kind: 'ok', text: `Replied ${ukDate(s.replyOn)}` });
      else if (s.dueReply) flags.push(s.overdue ? { kind: 'missed', text: `No reply: due ${ukDate(s.dueReply)}, now ${plural(days(s.dueReply, today), 'day')} overdue` } : { kind: 'waiting', text: `Reply due ${ukDate(s.dueReply)}` });
      rows.push({ date: s.startedOn, time: '', kind: 'complaint', who: c.org || '', title: `${st.name}: ${s.name}`, ref: c.ref || '', id: '', complaintId: c.id, text: s.note ? firstWords(s.note) : '', flags });
    }
  }
  return rows.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

/**
 * A summary of the whole case from its chronology: facts and figures only.
 * meta: { name, aim, createdAt }; money: { in, out } in pence (optional)
 */
function summary(name, entries, cps = [], meta = {}, today = new Date().toISOString().slice(0, 10), money = null) {
  const rows = chronology(entries, cps, today);
  const recv = entries.filter(e => !e.sent && !e.call), sent = entries.filter(e => e.sent), calls = entries.filter(e => e.call);
  const who = [...new Set(entries.map(e => e.from).filter(Boolean).concat(cps.map(c => c.org).filter(Boolean)))];
  const refs = [...new Set(entries.filter(e => e.ref && !e.call).map(e => e.ref))];
  const first = rows[0] ? rows[0].date : '', last = rows.length ? rows[rows.length - 1].date : '';
  const flags = rows.flatMap(r => r.flags.map(f => Object.assign({ row: r }, f)));
  const missed = flags.filter(f => f.kind === 'missed'), late = flags.filter(f => f.kind === 'late'), waiting = flags.filter(f => f.kind === 'waiting');
  const theirMissed = missed.filter(f => f.row.kind !== 'received'), yourMissed = missed.filter(f => f.row.kind === 'received');
  // how long they take to reply to you
  const replyDays = [];
  for (const e of sent) {
    const rep = e.replyDone ? null : replyTo(e, entries);
    if (rep) replyDays.push(days((e.posting && (e.posting.deliveredOn || e.posting.postedOn)) || dateOf(e), dateOf(rep)));
  }
  const avg = replyDays.length ? Math.round(replyDays.reduce((a, b) => a + b, 0) / replyDays.length) : null;
  const months = first ? Math.max(0, Math.round(days(first, today) / 30.44)) : 0;
  const lastRecv = recv.slice().sort((a, b) => dateOf(b).localeCompare(dateOf(a)))[0];
  const nextUp = waiting.map(f => ({ f, d: (f.text.match(/\d{1,2} \w{3} \d{4}/) || [''])[0] })).filter(x => x.d).sort((a, b) => Date.parse(a.d) - Date.parse(b.d))[0];
  const paras = [];
  paras.push(`${name}${who.length ? `: dealing with ${who.slice(0, 4).join(', ')}${who.length > 4 ? ` and ${who.length - 4} more` : ''}` : ''}${refs.length ? ` (reference${refs.length === 1 ? '' : 's'} ${refs.slice(0, 3).join(', ')})` : ''}.`
    + (first ? ` It started on ${longDate(first)}${months ? `, ${months === 1 ? 'a month' : months + ' months'} ago` : ''}, and the latest entry is from ${longDate(last)}.` : ' Nothing is in it yet.'));
  if (meta.aim) paras.push(`What you want: ${meta.aim.trim().replace(/([^.!?])$/, '$1.')}`);
  if (rows.length) paras.push(`On file: ${[plural(recv.length, 'letter') + ' received', plural(sent.length, 'letter') + ' sent', plural(calls.length, 'phone call'), cps.length && plural(cps.length, 'complaint')].filter(Boolean).join(', ')}.`
    + (avg !== null ? ` They have replied to ${replyDays.length} of your ${plural(sent.length, 'letter')}, taking ${avg} days on average (longest ${Math.max(...replyDays)} days).` : sent.length ? ' They haven\'t replied in writing to any letter you sent yet.' : ''));
  if (theirMissed.length || late.length) paras.push(`Their delays: ${[theirMissed.length && `${plural(theirMissed.length, 'deadline')} missed and still outstanding`, late.length && `${late.length} ${late.length === 1 ? 'reply' : 'replies'} came late`].filter(Boolean).join('; ')}.`);
  if (yourMissed.length) paras.push(`Your deadlines passed without being marked done: ${yourMissed.map(f => `${f.row.title} (${f.text.replace(/^Your deadline passed: /, '')})`).join('; ')}.`);
  // what they've said: the decisions, money and challenge rights read from their letters, newest first (key points)
  const said = rows.filter(r => r.kind === 'received' && (r.points || []).length).slice().reverse()
    .flatMap(r => r.points.filter(p => ['decision', 'money', 'level', 'rights', 'deadline', 'event'].includes(p.kind)).map(p => ({ row: r, p }))).slice(0, 8);
  if (lastRecv) paras.push(`Latest from them: "${lastRecv.title}"${lastRecv.from ? ` from ${lastRecv.from}` : ''}, ${longDate(dateOf(lastRecv))}.`);
  if (nextUp) paras.push(`Next date: ${nextUp.f.text} (${nextUp.f.row.title}).`);
  if (money && (money.in || money.out)) paras.push(`Money on this case: ${money.in ? `£${(money.in / 100).toFixed(2)} in` : ''}${money.in && money.out ? ', ' : ''}${money.out ? `£${(money.out / 100).toFixed(2)} out` : ''}.`);
  return { name, first, last, months, counts: { received: recv.length, sent: sent.length, calls: calls.length, complaints: cps.length }, who, refs, avgReplyDays: avg, replies: replyDays.length,
    missed: theirMissed.map(f => ({ id: f.row.id, title: f.row.title, date: f.row.date, text: f.text })), late: late.map(f => ({ id: f.row.id, title: f.row.title, date: f.row.date, text: f.text })),
    yourMissed: yourMissed.map(f => ({ id: f.row.id, title: f.row.title, text: f.text })),
    said: said.map(x => ({ id: x.row.id, title: x.row.title, date: x.row.date, kind: x.p.kind, label: x.p.label, text: x.p.text, on: x.p.date })), waiting: waiting.map(f => ({ id: f.row.id, title: f.row.title, text: f.text })), paras, rows };
}

/** The summary and chronology as a page for a PDF (and the front of a case bundle). */
function html(sum, opts = {}) {
  const css = `<style>body{font:10.5pt/1.45 "Segoe UI",Arial,sans-serif;color:#111;margin:0}h1{font-size:17pt;margin:0 0 4pt}h2{font-size:12.5pt;margin:16pt 0 6pt}
    p{margin:0 0 6pt}.muted{color:#555;font-size:9pt}table{border-collapse:collapse;width:100%;font-size:9.5pt}th,td{border:1px solid #ccc;padding:4pt 5pt;vertical-align:top;text-align:left}
    th{background:#f1f1f1}td.d{white-space:nowrap;width:70pt}.k{font-weight:600}.f{display:block;margin-top:2pt;font-size:8.5pt}.missed{color:#a3271f;font-weight:600}.late{color:#a35a00;font-weight:600}.ok,.done{color:#256b3a}.waiting{color:#555}
    tr{page-break-inside:avoid}</style>`;
  const kinds = { received: 'Received', sent: 'Sent', call: 'Phone call', complaint: 'Complaint' };
  return `${css}<h1>${esc(sum.name)}: summary and chronology</h1><p class="muted">Prepared ${longDate(opts.today || new Date().toISOString().slice(0, 10))} from the letters, calls and dates recorded in OpenSafe.${opts.bundle ? ' Document numbers are as in this bundle.' : ''}</p>
    <h2>Summary</h2>${sum.paras.map(p => `<p>${esc(p)}</p>`).join('')}
    ${(sum.said || []).length ? `<h2>What they've said</h2><p class="muted">Read from their letters by their wording; check each against the letter.</p><ul>${sum.said.map(x => `<li><b>${esc(x.label)}</b> (${esc(x.title)}, ${esc(ukDate(x.date))}): "${esc(x.text)}"</li>`).join('')}</ul>` : ''}
    ${sum.missed.length ? `<h2>Missed deadlines (theirs)</h2><ul>${sum.missed.map(m => `<li><b>${esc(m.title)}</b> (${esc(ukDate(m.date))}): ${esc(m.text)}</li>`).join('')}</ul>` : ''}
    <h2>Chronology</h2><table><thead><tr><th>Date</th>${opts.docNos ? '<th>Doc</th>' : ''}<th>What</th><th>Who</th><th>Details</th></tr></thead><tbody>
    ${sum.rows.map(r => `<tr><td class="d">${esc(ukDate(r.date))}${r.time ? '<br>' + esc(r.time) : ''}</td>${opts.docNos ? `<td>${opts.docNos[r.id] || ''}</td>` : ''}<td><span class="k">${kinds[r.kind]}</span><br>${esc(r.title)}${r.ref ? `<br><span class="muted">Ref ${esc(r.ref)}</span>` : ''}</td>
      <td>${esc(r.who || '')}</td><td>${esc(r.text)}${(r.points || []).length ? `<span class="f">${r.points.map(p => `<b>${esc(p.label)}:</b> ${esc(p.text)}`).join('<br>')}</span>` : ''}${r.flags.map(f => `<span class="f ${f.kind}">${esc(f.text)}</span>`).join('')}</td></tr>`).join('')}</tbody></table>`;
}

// ---------- Ask your paperwork: find and quote the passages that answer a question ----------
const STOP = new Set('a an the and or of to in on at for from by with about is are was were be been am i me my mine you your yours we our they their them it its this that these those what which who whom when where why how do does did done have has had not no yes any all can could would should will shall may might must there here than then so if as but into out up down over under again more most some such only own same too very just also please tell show find letter letters say said says'.split(' '));
const stem = (w) => w.replace(/'s$/, '').replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, (m, _x, i, s) => (s.length - m.length >= 4 ? '' : m));
const words = (t) => String(t || '').toLowerCase().match(/[a-z0-9£][a-z0-9'£.-]*[a-z0-9]|[a-z0-9]/g) || [];
// a few words people use for the same thing in these letters
const SAME = { pension: ['pension', 'edp', 'afps', 'gip'], pay: ['pay', 'payment', 'salary', 'income', 'earning'], money: ['money', 'amount', 'payment', '£'], decision: ['decision', 'decide', 'calculation', 'outcome'], reconsideration: ['reconsideration', 'mandatory', 'review', 'appeal'], complaint: ['complaint', 'complain'], phone: ['phone', 'call', 'telephone', 'rang'] };
function terms(q) {
  const base = words(q).filter(w => !STOP.has(w) && w.length > 1).map(stem);
  const out = new Set(base);
  for (const w of base) for (const [k, list] of Object.entries(SAME)) if (k === w || list.includes(w)) list.concat(k).forEach(x => out.add(stem(x)));
  return { base: [...new Set(base)], all: [...out] };
}
/** Split a letter's words into passages of a few sentences each. */
function passages(text) {
  const paras = String(text || '').replace(/\r/g, '').split(/\n\s*\n|(?<=[.!?])\s{2,}/).map(p => p.replace(/\s+/g, ' ').trim()).filter(p => p.length > 15);
  const out = [];
  for (const p of paras) {
    if (p.length <= 600) { out.push(p); continue; }
    const sents = p.match(/[^.!?]+[.!?]+|\S[^.!?]*$/g) || [p];
    for (let i = 0; i < sents.length; i += 3) out.push(sents.slice(i, i + 4).join(' ').trim());
  }
  return out;
}
/** The passages of one paper that can be searched: its words, your notes, what they promised, your highlights. */
function partsOf(e) {
  const parts = [];
  for (const [fileId, txt] of Object.entries(e.text || {})) for (const p of passages(txt)) parts.push({ fileId, where: (e.files || []).find(f => f.id === fileId) ? (e.files.find(f => f.id === fileId).name) : '', text: p });
  if (e.notes) parts.push({ fileId: '', where: e.call ? 'What was said on the call' : 'Your notes', text: e.notes.replace(/\s+/g, ' ') });
  if (e.call && e.call.promise) parts.push({ fileId: '', where: 'What they promised', text: e.call.promise });
  for (const m of e.marks || []) if (m.text || m.note) parts.push({ fileId: m.fileId || '', where: `Your highlight, page ${m.page}`, text: [m.text, m.note].filter(Boolean).join(' — ') });
  return parts;
}
/**
 * entries: library entries with text (fileId → words), notes, call. Returns up to `max` passages, best first:
 * { id, title, from, date, caseName, fileId, where, passage, hits: [words], score }
 */
function ask(question, entries, { max = 12 } = {}) {
  const t = terms(question);
  if (!t.base.length) return { terms: [], results: [] };
  const docs = [];
  for (const e of entries) for (const p of partsOf(e)) docs.push({ e, p, toks: words(p.text).map(stem) });
  if (!docs.length) return { terms: t.base, results: [] };
  // BM25 over passages, with a bonus for passages that have more of the question's own words, and for the title
  const theySaid = /\b(they|them|their|say|said|tell|told|wrote|write)\b/i.test(question);
  const N = docs.length, avgLen = docs.reduce((n, d) => n + d.toks.length, 0) / N, df = new Map();
  for (const term of t.all) df.set(term, docs.filter(d => d.toks.includes(term)).length);
  const scored = docs.map(d => {
    let s = 0; const hits = new Set();
    const tf = new Map(); for (const w of d.toks) tf.set(w, (tf.get(w) || 0) + 1);
    for (const term of t.all) {
      const f = tf.get(term) || 0; if (!f) continue;
      const idf = Math.log(1 + (N - df.get(term) + 0.5) / (df.get(term) + 0.5));
      s += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * d.toks.length / avgLen)) * (t.base.includes(term) ? 1 : 0.6);
      hits.add(term);
    }
    const own = t.base.filter(b => hits.has(b)).length;
    s *= 1 + own / t.base.length;
    const head = words(d.e.title + ' ' + (d.e.from || '')).map(stem);
    if (t.base.some(b => head.includes(b))) s *= 1.25;
    // "what did they say…": what they wrote counts for more than your own letters and notes
    if (theySaid && !d.e.sent && d.p.fileId) s *= 1.3;
    return { d, s, hits: [...hits] };
  }).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
  const seen = new Set(), results = [];
  for (const x of scored) {
    const key = x.d.e.id + '|' + x.d.p.text.slice(0, 80);
    if (seen.has(key)) continue; seen.add(key);
    results.push({ id: x.d.e.id, title: x.d.e.title, from: x.d.e.from || '', date: dateOf(x.d.e), caseName: x.d.e.caseName || '', fileId: x.d.p.fileId, where: x.d.p.where, passage: x.d.p.text.slice(0, 700), hits: x.hits, score: Math.round(x.s * 100) / 100 });
    if (results.length >= max) break;
  }
  return { terms: t.base, results };
}

/** What I need to prove, for the front of a bundle: each point, with the documents (by their number in the bundle) and the words that show it. */
function proofHtml(name, points, docNos = {}) {
  const css = `<style>.pf{font:10.5pt/1.45 "Segoe UI",Arial,sans-serif;color:#111}.pf h1{font-size:17pt;margin:0 0 4pt}.pf table{border-collapse:collapse;width:100%;font-size:9.5pt}.pf th,.pf td{border:1px solid #ccc;padding:4pt 5pt;vertical-align:top;text-align:left}
    .pf th{background:#f1f1f1}.pf td.n{width:16pt;font-weight:700}.pf .q{display:block;margin-top:2pt;font-style:italic;color:#333}.pf .gap{color:#a3271f;font-weight:600}.pf tr{page-break-inside:avoid}.pf .muted{color:#555;font-size:9pt}</style>`;
  const rows = points.map((p, i) => `<tr><td class="n">${i + 1}</td><td><b>${esc(p.text)}</b>${p.notes ? `<div class="muted">${esc(p.notes)}</div>` : ''}</td><td>${p.links.length ? p.links.map(l => `<div>${docNos[l.id] ? `<b>Document ${docNos[l.id]}</b>: ` : ''}${esc(l.title)}${l.from ? ' (' + esc(l.from) + ')' : ''}${l.date ? ', ' + esc(ukDate(l.date)) : ''}${docNos[l.id] ? '' : ' <span class="muted">(not in this bundle)</span>'}${l.quote ? `<span class="q">“${esc(l.quote)}”</span>` : ''}</div>`).join('') : '<span class="gap">No evidence yet</span>'}</td></tr>`).join('');
  return `${css}<div class="pf"><h1>${esc(name)}: what I need to show</h1><p class="muted">Each point, and the documents in this bundle that show it.</p>
    <table><tr><th></th><th>Point</th><th>Evidence</th></tr>${rows || '<tr><td></td><td colspan="2">No points yet.</td></tr>'}</table></div>`;
}
module.exports = { proofHtml, chronology, summary, html, ask, terms, passages, partsOf, dateOf, stem, words };
