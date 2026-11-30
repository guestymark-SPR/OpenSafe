'use strict';
// Reminders as a calendar file (.ics) for Outlook, Google Calendar or the phone's calendar.
// Each reminder is an all-day event with a stable ID (the same reminder keeps the same ID in every
// file), with an alert at 9am the day before.

const esc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const day = (iso) => iso.replace(/-/g, '');
function nextDay(iso) { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); }
/** Lines over 75 bytes are folded (RFC 5545), without splitting a character. */
function fold(line) {
  const out = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}
const slug = (s) => String(s || 'reminder').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** @param reminders from store.reminders(): { kind, assetName, date, assetId|libraryId|policyId } */
function build(reminders, { now = new Date() } = {}) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OpenSafe//Reminders//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:OpenSafe reminders'];
  const seen = new Set();
  for (const r of reminders) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date || '')) continue;
    const who = r.assetId || r.libraryId || r.policyId || r.regularId || slug(r.assetName);
    const uid = r.uid ? `${r.uid}@opensafe` : `${slug(r.kind)}-${who}@opensafe`;
    if (seen.has(uid)) continue;
    seen.add(uid);
    const what = r.libraryId ? 'Documents' : r.policyId ? 'Insurance' : r.regularId ? 'Bills & budget' : r.appointmentId ? 'Calendar' : 'Items';
    // an appointment with a time is a timed event (local time, as written); everything else is all day
    const timed = /^([01]\d|2[0-3]):[0-5]\d$/.test(r.time || '');
    const hm = (t) => t.replace(':', '') + '00';
    const endT = timed ? (/^([01]\d|2[0-3]):[0-5]\d$/.test(r.endTime || '') && r.endTime > r.time ? r.endTime : `${String(Math.min(23, Number(r.time.slice(0, 2)) + 1)).padStart(2, '0')}${r.time.slice(2)}`) : '';
    lines.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp}`,
      ...(timed ? [`DTSTART:${day(r.date)}T${hm(r.time)}`, `DTEND:${day(r.date)}T${hm(endT)}`] : [`DTSTART;VALUE=DATE:${day(r.date)}`, `DTEND;VALUE=DATE:${day(nextDay(r.date))}`]),
      ...(r.where ? [`LOCATION:${esc(r.where)}`] : []),
      `SUMMARY:${esc(r.summary || `${r.kind}: ${r.assetName}`)}`, `DESCRIPTION:${esc(r.desc || `From OpenSafe (${what}). Open OpenSafe to see the details or mark it done.`)}`,
      timed ? 'TRANSP:OPAQUE' : 'TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(r.kind)}`, timed ? 'TRIGGER:-PT1H' : 'TRIGGER:-PT15H', 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return { text: lines.map(fold).join('\r\n') + '\r\n', count: seen.size };
}

module.exports = { build, fold };
