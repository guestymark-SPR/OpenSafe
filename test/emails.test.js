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

test('2.72: email rules: who from, subject, words (once read), attachments; in order; stop; never across documents', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osrules-'));
  const s = new Store(dir); s.load();
  assert.throws(() => s.saveMailRule({ when: {}, then: { flag: true } }), /which emails/);
  assert.throws(() => s.saveMailRule({ when: { from: 'x' }, then: {} }), /what the rule does/);
  const r1 = s.saveMailRule({ when: { from: 'dmrc' }, then: { folder: 'Medical / DMRC', flag: true } });
  assert.strictEqual(r1.name, 'From dmrc');
  s.saveMailRule({ when: { words: 'tribunal' }, then: { caseName: 'PIP appeal' } });
  s.saveMailRule({ when: { subject: 'AFPS' }, then: { folder: 'Pensions', read: true }, stop: true });
  s.saveMailRule({ when: { subject: 'AFPS' }, then: { flag: true } });
  assert.ok((s.data.caseList || []).some(c => c.name === 'PIP appeal'), 'a new case name makes the case');
  const mk = (title, email, text) => { const e = s.saveLibraryEntry({ kind: 'data', title, email }); const f = s.addLibraryFile(e.id, title + '.eml', Buffer.from(title)); return { id: e.id, fid: f.id, text }; };
  const a = mk('Appointment', { subject: 'Appointment', addr: 'dmrc-ne@mod.gov.uk' }, 'see you at the tribunal');
  const b = mk('AFPS update', { subject: 'RE: AFPS update', addr: 'pension@forpen.co.uk' }, 'nothing');
  const doc = s.saveLibraryEntry({ kind: 'document', title: 'Letter from DMRC', from: 'DMRC' });
  s.newMailRules([a.id, b.id, doc.id]);
  let A = s.getLibraryEntry(a.id), B = s.getLibraryEntry(b.id);
  assert.deepStrictEqual([A.folder, A.flag, A.caseName], ['Medical / DMRC', 'flag', ''], 'words wait until the email has been read');
  assert.deepStrictEqual([B.folder, B.seen, B.flag], ['Pensions', true, ''], 'stop: the rule after it did not flag');
  s.setLibraryText(a.id, a.fid, a.text);
  A = s.getLibraryEntry(a.id);
  assert.strictEqual(A.caseName, 'PIP appeal');
  assert.strictEqual(s.getLibraryEntry(doc.id).folder, '', 'documents are never touched by email rules');
  // a rule turned off does nothing; run now
  const r5 = s.saveMailRule({ when: { from: 'forpen' }, then: { folder: 'Forces pension' }, on: false });
  assert.strictEqual(s.applyMailRules(null, { onlyRule: r5.id }), 0);
  s.saveMailRule(Object.assign({}, r5, { on: true }));
  assert.strictEqual(s.applyMailRules(null, { onlyRule: r5.id }), 1);
  assert.strictEqual(s.getLibraryEntry(b.id).folder, 'Forces pension');
  s.moveMailRule(r5.id, -1); assert.strictEqual(s.mailRules()[3].id, r5.id);
  s.deleteMailRule(r5.id); assert.strictEqual(s.mailRules().length, 4);
});

test('2.72: the secretary reads new emails and any you ask it to', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osprep-'));
  const s = new Store(dir); s.load();
  const n = s.saveLibraryEntry({ kind: 'data', title: 'New', email: { subject: 'New', at: '2026-11-30T10:00:00Z' } });
  const o = s.saveLibraryEntry({ kind: 'data', title: 'Old', email: { subject: 'Old', at: '2026-01-01T10:00:00Z' }, seen: true });
  s.saveLibraryEntry({ kind: 'data', title: 'Sheet' });
  assert.deepStrictEqual(s.mailPrepList().map(e => e.id), [n.id]);
  s.mailPrepWant(o.id);
  assert.deepStrictEqual(s.mailPrepList().map(e => e.id), [n.id, o.id]);
  assert.strictEqual(s.saveLibraryEntry({ id: o.id, title: 'Old!' }).prepWant, true);
  assert.ok(!s.inboxList().length, 'emails never go into the Inbox');
});

test('2.75: a case keeps the story the secretary wrote; ticking its steps; the prompts ask for numbered links', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osstory-'));
  const s = new Store(dir); s.load();
  s.setCaseStory('CMS recalculation', { at: '2026-12-01T10:00:00Z', story: 'x [1]', where: 'y', todo: [{ what: 'Send it', by: '', who: 'me', refs: [1] }], waiting: [], items: [{ n: 1, id: 'a' }], count: 1 });
  assert.strictEqual(s.data.caseList.find(c => c.name === 'CMS recalculation').story.story, 'x [1]');
  assert.ok(s.setStoryTodo('cms recalculation', 0, true));
  assert.strictEqual(s.data.caseList[0].story.todo[0].done, true);
  assert.strictEqual(s.setStoryTodo('cms recalculation', 5, true), false);
  s.saveCase({ name: 'CMS recalculation', was: 'CMS recalculation', aim: 'Use my pension' });
  assert.ok(s.data.caseList[0].story, 'editing the case keeps its story');
  const ai = require('../src/ai');
  const st = ai.storyPrompt('CMS', 'aim', '[1] a');
  assert.match(st[0].content, /"todo"[\s\S]*"waiting"/); assert.match(st[1].content, /Case: "CMS"/);
  const fc = ai.findCasesPrompt('- "PIP claim"', '[1] a');
  assert.match(fc[0].content, /"newCases"[\s\S]*at least 2/);
});
