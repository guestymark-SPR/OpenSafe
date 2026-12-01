'use strict';
// 2.80 through the window: Get ready for a phone call (a stand-in for Ollama): from a case's Secretary menu and from a
// contact; the sheet (number, references, last time, questions, have to hand) with [numbers] to the letters; a made-up
// reference is dropped; Copy; Start the call note fills a new call with the sheet.
// Run: xvfb-run -a npx electron --no-sandbox test/callprep-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/callprep';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oscp-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const ids = {};
{
  const s = new Store(dir); s.load(); s.saveCase({ name: 'CMS recalculation' });
  const add = (o, text) => { const e = s.saveLibraryEntry(Object.assign({ kind: 'document', caseName: 'CMS recalculation' }, o)); const f = s.addLibraryFile(e.id, 'x.txt', Buffer.from('x')); s.setLibraryText(e.id, f.id, text); return e.id; };
  ids.a = add({ title: 'Evidence needed', from: 'Child Maintenance Service', docDate: '2026-11-20', ref: '1210385767' }, 'Dear Mr Guest, your case number is 1210385767. We need evidence of your pension income within 14 days.');
  ids.c = s.saveLibraryEntry({ kind: 'document', docType: 'Phone call', title: 'Call to CMS', from: 'Child Maintenance Service', caseName: 'CMS recalculation', docDate: '2026-11-25', notes: 'Spoke to Dave. He said the pension evidence would be looked at within 10 working days.', call: { direction: 'out' } }).id;
  s.saveContact({ name: 'Child Maintenance Service', phone: '0800 171 2345', myRef: '121038576702' });
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' }; s.data.settings.letterFrom = { name: 'Mark Guest' };
  s.save();
}
const asked = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }] }));
    if (req.url === '/api/chat') {
      const u = JSON.parse(b).messages[1].content; asked.push(u);
      const ans = { purpose: 'Find out when the pension evidence will be looked at.', opening: 'Hello, I\'m Mark Guest, case number 1210385767, calling about my pension evidence.',
        references: [{ label: 'CMS case number', value: '1210385767', from: 1 }, { label: 'Your reference', value: '121038576702', from: 0 }, { label: 'Made up', value: '99999999', from: 1 }],
        lastTime: [{ text: 'Dave said it would be looked at within 10 working days.', from: 2 }], ask: [{ text: 'Has my pension evidence been looked at yet?', from: 2 }, { text: 'When will I hear?', from: 0 }],
        haveReady: [{ text: 'The letter of 20 November 2026', from: 1 }] };
      res.write(JSON.stringify({ message: { content: JSON.stringify(ans) }, done: false }) + '\n');
      return res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n'); }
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
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await js(`(b => { b.dataset.nav = 'cases'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(400);
      await fire('libCaseOpen', { case: 'CMS recalculation' }); await wait(800);
      // from the case's Secretary menu
      R.menu = await js(`!!document.querySelector('.menu [data-action=callPrep][data-case]')`);
      await fire('callPrep', { case: 'CMS recalculation' }); await wait(1500);
      R.who = await js(`document.getElementById('cpForm').elements.who.value`);
      await js(`(f => { f.elements.aim.value = 'Find out when they will decide'; f.requestSubmit(); })(document.getElementById('cpForm'))`);
      for (let i = 0; i < 30; i++) { if (await js(`!!document.getElementById('cpSheet')`)) break; await wait(400); }
      R.sheet = await js(`document.getElementById('cpSheet').innerText.replace(/\\s+/g, ' ')`);
      R.links = await js(`[...document.querySelectorAll('#cpSheet .srcn')].map(a => a.innerText + ' ' + a.title)`);
      R.sentAim = /Find out when they will decide/.test(asked[0] || ''); R.sentKnown = /0800 171 2345/.test(asked[0] || '') && /121038576702/.test(asked[0] || '');
      fs.writeFileSync(path.join(OUT, 'sheet.png'), (await win.webContents.capturePage()).toPNG());
      await fire('cpLog'); await wait(800);
      R.noteForm = await js(`(f => f ? { from: f.elements.from && f.elements.from.value, notes: f.elements.notes && f.elements.notes.value, ref: f.elements.ref && f.elements.ref.value } : null)(document.querySelector('#modal form'))`);
      await fire('close'); await wait(300);
      // from the contact page
      await js(`(b => { b.dataset.nav = 'contacts'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(500);
      await fire('ctTimeline', { name: 'Child Maintenance Service' }); await wait(800);
      R.contactBtn = await js(`!!document.querySelector('[data-action=callPrep][data-who]')`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
