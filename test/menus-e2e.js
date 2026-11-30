'use strict';
// 2.61.1: every menu in a page's header (and the first few in cards) opens on top of the page: each item's centre
// is the item itself, not a card or a filter behind it. Animations on, Colourful on, wide and narrow windows.
// Run: xvfb-run -a npx electron --no-sandbox test/menus-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/menus';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmenu-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  s.saveAsset({ name: 'Harley', category: 'Vehicles', location: 'Home / Garage', purchasePrice: 21000 });
  s.saveCase({ name: 'CMS recalculation' });
  for (const [t, f] of [['Pension award', 'Veterans UK'], ['CMS calculation', 'CMS']]) s.saveLibraryEntry({ kind: 'document', title: t, from: f, docDate: '2026-05-20', caseName: 'CMS recalculation', folder: 'Military' });
  s.saveLibraryEntry({ kind: 'data', title: 'Route GPX', folder: 'Motorbike' });
  s.importTransactions([{ key: 'a', date: '2026-11-03', amount: -1299, description: 'NETFLIX', balance: 50000 }, { key: 'b', date: '2026-11-01', amount: 180000, description: 'PENSION', balance: 51299 }], { account: 'Starling' });
  s.saveRegular({ kind: 'bill', name: 'Council tax', amount: 16000, every: 'month', next: '2026-12-01' });
  s.saveAward({ name: 'PIP', type: 'Benefit', amount: 30680, every: '4weeks', firstPay: '2026-11-10' });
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
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = { bad: [], checked: 0 };
    // open each menu on the page (up to 8), and check every item is the thing under its own centre
    const checkMenus = async (label) => {
      const n = await js(`document.querySelectorAll('#view [data-action=moreMenu]').length`);
      for (let i = 0; i < Math.min(n, 8); i++) {
        const res = await js(`(async () => {
          const btn = document.querySelectorAll('#view [data-action=moreMenu]')[${i}]; if (!btn || !btn.offsetParent) return null;
          btn.scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 50));
          btn.click(); await new Promise(r => setTimeout(r, 350));
          const m = btn.parentElement.querySelector('.menu'); if (!m || m.classList.contains('hidden')) return { skipped: true };
          const out = [];
          for (const it of m.querySelectorAll('button')) {
            const r = it.getBoundingClientRect(), mr = m.getBoundingClientRect(), cy = r.top + r.height / 2;
            if (!r.width || r.bottom > innerHeight || r.top < 0) continue;
            if (cy < mr.top || cy > mr.bottom) { if (m.scrollHeight <= m.clientHeight + 1) out.push(it.innerText.trim().slice(0, 30) + ' → outside its menu'); continue; } // scrolled inside the menu
            const hit = document.elementFromPoint(r.left + r.width / 2, cy);
            if (!hit || !it.contains(hit) && hit !== it) out.push(it.innerText.trim().slice(0, 30) + ' → under ' + (hit ? (hit.className || hit.tagName) : 'nothing').toString().slice(0, 40));
          }
          const items = m.querySelectorAll('button').length; const mb = m.getBoundingClientRect(), vb = document.getElementById('view').getBoundingClientRect();
          if (mb.bottom > Math.min(innerHeight, vb.bottom) + 1) out.push('menu runs off the bottom');
          document.body.click(); await new Promise(r => setTimeout(r, 120));
          return { label: (btn.innerText || btn.title || 'menu').trim().slice(0, 20), items, out };
        })()`);
        if (!res || res.skipped) continue;
        R.checked++;
        if (res.out.length) R.bad.push(`${label} / ${res.label}: ${res.out.join('; ')}`);
      }
    };
    try {
      for (const [w, h] of [[1320, 950], [1000, 760]]) {
        win.setSize(w, h); await wait(1200);
        for (const p of ['dashboard', 'calendar', 'reminders', 'projects', 'inbox', 'places', 'items', 'folders', 'docs', 'cases', 'files', 'contacts', 'policies', 'reports']) {
          await nav(p); await wait(200); await checkMenus(`${w} ${p}`); // straight away, while the page is still moving in
        }
        for (const t of ['today', 'tx', 'regular', 'awards', 'budgets', 'save', 'reports']) { await nav('budget'); await fire('bTab', { t }); await wait(200); await checkMenus(`${w} money ${t}`); }
        await fire('libCaseOpen', { case: 'CMS recalculation' }); await wait(300); await checkMenus(`${w} case`);
        await nav('items'); await wait(300); await js(`document.querySelector('[data-open]') && document.querySelector('[data-open]').click()`); await wait(300); await checkMenus(`${w} item`);
        await nav('docs'); await wait(300); await js(`document.querySelector('tr[data-lib]') && document.querySelector('tr[data-lib]').click()`); await wait(300); await checkMenus(`${w} document`);
      }
      // a screenshot with the Money → Bills & income More menu open
      await nav('budget'); await fire('bTab', { t: 'regular' }); await wait(500);
      await js(`document.querySelector('#view .head [data-action=moreMenu]').click()`); await wait(400);
      fs.writeFileSync(path.join(OUT, 'menu-open.png'), (await win.webContents.capturePage()).toPNG());
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
