'use strict';
// OpenSafe Capture's layout (2.0) in a phone-sized window: the bar along the bottom (Home, Scan, +, Items, Send),
// Home's tiles and quick buttons, the Scan and Send sections, the badge on Send, the form hiding the bar,
// line icons instead of emoji, and dark mode following the phone.
// Run: xvfb-run -a npx electron --no-sandbox test/phone-layout-e2e.js <outDir>
const fs = require('fs');
const path = require('path');
const http = require('http');
const { app, BrowserWindow, nativeTheme } = require('electron');

const OUT = process.argv[process.argv.length - 1].startsWith('/') ? process.argv[process.argv.length - 1] : '/tmp/okshots/phone-layout';
fs.mkdirSync(OUT, { recursive: true });
const MOBILE = path.join(__dirname, '..', 'mobile');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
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
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const R = {};
  const win = new BrowserWindow({ width: 412, height: 915, show: true, webPreferences: { sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (ev) => { if (ev.level === 'error' || ev.level === 3) errors.push(ev.message); });
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const visible = () => js(`['dash', 'home', 'scanTab', 'inv', 'send', 'form'].filter(id => !document.getElementById(id).classList.contains('hidden'))`);
  const tab = async (t) => { await js(`document.querySelector('#tabs [data-tab=${t}]').click()`); await wait(400); };
  try {
    await win.loadURL(`http://127.0.0.1:${server.address().port}/`); await wait(1000);
    R.bar = await js(`[...document.querySelectorAll('#tabs button')].map(b => b.dataset.tab || b.getAttribute('aria-label'))`);
    R.home = [await visible(), await js(`document.getElementById('title').textContent`), await js(`document.getElementById('hello').textContent`)];
    R.iconsDrawn = await js(`document.querySelectorAll('svg.ic').length`);
    R.emojiInBar = await js(`/[\\u{1F300}-\\u{1FAFF}]/u.test(document.getElementById('tabs').textContent + document.getElementById('dash').textContent + document.getElementById('scanTab').textContent)`);
    R.barColours = await js(`[...document.querySelectorAll('.quick .qi')].map(q => getComputedStyle(q).color)`);
    await shot('m1-home-empty');
    // + adds an item; the bar hides while the form is open
    await js(`document.getElementById('fab').click()`); await wait(400);
    R.form = [await visible(), await js(`getComputedStyle(document.getElementById('tabs')).display`)];
    await js(`(() => { const f = document.getElementById('form'); f.name.value = 'Makita drill'; f.category.value = 'Tools'; f.location.value = 'Garage'; document.getElementById('saveBtn').click(); })()`); await wait(900);
    R.afterSave = [await visible(), await js(`document.getElementById('dashSend').textContent`), await js(`document.getElementById('sendBadge').textContent + '|' + document.getElementById('sendBadge').classList.contains('hidden')`)];
    await shot('m2-home');
    await tab('scan'); R.scan = [await visible(), await js(`[...document.querySelectorAll('.scantile b')].map(b => b.textContent)`)];
    await shot('m3-scan');
    await tab('send'); R.send = [await visible(), await js(`document.getElementById('pendingCount').textContent`), await js(`document.getElementById('exportBtn').disabled`)];
    await shot('m4-send');
    await js(`document.getElementById('exportBtn').click()`); await wait(1200);
    R.sendSheet = await js(`document.querySelector('#sheetBody h2').textContent`);
    await js(`document.querySelector('[data-act=closeSheet]').click()`); await wait(300);
    await tab('inv'); R.inv = [await visible(), await js(`document.getElementById('title').textContent`)];
    await shot('m5-items');
    // a Home tile goes to its section
    await tab('home'); await js(`document.querySelector('[data-goto=send]').click()`); await wait(400);
    R.tileGoes = await js(`document.querySelector('#tabs button.on').dataset.tab`);
    // dark mode follows the phone
    nativeTheme.themeSource = 'dark'; await tab('home'); await wait(500);
    R.darkBg = await js(`getComputedStyle(document.body).backgroundColor`);
    await shot('m6-home-dark');
    await tab('scan'); await shot('m7-scan-dark');
    nativeTheme.themeSource = 'light';
    R.errors = errors;
  } catch (err) { console.error('E2E FAILED:', err); R.error = String(err); process.exitCode = 1; }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
  console.log(JSON.stringify(R, null, 2));
  server.close(); app.exit(process.exitCode || 0);
});
