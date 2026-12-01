'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Store } = require('../src/store');
const mk = (dir) => { const s = new Store(dir || fs.mkdtempSync(path.join(os.tmpdir(), 'pin-'))); s.load(); return s; };

test('pins: toggle on and off, newest first, kept on reload, only known kinds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pin-')), s = mk(dir);
  s.togglePin('case', 'CMS recalculation'); s.togglePin('lib', 'abc');
  assert.deepEqual(s.data.pins.map(p => p.type + ':' + p.id), ['lib:abc', 'case:CMS recalculation']);
  s.togglePin('case', 'cms RECALCULATION');
  assert.deepEqual(s.data.pins.map(p => p.id), ['abc']);
  assert.throws(() => s.togglePin('nonsense', 'x'), /can't be pinned/);
  assert.equal(mk(dir).data.pins.length, 1);
});

test('saved searches: need a search or a filter, same name replaces, delete', () => {
  const s = mk();
  assert.throws(() => s.saveSearch({ name: 'x', kind: 'document', q: '', f: { sort: 'title' } }), /Search for something/);
  assert.throws(() => s.saveSearch({ name: '', q: 'a' }), /name/);
  const a = s.saveSearch({ name: 'DWP this year', kind: 'document', q: '', f: { from: 'DWP', when: 'year', caseName: '(none)', junk: 'x' } });
  assert.deepEqual(a.f, { from: 'DWP', when: 'year', caseName: '(none)' });
  const b = s.saveSearch({ name: 'dwp THIS year', kind: 'document', q: 'arrears', f: {} });
  assert.equal(b.id, a.id); assert.equal(s.data.savedSearches.length, 1); assert.equal(s.data.savedSearches[0].q, 'arrears');
  s.saveSearch({ name: 'DWP this year', kind: 'data', q: 'gpx' });
  assert.equal(s.data.savedSearches.length, 2, 'Documents and Data keep their own');
  assert.ok(s.deleteSearch(a.id)); assert.throws(() => s.deleteSearch(a.id), /Not found/);
});
