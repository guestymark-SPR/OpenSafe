'use strict';
// 2.45 through the window: Projects (new project, mind map, pros and cons, steps, budget, links, reminders) and the
// Plan tab on a case, with a stand-in for Ollama so the secretary's suggestions can be ticked and added.
// Run: xvfb-run -a npx electron --no-sandbox test/projects-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow, dialog, shell } = require('electron');
let saveN = 0;
dialog.showSaveDialog = async () => ({ canceled: false, filePath: path.join(OUT, `plan-${++saveN}.pdf`) });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(__dirname, '..', 'src', 'renderer', 'icon.png')] });
shell.openPath = async () => '';
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/projects';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osproj-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
let boatId, letterId;
{
  const s = new Store(dir); s.load();
  boatId = s.saveAsset({ name: 'Moody 37', category: 'Other', location: 'Boat' }).id;
  const e = s.saveLibraryEntry({ kind: 'document', title: 'Survey report', from: 'Marine surveyor', docDate: '2026-11-01', caseName: 'CMS recalculation' });
  letterId = e.id;
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' };
  s.budget(); s.data.budget.transactions.push({ id: 'txA', key: 'a', importId: 'x', account: 'Starling', date: '2026-11-20', amount: -4599, description: 'CHANDLERY LTD', type: '', bankCategory: '', categoryId: '', billId: '', caseName: '', note: '' });
  s.save();
}
let asked = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 4900000000 }] }));
    if (req.url === '/api/chat') {
      const body = JSON.parse(b); const u = body.messages[1].content; asked.push({ sys: body.messages[0].content.slice(0, 120), u });
      const answer = /sub-topics to add under/.test(u) ? 'Here are some ideas:\n- Hull and osmosis\n- Rigging\n- Electrics\n- Safety kit'
        : /Break this into clear steps/.test(u) ? '1. Get a survey\n2. Book the lift-out\n3. Strip the antifouling'
        : /pros and cons of this option/.test(u) ? 'PRO: Keeps the original engine\nCON: Parts are hard to find\nCHECK: Ask a marine engineer for a quote'
        : /What looks missing/.test(u) ? '1. **Missing:** no step for insurance.\n2. Risks: osmosis could cost more.'
        : 'Next: get the survey.';
      for (const w of answer.match(/.{1,20}/gs)) { res.write(JSON.stringify({ message: { role: 'assistant', content: w }, done: false }) + '\n'); await new Promise(r => setTimeout(r, 10)); }
      return res.end(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true }) + '\n');
    }
    res.statusCode = 404; res.end('{}');
  });
});
srv.listen(11434, '127.0.0.1');
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (n) => { await wait(500); fs.writeFileSync(path.join(OUT, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const data = () => js(`window.keep.getData().then(d => d.data)`);
    const modalUp = async () => { for (let i = 0; i < 50; i++) { if (await js(`!document.getElementById('modal').classList.contains('hidden')`)) return true; await wait(200); } return false; };
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      // the Projects page, from the Home section
      await js(`document.querySelector('[data-hub=home]').click()`); await wait(400);
      R.homePages = await js(`[...document.querySelectorAll('#nav .subnav button')].map(b => b.innerText.trim()).filter(Boolean)`);
      await js(`document.querySelector('#nav .subnav [data-nav=projects]').click()`); await wait(500);
      R.emptyLead = await js(`(document.querySelector('.lead') || {}).innerText || ''`);
      await shot('p1-empty');
      // new project
      await fire('projNew'); await wait(400);
      await js(`(() => { const f = document.getElementById('projForm'); f.elements.name.value = 'Boat restoration'; f.elements.kind.value = 'Boat'; f.elements.aim.value = 'Safe to live aboard by June'; f.requestSubmit(); })()`); await wait(1000);
      R.projH1 = await js(`document.querySelector('#view h1').innerText`);
      R.mapNodes = await js(`document.querySelectorAll('.mmnode').length`);
      // pick the middle, add two branches
      await js(`document.querySelector('.mmnode.d0').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 10, clientY: 10, pointerId: 1 }))`);
      await js(`document.getElementById('mm').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }))`); await wait(300);
      R.selected = await js(`(document.querySelector('.mmsel') || {}).innerText`);
      await fire('planNodeAdd'); await wait(300);
      await js(`(() => { const f = document.getElementById('mmForm'); f.elements.t.value = 'Hull\\nEngine'; f.requestSubmit(); })()`); await wait(900);
      R.mapNodes2 = await js(`[...document.querySelectorAll('.mmnode')].map(n => n.innerText.trim())`);
      // drag "Engine" somewhere else
      const before = await js(`(n => [n.style.left, n.style.top])([...document.querySelectorAll('.mmnode')].find(n => n.innerText.trim() === 'Engine'))`);
      await js(`(n => { n.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 100, clientY: 100, pointerId: 2 })); const mm = document.getElementById('mm'); mm.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 180, clientY: 160, pointerId: 2 })); mm.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 2 })); })([...document.querySelectorAll('.mmnode')].find(n => n.innerText.trim() === 'Engine'))`);
      await wait(1200);
      const d1 = await data(); const pr = d1.projects[0];
      R.dragSaved = pr.plan.map.nodes.find(n => n.text === 'Engine');
      R.dragBefore = before;
      // the secretary suggests ideas under Hull
      const hullId = pr.plan.map.nodes.find(n => n.text === 'Hull').id;
      await js(`(n => { n.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: 5, clientY: 5, pointerId: 3 })); document.getElementById('mm').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 3 })); })(document.querySelector('.mmnode[data-node="${hullId}"]'))`); await wait(300);
      await fire('planAiIdeas'); await modalUp(); await wait(300);
      R.ideasModal = await js(`[...document.querySelectorAll('#sugForm label')].map(l => l.innerText.trim())`);
      await shot('p2-ideas');
      await js(`(() => { const f = document.getElementById('sugForm'); f.querySelectorAll('input')[3].checked = false; f.requestSubmit(); })()`); await wait(900);
      R.mapNodes3 = await js(`document.querySelectorAll('.mmnode').length`);
      R.ideasPrompt = asked[asked.length - 1].u.slice(-300);
      R.planRules = asked[asked.length - 1].sys;
      await shot('p3-map');
      // steps: add one by hand with a date and a cost; the secretary breaks one into steps
      await fire('planTab', { v: 'tasks' }); await wait(400);
      await js(`(() => { const f = document.getElementById('taskAdd'); f.elements.text.value = 'Order antifoul'; f.elements.due.value = '2026-12-03'; f.elements.cost.value = '£185.50'; f.elements.who.value = 'Me'; f.requestSubmit(); })()`); await wait(900);
      await fire('planAiSteps', { goal: 'Antifoul the hull', node: hullId }); await modalUp(); await wait(300);
      await js(`document.getElementById('sugForm').requestSubmit()`); await wait(1000);
      R.steps = await js(`[...document.querySelectorAll('.taskrow .tt')].map(i => i.value)`);
      R.stepPills = await js(`[...document.querySelectorAll('.taskrow .pill')].map(i => i.innerText)`);
      // tick the one with a cost
      await js(`(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })([...document.querySelectorAll('.taskrow')].find(r => r.querySelector('.tt').value === 'Order antifoul').querySelector('input[type=checkbox]'))`); await wait(900);
      R.stats = await js(`document.querySelector('.planstats').innerText.replace(/\\s+/g, ' ')`);
      await shot('p4-steps');
      // budget
      await fire('planTab', { v: 'money' }); await wait(400);
      await js(`(i => { i.value = '1000'; i.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('[data-pe=budget]'))`); await wait(900);
      await js(`(() => { const f = document.getElementById('spendAdd'); f.elements.text.value = 'Sandpaper'; f.elements.amount.value = '20'; f.requestSubmit(); })()`); await wait(900);
      await js(`(t => { t.value = 'Yard phone: 01234 567890'; t.dispatchEvent(new Event('input', { bubbles: true })); })(document.querySelector('[data-pe=notes]'))`); await wait(1200);
      R.money = await js(`document.querySelector('.planmoney').innerText.replace(/\\s+/g, ' ')`);
      await shot('p5-money');
      // pros and cons
      await fire('planTab', { v: 'choices' }); await wait(300);
      await fire('planChoiceNew'); await wait(300);
      await js(`(() => { const f = document.getElementById('chForm'); f.elements.q.value = 'Engine: rebuild or replace?'; f.elements.o.value = 'Rebuild\\nReplace'; f.requestSubmit(); })()`); await wait(900);
      await js(`(i => { i.value = 'Cheaper'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })(document.querySelector('[data-pe=padd][data-side=pro]'))`); await wait(900);
      const c0 = (await data()).projects[0].plan.choices[0];
      await fire('planAiPros', { c: c0.id, o: c0.options[1].id }); await modalUp(); await wait(300);
      R.prosModal = await js(`document.getElementById('sugForm').innerText.replace(/\\s+/g, ' ')`);
      await js(`(() => { const f = document.getElementById('sugForm'); f.querySelector('input[name=check]').checked = true; f.requestSubmit(); })()`); await wait(1500);
      R.choice = await js(`[...document.querySelectorAll('.pcopt')].map(o => ({ name: o.querySelector('[data-pe=oname]').value, score: o.querySelector('.pcscore').innerText, best: o.classList.contains('best'), pts: o.querySelectorAll('li').length }))`);
      await shot('p6-proscons');
      // links: tick the boat
      await fire('projLinkItems'); await wait(400);
      await js(`(() => { const c = document.querySelector('#plList input[type=checkbox]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); document.getElementById('plForm').requestSubmit(); })()`); await wait(900);
      R.chips = await js(`[...document.querySelectorAll('.projlinks .chip')].map(c => c.innerText.trim())`);
      await fire('planTab', { v: 'tasks' }); await wait(300);
      await js(`(() => { const f = document.getElementById('taskAdd'); f.elements.text.value = 'Book the yard'; f.elements.due.value = '2026-12-02'; f.requestSubmit(); })()`); await wait(900);
      // secretary window: what am I missing?
      await fire('planAiWin', { kind: 'planReview' }); await wait(300);
      let w = null; for (let i = 0; i < 50 && !w; i++) { const x = BrowserWindow.getAllWindows().filter(y => y !== win && !y.isDestroyed()).pop(); if (x && await x.webContents.executeJavaScript(`document.getElementById('status').classList.contains('hidden')`).catch(() => false)) w = x; else await wait(200); }
      R.review = w ? await w.webContents.executeJavaScript(`document.getElementById('out').innerText`) : 'no window';
      R.reviewPrompt = asked[asked.length - 1].u.slice(0, 900);
      if (w) w.close();
      // Ask the secretary: one box; it finds the project and item, and its [numbers] open them
      await fire('libAsk', {}); await wait(400);
      R.askTitle = await js(`document.querySelector('#askForm h2').innerText`);
      R.askLookIn = await js(`document.querySelector('#askForm select').options[0].text`);
      await js(`(() => { const f = document.getElementById('askForm'); f.elements.q.value = 'how much is left in the Moody budget'; f.requestSubmit(); })()`); await wait(400);
      w = null; for (let i = 0; i < 50 && !w; i++) { const x = BrowserWindow.getAllWindows().filter(y => y !== win && !y.isDestroyed()).pop(); if (x && await x.webContents.executeJavaScript(`document.getElementById('status').classList.contains('hidden')`).catch(() => false)) w = x; else await wait(200); }
      R.askSources = w ? await w.webContents.executeJavaScript(`document.getElementById('src').innerText.replace(/\\s+/g, ' ')`) : 'no window';
      R.askPrompt = asked[asked.length - 1].u.slice(0, 500);
      if (w) { await w.webContents.executeJavaScript(`[...document.querySelectorAll('#src a')].find(a => a.dataset.open.startsWith('item:')).click()`); await wait(700); R.askOpenedItem = await js(`document.querySelector('#view h1').innerText`); w.close(); }
      await fire('projOpen', { id: pr.id }); await wait(400);
      // photos
      await fire('planTab', { v: 'photos' }); await wait(300);
      await fire('projPhotos'); await wait(1500);
      R.photos = await js(`document.querySelectorAll('.pphoto img').length`);
      await js(`(i => { i.value = 'Hull before'; i.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('[data-pf=caption]'))`); await wait(600);
      await js(`(sel => { sel.value = [...sel.options].find(o => o.text === 'Part: Hull').value; sel.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('[data-pf=about]'))`); await wait(800);
      R.photoSaved = (await data()).projects[0].files.map(f => ({ caption: f.caption, about: f.about.slice(0, 2) }));
      R.imgLoaded = await js(`(i => i.complete && i.naturalWidth > 0)(document.querySelector('.pphoto img'))`);
      await shot('p9-photos');
      await fire('planTab', { v: 'map' }); await wait(300);
      R.mapPhotoCount = await js(`[...document.querySelectorAll('.mmnode')].find(n => n.innerText.startsWith('Hull')).innerText.replace(/\\s+/g, ' ')`);
      // a payment from Money counts as Spent
      await js(`(b => { b.dataset.action = 'bTab'; b.dataset.t = 'tx'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(700);
      await js(`(c => { if (c && !c.checked) c.click(); })(document.getElementById('bAll'))`); await wait(500);
      await js(`(c => { c.click(); })(document.querySelector('[data-bpick]'))`); await wait(400);
      R.projBtn = await js(`!!document.querySelector('[data-action=bSelProject]')`);
      await fire('bSelProject'); await wait(400);
      await js(`document.getElementById('txProjForm').requestSubmit()`); await wait(900);
      R.txPill = await js(`[...document.querySelectorAll('[data-action=projOpen]')].map(x => x.innerText.trim())`);
      await fire('projOpen', { id: pr.id }); await wait(500);
      await fire('planTab', { v: 'money' }); await wait(400);
      R.moneyWithBank = await js(`document.querySelector('.planmoney').innerText.replace(/\\s+/g, ' ')`);
      R.fromMoney = await js(`[...document.querySelectorAll('.rowi')].map(r => r.innerText.replace(/\\s+/g, ' ')).filter(t => /CHANDLERY/.test(t))`);
      // PDF
      await fire('planPdf'); await wait(4500);
      R.pdf = fs.existsSync(path.join(OUT, 'plan-1.pdf')) ? fs.statSync(path.join(OUT, 'plan-1.pdf')).size : 0;
      // reminders
      await js(`document.querySelector('[data-hub=home]').click()`); await wait(300);
      await js(`document.querySelector('#nav .subnav [data-nav=reminders]').click()`); await wait(500);
      R.reminders = await js(`[...document.querySelectorAll('[data-action=projOpen], [data-action=planCaseOpen]')].map(r => r.innerText.replace(/\\s+/g, ' ').slice(0, 90))`);
      // the projects list
      await js(`document.querySelector('#nav .subnav [data-nav=projects]').click()`); await wait(400);
      R.card = await js(`document.querySelector('.projcard').innerText.replace(/\\s+/g, ' ')`);
      await shot('p7-list');
      // a case's Plan tab
      await fire('libCaseOpen', { case: 'CMS recalculation' }); await wait(800);
      await fire('caseTab', { v: 'plan' }); await wait(500);
      R.caseTabs = await js(`[...document.querySelectorAll('.casetabs button')].map(b => b.innerText.trim())`);
      R.caseMap = await js(`[...document.querySelectorAll('.mmnode')].map(n => n.innerText.trim())`);
      await fire('planTab', { v: 'tasks' }); await wait(300);
      await js(`(() => { const f = document.getElementById('taskAdd'); f.elements.text.value = 'Ring CMS about the pension'; f.elements.due.value = '2026-12-01'; f.requestSubmit(); })()`); await wait(900);
      R.caseSaved = (await data()).caseList.find(c => c.name === 'CMS recalculation').plan.tasks.map(t => t.text);
      await shot('p8-caseplan');
      R.remCase = await js(`window.keep.getData().then(d => d.reminders.filter(r => r.casePlan).map(r => r.assetName))`);
      // delete the project and undo
      await fire('projOpen', { id: pr.id }); await wait(500);
      await js(`window.confirm = () => true; true`);
      await fire('projDelete'); await wait(900);
      R.afterDelete = (await data()).projects.length;
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
