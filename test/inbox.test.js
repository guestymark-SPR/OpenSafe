'use strict';
// 2.53: which documents go in the Inbox, Done, the secretary's prep, and the JSON request.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Store } = require('../src/store');

test('new letters from others go in the Inbox; your own letters, calls, statements and Data don\'t', () => {
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'osib-'))); s.load();
  const letter = s.saveLibraryEntry({ kind: 'document', title: 'CMS decision', from: 'Child Maintenance Service' });
  const mine = s.saveLibraryEntry({ kind: 'document', title: 'My reply', sent: true });
  const call = s.saveLibraryEntry({ kind: 'document', docType: 'Phone call', title: 'Call to CMS', call: { direction: 'out' } });
  const stmt = s.saveLibraryEntry({ kind: 'document', docType: 'Bank statement', title: 'Starling' });
  const data = s.saveLibraryEntry({ kind: 'data', title: 'A photo' });
  assert.deepEqual(s.inboxList().map(e => e.title), ['CMS decision']);
  void mine; void call; void stmt; void data;
  // editing it keeps it in the Inbox and keeps the prep
  s.setPrep(letter.id, { v: 1, summary: 'They decided…', deadline: '2026-12-20', needsReply: true, draft: 'Thank you…' });
  s.saveLibraryEntry({ id: letter.id, title: 'CMS decision letter' });
  const again = s.getLibraryEntry(letter.id);
  assert.equal(again.inbox, 'new'); assert.equal(again.prep.summary, 'They decided…');
  assert.equal(s.inboxDone([letter.id]), 1);
  assert.equal(s.inboxList().length, 0);
  assert.equal(s.getLibraryEntry(letter.id).prep.draft, 'Thank you…'); // still there for later
  // kept after reopening
  const s2 = new Store(s.dir); s2.load(); assert.equal(s2.inboxList().length, 0);
});

test('the Inbox request asks for JSON with set keys, and only the cases listed', () => {
  const ai = require('../src/ai');
  ai.setName('Mark Guest');
  const m = ai.inboxPrompt({ title: 'Award', from: 'Veterans UK', docDate: '2026-11-10' }, 'Dear Mr Guest, we have decided…', ['AFCS claim']);
  assert.match(m[0].content, /Answer with JSON only/);
  for (const k of ['summary', 'action', 'whatToDo', 'deadline', 'deadlineWords', 'caseName', 'needsReply']) assert.match(m[0].content, new RegExp(`"${k}"`));
  assert.match(m[1].content, /cases: "AFCS claim"/);
});
