'use strict';
// 2.41: expiry dates on documents, receipts matched to items, paying twice, space used.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { findExpiry } = require('../src/letterinfo');
const { payingTwice } = require('../src/budget');
const { Store } = require('../src/store');
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'os241-')); const s = new Store(d); s.load(); return s; };
const withText = (s, o, text) => { const e = s.saveLibraryEntry(o); s.addLibraryFile(e.id, 'f.txt', Buffer.from(text)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, text); return s.data.library.find(x => x.id === e.id); };

test('reads when something runs out', () => {
  assert.strictEqual(findExpiry("PASSPORT\nDate of expiry / Date d'expiration\n12 MAR /MARS 30").date, '2030-03-12');
  assert.strictEqual(findExpiry('Expiry date: 14/08/2028').date, '2028-08-14');
  assert.strictEqual(findExpiry('This certificate is valid until 3 March 2027.').date, '2027-03-03');
  assert.strictEqual(findExpiry('Licence valid to 01.02.2031').date, '2031-02-01');
  assert.strictEqual(findExpiry('Thank you for your letter of 3 March 2027.'), null);
});

test('an expiry date is suggested, used, and reminded 60 days ahead', () => {
  const s = tmp();
  const e = withText(s, { kind: 'data', title: 'Passport scan' }, "Date of expiry / Date d'expiration\n12 MAR /MARS 30");
  assert.strictEqual(e.suggest.expires, '2030-03-12');
  s.useSuggestion(e.id, true, ['expires']);
  const r = s.reminders(new Date(2030, 0, 20), 30).filter(x => x.libraryId);
  assert.deepStrictEqual(r.map(x => [x.kind, x.date]), [['Expires', '2030-03-12']]);
  s.saveLibraryEntry({ id: e.id, expires: '2030-03-12', renewed: true });
  assert.strictEqual(s.reminders(new Date(2030, 0, 20), 30).filter(x => x.libraryId).length, 0, 'renewed: no reminder');
});

test('a receipt is matched to the item it is for', () => {
  const s = tmp();
  const drill = s.saveAsset({ name: 'Makita DHP484 drill', category: 'Tools' });
  s.saveAsset({ name: 'Drill', category: 'Tools' });
  const lap = s.saveAsset({ name: 'Laptop', serial: 'PF4X9K2L' });
  assert.strictEqual(withText(s, { kind: 'data', title: 'Screwfix receipt', folder: 'Receipts' }, 'Makita DHP484Z 18V Combi Drill\nTotal paid £79.99').suggest.assetId, drill.id);
  const o = withText(s, { kind: 'document', title: 'Order confirmation', docType: 'Bill' }, 'Your order\nSerial: PF4X9K2L');
  assert.strictEqual(o.suggest.assetId, lap.id);
  assert.match(o.suggest.assetWhy, /serial number/);
  s.useSuggestion(o.id, true, ['assetId']);
  assert.deepStrictEqual(s.data.library.find(x => x.id === o.id).assetIds, [lap.id]);
  assert.ok(!(withText(s, { kind: 'document', title: 'Council tax', docType: 'Bill' }, 'Council tax for your home. Drill.').suggest || {}).assetId, 'not a receipt, one plain word');
});

test('paying twice: same place, two accounts, two services doing one job', () => {
  const today = '2026-11-29';
  const b = { regular: [
    { id: 'a', kind: 'bill', name: 'Netflix', amount: 1099, every: 'month', subscription: true },
    { id: 'b', kind: 'bill', name: 'Disney+', amount: 799, every: 'month', subscription: true },
    { id: 'c', kind: 'bill', name: 'Spotify', amount: 1199, every: 'month', subscription: true },
    { id: 'd', kind: 'bill', name: 'Sky Broadband', amount: 3000, every: 'month' },
    { id: 'e', kind: 'bill', name: 'Sky TV', amount: 2600, every: 'month' }
  ], transactions: [
    { date: '2026-11-03', amount: -1199, description: 'Spotify', account: 'Starling' },
    { date: '2026-11-05', amount: -1199, description: 'Spotify', account: 'Nationwide' }
  ] };
  const t = payingTwice(b, today);
  const kinds = t.map(x => x.kind + ':' + x.title);
  assert.ok(kinds.some(k => /^same:2 regular payments to Sky/.test(k)), kinds.join(' | '));
  assert.ok(kinds.some(k => /^accounts:Spotify from 2 accounts/.test(k)), kinds.join(' | '));
  assert.ok(kinds.some(k => /^job:2 TV and film streaming services/.test(k)), kinds.join(' | '));
  assert.ok(!kinds.some(k => /music/.test(k)), 'one music service is fine');
});

test('space used lists the biggest files with what they belong to', () => {
  const s = tmp();
  const e = s.saveLibraryEntry({ kind: 'document', title: 'Big scan' });
  s.addLibraryFile(e.id, 'scan.pdf', Buffer.alloc(200000));
  const r = s.storageReport(5);
  assert.strictEqual(r.byKind.documents, 200000);
  assert.deepStrictEqual([r.biggest[0].owner, r.biggest[0].open.lib], ['Big scan', e.id]);
});
