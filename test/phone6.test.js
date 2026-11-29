'use strict';
// OpenSafe Capture export version 6 (OpenSafe 2.31): vehicle details typed on the phone, services logged on the
// phone, packing-list ticks, spending receipts for Bills & budget, and the "coming up" list in the phone's inventory.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/store');
const pv = require('../src/phoneview');

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opensafe-'));
  const s = new Store(dir); s.load(); return s;
}
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const later = (min) => new Date(Date.now() + min * 60000).toISOString();
const ID = (n) => `${String(n).padStart(8, '0')}-bbbb-4bbb-8bbb-bbbbbbbbbbbb`;
const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]).toString('base64');

test('vehicle details from the phone: new items get them, items already here only fill empty boxes', () => {
  const s = tmpStore();
  const r = s.importCapture({ format: 'opensafe-export', version: 6, items: [
    { id: ID(1), name: 'Harley Low Rider S', category: 'Vehicles', details: { kind: 'vehicle', reg: 'AB25 CDE', mileage: '4200', motDue: '2028-03-01', bogus: 'x' } },
    { id: ID(2), name: 'Dinghy', details: { kind: 'spaceship', reg: 'X' } }
  ] });
  assert.strictEqual(r.added, 2);
  assert.deepStrictEqual(s.getAsset(ID(1)).details, { kind: 'vehicle', reg: 'AB25 CDE', mileage: '4200', motDue: '2028-03-01' });
  assert.deepStrictEqual(s.getAsset(ID(2)).details, { kind: '' });
  // edited on the PC, then the phone sends the item again with more details
  s.saveAsset({ id: ID(1), details: { kind: 'vehicle', reg: 'AB25 CDE', mileage: '5000' } });
  const r2 = s.importCapture({ format: 'opensafe-export', version: 6, items: [{ id: ID(1), name: 'Harley', details: { kind: 'vehicle', reg: 'ZZ99 ZZZ', mileage: '4200', vin: '1HD1ABC' } }] });
  assert.strictEqual(r2.updated, 1);
  const d = s.getAsset(ID(1)).details;
  assert.strictEqual(d.reg, 'AB25 CDE'); // the PC's is kept
  assert.strictEqual(d.mileage, '5000');
  assert.strictEqual(d.vin, '1HD1ABC'); // the empty one is filled
  // a boat's details never land on a vehicle
  s.importCapture({ format: 'opensafe-export', version: 6, items: [{ id: ID(1), name: 'Harley', details: { kind: 'boat', hin: 'GB-123' } }] });
  assert.strictEqual(s.getAsset(ID(1)).details.kind, 'vehicle');
  assert.strictEqual(s.getAsset(ID(1)).details.hin, undefined);
});

test('a service logged on the phone: added to the log once, with the mileage and next MOT, even after a PC edit', () => {
  const s = tmpStore();
  const bike = s.saveAsset({ name: 'Harley', details: { kind: 'vehicle', reg: 'AB25 CDE', mileage: '4000', motDue: addDays(10) } });
  const next = addDays(375);
  const file = { format: 'opensafe-export', version: 6, items: [], updates: [
    { id: ID(10), itemId: bike.id, itemName: 'Harley', at: later(-5), kind: 'service', changes: {}, summary: 'MOT at 4,850 miles, £54.85', note: '',
      service: { date: addDays(0), type: 'MOT', mileage: '4,850', cost: '54.85', by: 'Bike Stop', description: 'Passed, no advisories', nextDueDate: next },
      documents: [{ id: ID(11), name: 'receipt-mot.jpg', type: 'image/jpeg', data: jpg }] }
  ] };
  // edited on the PC after the phone logged it: the service still goes in (it's a new entry, not a change of details)
  s.saveAsset({ id: bike.id, notes: 'Edited on the PC' });
  const r = s.importCapture(file);
  assert.strictEqual(r.services, 1);
  assert.strictEqual(r.documents, 1);
  const a = s.getAsset(bike.id);
  assert.strictEqual(a.service.length, 1);
  assert.deepStrictEqual([a.service[0].type, a.service[0].cost, a.service[0].by, a.service[0].nextDueDate, a.service[0].mileage], ['MOT', 54.85, 'Bike Stop', next, '4,850']);
  assert.strictEqual(a.details.mileage, '4,850');
  assert.strictEqual(a.details.motDue, next);
  assert.match(a.notes, /\(phone\): MOT at 4,850 miles/);
  // the MOT shows once in reminders, though it's on the vehicle and in the service log
  const mot = s.reminders(new Date(), 400).filter(x => x.assetId === bike.id && x.kind === 'MOT');
  assert.strictEqual(mot.length, 1);
  // importing the same file again adds nothing
  const r2 = s.importCapture(file);
  assert.strictEqual(r2.services, 0);
  assert.strictEqual(s.getAsset(bike.id).service.length, 1);
  // a lower reading never replaces a higher one
  s.importCapture({ format: 'opensafe-export', version: 6, items: [], updates: [{ id: ID(12), itemId: bike.id, at: later(1), kind: 'service', changes: {}, summary: 'Tyres', service: { date: addDays(0), type: 'Tyres', mileage: '100' } }] });
  assert.strictEqual(s.getAsset(bike.id).details.mileage, '4,850');
  assert.strictEqual(s.getAsset(bike.id).service.length, 2);
});

