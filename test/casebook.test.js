'use strict';
// 2.37: New case (cases before any letters, with an aim), a case's summary and chronology, and Ask your paperwork.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/store');
const cb = require('../src/casebook');

function tmpStore() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opensafe-')); const s = new Store(dir); s.load(); return s; }
function cmsCase(s) {
  const add = (o, t) => { const e = s.saveLibraryEntry(Object.assign({ kind: 'document', caseName: 'CMS recalculation' }, o)); if (t) { s.addLibraryFile(e.id, 'a.txt', Buffer.from(t)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, t); } return s.getLibraryEntry(e.id); };
  return {
    dec: add({ title: 'Maintenance decision', from: 'Child Maintenance Service', ref: '12345678', docDate: '2026-05-14', actBy: '2026-06-13' }, 'Child Maintenance Service\n\nWe have used your gross weekly income from your employer, the Ministry of Defence.\n\nIf you disagree you can ask for a mandatory reconsideration within 30 days.'),
    mr: add({ title: 'MR request', from: 'Child Maintenance Service', sent: true, docDate: '2026-05-20', expectBy: '2026-06-19', posting: { method: 'Royal Mail Signed For', deliveredOn: '2026-05-21' } }),
    mrd: add({ title: 'MR decision', from: 'Child Maintenance Service', docDate: '2026-07-02' }, 'We have looked again at the decision.\n\nYour Armed Forces pension and EDP are not income from employment, so they were not used. The decision stays the same.'),
    mr2: add({ title: 'Second MR', from: 'Child Maintenance Service', sent: true, docDate: '2026-09-01', expectBy: '2026-10-01' }),
    call: add({ docType: 'Phone call', title: 'Call to CMS', from: 'Child Maintenance Service', docDate: '2026-10-10', actBy: '2026-10-20', notes: 'Asked about my pension being ignored', call: { direction: 'out', time: '10:15', person: 'Sarah', minutes: 25, promise: 'a call back' } })
  };
}

test('New case: a case before anything is in it, with an aim; renaming and deleting keep the letters', () => {
  const s = tmpStore();
  s.saveCase({ name: 'Veterans UK AFCS', aim: 'Higher AFCS award' });
  assert.deepStrictEqual(s.libraryCases().map(c => [c.name, c.count, c.aim]), [['Veterans UK AFCS', 0, 'Higher AFCS award']]);
  assert.throws(() => s.saveCase({ name: 'veterans uk afcs' }), /already a case/);
  const e = s.saveLibraryEntry({ kind: 'document', title: 'Award', caseName: 'Veterans UK AFCS' });
  s.saveCase({ name: 'AFCS claim', was: 'Veterans UK AFCS', aim: 'Tariff 8' });
  assert.strictEqual(s.getLibraryEntry(e.id).caseName, 'AFCS claim');
  assert.deepStrictEqual(s.libraryCases().map(c => [c.name, c.count, c.aim]), [['AFCS claim', 1, 'Tariff 8']]);
  // details for a case that came from its letters
  s.saveLibraryEntry({ kind: 'document', title: 'Letter', caseName: 'Council tax' });
  assert.doesNotThrow(() => s.saveCase({ name: 'Council tax', aim: 'Single person discount' }));
  s.deleteCase('AFCS claim');
  assert.strictEqual(s.getLibraryEntry(e.id).caseName, '');
  assert.deepStrictEqual(s.libraryCases().map(c => c.name), ['Council tax']);
});

