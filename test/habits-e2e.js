'use strict';
// 2.48 through the window: Money → Ways to save shows your spending habits and tips; "Not for me" hides a tip;
// the secretary (a stand-in for Ollama) gets the habits and answers in its own window.
// Run: xvfb-run -a npx electron --no-sandbox test/habits-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/habits';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oshab-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const iso = (d) => d.toISOString().slice(0, 10);
{
  const s = new Store(dir); s.load();
  const b = s.budget(); const id = (n) => b.categories.find(c => c.name === n).id; let k = 0;
  const add = (date, amount, description, cat) => b.transactions.push({ id: 't' + (++k), key: 'k' + k, importId: 'x', account: 'Starling', date, amount, description, type: '', bankCategory: '', categoryId: cat ? id(cat) : '', billId: '', caseName: '', note: '' });
  const now = new Date(); const mk = (back) => { const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - back, 1)); return iso(d).slice(0, 7); };
  for (const m of [mk(3), mk(2), mk(1)]) {
    add(m + '-01', 150000, 'VETERANS UK', 'Income');
    for (const d of ['02', '03', '04', '05', '06', '15', '22']) add(`${m}-${d}`, -2500, 'TESCO STORES 22' + d, 'Groceries');
    for (const d of ['07', '09', '11', '12', '14', '16', '19', '21', '23', '25', '26', '28']) add(`${m}-${d}`, -900, 'TESCO EXPRESS', 'Groceries');
    for (const d of ['02', '03', '04', '05', '06']) add(`${m}-${d}`, -1800, 'JUST EAT', 'Eating out');
  }
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' };
  s.save();
}
let asked = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 4900000000 }] }));
    if (req.url === '/api/chat') { const body = JSON.parse(b); asked.push(body.messages.map(m => m.content).join('\n---\n'));
      res.write(JSON.stringify({ message: { role: 'assistant', content: '1. **Takeaways**: cut from 5 to 3 a month, about £432 a year.' }, done: false }) + '\n');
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
    const shot = async (n) => { await wait(500); fs.writeFileSync(path.join(OUT, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    try {
      win.setSize(1320, 1000); await wait(1500);
      await fire('bTab', { t: 'save' }); await wait(900);
      R.head = await js(`(document.querySelector('.habitshead') || {}).innerText`);
      R.tips = await js(`[...document.querySelectorAll('.habittip')].map(t => t.querySelector('b').innerText + ' | ' + ((t.querySelector('.pill') || {}).innerText || ''))`);
      R.usual = await js(`[...document.querySelectorAll('.habitgrid tbody tr')].map(r => r.innerText.replace(/\\s+/g, ' ')).slice(0, 8)`);
      await shot('h1-habits');
      await js(`document.querySelector('.habittip [data-action=bTipHide]').click()`); await wait(900);
      R.afterHide = await js(`document.querySelectorAll('.habittip').length`);
      await fire('bAiMoney'); await wait(300);
      let w = null; for (let i = 0; i < 50 && !w; i++) { const x = BrowserWindow.getAllWindows().filter(y => y !== win && !y.isDestroyed()).pop(); if (x && await x.webContents.executeJavaScript(`document.getElementById('status').classList.contains('hidden')`).catch(() => false)) w = x; else await wait(200); }
      R.answer = w ? await w.webContents.executeJavaScript(`document.getElementById('out').innerText`) : 'no window';
      R.prompt = (asked[0] || '').split('\n').filter(l => /Groceries|TESCO|week after|Usual month/.test(l)).slice(0, 6);
      if (w) w.close();
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
