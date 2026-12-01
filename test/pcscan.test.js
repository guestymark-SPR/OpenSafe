'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const P = require('../src/pcscan');

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pcs-'));
  const w = (rel, data = 'x') => { const p = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p; };
  w('Documents/CMS/calculation.pdf', 'pdf1'); w('Documents/CMS/notes.docx', 'docx'); w('Documents/photo.jpg', 'jpg'); w('Documents/empty.pdf', '');
  w('Documents/~$lock.docx', 'lock'); w('Documents/.hidden/secret.pdf', 'h'); w('Documents/node_modules/pkg/readme.pdf', 'n');
  w('AppData/Local/thing.pdf', 'a'); w('Downloads/manual.PDF', 'pdf2'); w('Downloads/copy-of-calc.pdf', 'pdf1'); w('OpenSafeData/library/x.pdf', 'own');
  return root;
}

test('walk: document types only, skips system, hidden, lock files, empty files and OpenSafe’s own data', async () => {
  const root = tree(), seen = [];
  const r = await P.walk([path.join(root, 'Documents'), path.join(root, 'Downloads'), root], { exts: P.TYPES.docs.exts, skip: [path.join(root, 'OpenSafeData')], onProgress: (p) => seen.push(p) });
  const rel = r.files.map(f => path.relative(root, f.path).split(path.sep).join('/')).sort();
  assert.deepEqual(rel, ['Documents/CMS/calculation.pdf', 'Documents/CMS/notes.docx', 'Downloads/copy-of-calc.pdf', 'Downloads/manual.PDF']);
  assert.equal(r.more, false); assert.ok(seen.length >= 1);
  const calc = r.files.find(f => f.name === 'calculation.pdf');
  assert.equal(calc.rel, 'CMS'); assert.equal(P.folderFor(calc), 'Documents / CMS');
  assert.equal(P.folderFor(r.files.find(f => f.name === 'manual.PDF')), 'Downloads');
});

test('walk: pictures only when asked; a limit; stopping', async () => {
  const root = tree();
  const r = await P.walk([root], { exts: P.TYPES.scans.exts, skip: [] });
  assert.deepEqual(r.files.map(f => f.name), ['photo.jpg']);
  const lim = await P.walk([root], { exts: P.TYPES.docs.exts, max: 2 });
  assert.equal(lim.files.length, 2); assert.equal(lim.more, true);
  const ac = new AbortController(); ac.abort();
  const st = await P.walk([root], { exts: P.TYPES.docs.exts, signal: ac.signal });
  assert.equal(st.stopped, true); assert.equal(st.files.length, 0);
});

test('fingerprints match for the same contents; places: usual folders that exist, OneDrive unticked', async () => {
  const root = tree();
  const a = await P.sha(path.join(root, 'Documents/CMS/calculation.pdf')), b = await P.sha(path.join(root, 'Downloads/copy-of-calc.pdf'));
  assert.equal(a, b);
  fs.mkdirSync(path.join(root, 'OneDrive'));
  const pl = P.places(root, {}, 'linux');
  assert.deepEqual(pl.map(p => [p.label, p.on]), [['Documents', true], ['Downloads', true], ['OneDrive', false], ['Your whole home folder', false]]);
});
