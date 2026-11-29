'use strict';
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = '/tmp/okshots/cp'; fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oscp-')); process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
{ const s = new Store(dir); s.load();
  s.saveLibraryEntry({ kind: 'document', title: 'Yacht sailing joining Instructions', docDate: '2026-06-01' });
  s.saveLibraryEntry({ kind: 'document', title: '9.387 Cpl Guest', from: 'Ministry of Defence', docDate: '2026-05-01' });
  s.saveLibraryEntry({ kind: 'document', title: 'Additional Information Interim Awards', from: 'Veterans UK', docDate: '2026-04-01' });
  s.saveCase({ name: 'Armed Forces Compensation Claim', aim: 'Award' }); s.save(); }
require('../src/main.js');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => { if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (c) => win.webContents.executeJavaScript(c); const R = {};
    try { win.setSize(1320, 900); await wait(1500);
      await js(`(b => { b.dataset.action = 'libCaseOpen'; b.dataset.case = 'Armed Forces Compensation Claim'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(1000);
      await js(`(b => { b.dataset.action = 'libCaseAdd'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(800);
      R.rows = await js(`[...document.querySelectorAll('.cprow')].map(r => { const i = r.querySelector('input').getBoundingClientRect(), s = r.querySelector('span').getBoundingClientRect(); return [Math.round(i.width), Math.round(s.width), Math.round(r.getBoundingClientRect().height)]; })`);
      fs.writeFileSync(OUT + '/cp.png', (await win.webContents.capturePage()).toPNG());
      await js(`document.querySelector('.cprow input').click()`); R.ticked = await js(`document.querySelector('.cprow input').checked`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(OUT + '/result.json', JSON.stringify(R)); app.exit(0); }); });
