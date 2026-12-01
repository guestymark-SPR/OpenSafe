'use strict';
// 2.64 through the window: a letter's More → Read it aloud. With a stand-in Windows voice it shows the reading bar
// (pause, stop, voice, speed); with none it explains how to add one. The secretary window has Read aloud.
// Run: xvfb-run -a npx electron --no-sandbox test/read-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/read';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osread-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
let id;
{ const s = new Store(dir); s.load(); const e = s.saveLibraryEntry({ kind: 'document', title: 'PIP decision', from: 'DWP', docDate: '2026-11-20' }); const w = 'We have decided you are entitled to PIP [1]. Your award starts on 1 December 2026.'; s.addLibraryFile(e.id, 'l.txt', Buffer.from(w)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, w); id = e.id; s.save(); }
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
      win.setSize(1320, 950); await wait(1500);
      R.realVoices = await js(`speechSynthesis.getVoices().map(v => v.name + (v.localService ? ' (local)' : ''))`);
      await fire('libOpen', { lib: id }); await wait(600);
      R.menuItem = await js(`!!document.querySelector('#view [data-action=readLetter]')`);
      // no Windows voice: it explains how to add one
      await js(`speechSynthesis.getVoices = () => []; true`);
      await fire('readLetter', { id }); await wait(2200);
      R.noVoice = await js(`(document.querySelector('#modal:not(.hidden) .dialog') || {}).innerText`);
      await js(`document.querySelector('#modal [data-action=close]') && document.querySelector('#modal [data-action=close]').click()`); await wait(200);
      // a stand-in Windows voice: the bar, then stop
      await js(`window.__said = []; speechSynthesis.getVoices = () => [{ name: 'Microsoft Hazel - English (United Kingdom)', lang: 'en-GB', localService: true, voiceURI: 'hazel' }];
        speechSynthesis.speak = (u) => { window.__said.push([u.text, u.voice && u.voice.name, u.rate]); }; speechSynthesis.cancel = () => {}; true`);
      await fire('readLetter', { id }); await wait(800);
      R.said = await js(`window.__said`);
      R.bar = await js(`(document.getElementById('readbar') || {}).innerText`);
      fs.writeFileSync(path.join(OUT, 'bar.png'), (await win.webContents.capturePage()).toPNG());
      await js(`document.querySelector('#readbar [data-action=readStop]').click()`); await wait(300);
      R.barAfterStop = await js(`!!document.getElementById('readbar')`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
