'use strict';
// A tour of every page with realistic data, for checking the layout by eye (screenshots), and a few
// measurements of each page's header: how many buttons it has and whether they fit on one line.
// Run: xvfb-run -a npx electron --no-sandbox test/tour-e2e.js <outDir> [width]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, dialog, shell } = require('electron');

const args = process.argv.slice(2);
const OUT = args.find(a => a.startsWith('/')) || '/tmp/okshots/tour';
const W = Number(args.find(a => /^\d+$/.test(a))) || 1320;
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostour-'));
process.env.OPENSAFE_DATA_DIR = dir;
dialog.showMessageBox = async () => ({ response: 0 });
shell.openPath = async () => '';
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  const a = s.saveAsset({ name: 'Harley Low Rider S', category: 'Vehicles', location: 'Home / Garage', purchasePrice: 21000, currentValue: 19000, serialNumber: '1HD1XYZ' });
  s.saveAsset({ name: 'Lenovo Legion 5', category: 'Electronics', location: 'Home / Office', purchasePrice: 1300 });
  s.saveAsset({ name: 'TentBox Lite XL', category: 'Outdoor', location: 'Home / Garage', purchasePrice: 1800 });
  s.saveService(a.id, { date: '2026-09-01', title: 'Annual service', cost: 320 });
  const doc = (o) => s.saveLibraryEntry(Object.assign({ kind: 'document' }, o));
  doc({ title: 'Additional Information Interim Awards', from: 'Veterans UK', docDate: '2026-08-12', caseName: 'Armed Forces Compensation Claim', ref: 'AFCS/123' });
  doc({ title: 'AFCS award letter', from: 'Veterans UK', docDate: '2026-07-01', caseName: 'Armed Forces Compensation Claim', actBy: '2026-12-20' });
  doc({ title: 'Mandatory reconsideration', from: 'Child Maintenance Service', sent: true, docDate: '2026-10-01', expectBy: '2026-11-01', caseName: 'CMS recalculation' });
  doc({ title: 'Council tax bill', from: 'Sandwell Council', docDate: '2026-04-01', folder: 'Home' });
  doc({ docType: 'Phone call', title: 'Call to CMS', from: 'Child Maintenance Service', docDate: '2026-10-10', caseName: 'CMS recalculation', call: { direction: 'out', person: 'Sarah', minutes: 20 } });
  s.saveLibraryEntry({ kind: 'data', title: 'Route GPX files', folder: 'Motorbike' });
  s.saveCase({ name: 'Armed Forces Compensation Claim', aim: 'A higher award for my injuries' });
  s.saveContact({ name: 'Veterans UK', phone: '0808 1914 218' });
  s.saveTrip({ name: 'Ardennes tour', startDate: '2027-06-29' });
  s.savePolicy({ insurer: 'Bikesure', type: 'Motorbike', policyNumber: 'BS-1', premium: 420, renewalDate: '2027-03-01' });
  s.saveRegular({ kind: 'bill', name: 'Council tax', amount: 16000, every: 'month', next: '2026-12-01' });
  s.importTransactions([{ key: 't1', date: '2026-11-03', amount: -345, description: 'Costa Coffee' }, { key: 't2', date: '2026-11-04', amount: -1299, description: 'Netflix' }, { key: 't3', date: '2026-11-01', amount: 180000, description: 'Pension' }], { bank: 'starling' });
  s.save();
}
require('../src/main.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const fire = (action, data = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(action)}; Object.assign(b.dataset, ${JSON.stringify(data)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    // the page header: its buttons, and whether they wrap onto more than one line
    const measure = () => js(`(() => { const h = document.querySelector('#view .head'); if (!h) return null; const bs = [...h.querySelectorAll(':scope > .btn, :scope > .menuwrap > .btn, :scope > a.btn, :scope > span > .btn, :scope > .acts .btn')].filter(b => b.offsetParent); const tops = new Set(bs.map(b => Math.round(b.getBoundingClientRect().top))); return { buttons: bs.map(b => b.innerText.trim()), rows: tops.size, height: Math.round(h.getBoundingClientRect().height) }; })()`);
    const R = { width: W, pages: {} };
    try {
      win.setSize(W, 900); await wait(1500);
      await js(`localStorage.setItem('gsHidden', 'true'); 1`);
      const pages = ['dashboard', 'calendar', 'reminders', 'projects', 'inbox', 'places', 'items', 'trips', 'folders', 'docs', 'cases', 'files', 'contacts', 'policies', 'vault', 'reports', 'phone', 'data', 'help', 'settings'];
      for (const p of pages) { await nav(p); await wait(700); R.pages[p] = await measure(); await shot(p); }
      for (const t of ['today', 'tx', 'regular', 'awards', 'budgets', 'save', 'reports']) { await nav('budget'); await fire('bTab', { t }); await wait(700); R.pages['budget:' + t] = await measure(); await shot('budget-' + t); }
      await nav('items'); await wait(500); await js(`document.querySelector('[data-open]').click()`); await wait(800); R.pages.item = await measure(); await shot('item');
      await fire('libCaseOpen', { case: 'Armed Forces Compensation Claim' }); await wait(900); R.pages.case = await measure(); await shot('case');
      await nav('docs'); await wait(500); await js(`document.querySelector('[data-lib]').click()`); await wait(900); R.pages.libitem = await measure(); await shot('libitem');
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 1));
    app.exit(0);
  });
});
