'use strict';
// OpenSafe Capture 2.31 in a phone-sized window: Coming up on Home, vehicle boxes, "Same as last item",
// reading a receipt and a serial-number label on the phone (real Tesseract, offline files from mobile/ocr),
// a spending receipt, logging a service with an invoice, packing ticks going back, and the fingerprint lock
// (Chrome's virtual authenticator stands in for the fingerprint). The export is then imported into a PC store.
// Run: xvfb-run -a npx electron --no-sandbox test/phone6-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow, session } = require('electron');
const pv = require('../src/phoneview');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/p6';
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
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };

const pcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osp6-'));
const pc = new Store(pcDir); pc.load();
const bike = pc.saveAsset({ name: 'Harley Low Rider S', category: 'Vehicles', location: 'Garage', details: { kind: 'vehicle', reg: 'AB25 CDE', mileage: '4000', motDue: addDays(9) } });
const tent = pc.saveAsset({ name: 'TentBox Lite XL', category: 'Camping & Outdoor', warrantyExpiry: addDays(3) });
const trip = pc.saveTrip({ name: 'Ardennes tour' });
pc.setTripItems(trip.id, [tent.id]);
pc.budget(); pc.save();
const fileText = pv.encryptView(pv.buildView(pc, {}), 'phone pass 1');
const receiptB64 = fs.readFileSync(path.join(__dirname, 'fixtures', 'receipt.jpg')).toString('base64');
const labelB64 = fs.readFileSync(path.join(__dirname, 'fixtures', 'label.png')).toString('base64');
// put a picture into a file input, as if chosen from the gallery
const pick = (sel, b64, name, type) => `(() => { const b = Uint8Array.from(atob(${JSON.stringify(b64)}), c => c.charCodeAt(0)); const dt = new DataTransfer(); dt.items.add(new File([b], ${JSON.stringify(name)}, { type: ${JSON.stringify(type)} })); const i = ${sel}; i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); })()`;

