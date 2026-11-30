'use strict';
// 2.27 through the window: the regrouped sidebar, hold-and-drag to reorder it (kept after a restart), hiding a
// section, text size (buttons and Ctrl +), animations off, reopening where you left off, Undo (button and Ctrl+Z,
// refused when something else changed since), and the copy made when dragging a file out.
// Run: xvfb-run -a npx electron --no-sandbox test/ease-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');
const { Store } = require('../src/store');

const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/ease-e2e';
fs.mkdirSync(OUT, { recursive: true });
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'osease-'));
const dir = path.join(root, 'data'); fs.mkdirSync(dir);
process.env.OPENSAFE_DATA_DIR = dir;
process.env.OPENSAFE_TEST_NO_OS_DRAG = '1';
let itemId, entryId;
{ const s = new Store(dir); s.load();
  itemId = s.saveAsset({ name: 'Cordless drill', category: 'Tools', purchasePrice: 89 }).id; s.saveAsset({ name: 'Kettle', purchasePrice: 30 });
  const e = s.saveLibraryEntry({ kind: 'document', title: 'Pension letter' }); s.addLibraryFile(e.id, 'pension letter.pdf', fs.readFileSync(path.join(__dirname, 'fixtures', 'library', 'text.pdf'))); entryId = e.id;
  s.importTransactions([{ key: 'k1', date: '2026-11-02', amount: -1200, description: 'Tesco' }], { bank: 'starling' }); s.save(); }
require('../src/main.js');

