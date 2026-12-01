'use strict';
// 2.31 through the window: Outlook-style folders. Things opens on Places: a tree that opens and closes, places
// inside places shown as folders, items kept right there, new place, rename, drag an item onto a place, keyboard.
// Paperwork opens on Folders: Documents, Cases and Data as folders, new folder (empty), drag a document into it,
// rename, remove an empty folder.
// Run: xvfb-run -a npx electron --no-sandbox test/folders-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/folders-e2e';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'osfold-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
process.env.OPENSAFE_TEST_NO_OS_DRAG = '1';
{ const s = new Store(dir); s.load();
  for (const [n, l, p] of [['Cordless drill', 'Home / Garage / Shelf 2', 89], ['Lawn mower', 'Home / Garage', 240], ['Sofa', 'Home / Lounge', 400], ['TV', 'Home / Lounge', 600], ['Tent', 'Storage unit', 150], ['Old phone', '', 50]]) s.saveAsset({ name: n, location: l, purchasePrice: p, category: 'Other' });
  s.saveLibraryEntry({ kind: 'document', title: 'Pension letter', from: 'Veterans UK', caseName: 'Pension' });
  s.saveLibraryEntry({ kind: 'document', title: 'Council tax bill', from: 'Council', folder: 'Home / Council' });
  s.saveLibraryEntry({ kind: 'data', title: 'Receipt.eml', folder: 'Emails' });
  s.save(); }
