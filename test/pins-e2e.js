'use strict';
// 2.66 through the window: pin a paper and a case to Home (and unpin); Documents → When filter, save the search,
// open it again later, it keeps up to date with new papers; delete it.
// Run: xvfb-run -a npx electron --no-sandbox test/pins-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/pins';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ospin-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const y = new Date().getFullYear();
let pip;
{
  const s = new Store(dir); s.load(); s.saveCase({ name: 'PIP claim' });
  pip = s.saveLibraryEntry({ kind: 'document', title: 'PIP decision', from: 'DWP', docDate: `${y}-02-10`, caseName: 'PIP claim' }).id;
  s.saveLibraryEntry({ kind: 'document', title: 'Old DWP letter', from: 'DWP', docDate: `${y - 2}-05-01` });
  s.saveLibraryEntry({ kind: 'document', title: 'DWP review', from: 'DWP', docDate: `${y}-03-01` });
  s.saveLibraryEntry({ kind: 'document', title: 'Gas bill', from: 'British Gas', docDate: `${y}-03-01` });
  s.save();
}
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 950); await wait(1500);
      await fire('libOpen', { lib: pip }); await wait(500);
      await js(`document.querySelector('#view .head [data-action=pinToggle]').click()`); await wait(800);
      R.pinBtn = await js(`document.querySelector('#view .head [data-action=pinToggle]').getAttribute('aria-pressed')`);
      await fire('libCaseOpen', { case: 'PIP claim' }); await wait(500);
      await js(`document.querySelector('#view [data-action=pinToggle]').click()`); await wait(800);
      await nav('dashboard'); await wait(700);
      R.pinsData = await js(`window.keep.getData().then(d => JSON.stringify(d.data.pins))`); R.errs0 = await js(`window.__errs || []`); R.h1 = await js(`document.querySelector('#view h1').innerText`);
      R.pinned = await js(`[...document.querySelectorAll('.pincard')].map(c => c.innerText.replace(/\\s+/g, ' ').trim())`);
      fs.writeFileSync(path.join(OUT, 'home.png'), (await win.webContents.capturePage()).toPNG());
      await js(`document.querySelectorAll('.pincard')[1].click()`); await wait(500);
      R.opened = await js(`document.querySelector('#view h1').innerText`);
      // saved search: DWP, this year, not in a case
      await nav('docs'); await wait(500);
      await fire('setLF', { f: 'from', v: 'DWP' }); await fire('setLF', { f: 'when', v: 'year' }); await fire('setLF', { f: 'caseName', v: '(none)' }); await wait(300);
      R.list1 = await js(`[...document.querySelectorAll('#libList tr[data-lib] b')].map(b => b.innerText)`);
      await js(`document.querySelector('[data-action=ssSave]').click()`); await wait(300);
      R.guessName = await js(`document.getElementById('ssForm').elements.name.value`);
      await js(`document.getElementById('ssForm').requestSubmit()`); await wait(800);
      await js(`document.querySelector('[data-action=ssClear]').click()`); await wait(300);
      R.cleared = await js(`document.querySelectorAll('#libList tr[data-lib]').length`);
      // a new DWP letter arrives: the saved search shows it
      await js(`window.keep.libSave({ kind: 'document', title: 'DWP new letter', from: 'DWP', docDate: '${y}-04-01' })`); await wait(800);
      await nav('docs'); await wait(400);
      await js(`document.querySelector('[data-action=ssOpen]').click()`); await wait(500);
      R.list2 = await js(`[...document.querySelectorAll('#libList tr[data-lib] b')].map(b => b.innerText)`);
      R.chips = await js(`[...document.querySelectorAll('.savedchip')].map(c => c.innerText.replace('×', '').trim() + (c.classList.contains('on') ? ' (on)' : ''))`);
      fs.writeFileSync(path.join(OUT, 'saved.png'), (await win.webContents.capturePage()).toPNG());
      await js(`window.confirm = () => true; document.querySelector('.savedchip .x').click()`); await wait(800);
      R.afterDelete = await js(`document.querySelectorAll('.savedchip').length`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
