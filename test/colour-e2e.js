'use strict';
// 2.61 through the window: colourful by default, animations on at start (they used to need a Settings click),
// numbers count up to the exact figure, a burst on a ✓ message, and Settings → Colour → Calm.
// Run: xvfb-run -a npx electron --no-sandbox test/colour-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/colour';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oscol-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
{ const s = new Store(dir); s.load(); s.saveAsset({ name: 'Harley Low Rider S', category: 'Vehicles', purchasePrice: 21000, currentValue: 19000 }); s.saveAsset({ name: 'Laptop', category: 'Electronics', purchasePrice: 1300 }); s.save(); }
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 950); await wait(1200);
      R.classes = await js(`[document.body.classList.contains('anim'), document.body.classList.contains('colourful')]`);
      await nav('items'); await wait(300); await nav('dashboard'); await wait(120);
      R.midCount = await js(`[...document.querySelectorAll('.card.area .num')].map(n => n.textContent)`);
      await wait(900);
      R.endCount = await js(`[...document.querySelectorAll('.card.area .num')].map(n => n.textContent)`);
      R.hubIcon = await js(`getComputedStyle(document.querySelector('#nav > button[data-hub=things] .ic')).color`);
      fs.writeFileSync(path.join(OUT, 'home.png'), (await win.webContents.capturePage()).toPNG());
      await js(`window.__t = 1`);
      await js(`document.querySelector('[data-action=gsHide]') && document.querySelector('[data-action=gsHide]').click()`); await wait(50);
      // a ✓ message gives a burst
      await fire('colour', { v: 'colourful' }); await wait(100);
      await js(`(() => { const ev = new CustomEvent('x'); })()`);
      await nav('settings'); await wait(500);
      await js(`document.querySelector('[data-action=sTab][data-t=app]').click()`); await wait(300);
      R.colourButtons = await js(`[...document.querySelectorAll('[data-action=colour]')].map(b => b.innerText + (b.classList.contains('on') ? '*' : ''))`);
      await js(`document.getElementById('remDays').value = '45'; document.getElementById('remDays').dispatchEvent(new Event('change'))`); await wait(150);
      R.burst = await js(`document.querySelectorAll('.burst i').length`);
      await wait(600);
      R.remDays = await js(`window.keep.getData().then(d => d.data.settings.reminderDays)`);
      fs.writeFileSync(path.join(OUT, 'settings.png'), (await win.webContents.capturePage()).toPNG());
      await js(`[...document.querySelectorAll('[data-action=colour]')].find(b => b.dataset.v === 'calm').click()`); await wait(300);
      R.calm = await js(`[document.body.classList.contains('colourful'), localStorage.getItem('colour')]`);
      await nav('docs'); await wait(800);
      fs.writeFileSync(path.join(OUT, 'docs-calm.png'), (await win.webContents.capturePage()).toPNG());
      await js(`[...document.querySelectorAll('[data-action=colour]')].length`);
      await fire('colour', { v: 'colourful' }); await wait(300);
      await nav('budget'); await wait(900);
      fs.writeFileSync(path.join(OUT, 'money.png'), (await win.webContents.capturePage()).toPNG());
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