test('packing-list ticks from the phone update the list on the PC', () => {
  const s = tmpStore();
  const tent = s.saveAsset({ name: 'TentBox' });
  let t = s.saveTrip({ name: 'Ardennes tour' });
  s.setTripItems(t.id, [tent.id]);
  t = s.addTripExtra(t.id, 'Passport');
  const extra = t.extras[0];
  const r = s.importCapture({ format: 'opensafe-export', version: 6, items: [], tripTicks: [
    { tripId: t.id, key: tent.id, packed: true, back: false, at: later(0) },
    { tripId: t.id, key: extra.id, packed: false, back: true, at: later(0) }, // back means packed too
    { tripId: 'nope', key: tent.id, packed: true },
    { tripId: t.id, key: 'not-on-list', packed: true }
  ] });
  assert.strictEqual(r.ticks, 2);
  const after = s.data.trips.find(x => x.id === t.id);
  assert.deepStrictEqual([after.items[0].packed, after.items[0].back], [true, false]);
  assert.deepStrictEqual([after.extras[0].packed, after.extras[0].back], [true, true]);
  // the same again changes nothing
  assert.strictEqual(s.importCapture({ format: 'opensafe-export', version: 6, items: [], tripTicks: [{ tripId: t.id, key: tent.id, packed: true, back: false }] }).ticks, 0);
});

test('spending receipts: cash becomes a transaction, card waits for its bank payment, nothing twice', () => {
  const s = tmpStore();
  s.budget();
  const d0 = addDays(-3);
  const spending = [
    { id: ID(20), date: d0, amount: '12.50', shop: 'Greggs', category: 'eating out', paidWith: 'cash', note: 'Lunch', receipt: { name: 'receipt-greggs.jpg', type: 'image/jpeg', data: jpg } },
    { id: ID(21), date: d0, amount: '45.99', shop: 'Halfords', category: 'Car and bike', paidWith: 'card', receipt: { name: 'receipt-halfords.jpg', type: 'image/jpeg', data: jpg } },
    { id: ID(22), date: d0, amount: '0', shop: 'Nothing', paidWith: 'cash' }
  ];
  const r = s.importPhoneSpending(spending);
  assert.deepStrictEqual([r.cash, r.linked, r.waiting, r.errors.length], [1, 0, 1, 1]);
  const b = s.budget();
  const cash = b.transactions.find(t => t.key === 'phone-' + ID(20));
  assert.strictEqual(cash.amount, -1250);
  assert.strictEqual(cash.account, 'Cash');
  assert.strictEqual(b.categories.find(c => c.id === cash.categoryId).name, 'Eating out');
  const recEntry = s.data.library.find(e => e.id === cash.receiptId);
  assert.ok(recEntry, 'the receipt is in Data');
  assert.strictEqual(recEntry.folder, 'Receipts');
  assert.strictEqual(recEntry.files.length, 1);
  // a bank statement arrives with the card payment two days later: the receipt is linked to it
  const imp = s.importTransactions([
    { key: 'k1', date: addDays(-1), amount: -4599, description: 'HALFORDS 0123' },
    { key: 'k2', date: addDays(-1), amount: -4599, description: 'SOMEWHERE ELSE' }
  ], { bank: 'starling', account: 'Starling' });
  assert.strictEqual(imp.receipts, 1);
  const linked = s.budget().transactions.filter(t => t.receiptId);
  assert.strictEqual(linked.length, 2); // the cash one and the Halfords one
  const hal = s.budget().transactions.find(t => t.key === 'k1');
  assert.ok(hal.receiptId);
  assert.strictEqual(s.budget().categories.find(c => c.id === hal.categoryId).name, 'Car and bike');
  assert.strictEqual(s.budget().receiptsWaiting.length, 0);
  // the same file again: nothing added
  const r2 = s.importPhoneSpending(spending.slice(0, 2));
  assert.deepStrictEqual([r2.cash, r2.waiting, r2.skipped], [0, 0, 2]);
  assert.strictEqual(s.budget().transactions.filter(t => t.key === 'phone-' + ID(20)).length, 1);
  // a card receipt with a payment already imported is linked straight away; one too far from its date isn't
  s.importTransactions([{ key: 'k3', date: addDays(-2), amount: -899, description: 'TESCO' }, { key: 'k4', date: addDays(-2), amount: -300, description: 'CAFE' }], { bank: 'starling', account: 'Starling' });
  const r3 = s.importPhoneSpending([
    { id: ID(23), date: addDays(-3), amount: '8.99', shop: 'Tesco', paidWith: 'card' },
    { id: ID(24), date: addDays(-20), amount: '3.00', shop: 'Cafe', paidWith: 'card' }
  ]);
  assert.deepStrictEqual([r3.linked, r3.waiting], [1, 1]);
});

