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
      R.indexed = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.email).map(e => e.title + ' | ' + e.email.at + ' | ' + e.email.atts + ' | ' + (e.folder || '-')).sort())`);
      R.sideLabel = await js(`[...document.querySelectorAll('[data-nav=files]')].map(b => b.innerText.trim()).filter(Boolean).slice(0, 4)`);
      await nav('files'); await wait(900);
      R.h1 = await js(`document.querySelector('#view h1').innerText`);
      R.rail = await js(`[...document.querySelectorAll('.mrail .mbox, .mrail .mrh')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())`);
      R.groups = await js(`[...document.querySelectorAll('#mailList .mgroup')].map(g => g.innerText)`);
      R.seenData = await js(`window.keep.getData().then(d => d.data.library.map(e => e.title + ':' + e.seen))`);
      R.unreadBefore = await js(`[...document.querySelectorAll('#mailList .mrow')].map(r => r.classList.contains('unread'))`);
      R.rows = await js(`[...document.querySelectorAll('#mailList .mrow')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())`);
      await shot('emails.png');
      // the CMS conversation
      await js(`[...document.querySelectorAll('#mailList .mrow')].find(r => /CMS/.test(r.innerText)).click()`); await wait(1200);
      R.thread = await js(`[...document.querySelectorAll('#mailRead .mmsg')].map(m => (m.classList.contains('open') ? 'open: ' : 'closed: ') + m.querySelector('.mmh').innerText.replace(/\\s+/g, ' ').trim())`);
      R.tools = await js(`[...document.querySelectorAll('.mribbon .rbtn, .mribbon > .menuwrap > .btn')].map(b => (b.innerText.trim() || b.title) + (b.disabled ? ' (off)' : ''))`);
      await shot('conversation.png');
      // open the middle one: its attachment has Open / Save / Add to Documents buttons
      await js(`document.querySelectorAll('#mailRead .mmsg .mmh')[1].click()`); await wait(1200);
      R.atts = await js(`[...document.querySelectorAll('#mailRead .vatt')].map(a => a.innerText.replace(/\\s+/g, ' ').trim() + ' [' + [...a.querySelectorAll('button')].map(b => b.dataset.how).join(',') + ']')`);
      await js(`document.querySelector('#mailRead .vatt [data-how=doc]').click()`); await wait(1500);
      R.docs = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.kind === 'document').map(e => [e.title, e.from, e.docDate, e.notes].join(' | ')))`);
      // the conversation's More menu floats over the pane
      await js(`[...document.querySelectorAll('.mribbon .ddbtn')].find(b => b.title === 'More commands').click()`); await wait(300);
      R.convMenu = await js(`(() => { const m = [...document.querySelectorAll('#view .mribbon .menu')].find(x => !x.classList.contains('hidden')); if (!m) return null; const r = m.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.bottom - 8); return { items: [...m.querySelectorAll('button')].map(b => b.innerText.trim()), onTop: !!(hit && m.contains(hit)), inWindow: r.top >= 0 && r.bottom <= innerHeight }; })()`);
      await js(`document.body.click()`); await wait(200);
      // flag it: Flagged on the left, the badge in the sidebar
      await js(`document.querySelector('.mribbon [data-cmd=flag]').click()`); await wait(1200);
      R.flagged = await js(`[document.querySelector('.mrail [data-v=flag]').innerText.replace(/\\s+/g, ' ').trim(), (document.querySelector('[data-nav=files] .badge') || {}).innerText || 'no badge', !!document.querySelector('#mailList .mrow.on .mflag')]`);
      await js(`document.querySelector('.mrail [data-v=flag]').click()`); await wait(600);
      R.flagBox = await js(`[...document.querySelectorAll('#mailList .mrow .mr2 .ell')].map(b => b.innerText)`);
      await js(`document.querySelector('.mribbon [data-cmd=done]').click()`); await wait(1200);
      R.afterDone = await js(`[document.querySelector('.mrail [data-v=flag]').innerText.replace(/\\s+/g, ' ').trim(), document.querySelector('.mrail [data-v=done]').innerText.replace(/\\s+/g, ' ').trim(), document.querySelectorAll('#mailList .mrow').length]`);
      await js(`document.querySelector('.mrail [data-v=all]').click()`); await wait(500);
      // sort orders
      const sorted = async (v) => { await fire('setLF', { f: 'sort', v }); await wait(400); return js(`[...document.querySelectorAll('#mailList .mgroup, #mailList .mrow .mr2 .ell')].map(b => (b.classList.contains('mgroup') ? '# ' : '') + b.innerText)`); };
      R.sortOld = await sorted('old'); R.sortSender = await sorted('sender'); R.sortSubject = await sorted('subject'); await sorted('new');
      R.sortLabel = await js(`document.querySelector('.mlbar .ddbtn').innerText`);
      // senders on the left
      await js(`[...document.querySelectorAll('.mrail .mbox')].find(b => /^CMS/.test(b.innerText.trim())).click()`); await wait(500);
      R.senderBox = [await js(`document.querySelector('.mlt b').innerText`), await js(`[...document.querySelectorAll('#mailList .mrow .mr2 .ell')].map(b => b.innerText)`)];
      await js(`document.querySelector('.mrail [data-v=all]').click()`); await wait(400);
      // sort into folders: a folder for each sender
      await fire('mailSort'); await wait(900);
      R.sortRows = await js(`document.querySelectorAll('#sortForm .sortrow').length`);
      await js(`document.querySelector('#sortForm [data-action=sortBySender]').click()`); await wait(200);
      R.sortFilled = await js(`[...document.querySelectorAll('#sortForm .sortrow')].map(r => r.querySelector('b').innerText + ' → ' + r.querySelector('input[name^=f]').value + (r.querySelector('input[name=pick]').checked ? ' [x]' : ''))`);
      await js(`document.getElementById('sortForm').requestSubmit()`); await wait(1500);
      R.railFolders = await js(`[...document.querySelectorAll('.mrail .mbox[data-v^="f:"]')].map(b => b.innerText.replace(/\\s+/g, ' ').trim())`);
      await js(`document.querySelector('.mrail .mbox[data-v^="f:"]').click()`); await wait(500);
      R.inCMS = await js(`[...document.querySelectorAll('#mailList .mrow .mr2 .ell')].map(b => b.innerText)`);
      await shot('folders.png');
      // move the booking to a new folder through Move ▾ (the same as dragging it onto a folder)
      await js(`document.querySelector('.mrail [data-v=all]').click()`); await wait(400);
      await js(`[...document.querySelectorAll('#mailList .mrow')].find(r => /Booking/.test(r.innerText)).click()`); await wait(800);
      const ids = await js(`[...document.querySelectorAll('#mailList .mrow')].find(r => /Booking/.test(r.innerText)).dataset.ids`);
      await fire('mailMove', { ids, folder: 'Trips' }); await wait(1000);
      R.moved = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.email && /Booking/.test(e.email.subject)).map(e => e.folder))`);
      // drag a conversation onto Flagged
      await js(`(() => { const r = [...document.querySelectorAll('#mailList .mrow')].find(r => /Booking/.test(r.innerText)); const dt = new DataTransfer(); r.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt })); const t = document.querySelector('.mrail [data-v=flag]'); t.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: dt })); t.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: dt })); })()`); await wait(1200);
      R.dragFlag = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.email && /Booking/.test(e.email.subject)).map(e => e.flag))`);
      // keyboard: ↓ moves to the next conversation
      await js(`document.querySelector('#mailList .mrow').focus()`);
      const before = await js(`document.querySelector('#mailRead h2').innerText`);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Down' }); await wait(900);
      R.keyboard = [before, await js(`document.querySelector('#mailRead h2').innerText`)];
      // search
      await js(`(q => { q.value = 'mortgage'; q.dispatchEvent(new Event('input')); })(document.getElementById('libQ'))`); await wait(1200);
      R.search = await js(`[...document.querySelectorAll('#mailList .mrow .mr2 .ell')].map(b => b.innerText)`);
      await js(`(q => { q.value = ''; q.dispatchEvent(new Event('input')); })(document.getElementById('libQ'))`); await wait(800);
      // filter: with attachments
      await fire('setLF', { f: 'att', v: 'yes' }); await wait(400);
      R.withAtt = [await js(`document.querySelectorAll('.mlbar .ddbtn')[1].innerText`), await js(`[...document.querySelectorAll('#mailList .mrow .mr2 .ell')].map(b => b.innerText)`)];
      await fire('mailClear'); await wait(300);
      await shot('final.png');
      // ---- like Outlook: drag the dividers, hide panes, reading pane at the bottom or off, pick several
      await js(`document.querySelector('.mrail [data-v=all]').click()`); await wait(400);
      const w0 = await js(`document.querySelector('.mailcol').getBoundingClientRect().width`);
      const sp = await js(`(() => { const r = document.querySelector('.msplit[data-split=listW]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      await js(`(() => { const sp = document.querySelector('.msplit[data-split=listW]'), x = sp.getBoundingClientRect().left + 3, y = 400; const pe = (t, dx) => new PointerEvent(t, { bubbles: true, clientX: x + dx, clientY: y, pointerId: 1, button: 0 }); sp.dispatchEvent(pe('pointerdown', 0)); for (const dx of [40, 80, 120]) window.dispatchEvent(pe('pointermove', dx)); window.dispatchEvent(pe('pointerup', 120)); return 1; })()`); await wait(300);
      R.listWidth = [Math.round(w0), Math.round(await js(`document.querySelector('.mailcol').getBoundingClientRect().width`)), await js(`JSON.parse(localStorage.getItem('mailLayout') || '{}').listW`)];
      await js(`document.querySelector('.mrail [data-action=mailLayout][data-k=rail]').click()`); await wait(500);
      R.railHidden = [await js(`!!document.querySelector('.mrail')`), await js(`!!document.querySelector('.mribbon [data-k=rail][data-v="1"]')`)];
      await shot('no-folder-pane.png');
      await js(`document.querySelector('.mribbon [data-k=rail][data-v="1"]').click()`); await wait(500);
      await fire('mailLayout', { k: 'pane', v: 'bottom' }); await wait(600);
      R.bottom = await js(`(() => { const l = document.querySelector('.mailcol').getBoundingClientRect(), r = document.querySelector('#mailRead').getBoundingClientRect(); return r.top > l.bottom - 2 && Math.abs(r.left - l.left) < 4; })()`);
      await shot('pane-bottom.png');
      await fire('mailLayout', { k: 'pane', v: 'off' }); await wait(600);
      R.offList = [await js(`!!document.querySelector('#mailRead')`), await js(`document.querySelectorAll('#mailList .mrow').length`)];
      await js(`document.querySelector('#mailList .mrow').click()`); await wait(1000);
      R.offSolo = [await js(`!!document.querySelector('#mailList')`), await js(`!!document.querySelector('[data-action=mailSoloBack]')`), await js(`document.querySelector('#mailRead h2').innerText`)];
      await js(`document.querySelector('[data-action=mailSoloBack]').click()`); await wait(500);
      R.offBack = await js(`!!document.querySelector('#mailList')`);
      await fire('mailLayout', { k: 'reset', v: '1' }); await wait(600);
      // Ctrl+click two conversations, move both
      const rowsK = await js(`[...document.querySelectorAll('#mailList .mrow')].map(r => r.dataset.k)`);
      await js(`document.querySelector('#mailList .mrow').click()`); await wait(600);
      await js(`document.querySelectorAll('#mailList .mrow')[1].dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))`); await wait(400);
      R.picked = [await js(`document.querySelectorAll('#mailList .mrow.picked').length`), await js(`document.querySelector('.rpicked') ? document.querySelector('.rpicked').innerText : ''`)];
      await fire('mailCmd', { cmd: 'move', folder: 'Picked' }); await wait(1200);
      R.pickedMoved = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.folder === 'Picked').length)`);
      // Mark as unread (Ctrl+U) and the sidebar count
      await js(`document.querySelector('#mailList .mrow').click()`); await wait(800);
      await js(`document.querySelector('#mailList .mrow').focus()`);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'U', modifiers: ['control'] }); await wait(800);
      R.unreadAgain = [await js(`document.querySelector('#mailList .mrow').classList.contains('unread')`), await js(`(document.querySelector('[data-nav=files] .badge') || {}).innerText || 'no badge'`)];
      // Delete key (asks first)
      await js(`window.confirm = () => true; 1`);
      const nBefore = await js(`document.querySelectorAll('#mailList .mrow').length`);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Delete' }); await wait(1500);
      R.deleteKey = [nBefore, await js(`document.querySelectorAll('#mailList .mrow').length`)];
      await shot('outlook.png');
      // Other files
      await fire('mailTab', { v: 'other' }); await wait(600);
      R.other = await js(`[...document.querySelectorAll('#libList tr[data-lib] b')].map(b => b.innerText)`);
      await fire('mailTab', { v: 'mail' }); await wait(400);
      await fire('mailHow'); await wait(400);
      R.how = await js(`[...document.querySelectorAll('.dialog .mailhow summary')].map(s => s.innerText.trim())`);
      await fire('close'); await wait(200);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
