'use strict';
// 2.52 through the window: Money → Benefits & pensions: a suggestion from Bills & income, the form, the payment check.
// Run: xvfb-run -a npx electron --no-sandbox test/awards-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/awards';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osawe-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const iso = (d) => d.toISOString().slice(0, 10), now = new Date(), back = (n) => iso(new Date(now.getTime() - n * 864e5));
{
  const s = new Store(dir); s.load();
  const rows = []; let bal = 50000;
  for (const n of [112, 84, 56, 28]) rows.push({ key: 'p' + n, date: back(n), amount: 30680, description: 'Bank credit JS••••3744A DWP PIP ••••1356', balance: bal += 30680 });
  rows.push({ key: 'x', date: back(1), amount: -500, description: 'TESCO', balance: bal -= 500 });
  s.importTransactions(rows, { account: 'Starling' });
  s.saveRegular({ kind: 'income', name: 'DWP PIP', amount: 30680, every: '4weeks', next: back(0), match: 'DWP PIP' });
  s.saveCase({ name: 'PIP claim' });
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
    const R = {};
    try {
      win.setSize(1320, 950); await wait(1500);
      await fire('bTab', { t: 'awards' }); await wait(700);
      R.pages = await js(`[...document.querySelectorAll('#nav .subnav button')].map(b => b.innerText.trim())`);
      R.suggest = await js(`[...document.querySelectorAll('[data-action=awFromRegular]')].map(b => b.innerText)`);
      await js(`document.querySelector('[data-action=awFromRegular]').click()`); await wait(400);
      R.formPrefill = await js(`(f => [f.name.value, f.payer.value, f.amount.value, f.every.value, f.match.value])(document.getElementById('awForm').elements)`);
      await js(`(f => { f.elements.review.value = '${iso(new Date(now.getTime() + 40 * 864e5))}'; f.elements.ref.value = 'AB123456C'; f.elements.caseName.value = 'PIP claim'; f.elements.parts.value = 'Daily living (standard) £76.70\\nMobility (enhanced) £76.70'; f.requestSubmit(); })(document.getElementById('awForm'))`); await wait(1200);
      R.card = await js(`document.querySelector('.award').innerText.replace(/\\s+/g, ' ')`);
      R.pays = await js(`[...document.querySelectorAll('.awpay')].map(p => p.className.replace('awpay ', '') + ':' + p.innerText.replace(/\\s+/g, ' '))`);
      R.incomeCount = await js(`window.keep.getData().then(d => d.data.budget.regular.filter(r => r.kind === 'income').length)`);
      R.reminders = await js(`window.keep.getData().then(d => d.reminders.filter(r => r.awardId).map(r => r.kind))`);
      fs.writeFileSync(path.join(OUT, 'awards.png'), (await win.webContents.capturePage()).toPNG());
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
