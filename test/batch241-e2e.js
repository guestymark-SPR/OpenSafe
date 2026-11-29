'use strict';
// 2.41 through the window: Runs out on (passport), a receipt linked to its item, Covered twice?, Paying twice?, Space used.
// Run: xvfb-run -a npx electron --no-sandbox test/batch241-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/b241';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'os241e-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  s.saveAsset({ name: 'Makita DHP484 drill', category: 'Tools' });
  const add = (o, t) => { const e = s.saveLibraryEntry(o); s.addLibraryFile(e.id, 'f.txt', Buffer.from(t)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, t); };
  add({ kind: 'data', title: 'Passport scan', folder: 'Identity' }, "PASSPORT\nDate of expiry / Date d'expiration\n12 MAR /MARS 30");
  add({ kind: 'data', title: 'Screwfix receipt', folder: 'Receipts' }, 'Screwfix\nMakita DHP484Z 18V Combi Drill\nTotal paid £79.99');
  s.savePolicy({ insurer: 'Nationwide FlexPlus', type: 'Travel', premium: 1800, renewalDate: '2027-05-01' });
  s.savePolicy({ insurer: 'Staysure', type: 'Travel', premium: 6500, renewalDate: '2027-02-01' });
  s.saveRegular({ kind: 'bill', name: 'Netflix', amount: 1099, every: 'month', next: '2026-12-05', subscription: true });
  s.saveRegular({ kind: 'bill', name: 'Disney+', amount: 799, every: 'month', next: '2026-12-09', subscription: true });
  s.importTransactions([{ key: 'n1', date: '2026-11-05', amount: -1099, description: 'Netflix' }], { bank: 'starling' });
  s.save();
}
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (n) => { await wait(600); fs.writeFileSync(path.join(OUT, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await nav('files'); await wait(700);
      R.pills = await js(`[...document.querySelectorAll('#libList .pill.sug')].map(p => p.innerText.trim())`);
      await js(`[...document.querySelectorAll('#libList tbody tr')].find(r => r.innerText.includes('Passport')).click()`); await wait(900);
      R.passport = await js(`[...document.querySelectorAll('#sugBox .sugrow')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())`);
      await fire('libSugUse'); await wait(800);
      R.passportRow = await js(`[...document.querySelectorAll('#view tr, #view .drow, #view div')].map(x => x.innerText).find(t => /^Runs out on/.test(t)) || ''`);
      await nav('files'); await wait(600);
      await js(`[...document.querySelectorAll('#libList tbody tr')].find(r => r.innerText.includes('Screwfix')).click()`); await wait(900);
      R.receipt = await js(`[...document.querySelectorAll('#sugBox .sugrow')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())`);
      await shot('a1-receipt');
      await fire('libSugUse'); await wait(800);
      R.linked = await js(`window.keep.getData().then(d => d.data.library.find(e => e.title === 'Screwfix receipt').assetIds.length)`);
      await nav('policies'); await wait(700);
      R.twiceCover = await js(`(document.getElementById('coveredTwice') || {}).innerText`);
      await shot('a2-insurance');
      await nav('budget'); await fire('bTab', { t: 'save' }); await wait(800);
      R.payingTwice = await js(`[...document.querySelectorAll('#view .section-title, #view h2, #view h3')].map(x => x.innerText).filter(t => /twice/i.test(t))`);
      R.twiceRows = await js(`[...document.querySelectorAll('#view table.list tr')].map(r => r.innerText.replace(/\\s+/g, ' ')).filter(t => /streaming/.test(t))`);
      await shot('a3-save');
      await nav('data'); await wait(600); await fire('storageDlg'); await wait(900);
      R.storage = await js(`[(document.querySelector('#modal h2') || {}).innerText, ...[...document.querySelectorAll('#modal .rowi')].map(r => r.innerText.replace(/\\s+/g, ' '))]`);
      await shot('a4-space');
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
