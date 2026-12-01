'use strict';
const { friendly } = require('./friendly');
const { app, BrowserWindow, ipcMain, dialog, shell, protocol, Notification, Menu, Tray, clipboard, nativeTheme, nativeImage, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const QRCode = require('qrcode');
const { Store, STATUSES, CONDITIONS, DOC_TYPES, POLICY_TYPES, LIBRARY_DOC_TYPES, POST_METHODS, valueNow } = require('./store');
const { PhoneServer } = require('./phoneServer');
const { buildReportHtml } = require('./report');
const { buildClaimPack } = require('./claim');
const ocr = require('./ocr');
const phoneview = require('./phoneview');
const { buildLabelsHtml, buildPlaceLabelsHtml } = require('./labels');
const csv = require('./csv');
const recalls = require('./recalls');
const { buildListing } = require('./listing');
const { buildGrabListHtml } = require('./grablist');
const updater = require('./updater');
const firewall = require('./firewall');

app.setName('OpenSafe');
// UK date and number formats everywhere (date pickers, spellcheck)
app.commandLine.appendSwitch('lang', 'en-GB');
if (process.platform === 'win32') app.setAppUserModelId('com.guestymark.opensafe');

// Optional override for testing: OPENSAFE_DATA_DIR
const DATA_DIR = process.env.OPENSAFE_DATA_DIR || path.join(app.getPath('userData'), 'data');
// tests: each run also gets its own window storage (sidebar order, last page), so one test can't affect the next
if (process.env.OPENSAFE_DATA_DIR) app.setPath('userData', path.resolve(DATA_DIR) + '-window'); // next to the data folder, one per data folder

protocol.registerSchemesAsPrivileged([
  { scheme: 'keep', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);

let win = null;
let store = null;
let phone = null;
let pendingImport = null; // a .opensafe file opened while OpenSafe was locked
let sync = null;          // keeping two PCs in step (src/sync.js)
let syncTimer = null, syncPushTimer = null, syncAsking = false;
let watcher = null;       // a watched folder (src/watcher.js)
const OPEN_DIR = path.join(os.tmpdir(), 'OpenSafe-open'); // decrypted copies of documents you open
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.pdf': 'application/pdf' };

// Small, unencrypted preferences that are needed before unlocking (the colour theme).
const PREFS = path.join(DATA_DIR, 'prefs.json');
function readPrefs() { try { return JSON.parse(fs.readFileSync(PREFS, 'utf8')); } catch (_) { return {}; } }
function writePrefs(p) { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(PREFS, JSON.stringify(p, null, 2)); }
function applyTheme() { const t = readPrefs().theme; nativeTheme.themeSource = ['light', 'dark'].includes(t) ? t : 'system'; }

// Automatic backups: checked after unlocking and every hour while OpenSafe is open.
let backupTimer = null;
// ---------- reminders while OpenSafe is closed ----------
// With "Keep reminders running" on, OpenSafe starts with Windows (hidden, with --background), waits
// by the clock, and closing the window locks it instead of quitting. While locked it can't read
// encrypted items, so it keeps only the due dates (no names) in prefs.json; without password
// protection the names are kept too, as the data file itself isn't encrypted.
const STARTED_IN_BACKGROUND = process.argv.includes('--background');
let tray = null, quitting = false, bgTimer = null, scheduleTimer = null;
const bgEnabled = () => !!readPrefs().background;
const localISO = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayDiff = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
/** Bills & budget sums, worked out here so the window, the Monday summary and the tests all use the same ones. */
function budgetNow() {
  const B = budgetCalc, b = store.budget(), d = new Date(), today = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const ms = b.settings.monthStart, nowKey = B.periodOf(today, ms);
  const keys = new Set(b.transactions.map(t => B.periodOf(t.date, ms))); keys.add(nowKey); keys.add(B.nextKey(nowKey));
  const periods = {}, months = {};
  for (const k of keys) { periods[k] = B.period(k, ms); months[k] = B.monthSummary(b.transactions, b.categories, periods[k]); months[k].flex = B.flexSpent(b.transactions, b.categories, periods[k]); }
  const spentBy = (k) => (months[k] || (months[k] = B.monthSummary(b.transactions, b.categories, periods[k] = periods[k] || B.period(k, ms)))).by;
  const carried = Object.fromEntries([...keys].map(k => [k, B.carried(b.categories, k, spentBy)]));
  // balances and forecast
  const balances = B.accountBalances(b.transactions);
  const accounts = Object.entries(balances).map(([name, x]) => { const a = b.accounts[name] || {}; const kind = a.kind || 'current'; return { name, kind, forecast: a.forecast !== false && kind === 'current', remind: !a.noReminder, ...x }; });
  // accounts counted in the forecast: not one whose latest balance is a month or more older than its latest payment
  // (a balance read from an old or wrongly dated row), nor one whose statements stop six weeks or more before the newest
  const counted = accounts.filter(a => a.forecast);
  const newest = counted.reduce((m, a) => (a.latest || a.date) > m ? (a.latest || a.date) : m, '');
  const leftOut = [];
  const inF = counted.filter(a => {
    if (a.latest && B.addDays(a.date, 31) < a.latest) { leftOut.push({ name: a.name, date: a.date, why: 'balance' }); return false; }
    if (newest && B.addDays(a.date, 42) < newest) { leftOut.push({ name: a.name, date: a.date, why: 'old' }); return false; }
    return true;
  });
  let fc = null;
  if (inF.length) {
    const from = inF.reduce((m, a) => a.date < m ? a.date : m, '9999');
    const daily = b.settings.everyday ? B.dailySpend(b.transactions, b.categories, today) : 0;
    fc = B.forecast({ start: inF.reduce((t, a) => t + a.balance, 0), from, to: B.addDays(today > from ? today : from, 45), regular: b.regular, daily, buffer: b.settings.buffer, today });
    fc.daily = daily; fc.accounts = inF.map(a => a.name); fc.stale = Math.round((Date.parse(today) - Date.parse(from)) / 864e5);
    fc.mixedDates = inF.some(a => a.date !== from);
  }
  if (fc) fc.leftOut = leftOut;
  const found = B.findRegular(b.transactions, b.categories, b.regular, today).filter(f => !b.ignored.includes(f.key));
  // a found bill with no category gets a guess from its name (rent, council tax, a gym, a known shop…): it can be changed
  for (const f of found) if (!f.categoryId) { const n = require('./shops').guessCategory(f.name, f.kind); const c = n && b.categories.find(x => x.name.toLowerCase() === n.toLowerCase() && (f.kind === 'income' ? x.kind === 'income' : x.kind === 'spend')); if (c) { f.categoryId = c.id; f.guessed = true; } }
  // Today: safe to spend until payday, and what's due this week
  let safe = null;
  if (fc) { try { safe = B.safeToSpend({ start: fc.start, from: fc.from, regular: b.regular, daily: fc.daily, buffer: b.settings.buffer, today }); } catch (_) { safe = null; } }
  const week = B.dueSoon(b.regular, today, 7);
  // net worth: accounts, other savings and assets, belongings (if counted), minus debts
  const rates = store.data.settings.depreciation || {};
  const belongings = b.settings.belongings ? store.allAssets().filter(a => !['Sold', 'Disposed', 'Lost / Stolen', 'Given back', 'Borrowed'].includes(a.status)).reduce((t, a) => t + Math.round(valueNow(a, rates) * 100), 0) : 0;
  const nw = B.netWorth({ accounts, other: b.other, belongings, debts: b.debts });
  // the monthly note isn't a change of yours, so it doesn't stop an Undo
  if (accounts.length || b.other.length || b.debts.length) { const s0 = saveSeq; try { store.recordNetWorth(today.slice(0, 7), nw); } catch (_) {} if (lastUndo && lastUndo.after === s0) lastUndo.after = saveSeq; }
  const debts = B.debtPlan(b.debts, { extra: b.settings.debtExtra, order: b.settings.debtOrder, start: B.nextKey(today.slice(0, 7)) });
  // alerts: limits, the forecast, unusual payments, price rises in the last 30 days
  const s = months[nowKey], car = carried[nowKey] || {};
  const limits = b.categories.filter(c => c.kind === 'spend' && (c.limit || car[c.id])).map(c => ({ id: c.id, name: c.name, spent: (s.by || {})[c.id] || 0, limit: Math.max(0, (c.limit || 0) + (car[c.id] || 0)) }))
    .filter(x => x.limit && x.spent >= x.limit * 0.85).map(x => Object.assign(x, { over: x.spent > x.limit }));
  if (b.settings.style === 'flex' && b.settings.flexLimit && s.flex >= b.settings.flexLimit * 0.85) limits.push({ id: 'flex', name: 'Everyday spending', spent: s.flex, limit: b.settings.flexLimit, over: s.flex > b.settings.flexLimit });
  const since = B.addDays(today, -30);
  const rises = b.regular.flatMap(r => (r.history || []).filter(h => h.date >= since && h.to > h.from).map(h => ({ id: r.id, name: r.name, ...h })));
  const alerts = { limits, short: fc && fc.short ? { date: fc.short, low: fc.low, lowDate: fc.lowDate } : null, unusual: B.unusual(b.transactions, since), rises };
  const check = B.checkup(b, today, { periods, months, nowKey });
  check.doubles = check.doubles.filter(d => !b.dismissed.includes('dbl:' + d.b));
  if (check.fees.list) { check.fees.list = check.fees.list.filter(f => !b.dismissed.includes('fee:' + f.id)); check.fees.total = check.fees.list.reduce((t, f) => t + f.amount, 0); check.fees.perYear = check.days ? Math.round(check.fees.total * 365 / check.days) : 0; if (!check.fees.list.length) check.fees = []; }
  check.potential = (check.fees.perYear || 0) + check.small.reduce((t, g) => t + Math.round(g.perYear / 2), 0) + check.rising.reduce((t, r) => t + r.perYear, 0) + check.doubles.reduce((t, d) => t + d.amount, 0);
  check.made = { list: b.savingsMade.slice().reverse(), perYear: b.savingsMade.reduce((t, x) => t + x.perYear, 0) };
  let habits = null; try { habits = require('./habits').habits(b, today, b.tipsHidden || {}); } catch (_) { habits = null; }
  let tidy = []; try { tidy = store.tidyRegularNames(false); } catch (_) { tidy = []; }
  return { tidy, leftOut, safe, week, habits, today, nowKey, periods, months, carried, accounts, forecast: fc, found, check, sinking: B.sinking(b.regular, today), netWorth: nw, debts, alerts,
    flex: B.flexPlan(b, today, b.settings.flexLimit),
    plan: B.plan(b, today), goals: Object.fromEntries(b.goals.map(g => [g.id, B.goalStatus(g, b.transactions, today)])) };
}

function writeSchedule() {
  if (!store || store.isLocked()) return;
  const enc = store.isEncrypted();
  const entries = store.reminders(new Date(), 400).map(r => enc ? { date: r.date, kind: r.kind } : { date: r.date, kind: r.kind, label: `${r.kind}: ${r.assetName}` });
  // letters you sent that haven't had a reply (for the Monday summary)
  const rs = store.replyStatus(), lib = store.libraryView();
  const waiting = lib.filter(e => e.sent && rs[e.id] && !rs[e.id].replied).map(e => enc ? { sentOn: e.docDate || e.createdAt.slice(0, 10) } : { sentOn: e.docDate || e.createdAt.slice(0, 10), who: e.from || e.title });
  let budget = null;
  try {
    const a = budgetNow().alerts;
    budget = enc ? { short: !!a.short, limits: a.limits.length, unusual: a.unusual.length, rises: a.rises.length }
      : { short: a.short, limits: a.limits.map(x => ({ name: x.name, over: x.over })), unusual: a.unusual.length, rises: a.rises.map(r => ({ name: r.name, from: r.from, to: r.to })) };
  } catch (_) {}
  const p = readPrefs();
  p.schedule = { updatedAt: new Date().toISOString(), named: !enc, entries, waiting, budget };
  writePrefs(p);
}
function scheduleSoon() { clearTimeout(scheduleTimer); scheduleTimer = setTimeout(() => { try { writeSchedule(); } catch (_) {} }, 1500); }
function dueFromSchedule(today = localISO()) {
  const sch = readPrefs().schedule;
  return sch && Array.isArray(sch.entries) ? { named: !!sch.named, due: sch.entries.filter(e => dayDiff(today, e.date) <= 7 && dayDiff(today, e.date) >= -60) } : { named: false, due: [] };
}
function backgroundRemind(force) {
  if (!Notification.isSupported()) return;
  if (!force) weeklySummary(false);
  const today = localISO(), hour = new Date().getHours();
  const p = readPrefs();
  if (!force && (p.lastNotified === today || hour < 8 || hour >= 21)) return;
  if (store && !store.isLocked()) writeSchedule();
  const { named, due } = dueFromSchedule(today);
  if (!due.length) { if (force) new Notification({ title: 'OpenSafe', body: 'Nothing is due in the next 7 days.' }).show(); return; }
  const overdue = due.filter(e => e.date < today).length;
  const body = named
    ? due.slice(0, 3).map(e => `${e.label} (${e.date < today ? 'overdue' : e.date === today ? 'today' : ukShort(e.date)})`).join('\n') + (due.length > 3 ? `\n…and ${due.length - 3} more` : '')
    : `${due.length} thing${due.length === 1 ? ' is' : 's are'} due in the next 7 days${overdue ? ` (${overdue} overdue)` : ''}. Open OpenSafe to see ${due.length === 1 ? 'it' : 'them'}.`;
  const n = new Notification({ title: 'OpenSafe reminders', body });
  n.on('click', () => { showWindow(); if (win) win.webContents.once('did-finish-load', () => win.webContents.send('nav', 'reminders')); if (win && !win.webContents.isLoading()) win.webContents.send('nav', 'reminders'); });
  n.show();
  const q = readPrefs(); q.lastNotified = today; writePrefs(q);
}
/** Monday summary: one notification on Monday morning about the week ahead (on unless turned off). */
function weeklySummary(force) {
  if (!Notification.isSupported()) return false;
  const now = new Date(), today = localISO(now), p = readPrefs();
  if (p.weekly === false && !force) return false;
  if (!force && (now.getDay() !== 1 || p.lastWeekly === today || now.getHours() < 8 || now.getHours() >= 21)) return false;
  if (store && !store.isLocked()) writeSchedule();
  const text = summaryText(readPrefs().schedule, today);
  const n = new Notification({ title: 'OpenSafe: your week', body: text });
  n.on('click', () => { showWindow(); if (win) win.webContents.once('did-finish-load', () => win.webContents.send('nav', 'reminders')); if (win && !win.webContents.isLoading()) win.webContents.send('nav', 'reminders'); });
  n.show();
  const q = readPrefs(); q.lastWeekly = today; writePrefs(q);
  return true;
}
const ukShort = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
function showWindow() { if (win && !win.isDestroyed()) { win.show(); win.focus(); } else createWindow(); }
function ensureTray() {
  if (tray) return;
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'renderer', 'icon.png')).resize({ width: 16, height: 16 }));
  tray.setToolTip('OpenSafe');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open OpenSafe', click: showWindow },
    { label: 'Check reminders now', click: () => backgroundRemind(true) },
    { label: 'Show this week\'s summary', click: () => weeklySummary(true) },
    { type: 'separator' },
    { label: 'Quit OpenSafe', click: () => { quitting = true; app.quit(); } }
  ]));
  tray.on('click', showWindow);
}
function startBackground() {
  ensureTray();
  if (!bgTimer) bgTimer = setInterval(() => backgroundRemind(false), 30 * 60 * 1000);
  setTimeout(() => backgroundRemind(false), 60 * 1000);
}
function setBackground(on) {
  const p = readPrefs(); p.background = !!on; writePrefs(p);
  if (process.platform === 'win32' || process.platform === 'darwin') app.setLoginItemSettings({ openAtLogin: !!on, args: ['--background'] });
  if (on) { writeSchedule(); startBackground(); }
  else { if (tray) { tray.destroy(); tray = null; } clearInterval(bgTimer); bgTimer = null; }
  return !!on;
}

function checkAutoBackup() {
  if (!store || store.isLocked() || !store.autoBackupDue()) return;
  const r = store.runAutoBackup();
  if (!r.ok && Notification.isSupported()) new Notification({ title: 'OpenSafe backup didn\'t run', body: r.error }).show();
  notifyChanged();
}

function cleanOpenDir() { try { fs.rmSync(OPEN_DIR, { recursive: true, force: true }); } catch (_) { /* a file may still be open in another app */ } }

function sendSecurity() {
  if (win && !win.isDestroyed()) win.webContents.send('security:changed', store.securityState());
}

/** Everything that should happen once the data is readable (at start-up, or after unlocking). */
let backfillTimer = null;
// ---------- two PCs in step ----------
/** Copy files to or from the shared folder when it's clear which way (no reading of the data). */
function syncFiles() {
  if (!sync || !sync.enabled()) return null;
  const plan = sync.plan();
  if (plan.action === 'push' && sync._dataFile()) sync.push();
  else if (plan.action === 'pull') sync.pull();
  else if (plan.action === 'wait') sync.setError(plan.why);
  return plan;
}
function scheduleSyncPush() {
  clearTimeout(syncPushTimer);
  syncPushTimer = setTimeout(() => syncTick().catch(() => {}), 15000);
}
/** Read the copy just taken from the other PC (or lock, if its password setup differs). */
async function reloadAfterPull(secBefore) {
  const secAfter = fs.existsSync(store.securityFile) ? fs.readFileSync(store.securityFile, 'utf8') : null;
  if (!store.data) { sendSecurity(); return; } // still locked: it's read when unlocked
  if (secAfter === null) { store.keys = null; store.load(); }
  else if (secBefore !== null && secAfter === secBefore && !store.isLocked()) store.load();
  else { await lockAll(); return; }
  sync.afterLoad();
  readSoon();
  notifyChanged();
}
async function syncTick({ quiet = true } = {}) {
  if (!sync || !sync.enabled() || syncAsking) return sync ? sync.status() : null;
  try {
    const plan = sync.plan();
    if (plan.action === 'push') sync.push();
    else if (plan.action === 'pull') {
      const before = fs.existsSync(store.securityFile) ? fs.readFileSync(store.securityFile, 'utf8') : null;
      sync.pull();
      await reloadAfterPull(before);
      if (win && !win.isDestroyed()) win.webContents.send('toast', `Updated with the changes from ${(plan.by && plan.by.name) || 'your other PC'}`);
    } else if (plan.action === 'conflict' || plan.action === 'first') await askSync(plan);
    else if (plan.action === 'wait') { sync.setError(plan.why); if (!quiet) throw new Error(plan.why); }
    else if (sync.cfg.lastError) sync.setError('');
  } catch (e) {
    if (e.code !== 'WAIT') sync.setError(e.message); else sync.setError(e.message);
    if (!quiet) throw e;
  }
  notifyChanged();
  return sync.status();
}
/** Both PCs changed (or first time with things on both): ask which copy to keep. Nothing is lost either way. */
async function askSync(plan) {
  if (syncAsking || !win || win.isDestroyed()) { sync.cfg.conflict = true; sync._writeLocal(); return; }
  syncAsking = true;
  try {
    const other = (plan.by && plan.by.name) || 'your other PC';
    const when = plan.at ? new Date(plan.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    const c = await dialog.showMessageBox(win, {
      type: 'question', title: 'Two PCs', noLink: true, defaultId: 2, cancelId: 2,
      buttons: [`Use the copy from ${other}`, "Use this PC's copy", 'Decide later'],
      message: plan.action === 'first' ? `The shared folder already has an inventory from ${other}, and this PC has its own.` : `Things were changed on this PC and on ${other} since they were last in step.`,
      detail: `OpenSafe hands over the whole inventory rather than mixing the two, so choose which one to keep${when ? ` (${other}'s copy is from ${when})` : ''}.

The other one isn't lost: it's saved as a backup you can restore from Import & backup → Restore from a backup.`
    });
    if (c.response === 0) {
      store.backupTo(store.backupDir);
      const before = fs.existsSync(store.securityFile) ? fs.readFileSync(store.securityFile, 'utf8') : null;
      sync.pull();
      await reloadAfterPull(before);
    } else if (c.response === 1) {
      const dest = sync.saveRemoteAsBackup(store.backupDir);
      if (store.data) store.save();
      sync.push();
      if (dest) dialog.showMessageBox(win, { type: 'info', title: 'Two PCs', message: `This PC's copy is now the one in the shared folder.`, detail: `${other}'s copy was saved as a backup in:
${dest}` });
    } else { sync.cfg.conflict = true; sync._writeLocal(); return; }
    sync.cfg.conflict = false; sync._writeLocal();
  } catch (e) { sync.setError(e.message); }
  finally { syncAsking = false; notifyChanged(); }
}

// Look again for reply-by dates and cases in documents (a moment later, so opening and saving stay quick).
let sugTimer = null;
function refreshSuggestionsSoon(ms = 1500) {
  clearTimeout(sugTimer);
  sugTimer = setTimeout(() => {
    let at = 0, changed = 0;
    const step = () => { // 40 documents at a time, letting the window carry on between
      try {
        if (store.isLocked()) return;
        const r = store.refreshSuggestionsPart(undefined, at, 40); changed += r.changed; at = r.next;
        if (at >= 0) { sugTimer = setTimeout(step, 30); return; }
        if (changed) { store.save(); libChanged(); }
      } catch (_) { /* locked or busy: next time */ }
    };
    step();
  }, ms);
}
function afterUnlock() {
  if (sync) sync.afterLoad();
  refreshSuggestionsSoon(4000);
  // Read the dates older photos were taken (a few at a time, so the app stays responsive).
  clearInterval(backfillTimer);
  backfillTimer = setInterval(() => {
    try { if (!store || store.isLocked()) return clearInterval(backfillTimer); if (store.backfillPhotoDates(20) === 0) { clearInterval(backfillTimer); notifyChanged(); } }
    catch (_) { clearInterval(backfillTimer); }
  }, 1500);
  if (bgEnabled()) scheduleSoon();
  try { store.purgeOldBin(); } catch (_) { /* never block opening */ }
  readSoon();
  if (store.data.settings.phoneLinkEnabled && !phone.running) startPhone().catch(() => {});
  setTimeout(checkAutoBackup, 20000);
  if (!backupTimer) backupTimer = setInterval(checkAutoBackup, 60 * 60 * 1000);
  setTimeout(remindOnStartup, 1500);
  if (pendingImport) { const f = pendingImport; pendingImport = null; setTimeout(() => importFromPath(f).catch(() => {}), 500); }
}

const onLock = []; // things to forget when OpenSafe locks
async function lockAll() {
  store.lock();
  for (const f of onLock) { try { f(); } catch (_) {} }
  viewer.clear();
  if (phone) await phone.stop();
  cleanOpenDir();
  sendSecurity();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } else if (app.isReady()) createWindow();
    const f = exportFileFromArgs(argv);
    if (f && store) { if (store.isLocked()) { pendingImport = f; } else importFromPath(f).catch(() => {}); }
  });
  app.whenReady().then(init);
}

// ---- Undo: the last change that can be undone, for a minute, as long as nothing else has changed since ----
// Only changes to OpenSafe's own records: deleting items and documents moves them to the bin (their files stay),
// so putting the records back is enough. Anything that removes a file from disk isn't offered.
const UNDOABLE = {
  'asset:delete': 'Item deleted', 'asset:deleteMany': (ids) => `${(ids || []).length} items deleted`, 'asset:bulk': (ids) => `${(ids || []).length} item${(ids || []).length === 1 ? '' : 's'} changed`,
  'lib:delete': 'Deleted', 'lib:move': 'Moved', 'lib:folderAdd': 'New folder', 'dupes:libMerge': 'Merged', 'dupes:namesMerge': 'Merged', 'dupes:notDup': 'Marked as not duplicates', 'place:rename': 'Place renamed', 'lib:folderRename': 'Folder renamed', 'lib:folderRemove': 'Folder removed', 'lib:renameCase': 'Case renamed', 'lib:markRemove': 'Highlight removed',
  'trip:delete': 'Packing list deleted', 'policy:delete': 'Policy deleted', 'complaint:delete': 'Complaint deleted', 'policy:historyRemove': 'Premium year deleted', 'service:delete': 'Service entry deleted', 'value:remove': 'Valuation removed',
  'budget:txCategory': 'Category changed', 'budget:txDelete': 'Transactions deleted', 'budget:txCase': 'Case changed', 'budget:txProject': 'Project changed', 'budget:txEdit': 'Transaction changed', 'award:delete': 'Award deleted', 'appt:delete': 'Appointment deleted', 'budget:tidyNames': (c) => c ? 'Names tidied' : null, 'budget:txSplits': 'Split changed', 'budget:txGoal': 'Goal changed',
  'budget:review': (id, a) => a === 'cancel' ? 'Bill marked cancelled' : 'Bill kept', 'budget:regularDelete': 'Bill deleted', 'budget:goalDelete': 'Goal deleted', 'budget:debtDelete': 'Debt deleted',
  'budget:otherDelete': 'Deleted', 'budget:categories': 'Categories changed', 'budget:ruleDelete': 'Rule deleted', 'budget:undo': 'Import taken back', 'budget:dismiss': 'Hidden', 'budget:ignoreFound': 'Hidden',
  'budget:savingMadeRemove': 'Removed', 'budget:goalMoneyRemove': 'Removed',
  'project:delete': 'Project deleted', 'plan:op': (t, op) => op === 'removeNode' ? 'Branch removed' : null
};
let saveSeq = 0, lastUndo = null;
function undoPoint() {
  return { data: JSON.stringify(store.data), vault: store.vault ? JSON.stringify(store.vault) : null, seq: saveSeq };
}
function offerUndo(before, label) {
  if (saveSeq === before.seq) return; // nothing changed
  lastUndo = Object.assign(before, { label, at: Date.now(), after: saveSeq, id: crypto.randomBytes(6).toString('hex') });
  if (win && !win.isDestroyed()) win.webContents.send('undo:offer', { id: lastUndo.id, label });
}
function doUndo() {
  const u = lastUndo; lastUndo = null;
  if (!u) throw new Error('There\'s nothing to undo.');
  if (Date.now() - u.at > 60000) throw new Error('It\'s too late to undo that (it\'s only possible for a minute).');
  if (saveSeq !== u.after) throw new Error('Something else has changed since, so it can\'t be undone safely.');
  store.data = JSON.parse(u.data);
  if (u.vault && store.vault) store.vault = JSON.parse(u.vault);
  store.save();
  notifyChanged();
  return u.label;
}

// temporary copies made for dragging files out; removed when OpenSafe closes and at the next start
function dragTempRoot() { return path.join(app.getPath('temp'), 'OpenSafe drag-out'); }
function clearDragTemp() { try { fs.rmSync(dragTempRoot(), { recursive: true, force: true }); } catch (_) {} }
app.on('will-quit', clearDragTemp);
app.whenReady().then(clearDragTemp);
function notifyChanged() {
  if (win && !win.isDestroyed()) win.webContents.send('data:changed');
}

async function startPhone() {
  const base = store.data.settings.phonePort || 47820;
  let lastErr;
  for (let p = base; p < base + 10; p++) {
    try { await phone.start(p); return p; } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

async function init() {
  // Developer check that receipt reading works inside the packaged app (used by the build tests).
  if (process.env.OPENSAFE_OCR_SELFTEST) {
    let line;
    try { const t = await ocr.readText(fs.readFileSync(process.env.OPENSAFE_OCR_SELFTEST)); line = 'OCR_SELFTEST ' + JSON.stringify(ocr.parseReceipt(t)); }
    catch (e) { line = 'OCR_SELFTEST_ERROR ' + e.message; }
    console.log(line);
    if (process.env.OPENSAFE_OCR_SELFTEST_OUT) fs.writeFileSync(process.env.OPENSAFE_OCR_SELFTEST_OUT, line);
    await ocr.stop(); app.exit(0); return;
  }
  applyTheme();
  store = new Store(DATA_DIR);
  sync = new Sync(store);
  store.onSave = () => { saveSeq++; if (sync.noteSaved()) scheduleSyncPush(); };
  let startPlan = null;
  try { startPlan = syncFiles(); } catch (e) { sync.setError(e.message); } // before anything is read, so OpenSafe opens the newest copy
  if (!store.isEncrypted()) { store.load(); sync.afterLoad(); refreshSuggestionsSoon(4000); } // with protection on, data is read after the password
  phone = new PhoneServer({ store, onChange: notifyChanged });
  cleanOpenDir();

  protocol.handle('keep', (req) => {
    // keep://file/<assetId>/<file>  (photos are decrypted in memory, never written out)
    try {
      if (store.isLocked()) return new Response('Locked', { status: 403 });
      const u = new URL(req.url);
      const [, assetId, file] = u.pathname.split('/');
      const name = decodeURIComponent(file);
      const buf = store.readAttachment(decodeURIComponent(assetId), name);
      return new Response(buf, { headers: { 'Content-Type': MIME[path.extname(name).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' } });
    } catch (e) {
      return new Response('Not found', { status: e.code === 'VAULT_LOCKED' ? 403 : 404 });
    }
  });

  Menu.setApplicationMenu(null);
  if (!(STARTED_IN_BACKGROUND && bgEnabled())) createWindow();
  registerIpc();
  if (bgEnabled()) startBackground();

  // Opened by double-clicking a .opensafe file
  const startFile = exportFileFromArgs(process.argv);
  if (startFile) pendingImport = startFile;
  if (!store.isLocked()) { if (win) win.webContents.once('did-finish-load', () => setTimeout(afterUnlock, 1500)); else setTimeout(afterUnlock, 1500); }

  watcher = new FolderWatch(path.join(DATA_DIR, 'watch.json'), {
    canTake: () => !!store.data,
    onFile: async (name, buf, kind) => {
      if (store.findLibraryFiles([buf])[0]) return 'duplicate'; // already kept: just move it aside
      const bank = await statementBank(name, buf); // a bank statement? It's kept in Documents too, and offered for Money
      const r = await addLibraryBuffers(bank ? 'document' : kind, [{ name, buf }], '', bank ? { docType: 'Bank statement', title: 'Bank statement: ' + name.replace(/\.[^.]+$/, '') } : { folder: kind === 'data' ? 'Watched folder' : '' });
      if (!r.added) throw new Error(r.errors.join('; ') || 'not added');
      if (bank && r.ids[0]) {
        const b = store.budget(); b.pendingStatements = (b.pendingStatements || []).concat([{ entryId: r.ids[0], name, bank: bank === 'other' ? '' : bank, at: new Date().toISOString() }]).slice(-50); store.save();
        if (win && !win.isDestroyed()) win.webContents.send('toast', `Bank statement found in your watched folder: ${name}. Money → Import a statement to add it.`);
        notifyChanged();
      }
      return 'added';
    },
    onChange: (taken) => { const n = taken.filter(t => t.how === 'added').length; if (n && win && !win.isDestroyed()) win.webContents.send('toast', `Added ${n} file${n === 1 ? '' : 's'} from the watched folder`); notifyChanged(); }
  });
  watcher.start();
  if (sync.enabled()) {
    syncTimer = setInterval(() => syncTick().catch(() => {}), 90 * 1000);
    if (startPlan && (startPlan.action === 'conflict' || startPlan.action === 'first')) setTimeout(() => askSync(startPlan).catch(() => {}), 2500);
  }
  updater.init((st) => { if (win && !win.isDestroyed()) win.webContents.send('update:status', st); });
}

const CAPTURE_URL = 'https://guestymark-spr.github.io/OpenSafe/';

function exportFileFromArgs(argv) {
  return (argv || []).slice(1).find(a => /\.opensafe(\.txt)?$/i.test(a) && fs.existsSync(a)) || null;
}

async function importFromPath(file) {
  if (store.isLocked()) { pendingImport = file; throw new Error('Unlock OpenSafe to import this file.'); }
  let res;
  try {
    const st = fs.statSync(file);
    if (st.size > 1024 * 1024 * 1024) throw new Error('The file is over 1 GB.');
    let parsed;
    try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (_) { throw new Error('This file isn\'t an OpenSafe export, or it was damaged while being copied.'); }
    res = store.importCapture(parsed);
    res.docs = await importPhoneDocuments(parsed);
    res.spend = Array.isArray(parsed.spending) && parsed.spending.length ? store.importPhoneSpending(parsed.spending) : { cash: 0, linked: 0, waiting: 0, skipped: 0, errors: [] };
    res.calls = Array.isArray(parsed.calls) && parsed.calls.length ? store.importPhoneCalls(parsed.calls) : { added: 0, skipped: 0, errors: [] };
    if (res.spend.cash || res.spend.linked || res.spend.waiting || res.calls.added) libChanged();
    readSoon();
  } catch (e) {
    if (win) dialog.showMessageBox(win, { type: 'error', title: 'Import', message: 'Couldn\'t import that file', detail: e.message });
    throw e;
  }
  notifyChanged();
  const lines = [];
  if (res.added) lines.push(`${res.added} new item${res.added === 1 ? '' : 's'} added.`);
  if (res.updated) lines.push(`${res.updated} item${res.updated === 1 ? '' : 's'} already here got new photos or details.`);
  if (res.unchanged) lines.push(`${res.unchanged} item${res.unchanged === 1 ? ' was' : 's were'} already imported, so ${res.unchanged === 1 ? 'it was' : 'they were'} skipped.`);
  if (res.added || res.updated || res.photos || res.documents) lines.push(`${res.photos} photo${res.photos === 1 ? '' : 's'} and ${res.documents} receipt${res.documents === 1 ? '' : 's'} saved.`);
  if (res.changes) lines.push('', `${res.changes} change${res.changes === 1 ? '' : 's'} from scanning labels:`, ...res.changeLines.slice(0, 15), ...(res.changeLines.length > 15 ? [`…and ${res.changeLines.length - 15} more.`] : []));
  if (res.skippedChanges.length) lines.push('', 'Changes not applied:', ...res.skippedChanges.slice(0, 10));
  if (res.docs.added) lines.push(`${res.docs.added} scanned document${res.docs.added === 1 ? '' : 's'} added to Documents.`);
  if (res.services) lines.push(`${res.services} service${res.services === 1 ? '' : 's'} added to service logs.`);
  if (res.ticks) lines.push(`${res.ticks} packing-list tick${res.ticks === 1 ? '' : 's'} updated.`);
  if (res.appointments && (res.appointments.added || res.appointments.changed || res.appointments.deleted)) { const x = res.appointments; lines.push(`Appointments: ${[x.added && `${x.added} added`, x.changed && `${x.changed} changed`, x.deleted && `${x.deleted} deleted`].filter(Boolean).join(', ')}.`); }
  if (res.projects && (res.projects.ticks || res.projects.steps || res.projects.spend)) lines.push(`Projects (${res.projects.names.join(', ')}): ${[res.projects.ticks && `${res.projects.ticks} step${res.projects.ticks === 1 ? '' : 's'} ticked or unticked`, res.projects.steps && `${res.projects.steps} new step${res.projects.steps === 1 ? '' : 's'}`, res.projects.spend && `${res.projects.spend} spending added`].filter(Boolean).join(', ')}.`);
  const sp = res.spend;
  if (sp.cash) lines.push(`${sp.cash} cash receipt${sp.cash === 1 ? '' : 's'} added to Bills & budget (account "Cash").`);
  if (sp.linked) lines.push(`${sp.linked} card receipt${sp.linked === 1 ? ' was' : 's were'} matched to ${sp.linked === 1 ? 'its payment' : 'their payments'} in Bills & budget.`);
  if (sp.waiting) lines.push(`${sp.waiting} card receipt${sp.waiting === 1 ? '' : 's'} will be matched to ${sp.waiting === 1 ? 'its payment' : 'their payments'} when you import a bank statement that has ${sp.waiting === 1 ? 'it' : 'them'}. The receipt pictures are in Paperwork → Emails → Other files → Receipts.`);
  res.errors.push(...sp.errors);
  if (res.calls.added) lines.push(`${res.calls.added} phone call${res.calls.added === 1 ? '' : 's'} added to Documents (and ${res.calls.added === 1 ? 'its case' : 'their cases'}).`);
  res.errors.push(...res.calls.errors);
  if (!lines.length) lines.push('Nothing new in this file. It was already imported.');
  res.errors.push(...res.docs.errors);
  if (res.errors.length) lines.push('', 'Not imported:', ...res.errors.slice(0, 10));
  if (win) dialog.showMessageBox(win, { type: res.errors.length ? 'warning' : 'info', title: 'Import', message: res.added ? 'Items imported from your phone' : res.docs.added ? 'Documents imported from your phone' : res.changes ? 'Changes imported from your phone' : (sp.cash || sp.linked || sp.waiting) ? 'Receipts imported from your phone' : res.calls.added ? 'Calls imported from your phone' : 'Import finished', detail: lines.join('\n').replace(/^\n+/, '') });
  return res;
}

// ---------- Documents and Data ----------
const doctext = require('./doctext');
const phonedocs = require('./phonedocs');
const viewer = require('./viewer');
const bundle = require('./bundle');
const redact = require('./redact');
const letter = require('./letter');
const ics = require('./ics');
const statement = require('./statement');
const pdfform = require('./pdfform');
const complaints = require('./complaints');
const { FolderWatch } = require('./watcher');
const { summaryText } = require('./summary');
const orderinfo = require('./orderinfo')
const kinpack = require('./kinpack')
const bankcsv = require('./bankcsv')
const bankpdf = require('./bankpdf')
const budgetCalc = require('./budget');
const { Sync } = require('./sync');
/** Turn a page of HTML into an A4 PDF, with scripts off and nothing loaded from the internet. */
async function renderHtmlToPdf(html, opts) {
  fs.mkdirSync(OPEN_DIR, { recursive: true });
  const tmp = path.join(OPEN_DIR, `page-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const { session } = require('electron');
  const ses = session.fromPartition('opensafe-print');
  if (!ses.__opensafeBlock) { ses.__opensafeBlock = true; ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(file|data):/i.test(d.url) })); }
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false, session: ses } });
  try {
    await pw.loadFile(tmp);
    return await pw.webContents.printToPDF(Object.assign({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } }, opts || {}));
  } finally { pw.destroy(); fs.rm(tmp, () => {}); }
}
const LIB_MAX = 500 * 1024 * 1024; // per file
const libNote = (e) => { libChanged(); return e; };
async function libPdfPreview(buffer) {
  try { const r = await doctext.pdfFirstPage(buffer, 1000); return 'data:image/png;base64,' + r.png.toString('base64'); } catch (_) { return null; }
}
function libChanged() { if (win && !win.isDestroyed()) win.webContents.send('lib:changed'); if (libChanged.after) libChanged.after(); } // after: the Inbox looks for new letters to read

