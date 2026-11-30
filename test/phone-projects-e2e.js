'use strict';
// 2.47: projects in OpenSafe Capture (phone-sized window): see a project, tick a step, add a step and spending,
// Send, and the PC applies them once (sending the same file again adds nothing). Also the home-screen shortcuts.
// Run: xvfb-run -a npx electron --no-sandbox test/phone-projects-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow, session } = require('electron');
const pv = require('../src/phoneview');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/phoneproj';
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
const pcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ospp-'));
const pc = new Store(pcDir); pc.load();
pc.saveAsset({ name: 'Moody 37', category: 'Marine' });
const proj = pc.saveProject({ name: 'Boat restoration', kind: 'Boat', aim: 'Sail by June' });
let plan = pc.planOp({ project: proj.id }, 'addNodes', { texts: ['Hull', 'Engine'] });
plan = pc.planOp({ project: proj.id }, 'addTasks', { texts: ['Order antifoul', 'Book the lift-out'], node: plan.map.nodes[1].id });
plan.tasks[0].cost = 18550; plan.tasks[1].due = '2026-12-02'; plan.budget = 100000;
pc.savePlan({ project: proj.id }, plan);
const iso = (d) => d.toISOString().slice(0, 10), inDays = (n) => iso(new Date(Date.now() + n * 864e5));
const money = { at: inDays(0), latest: inDays(-2), safe: { left: 100000, payday: inDays(10), untilEnd: false, from: inDays(-2) }, due: [{ date: inDays(2), name: 'Rent', amount: 65000, kind: 'bill' }], limits: [{ name: 'Groceries', limit: 30000, spent: 12000, usual: 28000 }], tips: [{ title: 'Eating out and takeaways', text: 'About 5 times a month.', yearly: 36000 }], leftOut: [] };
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
    R.moneyCard = await js(`document.getElementById('moneyCard').classList.contains('hidden') ? 'hidden' : document.getElementById('moneyBody').innerText.replace(/\\s+/g, ' ')`);
    await js(`document.getElementById('moneyBody').click()`); await wait(400);
    R.moneySheet = (await sheetText()).split('\n').filter(Boolean).slice(0, 8);
    await shot('pp0-money');
    await js(`document.querySelector('[data-act=closeSheet]').click()`); await wait(200);
    await js(`document.querySelector('#tabs [data-tab=inv]').click()`); await wait(300);
    R.chip = await js(`!document.getElementById('projectsChip').classList.contains('hidden')`);
    await js(`document.getElementById('projectsChip').click()`); await wait(300);
    R.list = (await sheetText()).split('\n').filter(Boolean).slice(0, 3);
    await js(`document.querySelector('[data-act=project]').click()`); await wait(400);
    R.project = (await sheetText()).split('\n').filter(Boolean).slice(0, 8);
    await shot('pp1-project');
    // tick "Order antifoul" (it has a cost), add a step and spending
    await js(`[...document.querySelectorAll('[data-act=projTick]')].find(l => l.innerText.includes('Order antifoul')).click()`); await wait(500);
    await js(`(() => { const f = document.getElementById('projStepForm'); f.elements.text.value = 'Buy sandpaper'; f.requestSubmit(); })()`); await wait(500);
    await js(`(() => { const f = document.getElementById('projSpendForm'); f.elements.text.value = 'Sandpaper'; f.elements.amount.value = '12.40'; f.requestSubmit(); })()`); await wait(500);
    R.after = (await sheetText()).split('\n').filter(Boolean).slice(0, 12);
    await shot('pp2-after');
    await js(`document.querySelector('[data-act=projects]').click()`); await wait(200);
    await js(`document.querySelector('[data-act=closeSheet]').click()`); await wait(200);
    await js(`document.querySelector('#tabs [data-tab=send]').click()`); await wait(500);
    R.sendCount = await js(`document.getElementById('pendingCount').textContent`);
    await js(`document.getElementById('exportBtn').click()`); await wait(1500);
    await js(`document.querySelector('[data-act=download]').click()`);
    for (let i = 0; i < 60 && !downloaded; i++) await wait(100);
    await wait(500);
    R.afterSend = await js(`document.getElementById('pendingCount').textContent + ' / ' + document.getElementById('pendingText').textContent`);
    const exp = JSON.parse(fs.readFileSync(downloaded, 'utf8'));
    R.exportVersion = exp.version;
    R.changes = (exp.projectChanges || []).map(x => x.kind);
    const r = pc.importCapture(exp);
    const p2 = pc.projects()[0];
    R.pc = { res: r.projects, tasks: p2.plan.tasks.map(t => `${t.done ? '[x]' : '[ ]'} ${t.text}`), spend: p2.plan.spend.map(s => `${s.text} ${s.amount}`) };
    pc.importCapture(exp); // the same file again
    R.again = { tasks: pc.projects()[0].plan.tasks.length, spend: pc.projects()[0].plan.spend.length };
    // a shortcut from the home screen: #do=callNew opens Log a call
    await win.loadURL(base + '#do=callNew'); await wait(2500);
    R.shortcut = await js(`!!document.getElementById('callForm')`);
    R.hashCleared = await js(`location.hash`);
    const man = JSON.parse(fs.readFileSync(path.join(MOBILE, 'manifest.webmanifest'), 'utf8'));
    R.shortcuts = man.shortcuts.map(s => s.url);
    R.errors = errors.filter(e => !/favicon|DevTools/.test(e));
  } catch (e) { R.fatal = e.stack; }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
  server.close(); app.exit(0);
});
