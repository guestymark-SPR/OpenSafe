'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Store } = require('../src/store');

test('contact timeline: their letters, your replies, calls with promises, appointments; other names count; newest first', () => {
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'ct-'))); s.load();
  s.saveContact({ name: 'Child Maintenance Service', aliases: 'CMS' });
  const l = s.saveLibraryEntry({ kind: 'document', title: 'Calculation', from: 'CMS', docDate: '2026-11-14', points: [] });
  s.saveLibraryEntry({ kind: 'document', title: 'My reply', from: 'child maintenance service', sent: true, docDate: '2026-11-20' });
  s.saveLibraryEntry({ kind: 'document', docType: 'Phone call', title: 'Call', from: 'CMS', docDate: '2026-11-25', notes: 'Spoke   to Sarah', call: { promise: 'A call back' } });
  s.saveLibraryEntry({ kind: 'document', title: 'Gas', from: 'British Gas', docDate: '2026-11-01' });
  s.saveAppointment({ date: '2026-12-10', title: 'Caseworker call', libraryId: l.id });
  s.saveAppointment({ date: '2026-12-12', title: 'Meeting at the CMS office' });
  s.saveAppointment({ date: '2026-12-13', title: 'Dentist' });
  s.saveAppointment({ date: '2026-12-14', title: 'Pick up CMSX parts' });
  const t = s.contactTimeline('CMS');
  assert.deepEqual(t.map(x => `${x.date} ${x.kind} ${x.title}`), ['2026-12-12 appt Meeting at the CMS office', '2026-12-10 appt Caseworker call', '2026-11-25 call Call', '2026-11-20 sent My reply', '2026-11-14 received Calculation']);
  assert.equal(t[2].promise, 'A call back'); assert.equal(t[2].sub, 'Spoke to Sarah');
  assert.equal(s.contactTimeline('British Gas').length, 1, 'a sender who is not a contact');
  assert.deepEqual(s.contactTimeline(''), []);
});
