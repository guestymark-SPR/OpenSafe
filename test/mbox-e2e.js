'use strict';
// 2.42 through the window: Import emails from a mailbox file: filter, tick, add; then the same again is skipped.
// Run: xvfb-run -a npx electron --no-sandbox test/mbox-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, dialog } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/mbox';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'osmbe-')), dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
const box = path.join(root, 'All mail Including Spam and Trash.mbox');
let txt = '';
for (let i = 1; i <= 30; i++) txt += `From ${i}@xxx Wed Jan 01 10:00:00 2026\nFrom: ${i % 3 ? 'Shop' : '"Veterans UK" <vuk@mod.gov.uk>'}\nSubject: ${i % 3 ? 'Offer ' + i : 'AFCS update ' + i}\nDate: Tue, ${i} Oct 2026 09:00:00 +0000\nX-Gmail-Labels: ${i % 3 ? 'Promotions' : 'AFCS'}\n\nMessage ${i} about your claim.\n\n`;
fs.writeFileSync(box, txt);
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [box] });
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (n) => { await wait(600); fs.writeFileSync(path.join(OUT, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await fire('mboxImport', { kind: 'data' }); await wait(1500);
      R.title = await js(`document.querySelector('#modal h2').innerText`);
      R.count = await js(`document.getElementById('mbCount').innerText`);
      await js(`(q => { q.value = 'veterans'; q.dispatchEvent(new Event('input')); })(document.getElementById('mbQ'))`); await wait(300);
      R.filtered = await js(`document.getElementById('mbCount').innerText`);
      await js(`document.getElementById('mbAll').click()`); await wait(200);
      R.ticked = await js(`document.getElementById('mbCount').innerText`);
      await shot('m1-picker');
      await js(`document.getElementById('mbForm').requestSubmit()`); await wait(4000);
      R.toast = await js(`document.getElementById('toast').innerText`);
      R.added = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.folder === 'Emails').map(e => e.title + ' | ' + e.from + ' | ' + e.docDate).sort())`);
      // again: all skipped
      await fire('mboxImport', { kind: 'data' }); await wait(1500);
      await js(`document.getElementById('mbAll').click()`); await wait(200);
      await js(`(() => { [...document.querySelectorAll('#mbList input')].forEach(c => { c.checked = false; }); const q = document.getElementById('mbQ'); q.value = 'AFCS update 3'; q.dispatchEvent(new Event('input')); })()`); await wait(300);
      await js(`document.getElementById('mbNone').click()`); await js(`document.getElementById('mbAll').click()`); await wait(200);
      await js(`document.getElementById('mbForm').requestSubmit()`); await wait(3000);
      R.again = await js(`document.getElementById('toast').innerText`);
      R.total = await js(`window.keep.getData().then(d => d.data.library.length)`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
