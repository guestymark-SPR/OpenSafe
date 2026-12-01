'use strict';
// 2.72 through the window: the secretary (a stand-in for Ollama) reads a new email in the background; its card in
// the reading pane (summary, what to do, Remind me, Put in case); an old email read on request; email rules: a rule
// made from an email, run now, and run on an imported email.
// Run: xvfb-run -a npx electron --no-sandbox test/mailsec-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { app, dialog } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/mailsec';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmsec-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const mailmeta = require('../src/mailmeta');
const eml = (o) => Buffer.from([`From: ${o.from}`, 'To: Mark <mark@example.com>', `Subject: ${o.subject}`, `Date: ${o.date}`, 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', '', o.body].join('\r\n'));
const NEW = eml({ from: 'CMS <cms@example.gov.uk>', subject: 'Evidence needed', date: 'Mon, 30 Nov 2026 09:10:00 +0000', body: 'Dear Mr Guest, we need evidence of your pension income. Please send it within 14 days of this email. Child Maintenance Service.' });
const OLD = eml({ from: 'DMRC <dmrc-ne@mod.gov.uk>', subject: 'Appointment', date: 'Tue, 01 Sep 2026 10:00:00 +0000', body: 'Morning Mark, I am not able to undertake a F2F consultation today. I can offer you a phone call instead.' });
let ids = {};
{
  const s = new Store(dir); s.load(); s.saveCase({ name: 'CMS recalculation' });
  const add = (name, buf, seen) => { const i = mailmeta.read(name, buf); const e = s.saveLibraryEntry(Object.assign({ kind: 'data', seen }, i)); const f = s.addLibraryFile(e.id, name, buf); s.setLibraryText(e.id, f.id, require('../src/doctext').emailInfo(buf).text); return e.id; };
  ids.n = add('new.eml', NEW, false); ids.o = add('old.eml', OLD, true);
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' }; s.data.settings.letterFrom = { name: 'Mark Guest' };
  s.save();
}
const IMPORT = path.join(dir, 'later.eml'); fs.writeFileSync(IMPORT, eml({ from: 'DMRC <dmrc-ne@mod.gov.uk>', subject: 'Follow up', date: 'Wed, 02 Sep 2026 10:00:00 +0000', body: 'Thanks Mark.' }));
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [IMPORT] });
dialog.showMessageBox = async () => ({ response: 1 });
const asked = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }] }));
    if (req.url === '/api/chat') { const body = JSON.parse(b); const u = body.messages[1].content; asked.push({ format: body.format || '', email: /The email:/.test(u), letterWord: /The letter:/.test(u) });
      const isNew = /pension income/.test(u);
      const ans = JSON.stringify(isNew ? { summary: 'CMS want evidence of your pension income.', action: 'send something', whatToDo: 'Send your pension statement.', deadline: '2026-12-14', deadlineWords: 'within 14 days of this email', caseName: 'CMS recalculation', needsReply: true, appointment: null }
        : { summary: 'DMRC cancelled the face-to-face consultation and offered a phone call.', action: 'reply', whatToDo: 'Say whether you want the phone call.', deadline: '', deadlineWords: '', caseName: '', needsReply: true, appointment: null });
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
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const shot = async (n) => fs.writeFileSync(path.join(OUT, n), (await win.webContents.capturePage()).toPNG());
    const R = {};
    try {
      win.setSize(1400, 950); await wait(1500);
      await nav('files'); await wait(600);
      await js(`window.keep.inboxRun()`);
      for (let i = 0; i < 30; i++) { if (await js(`window.keep.getData().then(d => !!(d.data.library.find(e => e.title === 'Evidence needed').prep || {}).summary)`)) break; await wait(500); }
      await wait(800);
      R.asked = asked.slice();
      await js(`[...document.querySelectorAll('#mailList .mrow')].find(r => /Evidence/.test(r.innerText)).click()`); await wait(900);
      R.card = await js(`(document.querySelector('#mailRead .msec') || {}).innerText`);
      R.rowPill = await js(`[...document.querySelectorAll('#mailList .mrow .mract')].map(x => x.innerText)`);
      await shot('secretary.png');
      await js(`document.querySelector('#mailRead .msec [data-action=ibRemind]').click()`); await wait(800);
      await js(`document.querySelector('#mailRead .msec [data-action=mailCaseTo]').click()`); await wait(800);
      R.after = await js(`window.keep.getData().then(d => (e => [e.actBy, e.caseName])(d.data.library.find(x => x.title === 'Evidence needed')))`);
      R.inbox = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.inbox).length)`);
      // an old (read) email: ask the secretary
      await js(`[...document.querySelectorAll('#mailList .mrow')].find(r => /Appointment/.test(r.innerText)).click()`); await wait(800);
      R.oldBefore = await js(`document.querySelector('#mailRead .msec').innerText`);
      await js(`document.querySelector('#mailRead .msec [data-action=mailPrep]').click()`);
      for (let i = 0; i < 30; i++) { if (await js(`window.keep.getData().then(d => !!(d.data.library.find(e => e.title === 'Appointment').prep || {}).summary)`)) break; await wait(500); }
      await wait(1000);
      await js(`[...document.querySelectorAll('#mailList .mrow')].find(r => /Appointment/.test(r.innerText)).click()`); await wait(800);
      R.oldAfter = await js(`document.querySelector('#mailRead .msec').innerText.replace(/\\s+/g, ' ')`);
      // a rule from this email: from dmrc → folder Medical, flag
      await js(`[...document.querySelectorAll('#mailRead .mmsg.open .ddbtn')].pop().click()`); await wait(300);
      await js(`document.querySelector('#mailRead .mmsg.open .menu:not(.hidden) [data-action=mailRuleNew]').click()`); await wait(500);
      R.ruleFrom = await js(`document.getElementById('mrForm').elements.from.value`);
      await js(`(f => { f.elements.folder.value = 'Medical'; f.elements.flag.checked = true; f.requestSubmit(); })(document.getElementById('mrForm'))`); await wait(1500);
      R.rulesDlg = await js(`[...document.querySelectorAll('#mrDlg .mrule')].map(r => r.innerText.replace(/\\s+/g, ' '))`);
      await shot('rules.png');
      R.afterRule = await js(`window.keep.getData().then(d => (e => [e.folder, e.flag])(d.data.library.find(x => x.title === 'Appointment')))`);
      await fire('close'); await wait(300);
      // import a new DMRC email: the rule files it
      await js(`document.querySelector('.mribbon [data-action=libAdd][data-kind=email]').click()`); await wait(2500);
      R.imported = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.email && /Follow up/.test(e.email.subject)).map(e => [e.folder, e.flag, e.seen]))`);
      R.rail = await js(`[...document.querySelectorAll('.mrail .mbox')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())`);
      await shot('after-import.png');
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
