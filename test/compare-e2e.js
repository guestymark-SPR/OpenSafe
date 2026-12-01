'use strict';
// 2.62 through the window: a letter's More → Compare with another letter…, the picker (same case first), the
// amounts and dates side by side with what changed, and the secretary explaining (older letter is [1]).
// Run: xvfb-run -a npx electron --no-sandbox test/compare-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { app, BrowserWindow } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/compare';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oscmp-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const OLD = 'Child Maintenance Service\nWe have used your gross weekly income of £712.50 to work out your payments.\nYour weekly payment amount is £98.40.\nYour first payment is due on 1 July 2026.';
const NEW = 'Child Maintenance Service\nWe have used your gross weekly income of £356.10 to work out your payments.\nYour weekly payment amount is £49.20.\nYour first payment is due on 1 July 2026.\nArrears of £120.00 are now owed.';
{
  const s = new Store(dir); s.load(); s.saveCase({ name: 'CMS recalculation' });
  for (const [t, d, w, c] of [['CMS calculation (new)', '2026-11-14', NEW, 'CMS recalculation'], ['CMS calculation (June)', '2026-06-03', OLD, 'CMS recalculation'], ['Gas bill', '2026-11-01', 'Your bill is £80.00.', '']]) {
    const e = s.saveLibraryEntry({ kind: 'document', title: t, from: t === 'Gas bill' ? 'British Gas' : 'Child Maintenance Service', docDate: d, caseName: c });
    s.addLibraryFile(e.id, 'l.txt', Buffer.from(w)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, w);
  }
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' }; s.save();
}
const asked = [];
const srv = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }] }));
  if (req.url === '/api/version') return res.end('{"version":"0"}');
  if (req.url === '/api/chat') { const j = JSON.parse(b); asked.push(j.messages[1].content);
    res.write(JSON.stringify({ message: { content: 'Your weekly payment went down from £98.40 [1] to £49.20 [2].' }, done: false }) + '\n'); return res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n'); }
  res.statusCode = 404; res.end('{}'); }); });
srv.listen(11434, '127.0.0.1');
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const R = {};
    try {
      win.setSize(1320, 950); await wait(1500);
      const id = await js(`window.keep.getData().then(d => d.data.library.find(e => e.title === 'CMS calculation (new)').id)`);
      await js(`(b => { b.dataset.action = 'libOpen'; b.dataset.lib = '${id}'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(700);
      R.menuItem = await js(`!!document.querySelector('#view [data-action=cmpPick]')`);
      await js(`document.querySelector('#view [data-action=cmpPick]').click()`); await wait(400);
      R.picker = await js(`[...document.querySelectorAll('#cmpList [data-action=cmpOpen]')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())`);
      await js(`(q => { q.value = 'june'; q.dispatchEvent(new Event('input')); })(document.getElementById('cmpQ'))`); await wait(100);
      R.filtered = await js(`[...document.querySelectorAll('#cmpList [data-action=cmpOpen]:not(.hidden)')].length`);
      await js(`document.querySelector('#cmpList [data-action=cmpOpen]:not(.hidden)').click()`); await wait(1200);
      R.sides = await js(`[...document.querySelectorAll('.cmpside b')].map(b => b.innerText)`);
      R.rows = await js(`[...document.querySelectorAll('.cmptable tbody tr')].map(r => [...r.querySelectorAll('td')].map(td => (td.querySelector('b, .pill') || td).innerText.trim()).join(' | '))`);
      await js(`document.querySelector('[data-action=cmpSame]').click()`); await wait(300);
      R.withSame = await js(`document.querySelectorAll('.cmptable tbody tr').length`);
      R.sidebarPage = await js(`(document.querySelector('#nav .subbtn.on') || {}).innerText`);
      fs.writeFileSync(path.join(OUT, 'compare.png'), (await win.webContents.capturePage()).toPNG());
      await js(`document.querySelector('[data-action=cmpAi]').click()`); await wait(2500);
      R.modal = await js(`(document.querySelector('#modal:not(.hidden) .dialog') || {}).innerText`); R.toast = await js(`document.getElementById('toast').innerText`);
      const sw = BrowserWindow.getAllWindows().find(w => w !== win && !w.isDestroyed());
      R.secretary = sw ? await sw.webContents.executeJavaScript(`document.body.innerText.replace(/\\s+/g, ' ').slice(0, 400)`) : null;
      R.prompt = asked.length ? { olderFirst: asked[0].indexOf('£712.50') < asked[0].indexOf('£356.10'), headings: /What has changed/.test(asked[0]) } : null;
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
