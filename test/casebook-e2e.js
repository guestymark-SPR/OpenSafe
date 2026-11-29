'use strict';
// 2.37 through the window: New case, the case summary and chronology, Ask your paperwork, the summary and
// chronology PDF, and a case bundle with the summary and chronology after the contents page.
// Run: xvfb-run -a npx electron --no-sandbox test/casebook-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, dialog, shell } = require('electron');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/casebook';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oscb-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
let saveN = 0;
dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(OUT, `saved-${++saveN}.pdf`) });
dialog.showMessageBox = async () => ({ response: 0 });
shell.openPath = async () => '';
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  const add = (o, t) => { const e = s.saveLibraryEntry(Object.assign({ kind: 'document', caseName: 'CMS recalculation' }, o)); if (t) { s.addLibraryFile(e.id, 'letter.txt', Buffer.from(t)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, t); } };
  add({ title: 'Maintenance decision', from: 'Child Maintenance Service', ref: '12345678', docDate: '2026-05-14' }, 'Child Maintenance Service\n\nWe have used your gross weekly income from your employer, the Ministry of Defence.\n\nIf you disagree you can ask for a mandatory reconsideration within 30 days.');
  add({ title: 'MR request', from: 'Child Maintenance Service', sent: true, docDate: '2026-05-20', expectBy: '2026-06-19', posting: { method: 'Royal Mail Signed For', deliveredOn: '2026-05-21' } }, 'Dear CMS, please use my Armed Forces pension and EDP.');
  add({ title: 'MR decision', from: 'Child Maintenance Service', docDate: '2026-07-02' }, 'We have looked again at the decision.\n\nYour Armed Forces pension and EDP are not income from employment, so they were not used. The decision stays the same.');
  add({ title: 'Second MR', from: 'Child Maintenance Service', sent: true, docDate: '2026-09-01', expectBy: '2026-10-01' }, 'Second request.');
  add({ docType: 'Phone call', title: 'Call to CMS', from: 'Child Maintenance Service', docDate: '2026-10-10', actBy: '2026-10-20', notes: 'Asked why my pension is ignored', call: { direction: 'out', time: '10:15', person: 'Sarah', minutes: 25, promise: 'a call back' } });
  s.save();
}
require('../src/main.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (name) => { await wait(700); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const fire = (action, data = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(action)}; Object.assign(b.dataset, ${JSON.stringify(data)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await js(`window.confirm = () => true; 1`);
      // New case from Documents
      await js(`(b => { b.dataset.nav = 'docs'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      await js(`document.querySelector('#view .head [data-action=libCaseNew]').click()`); await wait(400);
      await js(`(() => { const f = document.getElementById('caseForm').elements; f.name.value = 'Veterans UK AFCS'; f.aim.value = 'A higher AFCS award for my injuries'; document.getElementById('caseForm').requestSubmit(); })()`); await wait(1500);
      R.newCase = await js(`document.querySelector('#view h1').innerText + ' | ' + (document.querySelector('.casesum') || {}).innerText`);
      // the CMS case: summary, then the chronology
      await fire('libCaseOpen', { case: 'CMS recalculation' }); await wait(1500);
      R.summary = await js(`document.querySelector('.casesum').innerText.replace(/\\s+/g, ' ')`);
      await shot('b1-summary');
      await js(`document.querySelector('[data-action=caseTab][data-v=chron]').click()`); await wait(700);
      R.chron = await js(`[...document.querySelectorAll('table.chron tbody tr')].map(r => r.innerText.replace(/\\s+/g, ' ').slice(0, 140))`);
      await shot('b2-chronology');
      // Ask about this case
      await js(`document.querySelector('[data-action=libAsk][data-case]').click()`); await wait(400);
      await js(`(() => { const f = document.getElementById('askForm'); f.elements.q.value = 'What did they say about my pension?'; f.requestSubmit(); })()`); await wait(900);
      R.ask = await js(`[...document.querySelectorAll('.askhit')].map(h => h.innerText.replace(/\\s+/g, ' ').slice(0, 170))`);
      R.marked = await js(`[...document.querySelectorAll('.askhit mark')].map(m => m.textContent.toLowerCase()).slice(0, 6)`);
      await shot('b3-ask');
      await js(`document.querySelector('#askForm [data-action=close]').click()`); await wait(300);
      // summary and chronology PDF
      await js(`document.querySelector('[data-action=libCasePdf]').click()`); await wait(4000);
      R.pdf = fs.existsSync(path.join(OUT, 'saved-1.pdf')) ? fs.statSync(path.join(OUT, 'saved-1.pdf')).size : 0;
      // bundle with the summary at the front
      await js(`document.querySelector('[data-action=libBundle]').click()`); await wait(500);
      R.bundleOption = await js(`!!document.querySelector('#bundleForm [name=caseSummary]') && document.querySelector('#bundleForm [name=caseSummary]').checked`);
      await js(`document.getElementById('bundleForm').requestSubmit()`); await wait(9000);
      const { PDFDocument } = require('pdf-lib');
      const b = fs.existsSync(path.join(OUT, 'saved-2.pdf')) ? await PDFDocument.load(fs.readFileSync(path.join(OUT, 'saved-2.pdf'))) : null;
      R.bundlePages = b ? b.getPageCount() : 0;
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
