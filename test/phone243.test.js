'use strict';
// 2.43: manuals in the phone file, edits from the phone, and the return-by date.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const pv = require('../src/phoneview');
const { Store } = require('../src/store');
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'os243-')); const s = new Store(d); s.load(); return s; };

test("items' manuals go in the phone file, read from the item", async () => {
  const s = tmp();
  const a = s.saveAsset({ name: 'Boiler', brand: 'Worcester', model: 'Greenstar 30i' });
  s.addDocument(a.id, 'Greenstar manual.pdf', Buffer.from('%PDF-1.4 fake'), 'Manual');
  s.addDocument(a.id, 'receipt.pdf', Buffer.from('%PDF-1.4 fake'), 'Receipt');
  const m = s.phoneManuals(false);
  assert.deepStrictEqual(m.map(x => [x.title, x.folder, x.ownerId]), [['Boiler: Greenstar manual', 'Manuals', a.id]]);
  let readFrom = null;
  const res = await pv.buildDocs({ readAttachment: (id) => { readFrom = id; return Buffer.from('x'); } }, m, { pdfPages: async () => [Buffer.from('jpeg')], imageJpeg: () => null, htmlToPdf: async () => Buffer.alloc(0), fileHtml: async () => null });
  assert.strictEqual(readFrom, a.id, 'the file is read from the item');
  assert.strictEqual(res.docs[0].pages.length, 1);
  assert.deepStrictEqual(res.docs[0].assetIds, [a.id]);
});

test('details edited on the phone are applied, unless the PC changed the item since', () => {
  const s = tmp();
  const a = s.saveAsset({ name: 'Harley', serial: 'OLD', details: { kind: 'vehicle', mileage: '4800' } });
  const at = new Date(Date.now() + 1000).toISOString();
  s.importCapture({ format: 'opensafe-export', version: 7, items: [], updates: [{ id: '6f1c2a3b-4d5e-4f60-8a1b-2c3d4e5f6a7b', itemId: a.id, at, kind: 'edit', summary: 'Changed serial number, mileage', changes: { serial: 'NEW-1', mileage: '5200', purchasePrice: '21000' } }] });
  const b = s.getAsset(a.id);
  assert.deepStrictEqual([b.serial, b.details.mileage, b.purchasePrice], ['NEW-1', '5200', 21000]);
});

test('the last day to return something is reminded up to 14 days before', () => {
  const s = tmp();
  s.saveAsset({ name: 'Boots', supplier: 'Amazon', returnUntil: '2026-12-20' });
  assert.deepStrictEqual(s.reminders(new Date(2026, 11, 10), 30).filter(r => /return/.test(r.kind)).map(r => r.kind), ['Last day to return it to Amazon']);
  assert.strictEqual(s.reminders(new Date(2026, 10, 1), 30).filter(r => /return/.test(r.kind)).length, 0, 'not weeks ahead');
});
