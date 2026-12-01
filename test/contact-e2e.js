'use strict';
// 2.63 through the window: Contacts → Everything with them: letters, replies, calls (with promises) and
// appointments with one organisation (its other names too), newest first, filtered by case, each opening its page.
// Run: xvfb-run -a npx electron --no-sandbox test/contact-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/contact';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osct-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  s.saveContact({ name: 'Child Maintenance Service', aliases: 'CMS', phone: '0800 171 2345', myRef: '1234 5678' });
  s.saveCase({ name: 'CMS recalculation' }); s.saveCase({ name: 'Arrears' });
  const l = s.saveLibraryEntry({ kind: 'document', title: 'Calculation', from: 'CMS', docDate: '2026-11-14', caseName: 'CMS recalculation', ref: 'X1' });
  s.saveLibraryEntry({ kind: 'document', title: 'My reply', from: 'Child Maintenance Service', sent: true, docDate: '2026-11-20', caseName: 'CMS recalculation' });
  s.saveLibraryEntry({ kind: 'document', docType: 'Phone call', title: 'Call about arrears', from: 'CMS', docDate: '2026-11-25', caseName: 'Arrears', notes: 'Spoke to Sarah about the arrears.', call: { direction: 'out', time: '10:15', person: 'Sarah', promise: 'A call back within 5 working days' } });
  s.saveLibraryEntry({ kind: 'document', title: 'Gas bill', from: 'British Gas', docDate: '2026-11-01' });
  s.saveAppointment({ date: '2026-12-10', time: '14:00', title: 'Phone call with your caseworker', libraryId: l.id, caseName: 'CMS recalculation' });
  s.saveAppointment({ date: '2026-12-11', title: 'Dentist' });
  s.save();
}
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
      win.setSize(1320, 950); await wait(1500);
      await nav('contacts'); await wait(1200);
      R.button = await js(`[...document.querySelectorAll('.contactcard [data-action=ctTimeline]')].map(b => b.dataset.name)`);
      await js(`document.querySelector('.contactcard [data-action=ctTimeline]').click()`); await wait(900);
      R.title = await js(`document.querySelector('#view .head h1').innerText`);
      R.rows = await js(`[...document.querySelectorAll('.tlrow')].map(r => r.querySelector('.tldate').innerText + ' ' + r.querySelector('.tlbody b').innerText)`);
      R.promises = await js(`[...document.querySelectorAll('.card .rowi')].map(r => r.innerText.replace(/\\s+/g, ' '))`);
      R.page = await js(`(document.querySelector('#nav .subbtn.on') || {}).innerText`);
      fs.writeFileSync(path.join(OUT, 'contact.png'), (await win.webContents.capturePage()).toPNG());
      await js(`[...document.querySelectorAll('[data-action=ctCase]')].find(b => b.dataset.case === 'Arrears').click()`); await wait(300);
      R.filtered = await js(`[...document.querySelectorAll('.tlrow .tlbody b')].map(b => b.innerText)`);
      await js(`document.querySelector('.tlrow').click()`); await wait(600);
      R.opened = await js(`state => 0`).catch(() => null);
      R.openedView = await js(`(document.querySelector('#view .libtitle, #view h1') || {}).innerText`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
