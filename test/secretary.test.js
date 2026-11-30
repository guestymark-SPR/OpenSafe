'use strict';
// 2.44: key points read from letters, and the secretary's link to Ollama on this PC (tested against a stand-in).
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { keyPoints } = require('../src/keypoints');
const { Store } = require('../src/store');

const LETTER = `Veterans UK
Date: 10 November 2026
Our reference: AFCS/2026/88123

Dear Mr Guest

We have now considered your claim and have decided to make an award at tariff level 12 for your knee injury. This means you will receive a lump sum of £15,500.

You will also receive a Guaranteed Income Payment of £412.30 a week, backdated to 1 May 2026.

We need more information about your back condition. Please send copies of your hospital letters within 28 days of the date of this letter.

Your medical assessment is booked for 14 January 2027 at 10am at Norcross.

If you disagree with this decision you can ask us to look at it again. You must do this within one month of the date of this letter. After that you can appeal to the First-tier Tribunal.

Calls may be recorded for training purposes. Lines are open 8am to 5pm.`;

test('key points: decision, money, level, what they want, a date, rights with the time limit', () => {
  const pts = keyPoints(LETTER, '2026-11-10');
  const kinds = pts.map(p => p.kind);
  assert.ok(kinds.includes('decision') && kinds.includes('money') && kinds.includes('wants') && kinds.includes('event') && kinds.includes('rights') && kinds.includes('deadline'), kinds.join(','));
  assert.strictEqual(pts.find(p => p.kind === 'deadline').date, '2026-12-08');
  assert.strictEqual(pts.find(p => p.kind === 'event').date, '2027-01-14');
  assert.strictEqual(pts.find(p => p.kind === 'rights' && p.date).date, '2026-12-10');
  assert.ok(pts.some(p => p.amount === '£412.30'));
  assert.ok(!pts.some(p => /recorded|Lines are open/.test(p.text)), 'footers left out');
});

test('key points go on the letter and the case timeline; hidden ones stay hidden', () => {
  const s = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'oskp-'))); s.load();
  const e = s.saveLibraryEntry({ kind: 'document', title: 'Award letter', from: 'Veterans UK', docDate: '2026-11-10', caseName: 'AFCS claim' });
  s.addLibraryFile(e.id, 'l.txt', Buffer.from(LETTER)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, LETTER);
  const pts = s.data.library.find(x => x.id === e.id).points;
  assert.ok(pts.length >= 6);
  const sum = s.caseSummary('AFCS claim');
  assert.ok(sum.rows[0].points.length >= 6);
  assert.ok(sum.said.some(x => x.kind === 'decision'));
  const key = pts.find(p => p.kind === 'decision').key;
  s.setPointHidden(e.id, key, true);
  assert.ok(!s.caseSummary('AFCS claim').rows[0].points.some(p => p.key === key));
  // read again (say the text is read again): still hidden
  s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, LETTER);
  assert.ok(s.data.library.find(x => x.id === e.id).points.find(p => p.key === key).hidden);
  // a letter you sent has no key points
  const sent = s.saveLibraryEntry({ id: e.id, sent: true });
  assert.ok(!sent.points);
});

test('the secretary talks to Ollama on this PC: status, streamed answer, cloud models refused', async () => {
  const ai = require('../src/ai');
  let chatBody = null;
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
      if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
      if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 4900000000 }, { name: 'gpt-oss:120b-cloud', size: 0 }] }));
      if (req.url === '/api/chat') { chatBody = JSON.parse(b); res.write(JSON.stringify({ message: { role: 'assistant', content: 'They decided ' }, done: false }) + '\n'); res.end(JSON.stringify({ message: { role: 'assistant', content: 'tariff level 12 [1].' }, done: true }) + '\n'); return; }
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise(r => srv.listen(11434, '127.0.0.1', r));
  try {
    const st = await ai.status();
    assert.deepStrictEqual([st.running, st.version, st.models.map(m => m.name)], [true, '0.13.0', ['llama3.1:8b']]);
    ai.setName('Mark Guest');
    const parts = [];
    const text = await ai.chat({ model: 'llama3.1:8b', messages: ai.explainPrompt({ title: 'Award', from: 'Veterans UK', docDate: '2026-11-10' }, LETTER), onToken: t => parts.push(t) });
    assert.strictEqual(text, 'They decided tariff level 12 [1].');
    assert.deepStrictEqual(parts, ['They decided ', 'tariff level 12 [1].']);
    assert.strictEqual(chatBody.options.num_ctx, 16384);
    assert.match(chatBody.messages[0].content, /helping Mark/);
    assert.match(chatBody.messages[1].content, /\[1\] Letter received: "Award"/);
    await assert.rejects(ai.chat({ model: 'gpt-oss:120b-cloud', messages: [] }), /Cloud models are not used/);
    await assert.rejects(ai.pull('gpt-oss:120b-cloud'), /cloud models/);
  } finally { srv.close(); }
  const off = await ai.status();
  assert.strictEqual(off.running, false);
});
