'use strict';
// 2.68 through the window: Data is now Emails. Emails kept before 2.68 get their details read in the background;
// replies sit with the email they answer as one conversation; the reading pane shows each email with its
// attachments (Add to Documents); search; menus in the panes aren't cut off; other files are under Other files.
// Run: xvfb-run -a npx electron --no-sandbox test/emails-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/emails';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmail-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const SAMPLES = path.join(__dirname, 'fixtures', 'library');
const eml = (o) => Buffer.from([`From: ${o.from}`, `To: Mark <mark@example.com>`, `Subject: ${o.subject}`, `Date: ${o.date}`, `Message-ID: <${o.id}@example.com>`, 'MIME-Version: 1.0',
  o.att ? 'Content-Type: multipart/mixed; boundary="BB"' : 'Content-Type: text/plain; charset=utf-8', '',
  ...(o.att ? ['--BB', 'Content-Type: text/plain; charset=utf-8', '', o.body, '--BB', 'Content-Type: application/pdf; name="statement.pdf"', 'Content-Disposition: attachment; filename="statement.pdf"', 'Content-Transfer-Encoding: base64', '',
    fs.readFileSync(path.join(SAMPLES, 'text.pdf')).toString('base64').replace(/.{76}/g, '$&\r\n'), '--BB--'] : [o.body])].join('\r\n'));
{
  const s = new Store(dir); s.load();
  const add = (name, buf, fields) => { const e = s.saveLibraryEntry(Object.assign({ kind: 'data', title: name.replace(/\.\w+$/, ''), folder: 'Emails' }, fields)); s.addLibraryFile(e.id, name, buf); return e.id; };
  // kept before 2.68: no email details yet
  add('claim1.eml', eml({ from: 'CMS <cms@example.gov.uk>', subject: 'Your claim', date: 'Mon, 02 Nov 2026 09:10:00 +0000', id: 'a1', body: 'We have received your application for a recalculation of your income.' }), { from: 'CMS', docDate: '2026-11-02' });
  add('claim2.eml', eml({ from: 'Mark <mark@example.com>', subject: 'Re: Your claim', date: 'Tue, 03 Nov 2026 14:30:00 +0000', id: 'a2', body: 'Thank you. My income is my pension and EDP. Mortgage statement attached.', att: true }), { from: 'Mark', docDate: '2026-11-03' });
  add('claim3.eml', eml({ from: 'CMS <cms@example.gov.uk>', subject: 'RE: Your claim', date: 'Thu, 05 Nov 2026 11:45:00 +0000', id: 'a3', body: 'We will look at the evidence and write to you within 28 days.' }), { from: 'CMS', docDate: '2026-11-05' });
  add('mail.eml', fs.readFileSync(path.join(SAMPLES, 'mail.eml')), {});
  add('outlook-plain.msg', fs.readFileSync(path.join(SAMPLES, 'outlook-plain.msg')), {});
  add('costs.xlsx', fs.readFileSync(path.join(SAMPLES, 'costs.xlsx')), { folder: '' });
  s.save();
}
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const shot = async (n) => fs.writeFileSync(path.join(OUT, n), (await win.webContents.capturePage()).toPNG());
    const R = {};
    try {
      win.setSize(1360, 920); await wait(2500); // the background reading of the old emails
      R.indexed = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.email).map(e => e.title + ' | ' + e.email.at + ' | ' + e.email.atts).sort())`);
      R.sideLabel = await js(`[...document.querySelectorAll('[data-nav=files]')].map(b => b.innerText.trim()).filter(Boolean).slice(0, 4)`);
      await nav('files'); await wait(900);
      R.h1 = await js(`document.querySelector('#view h1').innerText`);
      R.sub = await js(`document.querySelector('#view .head .sub').innerText`);
      R.tabs = await js(`[...document.querySelectorAll('.mailtabs button')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())`);
      R.rows = await js(`[...document.querySelectorAll('#mailList .mrow')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())`);
      R.openMsgs = await js(`[...document.querySelectorAll('#mailRead .mmsg')].map(m => (m.classList.contains('open') ? 'open: ' : 'closed: ') + m.querySelector('.mmh').innerText.replace(/\\s+/g, ' ').trim())`);
      await wait(900);
      R.body = await js(`(() => { const b = document.querySelector('#mailRead .mmsg.open .mbody'); const f = b && b.querySelector('iframe'); return b ? (f ? 'iframe: ' + f.contentDocument.body.innerText : b.innerText).replace(/\\s+/g, ' ').trim().slice(0, 160) : null; })()`);
      await shot('emails.png');
      await js(`[...document.querySelectorAll('#mailList .mrow')].find(r => /CMS/.test(r.innerText)).click()`); await wait(1200);
      R.thread = await js(`[...document.querySelectorAll('#mailRead .mmsg')].map(m => (m.classList.contains('open') ? 'open: ' : 'closed: ') + m.querySelector('.mmh').innerText.replace(/\\s+/g, ' ').trim())`);
      R.threadH2 = await js(`document.querySelector('#mailRead h2').innerText`);
      await shot('conversation.png');
      // open the middle one (with the attachment)
      await js(`document.querySelectorAll('#mailRead .mmsg .mmh')[1].click()`); await wait(1200);
      R.atts = await js(`[...document.querySelectorAll('#mailRead .vatt')].map(a => a.innerText.replace(/\\s+/g, ' ').trim())`);
      // the attachment's menu: inside the reading pane, but not cut off by it
      await js(`document.querySelector('#mailRead .vatt [data-action=moreMenu]').click()`); await wait(300);
      R.attMenu = await js(`(() => { const m = [...document.querySelectorAll('#mailRead .vatt .menu')].find(x => !x.classList.contains('hidden')); if (!m) return null; const r = m.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 8); return { items: [...m.querySelectorAll('button')].map(b => b.innerText.trim()), onTop: !!(hit && m.contains(hit)), inWindow: r.top >= 0 && r.bottom <= innerHeight }; })()`);
      await shot('attachment-menu.png');
      await js(`[...document.querySelectorAll('#mailRead .vatt .menu:not(.hidden) button')].find(b => /Documents/.test(b.innerText)).click()`); await wait(1500);
      R.docs = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.kind === 'document').map(e => [e.title, e.from, e.docDate, e.notes].join(' | ')))`);
      // the conversation menu (Put in a case, Bundle, Delete) also floats over the pane
      await js(`document.querySelector('#mailRead .mrhead .ddbtn').click()`); await wait(300);
      R.convMenu = await js(`(() => { const m = [...document.querySelectorAll('#mailRead .mrhead .menu')].find(x => !x.classList.contains('hidden')); if (!m) return null; const r = m.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 8); return { items: [...m.querySelectorAll('button')].map(b => b.innerText.trim()), onTop: !!(hit && m.contains(hit)) }; })()`);
      await js(`document.body.click()`); await wait(200);
      // search for a word inside one email: only its conversation is left
      await js(`(q => { q.value = 'mortgage'; q.dispatchEvent(new Event('input')); })(document.getElementById('libQ'))`); await wait(1200);
      R.search = await js(`[...document.querySelectorAll('#mailList .mrow')].map(r => r.querySelector('.mr2').innerText.trim())`);
      await js(`(q => { q.value = ''; q.dispatchEvent(new Event('input')); })(document.getElementById('libQ'))`); await wait(800);
      // filter: with attachments
      await fire('setLF', { f: 'att', v: 'yes' }); await wait(400);
      R.withAtt = await js(`[...document.querySelectorAll('#mailList .mrow')].map(r => r.querySelector('.mr2').innerText.trim())`);
      await fire('setLF', { f: 'att', v: '' }); await wait(300);
      // pick another conversation
      await js(`[...document.querySelectorAll('#mailList .mrow')].find(r => /Booking/.test(r.innerText)).click()`); await wait(1200);
      R.second = await js(`document.querySelector('#mailRead h2').innerText`);
      R.secondSel = await js(`document.querySelector('#mailList .mrow.on .mr2').innerText.trim()`);
      // Other files
      await fire('mailTab', { v: 'other' }); await wait(600);
      R.other = await js(`[...document.querySelectorAll('#libList tr[data-lib] b, #libList [data-lib] b')].map(b => b.innerText)`);
      await shot('other-files.png');
      await fire('mailTab', { v: 'mail' }); await wait(400);
      // How to save emails
      await fire('mailHow'); await wait(400);
      R.how = await js(`[...document.querySelectorAll('.modal .mailhow summary, .dialog .mailhow summary')].map(s => s.innerText.trim())`);
      await shot('how.png');
      await fire('close'); await wait(200);
      // Documents page is unchanged; the Inbox's mail icon isn't the one Emails uses
      await nav('docs'); await wait(400);
      R.docsH1 = await js(`document.querySelector('#view h1').innerText`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
