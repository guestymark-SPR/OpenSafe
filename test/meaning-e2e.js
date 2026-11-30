'use strict';
// 2.55 through the window: Settings → Secretary step 4 (Ask by meaning), the background index (a stand-in for
// Ollama's /api/embed), and Ask finding a letter that shares no words with the question.
// Run: xvfb-run -a npx electron --no-sandbox test/meaning-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/meaning';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osme-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const A = 'Your first instalment lands in your bank on 3 December 2026.\n\nIt will then come every four weeks.';
const B = 'The boiler service is booked for the spring.\n\nThe engineer will need access to the loft.';
{
  const s = new Store(dir); s.load();
  for (const [t, w] of [['Letter one', A], ['Letter two', B]]) {
    const e = s.saveLibraryEntry({ kind: 'document', title: t, from: 'Someone', docDate: '2026-11-20' });
    s.addLibraryFile(e.id, 'l.txt', Buffer.from(w)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, w);
  }
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' };
  s.save();
}
// "meaning": money words → one direction, house words → another, anything else → a third
const vec = (t) => /money|instalment|arrive|bank|paid/i.test(t) ? [1, 0.1, 0] : /boiler|engineer|loft|house/i.test(t) ? [0, 1, 0.1] : [0.1, 0, 1];
const embedded = [], chats = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }, { name: 'nomic-embed-text:latest', size: 1 }] }));
    if (req.url === '/api/embed') { const j = JSON.parse(b); embedded.push(...j.input); return res.end(JSON.stringify({ model: j.model, embeddings: j.input.map(vec) })); }
    if (req.url === '/api/chat') { const body = JSON.parse(b); chats.push(body.messages[body.messages.length - 1].content);
      res.write(JSON.stringify({ message: { content: 'On 3 December 2026 [1].' }, done: false }) + '\n'); return res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n'); }
    res.statusCode = 404; res.end('{}');
  });
});
srv.listen(11434, '127.0.0.1');
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 950); await wait(1500);
      // before: keywords alone find nothing for this question
      R.before = await js(`window.keep.aiRun('ask', { q: 'when will the money arrive' }, 'j1').then(() => 'answered', e => String(e.message).replace(/^.*?Error: /, '').slice(0, 60))`);
      await nav('settings'); await wait(1200);
      R.step4 = await js(`(document.getElementById('meaningStep') || {}).innerText`);
      await js(`document.getElementById('meaningOn').click()`);
      for (let i = 0; i < 20; i++) { await wait(500); const st = await js(`window.keep.meaningStatus()`); if (st.done === st.total && embedded.length) { R.status = st; break; } }
      await wait(600);
      R.step4after = await js(`(document.getElementById('meaningStep') || {}).innerText.replace(/\\s+/g, ' ')`);
      R.prefixes = [...new Set(embedded.map(t => t.split(':')[0]))];
      R.indexFile = fs.existsSync(path.join(dir, 'meaning-index'));
      R.noWordsInIndex = R.indexFile && !/instalment/.test(fs.readFileSync(path.join(dir, 'meaning-index'), 'utf8'));
      await js(`(s => { s.hidden = false; s.scrollIntoView(); document.getElementById('aiCard').scrollIntoView(); })(document.getElementById('aiCard').closest('section'))`); await wait(300);
      fs.writeFileSync(path.join(OUT, 'settings.png'), (await win.webContents.capturePage()).toPNG());
      const ans = await js(`window.keep.aiRun('ask', { q: 'when will the money arrive' }, 'j2')`);
      R.after = { text: ans.text, sources: ans.sources.map(s => `${s.title}:${(s.how || []).join('+')}:${s.passage.slice(0, 30)}`) };
      R.chatHadLetter = /instalment lands/.test(chats[chats.length - 1] || '');
      R.chatNoBoiler = !/boiler/.test(chats[chats.length - 1] || '');
      R.queryPrefix = embedded.filter(t => t.startsWith('search_query: ')).pop();
      // a changed letter gets its numbers worked out again
      const n0 = embedded.length;
      await js(`window.keep.getData().then(d => { const e = d.data.library.find(x => x.title === 'Letter two'); return window.keep.libSave(Object.assign({}, e, { title: 'Letter two (boiler)' })); }).then(x => x && x.title)`).then(t => { R.renamed = t; });
      for (let i = 0; i < 35; i++) { await wait(1000); if (embedded.length > n0) break; }
      R.reindexed = embedded.length - n0;
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
