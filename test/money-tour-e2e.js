'use strict';
// Money through the window, page by page: every page renders, with its headings, buttons and sizes (for the 2.49 overhaul).
// Run: xvfb-run -a npx electron --no-sandbox test/money-tour-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, dialog } = require('electron');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/money-tour';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'osmoney-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
const iso = (d) => d.toISOString().slice(0, 10);
const now = new Date(); const today = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
const day = (y, m, d) => new Date(Date.UTC(y, m, d));
// four months of statement, oldest first, ending yesterday
const rows = [];
const Y = today.getUTCFullYear(), M = today.getUTCMonth();
for (let k = 4; k >= 0; k--) {
  const y = day(Y, M - k, 1).getUTCFullYear(), m = day(Y, M - k, 1).getUTCMonth();
  const add = (d, who, ref, type, amount) => { const dt = day(y, m, d); if (dt < today && dt >= day(Y, M - 4, 1)) rows.push({ dt, who, ref, type, amount }); };
  add(1, 'Landlord', 'RENT', 'STANDING ORDER', -650);
  add(3, 'Netflix', 'NETFLIX.COM', 'CARD', -12.99);
  add(12, 'Octopus Energy', 'OCTOPUS', 'DIRECT DEBIT', -98.21);
  add(15, 'Tesco', 'TESCO STORES', 'CONTACTLESS', -60 - k);
  add(22, 'Tesco', 'TESCO STORES', 'CONTACTLESS', -45);
  add(28, 'Veterans UK', 'AFCS PAYMENT', 'FASTER PAYMENT', 1450);
}
for (let w = 0; w < 18; w++) { const dt = new Date(today.getTime() - (7 * w + 3) * 864e5); if (dt >= day(Y, M - 4, 1)) rows.push({ dt, who: 'PureGym', ref: 'PUREGYM', type: 'DIRECT DEBIT', amount: -24.99 }); }
rows.sort((a, b) => a.dt - b.dt);
let bal = 40;
const lines = ['Date,Counter Party,Reference,Type,Amount (GBP),Balance (GBP),Spending Category,Notes'];
for (const r of rows) { bal = Math.round((bal + r.amount) * 100) / 100; const d = r.dt; lines.push(`${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()},${r.who},${r.ref},${r.type},${r.amount.toFixed(2)},${bal.toFixed(2)},,`); }
const csv = path.join(root, 'starling.csv'); fs.writeFileSync(csv, lines.join('\n') + '\n');
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [csv] });
require('../src/main.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const R = { pages: {} };
    try {
      win.setSize(1320, 900); await wait(1500);
      await js(`window.confirm = () => true; 1`);
      await js(`(b => { b.dataset.nav = 'budget'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      await js(`document.querySelector('[data-action=bImport]').click()`); await wait(700);
      await js(`(() => { const s = document.getElementById('bkBank'); s.value = 'starling'; s.dispatchEvent(new Event('change')); })()`);
      await js(`document.getElementById('bkPick').click()`); await wait(1200);
      await js(`document.querySelector('#bkForm [type=submit]').click()`); await wait(1500);
      await js(`document.querySelector('.modal [data-action=close]').click()`); await wait(300);
      await js(`[...document.querySelectorAll('[data-action=bTab]')].find(x => x.dataset.t === 'regular').click()`); await wait(600);
      await js(`document.querySelector('[data-action=bFoundAdd]') && document.querySelector('[data-action=bFoundAdd]').click()`); await wait(1200);
      const tabs = await js(`[...document.querySelectorAll('#nav .subnav [data-action=bTab]')].map(b => b.dataset.t)`);
      R.tabs = tabs;
      for (const t of (process.env.TABS ? process.env.TABS.split(',') : tabs)) {
        await js(`(b => { b.dataset.action = 'bTab'; b.dataset.t = '${t}'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(900);
        const h = await js(`document.getElementById('view').scrollHeight`);
        win.setSize(1320, Math.min(4000, h + 40)); await wait(500);
        fs.writeFileSync(path.join(OUT, 'm-' + t + '.png'), (await win.webContents.capturePage()).toPNG());
        win.setSize(1320, 900);
        R.pages[t] = await js(`({ h1: (document.querySelector('#view h1') || {}).innerText, height: document.getElementById('view').scrollHeight, buttons: [...document.querySelectorAll('#view .head button, #view .head .menuwrap > button')].map(b => b.innerText.trim()).filter(Boolean), sections: [...document.querySelectorAll('#view h2, #view .section-title')].map(x => x.innerText.trim().slice(0, 50)) })`);
      }
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
