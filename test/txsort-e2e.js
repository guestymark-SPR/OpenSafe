'use strict';
// 2.79 through the window: Money → Transactions sort (the Sort list and clicking a column heading, remembered) and
// filters (Money out, From/To dates, at least/at most £, type, has a note; Clear).
// Run: xvfb-run -a npx electron --no-sandbox test/txsort-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/txsort';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostxs-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  s.importTransactions([
    { key: 'a', date: '2026-10-20', amount: -1250, description: 'TESCO STORES', type: 'CONTACTLESS' },
    { key: 'b', date: '2026-10-25', amount: 240000, description: 'VETERANS UK PENSION', type: 'FASTER PAYMENT' },
    { key: 'c', date: '2026-11-02', amount: -5000, description: 'council tax', type: 'DIRECT DEBIT' },
    { key: 'd', date: '2026-11-10', amount: -999, description: 'NETFLIX', type: 'CARD SUBSCRIPTION' },
    { key: 'e', date: '2026-11-15', amount: -2756, description: 'KFC REDDITCH', type: 'CONTACTLESS' },
  ], { bank: 'starling', account: 'Starling' });
  s.importTransactions([
    { key: 'n1', date: '2026-10-22', amount: -3000, description: 'NATIONWIDE PETROL', type: 'CARD' },
    { key: 'n2', date: '2026-11-12', amount: -4500, description: 'NATIONWIDE ARGOS', type: 'CARD' },
  ], { bank: 'nationwide', account: 'Nationwide' });
  s.importTransactions([{ key: 'o1', date: '2016-08-10', amount: -990, description: 'PAN PHARMACY' }, { key: 'o2', date: '2016-11-05', amount: -1820, description: 'GREGGS' }], { bank: 'nationwide', account: 'Nationwide old', file: 'statement.pdf' });
  const kfc = s.budget().transactions.find(t => /KFC/.test(t.description)); kfc.note = 'with the kids';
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
    const names = () => js(`[...document.querySelectorAll('table.btx tbody tr .txdesc')].map(a => a.innerText.replace(/ — .*/, ''))`);
    const sortBy = async (v) => { await js(`(s => { s.value = ${JSON.stringify(v)}; s.dispatchEvent(new Event('change')); })(document.getElementById('txSortSel'))`); await wait(400); };
    const setF = async (id, v) => { await js(`(i => { if (i.type === 'checkbox') i.checked = ${JSON.stringify(!!v)}; else i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('change')); })(document.getElementById(${JSON.stringify(id)}))`); await wait(400); };
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await fire('bTab', { t: 'tx' }); await wait(600);
      await js(`(c => { if (c && !c.checked) c.click(); })(document.getElementById('bAll'))`); await wait(600);
      R.default = await names();
      R.defaultAccounts = await js(`[...document.querySelectorAll('table.btx tbody tr')].map(r => r.querySelector('.meta .nowrap, td.nowrap.meta').innerText + ' ' + r.querySelector('.acctag').innerText)`);
      R.sortOptions = await js(`[...document.querySelectorAll('#txSortSel option')].map(o => o.textContent)`);
      for (const k of ['old', 'az', 'za', 'out', 'in', 'big', 'small']) { await sortBy(k); R['sort_' + k] = await names(); }
      // clicking a heading: Description → A to Z, again → Z to A
      await sortBy('new');
      await js(`[...document.querySelectorAll('table.btx th .thsort')].find(b => /description/i.test(b.innerText)).click()`); await wait(400);
      R.headAZ = [await names(), await js(`document.getElementById('txSortSel').value`), await js(`document.querySelector('table.btx th .thsort.on').innerText`)];
      await js(`[...document.querySelectorAll('table.btx th .thsort')].find(b => /description/i.test(b.innerText)).click()`); await wait(400);
      R.headZA = await names();
      R.remembered = await js(`localStorage.getItem('txSort')`);
      await shot();
      // Money out
      await sortBy('new');
      await fire('bChip', { v: 'out' }); await wait(500);
      R.moneyOut = await names();
      await fire('bChip', { v: '' }); await wait(500);
      // the filters panel
      await js(`document.querySelector('[data-action=txfToggle]').click()`); await wait(400);
      R.types = await js(`[...document.querySelectorAll('#txfType option')].map(o => o.textContent)`);
      await setF('txfFrom', '2026-11-01'); R.from = await names();
      await setF('txfTo', '2026-11-12'); R.fromTo = await names();
      await setF('txfFrom', ''); await setF('txfTo', '');
      await setF('txfMin', '£20'); R.min = await names();
      await setF('txfMax', '40'); R.minMax = await names();
      await setF('txfMin', ''); await setF('txfMax', '');
      await setF('txfType', 'CONTACTLESS'); R.type = await names();
      await setF('txfType', ''); await setF('txfNote', true); R.note = await names();
      R.badge = await js(`document.querySelector('[data-action=txfToggle]').innerText.trim()`);
      await fs.promises.writeFile(path.join(OUT, 'filters.png'), (await win.webContents.capturePage()).toPNG());
      await fire('txfClear'); await wait(500);
      R.cleared = await names();
      // Imports → Change the year… on the statement read as 2016
      await fire('bImports'); await wait(500);
      R.importsRow = await js(`[...document.querySelectorAll('#modal tr')].map(r => r.innerText.replace(/\\s+/g, ' ')).find(t => /Nationwide old/.test(t))`);
      await js(`[...document.querySelectorAll('#modal tr')].find(r => /Nationwide old/.test(r.innerText)).querySelector('[data-action=bShiftYears]').click()`); await wait(400);
      R.shiftText = await js(`document.getElementById('shyForm').innerText.replace(/\\s+/g, ' ')`);
      await fs.promises.writeFile(path.join(OUT, 'year.png'), (await win.webContents.capturePage()).toPNG());
      await js(`(f => { f.elements.y.value = '2026'; f.requestSubmit(); })(document.getElementById('shyForm'))`); await wait(1200);
      R.shiftedDates = await js(`window.keep.getData().then(d => (d.data.budget || {}).transactions.filter(t => /PAN PHARMACY|GREGGS/.test(t.description)).map(t => t.date))`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
    async function shot() { fs.writeFileSync(path.join(OUT, 'sorted.png'), (await win.webContents.capturePage()).toPNG()); }
  });
});
