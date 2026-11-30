'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Store } = require('../src/store');
const ics = require('../src/ics');
const mk = (dir) => { const s = new Store(dir || fs.mkdtempSync(path.join(os.tmpdir(), 'cal-'))); s.load(); return s; };

test('appointments: save, check, edit, delete, survive a reload', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-')), s = mk(dir);
  assert.throws(() => s.saveAppointment({ title: 'x' }), /day/);
  assert.throws(() => s.saveAppointment({ date: '2026-12-03' }), /what it is/);
  const a = s.saveAppointment({ date: '2026-12-03', time: '10:00', endTime: '11:30', title: 'PIP assessment', where: 'Norcross', time2: 'x' });
  assert.equal(a.time, '10:00'); assert.equal(a.endTime, '11:30');
  assert.equal(s.saveAppointment({ date: '2026-12-04', time: '25:00', title: 'Bad time' }).time, '');
  s.saveAppointment({ id: a.id, date: '2026-12-05', title: 'PIP assessment (moved)', time: '09:00' });
  const list = mk(dir).data.appointments;
  assert.equal(list.length, 2); assert.equal(list.find(x => x.id === a.id).date, '2026-12-05');
  assert.ok(s.deleteAppointment(a.id)); assert.throws(() => s.deleteAppointment(a.id), /not found/);
});

test('calendar events: appointments, bills and income, letters, reminders, in order, no doubles', () => {
  const s = mk();
  const a = s.saveAppointment({ date: '2026-12-03', time: '10:00', title: 'Assessment', where: 'Norcross' });
  s.saveAppointment({ date: '2026-12-03', title: 'All day thing', remind: false });
  s.saveRegular({ kind: 'bill', name: 'Rent', amount: 65000, every: 'month', next: '2026-12-01' });
  s.saveRegular({ kind: 'income', name: 'Pension', amount: 120000, every: 'month', next: '2026-12-15' });
  const ev = s.calendarEvents('2026-12-01', '2026-12-31', '2026-11-30');
  const k = ev.map(e => `${e.date} ${e.kind} ${e.title}`);
  assert.deepEqual(k, ['2026-12-01 bill Rent', '2026-12-03 appt Assessment', '2026-12-03 appt All day thing', '2026-12-15 income Pension']);
  assert.equal(ev[1].sub, 'Norcross'); assert.equal(ev[1].ref.appointmentId, a.id); assert.equal(ev[0].amount, 65000);
  // the appointment reminder shows in Reminders a week before, but not twice on the calendar; remind:false never
  const rem = s.reminders(new Date('2026-11-30T12:00:00Z'), 30).filter(r => r.appointmentId);
  assert.deepEqual(rem.map(r => r.assetName), ['Assessment at 10:00, Norcross']);
  // outside the range: nothing
  assert.equal(s.calendarEvents('2027-03-01', '2027-03-01', '2026-11-30').filter(e => e.kind === 'appt').length, 0);
});

test('calendar file: timed and all-day events, places, stable ids', () => {
  const out = ics.build([
    { date: '2026-12-03', time: '10:00', endTime: '11:30', where: 'Norcross', kind: 'Appointment', assetName: 'Assessment', summary: 'Assessment', appointmentId: 'a1', uid: 'appt-a1-20261203' },
    { date: '2026-12-01', kind: 'Bill', assetName: 'Rent', summary: 'Rent −£650.00', uid: 'bill-r1-20261201' },
  ]);
  assert.equal(out.count, 2);
  assert.match(out.text, /DTSTART:20261203T100000\r\nDTEND:20261203T113000/);
  assert.match(out.text, /LOCATION:Norcross/);
  assert.match(out.text, /UID:appt-a1-20261203@opensafe/);
  assert.match(out.text, /DTSTART;VALUE=DATE:20261201/);
  assert.match(out.text, /SUMMARY:Rent −£650\.00/);
});

