'use strict';
// 2.73 through the window: Emails → Attachments (every attachment, filters, already kept, add to Documents, save
// several), and the evidence PDF of a conversation with each email's attachments after it.
// Run: xvfb-run -a npx electron --no-sandbox test/mailatts-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app, dialog, shell } = require('electron');
const { PDFDocument } = require('pdf-lib');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/mailatts';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmatt-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const mailmeta = require('../src/mailmeta');
const FX = path.join(__dirname, 'fixtures', 'library'), b64 = (n) => fs.readFileSync(path.join(FX, n)).toString('base64').replace(/.{76}/g, '$&\r\n');
const eml = (o) => Buffer.from([`From: ${o.from}`, 'To: Mark <mark@example.com>', `Subject: ${o.subject}`, `Date: ${o.date}`, 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="B"', '', '--B', 'Content-Type: text/plain', '', o.body,
  ...o.atts.flatMap(([name, type, data]) => ['--B', `Content-Type: ${type}; name="${name}"`, `Content-Disposition: attachment; filename="${name}"`, 'Content-Transfer-Encoding: base64', '', data]), '--B--'].join('\r\n'));
const A = eml({ from: 'Pension Enquiries <pension@forpen.co.uk>', subject: 'Medical Discharge Illustrations', date: 'Fri, 19 Sep 2025 12:05:00 +0000', body: 'Please find attached.', atts: [['illustration.pdf', 'application/pdf', b64('text.pdf')], ['letter.png', 'image/png', b64('letter.png')]] });
const B = eml({ from: 'Mark <mark@example.com>', subject: 'RE: Medical Discharge Illustrations', date: 'Sat, 20 Sep 2025 09:00:00 +0000', body: 'Thanks, tenancy attached.', atts: [['tenancy.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', b64('tenancy.docx')]] });
{
  const s = new Store(dir); s.load();
  for (const [n, buf] of [['a.eml', A], ['b.eml', B]]) { const e = s.saveLibraryEntry(Object.assign({ kind: 'data', seen: true }, mailmeta.read(n, buf))); s.addLibraryFile(e.id, n, buf); }
  const d = s.saveLibraryEntry({ kind: 'document', title: 'Pension illustration (scanned)', from: 'Veterans UK' }); s.addLibraryFile(d.id, 'ill.pdf', fs.readFileSync(path.join(FX, 'text.pdf')));
  s.save();
}
const SAVE = path.join(OUT, 'saved'); fs.rmSync(SAVE, { recursive: true, force: true }); fs.mkdirSync(SAVE);
const PDF = path.join(OUT, 'evidence.pdf'); fs.rmSync(PDF, { force: true });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [SAVE] });
dialog.showSaveDialog = async () => ({ canceled: false, filePath: PDF });
dialog.showMessageBox = async () => ({ response: 0 });
shell.openPath = async () => '';
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const shot = async (n) => fs.writeFileSync(path.join(OUT, n), (await win.webContents.capturePage()).toPNG());
    const rows = () => js(`[...document.querySelectorAll('.matt-t tbody tr')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())`);
    const R = {};
    try {
      win.setSize(1400, 950); await wait(1500);
      await nav('files'); await wait(600);
      await js(`document.querySelector('.mrail [data-v=atts]').click()`); await wait(2000);
      R.box = await js(`document.querySelector('.mrail [data-v=atts]').innerText.replace(/\\s+/g, ' ').trim()`);
      R.rows = await rows();
      R.head = await js(`document.querySelector('.mattcol .mlt').innerText.replace(/\\s+/g, ' ')`);
      await shot('attachments.png');
      await fire('attF', { k: 'type', v: 'pic' }); await wait(400); R.pics = await rows();
      await fire('attF', { k: 'type', v: '' }); await fire('attF', { k: 'kept', v: 'no' }); await wait(400); R.notKept = await rows();
      await fire('attF', { k: 'kept', v: '' }); await wait(300);
      // tick all, add to Documents
      await js(`(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('[data-attall]'))`); await wait(400);
      R.ticked = await js(`document.querySelector('.mattcol .mlbar + .mlbar .faint').innerText`);
      await js(`document.querySelector('[data-action=attBulk][data-how=save]').click()`); await wait(1500);
      R.saved = fs.readdirSync(SAVE).sort();
      await js(`document.querySelector('[data-action=attBulk][data-how=doc]').click()`); await wait(3500);
      R.docs = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.kind === 'document').map(e => e.title + ' | ' + e.from).sort())`);
      R.afterRows = await rows();
      // the evidence PDF of the conversation
      await js(`document.querySelector('.mrail [data-v=all]').click()`); await wait(600);
      await js(`document.querySelector('#mailList .mrow').click()`); await wait(600);
      await js(`[...document.querySelectorAll('.mribbon .ddbtn')].find(b => b.title === 'More commands').click()`); await wait(300);
      await js(`[...document.querySelectorAll('.mribbon .menu:not(.hidden) button')].find(b => /Evidence PDF/.test(b.innerText)).click()`); await wait(600);
      R.form = await js(`[document.getElementById('bundleForm').elements.title.value, !!document.getElementById('bundleForm').elements.attachments, document.getElementById('bundleForm').elements.attachments.checked]`);
      await js(`document.getElementById('bundleForm').requestSubmit()`);
      for (let i = 0; i < 40 && !fs.existsSync(PDF); i++) await wait(500);
      await wait(1500);
      R.pdfPages = fs.existsSync(PDF) ? (await PDFDocument.load(fs.readFileSync(PDF))).getPageCount() : 0;
      R.toast = await js(`document.getElementById('toast').innerText`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
