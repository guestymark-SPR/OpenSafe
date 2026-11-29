'use strict';
// Sorting Documents and Data into folders by what's in them (2.35), and the date read from a document's words.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/store');
const { classify } = require('../src/autosort');
const bundle = require('../src/bundle');

function tmpStore() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opensafe-')); const s = new Store(dir); s.load(); return s; }
const doc = (s, kind, title, text, extra = {}) => {
  const e = s.saveLibraryEntry(Object.assign({ kind, title }, extra));
  s.addLibraryFile(e.id, 'scan.txt', Buffer.from(text));
  const f = s.getLibraryEntry(e.id).files[0];
  s.setLibraryText(e.id, f.id, text);
  return s.getLibraryEntry(e.id);
};

test('everyday topics: a clear winner is sure, a vague one is not, nothing is a guess', () => {
  const c = (title, from, text, ctx) => classify({ kind: 'document', title, from, text: { a: text } }, ctx || {});
  assert.deepStrictEqual([c('Letter', 'HMRC', 'Your tax code for the tax year').folder, c('Letter', 'HMRC', 'Your tax code').sure], ['Tax', true]);
  assert.strictEqual(c('Scan 001', '', 'Child Maintenance Service. Your maintenance calculation. Paying parent').folder, 'Child maintenance');
  assert.strictEqual(c('Statement', '', 'Starling Bank sort code 60-83-71 closing balance').folder, 'Bank & money');
  assert.strictEqual(c('Notes', '', 'we went to the shops and it was nice'), null);
  // ordinary words that are also abbreviations only count in capitals
  assert.strictEqual(c('Note', '', 'I will mod the bike and pip the post'), null);
  // two topics close together: not sure
  const mixed = c('Letter', '', 'insurance renewal for your vehicle registration');
  assert.strictEqual(mixed.sure, false);
});

test('your folders come first, then senders you filed before', () => {
  const ctx = { folders: ['Vehicles', 'Vehicles / Harley', 'Tax'] };
  const r = classify({ kind: 'document', title: 'Service booked', text: { a: 'Your Harley-Davidson Low Rider S is booked in' } }, ctx);
  assert.strictEqual(r.folder, 'Vehicles / Harley');
  assert.strictEqual(r.sure, true);
  // a topic uses your folder for it when you have one ("Taxes" for Tax)
  assert.strictEqual(classify({ kind: 'document', title: 'P60', from: 'HMRC', text: { a: 'tax year national insurance' } }, { folders: ['Money / Taxes'] }).folder, 'Tax');
  assert.strictEqual(classify({ kind: 'document', title: 'P60', from: 'HMRC', text: { a: 'tax year' } }, { folders: ['Money / Tax'] }).folder, 'Money / Tax');
  const rule = classify({ kind: 'document', title: 'Award', from: 'Veterans UK', text: {} }, { rules: [{ kind: 'document', from: 'veterans uk', folder: 'Army / AFCS' }] });
  assert.deepStrictEqual([rule.folder, rule.sure], ['Army / AFCS', true]);
  const yr = classify({ kind: 'document', title: 'Award', from: 'Veterans UK', docDate: '2026-05-01', text: {} }, { byYear: true, rules: [{ kind: 'document', from: 'veterans uk', folder: 'Army / AFCS' }] });
  assert.strictEqual(yr.folder, 'Army / AFCS / 2026');
});