require('../src/main.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code).catch(e => { throw new Error('Step failed: ' + code.slice(0, 160) + ' :: ' + e.message); });
    const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const key = async (keyCode) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode }); await wait(250); };
    const tree = () => js(`[...document.querySelectorAll('.ftree .frow')].map(r => (r.getAttribute('aria-expanded') === 'true' ? '▾' : r.getAttribute('aria-expanded') === 'false' ? '▸' : ' ') + r.querySelector('.fn').textContent + (r.classList.contains('on') ? '*' : ''))`);
    const tiles = () => js(`[...document.querySelectorAll('.ftile b')].map(b => b.textContent)`);
    const rows = () => js(`[...document.querySelectorAll('.fmain tbody tr b')].map(b => b.textContent)`);
    const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
    const drag = (from, to) => js(`(() => { const dt = new DataTransfer(); const a = document.querySelector(${JSON.stringify(from)}), b = document.querySelector(${JSON.stringify(to)});
      a.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); b.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
      b.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt })); a.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt })); return 1; })()`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      // ---- Things opens on Places
      await click('[data-hub=things]'); await wait(500);
      R.thingsTabs = await js(`[...document.querySelectorAll('.hubtabs button')].map(b => b.textContent.trim())`);
      R.start = [await js(`document.querySelector('#view h1').firstChild.textContent`), await tree(), await tiles()];
      await shot('f1-places-all');
      await click('.ftile[data-k="Home"]'); await wait(400);
      R.home = [await tree(), await tiles(), await rows(), await js(`document.querySelector('.fcrumbs').textContent.replace(/\\s+/g, ' ').trim()`)];
      await click('.ftile[data-k="Home / Garage"]'); await wait(400);
      R.garage = [await tiles(), await rows(), await js(`!!document.querySelector('[data-action=pDeep]')`)];
      await js(`document.querySelector('[data-action=pDeep]').click()`); await wait(400);
      R.garageDeep = await rows();
      await js(`(() => { const c = document.querySelector('[data-action=pDeep]'); if (c.checked) c.click(); })()`); await wait(300);
      await shot('f2-garage');
      // close Home with its arrow: Garage was inside, so Home is selected
      await click('.frow[data-k="Home"] .ftog'); await wait(400);
      R.closed = await tree();
      // new place inside Home
      await click('[data-action=placeNew]'); await wait(300);
      await js(`(() => { const f = document.getElementById('pnForm'); f.name.value = 'Loft'; f.requestSubmit(); })()`); await wait(900);
      R.newPlace = [await js(`document.querySelector('.fcrumbs').textContent.replace(/\\s+/g, ' ').trim()`), await tree()];
      // drag the tent onto Loft (on the tree)
      await click('.frow[data-k="Storage unit"]'); await wait(400);
      await drag('.fmain tr[data-open]', '.frow[data-k="Home / Loft"]'); await wait(900);
      { const s = new Store(dir); s.load(); R.tentNow = (s.data.assets.find(a => a.name === 'Tent') || {}).location; }
      // rename Home / Lounge → Living room: items and the place go with it
      await click('.frow[data-k="Home"]'); await wait(300);
      await click('.ftile[data-k="Home / Lounge"]'); await wait(300);
      await click('[data-action=placeRename]'); await wait(300);
      await js(`(() => { const f = document.getElementById('prForm'); f.name.value = 'Living room'; f.requestSubmit(); })()`); await wait(900);
      { const s = new Store(dir); s.load(); R.renamed = [s.data.assets.filter(a => a.location === 'Home / Living room').map(a => a.name), s.data.locations.includes('Home / Lounge')]; }
      R.afterRename = await tree();
      // keyboard: ↑ then Enter
      await js(`document.querySelector('.frow.on').focus()`);
      await key('Up'); await key('Return'); await wait(300);
      R.keyboard = await js(`document.querySelector('.frow.on .fn').textContent`);
      await shot('f3-places-after');
      // ---- Paperwork → Folders (Paperwork itself opens on the Inbox since 2.53)
      await js(`(b => { b.dataset.nav = 'folders'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      R.paperTabs = await js(`[...document.querySelectorAll('.hubtabs button')].map(b => b.textContent.trim())`);
      R.paper = [await js(`document.querySelector('#view h1').firstChild.textContent`), await tree(), await tiles(), await rows()];
      await shot('f4-folders');
      await click('.frow[data-k="c:"]'); await wait(300); R.cases = await tiles();
      await click('.ftile[data-k="c:Pension"]'); await wait(300); R.caseRows = await rows();
      // new empty folder in Documents, drag the pension letter into it
      await click('.frow[data-k="d:"]'); await wait(300);
      await click('[data-action=fNew]'); await wait(300);
      await js(`(() => { const f = document.getElementById('fnForm'); f.name.value = 'Pension'; f.requestSubmit(); })()`); await wait(900);
      R.newFolder = [await js(`document.querySelector('.fcrumbs').textContent.replace(/\\s+/g, ' ').trim()`), await rows(), await js(`!!document.querySelector('[data-action=fRemove]')`)];
      await click('.frow[data-k="d:"]'); await wait(300);
      await drag('.fmain tr[data-lib]', '.ftile[data-k="d:Pension"]'); await wait(900);
      { const s = new Store(dir); s.load(); R.letterFolder = (s.data.library.find(e => e.title === 'Pension letter') || {}).folder; }
      await click('.ftile[data-k="d:Pension"]'); await wait(300); R.inPension = await rows();
      // rename it
      await click('[data-action=fRename]'); await wait(300);
      await js(`(() => { const f = document.getElementById('frForm'); f.name.value = 'Army pension'; f.requestSubmit(); })()`); await wait(900);
      { const s = new Store(dir); s.load(); R.afterFolderRename = [(s.data.library.find(e => e.title === 'Pension letter') || {}).folder, s.data.libFolderList]; }
      // an empty Data folder can be removed
      await click('.frow[data-k="a:"]'); await wait(300);
      await click('[data-action=fNew]'); await wait(300);
      await js(`(() => { const f = document.getElementById('fnForm'); f.name.value = 'Spare'; f.requestSubmit(); })()`); await wait(900);
      await click('[data-action=fRemove]'); await wait(900);
      { const s = new Store(dir); s.load(); R.afterRemove = s.data.libFolderList; }
      R.afterRemoveView = await js(`document.querySelector('.fname').textContent.trim()`);
      await shot('f5-folders-after');
      fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
      console.log(JSON.stringify(R, null, 2));
    } catch (err) { console.error('E2E FAILED:', err); fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(Object.assign(R, { error: String(err) }), null, 2)); process.exitCode = 1; }
    app.exit(process.exitCode || 0);
  });
});