// Read the text inside new files, one at a time in the background, so they can be searched.
let libReading = false;
const itemTextFailed = new Set(); // item documents that couldn't be stored (e.g. deleted while reading)
async function readLibraryText() {
  if (libReading) return;
  libReading = true;
  try {
    for (let guard = 0; guard < 5000; guard++) {
      if (!store || store.isLocked()) break;
      let next = store.libraryTextQueue()[0];
      const item = !next && store.itemDocTextQueue().find(q => !itemTextFailed.has(q.fileId));
      if (!next && !item) break;
      if (item) { // a receipt, manual or other document on an item
        let text = '';
        if (doctext.canRead(item.name)) {
          try { text = await Promise.race([doctext.extractText(item.name, store.readAttachment(item.assetId, item.file)), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10 * 60 * 1000))]); }
          catch (_) { text = ''; }
        }
        if (!store || store.isLocked()) break;
        if (!store.setItemDocText(item.assetId, item.fileId, text)) itemTextFailed.add(item.fileId);
        continue;
      }
      let text = '';
      if (doctext.canRead(next.name)) {
        try {
          const { buffer } = store.readLibraryFile(next.id, next.fileId);
          text = await Promise.race([doctext.extractText(next.name, buffer), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 10 * 60 * 1000))]);
        } catch (_) { text = ''; }
      }
      if (!store || store.isLocked()) break;
      store.setLibraryText(next.id, next.fileId, text);
      libChanged();
    }
  } finally { libReading = false; }
}
const readSoon = () => setTimeout(() => { readLibraryText().catch(() => {}); emailIndex().catch(() => {}); }, 300);
// ---------- the Emails page: read the details of emails added before 2.68 (who to, the time, attachments, first lines) ----------
const mailmeta = require('./mailmeta');
let mailIndexing = false;
async function emailIndex() {
  if (mailIndexing || !store || store.isLocked()) return;
  mailIndexing = true;
  try {
    let n = 0;
    for (const e of store.libraryView()) {
      if (e.kind !== 'data' || e.email) continue;
      const f = e.files.find(x => mailmeta.isEmailName(x.name));
      if (!f) continue;
      let info = null;
      try { const { buffer } = store.readLibraryFile(e.id, f.id); info = mailmeta.read(f.name, buffer); } catch (_) { info = null; }
      if (!store || store.isLocked()) break;
      store.setLibraryEmail(e.id, info ? info.email : { snippet: '' }, info ? { from: info.from, docDate: info.docDate } : null);
      if (++n % 20 === 0) { libChanged(); await new Promise(r => setTimeout(r, 50)); }
    }
    if (n) libChanged();
  } finally { mailIndexing = false; }
}

/** Add files from disk. Documents: all the files become one document. Data: one entry per file. */
async function addLibraryPaths(kind, paths, entryId, fields, opts) {
  const files = [], errors = [];
  for (const p of paths) {
    try {
      const st = fs.statSync(p);
      if (!st.isFile()) continue;
      if (st.size > LIB_MAX) throw new Error('over 500 MB');
      files.push({ name: path.basename(p), buf: fs.readFileSync(p) });
    } catch (e) { errors.push(`${path.basename(p)}: ${e.message}`); }
  }
  const res = await addLibraryBuffers(kind, files, entryId, fields, opts);
  res.errors.unshift(...errors);
  return res;
}
/** Is this file a bank statement? Returns the bank's id ('other' if it reads but the bank isn't known), or ''. */
async function statementBank(name, buf) {
  try {
    if (/\.csv$/i.test(name) && buf.length < 20 * 1024 * 1024) {
      for (const bk of bankcsv.BANKS) { if (bk.id === 'other') continue; const r = bankcsv.read(buf, bk.id); if (r && r.ok && (r.transactions || []).length) return bk.id; }
      const r = bankcsv.read(buf, 'other'); if (r && r.ok && (r.transactions || []).length >= 3) return 'other';
    }
    if (/\.pdf$/i.test(name) && buf.length < 40 * 1024 * 1024) { const r = await bankpdf.read(buf, '', { maxPages: 6, noOcr: true }); if (r && r.ok && (r.transactions || []).length >= 3) return 'other'; }
  } catch (_) { /* not a statement we can read */ }
  return '';
}
async function addLibraryBuffers(kind, files, entryId, fields, { askDuplicates = false, each = false } = {}) {
  const res = { added: 0, ids: [], errors: [], skipped: [] };
  if (askDuplicates && files.length) {
    // the same file already kept? (exact same bytes)
    const found = store.findLibraryFiles(files.map(f => f.buf));
    const dups = files.map((f, i) => found[i] ? { f, at: found[i] } : null).filter(Boolean);
    if (dups.length && win && !win.isDestroyed()) {
      const where = (d) => `${d.f.name} — already in ${d.at.kind === 'data' ? 'Emails' : 'Documents'}: "${d.at.title}"`;
      const c = await dialog.showMessageBox(win, { type: 'question', title: 'Already in OpenSafe', noLink: true, defaultId: 0, cancelId: 0,
        buttons: [dups.length === files.length ? 'Don\'t add' : 'Skip those', 'Add anyway'],
        message: dups.length === 1 ? 'This file is already in OpenSafe.' : `${dups.length} of these files are already in OpenSafe.`,
        detail: dups.slice(0, 12).map(where).join('\n') + (dups.length > 12 ? `\n…and ${dups.length - 12} more` : '') });
      if (c.response === 0) { const skip = new Set(dups.map(d => d.f)); res.skipped = dups.map(d => ({ name: d.f.name, id: d.at.id, title: d.at.title })); files = files.filter(f => !skip.has(f)); }
    }
  }
  const detailsFor = (f) => {
    const base = { title: f.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').slice(0, 200) };
    if (mailmeta.isEmailName(f.name)) { try { const i = mailmeta.read(f.name, f.buf); return Object.assign(i, { title: i.title || base.title }); } catch (_) { /* use the name */ } }
    return base;
  };
  if (entryId) {
    for (const f of files) { try { store.addLibraryFile(entryId, f.name, f.buf); res.added++; } catch (e) { res.errors.push(e.message); } }
    if (res.added) res.ids.push(entryId);
  } else if (kind === 'document' && !each) {
    if (files.length) {
      const e = store.saveLibraryEntry(Object.assign({ kind: 'document' }, detailsFor(files[0]), { folder: '' }, fields || {}));
      for (const f of files) { try { store.addLibraryFile(e.id, f.name, f.buf); res.added++; } catch (err) { res.errors.push(err.message); } }
      if (!e.files.length) { store.deleteLibraryEntry(e.id); store.purgeLibraryEntry(e.id); } else res.ids.push(e.id);
    }
  } else {
    for (const f of files) {
      let e;
      try {
        e = store.saveLibraryEntry(Object.assign({ kind: kind === 'document' ? 'document' : 'data' }, detailsFor(f), fields || {}, f.fields || {}));
        store.addLibraryFile(e.id, f.name, f.buf); res.added++; res.ids.push(e.id);
      } catch (err) {
        res.errors.push(err.message);
        if (e) { try { store.deleteLibraryEntry(e.id); store.purgeLibraryEntry(e.id); } catch (_) { /* gone */ } }
      }
    }
  }
  if (kind !== 'document' && res.ids.length) { try { store.newMailRules(res.ids); } catch (_) { /* the emails are kept anyway */ } }
  libChanged(); readSoon();
  return res;
}

// ---- adding a whole folder: every file in it (and the folders inside), each as its own entry; the files stay where they are ----
const SKIP_FILE = /^(\.|~\$)|^(thumbs\.db|desktop\.ini|\.ds_store|icon\r)$/i;
const FOLDER_MAX = 1000;
function listFolderFiles(dir) {
  const out = []; let more = false;
  const walk = (d, rel, depth) => {
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (_) { return; }
    for (const n of ents.sort((a, b) => a.name.localeCompare(b.name))) {
      if (SKIP_FILE.test(n.name)) continue;
      const p = path.join(d, n.name);
      if (n.isDirectory()) { if (depth < 6 && path.resolve(p) !== path.resolve(store.dir)) walk(p, rel ? rel + ' / ' + n.name : n.name, depth + 1); }
      else if (n.isFile()) { if (out.length >= FOLDER_MAX) { more = true; return; } out.push({ path: p, rel }); }
    }
  };
  walk(dir, '', 0);
  return { files: out, more };
}
async function addLibraryFolder(kind, dir) {
  const top = path.basename(dir);
  const { files, more } = listFolderFiles(dir);
  const res = { added: 0, ids: [], errors: [], skipped: [], folder: top, found: files.length, more };
  if (!files.length) { res.errors.push(`${top}: there are no files in this folder`); return res; }
  // fingerprints first, so "already in OpenSafe" is asked once for the whole folder
  const ok = [];
  for (const f of files) {
    try { const st = fs.statSync(f.path); if (st.size > LIB_MAX) throw new Error('over 500 MB'); if (!st.size) throw new Error('empty'); f.sha = crypto.createHash('sha256').update(fs.readFileSync(f.path)).digest('hex'); ok.push(f); }
    catch (e) { res.errors.push(`${path.basename(f.path)}: ${e.message}`); }
  }
  const found = store.findLibraryShas(ok.map(f => f.sha));
  let todo = ok;
  const dups = ok.map((f, i) => found[i] ? { f, at: found[i] } : null).filter(Boolean);
  // the same file twice inside the folder counts once
  const seen = new Set(); todo = todo.filter(f => (seen.has(f.sha) ? (res.skipped.push({ name: path.basename(f.path), title: 'the same file elsewhere in this folder' }), false) : (seen.add(f.sha), true)));
  if (dups.length && win && !win.isDestroyed()) {
    const c = await dialog.showMessageBox(win, { type: 'question', title: 'Already in OpenSafe', noLink: true, defaultId: 0, cancelId: 0,
      buttons: [dups.length === todo.length ? 'Don\'t add' : 'Skip those', 'Add anyway'],
      message: `${dups.length} of the ${ok.length} files in this folder ${dups.length === 1 ? 'is' : 'are'} already in OpenSafe.`,
      detail: dups.slice(0, 12).map(d => `${path.basename(d.f.path)} — already in ${d.at.kind === 'data' ? 'Emails' : 'Documents'}: "${d.at.title}"`).join('\n') + (dups.length > 12 ? `\n…and ${dups.length - 12} more` : '') });
    if (c.response === 0) { const skip = new Set(dups.map(d => d.f)); res.skipped.push(...dups.map(d => ({ name: path.basename(d.f.path), id: d.at.id, title: d.at.title }))); todo = todo.filter(f => !skip.has(f)); }
  }
  // then in small batches, so a big folder doesn't fill the memory
  for (let i = 0; i < todo.length; i += 20) {
    const batch = [];
    for (const f of todo.slice(i, i + 20)) { try { batch.push({ name: path.basename(f.path), buf: fs.readFileSync(f.path), fields: { folder: (f.rel ? top + ' / ' + f.rel : top).slice(0, 120) } }); } catch (e) { res.errors.push(`${path.basename(f.path)}: ${e.message}`); } }
    const r = await addLibraryBuffers(kind, batch, '', undefined, { each: true });
    res.added += r.added; res.ids.push(...r.ids); res.errors.push(...r.errors);
  }
  if (more) res.errors.push(`Only the first ${FOLDER_MAX} files were added: add the rest folder by folder.`);
  return res;
}

/** Scanned documents from the phone (see src/phonedocs.js). */
async function importPhoneDocuments(obj) {
  const out = await phonedocs.importPhoneDocuments(store, obj);
  if (out.added) { libChanged(); readSoon(); }
  return out;
}

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 980, minHeight: 640,
    backgroundColor: '#f6f5f2',
    title: 'OpenSafe',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true
    }
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.webContents.on('did-finish-load', () => { const z = readPrefs().zoom; if (z && z !== 1) win.webContents.setZoomFactor(z); });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.on('closed', () => { win = null; for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.close(); }); // secretary windows close with it
}

function remindOnStartup() {
  try { if (!store.isLocked()) weeklySummary(false); } catch (_) { /* a notification is never worth failing over */ }
  if (!Notification.isSupported() || store.isLocked() || readPrefs().lastNotified === localISO()) return; // at most one reminder notification a day
  const due = store.reminders().filter(r => r.daysLeft <= 7);
  if (!due.length) return;
  const overdue = due.filter(r => r.daysLeft < 0).length;
  const n = new Notification({
    title: 'OpenSafe reminders',
    body: overdue
      ? `${overdue} overdue and ${due.length - overdue} due this week. Open Reminders to see them.`
      : `${due.length} warranty or service date${due.length > 1 ? 's' : ''} due this week.`
  });
  n.on('click', () => { if (win) { win.show(); win.webContents.send('nav', 'reminders'); } });
  n.show();
  const q = readPrefs(); q.lastNotified = localISO(); writePrefs(q);
}

function snapshot() {
  if (store.isLocked()) return { locked: true, security: store.securityState(), version: require('../package.json').version };
  store.budget(); // make sure the standard categories exist
  const data = JSON.parse(JSON.stringify(Object.assign({}, store.data, { vault: undefined, assets: [], bin: [] })));
  data.bin = store.binView();
  delete data.settings.phoneToken;
  data.assets = store.viewAssets();
  { const U = require('./upkeep'); for (const a of data.assets) { if ((a.fuel || []).length) a.fuelStats = U.fuelStats(a.fuel); if ((a.readings || []).length) a.readingStats = U.readingStats(a.readings); } }
  delete data.docText;
  data.library = store.libraryView();
  data.libBin = store.libraryBinView();
  data.libCases = store.libraryCases();
  const watch = watcher ? watcher.status() : null;
  data.libReplies = store.replyStatus();
  data.complaints = store.complaints();
  data.budgetCalc = budgetNow();
  try { data.awardsView = store.awardsView(data.budgetCalc.today); data.awardSuggest = require('./awards').suggestions(store.budget().regular, store.awards()); } catch (_) { data.awardsView = []; data.awardSuggest = []; }
  data.complaintInfo = Object.fromEntries(data.complaints.map(c => [c.id, complaints.status(c)]));
  return {
    data,
    sync: sync ? sync.status() : null,
    watch,
    security: store.securityState(),
    theme: readPrefs().theme || 'system',
    zoom: readPrefs().zoom || 1,
    summary: store.summary(),
    reminders: store.reminders(),
    lists: { statuses: STATUSES, conditions: CONDITIONS, docTypes: DOC_TYPES, policyTypes: POLICY_TYPES, libraryTypes: LIBRARY_DOC_TYPES, postMethods: POST_METHODS, libraryFolders: store.libraryFolders() },
    dataDir: DATA_DIR,
    platform: process.platform,
    version: require('../package.json').version
  };
}

async function phoneStatus() {
  const s = store.data.settings;
  const urls = phone.running ? phone.urls() : [];
  const withQr = await Promise.all(urls.map(async (u) => ({
    ...u, qr: await QRCode.toDataURL(u.url, { margin: 1, width: 360, errorCorrectionLevel: 'M' })
  })));
  return {
    enabled: s.phoneLinkEnabled,
    running: phone.running,
    port: phone.port,
    urls: withQr,
    lastSeen: phone.lastSeen ? phone.lastSeen.toISOString() : null,
    attempts: phone.attempts.slice(0, 8)
  };
}

function addFilesFromPaths(assetId, kind, docType, paths) {
  const added = [];
  const errors = [];
  for (const p of paths) {
    try {
      const st = fs.statSync(p);
      if (!st.isFile()) continue;
      const isVideo = /\.(mp4|mov|m4v|webm|avi|mkv|3gp)$/i.test(p);
      if (st.size > (isVideo ? 1024 : 100) * 1024 * 1024) throw new Error(isVideo ? 'Video is over 1 GB. Trim it or record it in a lower quality (1080p is plenty).' : 'File is over 100 MB');
      const buf = fs.readFileSync(p);
      const name = path.basename(p);
      const isImage = /\.(jpe?g|png|webp|gif)$/i.test(name);
      if (kind === 'photo' || (kind === 'auto' && isImage && docType !== 'Receipt')) added.push(store.addPhoto(assetId, name, buf));
      else added.push(store.addDocument(assetId, name, buf, docType || 'Other'));
    } catch (e) {
      errors.push(`${path.basename(p)}: ${e.message}`);
    }
  }
  return { added: added.length, errors };
}

