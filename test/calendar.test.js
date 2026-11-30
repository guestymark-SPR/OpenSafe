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
