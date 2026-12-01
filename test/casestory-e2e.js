'use strict';
// 2.75 through the window, with a stand-in for Ollama: Cases → Find my cases (a new case from letters, emails and a
// call that belong together; one added to an existing case), then the case's story: where we are, what needs doing
// (Add as a step, tick done), waiting for, and the story with links that open each letter, email and call.
// Run: xvfb-run -a npx electron --no-sandbox test/casestory-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { app } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/casestory';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oscst-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
{
  const s = new Store(dir); s.load();
  s.saveCase({ name: 'PIP claim' });
  const doc = (o, text) => { const e = s.saveLibraryEntry(Object.assign({ kind: 'document' }, o)); const f = s.addLibraryFile(e.id, 'x.txt', Buffer.from(text)); s.setLibraryText(e.id, f.id, text); return e.id; };
  doc({ title: 'CMS calculation', from: 'Child Maintenance Service', docDate: '2026-09-01' }, 'We have calculated your child maintenance using your Army salary of £38,000. Payments start on 1 October 2026.');
  doc({ title: 'My request to recalculate', from: 'Child Maintenance Service', docDate: '2026-09-10', sent: true }, 'Please recalculate using my Armed Forces pension and EDP, not my old Army salary.');
  const m = s.saveLibraryEntry({ kind: 'data', title: 'CMS: evidence needed', from: 'CMS', docDate: '2026-11-20', email: { subject: 'Evidence needed', addr: 'cms@example.gov.uk', at: '2026-11-20T09:00:00Z' }, seen: true });
  const mf = s.addLibraryFile(m.id, 'e.eml', Buffer.from('x')); s.setLibraryText(m.id, mf.id, 'Subject: Evidence needed\n\nPlease send evidence of your pension income within 14 days.');
  s.saveLibraryEntry({ kind: 'document', docType: 'Phone call', title: 'Call to CMS', from: 'CMS', docDate: '2026-11-25', notes: 'They said a decision will come in 4 weeks.', call: { direction: 'out', time: '10:00', person: 'Sam', promise: 'Decision in 4 weeks' } });
  doc({ title: 'PIP review form', from: 'DWP', docDate: '2026-10-01' }, 'Your Personal Independence Payment award is being reviewed. Fill in the form.');
  doc({ title: 'Tesco advert', from: 'Tesco', docDate: '2026-10-02' }, 'Clubcard prices this week on everything you love, come and see the offers in store today.');
  // already in a case: a pension letter with a reference; a loose email quoting that reference, and one from the same sender
  doc({ title: 'Pension award', from: 'Veterans UK', docDate: '2026-06-01', ref: 'D131728', caseName: 'Pension' }, 'Your Armed Forces pension award.');
  const pe = s.saveLibraryEntry({ kind: 'data', title: 'Illustrations', from: 'Pension Enquiries', email: { subject: 'RE: D131728 Mark Guest - Medical Discharge Illustrations', addr: 'pensionenquiries@forpen.co.uk', at: '2026-09-19T12:05:00Z' }, seen: true });
  const pf = s.addLibraryFile(pe.id, 'p.eml', Buffer.from('x')); s.setLibraryText(pe.id, pf.id, 'Your case D131728: illustrations prepared.');
  doc({ title: 'Veterans UK update', from: 'Veterans UK', docDate: '2026-11-02' }, 'An update on your claim, which we are still looking at for you this month.');
  s.data.settings.ai = { on: true, model: 'llama3.1:8b' }; s.data.settings.letterFrom = { name: 'Mark Guest' };
  s.save();
}
const asked = [];
const num = (u, re) => { const m = u.split('\n').filter(l => /^\[\d+\]/.test(l) && re.test(l)).map(l => Number(l.match(/^\[(\d+)\]/)[1])); return m; };
const srv = http.createServer((req, res) => {
  let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    if (req.url === '/api/version') return res.end(JSON.stringify({ version: '0.13.0' }));
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'llama3.1:8b', size: 1 }] }));
    if (req.url === '/api/chat') { const body = JSON.parse(b); const sys = body.messages[0].content, u = body.messages[1].content; let ans;
      if (/keeps "cases"/.test(sys)) { asked.push('find'); ans = { newCases: [{ name: 'CMS recalculation', why: 'All about the child maintenance calculation.', items: num(u, /CMS|Child Maintenance/) }, { name: 'Tesco', items: num(u, /Tesco/) }], addTo: [{ caseName: 'pip claim', items: num(u, /PIP/), why: 'The PIP review.' }, { caseName: 'No such case', items: [1] }] }; }
      else if (/"story"/.test(sys)) { asked.push('story'); const ns = num(u, /./); ans = { story: `CMS worked out the payments from the Army salary [${ns[0]}]. Mark asked them to use the pension and EDP instead [${ns[1]}]. They asked for evidence [${ns[2]}] and promised a decision in four weeks [${ns[3]}][99].`, where: `Waiting for CMS to decide on the recalculation [${ns[3]}].`, todo: [{ what: 'Send evidence of the pension income', by: '2026-12-04', who: 'me', refs: [ns[2]] }, { what: 'CMS to decide', by: '2026-12-23', who: 'them', refs: [ns[3], 99] }, { what: 'Bad date', by: '1999-01-01', who: 'me', refs: [] }], waiting: [{ what: 'A decision on the recalculation', since: '2026-11-25', refs: [ns[3]] }] }; }
      else ans = { summary: 'x' };
      res.write(JSON.stringify({ message: { content: JSON.stringify(ans) }, done: false }) + '\n'); return res.end(JSON.stringify({ message: { content: '' }, done: true }) + '\n'); }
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
    const nav = (v) => js(`(b => { b.dataset.nav = ${JSON.stringify(v)}; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`);
    const shot = async (n) => fs.writeFileSync(path.join(OUT, n), (await win.webContents.capturePage()).toPNG());
    const R = {};
    try {
      win.setSize(1360, 950); await wait(1500);
      await nav('cases'); await wait(500);
      await js(`document.querySelector('[data-action=casesFind]').click()`);
      for (let i = 0; i < 30; i++) { if (await js(`!!document.querySelector('#cfDlg .cfcase, #cfDlg .card.empty')`)) break; await wait(400); }
      R.proposals = await js(`[...document.querySelectorAll('#cfDlg .cfcase')].map(c => (c.querySelector('input[name^=name_]') || {}).value + ' | ' + c.querySelector('.cfh').innerText.trim() + ' | ' + [...c.querySelectorAll('.cfi .cft')].map(b => b.innerText.replace(/\\s+/g, ' ')).join(' / '))`);
      await shot('find.png');
      await js(`document.getElementById('cfDlg').requestSubmit()`);
      for (let i = 0; i < 40; i++) { await wait(500); if (await js(`document.querySelector('#view h1') && document.querySelector('#view h1').innerText.startsWith('Cases') && !document.querySelector('#cfDlg')`)) break; }
      await wait(1500);
      R.cases = await js(`window.keep.getData().then(d => d.data.library.filter(e => e.caseName).map(e => e.caseName + ': ' + e.title).sort())`);
      R.asked = asked.slice();
      await js(`(b => { b.dataset.action = 'libCaseOpen'; b.dataset.case = 'CMS recalculation'; document.body.append(b); b.click(); b.remove(); })(document.createElement('button'))`); await wait(800);
      R.story = await js(`(document.querySelector('.cstory') || {}).innerText`);
      R.refs = await js(`[...document.querySelectorAll('.cstory .sref')].map(a => a.innerText + ' ' + a.title)`);
      R.badRefGone = !/\[99\]|99/.test(await js(`document.querySelector('.cstory').innerText`));
      await shot('story.png');
      await js(`document.querySelector('.cstory [data-action=storyStep]').click()`); await wait(1000);
      R.plan = await js(`window.keep.getData().then(d => (d.data.caseList.find(c => c.name === 'CMS recalculation').plan || {}).tasks.map(t => t.text + ' | ' + t.due + ' | ' + t.who))`);
      await js(`(c => { c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })(document.querySelector('[data-storytodo="0"]'))`); await wait(1000);
      R.ticked = await js(`document.querySelector('.cstodo li').className`);
      await js(`document.querySelector('.cstory .sref').click()`); await wait(800);
      R.opened = await js(`document.querySelector('#view h1').innerText`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    srv.close(); app.exit(0);
  });
});
