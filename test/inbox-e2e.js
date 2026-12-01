'use strict';
// 2.53 through the window: a new letter lands in the Inbox, the secretary (a stand-in for Ollama) reads it in the
// background as JSON and drafts a reply; Remind me, Put in case, Use the draft reply, and Done.
// Run: xvfb-run -a npx electron --no-sandbox test/inbox-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/inbox';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osibe-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const LETTER = 'Child Maintenance Service\nDate: 20 November 2026\nOur ref: CMS-12345\n\nDear Mr Guest\n\nWe need evidence of your pension income. Please send it within 14 days of the date of this letter.\n\nYours sincerely';
{
  const s = new Store(dir); s.load(); s.saveCase({ name: 'CMS recalculation' });
  const e = s.saveLibraryEntry({ kind: 'document', title: 'CMS: evidence needed', from: 'Child Maintenance Service', docDate: '2026-11-20' });
  s.addLibraryFile(e.id, 'cms.txt', Buffer.from(LETTER)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, LETTER);
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' }; s.data.settings.letterFrom = { name: 'Mark Guest', address: '1 High St' };
  s.save();
}
const asked = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }] }));
    if (req.url === '/api/chat') { const body = JSON.parse(b); asked.push({ format: body.format || '', u: body.messages[1].content.slice(-200) });
      const ans = body.format === 'json' ? JSON.stringify({ summary: 'CMS want evidence of your pension income.', action: 'send something', whatToDo: 'Send your pension statement.', deadline: '2026-12-04', deadlineWords: 'within 14 days of the date of this letter', caseName: 'CMS recalculation', needsReply: true, appointment: { what: 'Phone call with your caseworker', date: '2026-12-10', time: '14:00', endTime: '13:00', where: 'by phone' } })
        : 'Thank you for your letter of 20 November 2026. I enclose my pension statement.';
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
    const R = {};
    try {
      win.setSize(1320, 950); await wait(1500);
      await nav('inbox'); await wait(500);
      R.before = await js(`document.querySelector('.inboxcard').innerText.replace(/\\s+/g, ' ').slice(0, 200)`);
      await js(`window.keep.inboxRun()`);
      for (let i = 0; i < 30; i++) { if (await js(`!!document.querySelector('.ibsum')`)) break; await wait(500); }
      R.card = await js(`document.querySelector('.inboxcard').innerText.replace(/\\s+/g, ' ')`);
      R.formats = asked.map(a => a.format);
      R.badge = await js(`(document.querySelector('#nav .subnav [data-nav=inbox] .badge') || {}).innerText`);
      fs.writeFileSync(path.join(OUT, 'inbox.png'), (await win.webContents.capturePage()).toPNG());
      await js(`document.querySelector('[data-action=ibRemind]').click()`); await wait(800);
      await js(`document.querySelector('[data-action=ibCase]').click()`); await wait(800);
      R.after = await js(`window.keep.getData().then(d => (e => [e.actBy, e.caseName])(d.data.library.find(x => x.title === 'CMS: evidence needed')))`);
      // the appointment the secretary read: Add to calendar fills in the form
      R.apptLine = await js(`[...document.querySelectorAll('.inboxcard .ibdl')].map(p => p.innerText.replace(/\\s+/g, ' '))`);
      await js(`document.querySelector('[data-action=ibAppt]').click()`); await wait(400);
      R.apptForm = await js(`(f => [f.elements.title.value, f.elements.date.value, f.elements.time.value, f.elements.endTime.value, f.elements.where.value, f.elements.caseName.value])(document.getElementById('apForm'))`);
      await js(`document.getElementById('apForm').requestSubmit()`); await wait(1200);
      R.apptSaved = await js(`window.keep.getData().then(d => d.data.appointments.map(a => [a.title, a.date, a.time, !!a.libraryId]))`);
      await js(`(b => { b.dataset.nav = 'inbox'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(500);
      R.inCalendar = await js(`!!document.querySelector('.inboxcard .pill.good') && document.querySelector('.inboxcard .pill.good').innerText`);
      await js(`document.querySelector('[data-action=ibDraft]').click()`); await wait(1200);
      R.letterBody = await js(`(document.getElementById('letterForm') || { elements: { body: { value: 'no form' } } }).elements.body.value.slice(0, 80)`);
      await js(`document.querySelector('#modal [data-action=close]') && document.querySelector('#modal [data-action=close]').click()`); await wait(300);
      await js(`document.querySelector('[data-action=ibDone]').click()`); await wait(900);
      R.empty = await js(`document.querySelector('#view .card.empty') && document.querySelector('#view .card.empty').innerText`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
