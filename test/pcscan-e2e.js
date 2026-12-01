'use strict';
// 2.65 through the window: Documents → More → Find documents on this PC: tick places and kinds, look, see what's new
// and what's already in OpenSafe, open a folder, untick one, add the rest into folders named after where they were.
// Run: xvfb-run -a npx electron --no-sandbox test/pcscan-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'oshome-'));
process.env.HOME = HOME; // the "PC": Documents, Desktop and Downloads in here
const w = (rel, data) => { const p = path.join(HOME, ...rel.split('/')); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, data); return p; };
w('Documents/CMS/calculation.txt.pdf', '%PDF-1.4 not really a pdf but fine for a test 1');
w('Documents/CMS/reply.docx', 'docx bytes 2');
w('Documents/Army/discharge.pdf', '%PDF-1.4 discharge 3');
w('Downloads/council tax.pdf', '%PDF-1.4 council 4');
w('Downloads/already.pdf', '%PDF-1.4 already 5');
w('Desktop/holiday.jpg', 'jpg 6');
w('AppData/Roaming/app/hidden.pdf', 'x');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/pcscan';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ospc-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
{ const s = new Store(dir); s.load(); const e = s.saveLibraryEntry({ kind: 'document', title: 'Old copy' }); s.addLibraryFile(e.id, 'already.pdf', Buffer.from('%PDF-1.4 already 5')); s.save(); }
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
      await nav('docs'); await wait(400);
      R.menu = await js(`!!document.querySelector('#view [data-action=pcFind]')`);
      await fire('pcFind'); await wait(500);
      R.places = await js(`[...document.querySelectorAll('#pcfForm input[name=pl]')].map(i => i.closest('label').querySelector('b').innerText + (i.checked ? ' [x]' : ' [ ]'))`);
      R.types = await js(`[...document.querySelectorAll('#pcfForm input[name=ty]')].map(i => i.value + (i.checked ? ' [x]' : ' [ ]'))`);
      fs.writeFileSync(path.join(OUT, 'choose.png'), (await win.webContents.capturePage()).toPNG());
      await js(`document.getElementById('pcfForm').requestSubmit()`); await wait(2500);
      R.head = await js(`document.querySelector('#pcfRes .dh').innerText + ' | ' + document.querySelector('#pcfRes .db p').innerText`);
      R.groups = await js(`[...document.querySelectorAll('.pcgh')].map(g => g.innerText.replace(/\\s+/g, ' ').trim())`);
      await js(`[...document.querySelectorAll('[data-action=pcfOpen]')].find(b => b.innerText.includes('Documents / CMS')).click()`); await wait(300);
      R.files = await js(`[...document.querySelectorAll('.pcfile')].map(l => l.innerText.replace(/\\s+/g, ' ').trim())`);
      fs.writeFileSync(path.join(OUT, 'results.png'), (await win.webContents.capturePage()).toPNG());
      await js(`[...document.querySelectorAll('.pcfile input')].find(i => i.closest('label').innerText.includes('reply.docx')).click()`); await wait(200);
      await js(`document.querySelector('[data-action=pcfHide]').click()`); await wait(200);
      R.withHave = await js(`[...document.querySelectorAll('.pcgh')].map(g => g.innerText.replace(/\\s+/g, ' ').trim())`);
      R.addBtn = await js(`document.querySelector('[data-action=pcfAdd]').innerText`);
      await js(`document.querySelector('[data-action=pcfAdd]').click()`); await wait(3000);
      R.added = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.title !== 'Old copy').map(e => e.folder + ' :: ' + e.files[0].name).sort())`);
      R.toast = await js(`document.getElementById('toast').innerText`);
      R.inInbox = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.inbox && e.title !== 'Old copy').length)`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
