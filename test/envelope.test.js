'use strict';
const test = require('node:test'), assert = require('node:assert');
const E = require('../src/envelope');

test('envelopes: page size, address lines (commas split), return address on or off', () => {
  const to = { name: 'DWP', address: 'Mail Handling Site A, Wolverhampton, WV98 1AA' }, from = { name: 'Mark', address: '1 Test Road\nBirmingham' };
  assert.deepEqual(E.lines(to.name, to.address), ['DWP', 'Mail Handling Site A', 'Wolverhampton', 'WV98 1AA']);
  const dl = E.html({ size: 'DL', to, from });
  assert.match(dl, /@page\{size:220mm 110mm/); assert.match(dl, /DWP<br>Mail Handling Site A<br>Wolverhampton<br>WV98 1AA/); assert.match(dl, /please return to:<\/b>Mark<br>1 Test Road/);
  assert.match(E.html({ size: 'C5', to, from }), /229mm 162mm/);
  assert.doesNotMatch(E.html({ size: 'DL', to, from, returnAddress: false }), /return to/);
  assert.throws(() => E.html({ size: 'DL', to: {}, from }), /no address/);
  assert.match(E.html({ size: 'DL', to: { name: '<b>x</b>', address: 'y' } }), /&lt;b&gt;x/);
});

test('labels: one label at the chosen position of 21; out-of-range positions are kept on the sheet', () => {
  const to = { name: 'CMS', address: 'PO Box 249' };
  const cells = (h) => h.split('<div class="sheet">')[1].match(/<div class="lab">|<div><\/div>/g);
  const h5 = E.html({ size: 'label', to, position: 5 });
  assert.equal(cells(h5).length, 21); assert.equal(cells(h5).findIndex(c => c.includes('lab')), 4);
  assert.equal(cells(E.html({ size: 'label', to, position: 99 })).findIndex(c => c.includes('lab')), 20);
  assert.equal(cells(E.html({ size: 'label', to, position: 0 })).findIndex(c => c.includes('lab')), 0);
});
