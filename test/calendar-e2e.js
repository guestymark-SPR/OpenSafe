'use strict';
// 2.54 through the window: Home → Calendar: month grid, kinds, a day, add/edit an appointment, a letter's date, export.
// Run: xvfb-run -a npx electron --no-sandbox test/calendar-e2e.js <outDir>
const fs = require('fs'), os = require('os'), path = require('path');
const { app, dialog } = require('electron');
const OUT = process.argv.slice(2).find(a => a.startsWith('/')) || '/tmp/okshots/calendar';
fs.mkdirSync(OUT, { recursive: true });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oscal-'));
process.env.OPENSAFE_DATA_DIR = dir;
const { Store } = require('../src/store');
const iso = (d) => d.toISOString().slice(0, 10), now = new Date(), fwd = (n) => iso(new Date(now.getTime() + n * 864e5));
const month = iso(now).slice(0, 7), day = (n) => month + '-' + String(n).padStart(2, '0');
{
  const s = new Store(dir); s.load();
  s.saveRegular({ kind: 'bill', name: 'Rent', amount: 65000, every: 'month', next: day(1) });
  s.saveRegular({ kind: 'income', name: 'Pension', amount: 120000, every: 'month', next: day(15) });
  s.saveAppointment({ date: day(10), time: '14:00', title: 'Dentist', where: 'High St' });
  s.saveCase({ name: 'PIP claim' });
  const L = 'Department for Work and Pensions\n\nYour assessment will be on 10 December 2026 at 10am at Norcross.\n\nPlease bring photo ID.';
  const e = s.saveLibraryEntry({ kind: 'document', title: 'PIP assessment letter', from: 'DWP', docDate: day(2), caseName: 'PIP claim' });
  s.addLibraryFile(e.id, 'pip.txt', Buffer.from(L)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, L);
  s.saveAppointment({ date: fwd(3), time: '10:00', endTime: '11:00', title: 'PIP assessment', where: 'Norcross', caseName: 'PIP claim', libraryId: e.id, questions: 'How is mobility scored?\nCan I bring someone?', bring: 'Photo ID\nMedication list' });
  s.saveAppointment({ date: fwd(3), time: '10:30', title: 'Overlapping call' });
  s.save();
}
require('../src/main.js');
const icsOut = path.join(dir, 'out.ics');
const packOut = path.join(dir, 'pack.pdf');
dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: /pack/i.test(o.title) ? packOut : icsOut });
require('electron').shell.openPath = async () => '';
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
      await js(`document.querySelector('[data-nav=calendar]') ? document.querySelector('[data-nav=calendar]').click() : null`); await wait(300);
      await js(`(window.__go || null)`);
      R.pages = await js(`[...document.querySelectorAll('#nav .subnav button')].map(b => b.innerText.trim())`);
      R.title = await js(`document.querySelector('.calt') && document.querySelector('.calt').innerText`);
      await wait(700);
      R.cells = await js(`document.querySelectorAll('.calday').length`);
      R.chips = await js(`[...document.querySelectorAll('.calgrid .calchip')].map(c => c.innerText.replace(/\\s+/g, ' '))`);
      await js(`document.querySelector('.calday[data-d="${day(10)}"]').click()`); await wait(300);
      R.side = await js(`document.querySelector('.calside').innerText.replace(/\\s+/g, ' ')`);
      // hide bills: the Rent chip goes
      await js(`document.querySelector('[data-action=calKind][data-k=bill]').click()`); await wait(300);
      R.afterHide = await js(`[...document.querySelectorAll('.calgrid .calchip')].map(c => c.innerText.replace(/\\s+/g, ' '))`);
      await js(`document.querySelector('[data-action=calKind][data-k=bill]').click()`); await wait(300);
      // add an appointment through the form
      await fire('apptNew', { d: day(20) }); await wait(300);
      await js(`(f => { f.elements.title.value = 'PIP assessment'; f.elements.time.value = '10:00'; f.elements.endTime.value = '09:00'; f.requestSubmit(); })(document.getElementById('apForm'))`); await wait(300);
      R.badTime = await js(`document.getElementById('apErr').innerText`);
      await js(`(f => { f.elements.endTime.value = '11:00'; f.elements.where.value = 'Norcross'; f.requestSubmit(); })(document.getElementById('apForm'))`); await wait(1500);
      R.added = await js(`[...document.querySelectorAll('.calday[data-d="${day(20)}"] .calchip')].map(c => c.innerText)`);
      // click the chip: the form opens to edit
      await js(`document.querySelector('.calday[data-d="${day(20)}"] .calchip').click()`); await wait(300);
      R.editTitle = await js(`document.getElementById('apForm').elements.title.value`);
      await js(`document.querySelector('[data-action=close]').click()`); await wait(200);
      fs.writeFileSync(path.join(OUT, 'calendar.png'), (await win.webContents.capturePage()).toPNG());
      // next month and back
      await fire('calMove', { n: '1' }); await wait(800); R.next = await js(`document.querySelector('.calt').innerText`);
      await fire('calMove', { n: '0' }); await wait(800); R.back = await js(`document.querySelector('.calt').innerText`);
      // export
      await js(`window.keep.apptSave({ date: '${fwd(5)}', time: '10:00', endTime: '11:00', title: 'Tribunal', where: 'Norcross' })`);
      await fire('calIcs'); await wait(300);
      await js(`(f => { f.elements.bill.checked = true; f.requestSubmit(); })(document.getElementById('ciForm'))`); await wait(1500);
      const t = fs.existsSync(icsOut) ? fs.readFileSync(icsOut, 'utf8') : '';
      R.ics = { events: (t.match(/BEGIN:VEVENT/g) || []).length, tribunal: /SUMMARY:Tribunal/.test(t) && /DTSTART:\d{8}T100000/.test(t) && /LOCATION:Norcross/.test(t), rent: /SUMMARY:Rent −£650\.00/.test(t), noIncome: !/Pension/.test(t), name: /X-WR-CALNAME:OpenSafe\r\n/.test(t) };
      // week view: timed appointments as blocks, overlapping ones side by side
      await js(`window.keep.getData()`); await fire('calMove', { n: '0' }); await wait(300);
      await js(`document.querySelector('.calday[data-d="${fwd(3)}"]') && document.querySelector('.calday[data-d="${fwd(3)}"]').click()`); await wait(200);
      await fire('calMode', { m: 'week' }); await wait(1200);
      R.weekTitle = await js(`document.querySelector('.calt').innerText`);
      R.weekBlocks = await js(`[...document.querySelectorAll('.wkev')].map(b => b.style.left + '|' + b.style.width + '|' + b.innerText.replace(/\\s+/g, ' '))`);
      fs.writeFileSync(path.join(OUT, 'week.png'), (await win.webContents.capturePage()).toPNG());
      // the pack
      const pid = await js(`window.keep.getData().then(d => d.data.appointments.find(a => a.title === 'PIP assessment').id)`);
      await fire('apptPack', { id: pid }); await wait(400);
      R.packList = await js(`[...document.querySelectorAll('#pkForm input[name=att]')].map(i => i.checked)`);
      await js(`document.getElementById('pkForm').requestSubmit()`); await wait(4000);
      if (fs.existsSync(packOut)) { const { PDFDocument } = require('pdf-lib'); const doc = await PDFDocument.load(fs.readFileSync(packOut)); R.packPages = doc.getPageCount(); }
      await fire('calMode', { m: 'month' }); await wait(300);
      R.help = await js(`!!document.querySelector('.head h1') && document.querySelector('.head h1').innerText`);
      R.errors = await js(`window.__errs || []`);
    } catch (e) { R.fatal = e.stack; }
    fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(R, null, 2));
    app.exit(0);
  });
});
