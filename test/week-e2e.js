'use strict';
// 2.67 through the window: a sent letter's More → Print an envelope or label (DL, C5, a label at position 5), the
// letter form's Envelope… button, and Home → Plan my week (the secretary gets the next seven days and the Inbox).
// Run: xvfb-run -a npx electron --no-sandbox test/week-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { app, shell, BrowserWindow } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/week';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oswk-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const iso = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
let sent;
{
  const s = new Store(dir); s.load();
  s.saveAsset({ name: 'Laptop', category: 'Electronics' });
  sent = s.saveLibraryEntry({ kind: 'document', title: 'My reply to CMS', from: 'Child Maintenance Service', sent: true, docDate: iso(-1),
    reply: { fromName: 'Mark Example', fromAddress: '1 Test Road\nBirmingham\nB26 1AA', toName: 'Child Maintenance Service', toAddress: 'PO Box 249\nMitcheldean\nGL14 9AJ', body: 'x', greeting: 'Dear Sir or Madam,' } }).id;
  s.saveAppointment({ date: iso(2), time: '10:00', title: 'PIP assessment', where: 'Norcross' });
  s.saveRegular({ kind: 'bill', name: 'Council tax', amount: 16000, every: 'month', next: iso(3) });
  s.saveLibraryEntry({ kind: 'document', title: 'CMS: evidence needed', from: 'CMS', docDate: iso(-2) });
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' }; s.save();
}
const asked = [];
const srv = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
  if (req.url === '/api/version') return res.end('{"version":"0"}');
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }] }));
  if (req.url === '/api/chat') { const j = JSON.parse(b); asked.push(j.messages);
    res.write(JSON.stringify({ message: { content: 'First\n- Get ready for the PIP assessment.' }, done: false }) + '\n'); return res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n'); }
  res.statusCode = 404; res.end('{}'); }); });
srv.listen(11434, '127.0.0.1');
const opened = [];
shell.openPath = async (p) => { opened.push(p); return ''; };
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    const pdfInfo = async (p) => { const { PDFDocument } = require('pdf-lib'); const d = await PDFDocument.load(fs.readFileSync(p)); const s = d.getPage(0).getSize(); return { pages: d.getPageCount(), mm: [Math.round(s.width / 72 * 25.4), Math.round(s.height / 72 * 25.4)] }; };
    try {
      win.setSize(1320, 950); await wait(1500);
      await fire('libOpen', { lib: sent }); await wait(500);
      R.menu = await js(`!!document.querySelector('#view [data-action=envForm]')`);
      for (const [size, pos] of [['DL', 1], ['C5', 1], ['label', 5]]) {
        await fire('envForm', { id: sent }); await wait(300);
        await js(`(f => { f.querySelector('input[name=size][value=${size}]').click(); f.elements.pos.value = '${pos}'; f.requestSubmit(); })(document.getElementById('envForm'))`); await wait(1800);
        const p = opened[opened.length - 1]; R[size] = p ? await pdfInfo(p) : null;
        if (p) fs.copyFileSync(p, path.join(OUT, size + '.pdf'));
      }
      R.nextPos = await js(`JSON.parse(localStorage.getItem('envLast')).pos`);
      // the letter form's Envelope… uses what's typed
      await fire('libLetterNew'); await wait(700);
      await js(`(el => { el.toName.value = 'DWP'; el.toAddress.value = 'Mail Handling Site A, Wolverhampton, WV98 1AA'; })(document.getElementById('letterForm').elements)`);
      const n0 = opened.length; await js(`document.getElementById('lfEnv').click()`); await wait(1800);
      R.formEnvelope = opened.length > n0;
      await js(`document.querySelector('#modal [data-action=close]').click()`); await wait(300);
      // Plan my week
      await js(`(b => { b.dataset.nav = 'dashboard'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(500);
      R.quick = await js(`!!document.querySelector('.quickbar [data-action=weekPlan]')`);
      await js(`document.querySelector('.quickbar [data-action=weekPlan]').click()`); await wait(2500);
      const u = asked.length ? asked[asked.length - 1][1].content : '';
      R.weekInput = { appt: /PIP assessment/.test(u) && /at 10:00/.test(u), bill: /Council tax £160\.00/.test(u), inbox: /\[1\] CMS: evidence needed/.test(u), headings: /When you can this week/.test(asked.length ? asked[asked.length - 1][0].content : '') };
      const sw = BrowserWindow.getAllWindows().find(w => w !== win && !w.isDestroyed() && /secretary/i.test(w.webContents.getURL()));
      R.window = sw ? await sw.webContents.executeJavaScript(`document.getElementById('out').innerText.slice(0, 80)`) : null;
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
