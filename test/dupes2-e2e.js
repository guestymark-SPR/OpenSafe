'use strict';
// Duplicates through the window: Paperwork → Folders → Find duplicates (the same file twice, the same letter twice,
// folders and cases with the same name), merging and "not duplicates"; Things → Places → Find duplicates.
// Run: xvfb-run -a npx electron --no-sandbox test/dupes2-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/dupes2-e2e';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'osdup2-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
let ids = {};
{ const s = new Store(dir); s.load();
  s.data.locations = ['Garage', 'Home / Garage', 'Home / Living room', 'Home / living-room', "Mum's / Loft", 'Home / Loft'];
  s.saveAsset({ name: 'Drill', location: 'Garage' }); s.saveAsset({ name: 'Mower', location: 'Home / Garage' }); s.saveAsset({ name: 'Sofa', location: 'Home / living-room' });
  const a = s.saveLibraryEntry({ kind: 'document', title: 'Pension letter', from: 'Veterans UK', docDate: '2026-10-01', folder: 'Pension' }); s.addLibraryFile(a.id, 'scan.txt', Buffer.from('same letter text'));
  const b = s.saveLibraryEntry({ kind: 'data', title: 'Email attachment' }); s.addLibraryFile(b.id, 'letter.txt', Buffer.from('same letter text'));
  const c = s.saveLibraryEntry({ kind: 'document', title: 'Council tax bill', from: 'Council', docDate: '2026-03-01' }); s.addLibraryFile(c.id, 'photo.txt', Buffer.from('Council tax 2026 photo text'));
  const d = s.saveLibraryEntry({ kind: 'document', title: 'Council Tax Bill', from: 'council', docDate: '2026-03-01', folder: 'pension' }); s.addLibraryFile(d.id, 'emailed.txt', Buffer.from('Council tax 2026 emailed text'));
  ids = { a: a.id, b: b.id, c: c.id, d: d.id };
  s.save(); }
require('../src/main.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code).catch(e => { throw new Error('Step failed: ' + code.slice(0, 160) + ' :: ' + e.message); });
    const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const groups = () => js(`[...document.querySelectorAll('#dupDlg2 .dupg')].map(g => g.querySelector('h3').textContent.trim() + ' = ' + [...g.querySelectorAll('.duprow b')].map(b => b.textContent).join(' + ') + ' [' + (g.querySelector('input:checked') || {}).value + ']')`);
    const load = () => { const s = new Store(dir); s.load(); return s; };
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await js(`document.querySelector('[data-hub=paperwork]').click()`); await wait(500);
      await js(`(b => { b.dataset.action = 'findDupes2'; b.dataset.scope = 'paper'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(900);
      R.title = await js(`document.querySelector('#dupDlg2 h2').textContent`);
      R.groups = await groups();
      await shot('d1-paper');
      // merge the same file: keep the ticked one (the document in a folder)
      R.keepTicked = await js(`document.querySelector('input[name="dk-l0"]:checked').value`) === ids.a;
      await js(`document.querySelector('[data-action=dupLibMerge][data-g="0"]').click()`); await wait(1200);
      { const s = load(); R.afterFileMerge = [s.data.library.map(e => e.title).sort(), s.data.libBin.map(x => x.entry.title)]; }
      R.groups2 = await groups();
      // the same letter twice: keep the second one
      await js(`[...document.querySelectorAll('input[name="dk-l0"]')].find(r => r.value === ${JSON.stringify(ids.d)}).click()`);
      await js(`document.querySelector('[data-action=dupLibMerge][data-g="0"]').click()`); await wait(1200);
      { const s = load(); const k = s.data.library.find(e => e.id === ids.d); R.afterLetterMerge = [k && k.files.map(f => f.name).sort(), s.data.library.some(e => e.id === ids.c)]; }
      R.groups3 = await groups();
      // folders "Pension" and "pension": put together
      await js(`document.querySelector('[data-action=dupNameMerge][data-g="0"]').click()`); await wait(1000);
      { const s = load(); R.folders = [...new Set(s.data.library.map(e => e.folder))].sort(); }
      R.dialogGone = await js(`document.getElementById('modal').classList.contains('hidden')`);
      // Places
      await js(`document.querySelector('[data-hub=things]').click()`); await wait(500);
      await js(`(b => { b.dataset.nav = 'places'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(400);
      await js(`(b => { b.dataset.action = 'findDupes2'; b.dataset.scope = 'paper'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(900);
      R.placeGroups = await groups();
      await shot('d2-places');
      // Loft at home and at Mum's: not the same
      const loftI = (await groups()).findIndex(g => g.includes('Loft'));
      await js(`document.querySelectorAll('#dupDlg2 .dupg')[${loftI}].querySelector('[data-action=dupNot]').click()`); await wait(900);
      R.afterNot = await groups();
      // Garage into Home / Garage (ticked: the one with more items, or the deeper one)
      const gi = (await groups()).findIndex(g => g.includes('Garage'));
      await js(`document.querySelectorAll('#dupDlg2 .dupg')[${gi}].querySelector('[data-action=dupNameMerge]').click()`); await wait(1000);
      await js(`document.querySelector('[data-action=dupNameMerge]') && document.querySelector('[data-action=dupNameMerge]').click()`); await wait(1000);
      { const s = load(); R.placesAfter = s.data.assets.map(a => a.name + '@' + a.location).sort(); R.locsAfter = s.data.locations.slice().sort(); }
      R.end = await js(`document.getElementById('modal').classList.contains('hidden') ? document.getElementById('toast').textContent : 'still open'`);
      fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
      console.log(JSON.stringify(R, null, 2));
    } catch (err) { console.error('E2E FAILED:', err); fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(Object.assign(R, { error: String(err) }), null, 2)); process.exitCode = 1; }
    app.exit(process.exitCode || 0);
  });
});