app.whenReady().then(async () => {
  await new Promise(r => server.listen(0, 'localhost', r));
  const base = `http://localhost:${server.address().port}/`; // localhost: a secure context with a valid WebAuthn RP ID
  const win = new BrowserWindow({ width: 412, height: 915, show: true, webPreferences: { sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (ev) => { if (ev.level === 'error' || ev.level === 3) errors.push(ev.message); });
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const sheetText = () => js(`document.getElementById('sheetBody').innerText`);
  const until = async (code, ms = 90000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await js(code)) return true; await wait(300); } return false; };
  let downloaded = null;
  session.defaultSession.on('will-download', (_e, item) => { const p = path.join(OUT, 'export.opensafe'); item.setSavePath(p); item.once('done', () => { downloaded = p; }); });
  const R = {};
  try {
    await win.loadURL(base); await wait(800);
    // load the inventory from the PC
    await js(`document.querySelector('#tabs [data-tab=inv]').click()`); await wait(300);
    await js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(fileText)}], 'inv.opensafe-view')); const i = document.getElementById('invFile'); i.files = dt.files; i.dispatchEvent(new Event('change')); })()`);
    await wait(500);
    await js(`document.getElementById('invUnlock').pass.value = 'phone pass 1'; document.getElementById('invUnlock').requestSubmit()`); await wait(2000);

    // 4. Coming up on Home
    await js(`document.querySelector('#tabs [data-tab=home]').click()`); await wait(500);
    R.coming = await js(`document.getElementById('coming').classList.contains('hidden') ? 'hidden' : document.getElementById('comingList').innerText.replace(/\\n+/g, ' | ')`);
    await shot('p1-home-coming');
    await js(`document.querySelector('[data-act=comingAll]').click()`); await wait(400);
    R.comingAll = (await sheetText()).split('\n').filter(Boolean).slice(0, 6).join(' | ');
    await js(`document.querySelector('[data-act=closeSheet]').click()`); await wait(300);

    // 3. a new item with vehicle boxes; 1. read its receipt; label read for the serial
    await js(`document.getElementById('fab').click()`); await wait(400);
    R.copyLastHiddenAtFirst = await js(`document.getElementById('copyLast').classList.contains('hidden')`);
    await js(`(() => { const f = document.getElementById('form'); f.name.value = 'Honda CB500X'; f.category.value = 'Vehicles'; f.category.dispatchEvent(new Event('change')); f.location.value = 'Garage'; })()`); await wait(200);
    R.autoVehicle = await js(`document.getElementById('detKind').value + '|' + document.getElementById('detVehicle').classList.contains('hidden')`);
    await js(`(() => { const f = document.getElementById('form'); f.d_reg.value = 'CD21 XYZ'; f.d_mileage.value = '12000'; f.d_motDue.value = '${addDays(200)}'; })()`);
    await js(pick(`document.getElementById('receipt')`, receiptB64, 'receipt.jpg', 'image/jpeg')); await wait(800);
    R.readBtn = await js(`!document.getElementById('readReceiptBtn').classList.contains('hidden')`);
    await js(`document.getElementById('readReceiptBtn').click()`);
    const read = await until(`/Filled in|Couldn't|Read:|reader/.test(document.getElementById('receiptMsg').textContent)`, 120000);
    R.receiptRead = [read, await js(`document.getElementById('receiptMsg').textContent`), await js(`['supplier','purchaseDate','purchasePrice'].map(k => document.getElementById('form')[k].value).join(' | ')`)];
    await js(pick(`document.getElementById('gallery')`, labelB64, 'label.png', 'image/png')); await wait(800);
    await js(`document.getElementById('readLabelBtn').click()`);
    await until(`/Filled in|Couldn't|Read |reader/.test(document.getElementById('labelMsg').textContent)`, 60000);
    R.labelRead = [await js(`document.getElementById('labelMsg').textContent`), await js(`document.getElementById('form').serial.value + ' | ' + document.getElementById('form').model.value`)];
    await shot('p2-form-vehicle');
    await js(`document.getElementById('saveBtn').click()`); await wait(800);
    // 6. same as last item
    await js(`document.getElementById('fab').click()`); await wait(400);
    R.copyLast = await js(`document.getElementById('copyLast').classList.contains('hidden') ? 'hidden' : document.getElementById('copyLastText').textContent`);
    await js(`document.getElementById('copyLast').click()`); await wait(300);
    R.copied = await js(`['category','location','supplier','purchaseDate'].map(k => document.getElementById('form')[k].value).join(' | ')`);
    await js(`document.getElementById('form').name.value = 'Spare Honda key'; document.getElementById('saveBtn').click()`); await wait(800);

    // 5. a spending receipt, read on the phone, paid in cash
    await js(`document.querySelector('.quick [data-act=spend]').click()`); await wait(400);
    await js(pick(`document.querySelector('#spendForm input[data-spendpic]')`, receiptB64, 'IMG_2001.jpg', 'image/jpeg'));
    await until(`(() => { const m = document.getElementById('spendMsg'); return m && /Read the|Couldn't/.test(m.textContent); })()`, 60000);
    R.spendRead = [await js(`document.getElementById('spendMsg').textContent`), await js(`['shop','amount','date'].map(k => document.getElementById('spendForm')[k].value).join(' | ')`)];
    await js(`document.querySelector('[data-act=spendPaid][data-v=cash]').click()`); await wait(300);
    await js(`document.getElementById('spendForm').category.value = 'Car and bike'`);
    await shot('p3-spend');
    await js(`document.getElementById('spendForm').requestSubmit()`); await wait(800);
    R.spendList = await js(`document.getElementById('spendList').innerText.replace(/\\n+/g, ' | ')`);

    // 2. log a service on the Harley, from Scan → Log a service
    await js(`document.querySelector('#tabs [data-tab=scan]').click()`); await wait(300);
    await js(`document.querySelector('[data-act=servicePick]').click()`); await wait(400);
    R.servicePick = (await sheetText()).split('\n').filter(Boolean).slice(0, 5).join(' | ');
    await js(`[...document.querySelectorAll('#sheetBody [data-kind=service]')].find(l => l.innerText.includes('Harley')).click()`); await wait(400);
    await js(`(() => { const f = document.getElementById('actForm'); f.svcType.value = 'MOT'; f.svcMileage.value = '4,850'; f.svcCost.value = '54.85'; f.svcBy.value = 'Bike Stop'; })()`);
    await js(`document.querySelector('[data-act=svcNext][data-m="12"]').click()`); await wait(100);
    R.nextDue = await js(`document.getElementById('actForm').svcNext.value`);
    await js(pick(`document.querySelector('#actForm input[data-attach=doc]')`, receiptB64, 'invoice.jpg', 'image/jpeg')); await wait(900);
    await shot('p4-service');
    await js(`document.getElementById('actForm').requestSubmit()`); await wait(700);
    R.changes = await js(`document.getElementById('changeList') ? document.getElementById('changeList').innerText.replace(/\\n+/g, ' | ') : ''`);

    // 8. tick the tent as packed
    await js(`document.querySelector('#tabs [data-tab=inv]').click()`); await wait(400);
    await js(`document.getElementById('tripsChip').click()`); await wait(300);
    await js(`document.querySelector('[data-act=trip]').click()`); await wait(300);
    await js(`document.querySelector('[data-act=tripTick]').click()`); await wait(400);
    await js(`document.querySelector('[data-act=closeSheet], [data-act=trips]').click()`); await wait(200);
    await js(`document.querySelector('#tabs [data-tab=send]').click()`); await wait(500);
    R.sendCount = await js(`document.getElementById('pendingCount').textContent`);
    await shot('p5-send');
    await js(`document.getElementById('exportBtn').click()`); await wait(1500);
    R.sendSheet = (await sheetText()).split('\n').filter(Boolean).slice(0, 3).join(' | ');
    await js(`document.querySelector('[data-act=download]').click()`);
    for (let i = 0; i < 60 && !downloaded; i++) await wait(100);
    await wait(500);
    R.afterSend = await js(`document.getElementById('pendingCount').textContent + ' / ' + document.getElementById('pendingText').textContent`);

    // the PC imports it
    const exp = JSON.parse(fs.readFileSync(downloaded, 'utf8'));
    R.exportVersion = exp.version;
    const r = pc.importCapture(exp);
    const sp = pc.importPhoneSpending(exp.spending);
    const honda = pc.allAssets().find(a => a.name === 'Honda CB500X');
    R.pc = {
      added: r.added, services: r.services, ticks: r.ticks, spend: [sp.cash, sp.waiting],
      honda: honda && [honda.details.kind, honda.details.reg, honda.details.mileage, honda.supplier, honda.purchasePrice, honda.serial],
      harley: (() => { const a = pc.getAsset(bike.id); return [a.service.length, a.service[0] && a.service[0].type, a.details.mileage, a.details.motDue === R.nextDue, a.documents.length]; })(),
      packed: pc.data.trips[0].items[0].packed,
      cashTx: (() => { const t = pc.budget().transactions.find(x => x.account === 'Cash'); return t && [t.description, t.amount, !!t.receiptId]; })()
    };

    // 9. fingerprint lock, with Chrome's virtual authenticator
    const dbg = win.webContents.debugger; dbg.attach('1.3');
    await dbg.sendCommand('WebAuthn.enable', { enableUI: false });
    const { authenticatorId } = await dbg.sendCommand('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
    await js(`document.getElementById('menuBtn').click()`); await wait(200);
    await js(`document.getElementById('lockMenu').click()`); await wait(500);
    R.lockSheet = (await sheetText()).split('\n').filter(Boolean).slice(0, 2).join(' | ');
    await js(`document.querySelector('[data-act=lockOnNow]').click()`); await wait(1500);
    R.lockMenu = await js(`document.getElementById('lockMenu').textContent`);
    // reopen the app: it's locked, and unlocks with the (virtual) fingerprint
    await win.loadURL('about:blank'); await win.loadURL(base); await wait(400);
    R.lockedOnOpen = await js(`!document.getElementById('lockScreen').classList.contains('hidden')`);
    await shot('p6-locked');
    await until(`document.getElementById('lockScreen').classList.contains('hidden')`, 8000);
    R.unlockedAuto = await js(`document.getElementById('lockScreen').classList.contains('hidden')`);
    // a person who isn't verified can't get in
    await dbg.sendCommand('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
    await win.loadURL('about:blank'); await win.loadURL(base); await wait(2500);
    R.notVerified = [await js(`!document.getElementById('lockScreen').classList.contains('hidden')`), await js(`document.getElementById('lockErr').textContent`)];
    await dbg.sendCommand('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
    await js(`document.getElementById('unlockBtn').click()`); await wait(1500);
    R.unlockButton = await js(`document.getElementById('lockScreen').classList.contains('hidden')`);
    R.errors = errors.filter(e => !/favicon|DevTools/.test(e));
  } catch (e) { R.fatal = e.stack; }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
  server.close(); app.exit(0);
});
