'use strict';
// OpenSafe Capture 2.34: bigger photos and the full-size viewer, Sell it, ticking several items and moving them,
// the torch while scanning (a stand-in camera that reports a torch), and two panes on a tablet-sized window.
// Run: xvfb-run -a npx electron --no-sandbox test/phone7-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow, session, nativeImage } = require('electron');
const pv = require('../src/phoneview');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/p7';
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

app.whenReady().then(async () => {
  // the PC: three items with photos, saved with bigger photos
  const pcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osp7-'));
  const pc = new Store(pcDir); pc.load();
  const photo = fs.readFileSync(path.join(__dirname, 'fixtures', 'receipt.jpg'));
  const cam = pc.saveAsset({ name: 'Camera', brand: 'Sony', model: 'A7 III', serial: 'SN-SECRET-1', notes: 'Private note', condition: 'Good', purchaseDate: '2023-04-02', location: 'Office', category: 'Electronics' });
  pc.addPhoto(cam.id, 'cam1.jpg', photo); pc.addPhoto(cam.id, 'cam2.jpg', photo);
  const drill = pc.saveAsset({ name: 'Drill', location: 'Garage', category: 'Tools' });
  const saw = pc.saveAsset({ name: 'Jigsaw', location: 'Garage', category: 'Tools' });
  pc.save();
  const makeThumb = (buf) => 'data:image/jpeg;base64,' + nativeImage.createFromBuffer(buf).resize({ width: 300 }).toJPEG(70).toString('base64');
  const makePhoto = (buf) => 'data:image/jpeg;base64,' + nativeImage.createFromBuffer(buf).toJPEG(70).toString('base64');
  const fileText = pv.encryptView(pv.buildView(pc, { makeThumb, makePhoto }), 'phone pass 1');

  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const win = new BrowserWindow({ width: 412, height: 915, show: true, webPreferences: { sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (ev) => { if (ev.level === 'error' || ev.level === 3) errors.push(ev.message); });
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const sheetText = () => js(`document.getElementById('sheetBody').innerText`);
  session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(true));
  const R = {};
  try {
    await win.loadURL(base); await wait(800);
    await js(`document.querySelector('#tabs [data-tab=inv]').click()`); await wait(300);
    await js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(fileText)}], 'inv.opensafe-view')); const i = document.getElementById('invFile'); i.files = dt.files; i.dispatchEvent(new Event('change')); })()`);
    await wait(500);
    await js(`document.getElementById('invUnlock').pass.value = 'phone pass 1'; document.getElementById('invUnlock').requestSubmit()`); await wait(2000);

    // 3. bigger photos: the item shows the first one with a count, and the viewer shows both
    await js(`document.querySelector('[data-inv="${cam.id}"]').click()`); await wait(500);
    R.photoCount = await js(`(document.querySelector('#sheetBody .photocount') || {}).innerText || ''`);
    R.strip = await js(`document.querySelectorAll('#sheetBody .photostrip img').length`);
    await shot('q1-item-photos');
    await js(`document.querySelector('#sheetBody .photobtn').click()`); await wait(500);
    R.viewer = [await js(`document.querySelectorAll('#sheetBody .readpages img').length`), (await sheetText()).split('\n').filter(Boolean).slice(0, 2).join(' | ')];
    R.viewerImgWidth = await js(`document.querySelector('#sheetBody .readpages img').naturalWidth`);
    await js(`document.querySelector('[data-act=invItemOpen]').click()`); await wait(400);

    // 8. Sell it
    await js(`document.querySelector('#sheetBody [data-act=sell]').click()`); await wait(400);
    R.sellTitle = await js(`document.getElementById('sellForm').title.value`);
    R.sellText = await js(`document.getElementById('sellForm').text.value`);
    R.sellPrivate = /SN-SECRET-1|Private note/.test(R.sellText);
    R.sellShareBtn = await js(`document.querySelector('[data-act=sellShare]').innerText`);
    await js(`document.getElementById('sellForm').price.value = '650'`);
    // stand-ins for the share sheet and the clipboard
    await js(`window.__shared = null; navigator.share = async (d) => { window.__shared = { title: d.title, text: d.text, files: (d.files || []).map(f => f.name + ':' + f.type) }; }; navigator.canShare = () => true; window.__clip = ''; navigator.clipboard.writeText = async (t) => { window.__clip = t; }; 1`);
    await js(`document.querySelector('[data-act=sellCopy][data-what=text]').click()`); await wait(300);
    R.copied = await js(`window.__clip`);
    await js(`document.querySelector('[data-act=sellShare]').click()`); await wait(800);
    R.shared = await js(`window.__shared`);
    await shot('q2-sell');
    await js(`document.querySelector('#sellForm [data-act=itemAction][data-kind=sold]').click()`); await wait(400);
    R.soldForm = (await sheetText()).split('\n').filter(Boolean).slice(0, 2).join(' | ');
    await js(`(document.querySelector('#sheet [data-act=closeSheet]') || document.querySelector('#sheet [data-act=cancel]') || { click() { document.getElementById('sheet').classList.add('hidden'); } }).click()`); await wait(300);

    // 5. tick two items and move them
    await js(`document.getElementById('selChip').click()`); await wait(300);
    R.selBar = await js(`!document.getElementById('selBar').classList.contains('hidden')`);
    await js(`document.querySelector('[data-inv="${drill.id}"]').click()`); await wait(100);
    await js(`document.querySelector('[data-inv="${saw.id}"]').click()`); await wait(100);
    R.selCount = await js(`document.getElementById('selCount').textContent`);
    R.sheetStayedShut = await js(`document.getElementById('sheet').classList.contains('hidden')`);
    await shot('q3-select');
    await js(`document.querySelector('[data-act=selMove]').click()`); await wait(300);
    await js(`document.getElementById('selMoveForm').place.value = 'Van / Toolbox'; document.getElementById('selMoveForm').requestSubmit()`); await wait(800);
    R.moved = await js(`document.querySelector('.toast') ? document.querySelector('.toast').innerText : ''`);
    R.selOff = await js(`document.getElementById('selBar').classList.contains('hidden')`);
    // the moves are checked on the tablet pane below ("Waiting to export")

    // 4. torch: a stand-in camera whose track says it has a torch
    await js(`(() => {
      window.__torch = [];
      navigator.mediaDevices.getUserMedia = async () => { const c = document.createElement('canvas'); c.width = 320; c.height = 240; c.getContext('2d').fillRect(0, 0, 320, 240); const s = c.captureStream(5); const t = s.getVideoTracks()[0]; t.getCapabilities = () => ({ torch: true }); t.applyConstraints = async (x) => { window.__torch.push(x.advanced[0].torch); }; return s; };
      window.BarcodeDetector = class { static async getSupportedFormats() { return ['qr_code', 'ean_13']; } async detect() { return []; } };
    })(); 1`);
    await js(`document.querySelector('#tabs [data-tab=scan]').click()`); await wait(300);
    await js(`document.querySelector('#scanTab [data-act=scanItem]').click()`); await wait(1200);
    R.torchShown = await js(`!document.querySelector('#scanner .torchbtn').classList.contains('hidden')`);
    await js(`document.querySelector('#scanner .torchbtn').click()`); await wait(300);
    R.torchOn = [await js(`window.__torch.slice()`), await js(`document.querySelector('#scanner .torchbtn').classList.contains('on')`)];
    await shot('q4-torch');
    await js(`document.querySelector('#scanner .torchbtn').click()`); await wait(300);
    R.torchOff = await js(`window.__torch.slice()`);
    await js(`document.getElementById('scanCloseBtn').click()`); await wait(300);
    R.torchHiddenAfter = await js(`document.querySelector('#scanner .torchbtn').classList.contains('hidden')`);

    // 11. a tablet-sized window: the item opens beside the list
    win.setSize(1180, 820); await wait(600);
    await js(`document.querySelector('#tabs [data-tab=inv]').click()`); await wait(400);
    await js(`document.querySelector('[data-inv="${cam.id}"]').click()`); await wait(500);
    R.pane = [await js(`!document.getElementById('invPane').classList.contains('hidden')`), await js(`document.getElementById('sheet').classList.contains('hidden')`), await js(`document.getElementById('invPane').innerText.split('\\n').filter(Boolean).slice(0, 3).join(' | ')`)];
    R.paneSideBySide = await js(`(() => { const l = document.getElementById('invList').getBoundingClientRect(), p = document.getElementById('invPane').getBoundingClientRect(); return p.left >= l.right - 1 && Math.abs(p.top - l.top) < 200; })()`);
    R.openHighlighted = await js(`document.querySelector('[data-inv="${cam.id}"]').classList.contains('open')`);
    await shot('q5-tablet');
    await js(`document.querySelector('[data-inv="${drill.id}"]').click()`); await wait(400);
    R.paneSwitched = await js(`document.getElementById('invPane').innerText.includes('Drill') && document.getElementById('invPane').innerText.includes('Waiting to export')`);
    await js(`document.querySelector('#invPane [data-act=closePane]').click()`); await wait(300);
    R.paneClosed = await js(`document.getElementById('invPane').classList.contains('hidden')`);
    // back to phone size: the item opens as a sheet again
    win.setSize(412, 915); await wait(600);
    await js(`document.querySelector('[data-inv="${cam.id}"]').click()`); await wait(400);
    R.phoneSheet = await js(`!document.getElementById('sheet').classList.contains('hidden') && document.getElementById('invPane').classList.contains('hidden')`);
    R.errors = errors.filter(e => !/favicon|DevTools|inline style/.test(e));
  } catch (e) { R.fatal = e.stack; }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
  server.close(); app.exit(0);
});
