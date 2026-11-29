'use strict';
// 2.40: reply-by dates read from letters, and a case suggested from a letter's reference.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findDeadline } = require('../src/letterinfo');
const { Store } = require('../src/store');

test('reads the date you must reply or act by', () => {
  // "within one month", with the ask in the sentence before
  let d = findDeadline('If you disagree with this decision you can ask us to look at it again. You must do this within one month of the date of this letter.', '2026-11-10');
  assert.strictEqual(d.date, '2026-12-10');
  assert.match(d.why, /ask us to look at it again/);
  // a month from 31 January ends on the last day of February
  assert.strictEqual(findDeadline('Please reply within one month.', '2027-01-31').date, '2027-02-28');
  // days, weeks, words for numbers
  assert.strictEqual(findDeadline('Please send the information within 14 days.', '2026-11-10').date, '2026-11-24');
  assert.strictEqual(findDeadline('Please return the form within two weeks.', '2026-11-10').date, '2026-11-24');
  assert.strictEqual(findDeadline('You can appeal within twenty-eight days of this letter.', '2026-11-10').date, '2026-12-08');
  // working days skip Saturdays and Sundays (Fri 27 Nov + 10 working days = Fri 11 Dec)
  const w = findDeadline('Please reply within 10 working days.', '2026-11-27');
  assert.strictEqual(w.date, '2026-12-11'); assert.strictEqual(w.working, true);
  // a date written in the letter
  assert.strictEqual(findDeadline('Please return the enclosed form by 12 December 2026.', '').date, '2026-12-12');
  assert.strictEqual(findDeadline('Please contact us no later than 05/01/2027.', '').date, '2027-01-05');
});

test("doesn't take dates that aren't asking you to do something", () => {
  assert.strictEqual(findDeadline('Your next payment is due by 1 November 2026.', '2026-10-14'), null);
  assert.strictEqual(findDeadline('This offer is valid until 3 March 2027.', '2026-11-10'), null);
  assert.strictEqual(findDeadline('If you disagree you can appeal. You can find out more at gov.uk.', '2026-11-10'), null);
  // "within 14 days" with no date for the letter: not guessed
  assert.strictEqual(findDeadline('Please send it within 14 days.', ''), null);
});

const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'osdl-')); const s = new Store(d); s.load(); return s; };
const withText = (s, o, text) => { const e = s.saveLibraryEntry(Object.assign({ kind: 'document' }, o)); s.addLibraryFile(e.id, 'l.txt', Buffer.from(text)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, text); return s.data.library.find(x => x.id === e.id); };

test('a letter gets a suggested reply-by date and case; ticked ones are used', () => {
  const s = tmp();
  s.saveLibraryEntry({ kind: 'document', title: 'Award', from: 'Veterans UK', ref: 'AFCS/2026/88123', caseName: 'AFCS claim' });
  const today = new Date(); const base = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())).toISOString().slice(0, 10);
  const e = withText(s, { title: 'More information needed', docDate: base }, `Veterans UK\nYour reference: AFCS/2026/88123\n\nWe need more information about your injury. Please send it within 14 days of the date of this letter.`);
  assert.ok(e.suggest, 'suggested');
  assert.strictEqual(e.suggest.caseName, 'AFCS claim');
  assert.match(e.suggest.caseWhy, /AFCS\/2026\/88123/);
  assert.ok(e.suggest.actBy > base);
  // only the case is ticked
  const after = s.useSuggestion(e.id, true, ['caseName']);
  assert.strictEqual(after.caseName, 'AFCS claim');
  assert.strictEqual(after.actBy, '', 'the date was not ticked');
  assert.ok(!after.suggest && after.sugMoreDone);
  // asked once: looking again doesn't bring it back
  s.refreshSuggestions();
  assert.ok(!s.data.library.find(x => x.id === e.id).suggest);
});

test('past deadlines, sent letters and refs shared by two cases are not suggested', () => {
  const s = tmp();
  s.saveLibraryEntry({ kind: 'document', title: 'A', ref: 'REF-55501', caseName: 'One' });
  s.saveLibraryEntry({ kind: 'document', title: 'B', ref: 'REF 55501', caseName: 'Two' });
  const old = withText(s, { title: 'Old', docDate: '2020-01-01', ref: 'REF55501' }, 'Please reply within 14 days of the date of this letter. Our ref REF55501.');
  assert.ok(!old.suggest || (!old.suggest.actBy && !old.suggest.caseName), JSON.stringify(old.suggest));
  const sent = withText(s, { title: 'Mine', sent: true, docDate: '2099-01-01' }, 'Please reply within 14 days of the date of this letter.');
  assert.ok(!sent.suggest || !sent.suggest.actBy);
});

test('a reference typed later suggests the case for letters already read', () => {
  const s = tmp();
  const e = withText(s, { title: 'Letter', docDate: '2026-01-01' }, 'Child Maintenance Service\nOur reference: 12 3456 7890\nWe have made a decision.');
  assert.ok(!e.suggest || !e.suggest.caseName);
  s.saveLibraryEntry({ kind: 'document', title: 'Earlier', ref: '1234567890', caseName: 'CMS recalculation' });
  assert.strictEqual(s.refreshSuggestions('2026-11-29'), 1);
  assert.strictEqual(s.data.library.find(x => x.id === e.id).suggest.caseName, 'CMS recalculation');
});
