'use strict';
// 2.40 through the window: a letter's reply-by date and case read from its words, shown on Home, in Documents
// and on the letter, ticking only some of them, and the main button on a narrow window.
// Run: xvfb-run -a npx electron --no-sandbox test/deadlines-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/deadlines';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osdle-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const d0 = new Date(); const today = new Date(Date.UTC(d0.getFullYear(), d0.getMonth(), d0.getDate())).toISOString().slice(0, 10);
{
  const s = new Store(dir); s.load();
  s.saveAsset({ name: 'Harley Low Rider S', category: 'Vehicles' });
  s.saveLibraryEntry({ kind: 'document', title: 'Award letter', from: 'Veterans UK', ref: 'AFCS/2026/88123', caseName: 'Armed Forces Compensation Claim', docDate: '2026-07-01' });
  const text = `Veterans UK\nNorcross\nDate: ${today.split('-').reverse().join('/')}\nYour reference: AFCS/2026/88123\n\nDear Mr Guest\n\nWe need more information about your knee injury. Please send copies of your hospital letters within 28 days of the date of this letter.\n\nYours sincerely`;
  const e = s.saveLibraryEntry({ kind: 'document', title: 'Additional Information Interim Awards' });
  s.addLibraryFile(e.id, 'letter.txt', Buffer.from(text));
  s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, text);
  // a letter read by an older OpenSafe (its words are there, no suggestions yet): looked at again when OpenSafe opens
  s.data.library.push({ id: 'old1', kind: 'document', title: 'Older letter', from: 'Child Maintenance Service', docDate: today, ref: '', caseName: '', folder: '', tags: [], files: [{ id: 'f1', name: 'old.txt', file: 'old.txt', size: 10 }], text: { f1: 'If you disagree with this decision you can ask us to look at it again. You must do this within one month of the date of this letter.' }, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
  s.save();
}
require('../src/main.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (name) => { await wait(600); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1800);
      await js(`window.keep.onLibrary(() => { window.__lc = (window.__lc || 0) + 1; }); 1`);
      await wait(5000); // the look again starts 4 seconds after opening
      R.libChangedEvents = await js(`window.__lc || 0`);
      R.homeNow = await js(`[(document.querySelector('#view h1') || {}).innerText, ...[...document.querySelectorAll('.rowi.need')].map(r => r.innerText.trim())]`);
      R.oldLetter = await js(`window.keep.getData().then(d => (d.data.library.find(x => x.id === 'old1') || {}).suggest || null)`);
      await js(`localStorage.setItem('gsHidden', 'true'); 1`); await nav('dashboard'); await wait(500);
      R.home = await js(`[...document.querySelectorAll('.rowi.need')].map(r => r.innerText.trim()).filter(t => /reply-by/.test(t))`);
      await nav('docs'); await wait(700);
      R.pills = await js(`[...document.querySelectorAll('#libList .pill.sug')].map(p => p.innerText.trim())`);
      await shot('d1-documents');
      await js(`[...document.querySelectorAll('#libList tbody tr')].find(r => r.innerText.includes('Interim')).click()`); await wait(1000);
      R.banner = await js(`[...document.querySelectorAll('#sugBox .sugrow')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())`);
      await shot('d2-letter');
      // untick the sender, use the rest
      await js(`(() => { const c = [...document.querySelectorAll('#sugBox .sugrow input')].find(i => i.value === 'from'); if (c) c.checked = false; })()`);
      await js(`document.querySelector('[data-action=libSugUse]').click()`); await wait(1000);
      R.after = await js(`window.keep.getData().then(d => { const e = d.data.library.find(x => x.title.includes('Interim')); return { from: e.from, ref: e.ref, docDate: e.docDate, actBy: e.actBy, caseName: e.caseName, suggest: e.suggest || null }; })`);
      R.bannerGone = await js(`!document.getElementById('sugBox')`);
      R.reminder = await js(`window.keep.getData().then(d => d.reminders.filter(r => r.libraryId).map(r => r.kind + ': ' + r.assetName + ' ' + r.date))`);
      // narrow window: the main button stays on the right if it wraps
      win.setSize(1024, 800); await wait(600); await nav('budget'); await wait(700);
      R.narrow = await js(`(() => { const h = document.querySelector('#view .head'), b = h.querySelector('.btn.primary'); const hr = h.getBoundingClientRect(), br = b.getBoundingClientRect(); return { rightGap: Math.round(hr.right - br.right) }; })()`);
      await shot('d3-narrow');
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
