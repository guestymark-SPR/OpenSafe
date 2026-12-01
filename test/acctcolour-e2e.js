'use strict';
// 2.77 through the window: Money → Transactions shows which bank and account each came from, each account in its own
// colour (a key at the top; click a name to see only that account, click its dot to change the colour).
// Run: xvfb-run -a npx electron --no-sandbox test/acctcolour-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/acctcolour';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osacc-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  s.importTransactions([{ key: 's1', date: '2026-11-20', amount: -1250, description: 'TESCO STORES' }, { key: 's2', date: '2026-11-21', amount: 240000, description: 'VETERANS UK PENSION' }], { bank: 'starling', account: 'Starling current' });
  s.importTransactions([{ key: 'n1', date: '2026-11-22', amount: -5000, description: 'COUNCIL TAX' }], { bank: 'nationwide', account: 'Nationwide FlexDirect' });
  s.importTransactions([{ key: 'w1', date: '2026-11-23', amount: -999, description: 'NETFLIX' }], { bank: 'natwest', account: '' });
  s.save();
}
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const rows = () => js(`[...document.querySelectorAll('table.btx tbody tr')].map(r => [r.querySelector('.txdesc').innerText, r.querySelector('.acctag').innerText, getComputedStyle(r).getPropertyValue('--acc').trim()])`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await fire('bTab', { t: 'tx' }); await wait(600);
      await js(`(c => { if (c && !c.checked) c.click(); })(document.getElementById('bAll'))`); await wait(600);
      R.legend = await js(`[...document.querySelectorAll('.acctchip')].map(c => c.innerText.replace(/\\s+/g, ' ').trim() + ' ' + getComputedStyle(c).getPropertyValue('--acc').trim())`);
      R.rows = await rows();
      fs.writeFileSync(path.join(OUT, 'transactions.png'), (await win.webContents.capturePage()).toPNG());
      await js(`document.querySelector('.acctchip .accname').click()`); await wait(500);
      R.filtered = (await rows()).map(r => r[0]);
      await js(`document.querySelector('.acctchip .accsw').click()`); await wait(500);
      R.recoloured = await js(`getComputedStyle(document.querySelector('.acctchip')).getPropertyValue('--acc').trim()`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
