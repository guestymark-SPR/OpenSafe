'use strict';
// Spending receipts from the phone, on the PC: a cash one in the Cash account and a card one linked to its bank
// payment both show a Receipt link in Bills & budget → Transactions, which opens the receipt in Data.
// Run: xvfb-run -a npx electron --no-sandbox test/receipt-link-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/receipt-link';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'osrec-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'receipt.jpg')).toString('base64');
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  s.importTransactions([{ key: 'k1', date: addDays(-2), amount: -18997, description: 'SCREWFIX DIRECT', type: 'CARD' }], { bank: 'starling', account: 'Starling' });
  s.importPhoneSpending([
    { id: '00000001-cccc-4ccc-8ccc-cccccccccccc', date: addDays(-3), amount: '189.97', shop: 'Screwfix', category: 'Home', paidWith: 'card', receipt: { name: 'receipt-screwfix.jpg', type: 'image/jpeg', data: jpg } },
    { id: '00000002-cccc-4ccc-8ccc-cccccccccccc', date: addDays(-1), amount: '4.20', shop: 'Greggs', category: 'Eating out', paidWith: 'cash', note: 'Lunch', receipt: { name: 'receipt-greggs.jpg', type: 'image/jpeg', data: jpg } }
  ]);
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
      await js(`(b => { b.dataset.nav = 'budget'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      await js(`[...document.querySelectorAll('[data-action=bTab]')].find(x => x.dataset.t === 'tx').click()`); await wait(600);
      await js(`(() => { const c = document.getElementById('bAll'); if (c && !c.checked) c.click(); })()`); await wait(600);
      R.rows = await js(`[...document.querySelectorAll('table.btx tbody tr')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())`);
      R.pills = await js(`document.querySelectorAll('[data-action=libTxReceipt]').length`);
      await shot('r1-transactions');
      await js(`document.querySelector('[data-action=libTxReceipt]').click()`); await wait(1200);
      R.opened = await js(`(document.querySelector('#view h1') || {}).innerText || ''`);
      R.openedText = await js(`document.getElementById('view').innerText.replace(/\\s+/g, ' ').slice(0, 300)`);
      await shot('r2-receipt');
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
