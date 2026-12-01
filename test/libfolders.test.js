'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/store');

function fresh() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'oslf-')); const s = new Store(d); s.load(); return s; }

test('empty folders for Documents and Data: made, tidied, kept once', () => {
  const s = fresh();
  assert.strictEqual(s.addLibraryFolder('document', ' Tax /2026 '), 'Tax / 2026');
  s.addLibraryFolder('document', 'tax / 2026');
  assert.deepStrictEqual(s.data.libFolderList, [{ kind: 'document', path: 'Tax / 2026' }]);
  assert.throws(() => s.addLibraryFolder('document', ' / '), /name/);
  assert.throws(() => s.addLibraryFolder('photos', 'X'), /Documents or Emails/);
});

test('renaming a folder moves everything inside it, and the folders inside it', () => {
  const s = fresh();
  const a = s.saveLibraryEntry({ kind: 'document', title: 'A', folder: 'Tax' });
  const b = s.saveLibraryEntry({ kind: 'document', title: 'B', folder: 'Tax / 2026' });
  const c = s.saveLibraryEntry({ kind: 'document', title: 'C', folder: 'Taxis' });
  const d = s.saveLibraryEntry({ kind: 'data', title: 'D', folder: 'Tax' });
  s.addLibraryFolder('document', 'Tax / 2027');
  assert.strictEqual(s.renameLibraryFolder('document', 'Tax', 'HMRC'), 2);
  const f = (id) => s.data.library.find(e => e.id === id).folder;
  assert.deepStrictEqual([f(a.id), f(b.id), f(c.id), f(d.id)], ['HMRC', 'HMRC / 2026', 'Taxis', 'Tax']);
  assert.deepStrictEqual(s.data.libFolderList, [{ kind: 'document', path: 'HMRC / 2027' }]);
});

test('only an empty folder can be removed', () => {
  const s = fresh();
  s.saveLibraryEntry({ kind: 'data', title: 'D', folder: 'Emails / Old' });
  s.addLibraryFolder('data', 'Emails / Spare');
  assert.throws(() => s.removeLibraryFolder('data', 'Emails'), /Move what's in this folder out first/);
  s.removeLibraryFolder('data', 'Emails / Spare');
  assert.deepStrictEqual(s.data.libFolderList, []);
});

test('renaming a place moves its items, the places inside it, and its photos and videos', () => {
  const s = fresh();
  s.saveAsset({ name: 'Sofa', location: 'Home / Lounge' });
  s.saveAsset({ name: 'Lamp', location: 'Home / Lounge / Corner' });
  s.saveAsset({ name: 'Rug', location: 'Home / Lounge room' });
  s.data.places['Home / Lounge'] = { id: 'p1', files: [{ id: 'f1', file: 'x', name: 'v.mp4', kind: 'video' }] };
  assert.strictEqual(s.renamePlace('Home / Lounge', 'Home / Living room'), 2);
  const loc = (n) => s.data.assets.find(a => a.name === n).location;
  assert.deepStrictEqual([loc('Sofa'), loc('Lamp'), loc('Rug')], ['Home / Living room', 'Home / Living room / Corner', 'Home / Lounge room']);
  assert.ok(s.data.places['Home / Living room'] && !s.data.places['Home / Lounge']);
  assert.ok(s.data.locations.includes('Home / Living room') && !s.data.locations.includes('Home / Lounge'));
});

test('the folder list survives saving and loading', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'oslf-'));
  const s = new Store(d); s.load(); s.addLibraryFolder('data', 'Car'); s.save();
  const t = new Store(d); t.load();
  assert.deepStrictEqual(t.data.libFolderList, [{ kind: 'data', path: 'Car' }]);
});
