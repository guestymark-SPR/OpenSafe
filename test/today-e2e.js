'use strict';
// 2.49.1: Today with a wrongly dated old account (its only balance from 2016) and a statement a month old:
// the old account is left out (and named), safe to spend is worked out from the rest, and the month shown
// is the latest the statements cover. Run: xvfb-run -a npx electron --no-sandbox test/today-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/today';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ostoday-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const iso = (d) => d.toISOString().slice(0, 10);
const now = new Date(), today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
const back = (n) => iso(new Date(today.getTime() - n * 864e5));
{
  const s = new Store(dir); s.load();
  const b = s.budget(); let k = 0, bal = 120000;
  const add = (date, amount, description, account, balance) => b.transactions.push(Object.assign({ id: 't' + (++k), key: 'k' + k, importId: 'x', account, date, amount, description, type: '', bankCategory: '', categoryId: '', billId: '', caseName: '', note: '' }, balance != null ? { balance } : {}));
  for (let d = 90; d >= 30; d -= 3) { bal -= 1500; add(back(d), -1500, 'TESCO STORES', 'Starling', bal); }
  add(back(31), 150000, 'DWP PIP', 'Starling', bal += 150000);
  add('2016-11-05', -500, 'OLD ROW', 'Nationwide', 999900);
  add(back(35), -2000, 'SOMETHING', 'Nationwide'); // newer payments in that account, without balances
  s.saveRegular({ kind: 'income', name: 'Bank credit JS••••3744A DWP PIP ••••1356', amount: 150000, every: 'month', next: iso(new Date(today.getTime() + 10 * 864e5)), match: 'DWP PIP' });
  s.save();
}
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const R = {};
    try {
      win.setSize(1320, 1000); await wait(1500);
      await js(`(b => { b.dataset.action = 'bTab'; b.dataset.t = 'today'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(900);
      R.hero = await js(`document.querySelector('.today-hero').innerText.replace(/\\s+/g, ' ')`);
      R.alerts = await js(`[...document.querySelectorAll('#view .note, #view .bad-note, #view [class*=alert]')].map(n => n.innerText.replace(/\\s+/g, ' ').slice(0, 200)).slice(0, 3)`);
      R.tileMonth = await js(`document.querySelector('.today-tiles .tile .faint').innerText`);
      R.everyday = await js(`document.querySelectorAll('.today-tiles .tile .num')[2].innerText`);
      fs.writeFileSync(path.join(OUT, 'today.png'), (await win.webContents.capturePage()).toPNG());
      await js(`document.querySelector('[data-action=bAcctTx]').click()`); await wait(700);
      R.acctRows = await js(`[...document.querySelectorAll('table.btx tbody tr')].map(r => r.innerText.replace(/\\s+/g, ' ').slice(0, 60))`);
      // fix the wrongly dated row: change its date and ignore its balance
      await js(`[...document.querySelectorAll('.txdesc')].find(a => a.innerText === 'OLD ROW').click()`); await wait(400);
      await js(`(() => { const f = document.getElementById('txEditForm'); f.elements.date.value = '${back(36)}'; f.elements.noBalance.checked = true; f.requestSubmit(); })()`); await wait(1200);
      await js(`(b => { b.dataset.action = 'bTab'; b.dataset.t = 'today'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(900);
      R.heroAfter = await js(`document.querySelector('.today-hero').innerText.replace(/\\s+/g, ' ')`);
      // tidy names on Bills & income
      await js(`(b => { b.dataset.action = 'bTab'; b.dataset.t = 'regular'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(700);
      R.tidyNote = await js(`(document.querySelector('[data-action=bTidyNames]') || {}).parentElement ? document.querySelector('[data-action=bTidyNames]').parentElement.innerText.replace(/\\s+/g, ' ') : ''`);
      await js(`document.querySelector('[data-action=bTidyNames]').click()`); await wait(900);
      R.billNames = await js(`[...document.querySelectorAll('[data-action=bRegEdit] b')].map(b => b.innerText)`);
      // the statement reminder
      R.reminder = await js(`window.keep.getData().then(d => d.reminders.filter(r => r.statement).map(r => r.kind + ': ' + r.assetName))`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
