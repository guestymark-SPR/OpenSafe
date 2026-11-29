'use strict';
// Paperwork → Folders → Sort into folders… through the window: the suggestions, changing one, turning automatic
// sorting on, the Undo bar on something it sorted, and a case timeline ordered by the date written on each letter.
// Run: xvfb-run -a npx electron --no-sandbox test/autosort-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/autosort';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ossort-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const ids = {};
{
  const s = new Store(dir); s.load();
  const doc = (key, kind, title, text, extra = {}) => {
    const e = s.saveLibraryEntry(Object.assign({ kind, title }, extra));
    s.addLibraryFile(e.id, 'scan.txt', Buffer.from(text));
    s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, text);
    ids[key] = e.id;
  };
  s.addLibraryFolder('document', 'Vehicles / Harley');
  // a case, added newest first, with the dates only written inside the letters
  doc('c3', 'document', 'CMS decision', 'Child Maintenance Service\nDate: 14 October 2026\nYour maintenance calculation', { caseName: 'CMS recalculation' });
  doc('c1', 'document', 'CMS first letter', 'Child Maintenance Service\nDate: 2 March 2026\nWe have received your application', { caseName: 'CMS recalculation' });
  doc('c2', 'data', 'Email to CMS', 'Sent: 20 June 2026\nPlease look again at my income', { caseName: 'CMS recalculation' });
  doc('tax', 'document', 'Scan 0042', 'HM Revenue and Customs\nYour tax code for the 2026 to 2027 tax year');
  doc('bike', 'document', 'Scan 0043', 'Your Harley-Davidson Low Rider S is booked in for its 4,000 mile service');
  doc('hotel', 'data', 'booking.pdf', 'Booking confirmation. Your reservation at Hotel Le Val. Check-in 30 June 2027');
  doc('vague', 'data', 'notes.txt', 'milk, bread, eggs');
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
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await js(`window.confirm = () => true; (b => { b.dataset.nav = 'folders'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(700);
      await js(`document.querySelector('[data-action=sortDlg]').click()`); await wait(900);
      R.rows = await js(`[...document.querySelectorAll('#sortForm .sortrow')].map(r => [r.querySelector('b').innerText, r.querySelector('input[name^=f]').value, r.querySelector('input[name=pick]').checked, r.innerText.includes('Not sure')])`);
      R.button = await js(`document.querySelector('#sortForm [type=submit]').innerText`);
      await shot('s1-sort-dialog');
      // change the booking's folder, then move the ticked ones
      await js(`(() => { const r = [...document.querySelectorAll('#sortForm .sortrow')].find(r => r.innerText.includes('booking.pdf')); r.querySelector('input[name^=f]').value = 'Travel / Ardennes 2027'; })()`);
      await js(`document.getElementById('sortAuto').click()`); await wait(800);
      R.autoOn = await js(`document.querySelector('.toast') ? document.querySelector('.toast').innerText : ''`);
      await js(`document.getElementById('sortForm').requestSubmit()`); await wait(1200);
      R.applied = await js(`document.querySelector('.toast') ? document.querySelector('.toast').innerText : ''`);
      R.tree = await js(`document.querySelector('.ftree').innerText.replace(/\\s+/g, ' ')`);
      await shot('s2-folders');
      // the case timeline, by the date on each letter
      await js(`(b => { b.dataset.action = 'libCaseOpen'; b.dataset.case = 'CMS recalculation'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(800);
      R.timeline = await js(`[...document.querySelectorAll('.timeline .tcard')].map(c => c.innerText.split('\\n').slice(0, 2).join(' | '))`);
      await shot('s3-timeline');
      // open the tax letter: it was put in Tax from the review, so no automatic-sort bar
      await js(`(b => { b.dataset.action = 'libOpen'; b.dataset.lib = '${ids.tax}'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(700);
      R.taxBar = await js(`[...document.querySelectorAll('.sugbar')].map(x => x.innerText.replace(/\\s+/g, ' '))`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
