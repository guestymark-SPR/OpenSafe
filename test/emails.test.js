'use strict';
// 2.68: the details the Emails page lists, read from saved emails; and replies put with the email they answer.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const mailmeta = require('../src/mailmeta');
const { Store } = require('../src/store');
const SAMPLES = path.join(__dirname, 'fixtures', 'library');

test('an .eml file: sender, address, who to, time, attachments and first lines', () => {
  const r = mailmeta.read('mail.eml', fs.readFileSync(path.join(SAMPLES, 'mail.eml')));
  assert.strictEqual(r.title, 'Booking confirmed – ref EZ12345');
  assert.strictEqual(r.from, 'Eurotunnel Le Shuttle');
  assert.strictEqual(r.docDate, '2027-03-04');
  assert.strictEqual(r.email.addr, 'bookings@example.com');
  assert.strictEqual(r.email.at, '2027-03-04T10:15:00.000Z');
  assert.strictEqual(r.email.atts, 1);
  assert.deepStrictEqual(r.email.names, ['ticket.pdf']);
  assert.match(r.email.snippet, /^Your crossing on 29 June/);
  assert.strictEqual(r.email.subject, r.title);
});

test('an Outlook .msg file', () => {
  const r = mailmeta.read('outlook-inline.msg', fs.readFileSync(path.join(SAMPLES, 'outlook-inline.msg')));
  assert.strictEqual(r.title, 'Attach and inline');
  assert.strictEqual(r.email.at, '2021-07-27T22:19:50.000Z');
  assert.strictEqual(r.email.to, 'xmailuser@xmailserver.test');
  assert.ok(r.email.atts >= 1);
});

test('not an email: nothing', () => {
  assert.strictEqual(mailmeta.read('costs.xlsx', Buffer.from('x')), null);
  assert.ok(mailmeta.isEmailName('A.EML') && mailmeta.isEmailName('b.msg') && !mailmeta.isEmailName('c.pdf'));
});

test('replies and forwards go with the email they answer', () => {
  const k = mailmeta.threadKey;
  assert.strictEqual(k('Your claim'), 'your claim');
  assert.strictEqual(k('RE: Re: Your  claim'), 'your claim');
  assert.strictEqual(k('Fwd: [EXT] RE: Your claim'), 'your claim');
  assert.strictEqual(k('AW: WG: Rechnung'), 'rechnung');
  assert.strictEqual(k('Re[2]: Your claim'), 'your claim');
  assert.notStrictEqual(k('Your claim number'), k('Your claim'));
  assert.strictEqual(mailmeta.addrOf('"CMS" <CMS@Example.gov.uk>'), 'cms@example.gov.uk');
});

test('the store keeps the details, tidied; reading them later fills a blank sender but never changes yours', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmailt-'));
  const s = new Store(dir); s.load();
  const e = s.saveLibraryEntry({ kind: 'data', title: 'x', email: { subject: 'Hi', addr: 'A@B.COM', at: 'not a date', atts: -4, names: ['a.pdf', 5, ''], snippet: 'y'.repeat(500) } });
  assert.deepStrictEqual(Object.assign({}, e.email, { snippet: e.email.snippet.length }), { subject: 'Hi', addr: 'a@b.com', to: '', at: '', atts: 0, names: ['a.pdf', '5'], snippet: 240, msgId: '', inReplyTo: '' });
  // editing other details keeps them
  const e2 = s.saveLibraryEntry({ id: e.id, title: 'Renamed' });
  assert.strictEqual(e2.email.subject, 'Hi');
  const old = s.saveLibraryEntry({ kind: 'data', title: 'old', from: 'Mine' });
  s.setLibraryEmail(old.id, { subject: 'S', at: '2026-11-05T11:45:00.000Z' }, { from: 'Theirs', docDate: '2026-11-05' });
  const got = s.getLibraryEntry(old.id);
  assert.strictEqual(got.from, 'Mine');
  assert.strictEqual(got.docDate, '2026-11-05');
  assert.strictEqual(got.email.at, '2026-11-05T11:45:00.000Z');
});

test('2.70: flag and done are kept; the old "Emails" folder on emails becomes no folder (other files keep theirs)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmailf-'));
  const s = new Store(dir); s.load();
  const e = s.saveLibraryEntry({ kind: 'data', title: 'x', flag: 'flag' });
  assert.strictEqual(e.flag, 'flag');
  assert.strictEqual(s.saveLibraryEntry({ id: e.id, title: 'y' }).flag, 'flag');
  assert.strictEqual(s.saveLibraryEntry({ id: e.id, flag: 'done' }).flag, 'done');
  assert.strictEqual(s.saveLibraryEntry({ id: e.id, flag: 'nonsense' }).flag, '');
  const m = s.saveLibraryEntry({ kind: 'data', title: 'mail', folder: 'Emails', email: { subject: 'mail' } });
  const o = s.saveLibraryEntry({ kind: 'data', title: 'sheet', folder: 'Emails' });
  delete s.data.mailFolders268; s.save();
  const t = new Store(dir); t.load();
  assert.strictEqual(t.getLibraryEntry(m.id).folder, '');
  assert.strictEqual(t.getLibraryEntry(o.id).folder, 'Emails');
});

test('2.71: emails are unread until opened; marking read and unread; emails kept before count as read', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmails-'));
  const s = new Store(dir); s.load();
  const a = s.saveLibraryEntry({ kind: 'data', title: 'a', email: { subject: 'a' } });
  assert.strictEqual(a.seen, false);
  assert.strictEqual(s.setLibrarySeen([a.id], true), 1);
  assert.strictEqual(s.getLibraryEntry(a.id).seen, true);
  assert.strictEqual(s.setLibrarySeen([a.id], true), 0);
  assert.strictEqual(s.saveLibraryEntry({ id: a.id, title: 'renamed' }).seen, true);
  s.setLibrarySeen([a.id], false);
  const t = new Store(dir); t.load();
  assert.strictEqual(t.getLibraryEntry(a.id).seen, false);
  delete t.data.mailSeen271; t.save();
  const u = new Store(dir); u.load();
  assert.strictEqual(u.getLibraryEntry(a.id).seen, true);
});
