'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/store');
function fresh() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'osd2-')); const s = new Store(d); s.load(); return s; }

test('the same file kept twice is found, even under different names; a third copy joins the group', () => {
  const s = fresh();
  const a = s.saveLibraryEntry({ kind: 'document', title: 'Pension letter', from: 'Veterans UK' }); s.addLibraryFile(a.id, 'scan.pdf', Buffer.from('%PDF same'));
  const b = s.saveLibraryEntry({ kind: 'data', title: 'Attachment' }); s.addLibraryFile(b.id, 'other-name.pdf', Buffer.from('%PDF same'));
  const c = s.saveLibraryEntry({ kind: 'data', title: 'Two files' }); s.addLibraryFile(c.id, 'x.pdf', Buffer.from('%PDF same')); s.addLibraryFile(c.id, 'y.txt', Buffer.from('else'));
  const d = s.saveLibraryEntry({ kind: 'document', title: 'Different' }); s.addLibraryFile(d.id, 'd.pdf', Buffer.from('%PDF different'));
  const g = s.findLibraryDuplicates();
  assert.strictEqual(g.length, 1);
  assert.strictEqual(g[0].reason, 'The same file');
  assert.deepStrictEqual(g[0].ids.slice().sort(), [a.id, b.id, c.id].sort());
});

test('the same letter twice (same title, date and sender, different files) is found', () => {
  const s = fresh();
  const a = s.saveLibraryEntry({ kind: 'document', title: 'Council Tax bill 2026', from: 'Council', docDate: '2026-03-01' }); s.addLibraryFile(a.id, 'scan.jpg', Buffer.from('jpeg'));
  const b = s.saveLibraryEntry({ kind: 'document', title: 'council tax bill 2026', from: 'council', docDate: '2026-03-01' }); s.addLibraryFile(b.id, 'email.pdf', Buffer.from('pdf'));
  s.saveLibraryEntry({ kind: 'document', title: 'Council Tax bill 2026', from: 'Council', docDate: '2027-03-01' });
  const g = s.findLibraryDuplicates();
  assert.deepStrictEqual(g.map(x => [x.reason, x.ids.length]), [['Same title, date and sender', 2]]);
  // merged: the kept one gets the other file and its details; the other goes to the bin
  const r = s.mergeLibraryEntries(a.id, [b.id]);
  assert.strictEqual(r.filesCopied, 1);
  const k = s.data.library.find(e => e.id === a.id);
  assert.deepStrictEqual(k.files.map(f => f.name).sort(), ['email.pdf', 'scan.jpg']);
  assert.ok(!s.data.library.some(e => e.id === b.id));
  assert.ok(s.data.libBin.some(x => x.entry.id === b.id));
  assert.deepStrictEqual(s.findLibraryDuplicates(), []);
});

test('merging fills in missing details, joins links and tags, and skips files it already has', () => {
  const s = fresh();
  const item = s.saveAsset({ name: 'Boiler' });
  const a = s.saveLibraryEntry({ kind: 'document', title: 'Warranty' }); s.addLibraryFile(a.id, 'w.pdf', Buffer.from('W'));
  const b = s.saveLibraryEntry({ kind: 'document', title: 'Warranty copy', from: 'Worcester', ref: 'AB12', folder: 'House', caseName: 'Boiler', tags: ['heating'], notes: 'Five years' }); s.addLibraryFile(b.id, 'w-again.pdf', Buffer.from('W'));
  s.linkLibrary([b.id], item.id, true);
  const r = s.mergeLibraryEntries(a.id, [b.id]);
  assert.strictEqual(r.filesCopied, 0);
  const k = s.data.library.find(e => e.id === a.id);
  assert.deepStrictEqual([k.from, k.ref, k.folder, k.caseName, k.tags, k.notes, k.assetIds, k.files.length], ['Worcester', 'AB12', 'House', 'Boiler', ['heating'], 'Five years', [item.id], 1]);
});

test('"not duplicates" hides a group', () => {
  const s = fresh();
  const a = s.saveLibraryEntry({ kind: 'data', title: 'A' }); s.addLibraryFile(a.id, 'a.txt', Buffer.from('same'));
  const b = s.saveLibraryEntry({ kind: 'data', title: 'B' }); s.addLibraryFile(b.id, 'b.txt', Buffer.from('same'));
  const [g] = s.findLibraryDuplicates();
  s.notDuplicateKey(g.key);
  assert.deepStrictEqual(s.findLibraryDuplicates(), []);
});

test('places with the same name: written differently, and at different levels', () => {
  const s = fresh();
  s.data.locations = ['Garage', 'Home / Garage', 'Home / Living room', 'Home / living-room', 'Home / Bedrooms', 'Home / Bedroom', 'Mum\'s / Loft', 'Home / Loft / Box 1'];
  s.saveAsset({ name: 'Drill', location: 'Garage' });
  s.saveAsset({ name: 'Mower', location: 'Home / Garage' });
  const g = s.findNameDuplicates().filter(x => x.kind === 'place');
  const show = g.map(x => x.reason + ': ' + x.paths.map(p => p.path).join(' + ')).sort();
  assert.deepStrictEqual(show, [
    "Same name in different places: Home / Loft + Mum's / Loft",
    'Same name in different places: Garage + Home / Garage',
    'Same name, written differently: Home / Bedroom + Home / Bedrooms',
    'Same name, written differently: Home / Living room + Home / living-room'
  ].sort());
  // put Garage into Home / Garage
  s.mergeNames('place', 'Home / Garage', ['Garage']);
  assert.deepStrictEqual(s.data.assets.map(a => a.location), ['Home / Garage', 'Home / Garage']);
  assert.ok(!s.data.locations.includes('Garage'));
});

test('folders and cases with the same name are found and put together', () => {
  const s = fresh();
  s.saveLibraryEntry({ kind: 'document', title: 'A', folder: 'Tax', caseName: 'CMS' });
  s.saveLibraryEntry({ kind: 'document', title: 'B', folder: 'tax', caseName: 'C.M.S.' });
  s.addLibraryFolder('document', 'TAX');
  const g = s.findNameDuplicates();
  assert.deepStrictEqual(g.map(x => [x.kind, x.paths.map(p => p.path).sort().join('+')]).sort(), [['case', 'C.M.S.+CMS'], ['docfolder', 'TAX+Tax+tax']]);
  s.mergeNames('docfolder', 'Tax', ['tax', 'TAX']);
  s.mergeNames('case', 'CMS', ['C.M.S.']);
  assert.deepStrictEqual(s.data.library.map(e => [e.folder, e.caseName]), [['Tax', 'CMS'], ['Tax', 'CMS']]);
  assert.deepStrictEqual(s.data.libFolderList, [{ kind: 'document', path: 'Tax' }]);
  assert.deepStrictEqual(s.findNameDuplicates(), []);
});
