'use strict';
// 2.59 through the window: a case's "What I need to prove" tab: add points, find letters by their words, link with
// the words that show it, link by hand, and the table at the front of the case's bundle.
// Run: xvfb-run -a npx electron --no-sandbox test/proof-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { app, dialog, shell } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/proof';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ospf-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const A = 'Veterans UK\n\nYour Armed Forces pension of £1,200.00 a month starts on 1 May 2026.\n\nThis is paid instead of your service pay.';
const B = 'Child Maintenance Service\n\nWe have used your Army salary of £3,100 a month to work out your payments.';
{
  const s = new Store(dir); s.load(); s.saveCase({ name: 'CMS recalculation' });
  for (const [t, f, w] of [['Pension award', 'Veterans UK', A], ['CMS calculation', 'Child Maintenance Service', B]]) {
    const e = s.saveLibraryEntry({ kind: 'document', title: t, from: f, docDate: '2026-05-20', caseName: 'CMS recalculation' });
    s.addLibraryFile(e.id, 'l.txt', Buffer.from(w)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, w);
  }
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' }; s.save();
}
const asked = [];
const srv = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }] }));
  if (req.url === '/api/chat') { const j = JSON.parse(b); asked.push(j.messages[1].content);
    const ans = JSON.stringify({ points: [{ n: 1, strength: 'some', why: 'The pension award shows the pension but not that the salary stopped.', more: 'Your final payslip from May 2026.' }, { n: 2, strength: 'strong', why: 'The CMS letter says it used your Army salary.', more: '' }, { n: 9, why: 'no such point' }], missing: [{ text: 'I told CMS about the change on time', why: 'Shows you reported it.' }] });
    res.write(JSON.stringify({ message: { content: ans }, done: false }) + '\n'); return res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n'); }
  res.statusCode = 404; res.end('{}'); }); });
srv.listen(11434, '127.0.0.1');
require('../src/main.js');
const bundleOut = path.join(dir, 'bundle.pdf');
dialog.showSaveDialog = async () => ({ canceled: false, filePath: bundleOut });
shell.openPath = async () => '';
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 950); await wait(1500);
      await fire('libCaseOpen', { case: 'CMS recalculation' }); await wait(700);
      R.tabs = await js(`[...document.querySelectorAll('.casetabs button')].map(b => b.innerText.trim())`);
      await js(`document.querySelector('.casetabs [data-v=proof]').click()`); await wait(500);
      const add = async (t) => { await js(`(f => { f.elements.text.value = ${JSON.stringify(t)}; f.requestSubmit(); })(document.getElementById('pfAdd'))`); await wait(900); };
      await add('My income is my pension, not my Army salary');
      await add('CMS used the wrong income');
      R.pills = await js(`[...document.querySelectorAll('.proofpt .pfhead .pill')].map(p => p.innerText.trim())`);
      // find letters for point 1, link the first with its words
      await js(`document.querySelectorAll('[data-action=proofFind]')[0].click()`); await wait(1200);
      R.found = await js(`[...document.querySelectorAll('.pffind .pflink')].map(l => l.querySelector('b').innerText)`);
      await js(`document.querySelector('[data-action=proofUse]').click()`); await wait(1000);
      // link point 2 by hand, with words
      await js(`document.querySelectorAll('[data-action=proofLink]')[1].click()`); await wait(400);
      await js(`(f => { [...f.querySelectorAll('input[name=d]')].find(i => i.closest('label').innerText.includes('CMS calculation')).checked = true; f.elements.quote.value = 'We have used your Army salary of £3,100 a month'; f.requestSubmit(); })(document.getElementById('pfLk'))`); await wait(1000);
      R.after = await js(`[...document.querySelectorAll('.proofpt')].map(c => c.querySelector('.pfhead .pill').innerText.trim() + ' | ' + [...c.querySelectorAll('.pflink b')].map(b => b.innerText).join(', '))`);
      R.tabLabel = await js(`document.querySelector('.casetabs [data-v=proof]').innerText.trim()`);
      // the secretary checks the list
      await js(`document.querySelector('[data-action=proofCheck]').click()`); await wait(2000);
      R.check = await js(`[...document.querySelectorAll('#pcForm label.rowi')].map(l => l.innerText.replace(/\\s+/g, ' ') + (l.querySelector('input').checked ? ' [x]' : ' [ ]'))`);
      fs.writeFileSync(path.join(OUT, 'check.png'), (await win.webContents.capturePage()).toPNG());
      R.askedHasQuote = /Your Armed Forces pension of £1,200.00|instalment|pension/.test(asked[0] || '') && /\(no evidence linked\)|CMS calculation/.test(asked[0] || '');
      await js(`document.querySelector('#pcForm input[name=mi]').click(); document.getElementById('pcForm').requestSubmit()`); await wait(1200);
      R.afterCheck = await js(`[...document.querySelectorAll('.proofpt')].map(c => c.querySelector('.pfhead b').innerText + ' / ' + ((c.querySelector('.pfhead .meta') || {}).innerText || ''))`);
      fs.writeFileSync(path.join(OUT, 'proof.png'), (await win.webContents.capturePage()).toPNG());
      // the bundle, with the table at the front
      const ids = await js(`window.keep.getData().then(d => d.data.library.map(e => e.id))`);
      await fire('libBundle', { ids: JSON.stringify(ids) }); await wait(500);
      R.bundleOption = await js(`!!document.querySelector('#bundleForm input[name=proof]')`);
      await js(`document.getElementById('bundleForm').requestSubmit()`); await wait(6000);
      R.bundleMade = fs.existsSync(bundleOut);
      if (R.bundleMade) fs.copyFileSync(bundleOut, path.join(OUT, 'bundle.pdf'));
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