function registerIpc() {
  const h = (ch, fn) => ipcMain.handle(ch, async (_e, ...args) => {
    const label = UNDOABLE[ch] && store.data ? (typeof UNDOABLE[ch] === 'function' ? UNDOABLE[ch](...args) : UNDOABLE[ch]) : null;
    const before = label ? undoPoint() : null;
    try {
      const value = await fn(...args);
      if (before) offerUndo(before, label);
      if (bgEnabled() && !/^(data:get|update:|phone:status|spending:)/.test(ch)) scheduleSoon();
      return { ok: true, value };
    } catch (e) { const f = friendly(e); return { ok: false, error: f.message, details: f.details, code: e.code }; }
  });
  h('undo:do', () => doUndo());
  // dragging a Documents or Data file out to Windows: a temporary copy is handed to Windows to copy
  ipcMain.on('drag:out', (event, entryId, fileId) => {
    try {
      const e = store.libraryView().find(x => x.id === entryId);
      if (!e) return;
      const files = fileId ? e.files.filter(f => f.id === fileId) : e.files;
      if (!files.length) return;
      const dir = path.join(dragTempRoot(), crypto.randomBytes(6).toString('hex'));
      fs.mkdirSync(dir, { recursive: true });
      const used = new Set(), paths = [];
      for (const f of files.slice(0, 50)) {
        const { name, buffer } = store.readLibraryFile(e.id, f.id);
        let n = String(name || 'file').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 150) || 'file';
        if (used.has(n.toLowerCase())) { const ext = path.extname(n); n = path.basename(n, ext) + ' (' + (paths.length + 1) + ')' + ext; }
        used.add(n.toLowerCase());
        const p = path.join(dir, n); fs.writeFileSync(p, buffer); paths.push(p);
      }
      if (process.env.OPENSAFE_TEST_NO_OS_DRAG) return; // tests: there's no real mouse held down for Windows to follow
      event.sender.startDrag({ files: paths, file: paths[0], icon: nativeImage.createFromPath(path.join(__dirname, 'renderer', 'icon.png')).resize({ width: 32, height: 32 }) });
    } catch (err) { if (win && !win.isDestroyed()) win.webContents.send('toast', 'That file couldn\'t be dragged out: ' + err.message); }
  });
  h('policy:renew', (id, v) => store.renewPolicy(String(id), v || {}));
  h('policy:history', (id, v) => store.addPolicyHistory(String(id), v || {}));
  h('policy:historyRemove', (id, hid) => store.removePolicyHistory(String(id), String(hid)));
  h('hint:dismiss', (id) => store.dismissDateHint(String(id)));
  h('trip:save', (v) => store.saveTrip(v || {}));
  h('trip:delete', (id) => store.deleteTrip(String(id)));
  h('trip:items', (id, ids) => store.setTripItems(String(id), Array.isArray(ids) ? ids : []));
  h('trip:extra', (id, text) => store.addTripExtra(String(id), String(text || '')));
  h('trip:extraRemove', (id, xid) => store.removeTripExtra(String(id), String(xid)));
  h('trip:tick', (id, key, which, on) => store.tickTrip(String(id), String(key), String(which), !!on));
  h('trip:reset', (id, which) => store.resetTrip(String(id), which ? String(which) : ''));
  h('listing:get', (id) => { const a = store.getAsset(String(id)); if (!a) throw new Error('Item not found'); return buildListing(store, a); });
  h('listing:photos', async (id) => {
    const a = store.getAsset(String(id)); if (!a) throw new Error('Item not found');
    const photos = a.photos.filter(p => !p.vault);
    if (!photos.length) throw new Error('This item has no photos to save.');
    const r = await dialog.showOpenDialog(win, { title: 'Choose a folder for the photos', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const base = (a.name.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'item').slice(0, 60);
    let n = 0;
    for (const p of photos) { n++; fs.writeFileSync(path.join(r.filePaths[0], `${base} ${n}${path.extname(p.file).toLowerCase()}`), store.readAttachment(a.id, p.file)); }
    shell.openPath(r.filePaths[0]);
    return n;
  });
  h('clip:plain', (text) => { clipboard.writeText(String(text || '').slice(0, 20000)); return true; });
  h('bg:get', () => ({ enabled: bgEnabled(), weekly: readPrefs().weekly !== false, platform: process.platform }));
  h('bg:set', (on) => setBackground(!!on));
  // Password attempts: after 5 wrong in a row, wait 30 s (doubling).
  const pw = { fails: 0, until: 0 };
  const pwGuard = () => {
    if (pw.until > Date.now()) throw Object.assign(new Error(`Too many wrong attempts. Try again in ${Math.ceil((pw.until - Date.now()) / 1000)} seconds.`), { code: 'PW_WAIT' });
  };
  const pwResult = async (fn) => {
    pwGuard();
    try { const v = await fn(); pw.fails = 0; return v; }
    catch (e) {
      if (e.code === 'WRONG_PASSWORD' || e.code === 'WRONG_RECOVERY') { pw.fails++; if (pw.fails >= 5) pw.until = Date.now() + 30000 * Math.pow(2, pw.fails - 5); }
      throw e;
    }
  };

  // ---- insurance policies ----
  // Documents and Data
  const libFilters = [{ name: 'All files', extensions: ['*'] }, { name: 'Documents', extensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'heic', 'doc', 'docx', 'odt', 'rtf', 'txt', 'xls', 'xlsx', 'ods', 'csv', 'ppt', 'pptx', 'eml', 'msg', 'htm', 'html'] }];
  h('lib:pick', async (kind, entryId) => {
    const mail = kind === 'email';
    const r = await dialog.showOpenDialog(win, { title: entryId ? 'Add files' : mail ? 'Import emails (choose one or more .eml or .msg files)' : kind === 'document' ? 'Add a document (choose all its pages or files)' : 'Add files to Emails', properties: ['openFile', 'multiSelections'],
      filters: mail ? [{ name: 'Saved emails', extensions: ['eml', 'msg'] }, { name: 'All files', extensions: ['*'] }] : libFilters });
    if (r.canceled) return { added: 0, ids: [], errors: [] };
    return addLibraryPaths(kind === 'data' || mail ? 'data' : 'document', r.filePaths.slice(0, 200), entryId ? String(entryId) : '', undefined, { askDuplicates: true });
  });
  // ---------- emails from a mailbox file (.mbox): Gmail's download, Thunderbird, Apple Mail ----------
  let mboxNow = null;
  h('mbox:pick', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a mailbox file (.mbox)', properties: ['openFile'], filters: [{ name: 'Mailbox', extensions: ['mbox', 'mbx', 'txt'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0], mb = require('./mbox');
    const sc = mb.scan(file);
    const heads = sc.messages.map((m, i) => Object.assign({ i }, mb.head(file, m, doctext.mime)));
    mboxNow = { file, messages: sc.messages };
    return { name: path.basename(file), size: sc.size, heads };
  });
  h('mbox:import', async (indexes, kind) => {
    if (!mboxNow) throw new Error('Choose the mailbox file again.');
    const mb = require('./mbox'), k = kind === 'document' ? 'document' : 'data';
    const want = [...new Set((indexes || []).map(Number))].filter(i => mboxNow.messages[i]);
    const res = { added: 0, ids: [], errors: [], skipped: [] };
    for (let at = 0; at < want.length; at += 25) { // a few at a time
      const batch = want.slice(at, at + 25).map(i => {
        const buf = mb.message(mboxNow.file, mboxNow.messages[i]);
        let subj = ''; try { subj = doctext.emailInfo(buf).subject; } catch (_) {}
        return { name: (subj || 'Email').replace(/[\\/:*?"<>|\r\n]+/g, ' ').trim().slice(0, 80) + '.eml', buf, fields: {} };
      });
      const found = store.findLibraryFiles(batch.map(b => b.buf)); // already kept (the same email imported before): skipped
      const fresh = batch.filter((b, j) => { if (found[j]) { res.skipped.push({ name: b.name, id: found[j].id, title: found[j].title }); return false; } return true; });
      const r = fresh.length ? await addLibraryBuffers(k, fresh, '', undefined, { each: true }) : { added: 0, ids: [], errors: [], skipped: [] };
      res.added += r.added; res.ids.push(...r.ids); res.errors.push(...r.errors); res.skipped.push(...r.skipped);
    }
    return res;
  });
  h('lib:pickFolder', async (kind) => {
    const r = await dialog.showOpenDialog(win, { title: kind === 'data' ? 'Choose a folder to add to Emails (other files)' : 'Choose a folder of documents to add', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return addLibraryFolder(kind === 'data' ? 'data' : 'document', r.filePaths[0]);
  });
  // ---------- find documents on this PC: look through chosen folders, then add the ones you tick ----------
  const pcscan = require('./pcscan');
  let scanJob = null, scanFound = new Map(); // path → file from the last search
  h('scan:places', () => ({ places: pcscan.places(), types: Object.entries(pcscan.TYPES).map(([k, t]) => ({ k, label: t.label, on: k === 'docs' || k === 'email' })) }));
  h('scan:pickPlace', async () => { const r = await dialog.showOpenDialog(win, { title: 'Choose a folder or drive to look in', properties: ['openDirectory'] }); return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]; });
  h('scan:stop', () => { if (scanJob) scanJob.abort(); return true; });
  h('scan:start', async (opts) => {
    opts = opts || {};
    const roots = (Array.isArray(opts.paths) ? opts.paths : []).map(String).filter(p => fs.existsSync(p) && fs.statSync(p).isDirectory()).slice(0, 20);
    if (!roots.length) throw new Error('Choose at least one place to look.');
    const types = (Array.isArray(opts.types) ? opts.types : []).filter(k => pcscan.TYPES[k]); if (!types.length) throw new Error('Choose at least one kind of file.');
    if (scanJob) scanJob.abort();
    const ac = new AbortController(); scanJob = ac;
    const send = (ch, x) => { if (win && !win.isDestroyed()) win.webContents.send(ch, x); };
    try {
      const r = await pcscan.walk(roots, { exts: types.flatMap(k => pcscan.TYPES[k].exts), skip: [store.dir], signal: ac.signal, onProgress: (p) => send('scan:progress', Object.assign({ phase: 'looking' }, p)) });
      // fingerprints, to mark the ones already in OpenSafe (not OneDrive's: reading an online-only file downloads it)
      const od = [process.env.OneDriveConsumer, process.env.OneDrive].filter(Boolean).map(p => path.resolve(p).toLowerCase() + path.sep);
      const inOd = (p) => od.some(o => path.resolve(p).toLowerCase().startsWith(o));
      let n = 0;
      for (const f of r.files) {
        if (ac.signal.aborted) break;
        if (!inOd(f.path) && f.size <= 100 * 1024 * 1024) { try { f.sha = await pcscan.sha(f.path); } catch (_) {} } else f.cloud = inOd(f.path);
        if (++n % 20 === 0) send('scan:progress', { phase: 'checking', done: n, of: r.files.length });
      }
      const shas = r.files.filter(f => f.sha), found = store.findLibraryShas(shas.map(f => f.sha));
      shas.forEach((f, i) => { if (found[i]) f.have = { id: found[i].id, title: found[i].title }; });
      // the same file in two places: the second is marked
      const seen = new Map(); for (const f of r.files) if (f.sha) { if (seen.has(f.sha)) f.copyOf = seen.get(f.sha); else seen.set(f.sha, f.path); }
      scanFound = new Map(r.files.map(f => [f.path, f]));
      return { files: r.files.map(f => ({ path: f.path, name: f.name, ext: f.ext, size: f.size, mtime: f.mtime, root: f.root, rel: f.rel, folder: pcscan.folderFor(f), have: f.have || null, copyOf: f.copyOf || '', cloud: !!f.cloud })), more: r.more, stopped: ac.signal.aborted, folders: r.folders };
    } finally { if (scanJob === ac) scanJob = null; }
  });
  // add the ticked files: only ones the last search found
  h('scan:add', async (paths) => {
    const list = (Array.isArray(paths) ? paths : []).map(String).map(p => scanFound.get(p)).filter(Boolean);
    if (!list.length) throw new Error('Nothing ticked.');
    const res = { added: 0, ids: [], errors: [] };
    const send = (x) => { if (win && !win.isDestroyed()) win.webContents.send('scan:progress', x); };
    for (const kind of ['document', 'data']) {
      const mine = list.filter(f => (['.eml', '.msg'].includes(f.ext) ? 'data' : 'document') === kind); // emails to Emails, everything else to Documents
      for (let i = 0; i < mine.length; i += 20) {
        const batch = [];
        for (const f of mine.slice(i, i + 20)) { try { batch.push({ name: f.name, buf: await fs.promises.readFile(f.path), fields: { folder: pcscan.folderFor(f), noInbox: true } }) /* old papers: not for the Inbox */; } catch (e) { res.errors.push(`${f.name}: ${e.message}`); } }
        if (batch.length) { const r = await addLibraryBuffers(kind, batch, '', undefined, { each: true }); res.added += r.added; res.ids.push(...r.ids); res.errors.push(...r.errors); }
        send({ phase: 'adding', done: Math.min(res.added + res.errors.length, list.length), of: list.length });
      }
    }
    return res;
  });
  h('lib:addPaths', (kind, paths, entryId) => {
    if (!Array.isArray(paths)) throw new Error('No files');
    return addLibraryPaths(kind === 'data' ? 'data' : 'document', paths.slice(0, 200).map(String), entryId ? String(entryId) : '', undefined, { askDuplicates: true });
  });
  h('lib:addDropped', async (kind, paths, blobs, entryId) => {
    const k = kind === 'data' ? 'data' : 'document', id = entryId ? String(entryId) : '';
    const files = [], errors = [], folders = [];
    for (const p of (Array.isArray(paths) ? paths : []).slice(0, 200).map(String)) {
      try { const st = fs.statSync(p); if (st.isDirectory()) { if (!id) folders.push(p); else errors.push(`${path.basename(p)}: a folder can't be added to one entry; drop it on the list instead`); continue; } if (!st.isFile()) continue; if (st.size > LIB_MAX) throw new Error('over 500 MB'); files.push({ name: path.basename(p), buf: fs.readFileSync(p) }); }
      catch (e) { errors.push(`${path.basename(p)}: ${e.message}`); }
    }
    for (const b of (Array.isArray(blobs) ? blobs : []).slice(0, 200)) {
      const name = path.basename(String((b && b.name) || 'file')).slice(0, 200) || 'file';
      const buf = b && b.data ? Buffer.from(b.data) : Buffer.alloc(0);
      if (!buf.length) { errors.push(`${name}: empty`); continue; }
      files.push({ name, buf });
    }
    const res = files.length ? await addLibraryBuffers(k, files, id, undefined, { askDuplicates: true }) : { added: 0, ids: [], errors: [], skipped: [] };
    for (const d of folders) { const r = await addLibraryFolder(k, d); res.added += r.added; res.ids.push(...r.ids); res.errors.push(...r.errors); res.skipped.push(...r.skipped); }
    res.errors.unshift(...errors);
    return res;
  });
  h('place:rename', (from, to) => { const n = store.renamePlace(String(from || ''), String(to || '')); notifyChanged(); return n; });
  h('lib:folderAdd', (kind, p) => libNote(store.addLibraryFolder(String(kind), String(p || ''))));
  h('lib:folderRename', (kind, from, to) => libNote(store.renameLibraryFolder(String(kind), String(from || ''), String(to || ''))));
  h('lib:folderRemove', (kind, p) => { store.removeLibraryFolder(String(kind), String(p || '')); return libNote(true); });
  h('lib:seen', (ids, seen) => store.setLibrarySeen(Array.isArray(ids) ? ids.map(String) : [], seen !== false));
  h('lib:move', (ids, to) => libNote(store.moveLibrary(Array.isArray(ids) ? ids.map(String) : [String(ids)], to || {})));
  h('lib:link', (ids, assetId, on) => libNote(store.linkLibrary(Array.isArray(ids) ? ids.map(String) : [String(ids)], String(assetId), on !== false)));
  h('search:all', (q) => store.searchAll(String(q || '').slice(0, 200)));
  h('lib:save', (e) => { const r = libNote(store.saveLibraryEntry(e || {})); if (r && (r.caseName || r.ref)) refreshSuggestionsSoon(); return r; });
  // ---------- the secretary: an AI model on this PC (Ollama) ----------
  const ai = require('./ai');
  const aiJobs = new Map(); // job id → AbortController
  const aiSettings = () => Object.assign({ on: false, model: ai.MODELS[0].name }, store.data.settings.ai || {});
  h('ai:status', async () => ({ settings: aiSettings(), status: await ai.status(), models: ai.MODELS }));
  h('ai:settings', (patch) => {
    const cur = aiSettings(), p = patch || {};
    if (p.model !== undefined) { if (ai.isCloud(p.model) || !/^[\w.:/-]{1,80}$/.test(String(p.model))) throw new Error('Choose a model that runs on this PC.'); cur.model = String(p.model); }
    if (p.on !== undefined) cur.on = !!p.on;
    if (p.meaning !== undefined) { cur.meaning = !!p.meaning; if (cur.meaning) setTimeout(() => meaningSoon(2000), 0); }
    store.data.settings.ai = cur; store.save(); notifyChanged();
    return cur;
  });
  h('ai:pull', async (model, job) => {
    const ac = new AbortController(); aiJobs.set(String(job), ac);
    try {
      let lastSend = 0;
      await ai.pull(String(model), (p) => { const now = Date.now(); if (now - lastSend > 250 || p.status === 'success') { lastSend = now; if (win && !win.isDestroyed()) win.webContents.send('ai:progress', { job, ...p }); } }, ac.signal);
      return true;
    } finally { aiJobs.delete(String(job)); }
  });
  h('ai:cancel', (job) => { const ac = aiJobs.get(String(job)); if (ac) ac.abort(); return true; });
  // what each request reads: a letter, a case or the passages found for a question
  const letterText = (e) => Object.entries(e.text || {}).map(([fid, t]) => t).join('\n\n') + (e.notes ? `\n\n${e.sent ? 'Notes' : 'Notes made by the user'}: ${e.notes}` : '');
  function caseMaterial(name) {
    const k = name.toLowerCase(), list = store._allLibrary().filter(e => (e.caseName || '').toLowerCase() === k);
    if (!list.length) throw new Error('There is nothing in this case yet.');
    const sum = store.caseSummary(name); // the same timeline as the case page
    const timeline = sum.rows.map(r => `${r.date} · ${({ received: 'Received', sent: 'Sent', call: 'Phone call', complaint: 'Complaint' })[r.kind]}: ${r.title}${r.who ? ' (' + r.who + ')' : ''}${r.text ? ' — ' + r.text : ''}${(r.points || []).map(p => `\n    ${p.label}${p.date ? ' ' + p.date : ''}: ${p.text}`).join('')}${r.flags.map(f => `\n    [${f.text}]`).join('')}`).join('\n');
    // the newest papers in full-ish, older ones shorter, up to about 30,000 characters in all
    const byDate = list.slice().sort((a, b) => ((b.docDate || b.textDate || '') + b.createdAt).localeCompare((a.docDate || a.textDate || '') + a.createdAt));
    let budget = 30000, n = 0; const papers = [], used = [];
    for (const e of byDate) { const t = letterText(e); if (!t.trim()) continue; const share = Math.max(1500, Math.min(8000, budget)); if (budget < 1500) break; n++; papers.push(ai.paper(n, e, t, share)); used.push({ n, id: e.id, title: e.title, from: e.from || '', date: e.docDate || e.textDate || '' }); budget -= Math.min(share, t.length); }
    return { timeline, papers: papers.join('\n'), used, list };
  }
  // ---------- Ask by meaning: numbers for every passage, worked out in the background by a small model ----------
  const meaning = require('./meaning');
  const MEANING_FILE = 'meaning-index';
  let mIx = null, mBusy = false, mTimer = null, mNow = null, mDirty = false;
  onLock.push(() => { mIx = null; mNow = null; });
  const mIndex = () => { if (!mIx) mIx = meaning.fresh(store.sideRead(MEANING_FILE)); return mIx; };
  const mHasModel = (s0) => s0.running && s0.models.some(m => m.name === meaning.MODEL || m.name === meaning.MODEL + ':latest');
  const meaningSoon = (ms = 30000) => { clearTimeout(mTimer); mTimer = setTimeout(() => meaningTick().catch(() => {}), ms); };
  const notifyMeaning = () => { if (win && !win.isDestroyed()) win.webContents.send('meaning:status', mNow); };
  async function meaningTick() {
    if (mBusy || !store || store.isLocked()) return;
    const st = aiSettings(); if (!st.meaning) return;
    if (aiJobs.size || [...secWins.values()].some(j => !j.done) || inboxBusy) { meaningSoon(60000); return; } // you're using the secretary: wait
    const s0 = await ai.status(); if (!mHasModel(s0)) return;
    mBusy = true;
    const ix = mIndex(), entries = store.meaningEntries();
    try {
      const list = meaning.todo(ix, entries); let done = 0;
      for (const job of list) {
        if (aiJobs.size || [...secWins.values()].some(j => !j.done)) { meaningSoon(60000); break; }
        mNow = { done: meaning.progress(ix, entries).done, total: entries.length, title: job.e.title }; notifyMeaning();
        const vecs = [];
        for (let i = 0; i < job.parts.length; i += 16) vecs.push(...await ai.embed(meaning.MODEL, job.parts.slice(i, i + 16).map(p => meaning.docInput(job.e, p))));
        ix.docs[job.e.id] = { sig: job.sig, v: vecs.map(meaning.pack) }; mDirty = true;
        if (++done % 10 === 0) { store.sideWrite(MEANING_FILE, ix); mDirty = false; }
      }
    } catch (err) { mNow = { error: friendly(err).message }; notifyMeaning(); }
    finally {
      if (mDirty) { store.sideWrite(MEANING_FILE, ix); mDirty = false; }
      mBusy = false; if (!(mNow && mNow.error)) mNow = null; notifyMeaning();
    }
  }
  h('meaning:status', async () => {
    const s0 = await ai.status().catch(() => ({ running: false, models: [] }));
    const entries = store.meaningEntries();
    return Object.assign({ on: !!aiSettings().meaning, model: meaning.MODEL, size: meaning.SIZE, hasModel: mHasModel(s0), running: s0.running, now: mNow }, meaning.progress(mIndex(), entries));
  });
  /** Passages for a question by meaning, or [] when it's off, not ready or Ollama isn't there. */
  async function meaningFind(q, caseName) {
    if (!aiSettings().meaning) return [];
    try {
      const ix = mIndex(); if (!Object.keys(ix.docs).length) return [];
      const k = String(caseName || '').toLowerCase(), entries = store.meaningEntries().filter(e => !k || (e.caseName || '').toLowerCase() === k);
      const [qv] = await ai.embed(meaning.MODEL, [meaning.queryInput(q)]);
      return meaning.search(ix, entries, qv);
    } catch (_) { return []; }
  }
  // ---------- the Inbox: the secretary reads new letters in the background, one at a time ----------
  const PREP_V = 2; // 2: also reads any appointment the letter sets
  let inboxBusy = false, inboxTimer = null, inboxNow = null;
  const inboxSoon = (ms = 20000) => { clearTimeout(inboxTimer); inboxTimer = setTimeout(() => inboxTick().catch(() => {}), ms); };
  async function inboxTick() {
    if (inboxBusy || !store || store.isLocked()) return;
    const st = aiSettings(); if (!st.on) return;
    if (aiJobs.size || [...secWins.values()].some(j => !j.done)) { inboxSoon(60000); return; } // you're using the secretary: wait
    const s0 = await ai.status(); if (!s0.running || !s0.models.some(m => m.name === st.model || m.name === st.model + ':latest')) return;
    inboxBusy = true;
    let didN = 0;
    try {
      for (let n = 0; n < 10; n++) {
        const yesterday = new Date(Date.now() - 864e5).toISOString();
        const todo = (x) => (!x.prep || (x.prep.v || 0) < PREP_V || (x.prep.error && x.prep.at < yesterday)) && letterText(x).trim().length > 40;
        // letters in the Inbox first, then new emails (and any email you asked the secretary to read)
        const e = store.inboxList().find(todo) || store.mailPrepList().find(todo);
        if (!e) break;
        inboxNow = { id: e.id, title: e.title, email: !!e.email, left: store.inboxList().filter(x => !x.prep).length + store.mailPrepList().filter(x => !x.prep).length };
        notifyInbox();
        const prep = await inboxRead(e).catch(err => ({ error: friendly(err).message }));
        store.setPrep(e.id, Object.assign({ v: PREP_V, model: st.model }, prep));
        try { didN += store.autopilotApply(e.id).length; } catch (_) { /* the reading is kept anyway */ }
        libChanged();
      }
    } finally {
      inboxBusy = false; inboxNow = null; notifyInbox();
      if (didN) { notifyChanged(); if (Notification.isSupported() && (!win || win.isDestroyed() || !win.isFocused())) { const n = new Notification({ title: 'OpenSafe secretary', body: `I did ${didN} thing${didN === 1 ? '' : 's'} for you (reminders, calendar, cases). Open OpenSafe to check or undo them.` }); n.on('click', () => { if (win && !win.isDestroyed()) { win.show(); win.focus(); win.webContents.send('nav', 'dashboard'); } }); n.show(); } }
    }
  }
  const notifyInbox = () => { if (win && !win.isDestroyed()) win.webContents.send('inbox:status', inboxNow); };
  async function inboxRead(e) {
    const st = aiSettings(), me = (store.data.settings.letterFrom || {}).name; ai.setName(me);
    const text = letterText(e), cases = store.libraryCases().map(c => c.name);
    const isMail = e.kind === 'data' && !!e.email;
    const raw = await ai.chat({ model: st.model, messages: ai.inboxPrompt(e, text, cases, isMail ? 'email' : 'letter'), format: 'json', maxTokens: 1000 });
    let j; try { j = JSON.parse(raw); } catch (_) { throw new Error('The secretary\'s answer couldn\'t be read.'); }
    const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
    const ACTIONS = ['nothing', 'reply', 'send something', 'pay', 'phone them', 'go to an appointment', 'keep for records'];
    const base = e.docDate || e.textDate || e.createdAt.slice(0, 10);
    let deadline = /^\d{4}-\d{2}-\d{2}$/.test(String(j.deadline || '')) && !isNaN(Date.parse(j.deadline)) ? j.deadline : '';
    if (deadline && (deadline < budgetCalc.addDays(base, -1) || deadline > budgetCalc.addDays(base, 730))) deadline = ''; // not a believable date for this letter
    const caseName = cases.find(c => c.toLowerCase() === str(j.caseName, 120).toLowerCase()) || '';
    const prep = { summary: str(j.summary, 900), action: ACTIONS.includes(str(j.action, 40).toLowerCase()) ? str(j.action, 40).toLowerCase() : '', whatToDo: str(j.whatToDo, 300), deadline, deadlineWords: deadline ? str(j.deadlineWords, 300) : '', caseName, needsReply: j.needsReply === true || String(j.needsReply).toLowerCase() === 'true' };
    { // an appointment the letter sets: only with a believable date, and a time only if it's a real time
      const a = j.appointment && typeof j.appointment === 'object' ? j.appointment : null, hm = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : '';
      if (a && /^\d{4}-\d{2}-\d{2}$/.test(String(a.date || '')) && !isNaN(Date.parse(a.date)) && a.date >= budgetCalc.addDays(base, -1) && a.date <= budgetCalc.addDays(base, 730)) {
        const time = hm(a.time), endTime = time && hm(a.endTime) > time ? hm(a.endTime) : '';
        prep.appointment = { what: str(a.what, 120), date: a.date, time, endTime, where: str(a.where, 200) };
      }
    }
    if (!prep.summary) throw new Error(`The secretary didn't say what the ${isMail ? 'email' : 'letter'} is.`);
    if (prep.needsReply && !isMail) { // emails: Reply opens your own email app
      let history = ''; const c = e.caseName || caseName; if (c) { try { history = caseMaterial(c).timeline; } catch (_) {} }
      try { prep.draft = (await ai.chat({ model: st.model, messages: ai.replyPrompt(e, text, 'Reply to this letter, dealing with what it asks', '', history) })).slice(0, 12000); } catch (_) { /* the summary is still useful */ }
    }
    return prep;
  }
  h('inbox:status', () => inboxNow);
  h('inbox:done', (ids) => { const n = store.inboxDone((Array.isArray(ids) ? ids : []).map(String)); libChanged(); return n; });
  h('inbox:reread', (id) => { store.setPrep(String(id), null); try { const x = store.getLibraryEntry(String(id)); if (x.kind === 'data' && x.email) store.mailPrepWant(String(id)); } catch (_) {} libChanged(); inboxSoon(500); return true; });
  h('inbox:run', () => { inboxSoon(200); return true; });
  h('autopilot:set', (patch) => { const r = store.setAutopilot(patch || {}); notifyChanged(); if (r.on) inboxSoon(2000); return r; });
  h('autopilot:undo', (ids) => { const n = store.autopilotUndo(ids); libChanged(); notifyChanged(); return n; });
  // ---------- Emails → Attachments: every attachment of every email, and whether the same file is already kept elsewhere ----------
  const attCache = new Map(); // the email file's fingerprint → its attachments (name, type, size, fingerprint)
  h('mail:attachments', () => {
    const kept = new Map(); store._shaChanged = false;
    for (const e of store._allLibrary()) for (const f of e.files) { const h1 = store._fileSha(e, f); if (h1 && !kept.has(h1)) kept.set(h1, { id: e.id, title: e.title, kind: e.kind }); }
    const out = [];
    for (const e of store._allLibrary()) {
      if (e.kind !== 'data' || !e.email) continue;
      const f = e.files.find(x => mailmeta.isEmailName(x.name)); if (!f) continue;
      const key = store._fileSha(e, f) || f.id;
      let list = attCache.get(key);
      if (!list) {
        try { const { buffer } = store.readLibraryFile(e.id, f.id); list = viewer.emailAttachments(buffer, f.name).map(a => ({ index: a.index, name: a.name, type: a.type, size: a.bytes.length, sha: crypto.createHash('sha256').update(a.bytes).digest('hex') })); }
        catch (_) { list = []; }
        attCache.set(key, list);
      }
      for (const a of list) out.push({ id: e.id, fileId: f.id, index: a.index, name: a.name, type: a.type, size: a.size, from: e.from || (e.email.addr || ''), subject: e.email.subject || e.title, at: e.email.at || e.docDate || '', folder: e.folder || '', kept: kept.get(a.sha) || null });
    }
    if (store._shaChanged) store.save();
    return out;
  });
  h('mail:attSaveMany', async (list) => {
    list = (Array.isArray(list) ? list : []).slice(0, 500);
    if (!list.length) throw new Error('Tick the attachments to save first.');
    const r = await dialog.showOpenDialog(win, { title: 'Choose a folder to save the attachments in', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    let n = 0; const used = new Set();
    for (const x of list) {
      try {
        const { name, buffer } = store.readLibraryFile(String(x.id), String(x.fileId));
        const a = viewer.emailAttachment(buffer, Number(x.index), name);
        let base = a.name, p = path.join(r.filePaths[0], base), k = 1;
        while (fs.existsSync(p) || used.has(p.toLowerCase())) { const ext = path.extname(base); p = path.join(r.filePaths[0], `${path.basename(base, ext)} (${k++})${ext}`); }
        fs.writeFileSync(p, a.bytes); used.add(p.toLowerCase()); n++;
      } catch (_) { /* skipped */ }
    }
    shell.openPath(r.filePaths[0]);
    return n;
  });
  // ---------- scanning from a scanner on this PC (Windows Image Acquisition); pages wait here until saved as one PDF ----------
  const wia = require('./scan');
  let wiaPages = []; // [{ buf }] scanned so far for the document being made
  onLock.push(() => { wiaPages = []; });
  h('scanner:list', () => wia.runPs(wia.listScript(), { timeout: 60000 }));
  h('scanner:scan', async (opts) => {
    opts = opts || {};
    if (!opts.id) throw new Error('Choose a scanner first.');
    const tmp = fs.mkdtempSync(path.join(app.getPath('temp'), 'opensafe-scan-'));
    try {
      const r = await wia.runPs(wia.scanScript({ id: String(opts.id), dir: tmp, source: opts.source === 'feeder' ? 'feeder' : 'flatbed', mode: ['colour', 'grey', 'text'].includes(opts.mode) ? opts.mode : 'grey', dpi: Number(opts.dpi) || 300 }));
      if (!r || !r.pages) throw new Error(wia.friendly((r && r.error) || 'Nothing was scanned.'));
      for (let i = 1; i <= r.pages; i++) { const f = path.join(tmp, `page-${i}.jpg`); if (fs.existsSync(f)) wiaPages.push({ buf: fs.readFileSync(f) }); }
      return wiaPagesView();
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
  const wiaPagesView = () => wiaPages.map((p, i) => ({ i, size: p.buf.length, url: 'data:image/jpeg;base64,' + p.buf.toString('base64') }));
  h('scanner:pages', () => wiaPagesView());
  h('scanner:move', (i, by) => { i = Number(i); const j = i + (Number(by) < 0 ? -1 : 1); if (wiaPages[i] && wiaPages[j]) [wiaPages[i], wiaPages[j]] = [wiaPages[j], wiaPages[i]]; return wiaPagesView(); });
  h('scanner:remove', (i) => { wiaPages.splice(Number(i), 1); return wiaPagesView(); });
  h('scanner:clear', () => { wiaPages = []; return true; });
  h('scanner:save', async (opts) => {
    opts = opts || {};
    if (!wiaPages.length) throw new Error('Scan a page first.');
    const pdf = await wia.imagesToPdf(wiaPages.map(p => p.buf));
    const title = String(opts.title || '').trim().slice(0, 180) || `Scan ${new Date().toISOString().slice(0, 10)}`;
    const res = await addLibraryBuffers('document', [{ name: title.replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.pdf', buf: pdf }], '', { title });
    if (res.added) wiaPages = [];
    return res;
  });
  h('mail:prep', (id) => { store.mailPrepWant(String(id)); libChanged(); inboxSoon(300); return true; });
  h('mail:rules', () => store.mailRules());
  h('mail:ruleSave', (r) => { const x = store.saveMailRule(r || {}); notifyChanged(); return x; });
  h('mail:ruleDelete', (id) => { store.deleteMailRule(String(id)); notifyChanged(); return true; });
  h('mail:ruleMove', (id, by) => { store.moveMailRule(String(id), Number(by)); notifyChanged(); return true; });
  h('mail:rulesRun', (ids, ruleId) => { const n = store.applyMailRules(Array.isArray(ids) ? ids.map(String) : null, { onlyRule: ruleId ? String(ruleId) : '' }); if (n) libChanged(); return n; });
  setTimeout(() => inboxSoon(1000), 30000); setInterval(() => inboxSoon(1000), 10 * 60000);
  libChanged.after = () => { if (!inboxBusy) inboxSoon(20000); if (!mBusy) meaningSoon(20000); };
  setTimeout(() => meaningSoon(1000), 45000); setInterval(() => meaningSoon(1000), 15 * 60000);
  /** The payments a money question is about (by payee, category, or a month named in it), with totals worked out here. */
  function paymentsFor(q) {
    const B = budgetCalc, b = store.budget(), cat = Object.fromEntries(b.categories.map(c => [c.id, c.name]));
    const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    const low = q.toLowerCase(), mi = MONTHS.findIndex(m => new RegExp('\\b' + m.slice(0, 3) + '(' + m.slice(3) + ')?\\b').test(low));
    const yr = (low.match(/\b(20\d\d)\b/) || [])[1];
    const stop = new Set(['how', 'much', 'many', 'did', 'spend', 'spent', 'what', 'when', 'the', 'and', 'for', 'was', 'were', 'have', 'has', 'with', 'from', 'this', 'that', 'last', 'month', 'months', 'year', 'week', 'paid', 'pay', 'payments', 'payment', 'money', 'total', 'often', 'does', 'cost', 'costs', 'about', 'there', 'any', 'all', 'since', 'than', 'more', 'less', 'go', 'goes', 'went', 'up', 'down', 'at', 'on', 'in', 'to', 'my', 'i', 'me', 'is', 'it', 'of', 'a', ...MONTHS, ...MONTHS.map(m => m.slice(0, 3))]);
    const words = (low.match(/[a-z0-9&]+/g) || []).filter(w => w.length > 2 && !stop.has(w) && !/^20\d\d$/.test(w));
    let list = b.transactions.filter(t => words.length ? words.some(w => (t.description + ' ' + (cat[t.categoryId] || '')).toLowerCase().includes(w)) : true);
    if (mi >= 0) list = list.filter(t => Number(t.date.slice(5, 7)) === mi + 1 && (!yr || t.date.startsWith(yr)));
    else if (yr) list = list.filter(t => t.date.startsWith(yr));
    if (!words.length && mi < 0 && !yr) return '';
    list.sort((a, b2) => a.date.localeCompare(b2.date));
    if (!list.length) return 'No payments match the words in the question.';
    const gbp = (p) => (p < 0 ? '-' : '') + '£' + (Math.abs(p) / 100).toFixed(2);
    const out = -list.filter(t => t.amount < 0).reduce((a, t) => a + t.amount, 0), inn = list.filter(t => t.amount > 0).reduce((a, t) => a + t.amount, 0);
    const byMonth = {}; for (const t of list) { const k = t.date.slice(0, 7); byMonth[k] = (byMonth[k] || 0) + t.amount; }
    return [`${list.length} matching payment${list.length === 1 ? '' : 's'} (${list[0].date} to ${list[list.length - 1].date}): money out ${gbp(out)}, money in ${gbp(inn)}.`,
      'By month (in minus out): ' + Object.entries(byMonth).map(([k, v]) => `${k} ${gbp(v)}`).join('; '),
      'The payments (oldest first' + (list.length > 80 ? ', the latest 80' : '') + '):', ...list.slice(-80).map(t => `- ${t.date} ${t.description}${cat[t.categoryId] ? ` [${cat[t.categoryId]}]` : ''} ${gbp(t.amount)}`)].join('\n');
  }
  /** Work out what to ask for a request, ask the model on this PC, and return the answer with the papers it read. */
  async function aiAnswer(kind, args, signal, onToken) {
    const st = aiSettings(); args = args || {};
    const me = (store.data.settings.letterFrom || {}).name; ai.setName(me);
    let messages, sources = [];
    if (kind === 'explain' || kind === 'reply') {
      const e = store._allLibrary().find(x => x.id === String(args.id)); if (!e) throw new Error('Document not found');
      const t = letterText(e); if (!t.trim()) throw new Error("OpenSafe hasn't read any words in this one yet (a photo may still be being read). Try again in a minute.");
      sources = [{ n: 1, id: e.id, title: e.title, from: e.from || '', date: e.docDate || e.textDate || '' }];
      if (kind === 'explain') messages = ai.explainPrompt(e, t);
      else {
        let history = '';
        if (e.caseName) { try { history = caseMaterial(e.caseName).timeline; } catch (_) {} }
        messages = ai.replyPrompt(e, t, String(args.aim || 'Reply to this letter').slice(0, 500), String(args.points || '').slice(0, 2000), history);
      }
    } else if (kind === 'week') {
      const t0 = budgetNow().today, t7 = budgetCalc.addDays(t0, 7), gbp = (p) => '£' + (Math.abs(p) / 100).toFixed(2);
      const KIND = { appt: 'Appointment', letter: 'Date in a letter', reminder: 'Reminder', bill: 'Bill', income: 'Money in' };
      const dayName = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
      // overdue reminders first (from the last 30 days), then the next seven days
      const ev = store.calendarEvents(budgetCalc.addDays(t0, -30), t7, t0).filter(x => x.date >= t0 || x.kind === 'reminder');
      const items = ev.map(x => `- ${x.date < t0 ? 'OVERDUE since ' + dayName(x.date) : dayName(x.date)}${x.time ? ' at ' + x.time : ''}: ${KIND[x.kind]}: ${x.kind === 'bill' || x.kind === 'income' ? `${x.title} ${gbp(x.amount)}` : x.title}${x.sub ? ` (${x.sub.slice(0, 160)})` : ''}`).join('\n');
      const ib = store.inboxList().slice(0, 12);
      sources = ib.map((e, i) => ({ n: i + 1, id: e.id, title: e.title, from: e.from || '', date: e.docDate || e.textDate || '' }));
      const inbox = ib.map((e, i) => { const p = e.prep || {}; return `- [${i + 1}] ${e.title}${e.from ? ' from ' + e.from : ''}${p.whatToDo ? `: ${p.whatToDo}` : p.summary ? `: ${p.summary.slice(0, 200)}` : ''}${p.deadline ? ` (by ${dayName(p.deadline)})` : ''}`; }).join('\n');
      if (!items && !inbox) throw new Error('Nothing is coming up in the next seven days, and the Inbox is empty.');
      messages = ai.weekPrompt(items, inbox);
    } else if (kind === 'compare') {
      const all = store._allLibrary(), pick = (id) => { const e = all.find(x => x.id === String(id)); if (!e) throw new Error('Document not found'); const t = letterText(e); if (!t.trim()) throw new Error(`OpenSafe hasn't read any words in "${e.title}" yet.`); return { e, t }; };
      let [x, y] = [pick(args.a), pick(args.b)]; const when = (e) => e.docDate || e.textDate || (e.createdAt || '').slice(0, 10);
      if (when(x.e) > when(y.e)) [x, y] = [y, x]; // [1] is the older one
      sources = [x, y].map((p, i) => ({ n: i + 1, id: p.e.id, title: p.e.title, from: p.e.from || '', date: when(p.e) }));
      messages = ai.comparePrompt(x.e, x.t, y.e, y.t);
    } else if (kind === 'caseBrief' || kind === 'caseNext') {
      const name = String(args.caseName || ''); const meta = (store.data.caseList || []).find(c => c.name.toLowerCase() === name.toLowerCase()) || {};
      const m = caseMaterial(name); sources = m.used;
      messages = ai.casePrompt(name, meta.aim || '', m.timeline, m.papers, kind === 'caseNext' ? 'next' : 'brief');
    } else if (kind === 'ask') {
      const r = store.askPaperwork(String(args.q || ''), String(args.caseName || ''));
      const byMeaning = await meaningFind(String(args.q || ''), String(args.caseName || ''));
      const hits = byMeaning.length ? meaning.fuse(r.results, byMeaning, 8) : r.results.slice(0, 8);
      // your things and projects too, when the question isn't just about one case
      const th = args.caseName ? { items: [], projects: [] } : store.askThings(String(args.q || ''));
      const things = th.items.map(x => Object.assign({ kind: 'item' }, x)).concat(th.projects.map(x => Object.assign({ kind: 'project' }, x)));
      if (!hits.length && !things.length) throw new Error(args.caseName ? 'Nothing in this case matches that question. Try other words.' : 'Nothing in your papers, items or projects matches that question. Try other words (for example the name of the thing, the organisation, or "pension").');
      sources = hits.map((h, i) => ({ n: i + 1, id: h.id, title: h.title, from: h.from, date: h.date, where: h.where, passage: h.passage, how: h.how }))
        .concat(things.map((x, i) => ({ n: hits.length + i + 1, id: x.kind + ':' + x.id, title: x.title, from: x.kind === 'item' ? 'Item in OpenSafe' : 'Project in OpenSafe', date: '' })));
      messages = ai.askPrompt(String(args.q), hits, things);
    } else if (kind === 'money') {
      const bn = budgetNow(); const text = require('./habits').habitsText(bn && bn.habits, bn && bn.check);
      if (!text) throw new Error('Import at least one whole month of bank statements first (Money → Import statement).');
      const q = String(args.q || '').slice(0, 300);
      messages = ai.moneyPrompt(text, q, q ? paymentsFor(q) : '');
    } else if (ai.PLAN_KINDS.includes(kind)) {
      const t = args.target || {}, target = t.project ? { project: String(t.project) } : { caseName: String(t.caseName || '') };
      const b = store.planBrief(target);
      let extra = '';
      if (target.caseName && (kind === 'planReview' || kind === 'planNext')) { try { extra = caseMaterial(target.caseName).timeline; } catch (_) {} }
      const a = {}; for (const k of ['node', 'path', 'goal', 'q', 'option', 'others']) a[k] = String(args[k] || '').replace(/\s+/g, ' ').slice(0, 300);
      messages = ai.planPrompt(kind, b.text, a, extra);
    } else throw new Error('Unknown request');
    const text = await ai.chat({ model: st.model, messages, signal, onToken });
    return { text, sources, model: st.model };
  }
  h('ai:run', async (kind, args, job) => {
    const ac = new AbortController(); aiJobs.set(String(job), ac);
    try { return await aiAnswer(kind, args, ac.signal, (t) => { if (win && !win.isDestroyed()) win.webContents.send('ai:token', { job, t }); }); } finally { aiJobs.delete(String(job)); }
  });
  // ---------- the secretary in its own window, so OpenSafe can be used while it works ----------
  const secWins = new Map(); // webContents id → { w, ac, done, id (letter), reply }
  h('ai:window', (req) => {
    req = req || {};
    const kinds = ['explain', 'reply', 'caseBrief', 'caseNext', 'ask', 'planReview', 'planNext', 'money', 'compare', 'week'];
    if (!kinds.includes(req.kind)) throw new Error('Unknown request');
    const w = new BrowserWindow({
      width: 820, height: 860, minWidth: 520, minHeight: 420, title: String(req.title || 'Secretary').slice(0, 120) + ' · OpenSafe secretary',
      backgroundColor: '#f6f5f2', icon: path.join(__dirname, 'renderer', 'icon.png'), show: false, autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'secretary-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false }
    });
    w.setMenuBarVisibility(false);
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    const job = { w, ac: new AbortController(), done: null, id: req.args && req.args.id ? String(req.args.id) : '', reply: req.kind === 'reply' };
    const wcId = w.webContents.id; secWins.set(wcId, job);
    w.on('closed', () => { job.ac.abort(); secWins.delete(wcId); });
    w.once('ready-to-show', () => w.show());
    w.webContents.once('did-finish-load', async () => {
      const send = (ch, d) => { if (!w.isDestroyed()) w.webContents.send(ch, d); };
      send('sec:init', { title: String(req.title || ''), kind: req.kind, canSave: !!job.id && req.kind === 'explain', reply: job.reply });
      try {
        const res = await aiAnswer(req.kind, req.args || {}, job.ac.signal, (t) => send('sec:token', t));
        job.done = res; send('sec:done', res);
        if (!w.isDestroyed() && !w.isFocused()) w.flashFrame(true); // the taskbar button flashes when it's ready
      } catch (e) { send('sec:error', e.name === 'AbortError' ? 'Stopped.' : friendly(e).message); }
    });
    w.loadFile(path.join(__dirname, 'renderer', 'secretary.html'));
    return true;
  });
  const secJob = (e) => secWins.get(e.sender.id);
  ipcMain.handle('sec:stop', (e) => { const j = secJob(e); if (j) j.ac.abort(); return true; });
  ipcMain.handle('sec:copy', (e, text) => { if (!secJob(e)) return false; require('electron').clipboard.writeText(String(text || '').slice(0, 200000)); return true; });
  ipcMain.handle('sec:save', (e) => {
    const j = secJob(e); if (!j || !j.done || !j.id) return false;
    const en = store._allLibrary().find(x => x.id === j.id); if (!en) return false;
    const note = `Secretary (${new Date().toLocaleDateString('en-GB')}):\n${j.done.text}`;
    store.saveLibraryEntry(Object.assign({}, en, { notes: ((en.notes || '') + (en.notes ? '\n\n' : '') + note).slice(0, 20000) }));
    libChanged(); return true;
  });
  // open a letter it read, or put the drafted reply into a new letter: in the main window
  ipcMain.handle('sec:open', (e, id) => { if (!secJob(e) || !win || win.isDestroyed()) return false; if (win.isMinimized()) win.restore(); win.focus(); win.webContents.send('nav:libOpen', String(id)); return true; });
  ipcMain.handle('sec:letter', (e) => { const j = secJob(e); if (!j || !j.done || !j.reply || !win || win.isDestroyed()) return false; if (win.isMinimized()) win.restore(); win.focus(); win.webContents.send('ai:toLetter', { id: j.id, text: j.done.text }); return true; });
  // ---------- projects and plans ----------
  const planTarget = (t) => { t = t || {}; return t.project ? { project: String(t.project) } : { caseName: String(t.caseName || '').slice(0, 120) }; };
  h('project:save', (p) => store.saveProject(p));
  h('project:delete', (id) => { const r = store.deleteProject(String(id)); setTimeout(() => { try { store.removeProjectFolder(String(id)); } catch (_) {} }, 75000); return r; }); // photos go once it can't be undone
  h('project:filesPick', async (id) => {
    const p = store.projects().find(x => x.id === String(id)); if (!p) throw new Error('Project not found');
    const r = await dialog.showOpenDialog(win, { title: `Photos and videos for ${p.name}`, properties: ['openFile', 'multiSelections'], filters: [{ name: 'Photos and videos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'mov', 'm4v', 'webm', 'avi', 'mkv', '3gp'] }] });
    if (r.canceled) return { added: 0, errors: [] };
    const res = { added: 0, errors: [] };
    for (const f of r.filePaths.slice(0, 100)) {
      try {
        const isVideo = /\.(mp4|mov|m4v|webm|avi|mkv|3gp)$/i.test(f);
        if (fs.statSync(f).size > (isVideo ? 1024 : 100) * 1024 * 1024) throw new Error(isVideo ? 'over 1 GB' : 'over 100 MB');
        store.addProjectFile(p.id, path.basename(f), fs.readFileSync(f)); res.added++;
      } catch (e) { res.errors.push(`${path.basename(f)}: ${e.message}`); }
    }
    return res;
  });
  h('project:fileSet', (id, fileId, patch) => store.setProjectFile(String(id), String(fileId), patch));
  h('project:fileRemove', (id, fileId) => store.removeProjectFile(String(id), String(fileId)));
  // the project (or a case's plan) as a PDF: map, choices, steps, money, notes and photos (made smaller to fit)
  h('plan:pdf', async (t) => {
    const target = planTarget(t), { nativeImage } = require('electron');
    const b = store.planBrief(target); // checks it exists
    const p = target.project ? store.projects().find(x => x.id === target.project) : null;
    const meta = p || (store.data.caseList || []).find(c => c.name.toLowerCase() === String(target.caseName).toLowerCase()) || { name: target.caseName };
    const plan = b.plan, about = (a) => a.startsWith('n:') ? ((plan.map.nodes.find(n => n.id === a.slice(2)) || {}).text || '') : a.startsWith('t:') ? ((plan.tasks.find(k => k.id === a.slice(2)) || {}).text || '') : '';
    const photos = [];
    for (const f of ((p && p.files) || []).filter(x => x.kind === 'photo').slice(0, 30)) {
      try { const img = nativeImage.createFromBuffer(store.readAttachment(p.id, f.file)); if (img.isEmpty()) continue; const sz = img.getSize(); const small = sz.width > 900 ? img.resize({ width: 900 }) : img;
        photos.push({ src: 'data:image/jpeg;base64,' + small.toJPEG(72).toString('base64'), caption: f.caption, about: about(f.about || ''), addedAt: f.addedAt }); } catch (_) { /* a photo that can't be read is left out */ }
    }
    const info = { title: b.title, kind: p ? p.kind : '', status: p ? p.status : '', aim: meta.aim || '', caseName: p ? '' : b.title,
      items: p ? (p.assetIds || []).map(i => (store.getAsset(i) || {}).name).filter(Boolean) : [], docs: p ? (p.docIds || []).map(i => (store._allLibrary().find(e => e.id === i) || {}).title).filter(Boolean) : [],
      tx: p ? store.projectTransactions(p.id) : [], photos };
    const r = await dialog.showSaveDialog(win, { title: 'Save the plan as a PDF', defaultPath: path.join(app.getPath('documents'), `${b.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Plan'} - plan ${new Date().toISOString().slice(0, 10)}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, Buffer.from(await renderHtmlToPdf(require('./projectpdf').html(plan, info, new Date().toISOString().slice(0, 10)))));
    shell.openPath(r.filePath);
    return { path: r.filePath };
  });
  h('plan:get', (t) => store.getPlan(planTarget(t)));
  h('plan:save', (t, plan) => store.savePlan(planTarget(t), plan));
  h('plan:op', (t, op, a) => store.planOp(planTarget(t), String(op), a));
  h('plan:text', (t) => store.planBrief(planTarget(t)).text);
  // the secretary's suggestions, read into a list to tick (ideas, steps, pros and cons)
  h('plan:suggest', async (kind, args, job) => {
    if (!['planIdeas', 'planSteps', 'planProsCons'].includes(kind)) throw new Error('Unknown request');
    const ac = new AbortController(); aiJobs.set(String(job), ac);
    try {
      const res = await aiAnswer(kind, args, ac.signal, null);
      const P = require('./plan');
      return kind === 'planProsCons' ? Object.assign({ text: res.text }, P.parseProsCons(res.text)) : { text: res.text, items: P.parseList(res.text) };
    } finally { aiJobs.delete(String(job)); }
  });
  h('lib:pointsMode', (id, mode) => libNote(store.setPointsMode(String(id), String(mode || ''))));
  h('lib:pointHide', (id, key, hide) => libNote(store.setPointHidden(String(id), String(key), !!hide)));
  h('lib:suggestion', (id, use, keys) => { const r = libNote(store.useSuggestion(String(id), !!use, Array.isArray(keys) ? keys.map(String) : null)); if (r && r.caseName) refreshSuggestionsSoon(); return r; });
  h('lib:get', (id) => store.getLibraryEntry(String(id)));
  h('lib:text', (id, fileId) => store.libraryText(String(id), String(fileId)));
  // all of a paper's words, for reading aloud
  h('lib:readText', (id) => { const e = store._allLibrary().find(x => x.id === String(id)); if (!e) throw new Error('Document not found'); return { title: e.title, from: e.from || '', text: letterText(e) }; });
  h('lib:search', (kind, q) => store.librarySearch(kind === 'data' ? 'data' : 'document', String(q || '').slice(0, 200)));
  h('lib:removeFile', (id, fileId) => libNote(store.removeLibraryFile(String(id), String(fileId))));
  h('lib:delete', (id) => libNote(store.deleteLibraryEntry(String(id))));
  h('lib:restore', (id) => libNote(store.restoreLibraryEntry(String(id))));
  h('lib:purge', async (id) => {
    const e = store.libraryBinView().find(x => x.id === String(id));
    if (!e) return false;
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Delete for good', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Delete for good', message: `Delete "${e.title}" for good?`, detail: `Its ${e.files} file${e.files === 1 ? '' : 's'} will be removed from this PC. This can't be undone (backups you made earlier still have it).` });
    if (r.response !== 0) return false;
    return libNote(store.purgeLibraryEntry(e.id));
  });
  h('lib:vault', (id, to) => libNote(store.moveLibraryToVault(String(id), !!to)));
  h('lib:open', async (id, fileId) => {
    const { name, buffer } = store.readLibraryFile(String(id), String(fileId));
    const dir = path.join(OPEN_DIR, crypto.randomBytes(6).toString('hex'));
    fs.mkdirSync(dir, { recursive: true });
    const p = path.join(dir, String(name).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || 'file');
    fs.writeFileSync(p, buffer);
    const err = await shell.openPath(p);
    if (err) throw new Error(err);
    return true;
  });
  h('lib:saveCopy', async (id, fileId) => {
    const { name, buffer } = store.readLibraryFile(String(id), String(fileId));
    const r = await dialog.showSaveDialog(win, { title: 'Save a copy', defaultPath: path.join(app.getPath('documents'), name) });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, buffer);
    return r.filePath;
  });
  h('lib:preview', async (id, fileId) => {
    // A small picture of an image or the first page of a PDF, for the list and the document page.
    const { name, buffer } = store.readLibraryFile(String(id), String(fileId));
    const ext = path.extname(name).toLowerCase();
    if (['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext)) {
      const img = nativeImage.createFromBuffer(buffer);
      if (img.isEmpty()) return null;
      const sz = img.getSize(), k = Math.min(1, 900 / Math.max(sz.width, sz.height));
      return img.resize({ width: Math.round(sz.width * k), height: Math.round(sz.height * k) }).toDataURL();
    }
    if (ext === '.pdf') return libPdfPreview(buffer);
    return null;
  });
  // Reading files inside OpenSafe
  h('lib:openLink', async (url) => {
    const u = String(url || '').slice(0, 2000);
    if (!/^(https?:\/\/|mailto:)/i.test(u)) throw new Error('Only web and email links can be opened.');
    const r = await dialog.showMessageBox(win, { type: 'question', buttons: ['Open in my browser', 'Copy link', 'Cancel'], defaultId: 2, cancelId: 2, title: 'Open link', message: 'Open this link from the email?', detail: u + '\n\nOnly open links you trust. Links in unexpected emails can lead to fake websites.' });
    if (r.response === 0) await shell.openExternal(u);
    else if (r.response === 1) clipboard.writeText(u);
    return r.response;
  });
  h('lib:view', async (id, fileId) => {
    const e = store.getLibraryEntry(String(id));
    const f = e.files.find(x => x.id === String(fileId));
    if (!f) throw new Error('File not found');
    const { buffer } = store.readLibraryFile(e.id, f.id);
    const v = await viewer.view(f.name, buffer);
    if (v.kind === 'image') v.url = `keep://file/${encodeURIComponent(e.id)}/${encodeURIComponent(f.file)}`;
    return Object.assign(v, { name: f.name, size: f.size });
  });
  h('lib:pdfPage', async (id, fileId, n, width) => {
    const { buffer } = store.readLibraryFile(String(id), String(fileId));
    const png = await viewer.pdfPage(String(fileId), buffer, Number(n), Number(width));
    return 'data:image/png;base64,' + png.toString('base64');
  });
  h('lib:mailAttachment', async (id, fileId, index, how) => {
    const { name, buffer } = store.readLibraryFile(String(id), String(fileId));
    const a = viewer.emailAttachment(buffer, index, name);
    if (how === 'open') {
      const dir = path.join(OPEN_DIR, crypto.randomBytes(6).toString('hex'));
      fs.mkdirSync(dir, { recursive: true });
      const p = path.join(dir, a.name);
      fs.writeFileSync(p, a.bytes);
      const err = await shell.openPath(p);
      if (err) throw new Error(err);
      return true;
    }
    if (how === 'data') { // keep it in Emails (other files) as its own entry
      const res = await addLibraryBuffers('data', [{ name: a.name, buf: a.bytes }], '', { folder: 'Email attachments' });
      return res;
    }
    if (how === 'doc') { // add it to Documents, dated and from the same as the email it came with
      const e = store.getLibraryEntry(String(id));
      const fields = { from: e.from || '', docDate: e.docDate || '', caseName: e.caseName || '', notes: 'Attached to the email "' + ((e.email && e.email.subject) || e.title || '') + '"' };
      return addLibraryBuffers('document', [{ name: a.name, buf: a.bytes }], '', fields, { each: true });
    }
    const r = await dialog.showSaveDialog(win, { title: 'Save attachment', defaultPath: path.join(app.getPath('documents'), a.name) });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, a.bytes);
    return r.filePath;
  });
  h('lib:readNow', () => { readSoon(); return true; });
  // Bundle PDF: chosen entries in date order, with a contents page and page numbers
  h('help:guide', () => shell.openExternal('https://github.com/guestymark-SPR/OpenSafe#readme').then(() => true));
  h('sync:now', () => syncTick({ quiet: false }));
  h('sync:resolve', async () => { const p = sync.plan(); if (p.action === 'conflict' || p.action === 'first') await askSync(p); else await syncTick({ quiet: false }); return sync.status(); });
  h('sync:stop', () => { clearInterval(syncTimer); syncTimer = null; sync.setFolder(''); sync.cfg.conflict = false; sync._writeLocal(); notifyChanged(); return sync.status(); });
  h('sync:choose', async () => {
    if (store.isEncrypted() === false) {
      const w = await dialog.showMessageBox(win, { type: 'warning', title: 'Two PCs', noLink: true, buttons: ['Continue anyway', 'Cancel'], defaultId: 1, cancelId: 1,
        message: 'Password protection is off, so the copy in the shared folder won\'t be encrypted.',
        detail: 'Anyone who can open that folder (for example in OneDrive on the web) could read your items, letters and photos. Turning on password protection first (Settings) keeps the shared copy encrypted.' });
      if (w.response !== 0) return null;
    }
    const r = await dialog.showOpenDialog(win, { title: 'Choose the shared folder (the same one on both PCs)', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    sync.setFolder(r.filePaths[0]);
    sync.afterLoad();
    if (!syncTimer) syncTimer = setInterval(() => syncTick().catch(() => {}), 90 * 1000);
    return syncTick({ quiet: false });
  });
  h('watch:status', () => watcher.status());
  h('watch:stop', () => { const st = watcher.set(''); notifyChanged(); return st; });
  h('watch:choose', async (kind) => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a folder to watch (new files in it are added to OpenSafe)', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const f = r.filePaths[0];
    const inside = (c, p) => { const r = path.relative(p, c); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); };
    if (inside(f, DATA_DIR) || inside(DATA_DIR, f)) throw new Error('Choose a folder outside OpenSafe\'s own data folder.');
    const st = watcher.set(f, kind);
    notifyChanged();
    return st;
  });
  h('summary:set', (on) => { const p = readPrefs(); p.weekly = !!on; writePrefs(p); return !!on; });
  h('summary:show', () => weeklySummary(true));
  h('summary:text', () => { writeSchedule(); return summaryText(readPrefs().schedule, localISO()); });
  h('calendar:events', (from, to) => store.calendarEvents(String(from), String(to), budgetNow().today));
  h('appt:save', (a) => { const r = store.saveAppointment(a); notifyChanged(); return r; });
  h('appt:delete', (id) => { const r = store.deleteAppointment(String(id)); notifyChanged(); return r; });
  // the secretary gets an appointment ready: questions to ask and things to bring, from the letter and the case
  h('appt:suggest', async (id) => {
    const a = (store.data.appointments || []).find(x => x.id === String(id)); if (!a) throw new Error('Appointment not found');
    const st = aiSettings(); if (!st.on) throw new Error('Turn the secretary on first (Settings → Secretary).');
    ai.setName((store.data.settings.letterFrom || {}).name);
    const used = [], parts = []; let timeline = '';
    const add = (e, max) => { const t = letterText(e); if (!t.trim() || used.some(u => u.id === e.id)) return; const n = used.length + 1; parts.push(ai.paper(n, e, t, max)); used.push({ n, id: e.id, title: e.title, from: e.from || '', date: e.docDate || e.textDate || '' }); };
    const letter = a.libraryId ? store._allLibrary().find(e => e.id === a.libraryId) : null;
    if (letter) add(letter, 12000);
    if (a.caseName) { try { const m = caseMaterial(a.caseName); timeline = m.timeline; for (const e of m.list.filter(e => !e.sent).sort((x, y) => (y.docDate || y.textDate || '').localeCompare(x.docDate || x.textDate || '')).slice(0, 3)) add(e, 5000); } catch (_) {} }
    if (!used.length && !timeline) throw new Error('Link the appointment to a case or a letter first, so the secretary has something to read.');
    const ac = new AbortController(), job = 'appt-' + Date.now(); aiJobs.set(job, ac);
    let raw; try { raw = await ai.chat({ model: st.model, messages: ai.apptPrompt(a, parts.join('\n'), timeline), format: 'json', maxTokens: 1500, signal: ac.signal }); } finally { aiJobs.delete(job); }
    let j; try { j = JSON.parse(raw); } catch (_) { throw new Error('The secretary\'s answer couldn\'t be read. Try again.'); }
    const clean = (list) => (Array.isArray(list) ? list : []).map(x => typeof x === 'string' ? { text: x, from: 0 } : x || {}).map(x => ({ text: String(x.text || '').replace(/\s+/g, ' ').trim().slice(0, 300), from: used.some(u => u.n === Number(x.from)) ? Number(x.from) : 0 })).filter(x => x.text).slice(0, 8);
    return { questions: clean(j.questions), bring: clean(j.bring), sources: used, model: st.model };
  });
  // the Calendar on paper: a month (landscape) or a week, as a PDF to print
  h('calendar:pdf', async (opts) => {
    opts = opts || {};
    const CP = require('./calprint'), mode = opts.mode === 'week' ? 'week' : 'month', day = /^\d{4}-\d{2}-\d{2}$/.test(String(opts.day)) ? String(opts.day) : budgetNow().today;
    const [from, to] = CP.span(mode, day), kinds = (Array.isArray(opts.kinds) ? opts.kinds : []).map(String).filter(k => CP.KIND[k]);
    const html = CP.html({ mode, day, kinds, events: store.calendarEvents(from, to, budgetNow().today), name: (store.data.settings.letterFrom || {}).name || '' });
    const pdf = await renderHtmlToPdf(html, { preferCSSPageSize: true, margins: { marginType: 'none' }, landscape: mode === 'month' });
    const name = mode === 'week' ? `Calendar week of ${CP.span('week', day)[0]}` : `Calendar ${day.slice(0, 7)}`;
    const r = await dialog.showSaveDialog(win, { title: 'Save the calendar to print', defaultPath: path.join(app.getPath('documents'), name + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, pdf); shell.openPath(r.filePath);
    return { path: r.filePath };
  });
  // an appointment pack: a front page, then the letters chosen, in one PDF
  h('appt:pack', async (id, opts) => {
    opts = opts || {};
    const a = (store.data.appointments || []).find(x => x.id === String(id)); if (!a) throw new Error('Appointment not found');
    const today = budgetNow().today, me = store.data.settings.letterFrom || {};
    const letter = a.libraryId ? store._allLibrary().find(e => e.id === a.libraryId) || null : null;
    let rows = [];
    if (a.caseName && opts.timeline !== false) { try { rows = store.caseSummary(a.caseName, today).rows.slice(-12); } catch (_) {} }
    const entries = (Array.isArray(opts.attach) ? opts.attach : []).map(String).map(i => { try { return store.getLibraryEntry(i); } catch (_) { return null; } }).filter(e => e && (e.files || []).length);
    const attached = bundle.orderEntries(entries, 'oldest').map(e => ({ title: e.title, from: e.from, date: e.docDate || e.textDate || '' }));
    const front = require('./apptpack').frontHtml({ a, letter, rows, attached, me, today });
    const safe = (s) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
    const r = await dialog.showSaveDialog(win, { title: 'Save appointment pack', defaultPath: path.join(app.getPath('documents'), `${safe(a.title) || 'Appointment'} ${a.date} pack.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    let bytes, pages, skipped = [];
    if (entries.length) {
      const res = await bundle.buildBundle({ entries, viewer, title: a.title + ' — appointment pack', order: 'oldest', contents: false, numbers: true, readFile: (eid, fid) => store.readLibraryFile(eid, fid), renderHtml: renderHtmlToPdf, frontHtml: front });
      bytes = res.bytes; pages = res.pages; skipped = res.skipped;
    } else { bytes = Buffer.from(await renderHtmlToPdf(front)); pages = null; }
    fs.writeFileSync(r.filePath, bytes);
    if (skipped.length) await dialog.showMessageBox(win, { type: 'warning', title: 'Appointment pack', message: 'Saved, but some files weren\'t included', detail: skipped.join('\n') });
    shell.openPath(r.filePath);
    return { path: r.filePath, pages, documents: entries.length };
  });
  // the calendar as a file for Google, Outlook or the phone: the next 12 months of what you choose
  h('calendar:ics', async (kinds) => {
    const want = new Set(Array.isArray(kinds) && kinds.length ? kinds : ['appt', 'letter', 'reminder', 'bill', 'income']);
    const today = budgetNow().today, d = new Date(today + 'T00:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + 1);
    const ev = store.calendarEvents(today, d.toISOString().slice(0, 10), today).filter(x => want.has(x.kind));
    const NAME = { appt: 'Appointment', letter: 'From a letter', reminder: '', bill: 'Bill', income: 'Income' };
    const gbp = (p) => '£' + (p / 100).toFixed(2);
    const list = ev.map(x => ({ date: x.date, time: x.time, endTime: x.endTime, where: x.kind === 'appt' ? (x.sub || '').split(' · ')[0] : '', kind: NAME[x.kind] || 'Reminder',
      assetName: x.title, summary: x.kind === 'reminder' ? x.title : x.kind === 'bill' || x.kind === 'income' ? `${x.title} ${x.kind === 'income' ? '+' : '−'}${gbp(x.amount)}` : x.kind === 'letter' ? `${x.title} (from a letter)` : x.title,
      desc: x.kind === 'letter' ? x.sub : undefined, appointmentId: x.ref.appointmentId, uid: `${x.kind}-${Object.values(x.ref)[0] || ''}-${x.date}`.replace(/[^a-z0-9-]/gi, '') }));
    const r = await dialog.showSaveDialog(win, { title: 'Save calendar file', defaultPath: path.join(app.getPath('documents'), `OpenSafe calendar ${today}.ics`), filters: [{ name: 'Calendar', extensions: ['ics'] }] });
    if (r.canceled || !r.filePath) return null;
    const out = ics.build(list);
    fs.writeFileSync(r.filePath, out.text.replace('X-WR-CALNAME:OpenSafe reminders', 'X-WR-CALNAME:OpenSafe'), 'utf8');
    shell.showItemInFolder(r.filePath);
    return { path: r.filePath, count: out.count };
  });
  h('reminders:ics', async () => {
    const list = store.reminders(new Date(), 366).filter(r => r.daysLeft >= 0);
    if (!list.length) throw new Error('There are no reminders in the next 12 months.');
    const r = await dialog.showSaveDialog(win, { title: 'Save calendar file', defaultPath: path.join(app.getPath('documents'), `OpenSafe reminders ${new Date().toISOString().slice(0, 10)}.ics`), filters: [{ name: 'Calendar', extensions: ['ics'] }] });
    if (r.canceled || !r.filePath) return null;
    const out = ics.build(list);
    fs.writeFileSync(r.filePath, out.text, 'utf8');
    return { path: r.filePath, count: out.count };
  });
  // ---- PDF forms ----
  h('form:read', async (id, fileId) => {
    const { name, buffer } = store.readLibraryFile(String(id), String(fileId));
    if (!/\.pdf$/i.test(name)) throw new Error('Only PDF forms can be filled in.');
    const r = await pdfform.read(buffer, { me: store.letterBook().me, remembered: store.formAnswers() });
    return Object.assign(r, { name });
  });
  h('form:fill', async (id, fileId, values, opts) => {
    opts = opts || {};
    const { name, buffer } = store.readLibraryFile(String(id), String(fileId));
    const clean = {};
    for (const [k, v] of Object.entries(values || {})) clean[String(k).slice(0, 300)] = typeof v === 'boolean' ? v : String(v ?? '').slice(0, 5000);
    const r = await pdfform.fill(buffer, clean, { flatten: !!opts.flatten });
    const base = name.replace(/\.pdf$/i, '').replace(/ \(filled( in)?\)$/i, '');
    const rec = store.addLibraryFile(String(id), `${base} (filled in).pdf`, Buffer.from(r.bytes));
    if (opts.remember && opts.labels) store.rememberFormAnswers(Object.fromEntries(Object.entries(opts.labels).filter(([, v]) => typeof v === 'string')));
    libChanged(); readSoon();
    return { fileId: rec.id, filled: r.filled };
  });
  // ---- complaints and subject access requests ----
  h('complaint:save', (c) => { const r = store.saveComplaint(c || {}); notifyChanged(); return r; });
  h('complaint:delete', (id) => { store.deleteComplaint(String(id)); notifyChanged(); return true; });
  h('complaint:templates', () => Object.fromEntries(Object.entries(complaints.TEMPLATES).map(([k, t]) => [k, { name: t.name, steps: t.steps.map(x => ({ name: x.name, how: x.how })) }])));
  h('letter:sarDraft', (org) => ({ letter: letter.draftSar(store.letterBook().me, String(org || '')), caseName: '', addresses: store.letterBook().addresses }));
  // ---- items from an order confirmation email ----
  const orderEmail = (id) => {
    const e = store.getLibraryEntry(String(id));
    const f = e.files.find(x => /\.(eml|msg)$/i.test(x.name));
    if (!f) throw new Error('This entry has no email (.eml or .msg) in it.');
    const { name, buffer } = store.readLibraryFile(e.id, f.id);
    return { e, f, name, buffer };
  };
  h('order:read', async (id) => {
    const { e, name, buffer } = orderEmail(id);
    const info = /\.msg$/i.test(name) ? doctext.msgInfo(buffer) : doctext.emailInfo(buffer);
    const text = await doctext.extractText(name, buffer);
    const r = orderinfo.parse(text, { from: info.from || e.from, subject: info.subject || e.title, date: info.date || e.docDate });
    return Object.assign(r, { categories: store.data.categories, locations: store.data.locations });
  });
  h('order:make', async (id, p) => {
    p = p || {};
    const { e, f, name, buffer } = orderEmail(id);
    const list = (Array.isArray(p.items) ? p.items : []).filter(x => x && String(x.name || '').trim()).slice(0, 30);
    if (!list.length) throw new Error('Tick at least one thing to add.');
    // the email as a PDF receipt for each item (item receipts can't be email files)
    let receipt = null;
    try { const html = await bundle.fileHtml(name, buffer, viewer); if (html) receipt = Buffer.from(await renderHtmlToPdf(html)); } catch (_) { receipt = null; }
    const shop = String(p.shop || '').slice(0, 120), orderNo = String(p.orderNo || '').slice(0, 60);
    const ids = [];
    for (const x of list) {
      const qty = Math.max(1, Math.min(999, Number(x.qty) || 1));
      const a = store.saveAsset({ name: String(x.name).trim().slice(0, 200), purchasePrice: x.price, purchaseDate: p.date, supplier: shop, category: x.category || '', location: x.location || '',
        notes: [orderNo && `Order ${orderNo}`, qty > 1 && `Bought ${qty} (the price is for all of them)`].filter(Boolean).join('. ') });
      if (receipt) store.addDocument(a.id, `Receipt ${shop || 'order'}${orderNo ? ' ' + orderNo : ''}.pdf`.replace(/[\\/:*?"<>|]+/g, ' '), receipt, 'Receipt');
      store.linkLibrary([e.id], a.id, true);
      ids.push(a.id);
    }
    if (!e.from && shop) store.saveLibraryEntry({ id: e.id, from: shop });
    libChanged(); notifyChanged();
    return { ids, receipt: !!receipt };
  });
  // ---- Bills & budget ----
  const bankFiles = new Map(); // token -> { bank, buf, name } while you're looking at the preview
  const bankResult = (token, r) => Object.assign({ token, name: bankFiles.get(token).name }, r, { transactions: undefined, count: r.transactions ? r.transactions.length : 0,
    preview: (r.transactions || []).slice(0, 8), total: (r.transactions || []).reduce((t, x) => t + x.amount, 0),
    from: r.transactions && r.transactions.length ? r.transactions.reduce((m, x) => x.date < m ? x.date : m, '9999') : '', to: r.transactions && r.transactions.length ? r.transactions.reduce((m, x) => x.date > m ? x.date : m, '') : '',
    already: r.transactions ? store.alreadyImported(r.transactions, { loose: !!r.fromPdf }).length : 0 });
  h('budget:banks', () => bankcsv.BANKS.map(b => ({ id: b.id, name: b.name, how: b.how })));
  // statements: one file (CSV or PDF), several files, or every statement in a folder
  const STATEMENT = /\.(csv|txt|pdf)$/i;
  const listStatements = (dir) => {
    const out = [];
    const walk = (d, depth) => { for (const n of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, n.name); if (n.isDirectory() && depth < 3 && !n.name.startsWith('.')) walk(p, depth + 1); else if (n.isFile() && STATEMENT.test(n.name) && !n.name.startsWith('~$')) out.push(p); } };
    walk(dir, 0);
    return out.sort().slice(0, 120);
  };
  const readPart = async (part, bank, password) => {
    if (!part.isPdf) { part.result = bankcsv.read(part.buf, bank, store.budget().maps[bank]); return; }
    try { part.result = await bankpdf.read(part.buf, bank, { password: password || part.password }); part.needPassword = false; if (password) part.password = password; }
    catch (e) { if (e.needPassword) { part.needPassword = true; part.result = { ok: false, reason: password ? 'The password didn\'t open it.' : 'It has a password.' }; } else part.result = { ok: false, reason: 'Couldn\'t be read: ' + e.message }; }
  };
  const multiResult = (token) => {
    const f = bankFiles.get(token);
    const parts = f.parts.map(pt => { const r = pt.result || {}; const tx = r.transactions || [];
      return { name: pt.name, ok: !!r.ok, reason: r.ok ? '' : (r.needsMap ? 'Its columns need choosing: import this file on its own' : r.reason || ''), needPassword: !!pt.needPassword, count: tx.length,
        already: tx.length ? store.alreadyImported(tx, { loose: !!r.fromPdf }).length : 0, from: tx.reduce((m, x) => x.date < m ? x.date : m, '9999'), to: tx.reduce((m, x) => x.date > m ? x.date : m, ''),
        problems: r.problems || [], problemCount: r.problemCount || 0, check: r.check || null, fromPdf: !!r.fromPdf, scanned: !!r.scanned }; });
    const all = f.parts.filter(pt => pt.result && pt.result.ok).flatMap(pt => pt.result.transactions);
    return { token, multi: true, ok: parts.some(x => x.ok), parts, needPassword: parts.some(x => x.needPassword), count: all.length, already: parts.reduce((t, x) => t + x.already, 0),
      preview: all.slice().sort((a, b) => a.date.localeCompare(b.date)).slice(0, 8), from: all.length ? all.reduce((m, x) => x.date < m ? x.date : m, '9999') : '', to: all.reduce((m, x) => x.date > m ? x.date : m, ''),
      problemCount: parts.reduce((t, x) => t + x.problemCount, 0), name: parts.length + ' files' };
  };
  const singleResult = (token) => {
    const f = bankFiles.get(token), pt = f.parts[0];
    if (pt.needPassword) return { token, name: pt.name, needPassword: true, wrongPassword: !!pt.password || pt.result.reason.startsWith('The password') };
    return Object.assign(bankResult(token, pt.result), { scanned: !!pt.result.scanned });
  };
  h('budget:read', async (bankId, mode) => {
    let files;
    if (mode === 'folder') {
      const pick = await dialog.showOpenDialog(win, { title: 'Choose the folder with your statements', properties: ['openDirectory'] });
      if (pick.canceled || !pick.filePaths[0]) return null;
      files = listStatements(pick.filePaths[0]);
      if (!files.length) throw new Error('There are no CSV or PDF files in that folder (or the 3 levels of folders inside it).');
    } else {
      const pick = await dialog.showOpenDialog(win, { title: 'Choose the statements from your bank', properties: ['openFile', 'multiSelections'], filters: [{ name: 'CSV or PDF statements', extensions: ['csv', 'txt', 'pdf'] }, { name: 'All files', extensions: ['*'] }] });
      if (pick.canceled || !pick.filePaths.length) return null;
      files = pick.filePaths.slice(0, 120);
    }
    const parts = [];
    for (const file of files) {
      const isPdf = /\.pdf$/i.test(file), size = fs.statSync(file).size;
      if (size > (isPdf ? 40 : 20) * 1024 * 1024) { parts.push({ name: path.basename(file), isPdf, result: { ok: false, reason: `Over ${isPdf ? 40 : 20} MB, too big for a statement` } }); continue; }
      parts.push({ name: path.basename(file), isPdf, buf: fs.readFileSync(file) });
    }
    const token = crypto.randomBytes(8).toString('hex');
    bankFiles.clear(); bankFiles.set(token, { bank: String(bankId), parts, multi: parts.length > 1 });
    for (const pt of parts) if (pt.buf) await readPart(pt, String(bankId));
    if (parts.length > 1) return multiResult(token);
    const f = bankFiles.get(token); f.buf = parts[0].buf; f.name = parts[0].name;
    return singleResult(token);
  });
  // statements found in the watched folder: read them like chosen files
  h('budget:pending', () => (store.budget().pendingStatements || []).filter(p => store._allLibrary().some(e => e.id === p.entryId)));
  h('budget:readPending', async (bankId) => {
    const b = store.budget(), list = (b.pendingStatements || []).filter(p => store._allLibrary().some(e => e.id === p.entryId));
    if (!list.length) throw new Error('There are no statements waiting from the watched folder.');
    const parts = [];
    for (const p of list) { const e = store._allLibrary().find(x => x.id === p.entryId), fl = e && e.files[0]; if (!fl) continue; parts.push({ name: p.name, isPdf: /\.pdf$/i.test(p.name), buf: store.readLibraryFile(e.id, fl.id).buffer }); }
    const token = crypto.randomBytes(8).toString('hex');
    bankFiles.clear(); bankFiles.set(token, { bank: String(bankId), parts, multi: parts.length > 1, pending: list.map(p => p.entryId) });
    for (const pt of parts) if (pt.buf) await readPart(pt, String(bankId));
    if (parts.length > 1) return multiResult(token);
    const f = bankFiles.get(token); f.buf = parts[0].buf; f.name = parts[0].name;
    return singleResult(token);
  });
  h('budget:pendingDismiss', () => { store.budget().pendingStatements = []; store.save(); notifyChanged(); return true; });
  // the password is used for these files only and never saved
  h('budget:pdfPassword', async (token, password) => {
    const f = bankFiles.get(token); if (!f) throw new Error('Choose the file again.');
    for (const pt of f.parts) if (pt.needPassword) await readPart(pt, f.bank, String(password || ''));
    return f.multi ? multiResult(token) : singleResult(token);
  });
  h('budget:remap', (token, map) => {
    const f = bankFiles.get(token); if (!f) throw new Error('Choose the file again.');
    if (f.multi || f.parts[0].isPdf) throw new Error('Choosing columns works for one CSV file at a time.');
    f.map = map;
    return bankResult(token, bankcsv.readWithMap(f.buf, f.bank, map));
  });
  h('budget:import', (token, account) => {
    const f = bankFiles.get(token); if (!f) throw new Error('Choose the file again.');
    const acct = account || (bankcsv.BANKS.find(b => b.id === f.bank) || {}).name;
    let res;
    if (f.multi) { // each file is its own import, so one can be taken back on its own
      res = { added: 0, duplicates: 0, categorised: 0, matched: 0, priceChanges: [], importIds: [], toGoals: 0, refreshed: 0 };
      const parts = f.parts.filter(pt => pt.result && pt.result.ok).sort((a, b) => (a.result.transactions[0] || {}).date > (b.result.transactions[0] || {}).date ? 1 : -1);
      for (const pt of parts) { const x = store.importTransactions(pt.result.transactions, { bank: f.bank, account: acct, loose: !!pt.result.fromPdf, file: pt.name });
        for (const k of ['added', 'duplicates', 'categorised', 'matched', 'toGoals', 'refreshed']) res[k] += x[k] || 0; res.priceChanges.push(...x.priceChanges); res.importIds.push(x.importId); (res.oddDates = res.oddDates || []).push(...(x.oddDates || [])); }
      res.importId = res.importIds[res.importIds.length - 1];
      res.files = parts.length;
    } else {
      const pt = f.parts[0];
      const r = pt.isPdf ? pt.result : f.map ? bankcsv.readWithMap(f.buf, f.bank, f.map) : bankcsv.read(f.buf, f.bank, store.budget().maps[f.bank]);
      if (!r || !r.ok) throw new Error((r && r.reason) || 'The file couldn\'t be read.');
      if (f.map) store.saveBankMap(f.bank, r.headings, r.map);
      res = store.importTransactions(r.transactions, { bank: f.bank, account: acct, loose: !!r.fromPdf, file: pt.name });
      res.importIds = [res.importId];
    }
    if (f.pending) { const b = store.budget(); b.pendingStatements = (b.pendingStatements || []).filter(p => !f.pending.includes(p.entryId)); store.save(); }
    bankFiles.delete(token);
    notifyChanged();
    const ids = new Set(res.importIds), now = budgetNow(), added = new Set(store.budget().transactions.filter(t => ids.has(t.importId)).map(t => t.id));
    return Object.assign(res, { unusual: now.alerts.unusual.filter(u => added.has(u.id)), short: now.alerts.short });
  });
  h('budget:shiftYears', (id, years) => { const n = store.shiftImportYears(String(id), years); notifyChanged(); return n; });
  h('budget:undo', (id) => { const n = store.undoImport(id); notifyChanged(); return n; });
  h('budget:categories', (list) => { const r = store.saveBudgetCategories(list); notifyChanged(); return r; });
  // the secretary gets a phone call ready: references, what was said last time, questions, what to have to hand
  h('call:prep', async (o) => {
    o = o || {};
    const st = aiSettings(); if (!st.on) throw new Error('Turn the secretary on first (Settings → Secretary).');
    ai.setName((store.data.settings.letterFrom || {}).name);
    const caseName = String(o.caseName || ''), who = String(o.who || '').slice(0, 120).trim(), aim = String(o.aim || '').slice(0, 1000).trim();
    const c = who ? store._contactFor(who) : null, names = new Set((c ? [c.name, ...(c.aliases || [])] : [who]).map(n => n.toLowerCase().trim()).filter(Boolean));
    let timeline = '', used = [], papers = [];
    const all = store._allLibrary();
    const pool = (caseName ? all.filter(e => (e.caseName || '').toLowerCase() === caseName.toLowerCase()) : all.filter(e => e.from && names.has(e.from.toLowerCase().trim())))
      .filter(e => letterText(e).trim() || (e.call && e.notes)).sort((a, b) => ((b.docDate || b.textDate || '') + b.createdAt).localeCompare((a.docDate || a.textDate || '') + a.createdAt));
    if (!pool.length) throw new Error(caseName ? 'There\'s nothing with words in this case yet.' : 'There are no letters or calls from them yet to read.');
    if (caseName) { try { timeline = caseMaterial(caseName).timeline; } catch (_) {} }
    // their own letters and calls first (when you've said who), then the rest, newest first; up to about 24,000 characters
    const theirs = (e) => e.from && names.has(e.from.toLowerCase().trim());
    const order = pool.filter(theirs).concat(pool.filter(e => !theirs(e))).slice(0, 10);
    let left = 24000;
    for (const e of order) { if (left < 1200) break; const t = letterText(e) || (e.call ? e.notes : ''); const n = used.length + 1, share = Math.min(6000, left); papers.push(ai.paper(n, e, t, share)); used.push({ n, id: e.id, title: e.title, from: e.from || '', date: e.docDate || e.textDate || '' }); left -= Math.min(share, t.length); }
    const refs = new Set(); for (const e of pool) if (e.ref && !e.sent) refs.add(e.ref);
    const known = [c && c.name && `Name: ${c.name}`, c && c.phone && `Phone: ${c.phone}`, c && c.myRef && `Your reference with them: ${c.myRef}`, refs.size && `References on their letters: ${[...refs].slice(0, 5).join(', ')}`].filter(Boolean).join('\n');
    const ac = new AbortController(), job = 'call-' + Date.now(); aiJobs.set(job, ac);
    let raw; try { raw = await ai.chat({ model: st.model, messages: ai.callPrepPrompt(c ? c.name : who, aim, papers.join('\n'), timeline, known), format: 'json', maxTokens: 1800, signal: ac.signal }); } finally { aiJobs.delete(job); }
    let j; try { j = JSON.parse(ai.mendJson(raw)); } catch (_) { throw new Error('The secretary\'s answer couldn\'t be read. Try again.'); }
    const src = (f) => used.some(u => u.n === Number(f)) ? Number(f) : 0;
    const line = (x) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const list = (l, max) => (Array.isArray(l) ? l : []).map(x => typeof x === 'string' ? { text: x } : x || {}).map(x => ({ text: line(x.text), from: src(x.from) })).filter(x => x.text).slice(0, max);
    // a reference is only kept if its value is really in the papers or the known details (no made-up numbers)
    const hay = (pool.map(e => letterText(e) + ' ' + (e.ref || '') + ' ' + (e.notes || '')).join(' ') + ' ' + known).toLowerCase().replace(/\s+/g, '');
    const references = (Array.isArray(j.references) ? j.references : []).map(x => x || {}).map(x => ({ label: line(x.label).slice(0, 60), value: line(x.value).slice(0, 80), from: src(x.from) }))
      .filter(x => x.value && hay.includes(x.value.toLowerCase().replace(/\s+/g, ''))).slice(0, 6);
    return { who: c ? c.name : who, phone: c && c.phone || '', caseName, purpose: line(j.purpose), opening: line(j.opening), references, lastTime: list(j.lastTime, 5), ask: list(j.ask, 8), haveReady: list(j.haveReady, 6), sources: used, model: st.model };
  });
  // the secretary suggests a category for each payment with none (grouped by payee); nothing changes until you accept
  h('budget:aiCats', async (job) => {
    const st = aiSettings(); if (!st.on) throw new Error('Turn the secretary on first (Settings → Secretary).');
    ai.setName((store.data.settings.letterFrom || {}).name);
    const B = require('./budget'), b = store.budget();
    const none = b.transactions.filter(t => !t.categoryId && !(t.splits || []).length).sort((x, y) => y.date.localeCompare(x.date));
    if (!none.length) return { groups: [], model: st.model };
    const byKey = new Map();
    for (const t of none) { const k = (B.payeeKey(t.description) || t.description.toLowerCase()) + (t.amount > 0 ? '|in' : '|out'); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(t); }
    const groups = [...byKey.values()].slice(0, 150).map((txs, i) => ({ n: i + 1, txs, desc: txs[0].description.replace(/\s+/g, ' ').slice(0, 160), type: txs[0].type || '',
      amount: (txs[0].amount > 0 ? '+' : '−') + '£' + (Math.abs(txs[0].amount) / 100).toFixed(2), count: txs.length, dates: txs.length > 1 ? `${txs[txs.length - 1].date} to ${txs[0].date}` : txs[0].date }));
    const cats = b.categories.map(c => ({ id: c.id, name: c.name, kind: c.kind }));
    const ac = new AbortController(), jid = String(job || 'cats-' + Date.now()); aiJobs.set(jid, ac);
    const send = (x) => { if (win && !win.isDestroyed()) win.webContents.send('budget:aiCatsProgress', Object.assign({ job: jid }, x)); };
    const out = [];
    try {
      for (let i = 0; i < groups.length; i += 30) {
        const part = groups.slice(i, i + 30).map((g, k) => Object.assign({}, g, { n: k + 1 }));
        send({ done: i, total: groups.length });
        let raw; try { raw = await ai.chat({ model: st.model, messages: ai.catPrompt(cats, part), format: 'json', maxTokens: 2500, signal: ac.signal }); } catch (e) { if (ac.signal.aborted) throw new Error('Stopped.'); throw e; }
        let j; try { j = JSON.parse(ai.mendJson(raw)); } catch (_) { j = {}; }
        const items = Array.isArray(j.items) ? j.items : [];
        for (const g of part) {
          const x = items.find(y => Number(y && y.n) === g.n) || {};
          const cat = cats.find(c => c.name.toLowerCase() === String(x.category || '').trim().toLowerCase());
          let rule = String(x.rule || '').replace(/\s+/g, ' ').trim().slice(0, 60);
          if (rule.length < 3 || !g.txs.every(t => t.description.toLowerCase().includes(rule.toLowerCase()))) rule = '';
          out.push({ ids: g.txs.map(t => t.id), desc: g.desc, type: g.type, amount: g.txs.reduce((s, t) => s + t.amount, 0), count: g.count, dates: g.dates, categoryId: cat ? cat.id : '', why: cat || !String(x.category || '').trim() ? String(x.why || '') : ''.replace(/\s+/g, ' ').trim().slice(0, 120), rule });
        }
      }
      send({ done: groups.length, total: groups.length });
    } finally { aiJobs.delete(jid); }
    return { groups: out, model: st.model, left: Math.max(0, byKey.size - groups.length) };
  });
  h('budget:txCategory', (ids, cat, rule) => { const r = store.setTransactionCategory(ids, cat, rule); notifyChanged(); return r; });
  h('budget:txEdit', (id, patch) => { const r = store.editTransaction(String(id), patch); notifyChanged(); return r; });
  h('budget:tidyNames', (change) => { const r = store.tidyRegularNames(!!change); if (change) notifyChanged(); return r; });
  // transactions out, as CSV or Excel: the list as filtered on the page
  h('budget:export', async (ids, format) => {
    const b = store.budget(), want = new Set((Array.isArray(ids) ? ids : []).map(String));
    const list = b.transactions.filter(t => want.has(t.id)).sort((x, y) => x.date.localeCompare(y.date));
    if (!list.length) throw new Error('There are no transactions in the list to export.');
    const cat = Object.fromEntries(b.categories.map(c => [c.id, c.name])), bill = Object.fromEntries(b.regular.map(r => [r.id, r.name])), proj = Object.fromEntries((store.data.projects || []).map(p => [p.id, p.name]));
    const rows = [['Date', 'Account', 'Description', 'Category', 'Amount', 'Money in', 'Money out', 'Regular payment', 'Case', 'Project', 'Note']]
      .concat(list.map(t => [t.date, t.account || '', t.description, (t.splits || []).length ? t.splits.map(x => (cat[x.categoryId] || 'No category') + ' ' + (Math.abs(x.amount) / 100).toFixed(2)).join('; ') : (cat[t.categoryId] || ''),
        { money: t.amount }, t.amount > 0 ? { money: t.amount } : '', t.amount < 0 ? { money: -t.amount } : '', bill[t.billId] || '', t.caseName || '', proj[t.projectId] || '', t.note || '']));
    const xlsx = format === 'xlsx', stamp = new Date().toISOString().slice(0, 10);
    const r = await dialog.showSaveDialog(win, { title: 'Export transactions', defaultPath: path.join(app.getPath('documents'), `OpenSafe transactions ${stamp}.${xlsx ? 'xlsx' : 'csv'}`), filters: [xlsx ? { name: 'Excel workbook', extensions: ['xlsx'] } : { name: 'CSV', extensions: ['csv'] }] });
    if (r.canceled || !r.filePath) return null;
    const S = require('./sheetfile');
    fs.writeFileSync(r.filePath, xlsx ? await S.toXlsx(rows, 'Transactions') : S.toCsv(rows), xlsx ? undefined : 'utf8');
    shell.showItemInFolder(r.filePath);
    return { path: r.filePath, count: list.length };
  });
  // an income and expenditure statement, as a PDF (and a copy in Documents if wanted, in a case)
  h('budget:iePreview', (months) => { const f = require('./iestatement').figures(store.budget(), budgetNow().today, Math.max(1, Math.min(12, Number(months) || 3))); return f; });
  h('budget:iePdf', async (opts) => {
    opts = opts || {};
    const I = require('./iestatement'), today = budgetNow().today;
    const f = I.figures(store.budget(), today, Math.max(1, Math.min(12, Number(opts.months) || 3)));
    if (!f || !f.months) throw new Error('Import at least one whole month of bank statements first.');
    const me = store.data.settings.letterFrom || {};
    const html = I.html(f, { name: me.name || '', address: me.address || '', today, withDebts: opts.debts !== false, withBills: opts.bills !== false, purpose: String(opts.purpose || '').slice(0, 120) });
    const pdf = Buffer.from(await renderHtmlToPdf(html));
    const title = `Income and expenditure ${today}`;
    if (opts.keep) {
      const r0 = await addLibraryBuffers('document', [{ name: title + '.pdf', buf: pdf }], '', { title: 'Income and expenditure statement', docType: 'Bank statement', docDate: today, caseName: String(opts.caseName || '').slice(0, 120), sent: true, from: String(opts.purpose || '').slice(0, 200) });
      if (!r0.added) throw new Error(r0.errors.join('; ') || 'Not kept');
      libChanged();
    }
    const r = await dialog.showSaveDialog(win, { title: 'Save the income and expenditure statement', defaultPath: path.join(app.getPath('documents'), title + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return { kept: !!opts.keep };
    fs.writeFileSync(r.filePath, pdf); shell.openPath(r.filePath);
    return { path: r.filePath, kept: !!opts.keep };
  });
  h('award:list', () => ({ awards: store.awardsView(budgetNow().today), suggest: require('./awards').suggestions(store.budget().regular, store.awards()), types: require('./awards').TYPES }));
  h('award:save', (a) => { const r = store.saveAward(a); notifyChanged(); return r; });
  h('award:delete', (id) => { const r = store.deleteAward(String(id)); notifyChanged(); return r; });
  h('budget:tipHide', (key) => { const b = store.budget(); b.tipsHidden = b.tipsHidden || {}; const d = new Date(); d.setDate(d.getDate() + 90); b.tipsHidden[String(key).slice(0, 80)] = d.toISOString().slice(0, 10); store.save(); notifyChanged(); return true; });
  h('budget:txProject', (ids, id) => { const r = store.setTransactionProject(Array.isArray(ids) ? ids.map(String) : [], String(id || '')); notifyChanged(); return r; });
  h('budget:txCase', (ids, name) => { const r = store.setTransactionCase(ids, name); notifyChanged(); return r; });
  h('budget:txNote', (id, note) => { store.setTransactionNote(id, note); notifyChanged(); });
  h('budget:txDelete', (ids) => { const r = store.deleteTransactions(ids); notifyChanged(); return r; });
  h('budget:ruleDelete', (text) => { store.deleteRule(text); notifyChanged(); });
  h('budget:regularSave', (r) => { const x = store.saveRegular(r); notifyChanged(); return x; });
  h('budget:settings', (x) => { const r = store.saveBudgetSettings(x); notifyChanged(); return r; });
  h('budget:account', (name, x) => { const r = store.saveBudgetAccount(name, x); notifyChanged(); return r; });
  h('budget:ignoreFound', (key) => { store.ignoreFound(key); notifyChanged(); });
  h('budget:addFound', (list) => { let n = 0; for (const f of (Array.isArray(list) ? list : []).slice(0, 100)) { store.saveRegular(f); n++; } notifyChanged(); return n; });
  h('budget:review', (id, action) => { const r = store.reviewRegular(id, action); notifyChanged(); return r; });
  h('budget:savingMade', (x) => { store.addSavingMade(x); notifyChanged(); });
  h('budget:savingMadeRemove', (id) => { store.removeSavingMade(id); notifyChanged(); });
  h('budget:dismiss', (key) => { store.dismissFinding(key); notifyChanged(); });
  h('budget:debtSave', (x) => { const r = store.saveDebt(x); notifyChanged(); return r; });
  h('budget:debtDelete', (id) => { store.deleteDebt(id); notifyChanged(); });
  h('budget:otherSave', (x) => { const r = store.saveOther(x); notifyChanged(); return r; });
  h('budget:otherDelete', (id) => { store.deleteOther(id); notifyChanged(); });
  h('budget:txSplits', (id, list) => { const r = store.setTransactionSplits(id, list); notifyChanged(); return r; });
  h('budget:goalSave', (g) => { const x = store.saveGoal(g); notifyChanged(); return x; });
  h('budget:goalDelete', (id) => { store.deleteGoal(id); notifyChanged(); });
  h('budget:goalMoney', (id, m) => { store.addGoalMoney(id, m); notifyChanged(); });
  h('budget:goalMoneyRemove', (id, mid) => { store.removeGoalMoney(id, mid); notifyChanged(); });
  h('budget:txGoal', (ids, goalId) => { const r = store.setTransactionGoal(ids, goalId); notifyChanged(); return r; });
  h('budget:regularDelete', (id) => { store.deleteRegular(id); notifyChanged(); });
  // ---- "If something happens to me" pack ----
  const KIN_TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', txt: 'text/plain', html: 'text/html', htm: 'text/html',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc: 'application/msword', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', eml: 'message/rfc822' };
  const KIN_MAX = 80 * 1024 * 1024;
  h('kin:info', () => {
    const docs = store.libraryView().filter(e => e.files.length).map(e => ({ id: e.id, title: e.title || (e.files[0] || {}).name || 'Untitled', from: e.from || '', date: e.docDate || '', kind: e.kind, inVault: e.inVault,
      size: e.files.reduce((t, f) => t + (f.size || 0), 0), files: e.files.length }));
    return { choices: store.kinChoices(), docs, policies: (store.data.policies || []).length, me: store.letterBook().me };
  });
  h('kin:save', (c) => store.saveKinChoices(c, false));
  h('kin:make', async (c, pass) => {
    const problem = kinpack.weakness(pass);
    if (problem) throw new Error(problem);
    const ch = store.saveKinChoices(c, false);
    const rates = store.data.settings.depreciation || {};
    const items = store.allAssets().filter(a => !['Sold', 'Disposed', 'Lost / Stolen', 'Given back', 'Borrowed'].includes(a.status))
      .map(a => ({ a, v: valueNow(a, rates) })).filter(x => x.v >= ch.minValue).sort((x, y) => y.v - x.v).slice(0, 500)
      .map(({ a, v }) => ({ name: a.name, location: a.location || '', value: '£' + v.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
        details: [a.brand, a.model, a.serial && 'Serial ' + a.serial, a.insurer && 'Insured with ' + a.insurer].filter(Boolean).join(', ') }));
    const all = store.libraryView();
    let total = 0;
    const documents = [];
    for (const id of ch.docIds) {
      const e = all.find(x => x.id === id);
      if (!e) continue;
      const files = [];
      for (const f of e.files) {
        const { name, buffer } = store.readLibraryFile(e.id, f.id);
        total += buffer.length;
        if (total > KIN_MAX) throw new Error('The documents you chose come to more than 80 MB. Choose fewer, so the file stays small enough to open and copy.');
        const ext = (name.split('.').pop() || '').toLowerCase();
        files.push({ name, type: KIN_TYPES[ext] || 'application/octet-stream', data: buffer.toString('base64') });
      }
      documents.push({ title: e.title || (files[0] || {}).name || 'Document', from: e.from || '', date: e.docDate || '', files });
    }
    const me = store.letterBook().me;
    const uk = (d) => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
    for (const d of documents) d.date = uk(d.date);
    const content = { owner: me.name || '', made: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }),
      letter: ch.letter, where: ch.where, contacts: ch.contacts,
      policies: ch.policies ? (store.data.policies || []).map(p => ({ insurer: p.insurer, type: p.type, policyNumber: p.policyNumber, claimsPhone: p.claimsPhone, renewalDate: uk(p.renewalDate) })) : [],
      items, documents };
    const r = await dialog.showSaveDialog(win, { title: 'Save the pack', defaultPath: path.join(app.getPath('documents'), `For my family ${new Date().toISOString().slice(0, 10)}.html`), filters: [{ name: 'Web page', extensions: ['html'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, kinpack.build(content, pass), 'utf8');
    store.saveKinChoices(ch, true);
    notifyChanged();
    return { path: r.filePath, documents: documents.length, items: items.length, policies: content.policies.length, contacts: ch.contacts.length };
  });
  // ---- statements ----
  const caseEntries = (name) => { const k = String(name || '').toLowerCase(); return [...store.libraryView('document'), ...store.libraryView('data')].filter(e => (e.caseName || '').toLowerCase() === k && !e.statement); };
  h('statement:draft', (caseName) => {
    const list = caseEntries(caseName);
    if (!list.length) throw new Error('There\'s nothing in this case yet.');
    return { title: `Statement about ${caseName}`, text: statement.draft(String(caseName), list, store.replyStatus(), store.letterBook().me), count: list.length };
  });
  h('statement:save', async (p) => {
    p = p || {};
    const text = String(p.text || '').slice(0, 200000), title = String(p.title || 'Statement').trim().slice(0, 200) || 'Statement';
    if (!statement.paragraphs(text).length) throw new Error('The statement is empty.');
    const formats = (Array.isArray(p.formats) ? p.formats : ['docx']).filter(f => f === 'pdf' || f === 'docx');
    if (!formats.length) throw new Error('Choose Word, PDF or both.');
    const me = store.letterBook().me, today = new Date().toISOString().slice(0, 10);
    const base = title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Statement';
    const files = [];
    if (formats.includes('docx')) files.push({ name: base + '.docx', buf: await statement.docx(title, text, me, today) });
    if (formats.includes('pdf')) files.push({ name: base + '.pdf', buf: Buffer.from(await renderHtmlToPdf(statement.html(title, text, me, today))) });
    const details = { title, docType: 'Legal', docDate: today, caseName: String(p.caseName || '').slice(0, 120), statement: { text } };
    let e;
    if (p.entryId) { e = store.saveLibraryEntry(Object.assign({ id: String(p.entryId) }, details)); for (const f of e.files.slice()) store.removeLibraryFile(e.id, f.id); }
    else e = store.saveLibraryEntry(Object.assign({ kind: 'document' }, details));
    for (const f of files) store.addLibraryFile(e.id, f.name, f.buf);
    libChanged(); readSoon();
    return { id: e.id };
  });
  // ---- letters you write ----
  h('letter:draft', (replyToId) => {
    const book = store.letterBook();
    if (replyToId) {
      const e = store.getLibraryEntry(String(replyToId));
      const d = letter.draftReply(e, book.me);
      d.toAddress = book.addresses[(e.from || '').toLowerCase()] || '';
      d.replyTo = e.id;
      if (!d.yourRef) d.yourRef = book.refs[(e.from || '').toLowerCase()] || '';
      return { letter: d, caseName: e.caseName || '', addresses: book.addresses, refs: book.refs };
    }
    return { letter: Object.assign(letter.draftReply({}, book.me), { subject: '', body: '' }), caseName: '', addresses: book.addresses, refs: book.refs };
  });
  // an envelope or an address label for a letter: opened as a PDF, ready to print
  h('letter:envelope', async (p) => {
    p = p || {};
    let L = null;
    if (p.entryId) { const e = store._allLibrary().find(x => x.id === String(p.entryId)); if (!e || !e.reply) throw new Error('That isn\'t a letter written in OpenSafe.'); L = letter.normalise(e.reply); }
    else L = letter.normalise(p.letter || {});
    const env = require('./envelope'), size = ['DL', 'C5', 'label'].includes(p.size) ? p.size : 'DL';
    const html = env.html({ size, to: { name: L.toName, address: L.toAddress }, from: { name: L.fromName, address: L.fromAddress }, returnAddress: p.returnAddress !== false, position: p.position });
    const pdf = await renderHtmlToPdf(html, { preferCSSPageSize: true, margins: { marginType: 'none' } });
    const file = path.join(app.getPath('temp'), `OpenSafe ${size === 'label' ? 'address label' : size + ' envelope'} ${Date.now()}.pdf`);
    fs.writeFileSync(file, pdf); const err = await shell.openPath(file); if (err) throw new Error('The PDF was made but couldn\'t be opened: ' + err);
    return { path: file };
  });
  h('letter:save', async (p) => {
    p = p || {};
    const L = letter.normalise(p.letter || {});
    if (!L.toName) throw new Error('Who is the letter to?');
    if (!L.body) throw new Error('The letter is empty.');
    const formats = (Array.isArray(p.formats) ? p.formats : ['pdf', 'docx']).filter(f => f === 'pdf' || f === 'docx');
    if (!formats.length) throw new Error('Choose PDF, Word or both.');
    const base = (L.subject || 'Letter').replace(/^re:\s*/i, 'Reply - ').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Letter';
    const files = [];
    if (formats.includes('pdf')) files.push({ name: base + '.pdf', buf: Buffer.from(await renderHtmlToPdf(letter.html(L))) });
    if (formats.includes('docx')) files.push({ name: base + '.docx', buf: await letter.docx(L) });
    const rep = Object.assign({}, L, { replyTo: String((p.letter && p.letter.replyTo) || '') });
    let e;
    const details = { title: L.subject || `Letter to ${L.toName}`, docType: 'Letter', from: L.toName, docDate: L.date, ref: L.yourRef || L.ourRef, sent: true, reply: rep,
      caseName: String(p.caseName || '').slice(0, 120) };
    if (p.sar) { details.expectBy = complaints.nextWorkingDay(complaints.addMonths(L.date, 1)); p.expectDays = 0; if (!details.caseName) details.caseName = `Subject access: ${L.toName}`.slice(0, 120); }
    if (p.expectDays) { const d = new Date(L.date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + Math.max(1, Math.min(365, Number(p.expectDays) || 28))); details.expectBy = d.toISOString().slice(0, 10); }
    if (p.entryId) {
      e = store.saveLibraryEntry(Object.assign({ id: String(p.entryId) }, details));
      for (const f of e.files.slice()) store.removeLibraryFile(e.id, f.id); // the letter changed: new files replace the old ones
    } else e = store.saveLibraryEntry(Object.assign({ kind: 'document' }, details));
    for (const f of files) store.addLibraryFile(e.id, f.name, f.buf);
    // the letter you replied to joins the same case
    if (rep.replyTo && details.caseName) { try { store.moveLibrary([rep.replyTo], { caseName: details.caseName }); } catch (_) { /* gone or in the locked vault */ } }
    if (p.sar && !p.entryId) store.saveComplaint({ type: 'sar', title: 'Subject access request', org: L.toName, caseName: details.caseName, awareOn: L.date, steps: [{ startedOn: L.date }] });
    store.rememberLetter(L); store.save();
    libChanged(); readSoon();
    return { id: e.id };
  });
  // highlights and notes on PDF pages
  h('lib:markAdd', async (id, m) => {
    m = m || {};
    const e = store.getLibraryEntry(String(id)), f = e.files.find(x => x.id === String(m.fileId));
    if (!f || !/\.pdf$/i.test(f.name)) throw new Error('Highlights work on PDFs.');
    const box = { x0: Math.min(m.x0, m.x1), x1: Math.max(m.x0, m.x1), y0: Math.min(m.y0, m.y1), y1: Math.max(m.y0, m.y1) };
    let text = '';
    try { text = await viewer.pdfTextIn(String(f.id), store.readLibraryFile(e.id, f.id).buffer, Number(m.page), box); } catch (_) { /* a scan: no words to copy */ }
    return libNote(store.addMark(e.id, Object.assign({}, m, box, { text })));
  });
  h('lib:markUpdate', (id, markId, patch) => libNote(store.updateMark(String(id), String(markId), patch || {})));
  h('lib:markRemove', (id, markId) => libNote(store.removeMark(String(id), String(markId))));
  h('lib:renameCase', (from, to) => libNote(store.renameCase(String(from || ''), String(to || ''))));
  // the secretary checks a case's evidence list
  // ---------- the secretary builds cases: finds what belongs together, and writes each case's story with links ----------
  /** One numbered line (or a few) for an item: when, what kind, who, its title, and what it says (shortened). */
  function caseItem(n, e, max) {
    const when = e.docDate || e.textDate || (e.email && e.email.at ? e.email.at.slice(0, 10) : '') || (e.createdAt || '').slice(0, 10);
    const mail = e.kind === 'data' && !!e.email;
    const kind = e.call ? `Phone call ${e.call.direction === 'in' ? 'from' : 'to'} ${e.from || 'them'}` : mail ? (e.sent || /^me$/i.test(e.from || '') ? 'Email sent' : `Email from ${e.from || (e.email.addr || 'someone')}`) : e.sent ? `Letter sent to ${e.from || 'them'}` : `Letter from ${e.from || 'someone'}`;
    let what = e.prep && e.prep.summary ? e.prep.summary : e.call ? [e.notes, e.call.promise && 'They promised: ' + e.call.promise].filter(Boolean).join(' ') : letterText(e);
    what = String(what || '').replace(/\s+/g, ' ').trim();
    if (what.length > max) what = what.slice(0, max) + '…';
    return `[${n}] ${longDateMain(when)} · ${kind} · "${e.title}"${e.ref ? ` (ref ${e.ref})` : ''}${e.actBy && !e.actDone ? ` · reply by ${e.actBy}` : ''}\n${what || '(no words read)'}`;
  }
  const longDateMain = (d) => d ? new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'date not known';
  const isoOk = (d, lo, hi) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !isNaN(Date.parse(d)) && (!lo || d >= lo) && (!hi || d <= hi) ? d : '';
  async function writeStory(name, progress = () => {}, signal) {
    name = String(name || ''); const st = aiSettings(); if (!st.on) throw new Error('Turn the secretary on first (Settings → Secretary).');
    ai.setName((store.data.settings.letterFrom || {}).name);
    const k = name.toLowerCase(), when = (e) => e.docDate || e.textDate || (e.email && e.email.at ? e.email.at.slice(0, 10) : '') || (e.createdAt || '').slice(0, 10);
    const list = store._allLibrary().filter(e => (e.caseName || '').toLowerCase() === k).sort((a, b) => (when(a) + a.createdAt).localeCompare(when(b) + b.createdAt));
    if (!list.length) throw new Error('There is nothing in this case yet.');
    const meta = (store.data.caseList || []).find(c => c.name.toLowerCase() === k) || {};
    // everything, oldest first; the newest have the most room (about 28,000 characters in all)
    const shown = list.slice(-80), lines = shown.map((e, i) => caseItem(i + 1, e, i >= shown.length - 8 ? 2500 : i >= shown.length - 25 ? 700 : 260));
    const ac = new AbortController(), job = 'story-' + Date.now(); aiJobs.set(job, ac);
    if (signal) signal.addEventListener('abort', () => ac.abort());
    let got = 0; progress(0.05, `Reading the ${shown.length} item${shown.length === 1 ? '' : 's'} in ${meta.name || name}…`);
    let raw; try { raw = await ai.chat({ model: st.model, messages: ai.storyPrompt(meta.name || name, meta.aim || '', lines.join('\n\n').slice(-28000)), format: 'json', maxTokens: 2500, signal: ac.signal, onToken: (t) => { got += t.length; progress(0.1 + 0.85 * (1 - Math.exp(-got / 1800)), `Writing the story of ${meta.name || name}… (${Math.round(got / 6).toLocaleString('en-GB')} words so far)`); } }); } finally { aiJobs.delete(job); }
    let j; try { j = JSON.parse(raw); } catch (_) { throw new Error('The secretary\'s answer couldn\'t be read. Try again.'); }
    const str = (v, n) => String(v == null ? '' : v).replace(/[ \t]+/g, ' ').trim().slice(0, n);
    const okRef = (n) => Number.isInteger(n) && n >= 1 && n <= shown.length;
    const refs = (a) => [...new Set((Array.isArray(a) ? a : []).map(Number).filter(okRef))].slice(0, 12);
    const first = when(shown[0]), today = new Date().toISOString().slice(0, 10), far = new Date(Date.now() + 730 * 864e5).toISOString().slice(0, 10);
    const story = {
      at: new Date().toISOString(), model: st.model, count: list.length, lastId: list[list.length - 1].id,
      story: str(j.story, 6000), where: str(j.where, 1200),
      todo: (Array.isArray(j.todo) ? j.todo : []).map(x => x || {}).map(x => ({ what: str(x.what, 300), by: isoOk(x.by, first, far), who: x.who === 'them' ? 'them' : 'me', refs: refs(x.refs) })).filter(x => x.what).slice(0, 8),
      waiting: (Array.isArray(j.waiting) ? j.waiting : []).map(x => x || {}).map(x => ({ what: str(x.what, 300), since: isoOk(x.since, first, today), refs: refs(x.refs) })).filter(x => x.what).slice(0, 6),
      items: shown.map((e, i) => ({ n: i + 1, id: e.id }))
    };
    if (!story.story && !story.where) throw new Error('The secretary didn\'t write anything. Try again.');
    // numbers in the words that aren't real items are taken out, so every [n] links to something
    const clean = (t) => t.replace(/\[(\d+)\]/g, (m, d) => okRef(Number(d)) ? m : '');
    story.story = clean(story.story); story.where = clean(story.where);
    store.setCaseStory(meta.name || name, story); notifyChanged();
    return story;
  }
  h('case:story', async (name) => writeStory(String(name || ''), (pct, text) => { if (win && !win.isDestroyed()) win.webContents.send('case:storyProgress', { name: String(name || ''), pct, text }); }));
  h('case:storyTodo', (name, i, done) => { const r = store.setStoryTodo(String(name), Number(i), !!done); notifyChanged(); return r; });
  async function findCases(progress = () => {}, signal) {
    const st = aiSettings();
    ai.setName((store.data.settings.letterFrom || {}).name);
    const when = (e) => e.docDate || e.textDate || (e.email && e.email.at ? e.email.at.slice(0, 10) : '') || (e.createdAt || '').slice(0, 10);
    const all = store._allLibrary().filter(e => !e.statement && e.docType !== 'Bank statement' && (e.kind === 'document' || e.email));
    progress(0.02, 'Looking for letters, emails and calls that aren\'t in a case…');
    const loose = all.filter(e => !e.caseName && (letterText(e).trim().length > 40 || e.call || (e.prep && e.prep.summary))).sort((a, b) => when(b).localeCompare(when(a))).slice(0, 200);
    if (!loose.length) throw new Error('Everything is already in a case, or there\'s nothing with words read yet.');
    // ---- first, without the AI: what clearly goes with a case already (the same conversation, its reference, the same sender)
    const OPEN_MAIL = /^(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|aol|btinternet|sky|virginmedia|talktalk|protonmail|proton)\./i;
    const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const senderKey = (e) => { if (e.sent || /^me$/i.test(e.from || '')) return ''; const d = e.email && e.email.addr && e.email.addr.split('@')[1]; if (d && !OPEN_MAIL.test(d)) return 'd:' + d.toLowerCase(); const n = norm(e.from); return n.length >= 3 && !/unknown/.test(n) ? 'n:' + n : ''; };
    const threadOf = (e) => e.email ? mailmeta.threadKey(e.email.subject || e.title) : '';
    const cases = new Map(); // lower-case name → { name, senders: Map(key → count), refs: Set, threads: Set }
    for (const e of all.filter(x => x.caseName)) {
      const k = e.caseName.toLowerCase(); if (!cases.has(k)) cases.set(k, { name: e.caseName, senders: new Map(), refs: new Set(), threads: new Set() });
      const c = cases.get(k), s = senderKey(e);
      if (s) c.senders.set(s, (c.senders.get(s) || 0) + 1);
      if (e.ref && norm(e.ref).length >= 5) c.refs.add(e.ref.trim());
      const t = threadOf(e); if (t && t.length > 3) c.threads.add(t);
    }
    for (const m of store.data.caseList || []) if (!cases.has(m.name.toLowerCase())) cases.set(m.name.toLowerCase(), { name: m.name, senders: new Map(), refs: new Set(), threads: new Set() });
    const sure = new Map(); // item id → { caseName, why }
    for (const e of loose) {
      const t = threadOf(e), s = senderKey(e), text = (e.title + ' ' + (e.ref || '') + ' ' + letterText(e)).toLowerCase();
      let best = null;
      for (const c of cases.values()) {
        let why = '', score = 0;
        if (t && c.threads.has(t)) { why = 'Part of an email conversation already in this case'; score = 4; }
        else { const r = [...c.refs].find(r => text.includes(r.toLowerCase())); if (r) { why = `Mentions the case's reference ${r}`; score = 3; } }
        if (!score && s && c.senders.get(s)) { why = `From the same sender as ${c.senders.get(s)} item${c.senders.get(s) === 1 ? '' : 's'} already in this case`; score = 2 + Math.min(0.9, c.senders.get(s) / 100); }
        if (!score && c.name.trim().split(/\s+/).length >= 2 && c.name.length >= 8 && new RegExp('\\b' + c.name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(text)) { why = `Mentions "${c.name}"`; score = 1; }
        if (score && (!best || score > best.score)) best = { caseName: c.name, why, score };
        else if (score && best && score === best.score && score === 2) best.tie = true; // the same sender in two cases: not sure
      }
      if (best && !best.tie) sure.set(e.id, best);
    }
    const item = (e, why) => ({ id: e.id, title: e.title, from: e.from || (e.email && e.email.addr) || '', date: when(e), kind: e.call ? 'call' : e.email ? 'email' : e.sent ? 'sent' : 'letter', why: why || '' });
    const addMap = new Map();
    for (const e of loose) { const s = sure.get(e.id); if (!s) continue; if (!addMap.has(s.caseName)) addMap.set(s.caseName, { caseName: s.caseName, why: '', items: [], sure: true }); addMap.get(s.caseName).items.push(item(e, s.why)); }
    // ---- then the secretary, for the rest: grouped by who they're from, which small models find easier
    const rest = loose.filter(e => !sure.has(e.id)).slice(0, 120);
    let newCases = [], aiNote = '';
    progress(0.08, sure.size ? `${sure.size} clearly go with a case you have. Now the secretary reads the rest…` : 'Now the secretary reads them…');
    if (rest.length && st.on) {
      // grouped by who they're from, in batches of about 25, which small models on a laptop handle much better than all at once
      const groups = new Map();
      for (const e of rest) { const k = senderKey(e) || 'other'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
      const order = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
      const batches = []; let cur = [];
      for (const g of order) { if (cur.length && cur.length + g[1].length > 25) { batches.push(cur); cur = []; } cur.push(g); }
      if (cur.length) batches.push(cur);
      const names = [...cases.values()].map(c => c.name), str = (v, n) => { const x = String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n); return /papers don.t say|not (clear|known)|^n\/?a$/i.test(x) ? '' : x; };
      const newMap = new Map(); // lower-case name → { name, why, items: [] }
      for (let b = 0; b < batches.length; b++) {
        if (signal && signal.aborted) break;
        const base = 0.1 + 0.85 * b / batches.length, span = 0.85 / batches.length;
        const numbered = []; let lines = '';
        for (const [k, list] of batches[b]) {
          lines += `\n${k === 'other' ? 'Others' : `From ${list[0].from || k.slice(2)}`} (${list.length}):\n`;
          for (const e of list) { numbered.push(e); lines += caseItem(numbered.length, e, 220) + '\n'; }
        }
        const caseLines = [...names.map(n => { const m = (store.data.caseList || []).find(x => x.name.toLowerCase() === n.toLowerCase()) || {}; return `- "${n}"${m.aim ? `: ${m.aim}` : ''}`; }), ...[...newMap.values()].map(c => `- "${c.name}" (suggested just now: ${c.why || 'new'})`)].join('\n');
        progress(base, `The secretary is reading ${numbered.length} item${numbered.length === 1 ? '' : 's'} (part ${b + 1} of ${batches.length})…`);
        const ac = new AbortController(), job = 'cases-' + Date.now(); aiJobs.set(job, ac);
        if (signal) signal.addEventListener('abort', () => ac.abort());
        let got = 0;
        try {
          const raw = await ai.chat({ model: st.model, messages: ai.findCasesPrompt(caseLines, lines.slice(0, 30000)), format: 'json', maxTokens: 1500, signal: ac.signal, onToken: (t) => { got += t.length; progress(base + span * 0.97 * (1 - Math.exp(-got / 700)), `The secretary is reading ${numbered.length} item${numbered.length === 1 ? '' : 's'} (part ${b + 1} of ${batches.length})…`); } });
          const j = JSON.parse(raw);
          const taken = new Set();
          const pick = (a) => [...new Set((Array.isArray(a) ? a : []).map(Number))].filter(n => Number.isInteger(n) && n >= 1 && n <= numbered.length && !taken.has(n)).map(n => { taken.add(n); return numbered[n - 1]; });
          for (const x of (Array.isArray(j.addTo) ? j.addTo : []).map(x => x || {})) {
            const want = str(x.caseName, 120).toLowerCase(), caseName = names.find(c => c.toLowerCase() === want);
            if (!caseName && !newMap.has(want)) continue; // a case that doesn't exist: its items stay free for the new cases
            const its = pick(x.items); if (!its.length) continue;
            if (caseName) { if (!addMap.has(caseName)) addMap.set(caseName, { caseName, why: '', items: [] }); for (const e of its) addMap.get(caseName).items.push(item(e, str(x.why, 200) || 'Suggested by the secretary')); }
            else if (newMap.has(want)) for (const e of its) newMap.get(want).items.push(item(e));
          }
          for (const x of (Array.isArray(j.newCases) ? j.newCases : []).map(x => x || {})) {
            const name = str(x.name, 80).replace(/["[\]]/g, ''), k = name.toLowerCase(); if (!name || names.some(c => c.toLowerCase() === k)) continue;
            const its = pick(x.items); if (!its.length) continue;
            if (!newMap.has(k)) newMap.set(k, { name, why: str(x.why, 300), items: [] });
            for (const e of its) newMap.get(k).items.push(item(e));
          }
        } catch (err) { if (!(signal && signal.aborted)) aiNote = 'The secretary couldn\'t read some of them: ' + (friendly(err).message || 'no answer'); }
        finally { aiJobs.delete(job); }
      }
      newCases = [...newMap.values()].filter(x => x.items.length >= 2);
    } else if (rest.length) aiNote = 'Turn the secretary on (Settings → Secretary) for it to suggest new cases from the rest.';
    progress(1, 'Done.');
    return { addTo: [...addMap.values()].sort((a, b) => b.items.length - a.items.length), newCases, looked: loose.length, matched: sure.size, aiNote, model: st.model };
  }
  h('cases:find', async () => findCases());
  // Find my cases in its own window, so OpenSafe can be used while the secretary works; a bar shows how far it's got
  const cfWins = new Map(); // webContents id → { w, ac }
  h('cases:findWindow', () => {
    for (const j of cfWins.values()) if (!j.w.isDestroyed()) { if (j.w.isMinimized()) j.w.restore(); j.w.focus(); return true; }
    const w = new BrowserWindow({
      width: 900, height: 860, minWidth: 560, minHeight: 460, title: 'Find my cases · OpenSafe secretary', backgroundColor: '#f6f5f2', icon: path.join(__dirname, 'renderer', 'icon.png'), show: false, autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'cases-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true }
    });
    w.setMenuBarVisibility(false);
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    const job = { w, ac: new AbortController() }, wcId = w.webContents.id;
    cfWins.set(wcId, job);
    w.on('closed', () => { job.ac.abort(); cfWins.delete(wcId); });
    w.once('ready-to-show', () => w.show());
    w.loadFile(path.join(__dirname, 'renderer', 'casesfind.html'));
    return true;
  });
  const cfJob = (e) => cfWins.get(e.sender.id);
  const cfSend = (e, ch, d) => { if (!e.sender.isDestroyed()) e.sender.send(ch, d); };
  const cfFlash = (e) => { const j = cfJob(e); if (j && !j.w.isDestroyed() && !j.w.isFocused()) j.w.flashFrame(true); };
  ipcMain.handle('cf:start', async (e) => {
    const j = cfJob(e); if (!j) return null;
    j.ac = new AbortController();
    try { const r = await findCases((pct, text) => cfSend(e, 'cf:progress', { pct, text }), j.ac.signal); cfFlash(e); return r; }
    catch (err) { return { error: friendly(err).message }; }
  });
  ipcMain.handle('cf:stop', (e) => { const j = cfJob(e); if (j) j.ac.abort(); return true; });
  ipcMain.handle('cf:make', async (e, plan, story) => {
    const j = cfJob(e); if (!j) return null;
    j.ac = new AbortController();
    const done = [], errors = [];
    for (const c of (Array.isArray(plan) ? plan : []).slice(0, 50)) {
      const name = String(c.name || '').trim().slice(0, 120); const ids = (Array.isArray(c.ids) ? c.ids : []).map(String);
      if (!name || !ids.length) continue;
      try { if (c.isNew && !store.libraryCases().some(x => x.name.toLowerCase() === name.toLowerCase()) && !(store.data.caseList || []).some(x => x.name.toLowerCase() === name.toLowerCase())) store.saveCase({ name }); } catch (_) { /* already there */ }
      let n = 0; for (const id of ids) { try { const en = store.getLibraryEntry(id); store.saveLibraryEntry(Object.assign({}, en, { caseName: name })); n++; } catch (err) { errors.push(err.message); } }
      done.push({ name, n });
    }
    libChanged(); notifyChanged();
    if (story && aiSettings().on) {
      for (let i = 0; i < done.length; i++) {
        if (j.ac.signal.aborted) break;
        const base = i / done.length, span = 1 / done.length;
        try { await writeStory(done[i].name, (pct, text) => cfSend(e, 'cf:progress', { pct: base + span * pct, text: `${i + 1} of ${done.length}: ${text}` }), j.ac.signal); done[i].story = true; }
        catch (err) { if (!j.ac.signal.aborted) errors.push(`${done[i].name}: ${friendly(err).message}`); }
      }
      notifyChanged();
    }
    cfSend(e, 'cf:progress', { pct: 1, text: 'Done.' }); cfFlash(e);
    return { done, errors };
  });
  ipcMain.handle('cf:open', (e, id) => { if (!cfJob(e) || !win || win.isDestroyed()) return false; if (win.isMinimized()) win.restore(); win.focus(); win.webContents.send('nav:libOpen', String(id)); return true; });
  ipcMain.handle('cf:openCase', (e, name) => { if (!cfJob(e) || !win || win.isDestroyed()) return false; if (win.isMinimized()) win.restore(); win.focus(); win.webContents.send('nav:case', String(name)); return true; });
  h('proof:check', async (name) => {
    name = String(name || ''); const st = aiSettings(); if (!st.on) throw new Error('Turn the secretary on first (Settings → Secretary).');
    const pts = store.proofView(name); if (!pts.length) throw new Error('Add the points you need to show first.');
    ai.setName((store.data.settings.letterFrom || {}).name);
    const meta = (store.data.caseList || []).find(c => c.name.toLowerCase() === name.toLowerCase()) || {};
    const used = [], parts = []; let timeline = '';
    const add = (e, max) => { if (used.some(u => u.id === e.id)) return; const t = letterText(e); if (!t.trim()) return; const n = used.length + 1; parts.push(ai.paper(n, e, t, max)); used.push({ n, id: e.id, title: e.title, from: e.from || '', date: e.docDate || e.textDate || '' }); };
    const all = new Map(store._allLibrary().map(e => [e.id, e]));
    for (const p of pts) for (const l of p.links.slice(0, 3)) if (all.has(l.id) && used.length < 8) add(all.get(l.id), 4000);
    try { const m = caseMaterial(name); timeline = m.timeline; for (const e of m.list.filter(e => !e.sent).slice(-3)) if (used.length < 10) add(e, 3000); } catch (_) {}
    const ptext = pts.map((p, i) => `${i + 1}. ${p.text}${p.notes ? ` (notes: ${p.notes})` : ''}\n${p.links.length ? p.links.map(l => { const u = used.find(x => x.id === l.id); return `   - ${u ? `[${u.n}] ` : ''}${l.title}${l.quote ? `: "${l.quote}"` : ''}`; }).join('\n') : '   - (no evidence linked)'}`).join('\n');
    const ac = new AbortController(), job = 'proof-' + Date.now(); aiJobs.set(job, ac);
    let raw; try { raw = await ai.chat({ model: st.model, messages: ai.proofPrompt(name, meta.aim || '', ptext, timeline, parts.join('\n')), format: 'json', maxTokens: 2000, signal: ac.signal }); } finally { aiJobs.delete(job); }
    let j; try { j = JSON.parse(raw); } catch (_) { throw new Error('The secretary\'s answer couldn\'t be read. Try again.'); }
    const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
    const points = (Array.isArray(j.points) ? j.points : []).map(x => x || {}).map(x => ({ n: Number(x.n), strength: ['strong', 'some', 'weak'].includes(String(x.strength).toLowerCase()) ? String(x.strength).toLowerCase() : '', why: str(x.why, 300), more: str(x.more, 300) }))
      .filter(x => x.n >= 1 && x.n <= pts.length && (x.why || x.more)).map(x => Object.assign(x, { id: pts[x.n - 1].id }));
    const missing = (Array.isArray(j.missing) ? j.missing : []).map(x => typeof x === 'string' ? { text: x } : x || {}).map(x => ({ text: str(x.text, 300), why: str(x.why, 300) })).filter(x => x.text && !pts.some(p => p.text.toLowerCase() === x.text.toLowerCase())).slice(0, 5);
    return { points, missing, sources: used, model: st.model };
  });
  // two letters side by side: the amounts and dates in each, paired by the words before them (no AI)
  h('lib:compare', (a, b) => {
    const all = store._allLibrary(), when = (e) => e.docDate || e.textDate || (e.createdAt || '').slice(0, 10);
    let x = all.find(e => e.id === String(a)), y = all.find(e => e.id === String(b)); if (!x || !y) throw new Error('Document not found');
    if (when(x) > when(y)) [x, y] = [y, x];
    const side = (e) => ({ id: e.id, title: e.title, from: e.from || '', date: when(e), ref: e.ref || '', caseName: e.caseName || '', points: (e.points || []).filter(p => !p.hidden).slice(0, 8), words: letterText(e).trim().length });
    return { a: side(x), b: side(y), rows: require('./compare').diff(letterText(x), letterText(y)) };
  });
  h('search:save', (x) => { const r = store.saveSearch(x || {}); notifyChanged(); return r; });
  h('search:delete', (id) => { const r = store.deleteSearch(String(id)); notifyChanged(); return r; });
  h('pin:toggle', (type, id) => { const r = store.togglePin(String(type), String(id)); notifyChanged(); return r; });
  h('contact:timeline', (name) => store.contactTimeline(String(name || '')));
  h('proof:save', (name, list) => { const r = store.saveProof(String(name || ''), list); notifyChanged(); return r; });
  // letters that might back up a point: the best passages in the case, by its words (and by meaning when that's on)
  h('proof:find', async (name, text) => {
    const q = String(text || '').slice(0, 300), r = store.askPaperwork(q, String(name || ''));
    const byMeaning = await meaningFind(q, String(name || ''));
    const hits = byMeaning.length ? meaning.fuse(r.results, byMeaning, 8) : r.results.slice(0, 8);
    const seen = new Set(); return hits.filter(h => !seen.has(h.id) && seen.add(h.id)).slice(0, 5).map(h => ({ id: h.id, title: h.title, from: h.from, date: h.date, passage: h.passage }));
  });
  h('case:save', (c) => { const m = store.saveCase(c || {}); refreshSuggestionsSoon(); libChanged(); notifyChanged(); return m; });
  h('case:delete', (name) => { const n = store.deleteCase(String(name || '')); libChanged(); notifyChanged(); return n; });
  h('case:summary', (name) => store.caseSummary(String(name || '')));
  h('case:pdf', async (name) => {
    const sum = store.caseSummary(String(name || ''));
    const r = await dialog.showSaveDialog(win, { title: 'Save summary and chronology', defaultPath: path.join(app.getPath('documents'), `${sum.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Case'} - summary and chronology ${new Date().toISOString().slice(0, 10)}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"></head><body>${require('./casebook').html(sum)}</body></html>`;
    fs.writeFileSync(r.filePath, Buffer.from(await renderHtmlToPdf(html)));
    shell.openPath(r.filePath);
    return { path: r.filePath };
  });
  h('ask:paperwork', (q, caseName) => store.askPaperwork(String(q || ''), String(caseName || '')));
  h('contacts:view', () => store.contactsView());
  h('contacts:save', (c) => { const r = store.saveContact(c || {}); notifyChanged(); return r; });
  h('contacts:delete', (id) => { store.deleteContact(String(id)); notifyChanged(); return true; });
  h('lib:sortSuggest', () => store.sortSuggestions());
  h('lib:sortApply', (list) => libNote(store.applySort(list)));
  h('lib:sortUndo', (id) => libNote(store.undoAutoSort(String(id))));
  h('lib:autoSort', (patch) => { const st = store.setAutoSort(patch || {}); notifyChanged(); return st; });
  h('lib:onPhone', (ids, on) => libNote(store.setLibraryOnPhone((Array.isArray(ids) ? ids : [ids]).map(String), !!on)));
  h('lib:bundle', async (ids, opts) => {
    ids = (Array.isArray(ids) ? ids : []).map(String);
    if (!ids.length) throw new Error('Tick the documents to put in the bundle first.');
    opts = opts || {};
    const title = String(opts.title || '').trim().slice(0, 120) || 'Bundle';
    const entries = ids.map(id => store.getLibraryEntry(id));
    // a case's summary and chronology at the front, with document numbers as in this bundle
    let frontHtml = '';
    if ((opts.caseSummary || opts.proof) && opts.caseName) {
      const cb = require('./casebook');
      const order = bundle.orderEntries(entries, opts.order === 'newest' ? 'newest' : 'oldest'), docNos = {};
      order.forEach((e, i) => { docNos[e.id] = i + 1; });
      const parts = [];
      if (opts.proof) parts.push(cb.proofHtml(String(opts.caseName), store.proofView(String(opts.caseName)), docNos));
      if (opts.caseSummary) parts.push(cb.html(store.caseSummary(String(opts.caseName)), { bundle: true, docNos }));
      frontHtml = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"></head><body>${parts.join('<div style="page-break-before:always"></div>')}</body></html>`;
    }
    const r = await dialog.showSaveDialog(win, {
      title: 'Save bundle PDF',
      defaultPath: path.join(app.getPath('documents'), `${title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Bundle'} ${new Date().toISOString().slice(0, 10)}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (r.canceled || !r.filePath) return null;
    const result = await bundle.buildBundle({
      entries, viewer, title, attachments: !!opts.attachments,
      order: opts.order === 'newest' ? 'newest' : 'oldest', contents: opts.contents !== false, numbers: opts.numbers !== false, marks: !!opts.marks,
      readFile: (id, fileId) => store.readLibraryFile(id, fileId),
      renderHtml: renderHtmlToPdf, frontHtml,
      redact: opts.redact && typeof opts.redact === 'object' ? {
        kinds: (Array.isArray(opts.redact.kinds) ? opts.redact.kinds : []).map(String).filter(k => redact.KINDS[k]),
        words: (Array.isArray(opts.redact.words) ? opts.redact.words : []).map(w => String(w).slice(0, 120)).slice(0, 100)
      } : null,
      ocrWords: (png) => ocr.readWords(png)
    });
    fs.writeFileSync(r.filePath, result.bytes);
    if (result.skipped.length) await dialog.showMessageBox(win, { type: 'warning', title: 'Bundle PDF', message: 'Bundle saved, but some files weren\'t included', detail: result.skipped.join('\n') });
    if (result.found) {
      const names = { ni: 'National Insurance number', bank: 'bank detail', card: 'card number', phone: 'phone number', email: 'email address', words: 'of your words' };
      const list = Object.entries(result.found).map(([k, n]) => k === 'words' ? `${n} place${n === 1 ? '' : 's'} with your words` : `${n} ${names[k]}${n === 1 ? '' : 's'}`);
      await dialog.showMessageBox(win, { type: list.length ? 'info' : 'warning', title: 'Bundle PDF', message: list.length ? `Hidden: ${list.join(', ')}.` : 'Nothing was found to hide.',
        detail: 'Every page was redrawn as a picture, so what was hidden can\'t be copied out of the PDF.\n\nCheck every page before you send it: details can be missed, especially handwriting, faint scans or unusual layouts.' });
    }
    shell.openPath(r.filePath);
    return { path: r.filePath, pages: result.pages, documents: result.documents, skipped: result.skipped };
  });
  h('policy:save', (p) => store.savePolicy(p));
  h('policy:delete', async (id) => {
    const p = store.data.policies.find(x => x.id === id);
    if (!p) return false;
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Delete', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Delete policy', message: `Delete the ${p.insurer} policy?`, detail: 'Items covered by it are kept; they just won\'t be linked to a policy any more.' });
    if (r.response !== 0) return false;
    return store.deletePolicy(id);
  });
  h('policy:setItems', (id, ids) => store.setPolicyItems(id, Array.isArray(ids) ? ids.map(String) : []));

  // ---- automatic backups & appearance ----
  h('autobackup:chooseFolder', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a folder for automatic backups (e.g. OneDrive or a USB stick)', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return r.filePaths[0];
  });
  h('autobackup:set', (patch) => store.setAutoBackup(patch || {}));
  h('autobackup:runNow', () => { const r = store.runAutoBackup(); if (!r.ok) throw new Error(r.error); return r.dest; });
  // text size: the whole window scaled, remembered on this PC
  h('ui:zoom', (f) => { const z = Math.max(0.8, Math.min(1.6, Number(f) || 1)); const p = readPrefs(); p.zoom = Math.round(z * 100) / 100; writePrefs(p); if (win && !win.isDestroyed()) win.webContents.setZoomFactor(p.zoom); return p.zoom; });
  h('theme:set', (t) => { const p = readPrefs(); p.theme = ['light', 'dark', 'system'].includes(t) ? t : 'system'; writePrefs(p); applyTheme(); return p.theme; });

  // ---- security ----
  h('sec:state', () => store.securityState());
  h('sec:enable', async (password) => { const rk = await store.enableEncryption(password); sendSecurity(); return rk; });
  h('sec:unlock', async (password) => { await pwResult(() => store.unlock(password)); sendSecurity(); afterUnlock(); return true; });
  h('sec:recover', async (rk, password) => { await pwResult(() => store.recover(rk, password)); sendSecurity(); afterUnlock(); return true; });
  h('sec:changePassword', (cur, next) => pwResult(() => store.changePassword(cur, next)));
  h('sec:newRecovery', (password) => pwResult(() => store.newRecoveryKey(password)));
  h('sec:disable', async (password) => { await pwResult(() => store.disableEncryption(password)); sendSecurity(); return true; });
  h('sec:lock', async () => { await lockAll(); return true; });
  h('sec:saveRecovery', async (rk) => {
    if (!/^[0-9A-Z]{4}(-[0-9A-Z]{4}){5}$/.test(String(rk))) throw new Error('Not a recovery key');
    const r = await dialog.showSaveDialog(win, { title: 'Save your recovery key', defaultPath: path.join(app.getPath('documents'), 'OpenSafe recovery key.txt'), filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, `OpenSafe recovery key\r\n\r\n${rk}\r\n\r\nCreated ${new Date().toLocaleString('en-GB')}.\r\nUse it if you forget your OpenSafe password or vault PIN.\r\nKeep it somewhere safe and private: a USB stick in a drawer, or printed out. Not on this PC.\r\n`, 'utf8');
    return r.filePath;
  });
  h('clip:copy', (text) => { clipboard.writeText(String(text).slice(0, 200)); setTimeout(() => { if (clipboard.readText() === String(text)) clipboard.clear(); }, 60000); return true; });

  // ---- vault ----
  h('vault:setup', async (pin) => { await store.setupVault(pin); sendSecurity(); return true; });
  h('vault:unlock', async (pin) => { await store.unlockVault(pin); sendSecurity(); readSoon(); return true; });
  h('vault:lock', () => { store.lockVault(); viewer.clear(); cleanOpenDir(); sendSecurity(); return true; });
  h('vault:changePin', (cur, next) => store.changePin(cur, next));
  h('vault:recoverPin', async (rk, pin) => { await pwResult(() => store.recoverVaultPin(rk, pin)); sendSecurity(); return true; });
  h('vault:remove', () => { store.removeVault(); sendSecurity(); return true; });
  h('vault:moveItem', (id, to) => store.moveItemToVault(id, !!to));
  h('vault:moveFile', (assetId, attId, to) => store.moveFileToVault(assetId, attId, !!to));

  h('data:get', () => snapshot());
  h('asset:save', (a) => store.saveAsset(a));
  // one item: no "are you sure" any more; it goes to Deleted items, and Undo (or Ctrl+Z) brings it straight back
  h('asset:delete', (id) => store.getAsset(id) ? store.deleteAsset(id) : false);
  h('asset:duplicate', (id) => store.duplicateAsset(id));
  // Spreadsheet import: pick a CSV, show its columns with a suggested mapping, then import.
  let pendingCsv = null;
  h('import:csvPick', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose a spreadsheet saved as CSV', properties: ['openFile'], filters: [{ name: 'CSV spreadsheet', extensions: ['csv', 'txt', 'tsv'] }, { name: 'All files', extensions: ['*'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    if (/\.(xlsx|xlsm|xls|ods|numbers)$/i.test(file)) throw new Error('That is a spreadsheet file, not CSV. In Excel choose File → Save As (or Save a Copy) and pick "CSV UTF-8 (Comma delimited)", then import that file.');
    if (fs.statSync(file).size > 50 * 1024 * 1024) throw new Error('That file is over 50 MB.');
    const buf = fs.readFileSync(file);
    let text = buf.toString('utf8');
    if (text.includes('\uFFFD')) { try { text = new TextDecoder('windows-1252').decode(buf); } catch (_) { /* keep UTF-8 */ } } // Excel's older "CSV (Comma delimited)"
    const rows = csv.parseCSV(text);
    if (rows.length < 2) throw new Error('That file has no rows under its headings.');
    const headers = rows[0].map((h, i) => String(h).trim() || `Column ${i + 1}`);
    pendingCsv = { rows: rows.slice(1), headers };
    return { name: path.basename(file), headers, mapping: csv.guessMapping(headers), sample: rows.slice(1, 4), total: rows.length - 1, labels: csv.FIELD_LABELS, capped: rows.length > csv.MAX_ROWS };
  });
  h('import:csvRun', async (mapping, opts) => {
    if (!pendingCsv) throw new Error('Choose the file again.');
    if (!Array.isArray(mapping) || !mapping.includes('name')) throw new Error('Choose which column holds the item names.');
    const allowed = new Set(Object.keys(csv.FIELD_LABELS));
    const map = pendingCsv.headers.map((_, i) => allowed.has(mapping[i]) ? mapping[i] : '');
    const { items, problems } = csv.rowsToItems(pendingCsv.rows, map);
    const res = store.importItems(items, { skipDuplicates: !(opts && opts.skipDuplicates === false) });
    pendingCsv = null;
    return Object.assign(res, { problems: problems.slice(0, 30), problemCount: problems.length });
  });

  h('bin:restore', (id) => store.restoreAsset(String(id)));
  h('bin:purge', async (id) => {
    const b = store.binView().find(x => x.id === String(id));
    if (!b) return false;
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Delete for good', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Delete for good', message: `Delete "${b.name}" for good?`, detail: `Its ${b.photos} photo(s) and ${b.documents} document(s) are deleted too. This can't be undone.` });
    return r.response === 0 ? store.purgeAsset(String(id)) : false;
  });
  h('bin:empty', async () => {
    const n = store.binView().length;
    if (!n) return 0;
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Empty Deleted items', 'Cancel'], defaultId: 1, cancelId: 1, title: 'Empty Deleted items', message: `Delete ${n} item${n === 1 ? '' : 's'} for good?`, detail: 'Their photos and documents are deleted too. This can\'t be undone.' });
    return r.response === 0 ? store.emptyBin() : 0;
  });
  h('asset:deleteMany', async (ids) => {
    const list = (Array.isArray(ids) ? ids : []).map(String).filter(id => store.getAsset(id));
    if (!list.length) return 0;
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: [`Delete ${list.length}`, 'Cancel'], defaultId: 1, cancelId: 1, title: 'Delete items', message: `Delete ${list.length} item${list.length === 1 ? '' : 's'}?`, detail: 'They go to Deleted items with their photos and documents. You can restore them from there for 30 days.' });
    return r.response === 0 ? store.deleteMany(list) : 0;
  });
  h('dupes:find', () => store.findDuplicates());
  h('dupes:lib', () => store.findLibraryDuplicates());
  h('dupes:cross', () => store.findCrossDuplicates());
  h('dupes:libMerge', (keepId, others) => { const r = store.mergeLibraryEntries(String(keepId), (Array.isArray(others) ? others : []).map(String)); libChanged(); readLibraryText(); return r; });
  h('dupes:names', () => store.findNameDuplicates());
  h('dupes:namesMerge', (kind, into, others) => { const n = store.mergeNames(String(kind), String(into), (Array.isArray(others) ? others : []).map(String)); libChanged(); return n; });
  h('dupes:notDup', (key) => store.notDuplicateKey(String(key)));
  h('dupes:ignore', (ids) => { store.notDuplicates(ids); return true; });
  h('dupes:merge', (keepId, otherIds) => store.mergeAssets(String(keepId), otherIds));
  h('spending:get', () => store.spendingByYear());
  h('recalls:check', async () => {
    const items = store.allAssets().filter(a => !['Sold', 'Disposed', 'Lost / Stolen', 'Given back'].includes(a.status));
    const fetchJson = async (url) => {
      const res = await net.fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`GOV.UK answered ${res.status}`);
      return res.json();
    };
    const result = await recalls.checkRecalls(items, fetchJson, { onProgress: (n, total) => { if (win && !win.isDestroyed()) win.webContents.send('recalls:progress', { n, total }); } });
    if (result.checked && result.errors.length === result.checked) throw new Error('Couldn\'t reach GOV.UK. Check your internet connection and try again.');
    return store.saveRecallCheck(result);
  });
  h('recalls:dismiss', (assetId, link) => store.dismissRecall(String(assetId), String(link)));
  h('recalls:open', (link) => {
    if (!/^https:\/\/www\.gov\.uk\/product-safety-alerts-reports-recalls\/[a-z0-9-]+$/.test(String(link))) throw new Error('Not a GOV.UK recall page.');
    shell.openExternal(String(link));
    return true;
  });
  h('value:add', (id, v) => store.addValuation(String(id), v || {}));
  h('value:remove', (id, vid) => store.removeValuation(String(id), String(vid)));
  h('asset:setParts', (id, ids) => store.setParts(String(id), Array.isArray(ids) ? ids.map(String) : []));
  h('asset:bulk', (ids, changes) => store.bulkUpdate(Array.isArray(ids) ? ids.map(String) : [], changes));

  h('attach:pick', async (assetId, kind, docType) => {
    const filters = kind === 'photo'
      ? [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }]
      : [{ name: 'Documents and videos', extensions: ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'txt', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'mp4', 'mov', 'm4v', 'webm', 'avi', 'mkv', '3gp'] }];
    const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'], filters });
    if (r.canceled) return { added: 0, errors: [] };
    const res = addFilesFromPaths(assetId, kind, docType, r.filePaths); readSoon(); return res;
  });
  h('attach:addPaths', (assetId, kind, docType, paths) => {
    if (!Array.isArray(paths)) throw new Error('No files');
    const res = addFilesFromPaths(assetId, kind, docType, paths.slice(0, 50).map(String)); readSoon(); return res;
  });
  h('place:pick', async (place) => {
    const r = await dialog.showOpenDialog(win, { title: `Photos and videos of ${place}`, properties: ['openFile', 'multiSelections'], filters: [{ name: 'Photos and videos', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'mov', 'm4v', 'webm', 'avi', 'mkv', '3gp'] }] });
    if (r.canceled) return { added: 0, errors: [] };
    const res = { added: 0, errors: [] };
    for (const f of r.filePaths.slice(0, 50)) {
      try {
        const st = fs.statSync(f);
        const isVideo = /\.(mp4|mov|m4v|webm|avi|mkv|3gp)$/i.test(f);
        if (st.size > (isVideo ? 1024 : 100) * 1024 * 1024) throw new Error(isVideo ? 'over 1 GB' : 'over 100 MB');
        store.addPlaceFile(String(place), path.basename(f), fs.readFileSync(f)); res.added++;
      } catch (e) { res.errors.push(`${path.basename(f)}: ${e.message}`); }
    }
    return res;
  });
  h('place:remove', (place, fileId) => store.removePlaceFile(String(place), String(fileId)));
  h('attach:remove', (assetId, attId) => store.removeAttachment(assetId, attId));
  h('attach:cover', (assetId, attId) => store.setCoverPhoto(assetId, attId));
  h('attach:open', async (assetId, file, name) => {
    let p = store.attachmentPath(assetId, file);
    if (store.isEncrypted()) {
      // Open a decrypted copy in a private temp folder; it's deleted when OpenSafe locks or closes.
      const buf = store.readAttachment(assetId, file);
      const dir = path.join(OPEN_DIR, crypto.randomBytes(6).toString('hex'));
      fs.mkdirSync(dir, { recursive: true });
      const safe = String(name || file).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120) || file;
      p = path.join(dir, path.extname(safe) ? safe : safe + path.extname(file));
      fs.writeFileSync(p, buf);
    }
    const err = await shell.openPath(p);
    if (err) throw new Error(err);
    return true;
  });

  h('service:save', (assetId, entry) => store.saveService(assetId, entry));
  h('upkeep:save', (assetId, list, entry) => { if (!['jobs', 'fuel', 'readings', 'spares'].includes(list)) throw new Error('Unknown list'); const r = store.saveUpkeep(String(assetId), list, entry || {}); notifyChanged(); return r; });
  h('upkeep:delete', (assetId, list, id) => { if (!['jobs', 'fuel', 'readings', 'spares'].includes(list)) throw new Error('Unknown list'); const r = store.deleteUpkeep(String(assetId), list, String(id)); notifyChanged(); return r; });
  h('job:done', (assetId, jobId, done) => { const r = store.doneJob(String(assetId), String(jobId), done || {}); notifyChanged(); return r; });
  h('service:delete', (assetId, id) => store.deleteService(assetId, id));
  h('settings:update', (patch) => {
    const safe = { reminderDays: patch.reminderDays, depreciation: patch.depreciation };
    return store.updateSettings(safe);
  });
  h('lists:set', (cats, locs) => store.setLists(cats, locs));

  h('export:csv', async () => {
    const r = await dialog.showSaveDialog(win, {
      title: 'Export items to CSV',
      defaultPath: path.join(app.getPath('documents'), `OpenSafe-items-${new Date().toISOString().slice(0, 10)}.csv`),
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, store.toCSV(), 'utf8');
    shell.showItemInFolder(r.filePath);
    return r.filePath;
  });

  h('export:placeLabels', async (places, opts) => {
    const html = await buildPlaceLabelsHtml(Array.isArray(places) ? places.map(String) : [], opts || {});
    const r = await dialog.showSaveDialog(win, { title: 'Save labels for places', defaultPath: path.join(app.getPath('documents'), `OpenSafe-place-labels-${new Date().toISOString().slice(0, 10)}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.mkdirSync(OPEN_DIR, { recursive: true });
    const tmp = path.join(OPEN_DIR, `plabels-${Date.now()}.html`);
    fs.writeFileSync(tmp, html, 'utf8');
    const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    try { await pw.loadFile(tmp); fs.writeFileSync(r.filePath, await pw.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'none' }, preferCSSPageSize: true })); }
    finally { pw.destroy(); fs.rm(tmp, () => {}); }
    shell.openPath(r.filePath);
    return r.filePath;
  });
  h('export:grab', async () => {
    const r = await dialog.showSaveDialog(win, { title: 'Save grab list', defaultPath: path.join(app.getPath('documents'), 'OpenSafe-grab-list.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.mkdirSync(OPEN_DIR, { recursive: true });
    const tmp = path.join(OPEN_DIR, `grab-${Date.now()}.html`);
    fs.writeFileSync(tmp, buildGrabListHtml(store), 'utf8');
    const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    try { await pw.loadFile(tmp); fs.writeFileSync(r.filePath, await pw.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } })); }
    finally { pw.destroy(); fs.rm(tmp, () => {}); }
    shell.openPath(r.filePath);
    return r.filePath;
  });
  h('export:report', async (opts) => {
    const r = await dialog.showSaveDialog(win, {
      title: 'Save insurance report',
      defaultPath: path.join(app.getPath('documents'), `OpenSafe-insurance-report-${new Date().toISOString().slice(0, 10)}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (r.canceled || !r.filePath) return null;
    const html = buildReportHtml(store, opts || {});
    fs.mkdirSync(OPEN_DIR, { recursive: true });
    const tmp = path.join(OPEN_DIR, `report-${Date.now()}.html`);
    fs.writeFileSync(tmp, html, 'utf8');
    const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    try {
      await pw.loadFile(tmp);
      const pdf = await pw.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } });
      fs.writeFileSync(r.filePath, pdf);
    } finally {
      pw.destroy();
      fs.rm(tmp, () => {});
    }
    shell.openPath(r.filePath);
    return r.filePath;
  });

  h('export:claim', async (ids, info) => {
    if (!Array.isArray(ids) || !ids.length) throw new Error('Choose at least one item.');
    const pack = buildClaimPack(store, store.withParts(ids.map(String)), info || {});
    const r = await dialog.showSaveDialog(win, {
      title: 'Save claim pack',
      defaultPath: path.join(app.getPath('documents'), `OpenSafe-claim-pack-${new Date().toISOString().slice(0, 10)}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (r.canceled || !r.filePath) return null;
    fs.mkdirSync(OPEN_DIR, { recursive: true });
    const tmp = path.join(OPEN_DIR, `claim-${Date.now()}.html`);
    fs.writeFileSync(tmp, pack.html, 'utf8');
    const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    let pdf;
    try {
      await pw.loadFile(tmp);
      pdf = await pw.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } });
    } finally { pw.destroy(); fs.rm(tmp, () => {}); }
    // Append receipt/warranty PDFs after the generated pages
    const { PDFDocument } = require('pdf-lib');
    const out = await PDFDocument.load(pdf);
    const failed = [];
    for (const d of pack.pdfs) {
      try {
        const src = await PDFDocument.load(d.buf, { ignoreEncryption: true });
        const pages = await out.copyPages(src, src.getPageIndices());
        pages.forEach(p => out.addPage(p));
      } catch (_) { failed.push(`${d.item}: ${d.name} (the PDF couldn't be read)`); }
    }
    out.setTitle('Insurance claim pack'); out.setProducer('OpenSafe');
    fs.writeFileSync(r.filePath, await out.save());
    const notIncluded = pack.skipped.concat(failed);
    if (notIncluded.length) dialog.showMessageBox(win, { type: 'warning', title: 'Claim pack', message: 'Claim pack saved, but some files weren\'t included', detail: notIncluded.join('\n') + '\n\nUnlock the vault first to include vault files.' });
    shell.openPath(r.filePath);
    return { path: r.filePath, appended: pack.pdfs.length - failed.length, notIncluded };
  });

  // ---- phone: read-only inventory, QR labels, barcode lookup ----
  h('export:phoneView', async (passphrase, includeVault, bigPhotos, manuals) => {
    const makeThumb = (buf) => {
      const img = nativeImage.createFromBuffer(buf);
      if (img.isEmpty()) return null;
      const { width, height } = img.getSize();
      const small = width > height ? img.resize({ width: Math.min(360, width), quality: 'good' }) : img.resize({ height: Math.min(360, height), quality: 'good' });
      return 'data:image/jpeg;base64,' + small.toJPEG(72).toString('base64');
    };
    // "Include bigger photos": each photo at up to 1600 px, so it can be looked at closely (serial numbers, damage)
    const makePhoto = bigPhotos ? (buf) => {
      const img = nativeImage.createFromBuffer(buf);
      if (img.isEmpty()) return null;
      const { width, height } = img.getSize(), max = phoneview.PHOTO_LIMITS.size;
      const big = Math.max(width, height) > max ? (width > height ? img.resize({ width: max, quality: 'good' }) : img.resize({ height: max, quality: 'good' })) : img;
      return 'data:image/jpeg;base64,' + big.toJPEG(70).toString('base64');
    } : null;
    const withVault = !!includeVault && store.vaultUnlocked();
    const marked = store.phoneLibraryEntries(withVault).concat(manuals ? store.phoneManuals(withVault) : []);
    const pd = marked.length ? await phoneview.buildDocs(store, marked, {
      pdfPages: async (buf, max) => {
        const key = 'phone-' + crypto.randomBytes(6).toString('hex');
        const n = Math.min(max, (await viewer.view('x.pdf', buf)).pages.length), out = [];
        for (let i = 1; i <= n; i++) out.push(nativeImage.createFromBuffer(await viewer.pdfPage(key, buf, i, phoneview.LIMITS.width)).toJPEG(68));
        return out;
      },
      imageJpeg: (buf) => {
        const img = nativeImage.createFromBuffer(buf);
        if (img.isEmpty()) return null;
        const { width, height } = img.getSize(), max = 1600;
        const small = Math.max(width, height) > max ? (width > height ? img.resize({ width: max, quality: 'good' }) : img.resize({ height: max, quality: 'good' })) : img;
        return small.toJPEG(72);
      },
      htmlToPdf: renderHtmlToPdf,
      fileHtml: (name, buf) => bundle.fileHtml(name, buf, viewer)
    }) : { docs: [], skipped: [], pages: 0 };
    // Money for the phone: safe to spend, bills due in the next two weeks, and spending against limits (as of now)
    let money = null;
    try {
      const bn = budgetNow(), b = store.budget();
      if (b.transactions.length) {
        const by = (bn.months[bn.nowKey] || {}).by || {}, usual = Object.fromEntries(((bn.habits && bn.habits.categories) || []).map(r => [r.id, r.usual]));
        money = { at: bn.today, safe: bn.safe && !bn.safe.stale ? { left: bn.safe.left, payday: bn.safe.payday, untilEnd: bn.safe.untilEnd, from: bn.safe.from } : null,
          stale: !!(bn.safe && bn.safe.stale), latest: b.transactions.reduce((m, t) => t.date > m ? t.date : m, ''),
          due: budgetCalc.dueSoon(b.regular, bn.today, 14), leftOut: (bn.leftOut || []).map(a => a.name),
          limits: b.categories.filter(c => c.kind === 'spend' && (c.limit || by[c.id])).map(c => ({ name: c.name, limit: c.limit || 0, spent: by[c.id] || 0, usual: usual[c.id] || 0 })).sort((x, y) => y.spent - x.spent).slice(0, 12),
          tips: ((bn.habits && bn.habits.tips) || []).slice(0, 3).map(t => ({ title: t.title, text: t.text, yearly: t.yearly })) };
      }
    } catch (_) { money = null; }
    const view = phoneview.buildView(store, { includeVault: withVault, makeThumb, makePhoto, docs: pd.docs, money });
    const text = phoneview.encryptView(view, String(passphrase || ''));
    const r = await dialog.showSaveDialog(win, {
      title: 'Save inventory for your phone',
      defaultPath: path.join(app.getPath('documents'), `OpenSafe-inventory-${new Date().toISOString().slice(0, 10)}.opensafe-view`),
      filters: [{ name: 'OpenSafe inventory', extensions: ['opensafe-view'] }]
    });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, text, 'utf8');
    shell.showItemInFolder(r.filePath);
    const notIn = pd.skipped.concat(view.photosLeftOut ? [`${view.photosLeftOut} bigger photo${view.photosLeftOut === 1 ? '' : 's'}: the file reached its limit of ${phoneview.PHOTO_LIMITS.totalBytes / 1048576} MB of photos (those items still have their small photo)`] : []);
    if (notIn.length) dialog.showMessageBox(win, { type: 'warning', title: 'Inventory for your phone', message: 'Saved, but some files weren\'t included', detail: notIn.join('\n') });
    return { path: r.filePath, count: view.count, docs: pd.docs.length, pages: pd.pages, kb: Math.round(text.length / 1024) };
  });

  h('export:labels', async (ids, opts) => {
    if (!Array.isArray(ids) || !ids.length) throw new Error('Choose at least one item.');
    const html = await buildLabelsHtml(store, ids.map(String), opts || {});
    const r = await dialog.showSaveDialog(win, {
      title: 'Save QR labels',
      defaultPath: path.join(app.getPath('documents'), `OpenSafe-labels-${new Date().toISOString().slice(0, 10)}.pdf`),
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (r.canceled || !r.filePath) return null;
    fs.mkdirSync(OPEN_DIR, { recursive: true });
    const tmp = path.join(OPEN_DIR, `labels-${Date.now()}.html`);
    fs.writeFileSync(tmp, html, 'utf8');
    const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, javascript: false } });
    try {
      await pw.loadFile(tmp);
      fs.writeFileSync(r.filePath, await pw.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'none' }, preferCSSPageSize: true }));
    } finally { pw.destroy(); fs.rm(tmp, () => {}); }
    shell.openPath(r.filePath);
    return r.filePath;
  });

  // Exchange rate for something bought abroad: Frankfurter (free, no key; European Central Bank
  // reference rates). A weekend or holiday date gives the rate of the working day before.
  h('fx:convert', async (currency, amount, date) => {
    const cur = String(currency || '').toUpperCase();
    if (!/^[A-Z]{3}$/.test(cur) || cur === 'GBP') throw new Error('Choose the currency you paid in.');
    const amt = Number(String(amount || '').replace(/[,\s]/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) throw new Error('Enter the price you paid, as a number.');
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? String(date) : '';
    if (d && d > new Date().toISOString().slice(0, 10)) throw new Error('The date bought is in the future.');
    if (d && d < '1999-01-04') throw new Error('Rates are only available from 4 January 1999.');
    let res;
    try { res = await net.fetch(`https://api.frankfurter.dev/v1/${d || 'latest'}?base=${cur}&symbols=GBP`, { headers: { Accept: 'application/json' } }); }
    catch (_) { throw new Error('Couldn\'t reach the exchange rate service. Check your internet connection, or type the £ amount from your bank statement.'); }
    let j = null; try { j = await res.json(); } catch (_) {}
    const rate = j && j.rates && Number(j.rates.GBP);
    if (!res.ok || !Number.isFinite(rate) || rate <= 0) throw new Error(res.status === 404 || res.status === 422 ? `No exchange rate is available for ${cur}${d ? ' on that date' : ''}.` : 'The exchange rate service didn\'t answer properly. Try again later, or type the £ amount.');
    return { gbp: Math.round(amt * rate * 100) / 100, rate, date: String(j.date || d), currency: cur, amount: amt };
  });

  h('barcode:lookup', async (code) => {
    const upc = String(code || '').replace(/\D/g, '');
    if (upc.length < 8 || upc.length > 14) throw new Error('That doesn\'t look like a product barcode (8 to 14 digits).');
    let res;
    try { res = await net.fetch(`https://api.upcitemdb.com/prod/trial/lookup?upc=${upc}`, { headers: { Accept: 'application/json' } }); }
    catch (_) { throw new Error('Couldn\'t reach the product database. Check your internet connection.'); }
    let body = null; try { body = await res.json(); } catch (_) {}
    const errCode = body && body.code;
    if (res.status === 429) {
      if (errCode === 'EXCEED_LIMIT') throw new Error('The free product database allows 100 lookups a day, and that limit has been reached. Try again tomorrow.');
      throw new Error('Too many lookups in a short time (the free database allows about 6 a minute). Wait a minute and try again.');
    }
    if (errCode === 'INVALID_UPC') throw new Error('The product database says that isn\'t a valid barcode number.');
    if (res.status >= 500) throw new Error('The product database isn\'t working right now. Try again later.');
    const it = body && Array.isArray(body.items) && body.items[0];
    if (!res.ok || !it) return null;
    const clip = (v, n) => String(v || '').trim().slice(0, n);
    return { title: clip(it.title, 200), brand: clip(it.brand, 64), model: clip(it.model, 64), category: clip(it.category, 200), source: 'UPCitemdb' };
  });

  h('ocr:receipt', async (assetId, file) => {
    if (!/\.(jpe?g|png|webp|gif)$/i.test(String(file))) throw new Error('Receipt reading works on photos of receipts (JPG, PNG or WebP). For a PDF, type the details in.');
    const buf = store.readAttachment(String(assetId), String(file));
    const text = await ocr.readText(buf);
    return ocr.parseReceipt(text);
  });

  h('ocr:label', async (assetId, file) => {
    if (!/\.(jpe?g|png|webp|gif)$/i.test(String(file))) throw new Error('Label reading works on photos (JPG, PNG or WebP).');
    return ocr.parseLabel(await ocr.readText(store.readAttachment(String(assetId), String(file))));
  });

  h('backup:create', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose where to save the backup folder', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const dest = store.backupTo(r.filePaths[0]);
    shell.showItemInFolder(dest);
    return dest;
  });
  h('backup:restore', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Choose an OpenSafe-backup folder', properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const c = await dialog.showMessageBox(win, {
      type: 'warning', buttons: ['Restore', 'Cancel'], defaultId: 1, cancelId: 1,
      title: 'Restore backup', message: 'Replace everything in OpenSafe with this backup?',
      detail: 'A safety copy of your current data is saved to the backups folder first.'
    });
    if (c.response !== 0) return null;
    const res = store.restoreFrom(r.filePaths[0]);
    if (res.locked) {
      await lockAll();
      dialog.showMessageBox(win, { type: 'info', title: 'Restore backup', message: 'Backup restored', detail: 'This backup is password protected. Unlock OpenSafe with the password that was in use when the backup was made.' });
    }
    return r.filePaths[0];
  });
  h('data:openFolder', () => shell.openPath(DATA_DIR));
  h('data:storage', () => store.storageReport(40));
  h('import:pick', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: 'Import items from OpenSafe Capture',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'OpenSafe export', extensions: ['opensafe', 'txt', 'json'] }]
    });
    if (r.canceled) return null;
    const totals = { added: 0, updated: 0, unchanged: 0 };
    for (const f of r.filePaths) {
      try { const x = await importFromPath(f); totals.added += x.added; totals.updated += x.updated; totals.unchanged += x.unchanged; } catch (_) { /* dialog already shown */ }
    }
    return totals;
  });
  h('import:paths', async (paths) => {
    const totals = { added: 0, updated: 0, unchanged: 0 };
    for (const f of (Array.isArray(paths) ? paths : []).slice(0, 20).map(String)) {
      if (!/\.(opensafe|txt|json)$/i.test(f)) continue;
      try { const x = await importFromPath(f); totals.added += x.added; totals.updated += x.updated; totals.unchanged += x.unchanged; } catch (_) {}
    }
    return totals;
  });
  h('capture:info', async () => ({ url: CAPTURE_URL, qr: await QRCode.toDataURL(CAPTURE_URL, { margin: 1, width: 360, errorCorrectionLevel: 'M' }) }));
  h('open:external', (which) => { if (which === 'capture') shell.openExternal(CAPTURE_URL); if (which === 'ollama') shell.openExternal('https://ollama.com/download/windows'); return true; });
  // Opens an item's saved web page. The link comes from the store, not from the window, and must be http(s).
  h('open:itemLink', (id) => {
    const a = store.getAsset(String(id));
    if (!a || !/^https?:\/\//i.test(a.webLink || '')) throw new Error('This item has no web page saved.');
    shell.openExternal(a.webLink);
    return true;
  });

  h('update:status', () => updater.getStatus());
  h('update:check', () => updater.checkNow());
  h('update:install', () => updater.installNow());

  h('phone:fixFirewall', async () => {
    const r = await firewall.fix(process.execPath, store.data.settings.phonePort || 47820);
    return r;
  });
  h('phone:firewallRule', () => process.platform === 'win32' ? firewall.ruleExists() : true);
  h('phone:status', () => phoneStatus());
  h('phone:enable', async (on) => {
    store.updateSettings({ phoneLinkEnabled: !!on });
    if (on) await startPhone(); else await phone.stop();
    return phoneStatus();
  });
  h('phone:reset', async () => {
    const c = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Make new code', 'Cancel'], defaultId: 1, cancelId: 1,
      title: 'New pairing code', message: 'Make a new pairing code?',
      detail: 'Any phone already paired will stop working until you scan the new QR code.'
    });
    if (c.response !== 0) return phoneStatus();
    phone.resetToken();
    return phoneStatus();
  });
}

app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', async () => {
  if (bgEnabled() && !quitting) {
    // Keep running by the clock for reminders, but lock as if OpenSafe had closed.
    try { writeSchedule(); } catch (_) {}
    try { if (sync && sync.enabled() && sync.cfg.dirty && sync.plan().action === 'push') sync.push(); } catch (_) { /* tried again next time */ }
    if (phone) await phone.stop();
    await ocr.stop();
    if (store && store.isEncrypted()) store.lock();
    cleanOpenDir();
    ensureTray();
    return;
  }
  if (phone) await phone.stop();
  await ocr.stop();
  try { if (sync && sync.enabled() && sync.cfg.dirty && sync.plan().action === 'push') sync.push(); } catch (_) { /* tried again next time */ }
  if (watcher) watcher.stop();
  if (store) store.lock();
  cleanOpenDir();
  app.quit();
});
