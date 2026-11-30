'use strict';
// 2.51 through the window: export the Transactions list (Excel and CSV), the income and expenditure statement
// (PDF, and a copy in Documents in a case), payments in Search everything, a statement saved into the watched folder
// (found, kept in Documents, offered for Money and imported), and the secretary answering about Tesco payments.
// Run: xvfb-run -a npx electron --no-sandbox test/money251-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, dialog, shell, BrowserWindow } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/money251';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'os251e-')), dir = path.join(root, 'data'), watch = path.join(root, 'Downloads');
fs.mkdirSync(dir); fs.mkdirSync(watch);
process.env.OPENSAFE_DATA_DIR = dir;
let saveAs = '';
dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(OUT, saveAs) });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [watch] });
shell.openPath = async () => ''; shell.showItemInFolder = () => {};
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load(); s.saveCase({ name: 'CMS recalculation' });
  const b = s.budget(); let k = 0;
  const add = (d, a, desc) => b.transactions.push({ id: 't' + (++k), key: 'k' + k, importId: 'x', account: 'Starling', date: d, amount: a, description: desc, type: '', bankCategory: '', categoryId: '', billId: '', caseName: '', note: '' });
  for (const m of ['2026-08', '2026-09', '2026-10']) { add(m + '-01', 150000, 'VETERANS UK'); add(m + '-05', -2500, 'TESCO STORES'); add(m + '-19', -1800, 'TESCO EXPRESS'); add(m + '-21', -4599, 'OCTOPUS ENERGY'); }
  b.categories.forEach(c => { if (c.name === 'Income') for (const t of b.transactions) if (t.amount > 0) t.categoryId = c.id; });
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' }; s.data.settings.letterFrom = { name: 'Mark Guest', address: '1 High St\nSheldon' };
  s.save();
}
let asked = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }] }));
    if (req.url === '/api/chat') { asked.push(JSON.parse(b).messages[1].content); res.write(JSON.stringify({ message: { content: 'In October you spent £43.00 at Tesco.' }, done: false }) + '\n'); return res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n'); }
    res.statusCode = 404; res.end('{}');
  });
});
srv.listen(11434, '127.0.0.1');
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 950); await wait(1500);
      // export the Transactions list
      await fire('bTab', { t: 'tx' }); await wait(500);
      await js(`document.getElementById('bAll').click()`); await wait(500);
      saveAs = 'tx.xlsx'; await fire('bExport', { f: 'xlsx' }); await wait(1200);
      saveAs = 'tx.csv'; await fire('bExport', { f: 'csv' }); await wait(1000);
      R.xlsx = fs.existsSync(path.join(OUT, 'tx.xlsx')) ? fs.statSync(path.join(OUT, 'tx.xlsx')).size : 0;
      R.csvHead = fs.existsSync(path.join(OUT, 'tx.csv')) ? fs.readFileSync(path.join(OUT, 'tx.csv'), 'utf8').split('\n').slice(0, 2) : null;
      // income and expenditure statement
      await fire('bIe'); await wait(900);
      R.iePreview = await js(`document.getElementById('ieOut').innerText.replace(/\\s+/g, ' ')`);
      await js(`(() => { const f = document.getElementById('ieForm'); f.elements.purpose.value = 'the Child Maintenance Service'; f.elements.keep.checked = true; f.elements.caseName.value = 'CMS recalculation'; })()`);
      saveAs = 'ie.pdf'; await js(`document.getElementById('ieForm').requestSubmit()`); await wait(4000);
      R.iePdf = fs.existsSync(path.join(OUT, 'ie.pdf')) ? fs.statSync(path.join(OUT, 'ie.pdf')).size : 0;
      R.ieKept = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.caseName === 'CMS recalculation').map(e => e.title + ' | ' + e.from))`);
      // search everything
      await js(`(i => { i.value = 'octopus'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })(document.getElementById('gq') || document.querySelector('#gsearch input, input[type=search]'))`); await wait(1500);
      R.search = await js(`[...document.querySelectorAll('.srch h2')].map(h => h.innerText.replace(/\\s+/g, ' '))`);
      // a statement saved into the watched folder
      await js(`window.keep.watchChoose('document')`); await wait(500);
      fs.writeFileSync(path.join(watch, 'statement-nov.csv'), 'Date,Counter Party,Reference,Type,Amount (GBP),Balance (GBP),Spending Category,Notes\n03/11/2026,Tesco,TESCO STORES,CARD,-12.50,500.00,GROCERIES,\n05/11/2026,Netflix,NETFLIX,CARD,-12.99,487.01,ENTERTAINMENT,\n');
      for (let i = 0; i < 40 && !(await js(`window.keep.getData().then(d => (d.data.budget.pendingStatements || []).length)`)); i++) await wait(1000);
      await fire('bTab', { t: 'today' }); await wait(700);
      R.pendingNote = await js(`[...document.querySelectorAll('.today-todo')].map(n => n.innerText.replace(/\\s+/g, ' ')).join(' | ')`);
      await fire('bImport'); await wait(900);
      R.formPending = await js(`!!document.getElementById('bkPend')`);
      await js(`document.getElementById('bkBank').value = 'starling'; document.getElementById('bkPend').click()`); await wait(1500);
      await js(`document.querySelector('#bkForm [type=submit]').click()`); await wait(1500);
      R.importedNov = await js(`window.keep.getData().then(d => [d.data.budget.transactions.filter(t => t.date.startsWith('2026-11')).length, (d.data.budget.pendingStatements || []).length])`);
      await js(`document.querySelector('.modal [data-action=close], #modal [data-action=close]') && document.querySelector('#modal [data-action=close]').click()`); await wait(300);
      // the secretary about specific payments
      await js(`window.keep.aiWindow({ title: 'Spending', kind: 'money', args: { q: 'how much did I spend at Tesco in October?' } })`); await wait(2500);
      const w = BrowserWindow.getAllWindows().filter(y => y !== win && !y.isDestroyed()).pop();
      R.answer = w ? await w.webContents.executeJavaScript(`document.getElementById('out').innerText`) : 'no window';
      R.prompt = (asked[0] || '').split('\n').filter(l => /matching payment|TESCO|By month/.test(l)).slice(0, 5);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
