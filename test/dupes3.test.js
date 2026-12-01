'use strict';
// 2.69: Find duplicates compares what's inside files, not their names.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Store } = require('../src/store');
const fresh = () => { const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'osd3-'))); s.load(); return s; };
const letter = 'Dear Mr Guest we have looked again at your child maintenance calculation and we now use your Armed Forces pension and your Early Departure Payment as your income from 1 May 2026 the new weekly amount is shown below and your first payment at the new amount will be taken on 3 December 2026 if you think this is wrong you can ask us to look at it again within 30 days yours sincerely Child Maintenance Service';
const addText = (s, o, name, bytes, text) => { const e = s.saveLibraryEntry(o); const f = s.addLibraryFile(e.id, name, Buffer.from(bytes)); s.setLibraryText(e.id, f.id, text); return e.id; };

test('different files with the same words inside are found, whatever they are called', () => {
  const s = fresh();
  const a = addText(s, { kind: 'document', title: 'CMS letter' }, 'scan-001.pdf', 'pdf bytes one', letter);
  const b = addText(s, { kind: 'data', title: 'Downloaded' }, 'cms.pdf', 'pdf bytes two (re-saved)', 'Child Maintenance Service. ' + letter + ' Page 1 of 1');
  addText(s, { kind: 'document', title: 'CMS letter' }, 'other.pdf', 'pdf three', 'Dear Mr Guest thank you for your call today about your case we will write to you again once we have looked at the evidence you sent us which included payslips bank statements and a letter from Veterans UK about your pension and early departure payment awarded on discharge from the army in May 2026 kind regards');
  const g = s.findLibraryDuplicates();
  const words = g.find(x => x.reason.startsWith('The same words inside'));
  assert.ok(words, JSON.stringify(g.map(x => x.reason)));
  assert.deepStrictEqual(words.ids, [a, b].sort());
});

test('short or different texts are not matched', () => {
  const s = fresh();
  addText(s, { kind: 'document', title: 'A' }, 'a.txt', 'a', 'Thank you for your payment.');
  addText(s, { kind: 'document', title: 'B' }, 'b.txt', 'b', 'Thank you for your payment.');
  assert.ok(!s.findLibraryDuplicates().some(x => x.reason.startsWith('The same words')));
});

test('the exact same file under two names is found', () => {
  const s = fresh();
  const a = s.saveLibraryEntry({ kind: 'document', title: 'Council tax' }); s.addLibraryFile(a.id, 'bill.pdf', Buffer.from('same bytes'));
  const b = s.saveLibraryEntry({ kind: 'data', title: 'Something else' }); s.addLibraryFile(b.id, 'download (1).pdf', Buffer.from('same bytes'));
  const g = s.findLibraryDuplicates();
  assert.deepStrictEqual(g.map(x => x.reason), ['The same file']);
});

test('the same email saved as .eml and .msg', () => {
  const s = fresh();
  const m = { subject: 'Your claim', addr: 'cms@example.gov.uk', at: '2026-11-05T11:45:00.000Z' };
  const a = s.saveLibraryEntry({ kind: 'data', title: 'Your claim', email: m });
  const b = s.saveLibraryEntry({ kind: 'data', title: 'RE: Your claim (copy)', email: Object.assign({}, m, { at: '2026-11-05T11:45:30.000Z' }) });
  s.saveLibraryEntry({ kind: 'data', title: 'Your claim', email: Object.assign({}, m, { at: '2026-11-06T09:00:00.000Z' }) });
  const g = s.findLibraryDuplicates().find(x => x.reason === 'The same email, saved twice');
  assert.deepStrictEqual(g.ids, [a.id, b.id].sort());
});

test('items with the same photo or receipt, and a file kept with an item and in Documents', () => {
  const s = fresh();
  const x = s.saveAsset({ name: 'Drill' }), y = s.saveAsset({ name: 'Makita drill' }), z = s.saveAsset({ name: 'Saw' });
  s.addPhoto(x.id, 'IMG_1.jpg', Buffer.from('photo bytes')); s.addPhoto(y.id, 'copy.jpg', Buffer.from('photo bytes')); s.addPhoto(z.id, 'saw.jpg', Buffer.from('other'));
  const g = s.findDuplicates().find(d => d.reason === 'The same photo, receipt or manual');
  assert.deepStrictEqual(g.ids, [x.id, y.id].sort());
  const d = s.saveLibraryEntry({ kind: 'document', title: 'Saw photo' }); s.addLibraryFile(d.id, 'p.jpg', Buffer.from('other'));
  const c = s.findCrossDuplicates();
  assert.strictEqual(c.length, 1);
  assert.strictEqual(c[0].item.id, z.id);
  assert.strictEqual(c[0].lib[0].id, d.id);
  s.notDuplicateKey(c[0].key);
  assert.strictEqual(s.findCrossDuplicates().length, 0);
});

test('a reply that quotes the whole email before it is not a duplicate of it', () => {
  const s = fresh();
  addText(s, { kind: 'data', title: 'Your claim', email: { subject: 'Your claim', at: '2026-11-05T11:45:00.000Z' } }, 'a.eml', 'a', letter);
  addText(s, { kind: 'data', title: 'RE: Your claim', email: { subject: 'RE: Your claim', at: '2026-11-06T08:00:00.000Z' } }, 'b.eml', 'b', 'Thanks. ' + letter);
  assert.ok(!s.findLibraryDuplicates().length);
});
