'use strict';
// 2.29 through the window: five sections with their pages along the top, each section reopening on the page you
// were last on, Home's area tiles and "Needs you", Settings in tabs, hiding a page and a whole section.
// Run: xvfb-run -a npx electron --no-sandbox test/hubs-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/hubs-e2e';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oshubs-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
{ const s = new Store(dir); s.load();
  s.saveAsset({ name: 'Cordless drill', category: 'Tools', location: 'Home / Garage', purchasePrice: 89 });
  s.saveLibraryEntry({ kind: 'document', title: 'Pension letter', from: 'Veterans UK' });
  s.importTransactions([{ key: 'k1', date: new Date().toISOString().slice(0, 10), amount: -1200, description: 'XYZ CORNER SHOP' }], { bank: 'starling' });
  s.save(); }
require('../src/main.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code).catch(e => { throw new Error('Step failed: ' + code.slice(0, 160) + ' :: ' + e.message); });
    const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const tabs = () => js(`[...document.querySelectorAll('.hubtabs button')].map(b => b.textContent.trim())`);
    const page = () => js(`[document.querySelector('#nav button.on') && document.querySelector('#nav button.on').dataset.hub, (document.querySelector('.hubtabs button.on') || {}).textContent, document.querySelector('#view h1').firstChild.textContent]`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      R.sidebar = await js(`[...document.querySelectorAll('#nav > button')].map(b => b.textContent.trim())`);
      R.home = await page();
      R.homeTiles = await js(`[...document.querySelectorAll('.card.area')].map(c => c.querySelector('.areah').textContent + ': ' + c.querySelector('.num').textContent)`);
      R.needs = await js(`[...document.querySelectorAll('.rowi.need')].map(r => r.textContent.trim())`);
      await shot('u1-home');
      R.hubs = {};
      for (const h of ['things', 'paperwork', 'money', 'tools']) { await js(`document.querySelector('[data-hub=${h}]').click()`); await wait(500); R.hubs[h] = [await page(), await tabs()]; }
      await shot('u2-tools');
      // each section reopens where you were
      await js(`document.querySelector('[data-hub=things]').click()`); await wait(400);
      await js(`document.querySelector('.hubtabs [data-nav=places]').click()`); await wait(400);
      await js(`document.querySelector('[data-hub=money]').click()`); await wait(400);
      await js(`document.querySelector('[data-action=bTab][data-t=budgets]').click()`); await wait(400);
      await js(`document.querySelector('[data-hub=home]').click()`); await wait(400);
      await js(`document.querySelector('[data-hub=things]').click()`); await wait(400); R.thingsAgain = await page();
      await js(`document.querySelector('[data-hub=money]').click()`); await wait(400); R.moneyAgain = await page();
      // a Home tile opens its area
      await js(`document.querySelector('[data-hub=home]').click()`); await wait(400);
      await js(`[...document.querySelectorAll('.card.area')].find(c => /Insurance/i.test(c.textContent)).click()`); await wait(400); R.insTile = await page();
      // "Needs you" → the transactions with no category
      await js(`document.querySelector('[data-hub=home]').click()`); await wait(400);
      await js(`[...document.querySelectorAll('.rowi.need')].find(r => /no category/.test(r.textContent)).click()`); await wait(400); R.needGoes = await page();
      // an item's page stays under Things
      await js(`document.querySelector('[data-hub=things]').click()`); await wait(300);
      await js(`document.querySelector('.hubtabs [data-nav=items]').click()`); await wait(400);
      await js(`document.querySelector('[data-open]').click()`); await wait(500); R.itemPage = await page();
      // Settings in tabs; hide Packing lists, then the whole of Tools
      await js(`document.querySelector('.sidefoot [data-nav=settings]').click()`); await wait(500);
      R.settingsTabs = await tabs();
      R.settingsShown = await js(`[...document.querySelectorAll('section.stab')].filter(s => !s.hidden).map(s => s.dataset.stab)`);
      await js(`document.querySelector('[data-action=sTab][data-t=app]').click()`); await wait(400);
      R.settingsApp = await js(`[...document.querySelectorAll('section.stab')].filter(s => !s.hidden).map(s => s.dataset.stab)`);
      await shot('u3-settings');
      await js(`(() => { const c = document.querySelector('[data-navshow="n:trips"]'); c.checked = false; c.dispatchEvent(new Event('change')); })()`); await wait(300);
      await js(`(() => { const c = document.querySelector('[data-navshow="u:tools"]'); c.checked = false; c.dispatchEvent(new Event('change')); })()`); await wait(300);
      R.toolsHidden = await js(`getComputedStyle(document.querySelector('[data-hub=tools]')).display === 'none'`);
      await js(`document.querySelector('[data-hub=things]').click()`); await wait(400);
      R.thingsTabs = await tabs();
      await js(`document.querySelector('[data-nav=settings]').click()`); await wait(400);
      await js(`document.querySelector('[data-action=navReset]').click()`); await wait(400);
      R.afterReset = await js(`[...document.querySelectorAll('#nav > button')].filter(b => getComputedStyle(b).display !== 'none').length`);
      fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
      console.log(JSON.stringify(R, null, 2));
    } catch (err) { console.error('E2E FAILED:', err); fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(Object.assign(R, { error: String(err) }), null, 2)); process.exitCode = 1; }
    app.exit(process.exitCode || 0);
  });
});