test('chronology: every letter, call and reply in date order, with what was late, missed or waiting', () => {
  const s = tmpStore(); const x = cmsCase(s);
  s.saveCase({ name: 'CMS recalculation', aim: 'Use my pension and EDP, not my Army salary' });
  const sm = s.caseSummary('CMS recalculation', '2026-11-29');
  assert.deepStrictEqual(sm.rows.map(r => [r.date, r.kind]), [['2026-05-14', 'received'], ['2026-05-20', 'sent'], ['2026-07-02', 'received'], ['2026-09-01', 'sent'], ['2026-10-10', 'call']]);
  const flag = (id) => sm.rows.find(r => r.id === id).flags.map(f => [f.kind, f.text]);
  assert.deepStrictEqual(flag(x.mr.id), [['late', 'Replied 2 Jul 2026, after 42 days: 13 days late']]);
  assert.deepStrictEqual(flag(x.mr2.id), [['missed', 'No reply: due 1 Oct 2026, now 59 days overdue']]);
  assert.deepStrictEqual(flag(x.call.id), [['missed', 'Promise broken: due 20 Oct 2026, 40 days ago']]);
  assert.deepStrictEqual(flag(x.dec.id), [['missed', 'Your deadline passed: 13 Jun 2026']]);
  assert.match(sm.rows.find(r => r.id === x.mr.id).text, /Sent by Royal Mail Signed For, delivered 21 May 2026/);
  assert.match(sm.rows.find(r => r.id === x.call.id).text, /You phoned them, spoke to Sarah \(25 minutes\)\. Asked about my pension being ignored\. Promised: a call back\./);
  // the summary: facts and figures only
  assert.match(sm.paras[0], /^CMS recalculation: dealing with Child Maintenance Service \(reference 12345678\)\. It started on 14 May 2026, 7 months ago, and the latest entry is from 10 October 2026\.$/);
  assert.strictEqual(sm.paras[1], 'What you want: Use my pension and EDP, not my Army salary.');
  assert.match(sm.paras[2], /2 letters received, 2 letters sent, 1 phone call\. They have replied to 1 of your 2 letters, taking 42 days on average \(longest 42 days\)\./);
  assert.match(sm.paras.join(' '), /Their delays: 2 deadlines missed and still outstanding; 1 reply came late\./);
  assert.match(sm.paras.join(' '), /Your deadlines passed without being marked done: Maintenance decision/);
  assert.deepStrictEqual(sm.missed.map(m => m.title).sort(), ['Call to CMS', 'Second MR']);
  // marking things done changes it
  s.saveLibraryEntry(Object.assign({}, s.getLibraryEntry(x.call.id), { actDone: true }));
  assert.deepStrictEqual(s.caseSummary('CMS recalculation', '2026-11-29').rows.find(r => r.id === x.call.id).flags.map(f => f.kind), ['done']);
  // as a page for the PDF and the bundle, with document numbers
  const h = cb.html(sm, { bundle: true, docNos: { [x.dec.id]: 1 }, today: '2026-11-29' });
  assert.match(h, /CMS recalculation: summary and chronology/); assert.match(h, /Missed deadlines \(theirs\)/); assert.match(h, /<td>1<\/td>/);
});

test('Ask your paperwork: quotes the passages that answer, best first, and only from the chosen case', () => {
  const s = tmpStore(); cmsCase(s);
  const other = s.saveLibraryEntry({ kind: 'document', title: 'Pension statement', from: 'Veterans UK', caseName: 'AFCS' });
  s.addLibraryFile(other.id, 'p.txt', Buffer.from('Your Armed Forces Pension Scheme statement. Your pension is paid monthly.'));
  s.setLibraryText(other.id, s.getLibraryEntry(other.id).files[0].id, 'Your Armed Forces Pension Scheme statement. Your pension is paid monthly.');
  const r = s.askPaperwork('What did CMS say about my pension?', 'CMS recalculation');
  assert.deepStrictEqual(r.terms, ['cms', 'pension']);
  assert.ok(r.results.length >= 2);
  assert.ok(r.results.every(x => x.caseName === 'CMS recalculation'));
  assert.ok(r.results.some(x => /Armed Forces pension and EDP are not income from employment/.test(x.passage) && x.title === 'MR decision'));
  assert.ok(r.results.some(x => x.where === 'What was said on the call'));
  const all = s.askPaperwork('pension paid monthly', '');
  assert.strictEqual(all.results[0].title, 'Pension statement');
  assert.deepStrictEqual(s.askPaperwork('the and of', '').results, []);
  assert.deepStrictEqual(s.askPaperwork('zebra crossing', '').results, []);
  // "income" finds letters that say "salary" or "pay" as well, and the other way round
  assert.ok(s.askPaperwork('salary', 'CMS recalculation').results.some(x => /gross weekly income/.test(x.passage)));
});
