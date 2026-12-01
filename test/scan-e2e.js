'use strict';
// 2.74 through the window with a stand-in scanner: Documents → More → Scan from a scanner on this PC; two scans
// (glass, then the feeder with two pages), reorder, take one out, save as one PDF document.
// Run: xvfb-run -a npx electron --no-sandbox test/scan-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/scan';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osscan-'));
process.env.OPENSAFE_DATA_DIR = dir;
const scan = require('../src/scan');
const JPG = fs.readFileSync(path.join(__dirname, 'fixtures', 'receipt.jpg'));
const scripts = [];
scan.runPs = async (script) => { // the stand-in for Windows' scanning
  scripts.push(script);
  if (/DeviceInfos\) \{ if \(\$d\.Type -eq 1\)/.test(script) && !/Transfer/.test(script)) return [{ id: 'wia-1', name: 'HP LaserJet MFP' }];
  const d = script.match(/Join-Path '([^']+)'/)[1], feeder = /3088 1;/.test(script), n = feeder ? 2 : 1;
  for (let i = 1; i <= n; i++) fs.writeFileSync(path.join(d, `page-${i}.jpg`), JPG);
  return { pages: n, error: '' };
};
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
      win.setSize(1320, 920); await wait(1500);
      await nav('docs'); await wait(500);
      R.menu = await js(`!!document.querySelector('#view .head [data-action=scanPc]')`);
      await js(`document.querySelector('#view .head [data-action=scanPc]').click()`); await wait(800);
      R.devices = await js(`[...document.querySelectorAll('#scDev option')].map(o => o.textContent)`);
      await js(`document.getElementById('scGo').click()`); await wait(1200);
      await js(`(s => { s.value = 'feeder'; })(document.getElementById('scSrc'))`);
      await js(`document.getElementById('scGo').click()`); await wait(1500);
      R.pages = await js(`document.querySelectorAll('#scPages .scpg').length`);
      R.msg = await js(`document.getElementById('scMsg').textContent`);
      await js(`document.querySelector('[data-scdel="2"]').click()`); await wait(500);
      await js(`document.querySelector('[data-scmove="1"][data-by="-1"]').click()`); await wait(500);
      R.pagesAfter = await js(`document.querySelectorAll('#scPages .scpg').length`);
      fs.writeFileSync(path.join(OUT, 'scan.png'), (await win.webContents.capturePage()).toPNG());
      await js(`document.getElementById('scTitle').value = 'CMS letter 20 November 2026'`);
      await js(`document.getElementById('scSave').click()`); await wait(2500);
      R.saved = await js(`window.keep.getData().then(d => d.data.library.map(e => [e.kind, e.title, e.files.map(f => f.name).join(',')]))`);
      R.view = await js(`document.querySelector('#view h1').innerText`);
      R.feederScript = /3088 1; SetProp \$dev\.Properties 3096 1/.test(scripts.find(s => /3088 1/.test(s)) || '');
      R.remember = await js(`localStorage.getItem('scanPc')`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
