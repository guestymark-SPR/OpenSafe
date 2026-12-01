'use strict';
// 2.77.1: a secretary answer that never finishes (blank lines, or the same words over and over) is stopped and mended;
// an answer that's cut short is closed off; a model that hangs gives a plain message.
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const ai = require('../src/ai');

test('mendJson closes off JSON that was cut short at the last sensible point', () => {
  assert.strictEqual(ai.mendJson('{"a":1}'), '{"a":1}');
  assert.deepStrictEqual(JSON.parse(ai.mendJson('{"story":"x [1]","where":"half writ')), { story: 'x [1]' });
  assert.deepStrictEqual(JSON.parse(ai.mendJson('{"todo":[{"what":"a","by":""},{"what":"b')), { todo: [{ what: 'a', by: '' }] });
  assert.deepStrictEqual(JSON.parse(ai.mendJson('{"n":[1,2,3')), { n: [1, 2, 3] });
  assert.strictEqual(ai.mendJson('no json here'), null);
});

test('runaway: long blank runs and the same words again and again', () => {
  assert.ok(ai.runaway('{"a":"b"' + '\n'.repeat(450)));
  assert.ok(ai.runaway('{"story":"' + 'x'.repeat(3000) + 'and then CMS wrote again. '.repeat(20)));
  assert.ok(!ai.runaway('{"story":"' + 'A long but varied story. '.split('').map((c, i) => c + (i % 7)).join('').repeat(5)));
});

function server(handler) { return new Promise(res => { const s = http.createServer(handler); s.listen(11434, '127.0.0.1', () => res(s)); }); }

test('chat stops an answer that keeps writing blank lines, and mends what it had', async () => {
  let reqBody = null;
  const s = await server((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    reqBody = JSON.parse(b);
    res.write(JSON.stringify({ message: { content: '{"story":"CMS wrote [1].","where":"Waiting [2]."' } }) + '\n');
    let n = 0; const t = setInterval(() => { if (res.destroyed || n++ > 2000) { clearInterval(t); try { res.end(); } catch (_) {} return; } res.write(JSON.stringify({ message: { content: '\n\n\n\n\n' } }) + '\n'); }, 2);
    res.on('close', () => clearInterval(t));
  }); });
  try {
    const t0 = Date.now();
    const out = await ai.chat({ model: 'llama3.1:8b', messages: [{ role: 'user', content: 'x' }], format: 'json', maxTokens: 2500 });
    assert.deepStrictEqual(JSON.parse(out), { story: 'CMS wrote [1].', where: 'Waiting [2].' });
    assert.ok(Date.now() - t0 < 4000, 'stopped quickly');
    assert.strictEqual(reqBody.options.num_predict, 2500);
  } finally { s.close(); }
});

test('chat gives a plain message when the model goes quiet', async () => {
  const s = await server((req, res) => { req.on('data', () => {}); req.on('end', () => { res.write(''); /* never answers */ }); });
  try { await assert.rejects(ai.chat({ model: 'llama3.1:8b', messages: [{ role: 'user', content: 'x' }], format: 'json', stallMs: 300 }), /stopped answering/); }
  finally { s.closeAllConnections && s.closeAllConnections(); s.close(); }
});
