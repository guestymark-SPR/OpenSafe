'use strict';
// 2.69 through the window: every Find duplicates button looks through everything (items, documents, emails, places,
// folders, cases) and compares what's inside files, not their names. Merge, "not duplicates", and the cross check.
// Run: xvfb-run -a npx electron --no-sandbox test/dupes3-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/dupes3';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osdup3-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const letter = 'Dear Mr Guest we have looked again at your child maintenance calculation and we now use your Armed Forces pension and your Early Departure Payment as your income from 1 May 2026 the new weekly amount is shown below and your first payment at the new amount will be taken on 3 December 2026 if you think this is wrong you can ask us to look at it again within 30 days yours sincerely Child Maintenance Service';
const ids = {};
{
  const s = new Store(dir); s.load();
  s.data.locations = ['Garage', 'Home / Garage'];
  const x = s.saveAsset({ name: 'Drill', location: 'Garage' }), y = s.saveAsset({ name: 'Makita drill', location: 'Home / Garage' });
  s.addPhoto(x.id, 'IMG_1.jpg', Buffer.from('photo bytes')); s.addPhoto(y.id, 'copy of photo.jpg', Buffer.from('photo bytes'));
  const saw = s.saveAsset({ name: 'Saw' }); s.addPhoto(saw.id, 'saw.jpg', Buffer.from('saw receipt bytes'));
  const t = (o, name, bytes, text) => { const e = s.saveLibraryEntry(o); const f = s.addLibraryFile(e.id, name, Buffer.from(bytes)); s.setLibraryText(e.id, f.id, text); return e.id; };
  ids.a = t({ kind: 'document', title: 'CMS letter', from: 'CMS', docDate: '2026-11-20' }, 'scan-001.pdf', 'scan bytes', letter);
  ids.b = t({ kind: 'data', title: 'Downloaded from the CMS website' }, 'download.pdf', 'download bytes', 'Child Maintenance Service ' + letter);
  ids.c = t({ kind: 'document', title: 'Saw receipt' }, 'receipt.jpg', 'saw receipt bytes', 'B&Q receipt circular saw 49.99');
  s.save();
  Object.assign(ids, { x: x.id, y: y.id, saw: saw.id });
}
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const groups = () => js(`[...document.querySelectorAll('#dupDlg2 .dupg')].map(g => g.querySelector('h3').textContent.trim() + ' = ' + [...g.querySelectorAll('.duprow b')].map(b => b.textContent).join(' + '))`);
    const shot = async (n) => fs.writeFileSync(path.join(OUT, n), (await win.webContents.capturePage()).toPNG());
    const R = {};
    try {
      win.setSize(1320, 920); await wait(1500);
      // from Things → All items → More → Find duplicates…: the papers are in there too
      await nav('items'); await wait(500);
      await js(`document.querySelector('[data-action=findDupes]').click()`); await wait(1500);
      R.title = await js(`document.querySelector('#dupDlg2 h2').textContent`);
      R.sections = await js(`[...document.querySelectorAll('#dupDlg2 .fsec')].map(x => x.textContent)`);
      R.groups = await groups();
      await shot('all.png');
      // merge the two drills (same photo)
      const gi = await js(`[...document.querySelectorAll('#dupDlg2 [data-action=dupMerge]')].length`);
      await js(`window.confirm = () => true; document.querySelector('#dupDlg2 [data-action=dupMerge]').click()`); await wait(1500);
      R.itemsAfter = await js(`window.keep.getData().then(d => d.data.assets.filter(a => !['Disposed','Sold','Gone'].includes(a.status)).map(a => a.name).sort())`).catch(e => 'err ' + e.message);
      R.groups2 = await groups();
      // the two CMS letters (different files, the same words): keep the document, merge the download in
      const li = (await groups()).findIndex(g => g.startsWith('The same words inside'));
      await js(`document.querySelectorAll('#dupDlg2 .dupg')[${li}].querySelector('[data-action=dupLibMerge]').click()`); await wait(1500);
      R.libAfter = await js(`window.keep.getData().then(d => d.data.library.map(e => e.title + ': ' + e.files.map(f => f.name).join(', ')).sort())`);
      R.groups3 = await groups();
      // the saw receipt: with the item and in Documents. "That's fine"
      R.crossBtn = await js(`[...document.querySelectorAll('#dupDlg2 .dupg')].map(g => g.querySelector('h3').textContent + ' :: ' + !!g.querySelector('[data-action=dupNot]'))`);
      await js(`[...document.querySelectorAll('#dupDlg2 .dupg')].find(g => /with an item/.test(g.querySelector('h3').textContent)).querySelector('[data-action=dupNot]').click()`); await wait(1500);
      R.groups4 = await groups();
      // the same dialog from Places
      await js(`document.querySelector('[data-action=close]') && document.querySelector('#dupDlg2 [data-action=close]').click()`); await wait(300);
      await nav('places'); await wait(500);
      await js(`(b => { b.dataset.action = 'findDupes2'; b.dataset.scope = 'places'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(1500);
      R.fromPlaces = await groups();
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
