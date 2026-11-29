'use strict';
// 2.42: jobs that come round again, fill-ups, meter readings, spares, pets and meters.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fuelStats, readingStats } = require('../src/upkeep');
const { Store } = require('../src/store');
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'osup-')); const s = new Store(d); s.load(); return s; };

test('miles per gallon between full fill-ups, with a top-up in between', () => {
  const st = fuelStats([
    { date: '2026-10-01', litres: 40, cost: 56, mileage: 10000, full: true },
    { date: '2026-10-10', litres: 10, cost: 14, mileage: 10150, full: false },
    { date: '2026-10-20', litres: 30, cost: 42, mileage: 10600, full: true }
  ]);
  assert.strictEqual(st.mpg, 68.2); // 600 miles on 40 litres = 8.8 UK gallons
  assert.strictEqual(st.costPerMile, 0.093); // £56 over 600 miles
  assert.strictEqual(st.total, 112);
});

test('meter use per day, and a reading lower than the last one is flagged', () => {
  const st = readingStats([{ date: '2026-10-01', value: 1000 }, { date: '2026-10-31', value: 1300 }, { date: '2026-11-10', value: 1290 }]);
  assert.strictEqual(st.perDay, 10);
  assert.ok(st.gaps[1].odd);
});

test('a job done goes in the service log and the next one is worked out', () => {
  const s = tmp();
  const a = s.saveAsset({ name: 'Harley Low Rider S', category: 'Vehicles', details: { kind: 'vehicle', mileage: '4,800' } });
  const j = s.saveUpkeep(a.id, 'jobs', { name: 'Service', every: 12, unit: 'month', miles: 5000, next: '2027-01-31', nextMiles: 5000 });
  // within 500 miles of the mileage due: a reminder now
  assert.ok(s.reminders(new Date(2026, 10, 29), 30).some(r => r.jobId === j.id && /at 5,000 miles/.test(r.kind)));
  const done = s.doneJob(a.id, j.id, { date: '2027-01-31', mileage: '5,020', cost: '250', by: 'Dealer' });
  assert.strictEqual(done.next, '2028-01-31');
  assert.strictEqual(done.nextMiles, 10020);
  const after = s.getAsset(a.id);
  assert.strictEqual(after.service[0].type, 'Service');
  assert.strictEqual(after.service[0].nextDueDate, '2028-01-31');
  assert.strictEqual(after.details.mileage, '5020', 'the mileage moves on');
  // a month from 31 January ends on the last day of February
  const f = s.saveUpkeep(a.id, 'jobs', { name: 'Tyre pressures', every: 1, unit: 'month', next: '2027-01-31' });
  assert.strictEqual(s.doneJob(a.id, f.id, { date: '2027-01-31' }).next, '2027-02-28');
  assert.throws(() => s.saveUpkeep(a.id, 'jobs', { name: 'Wash' }), /how often/);
});

test('fill-ups move the mileage on; spares, pets and meters are kept', () => {
  const s = tmp();
  const a = s.saveAsset({ name: 'Mercedes C220d', details: { kind: 'vehicle', mileage: '80000' } });
  s.saveUpkeep(a.id, 'fuel', { date: '2026-11-01', litres: '45.2', cost: '68.50', mileage: '80,412', full: true });
  assert.strictEqual(s.getAsset(a.id).details.mileage, '80412');
  s.saveUpkeep(a.id, 'spares', { name: 'Oil filter', partNo: 'A6511800109', qty: 2, where: 'Garage shelf' });
  assert.strictEqual(s.getAsset(a.id).spares[0].qty, 2);
  // edit keeps other fields
  s.saveAsset(Object.assign({}, s.getAsset(a.id), { notes: 'changed' }));
  assert.strictEqual(s.getAsset(a.id).fuel.length, 1);
  const dog = s.saveAsset({ name: 'Nala', category: 'Pets', details: { kind: 'pet', species: 'Dog', microchip: '977200000000000', born: '2020-05-01' } });
  assert.deepStrictEqual([dog.details.kind, dog.details.species, dog.details.born], ['pet', 'Dog', '2020-05-01']);
  const m = s.saveAsset({ name: 'Electricity meter', details: { kind: 'meter', meterType: 'Electricity', unit: 'kWh' } });
  s.saveUpkeep(m.id, 'readings', { date: '2026-11-01', value: '12,345.6' });
  assert.strictEqual(s.getAsset(m.id).readings[0].value, 12345.6);
});
