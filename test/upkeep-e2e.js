'use strict';
// 2.42 through the window: Upkeep (jobs that come round again, Done…, spares), Fuel, Readings, a pet, and the faulty-goods letter.
// Run: xvfb-run -a npx electron --no-sandbox test/upkeep-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/upkeep';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osupe-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const d0 = new Date(); const ago = (n) => new Date(Date.UTC(d0.getFullYear(), d0.getMonth(), d0.getDate() - n)).toISOString().slice(0, 10);
const ids = {};
{
  const s = new Store(dir); s.load();
  ids.bike = s.saveAsset({ name: 'Harley Low Rider S', category: 'Vehicles', details: { kind: 'vehicle', mileage: '4800' } }).id;
  ids.dog = s.saveAsset({ name: 'Nala', category: 'Pets', details: { kind: 'pet', species: 'Dog' } }).id;
  ids.meter = s.saveAsset({ name: 'Electricity meter', details: { kind: 'meter', meterType: 'Electricity', unit: 'kWh' } }).id;
  ids.kettle = s.saveAsset({ name: 'Kettle', brand: 'Bosch', model: 'TWK3A', supplier: 'Argos', purchaseDate: ago(70), purchasePrice: 39.99 }).id;
  s.save();
}
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (n) => { await wait(600); fs.writeFileSync(path.join(OUT, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const openItem = async (id, tab) => { await js(`(b => { b.dataset.open = ${JSON.stringify(id)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('div'))`); await wait(700); if (tab) { await js(`document.querySelector('[data-tab=${tab}]').click()`); await wait(500); } };
    const fill = (form, vals) => js(`(() => { const f = document.getElementById(${JSON.stringify(form)}); for (const [k, v] of Object.entries(${JSON.stringify(vals)})) f.elements[k].value = v; f.requestSubmit(); })()`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await openItem(ids.bike, 'upkeep');
      R.tabs = await js(`[...document.querySelectorAll('[data-tab]')].map(b => b.innerText.trim())`);
      R.presets = await js(`[...document.querySelectorAll('[data-action=jobNew][data-preset]')].map(b => b.innerText.trim())`);
      await js(`document.querySelector('[data-action=jobNew][data-preset]').click()`); await wait(400);
      await fill('upForm', { next: '2027-03-01', nextMiles: '5000' }); await wait(900);
      R.jobs = await js(`[...document.querySelectorAll('#view table.list tbody tr')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())`);
      await js(`document.querySelector('[data-action=jobDone]').click()`); await wait(400);
      await fill('jdForm', { mileage: '5100', cost: '260', by: 'Dealer' }); await wait(900);
      R.afterDone = await js(`[...document.querySelectorAll('#view table.list tbody tr')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())[0]`);
      await fire('upNew', { list: 'spares' }); await wait(400); await fill('upForm', { name: 'Oil filter', partNo: 'HD-63731-99A', qty: '2', where: 'Garage' }); await wait(800);
      await shot('u1-upkeep');
      await js(`document.querySelector('[data-tab=fuel]').click()`); await wait(500);
      for (const [d, l, c, m, full] of [['2026-10-01', '17', '25.50', '5100', true], ['2026-10-20', '15', '22.50', '5400', true]]) { await fire('upNew', { list: 'fuel' }); await wait(300); await js(`(() => { const f = document.getElementById('upForm'); f.elements.date.value = '${d}'; f.elements.litres.value = '${l}'; f.elements.cost.value = '${c}'; f.elements.mileage.value = '${m}'; f.elements.full.checked = ${full}; f.requestSubmit(); })()`); await wait(800); }
      R.fuel = await js(`document.querySelector('#view .toolbar + div').innerText.replace(/\\s+/g, ' ')`);
      await shot('u2-fuel');
      await openItem(ids.meter, 'readings');
      for (const [d, v] of [['2026-10-01', '1000'], ['2026-10-31', '1300']]) { await fire('upNew', { list: 'readings' }); await wait(300); await fill('upForm', { date: d, value: v }); await wait(700); }
      R.readings = await js(`document.querySelector('#view .toolbar + div').innerText.replace(/\\s+/g, ' ')`);
      await openItem(ids.dog, 'upkeep');
      R.dogTabs = await js(`[...document.querySelectorAll('[data-tab]')].map(b => b.innerText.trim())`);
      R.dogPresets = await js(`[...document.querySelectorAll('[data-action=jobNew][data-preset]')].map(b => b.innerText.trim())`);
      await openItem(ids.kettle);
      await fire('faultyLetter'); await wait(1200);
      R.letter = await js(`(() => { const f = document.getElementById('letterForm'); return f ? { to: f.elements.toName.value, subject: f.elements.subject.value, body: f.elements.body.value } : null; })()`);
      await shot('u3-letter');
      R.reminders = await js(`window.keep.getData().then(d => d.reminders.filter(r => r.source === 'job').map(r => r.kind + ' ' + r.date))`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