test('appointment pack front page: questions with space, tick list, letter points, case events', () => {
  const P = require('../src/apptpack');
  const s = mk();
  const a = s.saveAppointment({ date: '2026-12-03', time: '10:00', endTime: '11:00', title: 'PIP <assessment>', where: 'Norcross', caseName: 'PIP claim', questions: '1. How is mobility scored?\n- Can I bring someone?\n\n', bring: 'Photo ID\n• Medication list' });
  assert.equal(a.questions.split('\n').length >= 2, true);
  assert.deepEqual(P.lines(a.bring), ['Photo ID', 'Medication list']);
  const h = P.frontHtml({ a, letter: { title: 'PIP letter', from: 'DWP', docDate: '2026-11-02', points: [{ label: 'Happening on a date', text: 'On 3 December.' }, { label: 'Hidden', text: 'x', hidden: true }] },
    rows: [{ date: '2026-11-02', kind: 'received', title: 'PIP letter', who: 'DWP' }], attached: [{ title: 'PIP letter', from: 'DWP', date: '2026-11-02' }], me: { name: 'Mark' }, today: '2026-11-30' });
  assert.match(h, /PIP &lt;assessment&gt;/);
  assert.match(h, /Thursday, 3 December 2026, 10:00–11:00/);
  assert.match(h, /<li>How is mobility scored\?<div class="ans">/);
  assert.match(h, /<ul class="tick"><li>Photo ID<\/li><li>Medication list<\/li>/);
  assert.match(h, /Happening on a date:<\/b> On 3 December/); assert.doesNotMatch(h, /Hidden/);
  assert.match(h, /Received:<\/b> PIP letter \(DWP\)/);
  assert.match(h, /In this pack/);
  assert.match(h, /default-src 'none'/);
});

test('appointments from the phone: new ones once, later changes win, deletes, edits of ones deleted here are left out', () => {
  const s = mk();
  const a = s.saveAppointment({ date: '2026-12-03', title: 'PC one' });
  const gone = s.saveAppointment({ date: '2026-12-09', title: 'Gone' }); s.deleteAppointment(gone.id);
  const nid = '11111111-2222-4333-8444-555555555555', later = '2099-01-01T00:00:00.000Z';
  const r = s._applyPhoneAppointments([
    { id: nid, created: true, date: '2026-12-04', time: '09:30', title: 'Tribunal', where: 'Birmingham', at: later },
    { id: a.id, date: '2026-12-05', title: 'PC one moved', at: later },
    { id: gone.id, date: '2026-12-10', title: 'Gone edited', at: later },
    { id: 'not-a-uuid', created: true, date: '2026-12-04', title: 'x' }
  ]);
  assert.deepEqual(r, { added: 1, changed: 1, deleted: 0, skipped: 2 });
  assert.deepEqual(s.data.appointments.map(x => `${x.date} ${x.title}`).sort(), ['2026-12-04 Tribunal', '2026-12-05 PC one moved']);
  assert.equal(s.data.appointments.find(x => x.title === 'Tribunal').id, nid);
  // the same again: nothing; an older change: skipped; a delete
  assert.deepEqual(s._applyPhoneAppointments([{ id: nid, created: true, date: '2026-12-04', title: 'Tribunal', at: later }]), { added: 0, changed: 0, deleted: 0, skipped: 1 });
  assert.equal(s._applyPhoneAppointments([{ id: a.id, title: 'Old', date: '2026-12-01', at: '2000-01-01T00:00:00Z' }]).skipped, 1);
  assert.equal(s._applyPhoneAppointments([{ id: nid, deleted: true, at: '2099-02-01T00:00:00Z' }]).deleted, 1);
  assert.equal(s.data.appointments.length, 1);
});

test('calendar on paper: month grid with whole weeks, week list, only the kinds chosen', () => {
  const CP = require('../src/calprint');
  assert.deepEqual(CP.span('month', '2026-12-15'), ['2026-11-30', '2027-01-03']);
  assert.deepEqual(CP.span('week', '2026-12-03'), ['2026-11-30', '2026-12-06']);
  const events = [{ date: '2026-12-03', time: '10:00', kind: 'appt', title: 'PIP <assessment>', sub: 'Norcross' }, { date: '2026-12-01', kind: 'bill', title: 'Rent', amount: 65000 }, { date: '2027-02-01', kind: 'appt', title: 'Outside' }];
  const m = CP.html({ mode: 'month', day: '2026-12-01', events, kinds: ['appt', 'bill'] });
  assert.match(m, /December 2026/); assert.match(m, /size:A4 landscape/); assert.match(m, /10:00 PIP &lt;assessment&gt;/); assert.match(m, /Rent −£650\.00/); assert.doesNotMatch(m, /Outside/);
  assert.equal((m.match(/<tr>/g) || []).length, 1 + 5);
  const w = CP.html({ mode: 'week', day: '2026-12-03', events, kinds: ['appt'] });
  assert.match(w, /Week of 30 November 2026/); assert.match(w, /Thursday 3 December/); assert.match(w, /<small>Norcross<\/small>/); assert.doesNotMatch(w, /Rent/);
});
