'use strict';
// 2.78 through the window: Settings → Secretary → 5. Autopilot; the secretary (a stand-in for Ollama) reads a new
// letter and, on autopilot, sets its reminder, puts its appointment in the Calendar and files it in its case by itself;
// "What the secretary did" on Home and the Inbox; Undo one; Undo all of today's; Everything it's done.
// Run: xvfb-run -a npx electron --no-sandbox test/autopilot-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/autopilot';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osap-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const DL = day(14), AP = day(9);
const ids = {};
{
  const s = new Store(dir); s.load(); s.saveCase({ name: 'PIP claim' });
  const e = s.saveLibraryEntry({ kind: 'document', title: 'PIP assessment letter', from: 'DWP' });
  const f = s.addLibraryFile(e.id, 'pip.txt', Buffer.from('x'));
  s.setLibraryText(e.id, f.id, 'Dear Mr Guest, your PIP assessment will be on the date below at 10:30 at Five Ways House, Birmingham. Please return the form within 14 days.');
  ids.e = e.id;
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' };
  s.save();
}
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }] }));
    if (req.url === '/api/chat') {
      const ans = JSON.stringify({ summary: 'DWP have booked your PIP assessment.', action: 'go', whatToDo: 'Go to the assessment and return the form.', deadline: DL, deadlineWords: 'within 14 days', caseName: 'PIP claim', needsReply: false, appointment: { what: 'PIP assessment', date: AP, time: '10:30', endTime: '', where: 'Five Ways House, Birmingham' } });
      res.write(JSON.stringify({ message: { content: ans }, done: false }) + '\n'); return res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n'); }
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
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const shot = async (n) => fs.writeFileSync(path.join(OUT, n), (await win.webContents.capturePage()).toPNG());
    const entry = () => js(`window.keep.getData().then(d => (e => ({ actBy: e.actBy || '', caseName: e.caseName || '', prep: !!(e.prep || {}).summary }))(d.data.library.find(x => x.id === ${JSON.stringify(ids.e)})))`);
    const appts = () => js(`window.keep.getData().then(d => (d.data.appointments || []).map(a => [a.title, a.date, a.time, a.where, a.libraryId === ${JSON.stringify(ids.e)}]))`);
    const R = {};
    try {
      win.setSize(1400, 950); await wait(2500);
      // the letter was read before autopilot was on: nothing done by itself
      for (let i = 0; i < 30; i++) { if ((await entry()).prep) break; await wait(500); }
      R.beforeOn = [await entry(), await appts()];
      // Settings → Secretary → 5. Autopilot
      await js(`(b => { b.dataset.action = 'aiSetup'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
      for (let i = 0; i < 20; i++) { if (await js(`!!document.getElementById('apOn')`)) break; await wait(300); }
      R.stepText = await js(`document.getElementById('apStep').innerText.replace(/\\s+/g, ' ')`);
      R.ticksOffFirst = await js(`document.getElementById('apRemind').disabled`);
      await js(`(c => { c.checked = true; c.dispatchEvent(new Event('change')); })(document.getElementById('apOn'))`); await wait(1200);
      for (let i = 0; i < 20; i++) { if (await js(`!!document.getElementById('apOn')`)) break; await wait(300); }
      R.ticksAfter = await js(`['apRemind','apAppt','apCases'].map(i => [document.getElementById(i).checked, document.getElementById(i).disabled])`);
      R.setting = await js(`window.keep.getData().then(d => d.data.settings.autopilot)`);
      await js(`document.getElementById('apStep').scrollIntoView()`); await wait(300);
      await shot('settings.png');
      // read it again (as if it were new): now autopilot acts
      await win.webContents.executeJavaScript(`(b => { b.dataset.action = 'ibReread'; b.dataset.id = ${JSON.stringify(ids.e)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
      for (let i = 0; i < 40; i++) { const x = await entry(); if (x.actBy && x.caseName) break; await wait(500); }
      await wait(1000);
      R.afterOn = [await entry(), await appts()];
      R.log = await js(`window.keep.getData().then(d => (d.data.autopilotLog || []).map(x => [x.kind, x.detail, x.undone || '']))`);
      // Home: the card
      await nav('dashboard'); await wait(900);
      R.home = await js(`(c => c ? c.innerText.replace(/\\s+/g, ' ') : null)(document.querySelector('.apcard'))`);
      await shot('home.png');
      await js(`document.querySelector('.apcard [data-action=apSeen]').click()`); await wait(500);
      R.homeAfterGotIt = await js(`!!document.querySelector('.apcard')`);
      // Inbox: the card too
      await nav('inbox'); await wait(900);
      R.inboxCard = await js(`(c => c ? c.innerText.replace(/\\s+/g, ' ') : null)(document.querySelector('.apcard'))`);
      R.inboxPills = await js(`[...document.querySelectorAll('.ibacts .pill')].map(p => p.innerText.trim())`);
      await shot('inbox.png');
      // Undo the case only
      await js(`[...document.querySelectorAll('.apcard .aprow')].find(r => /case/i.test(r.innerText)).querySelector('[data-action=apUndo]').click()`); await wait(1200);
      R.afterUndoOne = await entry();
      R.undoneRows = await js(`[...document.querySelectorAll('.apcard .aprow.undone')].map(r => r.innerText.replace(/\\s+/g, ' '))`);
      R.caseBtnBack = await js(`!!document.querySelector('.ibacts [data-action=ibCase]')`);
      // Undo all of today's
      await js(`document.querySelector('.apcard [data-all]').click()`); await wait(1200);
      R.afterUndoAll = [await entry(), await appts()];
      R.remindBtnBack = await js(`!!document.querySelector('.ibacts [data-action=ibRemind]')`);
      await shot('inbox-undone.png');
      // Everything it's done
      await js(`document.querySelector('.apcard [data-action=apAll]').click()`); await wait(600);
      R.allDlg = await js(`document.getElementById('apAllBody').innerText.replace(/\\s+/g, ' ')`);
      await shot('all.png');
      await js(`document.querySelector('#modal [data-action=close]').click()`); await wait(300);
      // read again: what was undone isn't redone
      await win.webContents.executeJavaScript(`(b => { b.dataset.action = 'ibReread'; b.dataset.id = ${JSON.stringify(ids.e)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
      await wait(4000);
      R.afterReread = [await entry(), await appts()];
      // Home after Undo: nothing left to show
      await nav('dashboard'); await wait(700);
      R.homeAfterUndo = await js(`!!document.querySelector('.apcard')`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