test('automatic sorting: off by default, then files new things once, learns from your moves, and can be undone', () => {
  const s = tmpStore();
  const a = doc(s, 'document', 'Scan 1', 'HM Revenue and Customs\nYour tax code for the 2026 to 2027 tax year');
  assert.strictEqual(a.folder, '', 'off by default');
  s.setAutoSort({ on: true });
  const b = doc(s, 'document', 'Scan 2', 'HM Revenue and Customs\nYour tax code for the 2026 to 2027 tax year');
  assert.strictEqual(b.folder, 'Tax');
  assert.match(b.autoSorted.why, /HMRC|tax code/i);
  // things already in a folder never move
  const c = doc(s, 'document', 'Scan 3', 'HMRC tax code tax year', { folder: 'Keep here' });
  assert.strictEqual(c.folder, 'Keep here');
  // undo: out of the folder, and not sorted again
  s.undoAutoSort(b.id);
  assert.strictEqual(s.getLibraryEntry(b.id).folder, '');
  const f = s.getLibraryEntry(b.id).files[0];
  s.setLibraryText(b.id, f.id, 'HMRC tax code tax year');
  assert.strictEqual(s.getLibraryEntry(b.id).folder, '');
  // you move a sender's letter: the next one from them goes there too
  const d = doc(s, 'document', 'Award letter', 'Dear Mark, about your award', { from: 'Veterans UK' });
  s.moveLibrary([d.id], { folder: 'Army / AFCS' });
  const e2 = doc(s, 'document', 'Another letter', 'Dear Mark, more news', { from: 'Veterans UK' });
  assert.strictEqual(e2.folder, 'Army / AFCS');
  // renaming the folder updates what it learned
  s.renameLibraryFolder('document', 'Army', 'Military');
  const e3 = doc(s, 'document', 'Third letter', 'Dear Mark', { from: 'Veterans UK' });
  assert.strictEqual(e3.folder, 'Military / AFCS');
  // not sure: left where it is
  const vague = doc(s, 'data', 'notes.txt', 'shopping list: milk, bread');
  assert.strictEqual(vague.folder, '');
});

test('Sort into folders: suggestions for everything without a folder, applied as chosen', () => {
  const s = tmpStore();
  const a = doc(s, 'document', 'Scan 1', 'Child Maintenance Service. Your maintenance calculation. Paying parent. Receiving parent.');
  const b = doc(s, 'data', 'booking.pdf', 'Booking confirmation. Your reservation at the hotel. Check-in 30 June');
  doc(s, 'data', 'filed.pdf', 'Booking confirmation hotel', { folder: 'Already' });
  const sug = s.sortSuggestions();
  assert.deepStrictEqual(sug.map(x => [x.title, x.folder]).sort(), [['Scan 1', 'Child maintenance'], ['booking.pdf', 'Travel']].sort());
  assert.strictEqual(s.applySort([{ id: a.id, folder: 'Family/ CMS ' }, { id: b.id, folder: '' }]), 1);
  assert.strictEqual(s.getLibraryEntry(a.id).folder, 'Family / CMS');
  assert.strictEqual(s.getLibraryEntry(b.id).folder, '');
  assert.strictEqual(s.getLibraryEntry(a.id).autoSorted.reviewed, true);
});

test('the date written on a document is read from it, for timelines and bundles', () => {
  const s = tmpStore();
  const a = doc(s, 'document', 'Older letter', 'Child Maintenance Service\nDate: 3 March 2025\nPlease reply by 1 April 2025');
  const b = doc(s, 'data', 'email.eml', 'From: someone\nSent 12 January 2026\nHello');
  const c = doc(s, 'document', 'No date', 'Just some words without a date in them at all here');
  assert.strictEqual(a.textDate, '2025-03-03');
  assert.strictEqual(b.textDate, '2026-01-12');
  assert.strictEqual(c.textDate, undefined);
  // a date typed in still wins
  const typed = s.saveLibraryEntry(Object.assign({}, s.getLibraryEntry(a.id), { docDate: '2025-03-05' }));
  assert.strictEqual(typed.docDate, '2025-03-05');
  assert.strictEqual(s.getLibraryEntry(a.id).textDate, '2025-03-03');
  // the bundle orders by it: the email (Jan 2026) after the letter (Mar 2025), though added later... and before it in "newest"
  const order = bundle.orderEntries ? bundle.orderEntries([s.getLibraryEntry(b.id), s.getLibraryEntry(c.id), s.getLibraryEntry(a.id)]).map(e => e.title) : null;
  if (order) assert.deepStrictEqual(order, ['Older letter', 'email.eml', 'No date']);
  // entries read before 2.35 get their date when the data is next opened
  const dir = s.dir; delete s.data.textDatesRead; for (const e of s.data.library) delete e.textDate; s.save();
  const s2 = new Store(dir); s2.load();
  assert.strictEqual(s2.getLibraryEntry(b.id).textDate, '2026-01-12');
});