test('the phone inventory carries what is coming up and the spending categories', () => {
  const s = tmpStore();
  const bike = s.saveAsset({ name: 'Harley', details: { kind: 'vehicle', motDue: addDays(20) } });
  s.saveAsset({ name: 'Old phone', warrantyExpiry: addDays(-500) });
  const v = pv.buildView(s, {});
  assert.ok(v.coming.some(r => r.itemId === bike.id && r.kind === 'MOT' && r.date === addDays(20)));
  assert.ok(!v.coming.some(r => r.name === 'Old phone'), 'long-past warranties are left out');
  assert.ok(v.budgetCats.includes('Groceries'));
  assert.ok(!v.budgetCats.includes('Income'));
  const back = pv.decryptView(pv.encryptView(v, 'phone pass 1'), 'phone pass 1');
  assert.strictEqual(back.coming.length, v.coming.length);
});

test('bigger photos and Sell it text go in the phone inventory when asked, never vault photos or private details', () => {
  const s = tmpStore();
  const a = s.saveAsset({ name: 'Camera', brand: 'Sony', model: 'A7 III', serial: 'SN-SECRET-1', notes: 'Private note', purchasePrice: 1500, condition: 'Good' });
  for (const n of [1, 2, 3]) s.addPhoto(a.id, `p${n}.jpg`, Buffer.from('photo' + n));
  const plain = pv.buildView(s, {});
  assert.strictEqual(plain.items[0].pics, undefined);
  assert.strictEqual(plain.bigPhotos, undefined);
  assert.match(plain.items[0].listing.title, /Sony Camera A7 III/);
  assert.doesNotMatch(plain.items[0].listing.text, /SN-SECRET-1|Private note|1500/);
  const seen = [];
  const v = pv.buildView(s, { makePhoto: (buf) => { seen.push(buf.toString()); return 'data:image/jpeg;base64,' + buf.toString('base64'); } });
  assert.strictEqual(v.items[0].pics.length, 3);
  assert.deepStrictEqual(seen, ['photo1', 'photo2', 'photo3']);
  assert.strictEqual(v.bigPhotos, true);
  assert.strictEqual(v.photosLeftOut, 0);
  // the size limit: photos past it are left out and counted
  const old = pv.PHOTO_LIMITS.totalBytes; pv.PHOTO_LIMITS.totalBytes = 30;
  try {
    const v2 = pv.buildView(s, { makePhoto: () => 'data:image/jpeg;base64,' + 'A'.repeat(20) });
    assert.strictEqual(v2.items[0].pics.length, 1);
    assert.strictEqual(v2.photosLeftOut, 2);
  } finally { pv.PHOTO_LIMITS.totalBytes = old; }
});
