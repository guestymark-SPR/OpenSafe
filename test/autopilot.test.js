'use strict';
// 2.78: the secretary's autopilot — reminders, Calendar and cases done by itself, logged, and undone.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Store } = require('../src/store');

const TODAY = '2026-12-01';
function fresh() {
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'osap-'))); s.load();
  s.saveCase({ name: 'CMS recalculation' });
  return s;
}
const prep = (o) => Object.assign({ v: 1, summary: 'They want evidence.', whatToDo: 'Send it.', deadline: '', caseName: '', appointment: null }, o);

test('off by default: nothing happens', () => {
  const s = fresh();
  const e = s.saveLibraryEntry({ kind: 'document', title: 'CMS letter', from: 'CMS' });
  s.setPrep(e.id, prep({ deadline: '2026-12-14', caseName: 'CMS recalculation' }));
  assert.equal(s.autopilotSettings().on, false);
  assert.deepEqual(s.autopilotApply(e.id, TODAY), []);
  assert.equal(s.getLibraryEntry(e.id).actBy || '', '');
  assert.equal(s.autopilotLog().length, 0);
});

test('on: sets the reminder, adds the appointment, files into an existing case, and logs each', () => {
  const s = fresh(); s.setAutopilot({ on: true });
  const e = s.saveLibraryEntry({ kind: 'document', title: 'Medical assessment', from: 'DWP' });
  s.setPrep(e.id, prep({ deadline: '2026-12-14', caseName: 'cms recalculation', appointment: { what: 'PIP assessment', date: '2026-12-10', time: '10:30', where: 'Birmingham' } }));
  const done = s.autopilotApply(e.id, TODAY);
  assert.deepEqual(done.map(x => x.kind), ['remind', 'appt', 'case']);
  const got = s.getLibraryEntry(e.id);
  assert.equal(got.actBy, '2026-12-14');
  assert.equal(got.caseName, 'CMS recalculation', 'the case name is the one you already have, with your capitals');
  const a = s.data.appointments.find(x => x.libraryId === e.id);
  assert.ok(a); assert.equal(a.date, '2026-12-10'); assert.equal(a.time, '10:30'); assert.equal(a.where, 'Birmingham');
  assert.equal(s.autopilotLog().length, 3);
  // reading it again doesn't do anything twice
  assert.deepEqual(s.autopilotApply(e.id, TODAY), []);
  assert.equal(s.data.appointments.length, 1);
});

test('never over what you set yourself; no made-up cases; no past appointments; each part can be switched off', () => {
  const s = fresh(); s.setAutopilot({ on: true });
  const mine = s.saveLibraryEntry({ kind: 'document', title: 'Mine', actBy: '2026-12-05', caseName: 'Housing' });
  s.setPrep(mine.id, prep({ deadline: '2026-12-14', caseName: 'CMS recalculation' }));
  assert.deepEqual(s.autopilotApply(mine.id, TODAY), []);
  assert.equal(s.getLibraryEntry(mine.id).actBy, '2026-12-05');
  assert.equal(s.getLibraryEntry(mine.id).caseName, 'Housing');

  const made = s.saveLibraryEntry({ kind: 'document', title: 'Other' });
  s.setPrep(made.id, prep({ caseName: 'A case that does not exist', appointment: { what: 'Old', date: '2026-11-01' } }));
  assert.deepEqual(s.autopilotApply(made.id, TODAY), []);

  // the same appointment already in your Calendar (added by hand) isn't added again
  s.saveAppointment({ title: 'Dentist', date: '2026-12-20', time: '09:00' });
  const den = s.saveLibraryEntry({ kind: 'document', title: 'Dentist letter' });
  s.setPrep(den.id, prep({ appointment: { what: 'dentist', date: '2026-12-20', time: '09:00' } }));
  assert.deepEqual(s.autopilotApply(den.id, TODAY), []);

  s.setAutopilot({ remind: false, cases: false });
  const off = s.saveLibraryEntry({ kind: 'document', title: 'Third' });
  s.setPrep(off.id, prep({ deadline: '2026-12-14', caseName: 'CMS recalculation', appointment: { what: 'Call', date: '2026-12-03' } }));
  assert.deepEqual(s.autopilotApply(off.id, TODAY).map(x => x.kind), ['appt']);
  assert.deepEqual(s.autopilotSettings(), { on: true, remind: false, appt: true, cases: false });
});

test('a failed or empty reading does nothing; emails are marked as emails', () => {
  const s = fresh(); s.setAutopilot({ on: true });
  const bad = s.saveLibraryEntry({ kind: 'document', title: 'Bad' });
  s.setPrep(bad.id, { v: 1, error: 'Ollama stopped' });
  assert.deepEqual(s.autopilotApply(bad.id, TODAY), []);
  const m = s.saveLibraryEntry({ kind: 'data', title: 'Evidence needed', email: { subject: 'Evidence needed', addr: 'cms@example.gov.uk' } });
  s.setPrep(m.id, prep({ deadline: '2026-12-14' }));
  const d = s.autopilotApply(m.id, TODAY);
  assert.equal(d.length, 1); assert.equal(d[0].mail, true);
});

