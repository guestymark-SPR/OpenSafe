'use strict';
// 2.57: the Calendar in OpenSafe Capture (phone-sized window): see a project, tick a step, add a step and spending,
// Send, and the PC applies them once (sending the same file again adds nothing). Also the home-screen shortcuts.
// Run: xvfb-run -a npx electron --no-sandbox test/phone-projects-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow, session } = require('electron');
const pv = require('../src/phoneview');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/phonecal';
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
const pcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ospc-'));
const pc = new Store(pcDir); pc.load();
const iso = (d) => d.toISOString().slice(0, 10), inDays = (n) => iso(new Date(Date.now() + n * 864e5));
pc.saveCase({ name: 'PIP claim' });
const pcAppt = pc.saveAppointment({ date: inDays(3), time: '10:00', endTime: '11:00', title: 'PIP assessment', where: 'Norcross', caseName: 'PIP claim', questions: 'How is mobility scored?' });
const gone = pc.saveAppointment({ date: inDays(5), title: 'Dentist' });
pc.saveAsset({ name: 'Car', category: 'Vehicles', warrantyExpiry: inDays(4) });
const money = { at: inDays(0), latest: inDays(-2), safe: { left: 100000, payday: inDays(10), untilEnd: false, from: inDays(-2) }, due: [{ date: inDays(2), name: 'Rent', amount: 65000, kind: 'bill' }], limits: [], tips: [] };
const fileText = pv.encryptView(pv.buildView(pc, { money }), 'phone pass 1');

app.whenReady().then(async () => {
  await new Promise(r => server.listen(0, 'localhost', r));
  const base = `http://localhost:${server.address().port}/`;
  const win = new BrowserWindow({ width: 412, height: 915, show: true, webPreferences: { sandbox: true } });
  const errors = [];
  win.webContents.on('console-message', (ev) => { if (ev.level === 'error' || ev.level === 3) errors.push(ev.message); });
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const sheetText = () => js(`document.getElementById('sheetBody').innerText`);
  let downloaded = null;
  session.defaultSession.on('will-download', (_e, item) => { const p = path.join(OUT, 'export.opensafe'); item.setSavePath(p); item.once('done', () => { downloaded = p; }); });
  const R = {};
  try {
    await win.loadURL(base); await wait(800);
    await js(`document.querySelector('#tabs [data-tab=inv]').click()`); await wait(300);
    await js(`(() => { const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(fileText)}], 'inv.opensafe-view')); const i = document.getElementById('invFile'); i.files = dt.files; i.dispatchEvent(new Event('change')); })()`);
    await wait(500);
    await js(`document.getElementById('invUnlock').pass.value = 'phone pass 1'; document.getElementById('invUnlock').requestSubmit()`); await wait(2000);
    await js(`document.querySelector('#tabs [data-tab=home]').click()`); await wait(400);
    R.quick = await js(`[...document.querySelectorAll('.quick button')].map(b => b.innerText.trim())`);
    await js(`document.querySelector('.quick [data-act=calendar]').click()`); await wait(600);
    R.dots = await js(`document.querySelectorAll('.calg .cd i b').length`);
    await js(`document.querySelector('.calg .cd[data-d="${inDays(3)}"]') ? document.querySelector('.calg .cd[data-d="${inDays(3)}"]').click() : document.querySelector('[data-act=calMove][data-n="1"]').click()`); await wait(400);
    if (!(await js(`!!document.querySelector('.calg .cd.sel[data-d="${inDays(3)}"]')`))) { await js(`document.querySelector('.calg .cd[data-d="${inDays(3)}"]').click()`); await wait(400); }
    R.day = (await sheetText()).split('\n').filter(Boolean).slice(0, 30).join(' | ');
    await shot('pc1-calendar');
    // change the PC's appointment: a new time
    await js(`document.querySelector('[data-act=apptEdit]').click()`); await wait(400);
    R.formQ = await js(`document.getElementById('apptForm').elements.questions.value`);
    R.mics = await js(`document.querySelectorAll('#sheetBody .micbtn').length`);
    await js(`(f => { f.elements.time.value = '14:00'; f.elements.endTime.value = '15:00'; f.requestSubmit(); })(document.getElementById('apptForm'))`); await wait(600);
    // add one
    await js(`document.querySelector('[data-act=apptNew]').click()`); await wait(400);
    await js(`(f => { f.elements.title.value = 'Tribunal'; f.elements.date.value = '${inDays(6)}'; f.elements.time.value = '09:30'; f.elements.endTime.value = '09:00'; f.requestSubmit(); })(document.getElementById('apptForm'))`); await wait(300);
    R.badTime = await js(`document.getElementById('apptErr').innerText`);
    await js(`(f => { f.elements.endTime.value = '12:00'; f.elements.where.value = 'Birmingham'; f.elements.caseName.value = 'PIP claim'; f.requestSubmit(); })(document.getElementById('apptForm'))`); await wait(600);
    // delete the dentist
    await js(`document.querySelector('.calg .cd[data-d="${inDays(5)}"]') && document.querySelector('.calg .cd[data-d="${inDays(5)}"]').click()`); await wait(400);
    await js(`window.confirm = () => true; true`);
    await js(`[...document.querySelectorAll('[data-act=apptEdit]')].find(l => l.innerText.includes('Dentist')).click()`); await wait(400);
    await js(`document.querySelector('[data-act=apptDel]').click()`); await wait(600);
    await js(`document.querySelector('[data-act=closeSheet]').click()`); await wait(200);
    await js(`document.querySelector('#tabs [data-tab=send]').click()`); await wait(500);
    R.sendCount = await js(`document.getElementById('pendingCount').textContent`);
    await js(`document.getElementById('exportBtn').click()`); await wait(1500);
    await js(`document.querySelector('[data-act=download]').click()`);
    for (let i = 0; i < 60 && !downloaded; i++) await wait(100);
    await wait(500);
    const exp = JSON.parse(fs.readFileSync(downloaded, 'utf8'));
    R.exportVersion = exp.version;
    R.sent = (exp.appointments || []).map(x => `${x.title || '-'}:${x.created ? 'new' : x.deleted ? 'del' : 'edit'}`);
    const r = pc.importCapture(exp);
    R.pc = { res: r.appointments, list: pc.data.appointments.map(a => `${a.date === inDays(3) ? 'd3' : a.date === inDays(6) ? 'd6' : a.date} ${a.time}-${a.endTime} ${a.title} ${a.where} ${a.caseName}`) };
    R.again = pc.importCapture(exp).appointments;
    // the mic button: present on the item form's notes too (where the browser has speech recognition)
    R.formMic = await js(`!!document.querySelector('#form .micbtn') + '/' + !!(window.SpeechRecognition || window.webkitSpeechRecognition)`);
    R.errors = errors.filter(e => !/favicon|DevTools/.test(e));
  } catch (e) { R.fatal = e.stack; }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
  server.close(); app.exit(0);
});
