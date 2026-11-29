'use strict';
// 2.38 through the window: the Cases page and New case, New → Case…, the pages of the section listed under it in
// the sidebar, back and forward (buttons, Alt+arrows, mouse side buttons), Ctrl+1–5, Home quick actions and
// recently opened.
// Run: xvfb-run -a npx electron --no-sandbox test/nav-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app, dialog, shell } = require('electron');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/nav';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'osnav-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
dialog.showMessageBox = async () => ({ response: 0 });
shell.openPath = async () => '';
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  s.saveAsset({ name: 'Harley Low Rider S', category: 'Vehicles' });
  s.saveLibraryEntry({ kind: 'document', title: 'Council tax bill', from: 'Council', docDate: '2026-04-01' });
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
    const key = async (keyCode, modifiers) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers }); await wait(500); };
    const view = () => js(`(document.querySelector('#view h1') || {}).innerText || ''`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await js(`localStorage.removeItem('recentOpen'); 1`);
      // Home: quick actions
      R.quick = await js(`[...document.querySelectorAll('.quickbar .btn')].map(b => b.innerText.trim())`);
      await shot('n1-home');
      // Paperwork: the pages under it in the sidebar, with Cases
      await js(`document.querySelector('#nav > button[data-hub=paperwork]').click()`); await wait(600);
      R.subnav = await js(`[...document.querySelectorAll('#nav .subnav button')].map(b => b.innerText.trim())`);
      R.subnavAfter = await js(`document.querySelector('#nav .subnav').previousElementSibling.dataset.hub`);
      await js(`[...document.querySelectorAll('#nav .subnav button')].find(b => b.innerText.trim() === 'Cases').click()`); await wait(600);
      R.casesPage = await view();
      R.casesEmpty = await js(`!!document.querySelector('#view .lead') && !!document.querySelector('.casecard.casenew')`);
      R.subOn = await js(`document.querySelector('#nav .subnav .on').innerText.trim()`);
      await shot('n2-cases-empty');
      // New case from the Cases page
      await js(`document.getElementById('casesNewBtn').click()`); await wait(400);
      await js(`(() => { const f = document.getElementById('caseForm').elements; f.name.value = 'Council tax appeal'; f.aim.value = 'Band reduced'; document.getElementById('caseForm').requestSubmit(); })()`); await wait(1500);
      R.afterNew = await view();
      R.backLink = await js(`(document.querySelector('#view .backline [data-nav]') || {}).innerText`);
      R.subOnCase = await js(`document.querySelector('#nav .subnav .on').innerText.trim()`);
      // New → Case… in the sidebar menu
      R.newMenu = await js(`[...document.querySelectorAll('.newmenu button')].map(b => b.innerText.trim().split('\\n')[0])`);
      await js(`document.querySelector('.newmenu [data-action=libCaseNew]').click()`); await wait(400);
      R.newMenuForm = await js(`!!document.getElementById('caseForm')`);
      await js(`document.querySelector('#modal [data-action=close]') && document.querySelector('#modal [data-action=close]').click()`); await wait(300);
      await key('Escape'); await wait(200);
      // back to Cases with the case card
      await js(`document.querySelector('#view .backline [data-nav]').click()`); await wait(600);
      R.cards = await js(`[...document.querySelectorAll('.casecard[data-case]')].map(c => c.dataset.case)`);
      await shot('n3-cases');
      // open an item and a document, then go back and forward
      await js(`document.querySelector('#nav > button[data-hub=things]').click()`); await wait(500);
      await js(`(b => { b.dataset.nav = 'items'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(500);
      await js(`document.querySelector('[data-open]').click()`); await wait(700);
      R.item = await view();
      await js(`document.querySelector('#nav > button[data-hub=paperwork]').click()`); await wait(500);
      await js(`(b => { b.dataset.nav = 'docs'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      await js(`(b => { b.dataset.action = 'libOpen'; b.dataset.lib = ${JSON.stringify('')} || ''; })(document.createElement('b')); 1`);
      await js(`document.querySelector('[data-lib]').click()`); await wait(900);
      R.doc = await js(`document.querySelector('#view').innerText.includes('Council tax bill')`);
      R.backEnabled = await js(`!document.getElementById('navBack').disabled`);
      await js(`document.getElementById('navBack').click()`); await wait(600);
      R.back1 = await view();
      await key('Left', ['alt']);
      R.back2 = await view();
      R.fwdEnabled = await js(`!document.getElementById('navFwd').disabled`);
      await key('Right', ['alt']);
      R.fwd1 = await view();
      // mouse side buttons (back = button 3)
      await js(`window.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true })); 1`); await wait(500);
      R.mouseBack = await view();
      await js(`window.dispatchEvent(new MouseEvent('mouseup', { button: 4, bubbles: true })); 1`); await wait(500);
      R.mouseFwd = await view();
      // Ctrl+4 → Money, Ctrl+1 → Home
      await key('4', ['control']); R.ctrl4 = await js(`document.querySelector('#nav > button.on').dataset.hub`);
      R.moneySub = await js(`[...document.querySelectorAll('#nav .subnav button')].length`);
      await key('1', ['control']); R.ctrl1 = await js(`document.querySelector('#nav > button.on').dataset.hub`);
      // recently opened on Home
      R.recent = await js(`[...document.querySelectorAll('.recentbar .chipbtn')].map(b => b.innerText.trim())`);
      await shot('n4-home-recent');
      await js(`document.querySelector('.recentbar .chipbtn').click()`); await wait(700);
      R.recentOpen = await view();
      // the switch in Settings turns the list off
      await js(`(b => { b.dataset.nav = 'settings'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(700);
      // the Settings tabs still show (Updates is on Look & layout)
      R.settingsTabs = await js(`[...document.querySelectorAll('.settingsbar .hubtabs button')].filter(b => b.offsetParent).map(b => b.innerText.trim())`);
      await js(`document.querySelector('.settingsbar [data-t=app]').click()`); await wait(500);
      R.updatesVisible = await js(`!!(document.getElementById('updMsg') || {}).offsetParent`);
      await js(`(c => { c.checked = false; c.dispatchEvent(new Event('change')); })(document.getElementById('subnavOn'))`); await wait(300);
      await js(`document.querySelector('#nav > button[data-hub=paperwork]').click()`); await wait(500);
      R.subnavOff = await js(`document.querySelectorAll('#nav .subnav').length`);
      await js(`localStorage.setItem('subnav', 'true'); 1`);
      // the sidebar order still saves only the five sections
      R.navKids = await js(`[...document.querySelectorAll('#nav > button[data-hub]')].length`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
