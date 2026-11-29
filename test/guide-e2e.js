'use strict';
// 2.28 through the window: the getting-started guide (ticks itself, hides), "?" by each page heading and the words
// that explain themselves, Ctrl+K (pages, things and actions), the shortcuts list (?), Ctrl+S saving a form,
// Ctrl+I, errors with "Copy details", screen-reader labels and tabs, Tab kept inside a form, Alt+Down on the
// sidebar, and simple mode.
// Run: xvfb-run -a npx electron --no-sandbox test/guide-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, clipboard } = require('electron');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/guide-e2e';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'osguide-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
process.env.OPENSAFE_TEST_NO_OS_DRAG = '1';
{ const s = new Store(dir); s.load();
  s.saveAsset({ name: 'Cordless drill', category: 'Tools', purchasePrice: 89 }); s.saveAsset({ name: 'Kettle', brand: 'Russell Hobbs', purchasePrice: 30 });
  s.save(); }
require('../src/main.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code).catch(e => { throw new Error('Step failed: ' + code.slice(0, 160) + ' :: ' + e.message); });
    const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const key = async (keyCode, modifiers = [], char = false) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); if (char) win.webContents.sendInputEvent({ type: 'char', keyCode, modifiers }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await wait(250); };
    const typeText = async (t) => { for (const ch of t) win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await wait(300); };
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      // ---- getting started
      R.gsShown = await js(`!!document.getElementById('gettingStarted')`);
      R.gsCount = await js(`document.querySelector('#gettingStarted .meta').textContent`);
      R.gsDone = await js(`[...document.querySelectorAll('.gstep.done b')].map(b => b.textContent)`);
      await shot('h1-home');
      // add a third item: the first step ticks itself
      await js(`keep.saveAsset({ name: 'Laptop', purchasePrice: 900 }).then(() => 1)`); await wait(300);
      win.webContents.reload(); await new Promise(r => win.webContents.once('did-finish-load', r)); await wait(1500);
      R.gsAfterItem = await js(`document.querySelector('#gettingStarted .meta').textContent`);
      await js(`[...document.querySelectorAll('.gstep')].find(b => /insurance/.test(b.textContent)).click()`); await wait(600);
      R.stepGoes = await js(`document.querySelector('#view h1').firstChild.textContent`);
      // ---- "?" by the heading, and the words that explain themselves
      R.helpBtn = await js(`!!document.querySelector('.head h1 .helpq[aria-label]')`);
      await js(`document.querySelector('.helpq').click()`); await wait(400);
      R.helpText = await js(`document.querySelector('#modal h2').textContent + ' | ' + document.querySelector('#modal .db p').textContent.slice(0, 60)`);
      R.dialogLabelled = await js(`document.getElementById('modal').getAttribute('aria-labelledby') === document.querySelector('#modal h2').id`);
      await shot('h2-help');
      // Tab stays inside the message
      for (let i = 0; i < 5; i++) await key('Tab');
      R.focusInside = await js(`document.getElementById('modal').contains(document.activeElement)`);
      await key('Escape'); await wait(300);
      await js(`(b => { b.dataset.nav = 'dashboard'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(500);
      R.terms = await js(`[...document.querySelectorAll('abbr.term')].map(a => a.textContent)`);
      // ---- ? = the shortcuts list
      await js(`document.activeElement.blur()`);
      await key('?', [], true); await wait(400);
      R.shortcuts = await js(`document.querySelector('#modal h2') && document.querySelector('#modal h2').textContent`);
      R.shortcutsN = await js(`document.querySelectorAll('#modal .kbd').length`);
      await shot('h3-shortcuts');
      await key('Escape'); await wait(300);
      // ---- Ctrl+K: find an item by its brand, Enter opens it
      await key('k', ['control']); await wait(400);
      R.palette = await js(`!!document.getElementById('palette') && document.activeElement.id`);
      await typeText('russell');
      R.paletteTop = await js(`document.querySelector('.pitem.on b').textContent`);
      await shot('h4-palette');
      await key('Return'); await wait(700);
      R.opened = await js(`document.querySelector('#view h1').firstChild.textContent`);
      // Ctrl+K: an action (Add a savings goal), then Ctrl+S saves the form
      await key('k', ['control']); await typeText('savings goal'); await key('Return'); await wait(700);
      R.goalForm = await js(`!!document.querySelector('#modal form')`);
      await js(`(() => { const f = document.querySelector('#modal form'); const n = f.querySelector('[name=name]'); n.value = 'Holiday'; const t = f.querySelector('[name=target]'); t.value = '600'; return 1; })()`);
      await key('s', ['control']); await wait(900);
      { const s = new Store(dir); s.load(); R.goalSaved = (s.data.budget.goals || []).map(g => [g.name, g.target]); }
      R.formClosed = await js(`document.getElementById('modal').classList.contains('hidden')`);
      // ---- Ctrl+I: import a statement
      await key('i', ['control']); await wait(700);
      R.ctrlI = await js(`[document.querySelector('#view h1').firstChild.textContent, document.querySelector('#modal h2') && document.querySelector('#modal h2').textContent]`);
      await key('Escape'); await wait(300);
      // ---- an error: plain words, and Copy details
      await js(`keep.undo().catch(() => 1)`); // nothing to undo
      await key('k', ['control']); await typeText('undo the last'); await key('Return'); await wait(600);
      R.errToast = await js(`document.getElementById('toast').textContent`);
      await js(`document.querySelector('#toast .undo').click()`); await wait(500);
      R.copyBtn = await js(`document.querySelector('#toast .undo').textContent`);
      R.copied = String((await clipboard.readText()) || '').split('\n');
      await shot('h5-error');
      // ---- screen readers: tabs, current page, icon buttons named
      R.tabs = await js(`[document.querySelector('.tabs').getAttribute('role'), [...document.querySelectorAll('.tabs [role=tab]')].filter(b => b.getAttribute('aria-selected') === 'true').length]`);
      R.current = await js(`document.querySelector('#nav [aria-current=page]').dataset.hub`);
      R.unnamedButtons = await js(`[...document.querySelectorAll('#view button')].filter(b => b.offsetParent && !(b.textContent || '').trim() && !b.getAttribute('aria-label')).length`);
      R.iconsHidden = await js(`[...document.querySelectorAll('#view svg')].every(s => s.getAttribute('aria-hidden') === 'true' || s.getAttribute('role'))`);
      // ---- Alt+Down moves the sidebar section you're on
      const order = () => js(`[...document.querySelectorAll('#nav > button')].map(b => b.dataset.hub)`);
      const before = await order();
      await js(`document.querySelector('[data-hub=things]').focus()`);
      await key('Down', ['alt']); await wait(300);
      const after = await order();
      R.altDown = [before.indexOf('things'), after.indexOf('things'), await js(`document.activeElement.dataset.hub`)];
      // ---- simple mode
      await js(`(b => { b.dataset.nav = 'settings'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      await js(`(() => { const c = document.getElementById('simpleOn'); c.checked = true; c.dispatchEvent(new Event('change')); })()`); await wait(500);
      R.simpleClass = await js(`document.body.classList.contains('simple')`);
      await js(`(b => { b.dataset.nav = 'budget'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      R.simpleTabs = await js(`[...document.querySelectorAll('.hubtabs [data-action=bTab]')].map(b => b.textContent)`);
      await js(`(b => { b.dataset.nav = 'data'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      R.simpleCards = await js(`['syncCard', 'watchCard'].map(id => { const c = document.getElementById(id); return c ? getComputedStyle(c).display : 'missing'; })`);
      await shot('h6-simple');
      win.webContents.reload(); await new Promise(r => win.webContents.once('did-finish-load', r)); await wait(1500);
      R.simpleKept = await js(`document.body.classList.contains('simple')`);
      // ---- hide the guide
      await js(`(b => { b.dataset.nav = 'dashboard'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(500);
      await js(`document.querySelector('[data-action=gsHide]').click()`); await wait(400);
      R.gsHidden = await js(`!document.getElementById('gettingStarted')`);
      fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
      console.log(JSON.stringify(R, null, 2));
    } catch (err) { console.error('E2E FAILED:', err); fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(Object.assign(R, { error: String(err) }), null, 2)); process.exitCode = 1; }
    app.exit(process.exitCode || 0);
  });
});