const wait = (ms) => new Promise(r => setTimeout(r, ms));
let started = false;
app.on('browser-window-created', (_e, win) => {
  if (started) return; started = true;
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code).catch(e => { throw new Error('Step failed: ' + code.slice(0, 160) + ' :: ' + e.message); });
    const shot = async (name) => { await wait(500); fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const navOrder = () => js(`[...document.querySelectorAll('#nav > *')].filter(x => !x.classList.contains('subnav')).filter(x => getComputedStyle(x).display !== 'none').map(x => x.textContent.trim().replace(/\\s+/g, ' '))`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      R.sidebar = await navOrder();
      // ---- hold Money, drag it above Things
      const box = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, h: r.height }; })()`);
      const from = await box('[data-hub=money]'), to = await box('[data-hub=things]');
      const send = (type, x, y) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: 1 });
      send('mouseMove', from.x, from.y); send('mouseDown', from.x, from.y); await wait(550);
      for (let i = 1; i <= 8; i++) { send('mouseMove', from.x, from.y + (to.y - 8 - from.y) * i / 8); await wait(40); }
      R.lifted = await js(`!!document.querySelector('.navlift')`);
      await shot('g1-dragging');
      send('mouseUp', from.x, to.y - 8); await wait(600);
      R.afterDrag = await navOrder();
      R.stillOnHome = await js(`document.querySelector('#view h1').textContent`);
      // ---- hide Packing lists from Settings, text size Large, animations off
      await js(`(b => { b.dataset.nav = 'settings'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(700);
      await js(`(() => { const c = document.querySelector('[data-navshow="n:trips"]'); c.checked = false; c.dispatchEvent(new Event('change')); })()`); await wait(300);
      await js(`document.querySelector('[data-hub=things]').click()`); await wait(500);
      R.tripsHidden = await js(`!document.querySelector('.hubtabs [data-nav=trips]') && !!document.querySelector('.hubtabs [data-nav=places]')`);
      await js(`(b => { b.dataset.nav = 'settings'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(500);
      await js(`document.querySelector('[data-action=zoom][data-f="1.15"]').click()`); await wait(800);
      R.zoomLarge = win.webContents.getZoomFactor();
      await shot('g2-settings');
      await js(`document.querySelector('[data-action=zoom][data-f="1"]').click()`); await wait(600);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: '=', modifiers: ['control'] }); win.webContents.sendInputEvent({ type: 'char', keyCode: '=', modifiers: ['control'] }); await wait(800);
      R.zoomCtrlPlus = win.webContents.getZoomFactor();
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: '0', modifiers: ['control'] }); await wait(800);
      R.zoomCtrl0 = win.webContents.getZoomFactor();
      R.animOn = await js(`document.body.classList.contains('anim')`);
      await js(`document.querySelector('[data-action=motion][data-m=off]').click()`); await wait(300);
      R.animOff = !(await js(`document.body.classList.contains('anim')`));
      // ---- Undo: delete an item, then Undo on the message
      await js(`(b => { b.dataset.nav = 'items'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      await js(`keep.deleteAsset(${JSON.stringify(itemId)}).then(() => 1)`); await wait(500);
      R.undoToast = await js(`document.getElementById('toast').innerText.replace(/\\s+/g, ' ')`);
      await shot('g3-undo');
      await js(`document.querySelector('#toast .undo').click()`); await wait(900);
      R.afterUndo = await js(`document.getElementById('toast').innerText`);
      { const s = new Store(dir); s.load(); R.itemBack = s.data.assets.some(a => a.id === itemId) && !s.data.bin.some(b => b.asset.id === itemId); }
      // ---- Ctrl+Z after changing a category
      const st0 = new Store(dir); st0.load(); const tx = st0.data.budget.transactions[0], was = tx.categoryId, groc = st0.data.budget.categories.find(c => c.name === (tx.categoryId === st0.data.budget.categories.find(x => x.name === 'Other').id ? 'Gifts' : 'Other')).id; // a category it isn't in already (well-known shops get one on import)
      await js(`keep.budgetTxCategory([${JSON.stringify(tx.id)}], ${JSON.stringify(groc)}, '').then(() => 1)`); await wait(400);
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'z', modifiers: ['control'] }); await wait(900);
      { const s = new Store(dir); s.load(); R.ctrlZ = s.data.budget.transactions[0].categoryId === was; }
      // ---- refused when something else changed in between
      await js(`keep.budgetTxCategory([${JSON.stringify(tx.id)}], ${JSON.stringify(groc)}, '').then(() => 1)`); await wait(300);
      await js(`keep.budgetSettings({ buffer: 100 }).then(() => 1)`); await wait(300);
      R.refused = await js(`keep.undo().then(() => 'undone', e => e.message)`);
      // ---- drag out: the copy handed to Windows
      await js(`keep.dragOut(${JSON.stringify(entryId)}, '')`); await wait(1000);
      const tmp = path.join(app.getPath('temp'), 'OpenSafe drag-out');
      R.dragCopy = fs.existsSync(tmp) ? fs.readdirSync(tmp).flatMap(d => fs.readdirSync(path.join(tmp, d))) : [];
      await js(`(b => { b.dataset.nav = 'docs'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      R.dragHandle = await js(`!!document.querySelector('tr[data-lib] .dragout[draggable]')`);
      await shot('g4-docs');
      // ---- reopen where you left off: Bills & budget, Plan tab; restart the window
      await js(`(b => { b.dataset.nav = 'budget'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(500);
      await js(`[...document.querySelectorAll('[data-action=bTab]')].find(x => x.dataset.t === 'reports').click()`); await wait(500);
      win.webContents.reload(); await new Promise(r => win.webContents.once('did-finish-load', r)); await wait(1800);
      R.afterRestart = await js(`[document.querySelector('#view h1').textContent, (document.querySelector('.tabs button.on') || {}).textContent]`);
      R.orderAfterRestart = await navOrder();
      // ---- back to the standard sidebar
      await js(`(b => { b.dataset.nav = 'settings'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(600);
      await js(`document.querySelector('#sidebarCard [data-action=navReset]').click()`); await wait(500);
      R.reset = JSON.stringify(await navOrder()) === JSON.stringify(R.sidebar);
      fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
      console.log(JSON.stringify(R, null, 2));
    } catch (err) { console.error('E2E FAILED:', err); fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(Object.assign(R, { error: String(err) }), null, 2)); process.exitCode = 1; }
    app.exit(process.exitCode || 0);
  });
});
