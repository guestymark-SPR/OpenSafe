'use strict';
// OpenSafe Capture: Contacts from the PC (tap to phone, then "Log your call?" when you come back) and Log a call,
// sent to the PC and imported as a Phone call in its case.
// Run: xvfb-run -a npx electron --no-sandbox test/phone8-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow, session } = require('electron');
const pv = require('../src/phoneview');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/p8';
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
const pc = new Store(fs.mkdtempSync(path.join(os.tmpdir(), 'osp8-'))); pc.load();
pc.saveLibraryEntry({ kind: 'document', title: 'Decision', from: 'Child Maintenance Service', caseName: 'CMS recalculation', docDate: '2026-10-14' });
pc.saveContact({ name: 'Child Maintenance Service', phone: '0800 171 2345', myRef: '12345678', hours: 'Mon–Fri 8am–8pm' });
pc.save();
const fileText = pv.encryptView(pv.buildView(pc, {}), 'phone pass 1');

app.whenReady().then(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const win = new BrowserWindow({ width: 412, height: 915, show: true, webPreferences: { sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (ev) => { if (ev.level === 'error' || ev.level === 3) errors.push(ev.message); });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (ev) => ev.preventDefault()); // tel: links don't leave the page in the test
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  let downloaded = null;
  session.defaultSession.on('will-download', (_e, item) => { const p = path.join(OUT, 'export.opensafe'); item.setSavePath(p); item.once('done', () => { downloaded = p; }); });
  const R = {};
  try {
    await win.loadURL(base); await wait(800);
    await js(`document.querySelector('#tabs [data-tab=inv]').click()`); await wait(300);
    await js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(fileText)}], 'inv.opensafe-view')); const i = document.getElementById('invFile'); i.files = dt.files; i.dispatchEvent(new Event('change')); })()`);
    await wait(500);
    await js(`document.getElementById('invUnlock').pass.value = 'phone pass 1'; document.getElementById('invUnlock').requestSubmit()`); await wait(2000);
    R.contactsChip = await js(`!document.getElementById('contactsChip').classList.contains('hidden')`);
    await js(`document.getElementById('contactsChip').click()`); await wait(400);
    R.contacts = await js(`document.getElementById('sheetBody').innerText.replace(/\\s+/g, ' ').slice(0, 200)`);
    R.telHref = await js(`document.querySelector('#sheetBody a[data-dial]').getAttribute('href')`);
    await shot('k1-contacts');
    // tap the number, "come back" a few minutes later: the app offers to log the call
    await js(`document.querySelector('#sheetBody a[data-dial]').click()`); await wait(200);
    await js(`(() => { const x = JSON.parse(localStorage.getItem('dialled')); x.at -= 7 * 60000; localStorage.setItem('dialled', JSON.stringify(x)); Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); })()`); await wait(700);
    R.nudge = await js(`document.getElementById('callNudge').classList.contains('hidden') ? '' : document.getElementById('callNudgeText').textContent`);
    await js(`document.querySelector('[data-act=closeSheet]') && document.querySelector('#sheet [data-act=closeSheet]').click()`); await wait(200);
    await shot('k2-nudge');
    await js(`document.querySelector('[data-act=callFromNudge]').click()`); await wait(500);
    R.prefill = await js(`(() => { const f = document.getElementById('callForm').elements; return [f.from.value, f.phone.value, f.minutes.value]; })()`);
    await js(`(() => { const f = document.getElementById('callForm').elements; f.caseName.value = 'CMS recalculation'; f.person.value = 'Sarah'; f.ref.value = 'CR-991'; f.notes.value = 'Asked why my pension was not used'; f.promise.value = 'a decision within 10 working days'; })()`);
    await js(`document.querySelector('[data-act=callBy][data-d="14"]').click()`); await wait(100);
    R.promiseBy = await js(`document.getElementById('callForm').elements.promiseBy.value`);
    await shot('k3-call-form');
    await js(`document.getElementById('callForm').requestSubmit()`); await wait(800);
    // and one from the Scan tab, they phoned me
    await js(`document.querySelector('#tabs [data-tab=scan]').click()`); await wait(300);
    await js(`document.querySelector('[data-act=callNew]').click()`); await wait(400);
    await js(`document.querySelector('[data-act=callDir][data-v=in]').click()`); await wait(100);
    await js(`document.getElementById('callForm').requestSubmit()`); await wait(300);
    R.needWho = await js(`document.getElementById('callErr').textContent`);
    await js(`document.getElementById('callForm').elements.from.value = 'Veterans UK'; document.getElementById('callForm').requestSubmit()`); await wait(800);
    await js(`document.querySelector('#tabs [data-tab=home]').click()`); await wait(400);
    R.list = await js(`document.getElementById('callList').innerText.replace(/\\s+/g, ' ')`);
    await js(`document.querySelector('#tabs [data-tab=send]').click()`); await wait(400);
    R.sendCount = await js(`document.getElementById('pendingCount').textContent`);
    await js(`document.getElementById('exportBtn').click()`); await wait(1200);
    R.sendNote = await js(`document.getElementById('sheetBody').innerText.includes('Phone calls need OpenSafe 2.36')`);
    await js(`document.querySelector('[data-act=download]').click()`);
    for (let i = 0; i < 60 && !downloaded; i++) await wait(100);
    await wait(400);
    const exp = JSON.parse(fs.readFileSync(downloaded, 'utf8'));
    R.version = exp.version;
    const r = pc.importPhoneCalls(exp.calls);
    R.imported = r.added;
    R.pcCalls = pc.data.library.filter(e => e.call).map(e => [e.title, e.caseName, e.call.direction, e.call.minutes, e.actBy ? 'reminder' : '']);
    R.errors = errors.filter(e => !/favicon|DevTools|inline style/.test(e));
  } catch (e) { R.fatal = e.stack; }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
  server.close(); app.exit(0);
});
