'use strict';
// 2.36 through the window: log a phone call in a case, record how a letter was sent (with the Royal Mail link),
// the case timeline, Contacts (adding one found in the paperwork, "Add these", writing a letter that fills in
// their address and your reference) and a statement with the call in it.
// Run: xvfb-run -a npx electron --no-sandbox test/calls-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/calls';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oscalls-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const ids = {};
{
  const s = new Store(dir); s.load();
  const add = (key, input, text) => { const e = s.saveLibraryEntry(input); if (text) { s.addLibraryFile(e.id, 'scan.txt', Buffer.from(text)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, text); } ids[key] = e.id; };
  add('dec', { kind: 'document', title: 'Maintenance decision', from: 'Child Maintenance Service', ref: '12345678', caseName: 'CMS recalculation', docDate: '2026-10-14' },
    'Child Maintenance Service\nPO Box 249\nMitcheldean\nGL14 9AJ\n\nMr M Smith\n1 Test Road\nBirmingham\nB26 3AA\nDate: 14 October 2026\nYour reference: 12345678\nPhone: 0800 171 2345\nTextphone: 0800 232 1975');
  add('mr', { kind: 'document', title: 'Mandatory reconsideration request', from: 'Child Maintenance Service', sent: true, caseName: 'CMS recalculation', docDate: '2026-10-20' });
  s.data.settings.letterFrom = { name: 'Mark Smith', address: '1 Test Road\nBirmingham\nB26 3AA', phone: '', email: '' };
  s.save();
}
require('../src/main.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const shot = async (name) => { await wait(600); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const fire = (action, data = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(action)}; Object.assign(b.dataset, ${JSON.stringify(data)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await js(`window.confirm = () => true; 1`);
      // the case, then Log a phone call from its More menu
      await fire('libCaseOpen', { case: 'CMS recalculation' }); await wait(700);
      await js(`document.querySelector('#view [data-action=libCallNew]').click()`); await wait(500);
      R.callFormTitle = await js(`document.querySelector('#libForm h2').innerText`);
      R.callFieldsShown = await js(`[...document.querySelectorAll('#libForm .lfCall')].every(x => x.style.display !== 'none') && document.querySelector('#libForm .lfNotCall').style.display === 'none'`);
      R.labels = await js(`[document.getElementById('lfFromLbl').textContent, document.getElementById('lfRefLbl').textContent, document.getElementById('lfActLbl').textContent]`);
      await js(`(() => { const f = document.getElementById('libForm').elements; f.from.value = 'Child Maintenance Service'; f.docDate.value = '2026-10-27'; f.callTime.value = '10:15'; f.callPerson.value = 'Sarah'; f.callPhone.value = '0800 171 2345'; f.callMinutes.value = '25'; f.ref.value = 'CR-991'; f.callPromise.value = 'a decision on my reconsideration within 10 working days'; f.actBy.value = '2026-11-10'; f.notes.value = 'Asked why my Army pension and EDP were not used.'; })()`);
      await shot('c1-call-form');
      await js(`document.getElementById('libForm').requestSubmit()`); await wait(1200);
      R.timeline = await js(`[...document.querySelectorAll('.timeline .tcard')].map(c => c.innerText.replace(/\\s+/g, ' ').slice(0, 160))`);
      await shot('c2-timeline');
      // proof of posting on the sent letter
      await fire("libOpen", { lib: ids.mr }); await wait(700);
      R.postingEmpty = await js(`[...document.querySelectorAll('#view .card h2')].map(h => h.innerText).includes('How it was sent')`);
      await js(`document.querySelector('[data-action=libEdit]').click()`); await wait(500);
      R.postFieldsShown = await js(`[...document.querySelectorAll('#libForm .lfSent')].every(x => x.style.display !== 'none')`);
      await js(`(() => { const f = document.getElementById('libForm').elements; f.postMethod.value = 'Royal Mail Signed For'; f.postTracking.value = 'ab123456789gb'; f.postedOn.value = '2026-10-20'; f.deliveredOn.value = '2026-10-21'; f.deliveredOn.dispatchEvent(new Event('change')); f.signedBy.value = 'SMITH'; })()`);
      R.daysFrom = await js(`document.getElementById('lfDaysFrom').textContent`);
      await js(`document.querySelector('#libForm [data-days="28"]').click()`);
      R.expectBy = await js(`document.getElementById('libForm').elements.expectBy.value`);
      await js(`document.getElementById('libForm').requestSubmit()`); await wait(900);
      R.postingCard = await js(`(() => { const c = [...document.querySelectorAll('#view .card')].find(c => c.querySelector('h2') && c.querySelector('h2').innerText.includes('How it was sent')); return c ? c.innerText.replace(/\\s+/g, ' ') : ''; })()`);
      R.trackLink = await js(`(document.querySelector('[data-action=libOpenUrl]') || {}).dataset ? document.querySelector('[data-action=libOpenUrl]').dataset.url : ''`);
      await shot('c3-posting');
      // Contacts
      await js(`(b => { b.dataset.nav = 'contacts'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(1500);
      R.suggested = await js(`[...document.querySelectorAll('#view table.list tr')].map(r => r.innerText.replace(/\\s+/g, ' '))`);
      await js(`document.querySelector('[data-action=ctAdd]').click()`); await wait(400);
      R.ctPrefill = await js(`(() => { const f = document.getElementById('ctForm').elements; return [f.name.value, f.phone.value, f.phone2.value, f.address.value.replace(/\\n/g, ', '), f.myRef.value]; })()`);
      await js(`document.getElementById('ctForm').elements.aliases.value = 'CMS'; document.getElementById('ctForm').requestSubmit()`); await wait(1800);
      R.card = await js(`(document.querySelector('.contactcard') || {}).innerText ? document.querySelector('.contactcard').innerText.replace(/\\s+/g, ' ') : ''`);
      await shot('c4-contacts');
      // write a letter to them: address and reference filled in
      await js(`document.querySelector('[data-action=ctLetter]').click()`); await wait(900);
      R.letter = await js(`(() => { const f = document.getElementById('letterForm').elements; return [f.toName.value, f.toAddress.value.replace(/\\n/g, ', '), f.yourRef.value]; })()`);
      await js(`document.querySelector('#letterForm [data-action=close]').click()`); await wait(300);
      // Documents has Log a phone call; reminders show the promise
      await js(`(b => { b.dataset.nav = 'reminders'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(700);
      R.reminders = await js(`document.getElementById('view').innerText.replace(/\\s+/g, ' ').match(/(Promised on a call[^·]{0,80})/) ? document.getElementById('view').innerText.replace(/\\s+/g, ' ').match(/(Promised on a call[^·]{0,80})/)[1] : ''`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
