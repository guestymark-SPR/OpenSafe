'use strict';
const test = require('node:test'), assert = require('node:assert');
const M = require('../src/meaning');

const L = (id, title, words, extra = {}) => Object.assign({ id, title, from: 'DWP', kind: 'document', docDate: '2026-10-01', text: { f1: words }, files: [{ id: 'f1', name: 'letter.pdf' }] }, extra);

test('pack and unpack keep the direction (one byte a number)', () => {
  const v = [0.3, -0.2, 0.9, 0.05, -0.7];
  const u = M.unpack(M.pack(v));
  const n = Math.hypot(...v), want = v.map(x => x / n);
  for (let i = 0; i < v.length; i++) assert.ok(Math.abs(u[i] - want[i]) < 0.02);
  assert.ok(Math.abs(M.cosine(u, u) - 1) < 1e-6);
  assert.equal(Buffer.from(M.pack(new Array(768).fill(0.1)), 'base64').length, 768);
});

test('todo: new and changed papers need numbers; gone ones are dropped; prefixes are added', () => {
  const ix = M.fresh(null);
  const a = L('a', 'Award letter', 'Your first payment will be made on 3 December 2026 into your account.');
  const b = L('b', 'Empty', '');
  let t = M.todo(ix, [a, b]);
  assert.deepEqual(t.map(x => x.e.id), ['a']);
  assert.match(M.docInput(a, t[0].parts[0]), /^search_document: Award letter \(from DWP\)\. Your first payment/);
  assert.equal(M.queryInput('when do I get paid'), 'search_query: when do I get paid');
  ix.docs.a = { sig: t[0].sig, v: [M.pack([1, 0, 0])] };
  assert.equal(M.todo(ix, [a, b]).length, 0);
  assert.deepEqual(M.progress(ix, [a, b]), { done: 2, total: 2, passages: 1 });
  a.text.f1 += '\n\nA second paragraph about the mobility component and how it is paid.';
  assert.equal(M.todo(ix, [a, b]).length, 1, 'changed words → redo');
  M.todo(ix, [b]); assert.equal(ix.docs.a, undefined, 'gone → dropped');
  assert.equal(M.fresh({ v: 0, model: M.MODEL, docs: { x: 1 } }).docs.x, undefined, 'old version → rebuilt');
});

test('search finds the nearest passage; fuse puts both lists together', () => {
  const ix = M.fresh(null);
  const a = L('a', 'Award letter', 'Your first payment will be made on 3 December 2026.\n\nYou can ask us to look at the decision again within one month.');
  const b = L('b', 'Council tax bill', 'Your council tax for 2026 to 2027 is £1,234.');
  const [ta, tb] = M.todo(ix, [a, b]);
  ix.docs.a = { sig: ta.sig, v: [M.pack([1, 0, 0]), M.pack([0, 1, 0])] };
  ix.docs.b = { sig: tb.sig, v: [M.pack([0, 0, 1])] };
  const r = M.search(ix, [a, b], [0.9, 0.1, 0.1]);
  assert.equal(r[0].id, 'a'); assert.match(r[0].passage, /first payment/); assert.equal(r[0].where, 'letter.pdf');
  assert.ok(r.every(x => x.sim >= 0.3)); assert.equal(r.length, 1, 'far-off passages left out');
  // a paper whose words changed since its numbers were worked out isn't searched by meaning
  a.title = 'Award letter (edited)'; assert.equal(M.search(ix, [a, b], [1, 0, 0]).length, 0);
  const words = [{ id: 'b', passage: 'Your council tax', title: 'Council tax bill' }, { id: 'a', passage: 'You can ask us', title: 'Award' }];
  const mean = [{ id: 'a', passage: 'You can ask us', title: 'Award', sim: 0.8 }, { id: 'a', passage: 'Your first payment', title: 'Award', sim: 0.7 }];
  const f = M.fuse(words, mean, 3);
  assert.deepEqual(f.map(x => x.passage.slice(0, 12) + ':' + x.how.join('+')), ['You can ask :words+meaning', 'Your council:words', 'Your first p:meaning']);
});
