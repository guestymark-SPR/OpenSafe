'use strict';
// 2.44 through the window: key points on the letter and the case timeline (hide one), and the secretary with a
// stand-in for Ollama on this PC: set up (download the model, turn it on), Explain this letter, Draft a reply,
// Brief me on the case, and Ask the secretary.
// Run: xvfb-run -a npx electron --no-sandbox test/secretary-e2e.js <outDir>
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { app, BrowserWindow } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/secretary';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ossec-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const LETTER = `Veterans UK\nDate: 10 November 2026\nOur reference: AFCS/2026/88123\n\nDear Mr Guest\n\nWe have now considered your claim and have decided to make an award at tariff level 12 for your knee injury. This means you will receive a lump sum of £15,500.\n\nWe need more information about your back condition. Please send copies of your hospital letters within 28 days of the date of this letter.\n\nYour medical assessment is booked for 14 January 2027 at 10am at Norcross.\n\nIf you disagree with this decision you can ask us to look at it again. You must do this within one month of the date of this letter.`;
let letterId;
{
  const s = new Store(dir); s.load();
  s.saveAsset({ name: 'Harley Low Rider S' });
  const e = s.saveLibraryEntry({ kind: 'document', title: 'AFCS award', from: 'Veterans UK', docDate: '2026-11-10', ref: 'AFCS/2026/88123', caseName: 'Armed Forces Compensation Claim' });
  s.addLibraryFile(e.id, 'award.txt', Buffer.from(LETTER)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, LETTER);
  letterId = e.id;
  s.data.settings.letterFrom = { name: 'Mark Guest', address: '1 High Street\nSheldon', phone: '', email: '' };
  s.save();
}
// a stand-in for Ollama on this PC
let have = [], asked = [];
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', async () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: have.map(n => ({ name: n, size: 4900000000 })) }));
    if (req.url === '/api/pull') { const total = 4900000000; for (const c of [0.25, 0.6, 1]) { res.write(JSON.stringify({ status: 'pulling abc', total, completed: Math.round(total * c) }) + '\n'); await new Promise(r => setTimeout(r, 150)); } have.push(JSON.parse(b).model); return res.end(JSON.stringify({ status: 'success' }) + '\n'); }
    if (req.url === '/api/chat') {
      const body = JSON.parse(b); asked.push(body.messages[1].content.slice(0, 400));
      const u = body.messages[1].content;
      const answer = /Write the body of the reply/.test(u) ? 'Thank you for your letter of 10 November 2026 (reference AFCS/2026/88123).\n\nI would like you to look at your decision again. [Explain why the tariff level should be higher.]\n\nPlease reply within 14 days.'
        : /Brief/.test(u) ? '**Where it stands:** an award was made at tariff level 12 [1].\n\n- Send hospital letters by 8 December 2026 [1].\n- Medical assessment on 14 January 2027 [1].'
        : /Question:/.test(u) ? 'They awarded tariff level 12 [1].'
        : '1. What it is: a decision on your AFCS claim [1].\n2. What they decided: "an award at tariff level 12" [1].';
      for (const w of answer.match(/.{1,25}/gs)) { res.write(JSON.stringify({ message: { role: 'assistant', content: w }, done: false }) + '\n'); await new Promise(r => setTimeout(r, 20)); }
      return res.end(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true }) + '\n');
    }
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
    const shot = async (n) => { await wait(600); fs.writeFileSync(path.join(OUT, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const fire = (a, d = {}) => js(`(b => { b.dataset.action = ${JSON.stringify(a)}; Object.assign(b.dataset, ${JSON.stringify(d)}); document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const R = {};
    // the secretary's own window (the newest one that isn't the main window), once its answer is in
    const secWin = async () => { for (let i = 0; i < 60; i++) { const w = BrowserWindow.getAllWindows().filter(x => x !== win && !x.isDestroyed()).pop(); if (w) { const done = await w.webContents.executeJavaScript(`document.getElementById('status').classList.contains('hidden')`).catch(() => false); if (done) return w; } await wait(200); } throw new Error('no secretary window'); };
    const sjs = (w, code) => w.webContents.executeJavaScript(code);
    const sshot = async (w, n) => { await wait(400); fs.writeFileSync(path.join(OUT, n + '.png'), (await w.webContents.capturePage()).toPNG()); };
    try {
      win.setSize(1320, 900); await wait(1500);
      // key points on the letter
      await fire('libOpen', { lib: letterId }); await wait(900);
      R.points = await js(`[...document.querySelectorAll('.kpcard .kpts li')].map(l => l.innerText.replace(/\\s+/g, ' ').replace(/ Hide$/, '').slice(0, 90))`);
      await shot('k1-letter');
      // before set-up: asks to set it up
      await fire('aiExplain', { id: letterId }); await wait(800);
      R.notSetUp = await js(`(document.querySelector('#modal h2') || {}).innerText`);
      await fire('aiSetup'); await wait(1200);
      R.card1 = await js(`document.getElementById('aiBody').innerText.replace(/\\s+/g, ' ').slice(380, 900)`);
      await js(`document.querySelector('[data-action=aiPullBtn]').click()`); await wait(1500);
      R.card2 = await js(`document.getElementById('aiBody').innerText.replace(/\\s+/g, ' ').slice(380, 900)`);
      await js(`(c => { c.checked = true; c.dispatchEvent(new Event('change')); })(document.getElementById('aiOn'))`); await wait(800);
      await shot('k2-settings');
      // explain
      await fire('libOpen', { lib: letterId }); await wait(800);
      R.menu = await js(`[...document.querySelectorAll('[data-action=aiExplain], [data-action=aiReply], [data-action=aiCase]')].map(b => b.innerText.trim())`);
      await fire('aiExplain', { id: letterId }); await wait(400);
      R.mainFreeWhileWorking = await js(`!document.querySelector('#modal:not(.hidden) .dialog')`);
      let w = await secWin();
      R.windows = BrowserWindow.getAllWindows().length;
      R.secTitle = w.getTitle();
      R.explain = await sjs(w, `document.getElementById('out').innerText`);
      R.links = await sjs(w, `document.querySelectorAll('#out a[data-open]').length`);
      R.sources = await sjs(w, `document.getElementById('src').innerText.replace(/\\s+/g, ' ')`);
      await sshot(w, 'k3-explain-window');
      await sjs(w, `document.getElementById('save').click()`); await wait(800);
      R.savedNote = await js(`window.keep.getData().then(d => d.data.library.find(e => e.title === 'AFCS award').notes.slice(0, 60))`);
      // a [1] link opens the letter in the main window
      await fire('libCaseOpen', { case: 'Armed Forces Compensation Claim' }); await wait(600);
      await sjs(w, `document.querySelector('#out a[data-open]').click()`); await wait(800);
      R.openedInMain = await js(`document.querySelector('#view h1') && document.querySelector('#view h1').innerText`);
      w.close(); await wait(300);
      // draft a reply
      await fire('aiReply', { id: letterId }); await wait(500);
      await js(`(() => { const f = document.getElementById('aiReplyForm'); f.elements.aim.selectedIndex = 1; f.elements.points.value = 'my knee needs surgery'; f.requestSubmit(); })()`); await wait(400);
      w = await secWin();
      await sjs(w, `document.getElementById('letter').click()`); await wait(1500);
      w.close();
      R.letter = await js(`(() => { const f = document.getElementById('letterForm'); return f ? { to: f.elements.toName.value, body: f.elements.body.value.slice(0, 160) } : (document.querySelector('#modal') || {}).innerText; })()`);
      R.replyPrompt = asked[asked.length - 1];
      await shot('k4-draft');
      await fire('close'); await wait(300);
      // case: brief me; key points on the timeline; hide one
      await fire('libCaseOpen', { case: 'Armed Forces Compensation Claim' }); await wait(1500);
      R.timeline = await js(`[...document.querySelectorAll('.timeline .kpts li')].length`);
      R.said = await js(`(document.querySelector('.casesum') || {}).innerText.includes("What they've said")`);
      await js(`document.querySelector('.timeline .kpts [data-action=kpHide]').click()`); await wait(1500);
      R.timelineAfterHide = await js(`[...document.querySelectorAll('.timeline .kpts li')].length`);
      await fire('aiCase', { case: 'Armed Forces Compensation Claim', mode: 'caseBrief' }); await wait(300);
      w = await secWin();
      R.brief = await sjs(w, `document.getElementById('out').innerHTML.slice(0, 300)`);
      await sshot(w, 'k5-brief-window');
      w.close(); await wait(300);
      // ask
      await fire('libAsk', {}); await wait(500);
      await js(`(() => { const f = document.getElementById('askForm'); f.elements.q.value = 'what tariff level did they award'; document.getElementById('askAi').click(); })()`); await wait(300);
      w = await secWin();
      R.ask = await sjs(w, `document.getElementById('out').innerText`);
      w.close();
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
