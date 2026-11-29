'use strict';
// OpenSafe Capture 2.43: sort, filter and totals in the inventory; Edit details (applied on the PC); Share and
// It's been stolen; Can take it back until; Wish list; Where I parked; the send reminder.
// Run: xvfb-run -a npx electron --no-sandbox test/phone9-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow, session } = require('electron');
const pv = require('../src/phoneview');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/p9';
fs.mkdirSync(OUT, { recursive: true });
const MOBILE = path.join(__dirname, '..', 'mobile');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(MOBILE, path.normalize(p));
  if (!f.startsWith(MOBILE) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

const pc = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'osp9-'))); pc.load();
const bike = pc.saveAsset({ name: 'Harley Low Rider S', category: 'Vehicles', location: 'Home / Garage', brand: 'Harley-Davidson', serial: 'HD123', currentValue: 19000, details: { kind: 'vehicle', reg: 'AB25 CDE', mileage: '4800' } });
pc.saveAsset({ name: 'Lenovo Legion 5', category: 'Electronics', location: 'Home / Office', purchasePrice: 1300 });
pc.saveAsset({ name: 'TentBox Lite XL', category: 'Outdoor', location: 'Car', purchasePrice: 1800 });
pc.save();
const fileText = pv.encryptView(pv.buildView(pc, {}), 'phone pass 1');

app.whenReady().then(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const win = new BrowserWindow({ width: 412, height: 915, show: true, webPreferences: { sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (ev) => { if (ev.level === 'error' || ev.level === 3) errors.push(ev.message); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  let downloaded = null;
  session.defaultSession.on('will-download', (_e, item) => { const p = path.join(OUT, 'export.opensafe'); item.setSavePath(p); item.once('done', () => { downloaded = p; }); });
  const R = {};
  try {
    await win.loadURL(base); await wait(800);
    await js(`document.querySelector('#tabs [data-tab=inv]').click()`); await wait(300);
    await js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(fileText)}], 'inv.opensafe-view')); const i = document.getElementById('invFile'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await wait(500);
    await js(`document.getElementById('invUnlock').pass.value = 'phone pass 1'; document.getElementById('invUnlock').requestSubmit()`); await wait(2000);
    const names = () => js(`[...document.querySelectorAll('#invList [data-inv] .n')].map(n => n.textContent)`);
    R.byName = await names();
    await js(`(s => { s.value = 'value'; s.dispatchEvent(new Event('change')); })(document.getElementById('invSort'))`); await wait(200);
    R.byValue = await names();
    await js(`(s => { s.value = 'Home'; s.dispatchEvent(new Event('change')); })(document.getElementById('invPlace'))`); await wait(200);
    R.home = await names(); R.meta = await js(`document.getElementById('invMeta').textContent`);
    await shot('q1-sorted');
    // Edit details
    await js(`(s => { s.value = ''; s.dispatchEvent(new Event('change')); })(document.getElementById('invPlace'))`); await wait(200);
    await js(`document.querySelector('[data-inv="${bike.id}"]').click()`); await wait(400);
    R.detailButtons = await js(`[...document.querySelectorAll('#sheetBody button')].map(b => b.innerText.trim()).filter(Boolean)`);
    await js(`document.querySelector('#sheetBody [data-act=itemActions]').click()`); await wait(300);
    await js(`document.querySelector('#sheetBody [data-kind=edit]').click()`); await wait(300);
    await js(`(() => { const f = document.getElementById('actForm').elements; f.serial.value = 'HD123-NEW'; f.mileage.value = '5200'; f.returnUntil.value = ''; })()`);
    await shot('q2-edit');
    await js(`document.getElementById('actForm').requestSubmit()`); await wait(500);
    // stolen
    await js(`document.querySelector('[data-inv="${bike.id}"]').click()`); await wait(400);
    await js(`document.querySelector('#sheetBody [data-act=stolen]').click()`); await wait(300);
    R.stolen = await js(`document.getElementById('sheetBody').innerText.replace(/\\s+/g, ' ').slice(0, 160)`);
    await js(`navigator.clipboard.writeText = async (t) => { window.__copied = t; }; 1`);
    await js(`Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); 1`);
    await js(`document.querySelector('#sheetBody [data-act=shareStolen]').click()`); await wait(400);
    R.stolenText = await js(`window.__copied || ''`);
    await shot('q3-stolen');
    await js(`document.querySelector('#sheet [data-act=closeSheet]').click()`); await wait(200);
    // wish list
    await js(`document.querySelector('#tabs [data-tab=home]').click()`); await wait(300);
    await js(`document.querySelector('[data-act=wish]').click()`); await wait(300);
    await js(`(() => { const f = document.getElementById('wishForm'); f.elements.name.value = 'Heated grips'; f.elements.price.value = '129.99'; f.elements.where.value = 'Halfords'; f.requestSubmit(); })()`); await wait(400);
    R.wish = await js(`document.getElementById('sheetBody').innerText.replace(/\\s+/g, ' ')`);
    await shot('q4-wish');
    await js(`document.querySelector('[data-act=wishBought]').click()`); await wait(500);
    R.bought = await js(`(() => { const f = document.getElementById('form').elements; return [f.name.value, f.purchasePrice.value, f.supplier.value]; })()`);
    await js(`(() => { const f = document.getElementById('form'); f.elements.returnUntil.value = '2026-12-20'; })()`);
    await js(`document.getElementById('saveBtn').click()`); await wait(800);
    // parking (no location in the test window)
    await js(`document.querySelector('#tabs [data-tab=home]').click()`); await wait(300);
    await js(`document.querySelector('[data-act=parked]').click()`); await wait(300);
    await js(`navigator.geolocation.getCurrentPosition = (ok) => ok({ coords: { latitude: 52.4682, longitude: -1.7546, accuracy: 12 } }); 1`);
    await js(`(() => { const f = document.getElementById('parkForm'); f.elements.note.value = 'Level 3, bay 42'; f.requestSubmit(); })()`); await wait(800);
    R.parked = await js(`document.getElementById('sheetBody').innerText.replace(/\\s+/g, ' ')`);
    R.mapLink = await js(`(document.querySelector('#sheetBody a[href*="google.com/maps"]') || {}).href || ''`);
    await shot('q5-parked');
    await js(`document.querySelector('#sheet [data-act=closeSheet]').click()`); await wait(200);
    // the send reminder: pretend the change was made 3 days ago
    await js(`(async () => { const r = indexedDB.open('opensafe-capture'); await new Promise(x => r.onsuccess = x); })(); 1`);
    // send and import on the PC
    await js(`document.querySelector('#tabs [data-tab=send]').click()`); await wait(400);
    await js(`document.getElementById('exportBtn').click()`); await wait(1200);
    await js(`document.querySelector('[data-act=download]').click()`);
    for (let i = 0; i < 60 && !downloaded; i++) await wait(100);
    await wait(400);
    const res = pc.importCapture(JSON.parse(fs.readFileSync(downloaded, 'utf8')));
    const b = pc.getAsset(bike.id);
    R.pcBike = [b.serial, b.details.mileage];
    R.pcNew = pc.data.assets.filter(a => a.name === 'Heated grips').map(a => [a.purchasePrice, a.supplier, a.returnUntil]);
    R.pcReminder = pc.reminders(new Date(2026, 11, 10), 30).filter(r => /return/i.test(r.kind)).map(r => r.kind + ' ' + r.date);
    R.importChanges = res.changeLines || res.changes;
    R.errors = errors.filter(e => !/favicon|DevTools|inline style/.test(e));
  } catch (e) { R.fatal = e.stack; }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
  server.close(); app.exit(0);
});
