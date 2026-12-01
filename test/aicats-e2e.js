'use strict';
// 2.80 through the window: Transactions → "Secretary: suggest categories" (a stand-in for Ollama): payments with no
// category grouped by payee, a suggestion for each, a made-up category dropped, tick/untick, change one, "Next time"
// makes a rule, and nothing changes until you press the button.
// Run: xvfb-run -a npx electron --no-sandbox test/aicats-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/aicats';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'osaic-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  s.importTransactions([
    { key: 'a', date: '2026-10-28', amount: -800, description: 'Kpcatering — SumUp *kpcatering', type: 'SAMSUNG PAY' },
    { key: 'b', date: '2026-10-20', amount: -4000, description: 'WHIRLWIND PFS BIRMINGHAM', type: 'CONTACTLESS' },
    { key: 'c', date: '2026-10-27', amount: -3500, description: 'WHIRLWIND PFS BIRMINGHAM', type: 'CONTACTLESS' },
    { key: 'd', date: '2026-10-25', amount: -2500, description: 'J SMITH', type: 'FASTER PAYMENT' },
    { key: 'e', date: '2026-10-24', amount: -999, description: 'ZZ WIDGETS LTD', type: 'ONLINE PAYMENT' },
  ], { bank: 'starling', account: 'Starling' });
  for (const t of s.budget().transactions) t.categoryId = '';
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' };
  s.save();
}
const asked = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }] }));
    if (req.url === '/api/chat') {
      const u = JSON.parse(b).messages[1].content; asked.push(u);
      const lines = [...u.matchAll(/^(\d+)\. (.+)$/gm)].map(m => [+m[1], m[2]]);
      const items = lines.map(([n, l]) => /kpcatering/i.test(l) ? { n, category: 'Eating out', why: 'a food stall', rule: 'kpcatering' }
        : /WHIRLWIND/.test(l) ? { n, category: 'fuel and transport', why: 'a petrol station', rule: 'WHIRLWIND PFS' }
        : /ZZ WIDGETS/.test(l) ? { n, category: 'Snacks', why: 'made up', rule: 'NOT IN IT' }
        : { n, category: '', why: 'a person', rule: '' });
      res.write(JSON.stringify({ message: { content: JSON.stringify({ items }) }, done: false }) + '\n');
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
    const cats = () => js(`window.keep.getData().then(d => d.data.budget.transactions.map(t => [t.description, (d.data.budget.categories.find(c => c.id === t.categoryId) || {}).name || '']).sort())`);
    const R = {};
    try {
      win.setSize(1320, 900); await wait(1500);
      await fire('bTab', { t: 'tx' }); await wait(600);
      await js(`(c => { if (c && !c.checked) c.click(); })(document.getElementById('bAll'))`); await wait(500);
      R.button = await js(`(b => b && b.innerText.trim())(document.querySelector('[data-action=bAiCats]'))`);
      await js(`document.querySelector('[data-action=bAiCats]').click()`);
      for (let i = 0; i < 30; i++) { if (await js(`!!document.querySelector('#acDlg .acrow')`)) break; await wait(400); }
      R.asked = asked.length; R.groupsSent = (asked[0] || '').match(/^\d+\. .+$/gm);
      R.rows = await js(`[...document.querySelectorAll('#acDlg .acrow')].map(r => [r.querySelector('input[name=pick]').checked, r.querySelector('.acdesc b').innerText, r.querySelector('select').selectedOptions[0].textContent, (r.querySelector('label.chk') || {}).innerText || ''])`);
      R.before = await cats();
      fs.writeFileSync(path.join(OUT, 'suggest.png'), (await win.webContents.capturePage()).toPNG());
      // change J SMITH to Gifts (ticks it), untick nothing else, then accept
      await js(`(r => { const s = r.querySelector('select'); s.value = [...s.options].find(o => o.textContent === 'Gifts').value; s.dispatchEvent(new Event('change', { bubbles: true })); })([...document.querySelectorAll('#acDlg .acrow')].find(r => /J SMITH/.test(r.innerText)))`); await wait(200);
      R.smithTicked = await js(`[...document.querySelectorAll('#acDlg .acrow')].find(r => /J SMITH/.test(r.innerText)).querySelector('input[name=pick]').checked`);
      await js(`document.getElementById('acDlg').requestSubmit()`); await wait(1500);
      R.after = await cats();
      R.rules = await js(`window.keep.getData().then(d => d.data.budget.rules.map(r => r.text))`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
