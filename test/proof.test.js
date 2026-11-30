'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { Store } = require('../src/store');
const cb = require('../src/casebook');

test('what I need to prove: points saved with their letters; gone letters dropped; bundle front page', () => {
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'pf-'))); s.load();
  s.saveCase({ name: 'CMS recalculation' });
  const a = s.saveLibraryEntry({ kind: 'document', title: 'Pension award', from: 'Veterans UK', docDate: '2026-05-20', caseName: 'CMS recalculation' });
  const b = s.saveLibraryEntry({ kind: 'document', title: 'Discharge letter', from: 'Army', docDate: '2026-05-01', caseName: 'CMS recalculation' });
  assert.throws(() => s.saveProof('No such case', []), /not found/);
  const out = s.saveProof('CMS recalculation', [
    { text: 'My income is my pension, not my Army salary', links: [{ id: a.id, quote: 'Your pension of £1,200 a month starts on 1 May 2026' }, { id: a.id, quote: 'dup' }, { id: 'gone', quote: 'x' }] },
    { text: 'I left the Army on 1 May 2026', links: [{ id: b.id }] },
    { text: 'Nothing yet' }, { text: '   ' }
  ]);
  assert.equal(out.length, 3);
  assert.equal(out[0].links.length, 1, 'duplicates and missing letters dropped');
  assert.match(out[0].id, /^[0-9a-f-]{36}$/);
  const v = s.proofView('cms RECALCULATION');
  assert.deepEqual(v.map(p => p.backed), [true, true, false]);
  assert.equal(v[0].links[0].title, 'Pension award'); assert.equal(v[0].links[0].date, '2026-05-20');
  // a letter deleted later: the point shows no evidence
  s.deleteLibraryEntry ? s.deleteLibraryEntry(b.id) : null;
  const h = cb.proofHtml('CMS recalculation', v, { [a.id]: 3 });
  assert.match(h, /what I need to show/); assert.match(h, /<b>Document 3<\/b>: Pension award \(Veterans UK\), 20 May 2026/);
  assert.match(h, /“Your pension of £1,200 a month starts on 1 May 2026”/);
  assert.match(h, /Discharge letter.*\(not in this bundle\)/);
  assert.match(h, /No evidence yet/);
  // saved in the case's details
  assert.equal(s.data.caseList.find(c => c.name === 'CMS recalculation').proof.length, 3);
});