test('Undo puts things back, only if you haven\'t changed them since, and it isn\'t redone', () => {
  const s = fresh(); s.setAutopilot({ on: true });
  const e = s.saveLibraryEntry({ kind: 'document', title: 'Letter' });
  s.setPrep(e.id, prep({ deadline: '2026-12-14', caseName: 'CMS recalculation', appointment: { what: 'Meeting', date: '2026-12-10' } }));
  s.autopilotApply(e.id, TODAY);
  const log = s.autopilotLog(), id = (k) => log.find(x => x.kind === k).id;
  // you changed the reminder yourself: Undo leaves your date alone
  s.saveLibraryEntry({ id: e.id, actBy: '2026-12-12' });
  assert.equal(s.autopilotUndo([id('remind'), id('appt'), id('case')]), 3);
  const got = s.getLibraryEntry(e.id);
  assert.equal(got.actBy, '2026-12-12');
  assert.equal(got.caseName || '', '');
  assert.equal((s.data.appointments || []).length, 0);
  assert.ok(s.autopilotLog().every(x => x.undone));
  assert.equal(s.autopilotUndo([id('case')]), 0, 'undoing twice does nothing');
  // read again: what you undid stays undone
  s.saveLibraryEntry({ id: e.id, actBy: '' });
  assert.deepEqual(s.autopilotApply(e.id, TODAY), []);
});

test('the log is kept, saved and capped', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osap-'));
  const s = new Store(dir); s.load(); s.setAutopilot({ on: true });
  for (let i = 0; i < 510; i++) s._apLog({ kind: 'remind', entryId: 'x', title: 'T' + i });
  s.save();
  const t = new Store(dir); t.load();
  assert.equal(t.autopilotLog().length, 500);
  assert.equal(t.autopilotLog()[499].title, 'T509');
  assert.equal(t.autopilotSettings().on, true);
});

test('a statement read with the wrong year: its transactions move by whole years and keep their categories', () => {
  const s = fresh();
  const r = s.importTransactions([{ key: 'a', date: '2016-08-10', amount: -990, description: 'PAN PHARMACY' }, { key: 'b', date: '2016-02-29', amount: -100, description: 'LEAP DAY' }], { bank: 'nationwide', account: 'Nationwide' });
  const other = s.importTransactions([{ key: 'c', date: '2026-10-31', amount: -2756, description: 'KFC' }], { bank: 'starling', account: 'Starling' });
  const t = s.budget().transactions.find(x => x.description === 'PAN PHARMACY'); t.categoryId = 'health'; t.note = 'prescription';
  assert.equal(s.shiftImportYears(r.importId, 10), 2);
  const b = s.budget().transactions;
  assert.equal(b.find(x => x.description === 'PAN PHARMACY').date, '2026-08-10');
  assert.equal(b.find(x => x.description === 'PAN PHARMACY').categoryId, 'health');
  assert.equal(b.find(x => x.description === 'PAN PHARMACY').note, 'prescription');
  assert.equal(b.find(x => x.description === 'LEAP DAY').date, '2026-02-28');
  assert.equal(b.find(x => x.description === 'KFC').date, '2026-10-31', 'other imports untouched');
  assert.throws(() => s.shiftImportYears(r.importId, 0));
  void other;
});

test('importing a PDF statement again tidies the descriptions it read before, keeping categories', () => {
  const s = fresh();
  const first = s.importTransactions([{ key: 'p1', date: '2026-11-05', amount: -1820, description: 'Contactless Payment GREGGS BIRMINGHAM CSIS mobile number, we automatically send you alerts' }, { key: 'p2', date: '2026-11-04', amount: 8999, description: 'eBay' }], { bank: 'nationwide', account: 'Nationwide', loose: true, file: 'Nov 2026 Statement.pdf' });
  const csv = s.importTransactions([{ key: 'c1', date: '2026-11-06', amount: -500, description: 'CSV ROW' }], { bank: 'nationwide', account: 'Nationwide', file: 'export.csv' });
  const g = s.budget().transactions.find(t => /GREGGS/.test(t.description)); g.categoryId = 'eatout';
  const e = s.budget().transactions.find(t => t.description === 'eBay'); e.description = 'eBay sale (mine)'; e.edited = true;
  const again = s.importTransactions([{ key: 'q1', date: '2026-11-05', amount: -1820, description: 'Contactless Payment GREGGS BIRMINGHAM' }, { key: 'q2', date: '2026-11-04', amount: 8999, description: 'eBay O*2276' }, { key: 'q3', date: '2026-11-06', amount: -500, description: 'CSV ROW from pdf' }], { bank: 'nationwide', account: 'Nationwide', loose: true, file: 'Nov 2026 Statement.pdf' });
  assert.equal(again.added, 0); assert.equal(again.duplicates, 3); assert.equal(again.refreshed, 1);
  const tx = s.budget().transactions;
  assert.equal(tx.length, 3);
  assert.equal(tx.find(t => t.amount === -1820).description, 'Contactless Payment GREGGS BIRMINGHAM');
  assert.equal(tx.find(t => t.amount === -1820).categoryId, 'eatout');
  assert.equal(tx.find(t => t.amount === 8999).description, 'eBay sale (mine)', 'your own change stays');
  assert.equal(tx.find(t => t.amount === -500).description, 'CSV ROW', 'a CSV row isn\'t replaced by a PDF read');
  void first; void csv;
});
