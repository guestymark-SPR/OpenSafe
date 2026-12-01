'use strict';
// OpenSafe data store: one JSON file plus an attachments folder.
// Plain Node (no Electron imports) so it can be unit-tested.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { takenAt } = require('./exif');
const sec = require('./secure');

const DATA_VERSION = 1;

const DEFAULT_CATEGORIES = [
  'Vehicles', 'Electronics', 'Computers & Phones', 'Tools', 'Camping & Outdoor',
  'Motorbike Gear', 'Marine', 'Furniture', 'Appliances', 'Jewellery & Watches',
  'Sports & Hobbies', 'Clothing', 'Other'
];
const DEFAULT_LOCATIONS = ['Home', 'Garage', 'Car', 'Storage', 'Boat'];
const STATUSES = ['Owned', 'Lent out', 'Needs repair', 'In repair', 'Borrowed', 'Sold', 'Disposed', 'Lost / Stolen', 'Given back'];
// No longer here (left out of lists, totals and reminders unless asked for).
const GONE = ['Sold', 'Disposed', 'Lost / Stolen', 'Given back'];
// Here, but not yours: left out of values and insurance totals.
const NOT_MINE = ['Borrowed'];
const CONDITIONS = ['New', 'Excellent', 'Good', 'Fair', 'Poor'];
const DOC_TYPES = ['Receipt', 'Warranty', 'Manual', 'Insurance', 'Video', 'Other'];

const STRING_FIELDS = ['name', 'category', 'location', 'brand', 'model', 'serial', 'supplier',
  'condition', 'status', 'insurer', 'policyNumber', 'notes', 'purchaseDate', 'warrantyExpiry',
  'barcode', 'webLink', 'foreignCurrency', 'fxDate', 'policyId', 'partOf', 'owner', 'borrowedFrom', 'borrowedContact', 'returnBy', 'lentTo', 'lentContact', 'lentDate', 'dueBack', 'soldDate', 'soldTo', 'returnUntil'];
const DATE_FIELDS = new Set(['purchaseDate', 'warrantyExpiry', 'lentDate', 'dueBack', 'soldDate', 'fxDate', 'returnBy', 'returnUntil']);
const MONEY_FIELDS = ['purchasePrice', 'currentValue', 'insuredValue', 'soldPrice', 'foreignPrice'];
// Extra details for vehicles (car, van, motorbike) and boats
const DETAIL_KINDS = ['', 'vehicle', 'boat', 'pet', 'meter'];
const DETAIL_FIELDS = {
  vehicle: { reg: 20, vin: 40, engineNo: 40, mileage: 20, fuel: 30, colour: 30, motDue: 'date', taxDue: 'date', serviceDue: 'date' },
  boat: { boatName: 80, hin: 40, sso: 40, mmsi: 20, callSign: 20, lengthM: 10, engine: 80, engineHours: 20, mooring: 120, serviceDue: 'date' },
  pet: { species: 40, breed: 80, born: 'date', microchip: 40, vet: 120, vetPhone: 40, food: 200 },
  meter: { meterType: 30, supplier: 120, meterNo: 60, unit: 20, account: 60 }
};
const POLICY_TYPES = ['Home contents', 'Vehicle', 'Motorbike', 'Boat', 'Gadget', 'Travel', 'Other'];
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);
const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v', '.webm', '.avi', '.mkv', '.3gp']);
const DOC_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png', '.webp', '.gif', '.txt', '.doc', '.docx', '.xls', '.xlsx', '.csv', ...VIDEO_EXT]);

const MAX_STRING = 5000;
const LIBRARY_KINDS = ['document', 'data'];
// how a letter was sent (proof of posting)
const POST_METHODS = ['Royal Mail Signed For', 'Royal Mail Special Delivery', 'Royal Mail Tracked', 'First class', 'Second class', 'Email', 'Online form or portal', 'By hand', 'Courier', 'Fax'];
const LIBRARY_DOC_TYPES = ['Letter', 'Phone call', 'Bill', 'Bank statement', 'Benefits & pension', 'Medical', 'Legal', 'Tax', 'Insurance', 'Vehicle', 'Home', 'Work', 'Identity', 'Certificate', 'Other'];
// Never stored in Documents or Data: opening one of these could run a program.
const BLOCKED_EXT = new Set(['.exe', '.com', '.bat', '.cmd', '.msi', '.msp', '.scr', '.pif', '.cpl', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.hta', '.jar', '.lnk', '.reg', '.dll', '.sys', '.appx', '.msix', '.application', '.gadget', '.inf', '.url', '.scf']);
const BIN_DAYS = 30;
const PROJECT_STATUSES = ['Active', 'On hold', 'Done'];
const SHOPS_V = 1; // raise when src/shops.js changes, so payments with no category are looked at again

function uid() { return crypto.randomUUID(); }
function nowIso() { return new Date().toISOString(); }

function cleanString(v, max = MAX_STRING) {
  if (v === undefined || v === null) return '';
  return String(v).replace(/\u0000/g, '').trim().slice(0, max);
}
// Locations can have levels, written as a path: "Home / Garage / Shelf 2".
function cleanLocation(v) {
  return cleanString(v, 400).split('/').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / ').slice(0, 200);
}
// True if location `loc` is `place` or inside it.
function inLocation(loc, place) {
  return !!loc && (loc === place || loc.startsWith(place + ' / '));
}
const today = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
/**
 * Estimated value from the price paid, the purchase date and the category's yearly drop
 * (settings.depreciation, e.g. { Tools: 15 } = 15% a year, compounded). null if it can't be worked out.
 */
function estimateValue(a, rates, now = new Date()) {
  const r = rates && rates[a.category];
  if (!r || a.purchasePrice === null || a.purchasePrice === undefined || !a.purchaseDate) return null;
  const years = (now - new Date(a.purchaseDate + 'T00:00:00Z')) / (365.25 * 86400000);
  if (!(years > 0)) return a.purchasePrice;
  return Math.round(a.purchasePrice * Math.pow(1 - r / 100, years) * 100) / 100;
}
/** Value now: the value you entered, else the estimate, else the price paid. */
function valueNow(a, rates) {
  if (a.currentValue !== null && a.currentValue !== undefined) return a.currentValue;
  const e = estimateValue(a, rates);
  return e !== null ? e : (a.purchasePrice ?? 0);
}
// A web page for the item (product page, manual, shop). Only http(s) links; "www.x.com" gets https://.
function cleanUrl(v) {
  let s = cleanString(v, 1000).replace(/\s+/g, '');
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname.includes('.') ? u.href : ''; } catch (_) { return ''; }
}
function cleanMoney(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).replace(/[£,\s]/g, ''));
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}
const KEYPOINTS_V = 2; // raise when the way key points are found changes, so letters are read again
const pointKey = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9£]+/g, ' ').trim().slice(0, 100);
const refNorm = (r) => String(r || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const refOk = (n) => n.length >= 5 && /\d/.test(n);
function addMonthsIso(d, n) { const [y, m, dd] = d.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(dd, last)); return t.toISOString().slice(0, 10); }
function todayIso() { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10); }
function addDaysIso(s, n) { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function cleanDate(v) {
  const s = cleanString(v, 10);
  if (!s) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const d = new Date(s + 'T00:00:00Z');
  // must be a real day: 2026-02-31 would otherwise roll over to 3 March
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? '' : s;
}
const MARK_COLORS = ['yellow', 'green', 'pink', 'blue'];
/** A highlight: which file and page, where (fractions of the page as shown), its colour, your note and the words under it. */
function cleanMark(m) {
  if (!m || typeof m !== 'object') return null;
  const f = (v) => Math.max(0, Math.min(1, Number(v)));
  const x0 = f(Math.min(m.x0, m.x1)), x1 = f(Math.max(m.x0, m.x1)), y0 = f(Math.min(m.y0, m.y1)), y1 = f(Math.max(m.y0, m.y1));
  if (![x0, x1, y0, y1].every(Number.isFinite) || x1 - x0 < 0.005 || y1 - y0 < 0.003) return null;
  const page = Math.max(1, Math.min(10000, Math.floor(Number(m.page) || 1)));
  return { id: String(m.id || '').slice(0, 80) || uid(), fileId: String(m.fileId || '').slice(0, 80), page, x0, y0, x1, y1,
    color: MARK_COLORS.includes(m.color) ? m.color : 'yellow', note: String(m.note || '').slice(0, 2000), text: String(m.text || '').slice(0, 2000), createdAt: String(m.createdAt || '').slice(0, 40) || nowIso() };
}
function cleanTags(v) {
  const arr = Array.isArray(v) ? v : String(v || '').split(',');
  const seen = new Set();
  const out = [];
  for (const t of arr) {
    const c = cleanString(t, 40);
    if (c && !seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); out.push(c); }
  }
  return out.slice(0, 30);
}
function safeFileName(name) {
  const base = path.basename(cleanString(name, 120) || 'file');
  return base.replace(/[^\w.\- ()]/g, '_') || 'file';
}

function cleanDetails(d) {
  if (!d || typeof d !== 'object') return { kind: '' };
  const kind = DETAIL_KINDS.includes(d.kind) ? d.kind : '';
  const out = { kind };
  if (!kind) return out;
  for (const [k, spec] of Object.entries(DETAIL_FIELDS[kind])) {
    const v = spec === 'date' ? cleanDate(d[k]) : cleanString(d[k], spec);
    if (v) out[k] = v;
  }
  return out;
}

function emptyData() {
  return {
    version: DATA_VERSION,
    settings: {
      currency: 'GBP',
      reminderDays: 30,
      phoneLinkEnabled: false,
      phoneToken: '',
      phonePort: 47820,
      autoBackup: { enabled: false, folder: '', every: 'weekly', keep: 5, last: '', lastError: '' },
      autoSort: { on: false, byYear: false }, // sort new Documents and Data into folders by what's in them (src/autosort.js)
      depreciation: {} // category -> percent lost per year
    },
    policies: [],
    trips: [], // packing lists: [{ id, name, startDate, endDate, items: [{ assetId, packed, back }], extras: [{ id, text, packed, back }] }]
    people: [], // household members items can belong to ("who owns it")
    places: {}, // photos and videos of a room or place: { 'Home / Lounge': { id, files: [{ id, file, name, kind, addedAt }] } }
    bin: [], // deleted items, kept for BIN_DAYS: [{ asset, deletedAt }]
    library: [], // Documents and Data entries (see _normaliseLibrary)
    libBin: [], // deleted Documents and Data entries, kept for BIN_DAYS: [{ entry, deletedAt }]
    caseList: [], // cases: [{ name, createdAt, aim, notes, plan }] (a case can exist before anything is in it)
    appointments: [], // your own: [{ id, date, time, endTime, title, where, notes, caseName, remind }]
    awards: [], // benefits, pensions and compensation: see saveAward and src/awards.js
    projects: [], // projects: [{ id, name, kind, aim, status, assetIds, docIds, plan }] (plan: src/plan.js)
    contacts: [], // organisations you deal with: [{ id, name, aliases, address, phone, phone2, email, website, myRef, person, hours, notes }]
    libFolderList: [], // folders made in Folders before anything is in them: [{ kind: 'document'|'data', path: 'Tax / 2026' }]
    categories: DEFAULT_CATEGORIES.slice(),
    locations: DEFAULT_LOCATIONS.slice(),
    assets: []
  };
}

/** "Tax/ 2026 " → "Tax / 2026" (folders inside folders are joined with " / "). */
function libFolderPath(p) { return cleanString(String(p || '').split('/').map(x => x.trim()).filter(Boolean).join(' / '), 120); }

class Store {
  constructor(dir) {
    this.dir = dir;
    this.file = path.join(dir, 'opensafe-data.json');     // used when not encrypted
    this.binFile = path.join(dir, 'opensafe-data.bin');   // used when encrypted
    this.securityFile = path.join(dir, 'security.json');  // salts + wrapped keys (no secrets)
    this.attachDir = path.join(dir, 'attachments');
    this.backupDir = path.join(dir, 'backups');
    this.data = null;
    this.keys = null;   // { 0: masterKey, 1: vaultKey } while unlocked
    this.vault = null;  // { assets: [], fileMeta: {} } while the vault is unlocked
  }

  // ---------- low-level file IO (encrypts when protection is on) ----------
  isEncrypted() { return fs.existsSync(this.securityFile); }
  isLocked() { return this.isEncrypted() && !(this.keys && this.keys[sec.KEY_MASTER]); }
  _security() { return JSON.parse(fs.readFileSync(this.securityFile, 'utf8')); }
  _writeSecurity(obj) { this._atomicWrite(this.securityFile, Buffer.from(JSON.stringify(obj, null, 2))); }

  _atomicWrite(p, buf) {
    const tmp = p + '.tmp';
    fs.writeFileSync(tmp, buf);
    fs.renameSync(tmp, p);
  }
  _seal(buf, keyId = sec.KEY_MASTER) {
    if (!this.keys || !this.keys[sec.KEY_MASTER]) return buf;
    const key = this.keys[keyId];
    if (!key) { const e = new Error('The vault is locked.'); e.code = 'VAULT_LOCKED'; throw e; }
    return sec.seal(key, keyId, buf);
  }
  _open(buf) { return sec.open(this.keys, buf); }
  readFileData(p) { return this._open(fs.readFileSync(p)); }

  load() {
    if (this.isLocked()) { const e = new Error('OpenSafe is locked.'); e.code = 'LOCKED'; throw e; }
    fs.mkdirSync(this.attachDir, { recursive: true });
    fs.mkdirSync(this.backupDir, { recursive: true });
    const enc = this.isEncrypted();
    const src = enc && fs.existsSync(this.binFile) ? this.binFile : (fs.existsSync(this.file) ? this.file : null);
    if (src) {
      let parsed;
      try {
        parsed = JSON.parse(this._open(fs.readFileSync(src)).toString('utf8'));
      } catch (e) {
        if (e.code === 'LOCKED') throw e;
        // Keep the damaged file so nothing is lost, then start from the newest backup.
        fs.copyFileSync(src, src + '.corrupt-' + Date.now());
        parsed = this._newestBackup() || emptyData();
      }
      this.data = this._migrate(parsed);
      if (enc && src === this.file) this.save(); // finish an interrupted "turn on protection"
    } else {
      this.data = emptyData();
      this.data.mailFolders268 = true; this.data.mailSeen271 = true; // a new OpenSafe has nothing older to change
      this.save();
    }
    this.vault = null;
    return this.data;
  }

  _newestBackup() {
    try {
      const files = fs.readdirSync(this.backupDir).filter(f => /^opensafe-\d{4}-\d{2}-\d{2}\.(json|bin)$/.test(f)).sort();
      for (let i = files.length - 1; i >= 0; i--) {
        try { return JSON.parse(this._open(fs.readFileSync(path.join(this.backupDir, files[i]))).toString('utf8')); } catch (_) { /* try older */ }
      }
    } catch (_) { /* none */ }
    return null;
  }

  _migrate(d) {
    const base = emptyData();
    const out = Object.assign(base, d || {});
    out.settings = Object.assign(emptyData().settings, (d && d.settings) || {});
    if (!Array.isArray(out.categories) || !out.categories.length) out.categories = DEFAULT_CATEGORIES.slice();
    if (!Array.isArray(out.locations) || !out.locations.length) out.locations = DEFAULT_LOCATIONS.slice();
    out.assets = Array.isArray(out.assets) ? out.assets.map(a => this._normaliseAsset(a, a, true)) : [];
    if (out.vault && typeof out.vault !== 'object') delete out.vault;
    out.settings.autoBackup = Object.assign(emptyData().settings.autoBackup, (d && d.settings && d.settings.autoBackup) || {});
    out.settings.autoSort = Object.assign(emptyData().settings.autoSort, (d && d.settings && d.settings.autoSort) || {});
    out.trips = Array.isArray(out.trips) ? out.trips.filter(t => t && t.id) : [];
    out.people = Array.isArray(out.people) ? out.people.map(p => cleanString(p, 200)).filter(Boolean) : [];
    out.places = out.places && typeof out.places === 'object' && !Array.isArray(out.places) ? out.places : {};
    out.bin = Array.isArray(out.bin) ? out.bin.filter(b => b && b.asset && b.asset.id).map(b => ({ asset: this._normaliseAsset(b.asset, b.asset, true), deletedAt: b.deletedAt || nowIso() })) : [];
    out.policies = Array.isArray(out.policies) ? out.policies.map(p => this._normalisePolicy(p, p)) : [];
    out.library = Array.isArray(out.library) ? out.library.filter(e => e && e.id).map(e => Object.assign(this._normaliseLibrary(e, e), { updatedAt: e.updatedAt || nowIso() })) : [];
    if (!out.textDatesRead) { for (const e of out.library) if (!e.textDate) this._textDate(e); out.textDatesRead = true; } // once, for things read before 2.35
    if (!out.mailFolders268) { // 2.70: the folder "Emails" every email used to get is now no folder (Emails has its own folders)
      for (const e of out.library) if (e.kind === 'data' && e.folder === 'Emails' && (e.email || (e.files || []).some(f => /\.(eml|msg)$/i.test(f.name)))) e.folder = '';
      out.mailFolders268 = true;
    }
    if (!out.mailSeen271) { for (const e of out.library) if (e.kind === 'data') e.seen = true; out.mailSeen271 = true; } // 2.71: emails kept before count as read
    out.libBin = Array.isArray(out.libBin) ? out.libBin.filter(b => b && b.entry && b.entry.id) : [];
    out.libFolderList = Array.isArray(out.libFolderList) ? out.libFolderList.filter(f => f && LIBRARY_KINDS.includes(f.kind)).map(f => ({ kind: f.kind, path: libFolderPath(f.path) })).filter(f => f.path) : [];
    out.caseList = Array.isArray(out.caseList) ? out.caseList.filter(c => c && c.name) : [];
    for (const c of out.caseList) if (c.plan) c.plan = require('./plan').normPlan(c.plan, c.name);
    out.savedSearches = Array.isArray(out.savedSearches) ? out.savedSearches.filter(x => x && x.id && x.name) : [];
    out.pins = Array.isArray(out.pins) ? out.pins.filter(x => x && x.type && x.id) : [];
    out.appointments = Array.isArray(out.appointments) ? out.appointments.filter(a => a && a.id && a.date) : [];
    out.awards = Array.isArray(out.awards) ? out.awards.filter(a => a && a.id && a.name) : [];
    out.projects = Array.isArray(out.projects) ? out.projects.filter(p => p && p.id && p.name).map(p => this._normaliseProject(p, p)) : [];
    out.contacts = Array.isArray(out.contacts) ? out.contacts.filter(c => c && c.id && c.name) : [];
    out.docText = out.docText && typeof out.docText === 'object' && !Array.isArray(out.docText) ? out.docText : {};
    out.version = DATA_VERSION;
    return out;
  }

  save() {
    if (!this.data) throw new Error('OpenSafe is locked.');
    if (this.vault && this.keys && this.keys[sec.KEY_VAULT] && this.data.vault) {
      const vstr = this._vaultJson(this.vault);
      // only re-encrypt when the vault really changed, so an unchanged vault saves identically
      // (keeps two PCs from sending each other copies that differ only in their encryption)
      if (vstr !== this._vaultPlain || !this.data.vault.blob) {
        this.data.vault.blob = sec.seal(this.keys[sec.KEY_VAULT], sec.KEY_VAULT, Buffer.from(vstr)).toString('base64');
        this._vaultPlain = vstr;
      }
    }
    const json = Buffer.from(JSON.stringify(this.data, null, 2));
    if (this.isEncrypted()) {
      this._atomicWrite(this.binFile, this._seal(json));
      if (fs.existsSync(this.file)) fs.unlinkSync(this.file);
    } else {
      this._atomicWrite(this.file, json);
    }
    this._dailyBackup(json);
    if (typeof this.onSave === 'function') { try { this.onSave(); } catch (_) { /* never block saving */ } }
  }
  /** A working file kept beside the data on this PC only (not synced or backed up), encrypted when OpenSafe is. */
  sideRead(name) {
    const p = path.join(this.dir, name);
    try { const buf = fs.readFileSync(p); if (this.isEncrypted() && !sec.isSealed(buf)) { fs.rmSync(p, { force: true }); return null; } return JSON.parse((sec.isSealed(buf) ? this._open(buf) : buf).toString('utf8')); } catch (_) { return null; }
  }
  sideWrite(name, obj) { if (this.isLocked()) return; this._atomicWrite(path.join(this.dir, name), this._seal(Buffer.from(JSON.stringify(obj)))); }
  sideDelete(name) { fs.rmSync(path.join(this.dir, name), { force: true }); }
  /** Papers the meaning search may use: not the vault's. */
  meaningEntries() { return (this.data.library || []).slice(); }
  _vaultJson(v) { return JSON.stringify({ assets: v.assets, fileMeta: v.fileMeta, bin: v.bin || [], library: v.library || [], libBin: v.libBin || [], docText: v.docText || {} }); }

  _dailyBackup(json) {
    const day = new Date().toISOString().slice(0, 10);
    const enc = this.isEncrypted();
    const target = path.join(this.backupDir, `opensafe-${day}.${enc ? 'bin' : 'json'}`);
    fs.writeFileSync(target, enc ? this._seal(json) : json);
    const other = path.join(this.backupDir, `opensafe-${day}.${enc ? 'json' : 'bin'}`);
    if (fs.existsSync(other)) fs.unlinkSync(other);
    const files = fs.readdirSync(this.backupDir).filter(f => /^opensafe-\d{4}-\d{2}-\d{2}\.(json|bin)$/.test(f)).sort();
    while (files.length > 30) fs.unlinkSync(path.join(this.backupDir, files.shift()));
  }

  // ---------- assets ----------
  _normaliseAsset(input, existing, keepUpdated) {
    const a = {
      id: (existing && existing.id) || uid(),
      createdAt: (existing && existing.createdAt) || nowIso(),
      updatedAt: (keepUpdated && existing && existing.updatedAt) || nowIso(),
      photos: (existing && Array.isArray(existing.photos)) ? existing.photos : [],
      documents: (existing && Array.isArray(existing.documents)) ? existing.documents : [],
      service: (existing && Array.isArray(existing.service)) ? existing.service : [],
      jobs: (existing && Array.isArray(existing.jobs)) ? existing.jobs : [],         // jobs that come round again (every year, every 3,000 miles)
      fuel: (existing && Array.isArray(existing.fuel)) ? existing.fuel : [],         // fill-ups, for a vehicle
      readings: (existing && Array.isArray(existing.readings)) ? existing.readings : [], // meter readings
      spares: (existing && Array.isArray(existing.spares)) ? existing.spares : [],   // spare parts kept for it
      valueHistory: (existing && Array.isArray(existing.valueHistory)) ? existing.valueHistory.filter(v => v && cleanDate(v.date) && Number.isFinite(v.value)).slice(-500) : [],
      source: (existing && existing.source) || cleanString(input.source, 20) || 'pc'
    };
    for (const f of STRING_FIELDS) {
      const v = input[f] !== undefined ? input[f] : existing && existing[f];
      a[f] = DATE_FIELDS.has(f) ? cleanDate(v) : f === 'location' ? cleanLocation(v) : f === 'webLink' ? cleanUrl(v) : cleanString(v, f === 'notes' ? MAX_STRING : 200);
    }
    for (const f of MONEY_FIELDS) {
      const v = input[f] !== undefined ? input[f] : existing && existing[f];
      a[f] = cleanMoney(v);
    }
    // Bought abroad: the price in the other currency, and the rate used for the £ price (pounds per unit, date of the rate).
    a.foreignCurrency = /^[A-Z]{3}$/.test(String(a.foreignCurrency).toUpperCase()) && String(a.foreignCurrency).toUpperCase() !== 'GBP' ? String(a.foreignCurrency).toUpperCase() : '';
    const rate = Number(input.fxRate !== undefined ? input.fxRate : existing && existing.fxRate);
    a.fxRate = a.foreignCurrency && Number.isFinite(rate) && rate > 0 && rate < 1e6 ? Math.round(rate * 1e6) / 1e6 : null;
    if (!a.foreignCurrency) { a.foreignPrice = null; a.fxRate = null; a.fxDate = ''; }
    a.tags = cleanTags(input.tags !== undefined ? input.tags : existing && existing.tags);
    a.grab = input.grab !== undefined ? input.grab === true || input.grab === 'on' || input.grab === 'true' : !!(existing && existing.grab); // on the grab list (save first in a fire or flood)
    a.details = cleanDetails(input.details !== undefined ? input.details : existing && existing.details);
    if (!a.name) a.name = 'Untitled item';
    if (!STATUSES.includes(a.status)) a.status = 'Owned';
    if (a.condition && !CONDITIONS.includes(a.condition)) a.condition = '';
    return a;
  }

  /** Items you can currently see: normal items, plus vault items while the vault is unlocked. */
  allAssets() { return this.vault ? this.data.assets.concat(this.vault.assets) : this.data.assets; }
  isVaultAsset(asset) { return !!(this.vault && this.vault.assets.includes(asset)); }
  getAsset(id) { return this.allAssets().find(a => a.id === id) || null; }

  saveAsset(input) {
    if (!input || typeof input !== 'object') throw new Error('Invalid item');
    const existing = input.id ? this.getAsset(input.id) : null;
    if (input.id && !existing) throw new Error('Item not found');
    const asset = this._normaliseAsset(input, existing);
    this._checkPartOf(asset);
    if (asset.currentValue !== null && (!existing || existing.currentValue !== asset.currentValue)) {
      asset.valueHistory = asset.valueHistory.concat({ id: uid(), date: today(), value: asset.currentValue, note: existing ? 'Value changed' : 'First value' });
    }
    if (existing) Object.assign(existing, asset);
    else this.data.assets.push(asset);
    this._learnLists(asset);
    this.save();
    return existing || asset;
  }

  /**
   * Change several items at once (from the selection bar). Only these fields can be set:
   * location, category, status (with lending or sale details), policyId. Saves once.
   */
  bulkUpdate(ids, changes) {
    if (!Array.isArray(ids) || !ids.length) throw new Error('Choose at least one item.');
    const c = changes && typeof changes === 'object' ? changes : {};
    const set = {};
    if (typeof c.location === 'string' && cleanLocation(c.location)) set.location = cleanLocation(c.location);
    if (typeof c.category === 'string' && c.category.trim()) set.category = cleanString(c.category, 200);
    if (typeof c.status === 'string' && c.status) {
      if (!STATUSES.includes(c.status)) throw new Error('Unknown status.');
      set.status = c.status;
      if (c.status === 'Lent out') {
        set.lentTo = cleanString(c.lentTo, 200);
        if (!set.lentTo) throw new Error('Enter who the items are lent to.');
        set.lentContact = cleanString(c.lentContact, 200);
        set.lentDate = cleanDate(c.lentDate);
        set.dueBack = cleanDate(c.dueBack);
      } else if (c.status === 'Sold') {
        set.soldDate = cleanDate(c.soldDate);
        set.soldTo = cleanString(c.soldTo, 200);
      }
      if (c.status === 'Borrowed') {
        set.borrowedFrom = cleanString(c.borrowedFrom, 200);
        if (!set.borrowedFrom) throw new Error('Enter who the items belong to.');
        set.borrowedContact = cleanString(c.borrowedContact, 200);
        set.returnBy = cleanDate(c.returnBy);
      }
      if (c.status !== 'Lent out') Object.assign(set, { lentTo: '', lentContact: '', lentDate: '', dueBack: '' });
    }
    if (c.grab === 'add' || c.grab === 'remove') set.grab = c.grab === 'add';
    if (typeof c.owner === 'string' && c.owner.trim()) set.owner = c.owner.trim() === '-' ? '' : cleanString(c.owner, 200);
    if (typeof c.policyId === 'string') {
      if (c.policyId && !(this.data.policies || []).some(p => p.id === c.policyId)) throw new Error('That policy no longer exists.');
      set.policyId = c.policyId;
    }
    if (!Object.keys(set).length) throw new Error('Choose what to change.');
    if (set.owner) this._learnPerson(set.owner);
    let n = 0;
    for (const id of ids.slice(0, 10000)) {
      const a = this.getAsset(String(id));
      if (!a) continue;
      Object.assign(a, set);
      a.updatedAt = nowIso();
      this._learnLists(a);
      n++;
    }
    this.save();
    return n;
  }

  _learnPerson(name) {
    if (!Array.isArray(this.data.people)) this.data.people = [];
    if (name && !this.data.people.some(p => p.toLowerCase() === name.toLowerCase())) this.data.people.push(name);
  }

  _learnLists(a) {
    if (a.owner) this._learnPerson(a.owner);
    if (a.category && !this.data.categories.includes(a.category)) this.data.categories.push(a.category);
    if (a.location && !this.data.locations.includes(a.location)) this.data.locations.push(a.location);
  }

  /** Move an item to the deleted items bin. Its photos and documents stay until it's deleted for good. */
  deleteAsset(id) {
    const inVault = !!(this.vault && this.vault.assets.some(a => a.id === id));
    const list = inVault ? this.vault.assets : this.data.assets;
    const i = list.findIndex(a => a.id === id);
    if (i < 0) return false;
    const [gone] = list.splice(i, 1);
    for (const a of this.allAssets()) if (a.partOf === id) a.partOf = '';
    for (const t of this.data.trips || []) t.items = t.items.filter(i => i.assetId !== id);
    const bin = inVault ? (this.vault.bin = this.vault.bin || []) : this.data.bin;
    bin.push({ asset: gone, deletedAt: nowIso() });
    this.save();
    return true;
  }
  _binEntries() { return [...this.data.bin.map(b => ({ b, list: this.data.bin, inVault: false })), ...(this.vault ? (this.vault.bin || []).map(b => ({ b, list: this.vault.bin, inVault: true })) : [])]; }
  inBin(id) { return this._binEntries().some(e => e.b.asset.id === id); }
  binView() {
    const day = 86400000;
    return this._binEntries().map(({ b, inVault }) => ({
      id: b.asset.id, name: b.asset.name, category: b.asset.category, location: b.asset.location, deletedAt: b.deletedAt, inVault,
      photos: b.asset.photos.length, documents: b.asset.documents.length,
      daysLeft: Math.max(0, BIN_DAYS - Math.floor((Date.now() - Date.parse(b.deletedAt)) / day))
    })).sort((x, y) => y.deletedAt.localeCompare(x.deletedAt));
  }
  restoreAsset(id) {
    const e = this._binEntries().find(x => x.b.asset.id === id);
    if (!e) throw new Error('That item isn\'t in the deleted items bin.');
    if (this.getAsset(id)) throw new Error('An item with the same id is already in OpenSafe.');
    e.list.splice(e.list.indexOf(e.b), 1);
    const a = e.b.asset;
    if (a.partOf && !this.getAsset(a.partOf)) a.partOf = '';
    a.updatedAt = nowIso();
    (e.inVault ? this.vault.assets : this.data.assets).push(a);
    this._learnLists(a);
    this.save();
    return a;
  }
  /** Delete for good: the item and all its photos and documents. */
  purgeAsset(id, { save = true } = {}) {
    const e = this._binEntries().find(x => x.b.asset.id === id);
    if (!e) return false;
    e.list.splice(e.list.indexOf(e.b), 1);
    if (this.vault) for (const r of [...e.b.asset.photos, ...e.b.asset.documents]) delete this.vault.fileMeta[r.id];
    const dir = this._assetDir(id);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    if (save) this.save();
    return true;
  }
  emptyBin() { const ids = this._binEntries().map(e => e.b.asset.id); for (const id of ids) this.purgeAsset(id, { save: false }); this.save(); return ids.length; }
  /** Delete for good anything that has been in the bin longer than BIN_DAYS. */
  purgeOldBin(now = Date.now()) {
    const old = this._binEntries().filter(e => now - Date.parse(e.b.deletedAt) > BIN_DAYS * 86400000).map(e => e.b.asset.id);
    for (const id of old) this.purgeAsset(id, { save: false });
    const oldLib = this._libBinEntries().filter(e => now - Date.parse(e.b.deletedAt) > BIN_DAYS * 86400000).map(e => e.b.entry.id);
    for (const id of oldLib) this.purgeLibraryEntry(id, { save: false });
    if (old.length || oldLib.length) this.save();
    return old.length + oldLib.length;
  }


  // ---------- photos and videos of a room or place (e.g. an insurance walk-through) ----------
  placeFiles(place) { const e = this.data.places[cleanLocation(place)]; return e ? e.files : []; }
  addPlaceFile(place, originalName, buffer) {
    const p = cleanLocation(place);
    if (!p) throw new Error('Choose a place first.');
    const ext = path.extname(originalName || '').toLowerCase();
    const kind = VIDEO_EXT.has(ext) ? 'video' : IMAGE_EXT.has(ext) ? 'photo' : null;
    if (!kind) throw new Error(`${originalName}: only photos (JPG, PNG, WebP, GIF) and videos (MP4, MOV, M4V, WebM, AVI, MKV, 3GP) can be added to a place.`);
    const entry = this.data.places[p] = this.data.places[p] || { id: uid(), files: [] };
    const id = uid(), file = id + ext;
    this._storeFile({ id: entry.id }, file, buffer);
    const rec = { id, file, name: safeFileName(originalName), kind, addedAt: nowIso() };
    entry.files.push(rec);
    this.save();
    return rec;
  }
  removePlaceFile(place, fileId) {
    const e = this.data.places[cleanLocation(place)];
    const i = e ? e.files.findIndex(f => f.id === fileId) : -1;
    if (i < 0) throw new Error('File not found');
    const [f] = e.files.splice(i, 1);
    try { fs.unlinkSync(this.attachmentPath(e.id, f.file)); } catch (_) { /* already gone */ }
    this.save();
    return true;
  }

  // ---------- Documents and Data: files kept for their own sake, not tied to an item ----------
  // Documents: scanned letters and papers. Data: saved emails, PDFs, Word files, photos and so on.
  // Files live in attachments/<entry id>/, encrypted like item files; whole entries can go in the vault.
  _normaliseLibrary(input, existing) {
    const get = (k) => input[k] !== undefined ? input[k] : existing && existing[k];
    const e = {
      id: (existing && existing.id) || uid(),
      kind: LIBRARY_KINDS.includes(get('kind')) ? get('kind') : 'document',
      createdAt: (existing && existing.createdAt) || nowIso(),
      updatedAt: nowIso(),
      files: (existing && Array.isArray(existing.files)) ? existing.files : [],
      text: (existing && typeof existing.text === 'object' && existing.text) || {}, // fileId -> searchable text read from that file
      source: (existing && existing.source) || cleanString(input.source, 20) || 'pc',
      phoneId: (existing && existing.phoneId) || cleanString(input.phoneId, 80)
    };
    e.title = cleanString(get('title'), 200) || 'Untitled';
    e.docType = e.kind === 'document' ? (LIBRARY_DOC_TYPES.includes(get('docType')) ? get('docType') : 'Letter') : '';
    e.from = cleanString(get('from'), 200);
    e.docDate = cleanDate(get('docDate'));
    e.ref = cleanString(get('ref'), 120);
    e.actBy = cleanDate(get('actBy'));       // reply or act by (shows in Reminders)
    e.actDone = get('actDone') === true || get('actDone') === 'on' || get('actDone') === 'true';
    e.expires = cleanDate(get('expires'));   // the date it runs out: passport, licence, MOT certificate, policy (shows in Reminders)
    e.renewed = !!e.expires && (get('renewed') === true || get('renewed') === 'on' || get('renewed') === 'true');
    e.folder = cleanString(get('folder'), 120);
    e.caseName = cleanString(get('caseName'), 120); // a case groups letters about one matter (shown as a timeline)
    const yes = (v) => v === true || v === 'on' || v === 'true';
    e.sent = yes(get('sent'));                         // sent by me (then "from" is who it went to)
    e.expectBy = e.sent ? cleanDate(get('expectBy')) : ''; // a reply is expected by
    e.replyDone = e.sent && yes(get('replyDone'));
    e.notes = cleanString(get('notes'), MAX_STRING);
    // a phone call: kept like a letter (from = who with, docDate = the day, ref = their call reference, notes = what was said)
    const call = get('call');
    if (e.docType === 'Phone call') {
      const c = call && typeof call === 'object' ? call : {};
      e.call = { direction: c.direction === 'in' ? 'in' : 'out', time: /^([01]\d|2[0-3]):[0-5]\d$/.test(c.time || '') ? c.time : '', person: cleanString(c.person, 120),
        minutes: Number.isFinite(Number(c.minutes)) && Number(c.minutes) > 0 ? Math.min(600, Math.round(Number(c.minutes))) : null, promise: cleanString(c.promise, 1000), phone: cleanString(c.phone, 40) };
    }
    // proof of posting, for something you sent
    const post = get('posting');
    if (e.sent && post && typeof post === 'object') {
      const m = POST_METHODS.includes(post.method) ? post.method : '';
      e.posting = { method: m, tracking: cleanString(post.tracking, 40).toUpperCase().replace(/\s+/g, ''), postedOn: cleanDate(post.postedOn), deliveredOn: cleanDate(post.deliveredOn), signedBy: cleanString(post.signedBy, 80) };
      if (!m && !e.posting.tracking && !e.posting.postedOn && !e.posting.deliveredOn) delete e.posting;
    }
    const fl = get('flag'); // Emails: flagged to deal with, or done
    e.flag = fl === 'flag' || fl === 'done' ? fl : '';
    e.seen = get('seen') === true; // Emails: opened (read) or not yet, like Outlook's bold unread emails
    const em = get('email'); // a saved email's details (see mailmeta.js), for the Emails page
    if (em && typeof em === 'object') {
      const at = cleanString(em.at, 40);
      e.email = { subject: cleanString(em.subject, 200), addr: cleanString(em.addr, 200).toLowerCase(), to: cleanString(em.to, 300), at: !isNaN(Date.parse(at)) ? at : '', atts: Math.max(0, Math.min(999, Math.round(Number(em.atts) || 0))),
        names: (Array.isArray(em.names) ? em.names : []).map(n => cleanString(n, 120)).filter(Boolean).slice(0, 20), snippet: cleanString(em.snippet, 240), msgId: cleanString(em.msgId, 200), inReplyTo: cleanString(em.inReplyTo, 200) };
    }
    e.tags = cleanTags(get('tags'));
    e.assetIds = (Array.isArray(get('assetIds')) ? get('assetIds') : []).map(x => cleanString(x, 80)).filter(Boolean).slice(0, 200);
    if (existing && LIBRARY_DOC_TYPES.includes(existing.prevDocType)) e.prevDocType = existing.prevDocType;
    if (existing && existing.suggestDone) e.suggestDone = true;
    if (existing && existing.sugMoreDone) e.sugMoreDone = true;
    if (existing && Array.isArray(existing.points)) e.points = existing.points.slice(0, 20);
    if (existing && existing.pointsV) e.pointsV = existing.pointsV;
    if (existing && Array.isArray(existing.pointsHidden)) e.pointsHidden = existing.pointsHidden.slice(0, 200).map(String);
    if (existing && ['on', 'off'].includes(existing.pointsMode)) e.pointsMode = existing.pointsMode; // key points: always read, or never (set on the letter's page)
    if (existing && (e.sent !== existing.sent || e.docDate !== existing.docDate || e.from !== existing.from)) e.pointsV = 0; // sent, or the date changed: look again
    if (existing && existing.sortChecked) e.sortChecked = true;
    if (existing && /^\d{4}-\d{2}-\d{2}$/.test(existing.textDate || '')) e.textDate = existing.textDate; // the date read from its words // looked at once by the folder sorter; never sorted again on its own
    if (existing && existing.autoSorted && existing.autoSorted.folder === e.folder) e.autoSorted = existing.autoSorted; // put there by the sorter (it can be undone)
    if (existing && e.folder && e.folder !== existing.folder && e.from) this._learnSort(e); // you filed it: the next from the same sender goes there too
    if (get('onPhone') === true) e.onPhone = true; // a copy goes in the inventory file for the phone
    e.marks = (Array.isArray(get('marks')) ? get('marks') : []).map(cleanMark).filter(Boolean).slice(0, 500); // highlights and notes on PDF pages
    const stm = get('statement'); // a statement written in OpenSafe: its text, to change it later
    if (stm && typeof stm === 'object' && typeof stm.text === 'string') e.statement = { text: stm.text.slice(0, 200000) };
    const rep = get('reply'); // a letter written in OpenSafe: what's needed to change it later
    if (rep && typeof rep === 'object') {
      e.reply = {};
      for (const [k, n] of [['fromName', 120], ['fromAddress', 600], ['fromPhone', 60], ['fromEmail', 120], ['toName', 200], ['toAddress', 600], ['yourRef', 120], ['ourRef', 120], ['subject', 200], ['greeting', 120], ['body', 20000], ['replyTo', 80]]) e.reply[k] = String(rep[k] || '').slice(0, n);
      for (const k of ['date', 'theirDate']) e.reply[k] = cleanDate(rep[k]);
    }
    if (existing && existing.suggest && typeof existing.suggest === 'object') { // drop suggestions for details now filled in
      const sg = {}; for (const k of ['from', 'docDate', 'ref', 'caseName']) if (existing.suggest[k] && !e[k]) sg[k] = String(existing.suggest[k]).slice(0, 200);
      if (existing.suggest.assetId && !e.assetIds.length) { sg.assetId = String(existing.suggest.assetId).slice(0, 80); sg.assetName = String(existing.suggest.assetName || '').slice(0, 200); sg.assetWhy = String(existing.suggest.assetWhy || '').slice(0, 200); }
      if (existing.suggest.expires && !e.expires) { sg.expires = cleanDate(existing.suggest.expires); sg.expWhy = String(existing.suggest.expWhy || '').slice(0, 300); }
      if (existing.suggest.actBy && !e.actBy && !e.sent) { sg.actBy = cleanDate(existing.suggest.actBy); sg.actWhy = String(existing.suggest.actWhy || '').slice(0, 600); if (existing.suggest.actWorking) sg.actWorking = true; }
      if (sg.caseName && existing.suggest.caseWhy) sg.caseWhy = String(existing.suggest.caseWhy).slice(0, 200);
      if (Object.keys(sg).length) e.suggest = sg;
    }
    // the Inbox: new letters from someone else wait there until you've dealt with them; prep is what the secretary made of it
    if (existing) { if (existing.inbox) e.inbox = existing.inbox; if (existing.prep && typeof existing.prep === 'object') e.prep = existing.prep; if (existing.prepWant) e.prepWant = true; if (existing.rulesNew) e.rulesNew = true; }
    else if (e.kind === 'document' && !e.sent && !e.call && !e.statement && !e.reply && e.docType !== 'Bank statement' && !input.noInbox) e.inbox = 'new';
    if (input.inbox === '' || e.sent || e.call) delete e.inbox;
    return e;
  }
  _libLists() { return { normal: this.data.library, vault: this.vault ? (this.vault.library = this.vault.library || []) : null }; }
  _libAll() { const { normal, vault } = this._libLists(); return [...normal, ...(vault || [])]; }
  _libFind(id) {
    const { normal, vault } = this._libLists();
    let e = normal.find(x => x.id === id);
    if (e) return { e, list: normal, inVault: false };
    e = vault && vault.find(x => x.id === id);
    if (e) return { e, list: vault, inVault: true };
    const err = new Error(this.data.vault && !this.vault ? 'Not found. If it\'s in the vault, unlock the vault first.' : 'Not found');
    err.code = this.data.vault && !this.vault ? 'VAULT_LOCKED' : 'NOT_FOUND';
    throw err;
  }
  /** Entries for the window (no full text, which can be long): kind 'document' or 'data'. */
  libraryView(kind) {
    const { normal, vault } = this._libLists();
    const map = (e, inVault) => Object.assign({}, e, { text: undefined, hasText: Object.values(e.text || {}).some(t => t && t.length > 20), inVault,
      textPending: e.files.filter(f => !(f.id in (e.text || {}))).length });
    return [...normal.map(e => map(e, false)), ...(vault || []).map(e => map(e, true))].filter(e => !kind || e.kind === kind);
  }
  /** Search titles, senders, references, notes, tags, file names and the text inside the files. */
  librarySearch(kind, q) {
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
    const out = [];
    for (const e of this.libraryView(kind)) {
      const full = this._libFind(e.id).e;
      const meta = [e.title, e.docType, e.from, e.ref, e.folder, e.caseName, e.notes, ...(e.marks || []).map(m => m.note + ' ' + m.text), e.tags.join(' '), ...e.files.map(f => f.name)].join(' ').toLowerCase();
      const body = Object.values(full.text || {}).join('\n');
      const low = body.toLowerCase();
      if (!words.every(w => meta.includes(w) || low.includes(w))) continue;
      let snippet = '';
      const w = words.find(x => !meta.includes(x) && low.includes(x)) || words.find(x => low.includes(x));
      if (w) { const i = low.indexOf(w); snippet = body.slice(Math.max(0, i - 60), i + w.length + 80).replace(/\s+/g, ' ').trim(); }
      out.push({ id: e.id, snippet });
    }
    return out;
  }
  getLibraryEntry(id) { const { e, inVault } = this._libFind(id); return Object.assign({}, e, { text: undefined, inVault, textByFile: Object.fromEntries(Object.entries(e.text || {}).map(([k, v]) => [k, (v || '').length])) }); }
  libraryText(id, fileId) { const { e } = this._libFind(id); return (e.text || {})[fileId] || ''; }
  saveLibraryEntry(input) {
    if (input.id) {
      const { e, list } = this._libFind(input.id);
      const next = this._normaliseLibrary(Object.assign({}, input, { kind: e.kind }), e);
      if (next.pointsV === 0) this._keyPoints(next); // marked sent, or its date changed
      list[list.indexOf(e)] = next;
      this.save();
      return next;
    }
    const e = this._normaliseLibrary(input, null);
    this.data.library.push(e);
    this.save();
    return e;
  }
  addLibraryFile(id, originalName, buffer, { save = true } = {}) {
    const { e, inVault } = this._libFind(id);
    const ext = path.extname(originalName || '').toLowerCase();
    if (BLOCKED_EXT.has(ext)) throw new Error(`${originalName}: programs and scripts (${ext}) can't be stored, as opening one could run it.`);
    if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error(`${originalName}: the file is empty.`);
    const fid = uid(), file = fid + (ext && ext.length <= 10 ? ext : '');
    this._storeFile({ id: e.id }, file, buffer, inVault);
    const rec = { id: fid, file, name: safeFileName(originalName || file), size: buffer.length, addedAt: nowIso(), sha: crypto.createHash('sha256').update(buffer).digest('hex') };
    e.files.push(rec);
    e.updatedAt = nowIso();
    if (save) this.save();
    return rec;
  }
  readLibraryFile(id, fileId) {
    const { e } = this._libFind(id);
    const f = e.files.find(x => x.id === fileId);
    if (!f) throw new Error('File not found');
    return { name: f.name, buffer: this.readAttachment(e.id, f.file) };
  }
  removeLibraryFile(id, fileId) {
    const { e } = this._libFind(id);
    const i = e.files.findIndex(x => x.id === fileId);
    if (i < 0) throw new Error('File not found');
    const [f] = e.files.splice(i, 1);
    delete e.text[fileId];
    if (e.marks) e.marks = e.marks.filter(m => m.fileId !== fileId);
    try { fs.unlinkSync(this.attachmentPath(e.id, f.file)); } catch (_) { /* already gone */ }
    e.updatedAt = nowIso();
    this.save();
    return true;
  }
  /** Mark emails read or unread (no other change, and nothing else is told: it happens every time one is opened). */
  setLibrarySeen(ids, seen) {
    let n = 0;
    for (const id of (Array.isArray(ids) ? ids : []).slice(0, 5000)) { let f; try { f = this._libFind(String(id)); } catch (_) { continue; } if (f.e.seen !== !!seen) { f.e.seen = !!seen; n++; } }
    if (n) this.save();
    return n;
  }
  /** Store a saved email's details (from mailmeta.read), read after it was added. */
  setLibraryEmail(id, email, fill) {
    let found;
    try { found = this._libFind(id); } catch (_) { return false; }
    const n = this._normaliseLibrary({ email: email || {} }, found.e);
    found.e.email = n.email;
    // who it's from and its date, if they were never filled in (nothing you typed is changed)
    if (fill && !found.e.from && fill.from) found.e.from = cleanString(fill.from, 200);
    if (fill && !found.e.docDate && fill.docDate) found.e.docDate = cleanDate(fill.docDate);
    this.save();
    return true;
  }
  /** Store the text read from one file (empty string = no text found). */
  setLibraryText(id, fileId, text) {
    let found;
    try { found = this._libFind(id); } catch (_) { return false; } // deleted or vault locked meanwhile
    if (!found.e.files.some(f => f.id === fileId)) return false;
    found.e.text[fileId] = String(text || '').replace(/\u0000/g, '').slice(0, 300000);
    this._suggestDetails(found.e);
    this._textDate(found.e);
    this._keyPoints(found.e);
    if (found.e.files.every(f => typeof found.e.text[f.id] === 'string')) {
      this._autoSortOne(found.e); // all its files read
      if (found.e.rulesNew) { delete found.e.rulesNew; this.applyMailRules([found.e.id]); } // rules about words in the email
    }
    this.save();
    return true;
  }

  // ---------- sorting Documents and Data into folders by what's in them ----------
  _sortCtx(kind) {
    const all = this._libAll();
    const folders = [...new Set([...all.filter(e => e.kind === kind && e.folder).map(e => e.folder), ...(this.data.libFolderList || []).filter(f => f.kind === kind).map(f => f.path)])];
    // a parent folder counts too: "Vehicles / Harley" means there's a "Vehicles"
    for (const f of folders.slice()) { const parts = f.split(' / '); for (let i = 1; i < parts.length; i++) { const p = parts.slice(0, i).join(' / '); if (!folders.includes(p)) folders.push(p); } }
    const st = this.data.settings.autoSort || {};
    return { folders, rules: this.data.sortRules || [], byYear: !!st.byYear };
  }
  /** Remember where you file a sender's things (up to 500 senders). */
  _learnSort(e) {
    const from = require('./autosort').norm(e.from);
    if (!from || !e.folder) return;
    const rules = this.data.sortRules = (this.data.sortRules || []).filter(r => !(r.kind === e.kind && r.from === from));
    // with "by year" on, the sender's folder is the one above the year
    const folder = this.data.settings.autoSort && this.data.settings.autoSort.byYear ? e.folder.replace(/ \/ \d{4}$/, '') : e.folder;
    rules.push({ kind: e.kind, from, folder, at: nowIso() });
    if (rules.length > 500) rules.splice(0, rules.length - 500);
  }
  /** With automatic sorting on: file a new entry with no folder, once, if the sorter is sure. */
  _autoSortOne(e) {
    const st = this.data.settings.autoSort || {};
    if (!st.on || e.folder || e.sortChecked) return;
    e.sortChecked = true;
    const r = require('./autosort').classify(e, this._sortCtx(e.kind));
    if (!r || !r.sure) return;
    e.folder = r.folder.slice(0, 120);
    e.autoSorted = { folder: e.folder, why: r.why.slice(0, 200), at: nowIso() };
  }
  /** Suggested folders for everything without one (both Documents and Data), for you to check before anything moves. */
  sortSuggestions() {
    const as = require('./autosort');
    const out = [];
    const ctx = { document: this._sortCtx('document'), data: this._sortCtx('data') };
    for (const e of this._libAll()) {
      if (e.folder) continue;
      const r = as.classify(e, ctx[e.kind]);
      if (r) out.push({ id: e.id, kind: e.kind, title: e.title, from: e.from || '', docDate: e.docDate || '', folder: r.folder, why: r.why, sure: r.sure });
    }
    return out.sort((a, b) => (b.sure - a.sure) || a.folder.localeCompare(b.folder) || a.title.localeCompare(b.title));
  }
  /** Put entries in the folders chosen in the review: [{ id, folder }]. */
  applySort(list) {
    let n = 0;
    for (const x of (Array.isArray(list) ? list : []).slice(0, 10000)) {
      let found; try { found = this._libFind(String(x.id)); } catch (_) { continue; }
      const folder = libFolderPath(x.folder);
      if (!folder) continue;
      found.e.folder = folder; found.e.sortChecked = true;
      found.e.autoSorted = { folder, why: cleanString(x.why, 200) || 'Sorted by you from the suggestions', at: nowIso(), reviewed: true };
      found.e.updatedAt = nowIso(); n++;
    }
    this.save();
    return n;
  }
  /** Take an entry back out of the folder the sorter put it in. */
  undoAutoSort(id) {
    const { e } = this._libFind(String(id));
    if (e.autoSorted && e.folder === e.autoSorted.folder) e.folder = '';
    delete e.autoSorted; e.sortChecked = true; e.updatedAt = nowIso();
    this.save();
    return true;
  }
  setAutoSort(patch) {
    const st = this.data.settings.autoSort = Object.assign({ on: false, byYear: false }, this.data.settings.autoSort || {});
    if (patch && patch.on !== undefined) st.on = !!patch.on;
    if (patch && patch.byYear !== undefined) st.byYear = !!patch.byYear;
    this.save();
    return st;
  }
  /** The date written on it, read from its words (documents and Data), used for timelines and sorting by date when no date has been entered. */
  _textDate(e) {
    const t = Object.values(e.text || {}).join('\n\n');
    const d = t.trim() ? require('./letterinfo').suggest(t).docDate : '';
    if (d) e.textDate = d; else delete e.textDate;
  }
  /** For a document missing its sender, date or reference, suggest them from its words (never overwrites). */
  _suggestDetails(e, today = todayIso(), byRef) {
    const LI = require('./letterinfo'), text = Object.values(e.text || {}).join('\n\n');
    const out = {};
    if (!e.suggestDone && e.kind === 'document') {
      const want = ['from', 'docDate', 'ref'].filter(k => !e[k]);
      if (want.length && text.trim()) { const sug = LI.suggest(text); for (const k of want) if (sug[k]) out[k] = sug[k]; }
    }
    if (!e.sugMoreDone) {
      // the date to reply or act by, read from the words: only for letters you received, and only if it's still to come
      if (e.kind === 'document' && !e.actBy && !e.sent && !e.call && text.trim()) {
        const base = e.docDate || out.docDate || e.textDate || '';
        const dl = LI.findDeadline(text, base);
        if (dl && dl.date >= today) { out.actBy = dl.date; out.actWhy = dl.why.slice(0, 600); if (dl.working) out.actWorking = true; }
      }
      // the date it runs out ("Date of expiry", "Valid until"…), for documents and files alike
      if (!e.expires && !e.sent && text.trim()) { const x = LI.findExpiry(text); if (x && x.date >= addDaysIso(today, -60)) { out.expires = x.date; out.expWhy = x.why; } }
      // a receipt, order or invoice for something you own, not linked to it yet
      if (!(e.assetIds || []).length && text.trim()) { const m = this._receiptItem(e, text); if (m) { out.assetId = m.id; out.assetName = m.name; out.assetWhy = m.why; } }
      // a case it seems to belong to: the same reference as letters already in a case
      if (e.kind === 'document' && !e.caseName) { const c = this._caseByRef(e, out.ref, text, byRef || this._caseRefs()); if (c) { out.caseName = c.name; out.caseWhy = c.why; } }
    }
    if (Object.keys(out).length) e.suggest = out; else delete e.suggest;
  }
  /** For a receipt, order confirmation or invoice: the item it's for (its serial number or barcode in the words, else all the words of its name). */
  _receiptItem(e, text) {
    const head = [e.title, e.folder, e.docType, (e.tags || []).join(' ')].join(' ');
    const RECEIPT = /\b(receipts?|invoices?|tax invoice|order (?:number|confirmation|summary|details)|your order|order no|proof of purchase|purchase|bought|sub-?total|total paid|amount paid|vat (?:no|reg|number)|qty|quantity)\b/i;
    if (!RECEIPT.test(head) && !RECEIPT.test(text.slice(0, 20000))) return null;
    const flat = text.toLowerCase(), squash = flat.replace(/[^a-z0-9]/g, '');
    const STOP = new Set(['the', 'and', 'for', 'with', 'set', 'kit', 'new', 'old', 'my', 'pro', 'plus', 'max', 'mini', 'black', 'white', 'grey', 'gray', 'silver', 'blue', 'red', 'green', 'small', 'large', 'big']);
    let best = null;
    for (const a of this.allAssets()) {
      if (GONE.includes(a.status)) continue;
      for (const k of ['serial', 'barcode']) { const v = String(a[k] || '').toLowerCase().replace(/[^a-z0-9]/g, ''); if (v.length >= 6 && squash.includes(v)) return { id: a.id, name: a.name, why: `its ${k === 'barcode' ? 'barcode' : 'serial number'} (${a[k]}) is in it` }; }
      const model = String(a.model || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      if (model.length >= 5 && /\d/.test(model) && /[a-z]/.test(model) && squash.includes(model)) { const sc = 1000 + model.length; if (!best || sc > best.score) best = { id: a.id, name: a.name, why: `its model (${a.model}) is in it`, score: sc }; else if (sc === best.score) best.tie = true; continue; }
      const words = String(a.name || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !STOP.has(w));
      if (words.length < 2 && !(words.length === 1 && words[0].length >= 6 && /\d/.test(words[0]))) continue; // one plain word (say "Drill") would match too much
      // whole words, except model-like ones ("dhp484" matches "DHP484Z")
      if (!words.every(w => new RegExp('\\b' + w + (/\d/.test(w) ? '' : '\\b')).test(flat))) continue;
      const score = words.join('').length;
      if (!best || score > best.score) best = { id: a.id, name: a.name, why: `it mentions ${words.join(', ')}`, score };
      else if (score === best.score) best.tie = true;
    }
    return best && !best.tie ? best : null;
  }
  /** Key points read from a letter you received (decisions, money, dates, what they want, your rights). Points you hid stay hidden. */
  _keyPoints(e) {
    const text = Object.values(e.text || {}).join('\n\n');
    if (e.kind !== 'document' || e.sent || e.call || !this._pointsWanted(e, text)) { delete e.points; e.pointsV = KEYPOINTS_V; return; }
    const pts = text.trim() ? require('./keypoints').keyPoints(text, e.docDate || e.textDate || '') : [];
    const hidden = new Set(e.pointsHidden || []);
    e.points = pts.map(p => Object.assign(p, { key: pointKey(p.text) }, hidden.has(pointKey(p.text)) ? { hidden: true } : {}));
    if (!e.points.length) delete e.points;
    e.pointsV = KEYPOINTS_V;
  }
  /** Key points are for letters and papers from someone else, not your own guides and notes:
   *  read when it says who it's from (and that isn't you), or its words look like a letter. "Always" or "never" on its page wins. */
  _pointsWanted(e, text) {
    if (e.pointsMode === 'on') return true;
    if (e.pointsMode === 'off') return false;
    const norm = (x) => String(x || '').toLowerCase().replace(/\b(mr|mrs|ms|miss|dr)\b\.?/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
    const me = norm((this.data.settings.letterFrom || {}).name), from = norm(e.from);
    if (from && !['me', 'myself', 'mine'].includes(from) && from !== me) return true;
    return /\bdear\s+(sir|madam|mr|mrs|ms|miss|dr|[a-z]+)/i.test(text) && /\byours\s+(sincerely|faithfully|truly)\b|\b(our|your)\s+ref(erence)?\b|\breference\s*(number|no)?\s*[:.]/i.test(text);
  }
  /** Key points on one document: '' (OpenSafe decides), 'on' (always read) or 'off' (never). */
  setPointsMode(id, mode) {
    const { e } = this._libFind(id);
    if (['on', 'off'].includes(mode)) e.pointsMode = mode; else delete e.pointsMode;
    this._keyPoints(e);
    e.updatedAt = nowIso(); this.save();
    return e;
  }
  /** Hide (or show again) a key point that's wrong or doesn't matter. */
  setPointHidden(id, key, hide) {
    const { e } = this._libFind(id);
    const set = new Set(e.pointsHidden || []); if (hide) set.add(String(key)); else set.delete(String(key));
    e.pointsHidden = [...set].slice(0, 200);
    for (const p of e.points || []) { if (p.key === key) { if (hide) p.hidden = true; else delete p.hidden; } }
    e.updatedAt = nowIso(); this.save();
    return e;
  }
  /** The case whose letters have the same reference as this one (its own, the one read from it, or one in its words). */
  _caseRefs() { // reference (letters and numbers only) → the cases whose letters have it
    const byRef = new Map(), norm = refNorm, ok = refOk;
    for (const x of this._libAll()) {
      if (!x.caseName || !x.ref) continue;
      const n = norm(x.ref); if (!ok(n)) continue;
      if (!byRef.has(n)) byRef.set(n, { names: new Map(), ref: x.ref });
      byRef.get(n).names.set(x.caseName.toLowerCase(), x.caseName);
    }
    return byRef;
  }
  _caseByRef(e, readRef, text, byRef = this._caseRefs()) {
    const norm = refNorm, ok = refOk;
    const one = (hit) => hit && hit.names.size === 1 ? [...hit.names.values()][0] : '';
    for (const r of [e.ref, readRef]) { const n = norm(r); if (ok(n) && one(byRef.get(n))) return { name: one(byRef.get(n)), why: `same reference (${byRef.get(n).ref}) as letters in it` }; }
    const flat = norm(text);
    if (flat.length > 20) {
      const hits = new Map();
      for (const [n, hit] of byRef) if (n.length >= 6 && flat.includes(n) && one(hit)) hits.set(one(hit).toLowerCase(), { name: one(hit), why: `its words mention ${hit.ref}, a reference on letters in it` });
      if (hits.size === 1) return [...hits.values()][0];
    }
    return null;
  }
  /** Look again at documents for a reply-by date and a case (for letters read before 2.40, and after a new case or reference). */
  refreshSuggestions(today = todayIso()) { let n = 0, at = 0; do { const r = this.refreshSuggestionsPart(today, at, 1e9); n += r.changed; at = r.next; } while (at >= 0); if (n) this.save(); return n; }
  /** Part of the look again: documents from..from+count (so a big library doesn't hold everything up). next = -1 when done. */
  refreshSuggestionsPart(today = todayIso(), from = 0, count = 40, byRef) {
    const all = this._libAll(); byRef = byRef || this._caseRefs();
    let n = 0;
    for (const e of all.slice(from, from + count)) {
      if (e.pointsV !== KEYPOINTS_V && e.kind === 'document') { this._keyPoints(e); n++; } // letters read before key points existed
      if (e.sugMoreDone) continue; const before = JSON.stringify(e.suggest || null); this._suggestDetails(e, today, byRef); if (JSON.stringify(e.suggest || null) !== before) n++; }
    return { changed: n, next: from + count < all.length ? from + count : -1 }; // saved by the caller when done
  }
  /** Use the suggested details (use = true), or dismiss them. */
  useSuggestion(id, use, keys) {
    const { e } = this._libFind(id);
    const pick = Array.isArray(keys) ? new Set(keys) : null; // null = all of them
    if (use && e.suggest) for (const [k, v] of Object.entries(e.suggest)) {
      if (k === 'assetId') { if ((!pick || pick.has('assetId')) && this.getAsset(v) && !e.assetIds.includes(v)) e.assetIds.push(v); continue; }
      if (['actWhy', 'actWorking', 'caseWhy', 'expWhy', 'assetName', 'assetWhy'].includes(k) || (pick && !pick.has(k)) || e[k]) continue;
      e[k] = k === 'docDate' || k === 'actBy' || k === 'expires' ? cleanDate(v) : cleanString(v, k === 'caseName' ? 120 : 200);
    }
    delete e.suggest; e.suggestDone = true; e.sugMoreDone = true; e.updatedAt = nowIso();
    this.save();
    return e;
  }
  /** Files whose text hasn't been read yet (for the background reader). Vault entries only while it's open. */
  libraryTextQueue() {
    const { normal, vault } = this._libLists();
    const out = [];
    for (const e of [...normal, ...(vault || [])]) for (const f of e.files) if (!(f.id in e.text)) out.push({ id: e.id, fileId: f.id, name: f.name });
    return out;
  }
  deleteLibraryEntry(id) {
    const { e, list, inVault } = this._libFind(id);
    list.splice(list.indexOf(e), 1);
    const bin = inVault ? (this.vault.libBin = this.vault.libBin || []) : this.data.libBin;
    bin.push({ entry: e, deletedAt: nowIso() });
    this.save();
    return true;
  }
  _libBinEntries() {
    return [...this.data.libBin.map(b => ({ b, list: this.data.libBin, inVault: false })),
      ...(this.vault ? (this.vault.libBin || []).map(b => ({ b, list: this.vault.libBin, inVault: true })) : [])];
  }
  libraryBinView(kind) { return this._libBinEntries().filter(x => !kind || x.b.entry.kind === kind).map(x => ({ id: x.b.entry.id, title: x.b.entry.title, kind: x.b.entry.kind, files: x.b.entry.files.length, deletedAt: x.b.deletedAt, inVault: x.inVault })); }
  restoreLibraryEntry(id) {
    const x = this._libBinEntries().find(y => y.b.entry.id === id);
    if (!x) throw new Error('Not found in the bin');
    x.list.splice(x.list.indexOf(x.b), 1);
    (x.inVault ? this.vault.library : this.data.library).push(x.b.entry);
    this.save();
    return true;
  }
  purgeLibraryEntry(id, { save = true } = {}) {
    const x = this._libBinEntries().find(y => y.b.entry.id === id);
    if (!x) return false;
    x.list.splice(x.list.indexOf(x.b), 1);
    const dir = this._assetDir(id);
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
    if (save) this.save();
    return true;
  }
  /** Move a whole document or data entry into the vault (or back out). */
  moveLibraryToVault(id, toVault) {
    if (!this.vault) throw Object.assign(new Error('Unlock the vault first.'), { code: 'VAULT_LOCKED' });
    const { e, list, inVault } = this._libFind(id);
    if (!!toVault === inVault) return e;
    for (const f of e.files) this._reseal(e.id, f.file, toVault ? sec.KEY_VAULT : sec.KEY_MASTER);
    list.splice(list.indexOf(e), 1);
    (toVault ? this.vault.library : this.data.library).push(e);
    this.save();
    return e;
  }
  /** Move entries between Documents and Data and/or into a folder. to: { kind?, folder? } (folder '' = no folder). */
  /** Rename a place, and every place inside it: items, the list of locations, and its photos and videos follow. */
  renamePlace(from, to) {
    const a = libFolderPath(from), b = cleanString(String(to || '').split('/').map(x => x.trim()).filter(Boolean).join(' / '), 200);
    if (!a || !b) throw new Error('Give the place a name.');
    if (a === b) return 0;
    const re = (x) => (x === a ? b : x && x.startsWith(a + ' / ') ? b + x.slice(a.length) : x);
    let n = 0;
    for (const list of [this.data.assets, (this.vault && this.vault.assets) || []]) for (const x of list) if (x.location && re(x.location) !== x.location) { x.location = re(x.location); x.updatedAt = nowIso(); n++; }
    this.data.locations = [...new Set(this.data.locations.map(re))];
    if (!this.data.locations.includes(b)) this.data.locations.push(b);
    const pl = this.data.places || {}, out = {};
    for (const [k, v] of Object.entries(pl)) { const nk = re(k); out[nk] = out[nk] ? Object.assign({}, out[nk], { files: [...(out[nk].files || []), ...(v.files || [])] }) : v; }
    this.data.places = out;
    this.save();
    return n;
  }
  /** A folder for Documents or Data, made before anything is put in it ("Tax / 2026" is Tax, then 2026 inside it). */
  addLibraryFolder(kind, path) {
    if (!LIBRARY_KINDS.includes(kind)) throw new Error('Choose Documents or Emails.');
    const p = libFolderPath(path);
    if (!p) throw new Error('Give the folder a name.');
    const list = this.data.libFolderList = this.data.libFolderList || [];
    if (!list.some(f => f.kind === kind && f.path.toLowerCase() === p.toLowerCase())) { list.push({ kind, path: p }); this.save(); }
    return p;
  }
  /** Rename a folder (and everything inside it) for Documents or Data. */
  renameLibraryFolder(kind, from, to) {
    const a = libFolderPath(from), b = libFolderPath(to);
    if (!a || !b) throw new Error('Give the folder a name.');
    const re = (x) => (x === a ? b : x && x.startsWith(a + ' / ') ? b + x.slice(a.length) : x);
    let n = 0;
    for (const e of this._libAll()) if (e.kind === kind && e.folder && re(e.folder) !== e.folder) { e.folder = re(e.folder).slice(0, 120); e.updatedAt = nowIso(); n++; }
    for (const f of this.data.libFolderList || []) if (f.kind === kind) f.path = re(f.path);
    for (const r of this.data.sortRules || []) if (r.kind === kind) r.folder = re(r.folder);
    this.save();
    return n;
  }
  /** Forget an empty folder (one with things in it stays until they're moved out). */
  removeLibraryFolder(kind, path) {
    const p = libFolderPath(path);
    const used = this._libAll().some(e => e.kind === kind && e.folder && (e.folder === p || e.folder.startsWith(p + ' / ')));
    if (used) throw new Error('Move what\'s in this folder out first.');
    this.data.libFolderList = (this.data.libFolderList || []).filter(f => !(f.kind === kind && (f.path === p || f.path.startsWith(p + ' / '))));
    this.save();
  }
  moveLibrary(ids, to) {
    const list = (Array.isArray(ids) ? ids : [ids]).map(String);
    const kind = to && LIBRARY_KINDS.includes(to.kind) ? to.kind : null;
    const folder = to && to.folder !== undefined ? cleanString(to.folder, 120) : undefined;
    let n = 0;
    for (const id of list) {
      const { e } = this._libFind(id);
      if (kind && e.kind !== kind) {
        if (kind === 'data') e.prevDocType = e.docType;
        e.kind = kind;
        e.docType = kind === 'document' ? (LIBRARY_DOC_TYPES.includes(e.prevDocType) ? e.prevDocType : 'Letter') : '';
      }
      if (folder !== undefined && folder !== e.folder) {
        e.folder = folder; delete e.autoSorted; e.sortChecked = true;
        if (folder) this._learnSort(e);
      }
      if (to && to.caseName !== undefined) e.caseName = cleanString(to.caseName, 120);
      e.updatedAt = nowIso(); n++;
    }
    this.save();
    return n;
  }
  // ---------- highlights and notes on PDF pages ----------
  addMark(id, m) {
    const { e } = this._libFind(id);
    if (!e.files.some(f => f.id === m.fileId)) throw new Error('File not found');
    const mk = cleanMark(Object.assign({}, m, { id: uid(), createdAt: nowIso() }));
    if (!mk) throw new Error('That highlight is too small.');
    e.marks = e.marks || []; e.marks.push(mk); e.updatedAt = nowIso();
    this.save();
    return mk;
  }
  updateMark(id, markId, patch) {
    const { e } = this._libFind(id);
    const i = (e.marks || []).findIndex(x => x.id === markId);
    if (i < 0) throw new Error('Highlight not found');
    const next = cleanMark(Object.assign({}, e.marks[i], { note: patch.note !== undefined ? patch.note : e.marks[i].note, color: patch.color || e.marks[i].color }));
    e.marks[i] = next; e.updatedAt = nowIso();
    this.save();
    return next;
  }
  removeMark(id, markId) {
    const { e } = this._libFind(id);
    const n = (e.marks || []).length;
    e.marks = (e.marks || []).filter(x => x.id !== markId);
    if (e.marks.length === n) throw new Error('Highlight not found');
    e.updatedAt = nowIso();
    this.save();
    return true;
  }

  // ---------- letters you write ----------
  /** Your name and address for letters, and the addresses of people you've written to. */
  letterBook() {
    const st = this.data.settings;
    // Contacts come first: their address and your reference with them fill in a letter to them
    const addresses = Object.assign({}, this.data.addressBook || {}), refs = {};
    for (const c of this.data.contacts || []) for (const n of [c.name, ...(c.aliases || [])]) {
      const k = n.toLowerCase();
      if (c.address) addresses[k] = c.address;
      if (c.myRef) refs[k] = c.myRef;
    }
    return { me: Object.assign({ name: '', address: '', phone: '', email: '' }, st.letterFrom || {}), addresses, refs };
  }

  // ---------- contacts: the organisations you deal with ----------
  _contactFor(name) {
    const k = String(name || '').toLowerCase().trim();
    return k ? (this.data.contacts || []).find(c => c.name.toLowerCase() === k || (c.aliases || []).some(a => a.toLowerCase() === k)) || null : null;
  }
  /**
   * Everything with one organisation, newest first: letters from them, letters you sent them, calls (with what they
   * promised), and appointments set by their letters or naming them. name: a contact's name (its other names count too)
   * or a sender's name. [{ date, kind: 'received'|'sent'|'call'|'appt', title, sub, caseName, id, appointmentId, promise }]
   */
  contactTimeline(name) {
    const c = this._contactFor(name), names = new Set((c ? [c.name, ...(c.aliases || [])] : [String(name || '')]).map(n => n.toLowerCase().trim()).filter(Boolean));
    if (!names.size) return [];
    const out = [], mine = new Set();
    for (const e of this._allLibrary()) {
      if (!e.from || !names.has(e.from.toLowerCase().trim())) continue;
      mine.add(e.id);
      const pt = (e.points || []).find(p => !p.hidden);
      out.push({ date: e.docDate || e.textDate || (e.createdAt || '').slice(0, 10), kind: e.call ? 'call' : e.sent ? 'sent' : 'received', title: e.title, id: e.id, caseName: e.caseName || '',
        sub: e.call ? String(e.notes || '').replace(/\s+/g, ' ').slice(0, 240) : pt ? `${pt.label}: ${pt.text}`.slice(0, 240) : '', promise: e.call && e.call.promise ? e.call.promise : '', ref: e.ref || '' });
    }
    const re = new RegExp('\\b(' + [...names].map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i');
    for (const a of this.data.appointments || []) {
      if (!(a.libraryId && mine.has(a.libraryId)) && !re.test([a.title, a.where, a.notes].join(' '))) continue;
      out.push({ date: a.date, kind: 'appt', title: a.title + (a.time ? ' at ' + a.time : ''), sub: a.where || '', caseName: a.caseName || '', appointmentId: a.id });
    }
    return out.sort((x, y) => y.date.localeCompare(x.date));
  }
  /** Your contacts with what's on file for each (letters, calls, cases, references used), and details found in letters for you to add. */
  contactsView() {
    const ci = require('./contactinfo');
    const all = this._allLibrary();
    const me = this.letterBook().me;
    const found = ci.fromLetters(all, me);
    const stats = new Map();
    for (const e of all) {
      if (!e.from) continue;
      const k = e.from.toLowerCase().trim(), c = this._contactFor(e.from), key = c ? 'c:' + c.id : 's:' + k;
      if (!stats.has(key)) stats.set(key, { names: new Set(), letters: 0, calls: 0, sent: 0, cases: new Set(), refs: new Map(), last: '' });
      const st = stats.get(key);
      st.names.add(e.from);
      if (e.call) st.calls++; else if (e.sent) st.sent++; else st.letters++;
      if (e.caseName) st.cases.add(e.caseName);
      if (e.ref && !e.sent) st.refs.set(e.ref, (st.refs.get(e.ref) || 0) + 1);
      const d = e.docDate || e.textDate || (e.createdAt || '').slice(0, 10);
      if (d > st.last) st.last = d;
    }
    const pack = (st) => st ? { letters: st.letters, calls: st.calls, sent: st.sent, cases: [...st.cases], last: st.last, refs: [...st.refs.entries()].sort((a, b) => b[1] - a[1]).map(r => r[0]).slice(0, 3) } : { letters: 0, calls: 0, sent: 0, cases: [], last: '', refs: [] };
    const contacts = (this.data.contacts || []).map(c => {
      // details found in their letters that the contact doesn't have yet
      const f = [c.name, ...(c.aliases || [])].map(n => found[n.toLowerCase()]).find(Boolean) || null;
      const fill = f ? { phone: !c.phone && f.phones[0] ? f.phones[0].number : '', email: !c.email && f.emails[0] ? f.emails[0] : '', website: !c.website ? f.website : '', address: !c.address ? f.address : '' } : null;
      return Object.assign({}, c, { stats: pack(stats.get('c:' + c.id)), fill: fill && Object.values(fill).some(Boolean) ? fill : null });
    });
    // senders you deal with who aren't contacts yet
    const suggested = [];
    for (const [key, st] of stats) {
      if (!key.startsWith('s:')) continue;
      const name = [...st.names][0], f = found[key.slice(2)] || {};
      if (st.letters + st.calls + st.sent < 1) continue;
      suggested.push({ name, stats: pack(st), phone: f.phones && f.phones[0] ? f.phones[0].number : '', phones: f.phones || [], email: (f.emails || [])[0] || '', website: f.website || '', address: f.address || '' });
    }
    suggested.sort((a, b) => (b.stats.letters + b.stats.calls + b.stats.sent) - (a.stats.letters + a.stats.calls + a.stats.sent) || a.name.localeCompare(b.name));
    return { contacts: contacts.sort((a, b) => a.name.localeCompare(b.name)), suggested };
  }
  saveContact(input) {
    const list = this.data.contacts = this.data.contacts || [];
    const existing = input.id ? list.find(c => c.id === input.id) : null;
    const name = cleanString(input.name, 200);
    if (!name) throw new Error('Give the contact a name.');
    const clash = this._contactFor(name);
    if (clash && (!existing || clash.id !== existing.id)) throw new Error(`There's already a contact called ${clash.name}.`);
    const c = existing || { id: uid(), createdAt: nowIso() };
    Object.assign(c, {
      name, aliases: (Array.isArray(input.aliases) ? input.aliases : String(input.aliases || '').split(',')).map(a => cleanString(a, 200)).filter(a => a && a.toLowerCase() !== name.toLowerCase()).slice(0, 10),
      address: String(input.address || '').replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean).join('\n').slice(0, 600),
      phone: cleanString(input.phone, 40), phone2: cleanString(input.phone2, 40), email: cleanString(input.email, 200), website: cleanString(input.website, 300),
      myRef: cleanString(input.myRef, 120), person: cleanString(input.person, 120), hours: cleanString(input.hours, 200), notes: cleanString(input.notes, 5000), updatedAt: nowIso()
    });
    if (!existing) list.push(c);
    this.save();
    return c;
  }
  deleteContact(id) {
    this.data.contacts = (this.data.contacts || []).filter(c => c.id !== String(id));
    this.save();
    return true;
  }
  rememberLetter(rep) {
    const st = this.data.settings;
    st.letterFrom = { name: cleanString(rep.fromName, 120), address: String(rep.fromAddress || '').slice(0, 600), phone: cleanString(rep.fromPhone, 60), email: cleanString(rep.fromEmail, 120) };
    if (rep.toName && rep.toAddress) {
      this.data.addressBook = this.data.addressBook || {};
      this.data.addressBook[cleanString(rep.toName, 200).toLowerCase()] = String(rep.toAddress).slice(0, 600);
    }
  }

  // ---------- "If something happens to me" pack choices (never the passphrase) ----------
  kinChoices() {
    const k = this.data.kinPack || {};
    return { letter: String(k.letter || ''), where: String(k.where || ''), contacts: Array.isArray(k.contacts) ? k.contacts.map(c => Object.assign({}, c)) : [],
      docIds: Array.isArray(k.docIds) ? k.docIds.slice() : [], minValue: Number.isFinite(k.minValue) ? k.minValue : 250, policies: k.policies !== false, madeAt: k.madeAt || '' };
  }
  saveKinChoices(c, made) {
    c = c || {};
    const prev = this.data.kinPack || {};
    this.data.kinPack = {
      letter: String(c.letter || '').slice(0, 20000), where: String(c.where || '').slice(0, 20000),
      contacts: (Array.isArray(c.contacts) ? c.contacts : []).map(x => ({ name: cleanString(x && x.name, 120), role: cleanString(x && x.role, 120), contact: cleanString(x && x.contact, 300) })).filter(x => x.name || x.contact).slice(0, 40),
      docIds: (Array.isArray(c.docIds) ? c.docIds : []).map(String).slice(0, 200),
      minValue: Math.max(0, Math.min(1e7, Number(c.minValue) || 0)), policies: c.policies !== false,
      madeAt: made ? nowIso() : (prev.madeAt || '')
    };
    this.save();
    return this.kinChoices();
  }

  /** Answers typed into PDF forms, by box label, offered again for boxes with the same label. */
  formAnswers() { return Object.assign({}, this.data.formAnswers || {}); }
  rememberFormAnswers(byLabel) {
    const fa = this.data.formAnswers = this.data.formAnswers || {};
    for (const [k, v] of Object.entries(byLabel || {})) {
      const key = String(k).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 120);
      if (!key) continue;
      const val = String(v ?? '').slice(0, 500);
      if (val) fa[key] = val; else delete fa[key];
    }
    const keys = Object.keys(fa); if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete fa[k];
    this.save();
  }

  // ---------- complaints (see src/complaints.js) ----------
  _cleanComplaint(c, existing) {
    const T = require('./complaints').TEMPLATES;
    const get = (k) => c[k] !== undefined ? c[k] : existing && existing[k];
    const out = { id: (existing && existing.id) || uid(), createdAt: (existing && existing.createdAt) || nowIso() };
    out.type = T[get('type')] ? get('type') : 'custom';
    out.title = cleanString(get('title'), 200) || 'Complaint';
    out.org = cleanString(get('org'), 200);
    out.caseName = cleanString(get('caseName'), 120);
    out.awareOn = cleanDate(get('awareOn'));
    out.closedOn = cleanDate(get('closedOn'));
    out.outcome = cleanString(get('outcome'), 2000);
    out.steps = (Array.isArray(get('steps')) ? get('steps') : []).slice(0, 20).map(x => ({ startedOn: cleanDate(x && x.startedOn), replyOn: cleanDate(x && x.replyOn), note: cleanString(x && x.note, 2000) }));
    out.customSteps = out.type === 'custom' ? (Array.isArray(get('customSteps')) ? get('customSteps') : []).slice(0, 10).map(x => ({ name: cleanString(x && x.name, 120) || 'Stage', days: Math.max(0, Math.min(365, Number(x && x.days) || 0)) })) : [];
    return out;
  }
  complaints() { return (this.data.complaints || []).slice(); }
  saveComplaint(c) {
    this.data.complaints = this.data.complaints || [];
    const i = c.id ? this.data.complaints.findIndex(x => x.id === c.id) : -1;
    if (c.id && i < 0) throw new Error('Complaint not found');
    const next = this._cleanComplaint(c, i >= 0 ? this.data.complaints[i] : null);
    if (i >= 0) this.data.complaints[i] = next; else this.data.complaints.push(next);
    this.save();
    return next;
  }
  deleteComplaint(id) {
    const n = (this.data.complaints || []).length;
    this.data.complaints = (this.data.complaints || []).filter(x => x.id !== id);
    if (this.data.complaints.length === n) throw new Error('Complaint not found');
    this.save();
    return true;
  }

  // ---------- cases and replies ----------
  _allLibrary() { const { normal, vault } = this._libLists(); return [...normal, ...(vault || [])]; }
  /** A later letter received in the same case counts as the reply to one you sent. */
  _replyTo(e, all) {
    if (!e.sent || !e.caseName) return null;
    const key = (x) => (x.docDate || x.textDate || (x.createdAt || '').slice(0, 10)) + '|' + (x.createdAt || '');
    // a later letter in the same case is their reply (a phone call isn't: it doesn't answer a letter in writing)
    return all.filter(x => x.id !== e.id && !x.sent && !x.call && x.caseName === e.caseName && key(x) > key(e))
      .sort((a, b) => key(a).localeCompare(key(b)))[0] || null;
  }
  /** Reply status for sent letters: { id: { replyId, replyTitle } | waiting/overdue }. */
  replyStatus() {
    const all = this._allLibrary(), today = new Date().toISOString().slice(0, 10), out = {};
    for (const e of all) {
      if (!e.sent) continue;
      const rep = this._replyTo(e, all);
      out[e.id] = rep ? { replied: true, replyId: rep.id, replyTitle: rep.title, replyDate: rep.docDate }
        : e.replyDone ? { replied: true } : { replied: false, waiting: !!e.expectBy, overdue: !!(e.expectBy && e.expectBy < today) };
    }
    return out;
  }
  /** Cases with their letters, newest activity first. */
  libraryCases() {
    const all = this._allLibrary(), rs = this.replyStatus(), map = new Map();
    for (const e of all) {
      if (!e.caseName) continue;
      const k = e.caseName.toLowerCase();
      if (!map.has(k)) map.set(k, { name: e.caseName, ids: [], froms: new Set(), refs: new Set(), first: '', last: '', waiting: 0, overdue: 0, vault: 0 });
      const c = map.get(k);
      c.ids.push(e.id);
      if (e.from) c.froms.add(e.from);
      if (e.ref && !e.call) c.refs.add(e.ref); // a call's reference is only for that call
      const d = e.docDate || e.textDate || (e.createdAt || '').slice(0, 10);
      if (d && (!c.first || d < c.first)) c.first = d;
      if (d && d > c.last) c.last = d;
      const st = rs[e.id];
      if (st && !st.replied && st.waiting) { c.waiting++; if (st.overdue) c.overdue++; }
      if (this.vault && this.vault.library && this.vault.library.includes(e)) c.vault++;
    }
    for (const cp of this.data.complaints || []) { // a case can start with a complaint before any letters
      if (!cp.caseName) continue;
      const k = cp.caseName.toLowerCase();
      if (!map.has(k)) map.set(k, { name: cp.caseName, ids: [], froms: new Set(cp.org ? [cp.org] : []), refs: new Set(), first: '', last: (cp.createdAt || '').slice(0, 10), waiting: 0, overdue: 0, vault: 0 });
      const c = map.get(k); c.complaints = (c.complaints || 0) + 1;
    }
    for (const m of this.data.caseList || []) { // cases made with New case, and what you want from each
      const k = m.name.toLowerCase();
      if (!map.has(k)) map.set(k, { name: m.name, ids: [], froms: new Set(), refs: new Set(), first: '', last: (m.createdAt || '').slice(0, 10), waiting: 0, overdue: 0, vault: 0 });
      map.get(k).aim = m.aim || '';
    }
    return [...map.values()].map(c => Object.assign(c, { froms: [...c.froms], refs: [...c.refs], count: c.ids.length }))
      .sort((a, b) => b.last.localeCompare(a.last));
  }
  renameCase(from, to) {
    const f = cleanString(from, 120).toLowerCase(), t = cleanString(to, 120);
    if (!f) throw new Error('Which case?');
    let n = 0;
    for (const e of this._allLibrary()) if ((e.caseName || '').toLowerCase() === f) { e.caseName = t; e.updatedAt = nowIso(); n++; }
    for (const c of this.data.complaints || []) if ((c.caseName || '').toLowerCase() === f) c.caseName = t;
    for (const m of this.data.caseList || []) if (m.name.toLowerCase() === f) m.name = t;
    for (const tx of (this.data.budget && this.data.budget.transactions) || []) if ((tx.caseName || '').toLowerCase() === f) tx.caseName = t;
    if (!t) this.data.caseList = (this.data.caseList || []).filter(m => m.name);
    this.save();
    return n;
  }

  // ---------- the same file twice ----------
  _fileSha(e, f) {
    if (!f.sha) { try { f.sha = crypto.createHash('sha256').update(this.readAttachment(e.id, f.file)).digest('hex'); this._shaChanged = true; } catch (_) { return ''; } }
    return f.sha;
  }
  /** Where a file with these exact bytes is already kept (documents and data; vault only while open). */
  findLibraryFiles(buffers) { return this.findLibraryShas(buffers.map(b => crypto.createHash('sha256').update(b).digest('hex'))); }
  /** The same, from SHA-256 fingerprints (so a whole folder can be checked without holding every file at once). */
  findLibraryShas(want) {
    const found = want.map(() => null);
    this._shaChanged = false;
    for (const e of this._allLibrary()) for (const f of e.files) {
      const h = this._fileSha(e, f);
      want.forEach((w, i) => { if (!found[i] && h && w === h) found[i] = { id: e.id, title: e.title, kind: e.kind, name: f.name }; });
    }
    if (this._shaChanged) this.save();
    return found;
  }

  // ---------- duplicates in Documents and Data ----------
  /** Entries that hold the same file (exact bytes), or look like the same letter twice (same title, date and sender).
   *  Pairs marked "not duplicates" are left out. The vault is only looked at while it's open, and never mixed with the rest. */
  findLibraryDuplicates() {
    const all = this._allLibrary(), { vault } = this._libLists(), inV = new Set((vault || []).map(e => e.id));
    const ignored = new Set(this.data.notDuplicates || []);
    this._shaChanged = false;
    // the same file: join entries that share any file, so A=B and B=C make one group
    const parent = new Map(all.map(e => [e.id, e.id]));
    const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
    const bySha = new Map();
    for (const e of all) for (const f of e.files) { const h = this._fileSha(e, f); if (!h) continue; if (!bySha.has(h)) bySha.set(h, []); bySha.get(h).push(e.id); }
    for (const ids of bySha.values()) for (const id of ids.slice(1)) { const a = find(ids[0]), b = find(id); if (a !== b && inV.has(a) === inV.has(b)) parent.set(b, a); }
    const groups = [], seen = new Set();
    const add = (reason, ids) => {
      ids = [...new Set(ids)].sort();
      if (ids.length < 2) return;
      const key = ids.join('|');
      if (ignored.has(key) || seen.has(key)) return;
      seen.add(key); groups.push({ key, reason, ids });
    };
    const sets = new Map();
    for (const e of all) { const r = find(e.id); if (!sets.has(r)) sets.set(r, []); sets.get(r).push(e.id); }
    for (const ids of sets.values()) add('The same file', ids);
    // the same letter kept twice (scanned and emailed, say): same title, date on it and sender, different files
    const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const same = new Map();
    for (const e of all) {
      if (!norm(e.title) || !e.docDate) continue;
      const k = [e.kind, norm(e.title), e.docDate, norm(e.from), inV.has(e.id) ? 'v' : ''].join('|');
      if (!same.has(k)) same.set(k, []); same.get(k).push(e.id);
    }
    for (const ids of same.values()) if (!groups.some(g => ids.every(id => g.ids.includes(id)))) add('Same title, date and sender', ids);
    const covered = (ids) => groups.some(g => ids.every(id => g.ids.includes(id)));
    // the same email saved twice (as .eml and as .msg, say): same sender, the same minute, the same subject
    const mails = new Map();
    for (const e of all) {
      const m = e.email; if (!m || !m.at) continue;
      const k = [m.addr || norm(e.from), m.at.slice(0, 16), norm(require('./mailmeta').threadKey(m.subject || e.title)), inV.has(e.id) ? 'v' : ''].join('|');
      if (!mails.has(k)) mails.set(k, []); mails.get(k).push(e.id);
    }
    for (const ids of mails.values()) if (ids.length > 1 && !covered(ids)) add('The same email, saved twice', ids);
    // different files with the same words inside (the same letter scanned twice, a PDF downloaded twice, an email and its PDF)
    for (const ids of this._sameWords(all, inV)) if (!covered(ids)) add('The same words inside (different files)', ids);
    if (this._shaChanged) this.save();
    const byId = new Map(all.map(e => [e.id, e]));
    return groups.map(g => Object.assign(g, { entries: g.ids.map(id => { const e = byId.get(id); return { id, title: e.title, kind: e.kind, from: e.from, docDate: e.docDate, folder: e.folder, caseName: e.caseName, files: e.files.map(f => ({ name: f.name, size: f.size })), createdAt: e.createdAt, inVault: inV.has(id) }; }) }));
  }
  /** Groups of entries whose read words are (nearly) the same: 5-word runs are compared, at least 85% the same, and only
   *  for entries with 40 words or more (short notes look alike too easily). The vault and the rest are never mixed. */
  _sameWords(all, inV) {
    const MIN_WORDS = 40, K = 64, SAME = 0.85;
    const hash = (str) => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; };
    const sk = new Map(), byId = new Map(all.map(e => [e.id, e]));
    for (const e of all) {
      const text = Object.values(e.text || {}).join(' ').slice(0, 60000);
      const words = text.toLowerCase().replace(/[^a-z0-9£@.\s]/g, ' ').split(/\s+/).filter(w => w && w !== '.');
      if (words.length < MIN_WORDS) continue;
      const hs = new Set();
      for (let i = 0; i + 5 <= words.length; i++) hs.add(hash(words.slice(i, i + 5).join(' ')));
      sk.set(e.id, [...hs].sort((a, b) => a - b).slice(0, K)); // the smallest K: two sketches show how much the runs overlap
    }
    // candidates: entries that share some of their smallest runs (runs found in very many entries are left out)
    const by = new Map();
    for (const [id, arr] of sk) for (const h of arr) { if (!by.has(h)) by.set(h, []); by.get(h).push(id); }
    const pairs = new Set();
    for (const ids of by.values()) if (ids.length > 1 && ids.length <= 40) for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) pairs.add(ids[i] < ids[j] ? ids[i] + '\u0000' + ids[j] : ids[j] + '\u0000' + ids[i]);
    const parent = new Map(), find = (x) => { if (!parent.has(x)) parent.set(x, x); while (parent.get(x) !== x) x = parent.get(x); return x; };
    for (const p of pairs) {
      const [a, b] = p.split('\u0000');
      if (inV.has(a) !== inV.has(b)) continue;
      // two emails sent at different times are different emails, even when a reply quotes the whole of the one before
      const ea = byId.get(a).email, eb = byId.get(b).email;
      if (ea && eb && ea.at && eb.at && ea.at.slice(0, 16) !== eb.at.slice(0, 16)) continue;
      const A = sk.get(a), B = sk.get(b), setA = new Set(A), setB = new Set(B);
      const union = [...new Set([...A, ...B])].sort((x, y) => x - y).slice(0, K);
      const both = union.filter(h => setA.has(h) && setB.has(h)).length;
      if (both / union.length >= SAME) { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(rb, ra); }
    }
    const out = new Map();
    for (const id of parent.keys()) { const r = find(id); if (!out.has(r)) out.set(r, []); out.get(r).push(id); }
    return [...out.values()].filter(l => l.length > 1);
  }
  /** A file kept with an item (photo, receipt, manual) that's also kept in Documents or Emails: the exact same file. */
  findCrossDuplicates() {
    this._shaChanged = false;
    const lib = new Map();
    for (const e of this._allLibrary()) for (const f of e.files) { const h = this._fileSha(e, f); if (h) { if (!lib.has(h)) lib.set(h, []); lib.get(h).push({ id: e.id, title: e.title, kind: e.kind, name: f.name }); } }
    const ignored = new Set(this.data.notDuplicates || []);
    const out = [];
    for (const a of this.allAssets().filter(x => !GONE.includes(x.status))) {
      for (const r of [...(a.photos || []), ...(a.documents || [])]) {
        if (r.vault) continue;
        const h = this._fileSha(a, r); const hit = h && lib.get(h);
        if (!hit) continue;
        const key = 'x|' + a.id + '|' + h;
        if (ignored.has(key)) continue;
        out.push({ key, item: { id: a.id, name: a.name, file: r.name || r.file }, lib: hit });
      }
    }
    if (this._shaChanged) this.save();
    return out;
  }
  /** Keep one entry: files it doesn't already have are copied in, missing details filled in, links, tags and notes joined;
   *  the others go to the bin (restorable). */
  mergeLibraryEntries(keepId, otherIds) {
    const { e: k, inVault } = this._libFind(String(keepId));
    let moved = 0;
    const have = new Set(k.files.map(f => this._fileSha(k, f)).filter(Boolean));
    for (const id of otherIds.map(String).filter(id => id !== k.id)) {
      const { e: o, inVault: ov } = this._libFind(id);
      if (ov !== inVault) throw new Error('One of these is in the vault: merge them with the vault open, both in or both out.');
      for (const f of o.files) {
        const h = this._fileSha(o, f);
        if (h && have.has(h)) continue;
        const rec = this.addLibraryFile(k.id, f.name, this.readAttachment(o.id, f.file), { save: false });
        if (o.text && f.id in o.text) k.text[rec.id] = o.text[f.id];
        if (h) have.add(h); moved++;
      }
      for (const fld of ['from', 'ref', 'docDate', 'folder', 'caseName', 'actBy', 'expectBy', 'docType']) if (!k[fld] && o[fld]) k[fld] = o[fld];
      k.assetIds = [...new Set([...(k.assetIds || []), ...(o.assetIds || [])])];
      k.tags = [...new Set([...(k.tags || []), ...(o.tags || [])])];
      if (o.notes && !(k.notes || '').includes(o.notes)) k.notes = [k.notes, o.notes].filter(Boolean).join('\n\n').slice(0, 20000);
      if (o.onPhone) k.onPhone = true;
      k.updatedAt = nowIso();
      this.deleteLibraryEntry(o.id);
    }
    this.save();
    return { kept: k.id, filesCopied: moved };
  }

  // ---------- places and folders with the same (or nearly the same) name ----------
  /** "Living-Room", "living room" and "Living rooms" are the same name; "Garage" and "Home / Garage" have the same last part. */
  findNameDuplicates() {
    const ignored = new Set(this.data.notDuplicates || []);
    const key = (p) => p.split(' / ').map(x => x.toLowerCase().replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '').replace(/(ies)$/, 'y').replace(/(?<=[a-z]{3})s$/, '')).join('/');
    const out = [];
    const group = (kind, label, paths, counts) => {
      const full = new Map(), last = new Map();
      for (const p of paths) {
        const k = key(p); if (!full.has(k)) full.set(k, []); full.get(k).push(p);
        const l = k.split('/').pop(); if (l.length >= 3) { if (!last.has(l)) last.set(l, []); last.get(l).push(p); }
      }
      const push = (reason, list) => {
        list = [...new Set(list)].sort();
        const gk = kind + ':' + list.join('|');
        if (list.length < 2 || ignored.has(gk) || out.some(g => g.key === gk)) return;
        out.push({ key: gk, kind, label, reason, paths: list.map(p => ({ path: p, count: counts(p) })) });
      };
      for (const l of full.values()) push('Same name, written differently', l);
      for (const l of last.values()) {
        // "Garage" and "Home / Garage": the same name at different levels; leave out a place and the places inside it
        const roots = l.filter(p => !l.some(q => q !== p && p.startsWith(q + ' / ')));
        if (new Set(roots.map(key)).size > 1) push('Same name in different places', roots);
      }
    };
    const items = this.allAssets().filter(a => !GONE.includes(a.status));
    const locs = new Set();
    for (const l of [...this.data.locations, ...items.map(a => a.location)]) { const parts = (l || '').split(' / ').filter(Boolean); parts.forEach((_, i) => locs.add(parts.slice(0, i + 1).join(' / '))); }
    group('place', 'Places', [...locs], (p) => items.filter(a => a.location === p || (a.location || '').startsWith(p + ' / ')).length);
    const lib = this._allLibrary();
    for (const kind of LIBRARY_KINDS) {
      const ps = new Set();
      for (const f of [...lib.filter(e => e.kind === kind).map(e => e.folder), ...(this.data.libFolderList || []).filter(f => f.kind === kind).map(f => f.path)]) { const parts = (f || '').split(' / ').filter(Boolean); parts.forEach((_, i) => ps.add(parts.slice(0, i + 1).join(' / '))); }
      group(kind === 'document' ? 'docfolder' : 'datafolder', kind === 'document' ? 'Folders in Documents' : 'Folders in Emails', [...ps], (p) => lib.filter(e => e.kind === kind && (e.folder === p || (e.folder || '').startsWith(p + ' / '))).length);
    }
    const cases = [...new Set(lib.map(e => e.caseName).filter(Boolean))];
    group('case', 'Cases', cases, (c) => lib.filter(e => e.caseName === c).length);
    return out.filter(g => !(g.reason === 'Same name in different places' && g.kind === 'case'));
  }
  /** Put everything from the other places (or folders, or cases) into one. */
  mergeNames(kind, into, others) {
    let n = 0;
    for (const from of others.filter(x => x !== into)) {
      if (kind === 'place') n += this.renamePlace(from, into);
      else if (kind === 'case') n += this.renameCase(from, into);
      else n += this.renameLibraryFolder(kind === 'docfolder' ? 'document' : 'data', from, into);
    }
    if (kind === 'docfolder' || kind === 'datafolder') { const seen = new Set(); this.data.libFolderList = (this.data.libFolderList || []).filter(f => { const k = f.kind + '|' + f.path.toLowerCase(); return seen.has(k) ? false : (seen.add(k), true); }); this.save(); }
    return n;
  }
  /** Mark a group as not duplicates, so it isn't shown again. */
  notDuplicateKey(key) {
    if (!Array.isArray(this.data.notDuplicates)) this.data.notDuplicates = [];
    const k = cleanString(key, 4000);
    if (k && !this.data.notDuplicates.includes(k)) { this.data.notDuplicates.push(k); this.save(); }
    return true;
  }

  /** Link (or unlink) documents/data to items, so they show on the items' pages. */
  linkLibrary(ids, assetId, on = true) {
    const aid = cleanString(assetId, 80);
    if (on && !this.getAsset(aid)) throw new Error('Item not found');
    let n = 0;
    for (const id of (Array.isArray(ids) ? ids : [ids]).map(String)) {
      const { e } = this._libFind(id);
      const has = e.assetIds.includes(aid);
      if (on && !has) { e.assetIds.push(aid); n++; }
      if (!on && has) { e.assetIds = e.assetIds.filter(x => x !== aid); n++; }
      e.updatedAt = nowIso();
    }
    this.save();
    return n;
  }
  /** Folders used in Data, for suggestions. */
  /** Mark entries to go (or stop going) in the inventory file for the phone. */
  setLibraryOnPhone(ids, on) {
    let n = 0;
    for (const id of ids) { const { e } = this._libFind(id); if (on) e.onPhone = true; else delete e.onPhone; n++; }
    this.save();
    return n;
  }
  /** Entries marked for the phone (vault ones only when asked and the vault is open). */
  /** Items' manuals (PDFs and pictures with the type Manual), as documents for the phone, so they can be read offline. */
  phoneManuals(includeVault) {
    const out = [];
    for (const a of (includeVault && this.vault ? this.allAssets() : this.data.assets)) {
      if (GONE.includes(a.status)) continue;
      for (const r of a.documents || []) if (r.type === 'Manual' && !(r.vault && !this.vault)) out.push({ id: 'man-' + r.id, ownerId: a.id, kind: 'document', title: `${a.name}: ${String(r.name || 'manual').replace(/\.[^.]+$/, '')}`, docType: 'Manual', from: a.brand || '', docDate: '', ref: a.model || '', folder: 'Manuals', notes: '', tags: [], assetIds: [a.id], files: [{ name: r.name || r.file, file: r.file }], text: {} });
    }
    return out;
  }
  phoneLibraryEntries(includeVault) {
    const { normal, vault } = this._libLists();
    return [...normal, ...(includeVault && vault ? vault : [])].filter(e => e.onPhone);
  }
  libraryFolders() { const s = new Set(); for (const e of this.libraryView('data')) if (e.folder) s.add(e.folder); return [...s].sort((a, b) => a.localeCompare(b)); }

  // ---------- words in item receipts, manuals and other documents (for search) ----------
  // Kept apart from the items: data.docText (normal) and the vault's docText (vault items and vault files).
  _docTextMap(asset, rec) {
    if (this.isVaultAsset(asset) || (rec && rec.vault)) { if (!this.vault) return null; return (this.vault.docText = this.vault.docText || {}); }
    return (this.data.docText = this.data.docText || {});
  }
  itemDocTextQueue() {
    const out = [];
    for (const a of this.allAssets()) for (const r of a.documents || []) {
      const map = this._docTextMap(a, r);
      if (map && !(r.id in map)) out.push({ assetId: a.id, fileId: r.id, file: r.file, name: (r.vault && this.vault && this.vault.fileMeta[r.id] && this.vault.fileMeta[r.id].name) || r.name });
    }
    return out;
  }
  setItemDocText(assetId, fileId, text) {
    const a = this.getAsset(assetId), r = a && a.documents.find(x => x.id === fileId);
    if (!r) return false;
    const map = this._docTextMap(a, r);
    if (!map) return false;
    map[fileId] = String(text || '').replace(/\u0000/g, '').slice(0, 300000);
    this.save();
    return true;
  }
  /** One search across items (details and the words in their documents), Documents and Data. */
  searchAll(q) {
    const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
    if (!words.length) return { items: [], library: [], transactions: [] };
    const snip = (body, w) => { const low = body.toLowerCase(), i = low.indexOf(w); return i < 0 ? '' : body.slice(Math.max(0, i - 60), i + w.length + 80).replace(/\s+/g, ' ').trim(); };
    const items = [];
    for (const a of this.allAssets()) {
      const d = a.details || {};
      const meta = [a.name, a.brand, a.model, a.serial, a.barcode, a.category, a.location, a.notes, a.supplier, (a.tags || []).join(' '), a.lentTo, a.soldTo, a.insurer, a.policyNumber, a.owner,
        d.reg, d.vin, d.engineNo, d.boatName, d.hin, d.mmsi, d.callSign, ...a.documents.map(r => r.vault ? '' : r.name)].filter(Boolean).join(' ').toLowerCase();
      const docs = a.documents.map(r => { const m = this._docTextMap(a, r); return { r, text: (m && m[r.id]) || '' }; }).filter(x => x.text);
      const body = docs.map(x => x.text).join('\n').toLowerCase();
      if (!words.every(w => meta.includes(w) || body.includes(w))) continue;
      const w = words.find(x => !meta.includes(x) && body.includes(x));
      let snippet = '', inDoc = '';
      if (w) { const hit = docs.find(x => x.text.toLowerCase().includes(w)); snippet = snip(hit.text, w); inDoc = hit.r.vault ? 'Vault file' : hit.r.name; }
      items.push({ id: a.id, snippet, inDoc });
    }
    const library = [...this.librarySearch('document', q), ...this.librarySearch('data', q)];
    // payments: every word in the description, note, category, account or the amount ("45.99" or "£45.99")
    const transactions = [];
    const b = this.data.budget || {}, cat = Object.fromEntries((b.categories || []).map(c => [c.id, c.name.toLowerCase()]));
    for (const t of (b.transactions || []).slice().sort((x, y) => y.date.localeCompare(x.date))) {
      const hay = [t.description, t.note, cat[t.categoryId], t.account].filter(Boolean).join(' ').toLowerCase(), amt = (Math.abs(t.amount) / 100).toFixed(2);
      if (!words.every(w => { const m = /^£?(\d+(?:\.\d{1,2})?)$/.exec(w); return m ? amt === Number(m[1]).toFixed(2) : hay.includes(w); })) continue;
      transactions.push({ id: t.id, date: t.date, description: t.description, amount: t.amount, category: cat[t.categoryId] ? (b.categories.find(c => c.id === t.categoryId) || {}).name : '', account: t.account || '' });
      if (transactions.length >= 100) break;
    }
    return { items, library, transactions };
  }

  // ---------- date bought, suggested from when the photos were taken ----------
  /** Read the photo date of up to `limit` older photos that haven't been checked yet. Returns how many were checked. */
  backfillPhotoDates(limit = 25) {
    let n = 0;
    for (const a of this.allAssets()) {
      for (const p of a.photos) {
        if (p.takenAt !== undefined || p.vault) continue;
        try { p.takenAt = /\.jpe?g$/i.test(p.file) ? takenAt(this.readAttachment(a.id, p.file)) : ''; } catch (_) { p.takenAt = ''; }
        if (++n >= limit) { this.save(); return n; }
      }
    }
    if (n) this.save();
    return n;
  }
  /** The earliest photo date for an item with no date bought (null if none, or dismissed). */
  photoDateHint(a) {
    if (a.purchaseDate || (this.data.dismissedHints || []).includes(a.id)) return null;
    const d = a.photos.map(p => p.takenAt).filter(Boolean).sort()[0];
    return d || null;
  }
  dismissDateHint(id) {
    if (!Array.isArray(this.data.dismissedHints)) this.data.dismissedHints = [];
    if (!this.data.dismissedHints.includes(id)) this.data.dismissedHints.push(id);
    this.save();
  }

  // ---------- packing lists ----------
  _trip(id) { const t = this.data.trips.find(x => x.id === id); if (!t) throw new Error('Packing list not found'); return t; }
  saveTrip(input) {
    const existing = input.id ? this._trip(input.id) : null;
    const name = cleanString(input.name, 120);
    if (!name) throw new Error('Give the packing list a name, for example "Ardennes tour".');
    const t = existing || { id: uid(), items: [], extras: [], createdAt: nowIso() };
    t.name = name;
    t.startDate = cleanDate(input.startDate !== undefined ? input.startDate : t.startDate);
    t.endDate = cleanDate(input.endDate !== undefined ? input.endDate : t.endDate);
    if (t.startDate && t.endDate && t.endDate < t.startDate) throw new Error('The trip ends before it starts.');
    if (input.copyFrom) { const src = this._trip(input.copyFrom); t.items = src.items.map(i => ({ assetId: i.assetId, packed: false, back: false })); t.extras = src.extras.map(x => ({ id: uid(), text: x.text, packed: false, back: false })); }
    if (!existing) this.data.trips.push(t);
    this.save();
    return t;
  }
  deleteTrip(id) { this.data.trips = this.data.trips.filter(t => t.id !== id); this.save(); }
  setTripItems(id, ids) {
    const t = this._trip(id);
    const want = [...new Set((ids || []).map(String))].filter(x => this.getAsset(x) && !this.isVaultAsset(this.getAsset(x)));
    t.items = want.map(a => t.items.find(i => i.assetId === a) || { assetId: a, packed: false, back: false });
    this.save();
    return t;
  }
  addTripExtra(id, text) {
    const t = this._trip(id);
    const lines = String(text || '').split(/\r?\n/).map(x => cleanString(x, 120)).filter(Boolean).slice(0, 100);
    if (!lines.length) throw new Error('Type something to take.');
    for (const l of lines) t.extras.push({ id: uid(), text: l, packed: false, back: false });
    this.save();
    return t;
  }
  removeTripExtra(id, xid) { const t = this._trip(id); t.extras = t.extras.filter(x => x.id !== xid); this.save(); return t; }
  /** Tick or untick: which = 'packed' or 'back'; key = an item id or an extra's id. */
  tickTrip(id, key, which, on) {
    if (!['packed', 'back'].includes(which)) throw new Error('Unknown tick');
    const t = this._trip(id);
    const row = t.items.find(i => i.assetId === key) || t.extras.find(x => x.id === key);
    if (!row) throw new Error('Not on this list');
    row[which] = !!on;
    if (which === 'back' && on) row.packed = true;
    this.save();
    return t;
  }
  resetTrip(id, which) { const t = this._trip(id); for (const r of [...t.items, ...t.extras]) { if (!which || which === 'packed') r.packed = false; r.back = false; } this.save(); return t; }

  // ---------- spending by year ----------
  /** What you paid, by the year bought (items you own or owned; not borrowed ones). */
  spendingByYear() {
    const years = {};
    for (const a of this.allAssets()) {
      if (NOT_MINE.includes(a.status) || a.status === 'Given back' || a.purchasePrice === null || a.purchasePrice === undefined) continue;
      const y = a.purchaseDate ? a.purchaseDate.slice(0, 4) : 'Unknown';
      const e = years[y] = years[y] || { year: y, total: 0, count: 0, byCategory: {} };
      e.total += a.purchasePrice; e.count++;
      const c = a.category || 'Uncategorised';
      e.byCategory[c] = (e.byCategory[c] || 0) + a.purchasePrice;
    }
    return Object.values(years).sort((x, y) => (x.year === 'Unknown') - (y.year === 'Unknown') || y.year.localeCompare(x.year)) // newest year first, unknown last
      .map(e => Object.assign(e, { total: Math.round(e.total * 100) / 100, top: Object.entries(e.byCategory).sort((p, q) => q[1] - p[1]).slice(0, 3).map(([c, v]) => ({ category: c, total: Math.round(v * 100) / 100 })) }));
  }

  // ---------- possible duplicates ----------
  /** Groups of items that look like the same thing entered twice. Pairs marked "not duplicates" are left out. */
  findDuplicates() {
    const norm = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const items = this.allAssets().filter(a => !GONE.includes(a.status));
    const ignored = new Set(this.data.notDuplicates || []);
    const groups = [];
    const add = (reason, list) => {
      const ids = [...new Set(list.map(a => a.id))].sort();
      if (ids.length < 2) return;
      const key = ids.join('|');
      if (ignored.has(key) || groups.some(g => g.key === key)) return;
      groups.push({ key, reason, ids });
    };
    const by = (fn) => { const m = new Map(); for (const a of items) { const k = fn(a); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(a); } return [...m.values()].filter(l => l.length > 1); };
    for (const l of by(a => norm(a.serial).length >= 4 ? norm(a.serial) : '')) add('Same serial number', l);
    for (const l of by(a => norm(a.barcode).length >= 8 && (a.serial ? '' : norm(a.barcode)) )) add('Same barcode, no serial numbers', l);
    for (const l of by(a => norm(a.name) && a.purchasePrice !== null && a.purchasePrice !== undefined ? `${norm(a.name)}|${a.purchasePrice}` : '')) add('Same name and price paid', l);
    for (const l of by(a => norm(a.name) && a.purchaseDate ? `${norm(a.name)}|${a.purchaseDate}` : '')) add('Same name and date bought', l);
    // the same photo, receipt or manual (exact same file) on two items
    this._shaChanged = false;
    const byFile = new Map();
    for (const a of items) for (const r of [...(a.photos || []), ...(a.documents || [])]) { if (r.vault) continue; const h = this._fileSha(a, r); if (!h) continue; if (!byFile.has(h)) byFile.set(h, new Map()); byFile.get(h).set(a.id, a); }
    for (const m of byFile.values()) if (m.size > 1) { const l = [...m.values()]; if (!groups.some(g => l.every(a => g.ids.includes(a.id)))) add('The same photo, receipt or manual', l); }
    if (this._shaChanged) this.save();
    return groups;
  }
  notDuplicates(ids) {
    const key = [...new Set((ids || []).map(String))].sort().join('|');
    if (!Array.isArray(this.data.notDuplicates)) this.data.notDuplicates = [];
    if (key && !this.data.notDuplicates.includes(key)) this.data.notDuplicates.push(key);
    this.save();
  }
  /** Merge items into `keepId`: photos, documents, service log and value history move across, empty
   *  details are filled in, notes are joined, and the others go to Deleted items. */
  mergeAssets(keepId, otherIds) {
    const keep = this.getAsset(keepId);
    if (!keep) throw new Error('Item not found');
    const others = (otherIds || []).map(String).filter(id => id !== keepId).map(id => this.getAsset(id)).filter(Boolean);
    if (!others.length) throw new Error('Choose the items to merge.');
    if ([keep, ...others].some(a => this.isVaultAsset(a))) throw new Error('Move the items out of the vault before merging them.');
    if ([keep, ...others].some(a => [...a.photos, ...a.documents].some(r => r.vault))) throw new Error('One of these items has files in the vault. Move them out of the vault first.');
    fs.mkdirSync(this._assetDir(keep.id), { recursive: true });
    for (const o of others) {
      for (const kind of ['photos', 'documents']) {
        for (const r of o[kind]) {
          const src = this.attachmentPath(o.id, r.file);
          if (!fs.existsSync(src)) continue;
          fs.copyFileSync(src, this.attachmentPath(keep.id, r.file)); // same key, so the sealed bytes copy as they are
          keep[kind].push(r);
        }
        o[kind] = [];
      }
      keep.service = keep.service.concat(o.service || []);
      for (const k of ['jobs', 'fuel', 'readings', 'spares']) keep[k] = (keep[k] || []).concat(o[k] || []);
      keep.valueHistory = (keep.valueHistory || []).concat(o.valueHistory || []).sort((x, y) => x.date.localeCompare(y.date));
      for (const f of [...STRING_FIELDS, ...MONEY_FIELDS]) {
        if (f === 'notes' || f === 'name') continue;
        const empty = keep[f] === '' || keep[f] === null || keep[f] === undefined;
        if (empty && o[f] !== '' && o[f] !== null && o[f] !== undefined) keep[f] = o[f];
      }
      if (o.notes && !String(keep.notes || '').includes(o.notes)) keep.notes = cleanString([keep.notes, o.notes].filter(Boolean).join('\n'), MAX_STRING);
      keep.tags = [...new Set([...keep.tags, ...o.tags])];
      if (o.grab) keep.grab = true;
      for (const a of this.allAssets()) if (a.partOf === o.id) a.partOf = (keep.id === a.id || keep.partOf) ? '' : keep.id; // sets are one level deep
    }
    keep.updatedAt = nowIso();
    this.save();
    for (const o of others) this.deleteAsset(o.id);
    return keep;
  }
  /** Save the result of a recall check; matches already dismissed stay hidden. */
  saveRecallCheck(result) {
    const prev = this.data.recalls || {};
    const dismissed = Array.isArray(prev.dismissed) ? prev.dismissed : [];
    this.data.recalls = { checkedAt: nowIso(), checked: result.checked, skipped: result.skipped, errors: (result.errors || []).slice(0, 5), matches: result.matches.filter(m => !dismissed.includes(m.assetId + '|' + m.link)), dismissed };
    this.save();
    return this.data.recalls;
  }
  dismissRecall(assetId, link) {
    const r = this.data.recalls; if (!r) return;
    const key = assetId + '|' + link;
    if (!r.dismissed.includes(key)) r.dismissed.push(key);
    r.matches = r.matches.filter(m => m.assetId + '|' + m.link !== key);
    this.save();
  }
  deleteMany(ids) {
    let n = 0;
    for (const id of (ids || []).map(String)) if (this.deleteAsset(id)) n++;
    return n;
  }

  // ---------- spreadsheet import ----------
  /** Add items read from a spreadsheet. Duplicates: same name and serial number, or (with no
   *  serial) same name, location and purchase date. Saves once. */
  importItems(list, { skipDuplicates = true } = {}) {
    const key = (a) => {
      const n = String(a.name || '').trim().toLowerCase();
      return a.serial ? `${n}|s|${String(a.serial).trim().toLowerCase()}` : `${n}|${cleanLocation(a.location).toLowerCase()}|${cleanDate(a.purchaseDate)}`;
    };
    const have = new Set(this.allAssets().map(key));
    const res = { added: 0, duplicates: 0, names: [] };
    for (const it of (Array.isArray(list) ? list : []).slice(0, 20000)) {
      if (!it || !cleanString(it.name)) continue;
      const k = key(it);
      if (skipDuplicates && have.has(k)) { res.duplicates++; continue; }
      const st = STATUSES.find(x => x.toLowerCase() === String(it.status || '').trim().toLowerCase());
      const cond = CONDITIONS.find(x => x.toLowerCase() === String(it.condition || '').trim().toLowerCase());
      const a = this._normaliseAsset(Object.assign({}, it, { id: undefined, partOf: '', policyId: '', status: st || 'Owned', condition: cond || '', source: 'csv' }), null);
      if (a.currentValue !== null) a.valueHistory = [{ id: uid(), date: today(), value: a.currentValue, note: 'Imported from a spreadsheet' }];
      this.data.assets.push(a);
      this._learnLists(a);
      have.add(k);
      res.added++; if (res.names.length < 20) res.names.push(a.name);
    }
    this.save();
    return res;
  }

  // ---------- value over time ----------
  /** Add a dated valuation. If it's the newest one, it becomes the item's current value. */
  addValuation(id, v) {
    const a = this.getAsset(id);
    if (!a) throw new Error('Item not found');
    const date = cleanDate(v && v.date);
    const value = cleanMoney(v && v.value);
    if (!date) throw new Error('Enter the date of the valuation.');
    if (date > today()) throw new Error('The valuation date is in the future.');
    if (value === null) throw new Error('Enter the value in pounds, like 250 or 249.99.');
    const rec = { id: uid(), date, value, note: cleanString(v.note, 300) };
    a.valueHistory = (a.valueHistory || []).concat(rec).sort((x, y) => x.date.localeCompare(y.date));
    if (a.valueHistory[a.valueHistory.length - 1] === rec) a.currentValue = value;
    a.updatedAt = nowIso();
    this.save();
    return rec;
  }
  removeValuation(id, vid) {
    const a = this.getAsset(id);
    if (!a) throw new Error('Item not found');
    a.valueHistory = (a.valueHistory || []).filter(v => v.id !== vid);
    this.save();
  }

  // ---------- item sets: an item can be a part of one main item (one level only) ----------
  partsOf(id) { return this.allAssets().filter(a => a.partOf === id); }
  _checkPartOf(asset) {
    if (!asset.partOf) return;
    const main = this.getAsset(asset.partOf);
    if (!main || main.id === asset.id) { asset.partOf = ''; return; }
    if (main.partOf) throw new Error(`"${main.name}" is itself part of a set. Choose the main item of that set instead.`);
    if (this.partsOf(asset.id).length) throw new Error('This item has parts of its own, so it can\'t be part of another set.');
  }
  /** Make exactly these items the parts of `mainId` (items no longer listed stop being parts). */
  setParts(mainId, ids) {
    const main = this.getAsset(mainId);
    if (!main) throw new Error('Item not found');
    if (main.partOf) throw new Error(`"${main.name}" is part of another set, so it can't have parts.`);
    const want = new Set((Array.isArray(ids) ? ids : []).map(String).filter(id => id !== mainId));
    for (const id of want) {
      const a = this.getAsset(id);
      if (!a) continue;
      if (this.partsOf(id).length) throw new Error(`"${a.name}" has parts of its own, so it can't be part of this set.`);
    }
    for (const a of this.allAssets()) {
      if (want.has(a.id) && a.partOf !== mainId) { a.partOf = mainId; a.updatedAt = nowIso(); }
      else if (!want.has(a.id) && a.partOf === mainId) { a.partOf = ''; a.updatedAt = nowIso(); }
    }
    this.save();
    return this.partsOf(mainId).length;
  }
  /** ids plus the parts of any main item among them, without repeats. */
  withParts(ids) {
    const out = [];
    for (const id of ids) {
      if (!out.includes(id)) out.push(id);
      for (const p of this.partsOf(id)) if (!out.includes(p.id)) out.push(p.id);
    }
    return out;
  }

  duplicateAsset(id) {
    const src = this.getAsset(id);
    if (!src) throw new Error('Item not found');
    const copy = Object.assign({}, src, { id: undefined, serial: '', name: src.name + ' (copy)' });
    delete copy.id;
    const created = this._normaliseAsset(copy, null);
    created.photos = []; created.documents = []; created.service = [];
    (this.isVaultAsset(src) ? this.vault.assets : this.data.assets).push(created);
    this.save();
    return created;
  }

  // ---------- attachments ----------
  _assetDir(assetId) {
    if (!/^[0-9a-f-]{36}$/i.test(assetId)) throw new Error('Bad id');
    return path.join(this.attachDir, assetId);
  }

  /** What takes up space: totals by kind and the biggest files, each with what it belongs to (to open it and decide). */
  storageReport(limit = 30) {
    const size = (id, file) => { try { return fs.statSync(this.attachmentPath(id, file)).size; } catch (_) { return 0; } };
    const files = [], tot = { photos: 0, itemFiles: 0, documents: 0, data: 0, places: 0, backups: 0 };
    for (const a of this.allAssets()) {
      for (const p of a.photos || []) { const b = size(a.id, p.file); tot.photos += b; files.push({ bytes: b, name: p.name || p.file, what: 'Photo', owner: a.name, open: { item: a.id } }); }
      for (const r of a.documents || []) { const b = size(a.id, r.file); tot.itemFiles += b; files.push({ bytes: b, name: r.name || r.file, what: 'Receipt or manual', owner: a.name, open: { item: a.id } }); }
    }
    for (const e of this._libAll()) for (const f of e.files || []) { const b = size(e.id, f.file); tot[e.kind === 'data' ? 'data' : 'documents'] += b; files.push({ bytes: b, name: f.name || f.file, what: e.kind === 'data' ? 'Data' : 'Document', owner: e.title, open: { lib: e.id } }); }
    for (const [place, pe] of Object.entries(this.data.places || {})) for (const f of pe.files || []) { const b = size(pe.id, f.file); tot.places += b; files.push({ bytes: b, name: f.name || f.file, what: f.kind === 'video' ? 'Video of a place' : 'Photo of a place', owner: place, open: { place } }); }
    try { for (const f of fs.readdirSync(this.backupDir)) { try { tot.backups += fs.statSync(path.join(this.backupDir, f)).size; } catch (_) {} } } catch (_) {}
    files.sort((x, y) => y.bytes - x.bytes);
    const total = Object.values(tot).reduce((t, n) => t + n, 0);
    return { total, byKind: tot, count: files.length, biggest: files.slice(0, limit) };
  }
  attachmentPath(assetId, file) {
    const dir = this._assetDir(assetId);
    const p = path.resolve(dir, path.basename(file));
    if (!p.startsWith(path.resolve(dir) + path.sep)) throw new Error('Bad path');
    return p;
  }

  /** Write an attachment file for an item, encrypted with the right key. */
  _storeFile(asset, file, buffer, vaultFile) {
    fs.mkdirSync(this._assetDir(asset.id), { recursive: true });
    const keyId = (vaultFile || this.isVaultAsset(asset)) ? sec.KEY_VAULT : sec.KEY_MASTER;
    this._atomicWrite(this.attachmentPath(asset.id, file), this._seal(buffer, keyId));
  }

  /** Read an attachment (decrypted). Throws with code VAULT_LOCKED for vault files while the vault is locked. */
  readAttachment(assetId, file) {
    return this.readFileData(this.attachmentPath(assetId, file));
  }

  addPhoto(assetId, originalName, buffer) {
    const asset = this.getAsset(assetId);
    if (!asset) throw new Error('Item not found');
    const ext = (path.extname(originalName || '').toLowerCase()) || '.jpg';
    if (!IMAGE_EXT.has(ext)) throw new Error('Photos must be JPG, PNG, WebP or GIF');
    const id = uid();
    const file = id + ext;
    this._storeFile(asset, file, buffer);
    const rec = { id, file, name: safeFileName(originalName || file), addedAt: nowIso(), takenAt: takenAt(buffer) };
    asset.photos.push(rec);
    asset.updatedAt = nowIso();
    this.save();
    return rec;
  }

  addDocument(assetId, originalName, buffer, docType) {
    const asset = this.getAsset(assetId);
    if (!asset) throw new Error('Item not found');
    const ext = path.extname(originalName || '').toLowerCase();
    if (!DOC_EXT.has(ext)) throw new Error('Unsupported document type: ' + (ext || 'none'));
    const id = uid();
    const file = id + ext;
    this._storeFile(asset, file, buffer);
    const rec = {
      id, file, name: safeFileName(originalName),
      type: VIDEO_EXT.has(ext) ? 'Video' : DOC_TYPES.includes(docType) ? docType : 'Other', addedAt: nowIso()
    };
    asset.documents.push(rec);
    asset.updatedAt = nowIso();
    this.save();
    return rec;
  }

  removeAttachment(assetId, attId) {
    const asset = this.getAsset(assetId);
    if (!asset) throw new Error('Item not found');
    for (const key of ['photos', 'documents']) {
      const i = asset[key].findIndex(x => x.id === attId);
      if (i >= 0) {
        const [rec] = asset[key].splice(i, 1);
        if (rec.vault && !this.vault) { asset[key].splice(i, 0, rec); const e = new Error('Unlock the vault to delete this file.'); e.code = 'VAULT_LOCKED'; throw e; }
        try { fs.unlinkSync(this.attachmentPath(assetId, rec.file)); } catch (_) { /* already gone */ }
        if (this.vault) delete this.vault.fileMeta[rec.id];
        asset.updatedAt = nowIso();
        this.save();
        return true;
      }
    }
    return false;
  }

  setCoverPhoto(assetId, attId) {
    const asset = this.getAsset(assetId);
    if (!asset) throw new Error('Item not found');
    const i = asset.photos.findIndex(p => p.id === attId);
    if (i > 0) { const [p] = asset.photos.splice(i, 1); asset.photos.unshift(p); this.save(); }
    return asset;
  }

  // ---------- import from OpenSafe Capture (phone/tablet app) ----------
  _writeAttachment(asset, kind, p) {
    const typeExt = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'application/pdf': '.pdf' };
    let name = safeFileName(p.name || 'file');
    let ext = path.extname(name).toLowerCase();
    const allowed = kind === 'photo' ? IMAGE_EXT : DOC_EXT;
    if (!allowed.has(ext)) { ext = typeExt[p.type] || ''; name = name.replace(/\.[^.]*$/, '') + ext; }
    if (!allowed.has(ext)) throw new Error(`${p.name || 'file'}: unsupported file type`);
    const buf = Buffer.from(String(p.data || ''), 'base64');
    if (!buf.length) throw new Error(`${p.name || 'file'}: empty`);
    const id = uid();
    const file = id + ext;
    this._storeFile(asset, file, buf);
    const rec = { id, file, name, addedAt: nowIso() };
    if (kind === 'photo') rec.takenAt = cleanDate(p.takenAt) || takenAt(buf); // the phone sends the date, as shrinking a photo removes it
    if (p.id) rec.captureId = cleanString(p.id, 60);
    if (kind === 'photo') asset.photos.push(rec);
    else { rec.type = DOC_TYPES.includes(p.docType) ? p.docType : 'Receipt'; asset.documents.push(rec); }
    return rec;
  }

  /**
   * Import an export file made by OpenSafe Capture.
   * - New items are added (keeping the phone's id, so re-importing never duplicates).
   * - Items already imported: details edited on the PC are kept; empty details are
   *   filled from the phone; photos/receipts not seen before are added.
   */
  importCapture(obj) {
    if (!obj || obj.format !== 'opensafe-export' || !Array.isArray(obj.items)) {
      throw new Error('This file isn\'t an OpenSafe export. Export it from OpenSafe Capture on your phone or tablet.');
    }
    if (Number(obj.version) > 9) throw new Error('This file was made by a newer version of OpenSafe Capture. Update OpenSafe on this PC and try again.');
    const res = { added: 0, updated: 0, unchanged: 0, photos: 0, documents: 0, errors: [], names: [], changes: 0, changeLines: [], skippedChanges: [], services: 0, ticks: 0 };
    const touched = new Map(); // item id -> when it was last edited before this import (null for new items)
    for (const it of obj.items.slice(0, 10000)) {
      try {
        if (!it || typeof it !== 'object') continue;
        const id = typeof it.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(it.id) ? it.id.toLowerCase() : null;
        if (id && this.inBin(id)) { res.errors.push(`${cleanString(it.name, 200) || 'An item'}: it's in the deleted items bin on this PC. Restore it first if you want to keep it, then import again.`); continue; }
        let asset = id ? this.getAsset(id) : null;
        const incoming = this._normaliseAsset(Object.assign({}, it, { id: undefined, source: 'phone' }), null);
        let changed = false;
        const isNew = !asset;
        const before = asset ? asset.updatedAt : null;
        if (isNew) {
          asset = incoming;
          if (id) asset.id = id;
          if (typeof it.createdAt === 'string' && !Number.isNaN(Date.parse(it.createdAt))) asset.createdAt = new Date(it.createdAt).toISOString();
          asset.photos = []; asset.documents = []; asset.service = [];
          this.data.assets.push(asset);
          touched.set(asset.id, null);
          this._learnLists(asset);
          res.added++; res.names.push(asset.name);
        } else {
          for (const f of [...STRING_FIELDS, ...MONEY_FIELDS]) {
            const empty = asset[f] === '' || asset[f] === null || asset[f] === undefined;
            const has = incoming[f] !== '' && incoming[f] !== null && incoming[f] !== undefined;
            if (empty && has && !(f === 'name' && asset.name)) { asset[f] = incoming[f]; changed = true; }
          }
          if (!asset.tags.length && incoming.tags.length) { asset.tags = incoming.tags; changed = true; }
          // vehicle or boat details typed on the phone (export version 6): fill the empty ones
          const inD = incoming.details || {}, d = asset.details || { kind: '' };
          if (inD.kind && (!d.kind || d.kind === inD.kind)) {
            const merged = Object.assign({}, d, { kind: inD.kind });
            for (const [k, v] of Object.entries(inD)) if (k !== 'kind' && v && !merged[k]) { merged[k] = v; changed = true; }
            if (!d.kind) changed = true;
            asset.details = cleanDetails(merged);
          }
        }
        const seen = new Set([...asset.photos, ...asset.documents].map(x => x.captureId).filter(Boolean));
        for (const p of Array.isArray(it.photos) ? it.photos.slice(0, 100) : []) {
          if (p && p.id && seen.has(p.id)) continue;
          try { this._writeAttachment(asset, 'photo', p); res.photos++; changed = true; } catch (e) { res.errors.push(`${asset.name}: ${e.message}`); }
        }
        for (const d of Array.isArray(it.documents) ? it.documents.slice(0, 100) : []) {
          if (d && d.id && seen.has(d.id)) continue;
          try { this._writeAttachment(asset, 'document', d); res.documents++; changed = true; } catch (e) { res.errors.push(`${asset.name}: ${e.message}`); }
        }
        if (changed) { asset.updatedAt = nowIso(); if (!touched.has(asset.id)) touched.set(asset.id, before); }
        if (!isNew) { if (changed) res.updated++; else res.unchanged++; }
      } catch (e) {
        res.errors.push(String(e.message || e));
      }
    }
    if (Array.isArray(obj.updates)) this._applyPhoneUpdates(obj.updates, res, touched);
    if (Array.isArray(obj.tripTicks)) res.ticks = this._applyPhoneTicks(obj.tripTicks);
    if (Array.isArray(obj.projectChanges)) res.projects = this._applyPhoneProjects(obj.projectChanges);
    if (Array.isArray(obj.appointments)) res.appointments = this._applyPhoneAppointments(obj.appointments);
    this.save();
    return res;
  }

  /** Appointments added, changed or deleted on the phone (export version 9). New ones keep the phone's id, so the
   *  same file twice adds nothing twice; a change only wins if it was made after the last change on this PC; a change
   *  to an appointment that's since been deleted here is left out. */
  _applyPhoneAppointments(list) {
    const out = { added: 0, changed: 0, deleted: 0, skipped: 0 }, all = this.data.appointments = this.data.appointments || [];
    for (const x of list.slice(0, 1000)) {
      try {
        if (!x || !/^[0-9a-f-]{36}$/i.test(String(x.id))) { out.skipped++; continue; }
        const id = String(x.id).toLowerCase(), at = String(x.at || ''), old = all.find(a => a.id === id);
        if (old && at && at <= (old.updatedAt || old.createdAt || '')) { out.skipped++; continue; }
        if (x.deleted) { if (old) { this.data.appointments = all.filter(a => a !== old); out.deleted++; } else out.skipped++; continue; }
        if (!old && !x.created) { out.skipped++; continue; }
        const v = { date: x.date, time: x.time, endTime: x.endTime, title: x.title, where: x.where, notes: x.notes, questions: x.questions, bring: x.bring, caseName: x.caseName, remind: x.remind !== false };
        const a = old ? this.saveAppointment(Object.assign({ id, libraryId: old.libraryId }, v)) : this.saveAppointment(v);
        a.id = id; if (at) a.updatedAt = at; // the phone's time, so the same change sent again is skipped
        if (old) out.changed++; else out.added++;
      } catch (_) { out.skipped++; }
    }
    return out;
  }
  /** Project changes made on the phone (export version 8): steps ticked, steps added, spending added.
   *  Each added step or spending keeps the phone's id, so sending the same file twice adds nothing twice. */
  _applyPhoneProjects(list) {
    const P = require('./plan'), r = { ticks: 0, steps: 0, spend: 0, names: new Set() };
    const okId = (v) => /^[A-Za-z0-9_-]{6,40}$/.test(String(v || ''));
    for (const x of list.slice(0, 5000)) {
      if (!x || typeof x !== 'object') continue;
      const p = (this.data.projects || []).find(q => q.id === String(x.projectId)); if (!p) continue;
      const plan = p.plan;
      if (x.kind === 'tick') {
        const t = plan.tasks.find(k => k.id === String(x.taskId)); if (!t || t.done === !!x.done) continue;
        P.tickTask(plan, t.id, !!x.done, cleanDate(String(x.at || '').slice(0, 10)) || todayIso()); r.ticks++;
      } else if (x.kind === 'step') {
        const text = cleanString(x.text, 300); if (!text || !okId(x.id) || plan.tasks.some(k => k.id === x.id)) continue;
        plan.tasks.push({ id: String(x.id), text, due: cleanDate(x.due) || '', cost: 0, who: '', done: false, doneAt: '', node: '' }); r.steps++;
      } else if (x.kind === 'spend') {
        const amount = Math.round(Number(x.amount)); if (!okId(x.id) || !(amount > 0) || amount > 1e10 || plan.spend.some(s => s.id === x.id)) continue;
        plan.spend.push({ id: String(x.id), date: cleanDate(x.date) || todayIso(), text: cleanString(x.text, 200), amount, task: '' }); r.spend++;
      } else continue;
      p.plan = P.normPlan(plan, p.name); p.updatedAt = nowIso(); r.names.add(p.name);
    }
    return { ticks: r.ticks, steps: r.steps, spend: r.spend, names: [...r.names] };
  }
  /** Packing-list ticks made on the phone (export version 6). The phone's tick is the newer one, so it's applied as it is. */
  _applyPhoneTicks(list) {
    let n = 0;
    for (const x of list.slice(0, 20000)) {
      if (!x || typeof x !== 'object') continue;
      const t = (this.data.trips || []).find(tr => tr.id === String(x.tripId));
      if (!t) continue;
      const row = t.items.find(i => i.assetId === String(x.key)) || t.extras.find(e => e.id === String(x.key));
      if (!row) continue;
      const packed = !!x.packed || !!x.back, back = !!x.back;
      if (row.packed !== packed || row.back !== back) { row.packed = packed; row.back = back; n++; }
    }
    return n;
  }

  /**
   * Changes made on the phone by scanning an item's QR label (moved, lent, needs repair...).
   * Each change has its own id and is applied once. A change made on the phone before the
   * item was last edited on the PC is skipped, so a newer PC edit is never overwritten.
   * Every applied change is added to the item's notes as a dated line.
   */
  _applyPhoneUpdates(updates, res, touched) {
    const RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!Array.isArray(this.data.appliedUpdates)) this.data.appliedUpdates = [];
    const applied = new Set(this.data.appliedUpdates);
    const baseline = new Map();
    const list = updates.slice(0, 5000)
      .filter(u => u && typeof u === 'object' && RE.test(String(u.id)) && RE.test(String(u.itemId)) && !Number.isNaN(Date.parse(u.at)))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const ukd = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/London' });
    for (const u of list) {
      const uidL = String(u.id).toLowerCase();
      if (applied.has(uidL)) continue;
      const asset = this.getAsset(String(u.itemId).toLowerCase());
      const label = cleanString(u.itemName, 200) || 'Item ' + String(u.itemId).slice(0, 8);
      if (!asset && this.inBin(String(u.itemId).toLowerCase())) { res.skippedChanges.push(`${label}: it's in the deleted items bin. Restore it and import the file again to apply this change.`); continue; }
      if (!asset) {
        res.skippedChanges.push(this.data.vault && !this.vaultUnlocked()
          ? `${label}: not found. If it's in the vault, unlock the vault and import the file again.`
          : `${label}: not found on this PC.`);
        continue;
      }
      if (!baseline.has(asset.id)) baseline.set(asset.id, touched.has(asset.id) ? touched.get(asset.id) : asset.updatedAt);
      const base = baseline.get(asset.id);
      const c = (u.changes && typeof u.changes === 'object') ? u.changes : {};
      const files = [...(Array.isArray(u.photos) ? u.photos.slice(0, 100).map(p => ['photo', p]) : []), ...(Array.isArray(u.documents) ? u.documents.slice(0, 100).map(d => ['document', d]) : [])];
      const stale = !!(base && Date.parse(base) > Date.parse(u.at));
      // A service logged on the phone (export version 6) is a new entry in the service log, so it's added even if the item was edited since.
      const svc = u.kind === 'service' && u.service && typeof u.service === 'object' ? u.service : null;
      if (svc) {
        const rec = { id: uidL, date: cleanDate(svc.date) || String(u.at).slice(0, 10), type: cleanString(svc.type, 60) || 'Service', description: cleanString(svc.description, 2000), cost: cleanMoney(svc.cost), by: cleanString(svc.by, 120), mileage: cleanString(svc.mileage, 30), nextDueDate: cleanDate(svc.nextDueDate), source: 'phone' };
        if (!asset.service.some(s => s.id === rec.id)) { asset.service.push(rec); asset.service.sort((a, b) => b.date.localeCompare(a.date)); res.services++; }
        const det = asset.details || {};
        // the reading and the next MOT or service date go on the vehicle's details too, unless the PC already has a later one
        if (det.kind && rec.mileage) {
          const k = det.kind === 'boat' ? 'engineHours' : 'mileage', num = (v) => Number(String(v || '').replace(/[^\d.]/g, ''));
          if (!det[k] || num(rec.mileage) > num(det[k])) det[k] = cleanString(rec.mileage, 20);
        }
        if (det.kind && rec.nextDueDate) {
          const k = /^mot\b/i.test(rec.type) && det.kind === 'vehicle' ? 'motDue' : /road\s*tax/i.test(rec.type) && det.kind === 'vehicle' ? 'taxDue' : /service/i.test(rec.type) ? 'serviceDue' : '';
          if (k && (!det[k] || rec.nextDueDate > det[k])) det[k] = rec.nextDueDate;
        }
        if (det.kind) asset.details = cleanDetails(det);
      }
      if (stale && !files.length && !svc) {
        res.skippedChanges.push(`${asset.name}: "${cleanString(u.summary, 200) || 'change'}" was made on the phone before the item was last edited on this PC, so it wasn't applied.`);
        applied.add(uidL); this.data.appliedUpdates.push(uidL);
        continue;
      }
      if (stale && Object.keys(c).length) res.skippedChanges.push(`${asset.name}: details from "${cleanString(u.summary, 200) || 'change'}" are older than your last edit on this PC, so only its photos and receipts were added.`);
      if (!stale) {
        if (typeof c.location === 'string') asset.location = cleanLocation(c.location);
        for (const f of ['lentTo', 'lentContact', 'soldTo']) if (typeof c[f] === 'string') asset[f] = cleanString(c[f], 200);
        for (const f of ['lentDate', 'dueBack', 'soldDate']) if (typeof c[f] === 'string') asset[f] = cleanDate(c[f]);
        if (c.soldPrice !== undefined) asset.soldPrice = cleanMoney(c.soldPrice);
        if (typeof c.status === 'string' && STATUSES.includes(c.status)) asset.status = c.status;
        // details changed on the phone (Edit details): only the ones sent, and only when the PC hasn't changed the item since
        for (const f of ['name', 'category', 'brand', 'model', 'serial', 'barcode', 'supplier', 'owner']) if (typeof c[f] === 'string' && (f !== 'name' || c[f].trim())) asset[f] = cleanString(c[f], 200);
        for (const f of ['purchaseDate', 'warrantyExpiry', 'returnUntil']) if (typeof c[f] === 'string') asset[f] = cleanDate(c[f]);
        for (const f of ['purchasePrice', 'currentValue']) if (c[f] !== undefined) asset[f] = cleanMoney(c[f]);
        if (c.mileage !== undefined && asset.details && (asset.details.kind === 'vehicle' || asset.details.kind === 'boat')) { const k = asset.details.kind === 'boat' ? 'engineHours' : 'mileage'; asset.details = cleanDetails(Object.assign({}, asset.details, { [k]: cleanString(c.mileage, 20) })); }
      }
      const seen = new Set([...asset.photos, ...asset.documents].map(x => x.captureId).filter(Boolean));
      for (const [kind, f] of files) {
        if (!f || (f.id && seen.has(String(f.id)))) continue;
        try { this._writeAttachment(asset, kind, f); if (kind === 'photo') res.photos++; else res.documents++; } catch (e) { res.errors.push(`${asset.name}: ${e.message}`); }
      }
      const summary = cleanString(u.summary, 300) || 'Updated';
      const note = cleanString(u.note, 1000);
      const line = `${ukd(u.at)} (phone): ${summary}${note ? ' (' + note + ')' : ''}`;
      const joined = (asset.notes ? asset.notes + '\n' : '') + line;
      asset.notes = joined.length > MAX_STRING ? joined.slice(joined.length - MAX_STRING) : joined; // keep the newest lines
      asset.updatedAt = nowIso();
      this._learnLists(asset);
      applied.add(uidL); this.data.appliedUpdates.push(uidL);
      res.changes++; res.changeLines.push(`${asset.name}: ${summary}`);
    }
    if (this.data.appliedUpdates.length > 20000) this.data.appliedUpdates = this.data.appliedUpdates.slice(-20000);
  }

  // ---------- upkeep: jobs that come round again, fill-ups, meter readings, spares ----------
  _upkeepClean(list, x, old) {
    const num = (v) => { const n = Number(String(v ?? '').replace(/[^\d.]/g, '')); return String(v ?? '').trim() !== '' && Number.isFinite(n) ? n : null; };
    const id = (old && old.id) || uid();
    if (list === 'jobs') {
      const unit = ['day', 'week', 'month', 'year'].includes(x.unit) ? x.unit : 'month';
      const every = num(x.every), miles = num(x.miles);
      const j = { id, name: cleanString(x.name, 80), every: every ? Math.min(Math.round(every), 1000) : null, unit, miles: miles ? Math.round(miles) : null,
        next: cleanDate(x.next), nextMiles: num(x.nextMiles) !== null ? Math.round(num(x.nextMiles)) : null, notes: cleanString(x.notes, 1000), lastDone: cleanDate(x.lastDone ?? (old && old.lastDone)) };
      if (!j.name) throw new Error('Give the job a name, for example "Service" or "Flea treatment".');
      if (!j.every && !j.miles) throw new Error('Say how often: every so many days, weeks, months or years, or every so many miles.');
      return j;
    }
    if (list === 'fuel') {
      const f = { id, date: cleanDate(x.date) || todayIso(), litres: num(x.litres), cost: cleanMoney(x.cost), mileage: num(x.mileage), full: x.full === undefined ? true : x.full === true || x.full === 'on' || x.full === 'true', where: cleanString(x.where, 80) };
      if (!f.litres && f.cost === null) throw new Error('Enter the litres or the cost.');
      return f;
    }
    if (list === 'readings') {
      const r = { id, date: cleanDate(x.date) || todayIso(), value: num(x.value), note: cleanString(x.note, 200) };
      if (r.value === null) throw new Error('Enter the reading.');
      return r;
    }
    if (list === 'spares') {
      const sp = { id, name: cleanString(x.name, 120), partNo: cleanString(x.partNo, 80), qty: num(x.qty) !== null ? Math.round(num(x.qty)) : 1, where: cleanString(x.where, 120), notes: cleanString(x.notes, 500) };
      if (!sp.name) throw new Error('What is the part?');
      return sp;
    }
    throw new Error('Unknown list');
  }
  /** Add or change an entry in an item's jobs, fuel, readings or spares. */
  saveUpkeep(assetId, list, entry) {
    const a = this.getAsset(assetId); if (!a) throw new Error('Item not found');
    a[list] = Array.isArray(a[list]) ? a[list] : [];
    const old = entry && entry.id ? a[list].find(x => x.id === entry.id) : null;
    const rec = this._upkeepClean(list, entry || {}, old);
    if (old) a[list][a[list].indexOf(old)] = rec; else a[list].push(rec);
    if (list === 'fuel' || list === 'readings') a[list].sort((p, q) => (p.date + (p.mileage || 0)).localeCompare(q.date + (q.mileage || 0)));
    if (list === 'fuel' && rec.mileage) this._bumpMileage(a, rec.mileage);
    a.updatedAt = nowIso();
    this.save();
    return rec;
  }
  deleteUpkeep(assetId, list, id) {
    const a = this.getAsset(assetId); if (!a) throw new Error('Item not found');
    a[list] = (a[list] || []).filter(x => x.id !== id); a.updatedAt = nowIso(); this.save(); return true;
  }
  _bumpMileage(a, miles) {
    const det = a.details || {}; if (det.kind !== 'vehicle' && det.kind !== 'boat') return;
    const k = det.kind === 'boat' ? 'engineHours' : 'mileage', now = Number(String(det[k] || '').replace(/[^\d.]/g, '')) || 0;
    if (miles > now) { det[k] = String(Math.round(miles)); a.details = cleanDetails(det); }
  }
  /** A job done: it goes in the service log, and the next one is worked out from today (and the mileage). */
  doneJob(assetId, jobId, done = {}) {
    const a = this.getAsset(assetId); if (!a) throw new Error('Item not found');
    const j = (a.jobs || []).find(x => x.id === jobId); if (!j) throw new Error('Job not found');
    const date = cleanDate(done.date) || todayIso();
    const miles = Number(String(done.mileage ?? '').replace(/[^\d.]/g, '')) || null;
    const step = { day: (d, n) => addDaysIso(d, n), week: (d, n) => addDaysIso(d, n * 7), month: (d, n) => addMonthsIso(d, n), year: (d, n) => addMonthsIso(d, n * 12) };
    j.lastDone = date;
    j.next = j.every ? step[j.unit](date, j.every) : '';
    if (j.miles && miles) j.nextMiles = Math.round(miles + j.miles);
    if (miles) this._bumpMileage(a, miles);
    a.service.push({ id: uid(), date, type: j.name, description: cleanString(done.notes, 2000), cost: cleanMoney(done.cost), by: cleanString(done.by, 120), mileage: miles ? String(Math.round(miles)) : '', nextDueDate: j.next });
    a.service.sort((p, q) => q.date.localeCompare(p.date));
    a.updatedAt = nowIso();
    this.save();
    return j;
  }

  // ---------- service log ----------
  saveService(assetId, entry) {
    const asset = this.getAsset(assetId);
    if (!asset) throw new Error('Item not found');
    const rec = {
      id: entry.id || uid(),
      date: cleanDate(entry.date) || new Date().toISOString().slice(0, 10),
      type: cleanString(entry.type, 60) || 'Service',
      description: cleanString(entry.description, 2000),
      cost: cleanMoney(entry.cost),
      by: cleanString(entry.by, 120),
      mileage: cleanString(entry.mileage, 30),
      nextDueDate: cleanDate(entry.nextDueDate)
    };
    const i = asset.service.findIndex(s => s.id === rec.id);
    if (i >= 0) asset.service[i] = rec; else asset.service.push(rec);
    asset.service.sort((a, b) => b.date.localeCompare(a.date));
    asset.updatedAt = nowIso();
    this.save();
    return rec;
  }

  deleteService(assetId, serviceId) {
    const asset = this.getAsset(assetId);
    if (!asset) throw new Error('Item not found');
    asset.service = asset.service.filter(s => s.id !== serviceId);
    this.save();
  }

  // ---------- settings & lists ----------
  updateSettings(patch) {
    const s = this.data.settings;
    if (patch.reminderDays !== undefined) {
      const n = parseInt(patch.reminderDays, 10);
      if (Number.isFinite(n) && n >= 1 && n <= 365) s.reminderDays = n;
    }
    if (patch.phoneLinkEnabled !== undefined) s.phoneLinkEnabled = !!patch.phoneLinkEnabled;
    if (patch.phonePort !== undefined) {
      const p = parseInt(patch.phonePort, 10);
      if (p >= 1024 && p <= 65535) s.phonePort = p;
    }
    if (patch.phoneToken !== undefined) s.phoneToken = cleanString(patch.phoneToken, 100);
    if (patch.depreciation && typeof patch.depreciation === 'object') {
      const d = {};
      for (const [cat, v] of Object.entries(patch.depreciation)) {
        if (v === '' || v === null || v === undefined) continue;
        const n = Number(String(v).replace('%', '').trim());
        if (!Number.isFinite(n) || n <= 0 || n >= 100) throw new Error(`${cat}: enter a percentage between 0 and 100, or leave it blank.`);
        d[cleanString(cat, 200)] = Math.round(n * 10) / 10;
      }
      s.depreciation = d;
    }
    this.save();
    return s;
  }

  setLists(categories, locations) {
    const tidy = (arr) => [...new Set(arr.map(c => cleanString(c, 60)).filter(Boolean))];
    if (Array.isArray(categories) && tidy(categories).length) this.data.categories = tidy(categories);
    const tidyLoc = (arr) => [...new Set(arr.map(cleanLocation).filter(Boolean))];
    if (Array.isArray(locations) && tidyLoc(locations).length) this.data.locations = tidyLoc(locations);
    this.save();
  }

  // ---------- derived ----------
  reminders(today = new Date(), lookAheadDays) {
    const days = lookAheadDays || this.data.settings.reminderDays;
    const t0 = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const diff = (d) => Math.round((Date.parse(d + 'T00:00:00Z') - t0) / 86400000);
    const out = [];
    for (const a of this.allAssets()) {
      if (GONE.includes(a.status)) continue;
      if (a.status === 'Borrowed' && a.returnBy) {
        const n = diff(a.returnBy);
        if (n <= days) out.push({ assetId: a.id, assetName: a.name, kind: 'Give back' + (a.borrowedFrom ? ` to ${a.borrowedFrom}` : ''), date: a.returnBy, daysLeft: n, source: 'item' });
      }
      if (a.returnUntil) { // the last day the shop takes it back (a change of mind, or online within 14 days)
        const n = diff(a.returnUntil);
        if (n <= Math.min(days, 14) && n >= -1) out.push({ assetId: a.id, assetName: a.name, kind: 'Last day to return it' + (a.supplier ? ` to ${a.supplier}` : ''), date: a.returnUntil, daysLeft: n, source: 'item' });
      }
      if (a.warrantyExpiry) {
        const n = diff(a.warrantyExpiry);
        if (n <= days && n >= -30) out.push({ assetId: a.id, assetName: a.name, kind: 'Warranty', date: a.warrantyExpiry, daysLeft: n, source: 'item' });
      }
      const det = a.details || {};
      const dueLabels = { motDue: 'MOT', taxDue: 'Road tax', serviceDue: 'Service' };
      for (const [k, label] of Object.entries(dueLabels)) {
        if (!det[k]) continue;
        const n = diff(det[k]);
        if (n <= days) out.push({ assetId: a.id, assetName: a.name, kind: label, date: det[k], daysLeft: n, source: 'item' });
      }
      if (a.status === 'Lent out' && a.dueBack) {
        const n = diff(a.dueBack);
        if (n <= days) out.push({ assetId: a.id, assetName: a.name, kind: 'Due back' + (a.lentTo ? ` from ${a.lentTo}` : ''), date: a.dueBack, daysLeft: n, source: 'item' });
      }
      // jobs that come round again: by date, and by mileage (within 500 miles, shown as due today)
      const odo = Number(String(det.mileage || det.engineHours || '').replace(/[^\d.]/g, '')) || 0;
      for (const j of a.jobs || []) {
        if (j.next) { const n = diff(j.next); if (n <= days) out.push({ assetId: a.id, assetName: a.name, kind: j.name, date: j.next, daysLeft: n, source: 'job', jobId: j.id }); }
        if (j.nextMiles && odo && j.nextMiles - odo <= (det.kind === 'boat' ? 10 : 500)) out.push({ assetId: a.id, assetName: a.name, kind: `${j.name} at ${j.nextMiles.toLocaleString('en-GB')} ${det.kind === 'boat' ? 'hours' : 'miles'} (now ${odo.toLocaleString('en-GB')})`, date: new Date(t0).toISOString().slice(0, 10), daysLeft: 0, source: 'job', jobId: j.id });
      }
      // only the latest entry's next-due counts per service type
      const latestByType = new Map();
      for (const s of a.service) {
        const k = (s.type || '').toLowerCase();
        if (!latestByType.has(k) || s.date > latestByType.get(k).date) latestByType.set(k, s);
      }
      for (const s of latestByType.values()) {
        if (!s.nextDueDate) continue;
        const n = diff(s.nextDueDate);
        if (n <= days) out.push({ assetId: a.id, assetName: a.name, kind: s.type || 'Service', date: s.nextDueDate, daysLeft: n });
      }
    }
    const libAll = [...(this.data.library || []), ...((this.vault && this.vault.library) || [])];
    for (const e of libAll) {
      if (!e.sent || !e.expectBy || e.replyDone || this._replyTo(e, libAll)) continue;
      const n = diff(e.expectBy);
      if (n <= days) out.push({ libraryId: e.id, libraryKind: e.kind, assetName: e.title + (e.from ? ` (to ${e.from})` : ''), kind: n < 0 ? 'No reply yet' : 'Reply expected', date: e.expectBy, daysLeft: n });
    }
    for (const e of libAll) { // things that run out: a renewal takes time, so at least 60 days' warning
      if (!e.expires || e.renewed) continue;
      const n = diff(e.expires);
      if (n <= Math.max(days, 60) && n >= -60) out.push({ libraryId: e.id, libraryKind: e.kind, assetName: e.title + (e.from ? ` (${e.from})` : ''), kind: n < 0 ? 'Expired' : 'Expires', date: e.expires, daysLeft: n });
    }
    for (const e of libAll) {
      if (!e.actBy || e.actDone) continue;
      const n = diff(e.actBy);
      if (n <= days) out.push({ libraryId: e.id, libraryKind: e.kind, assetName: e.title + (e.from ? ` (${e.from})` : ''), kind: e.call ? (n < 0 ? 'Promised on a call, not done' : 'Promised on a call') : 'Reply or act by', date: e.actBy, daysLeft: n });
    }
    const cm = require('./complaints');
    for (const c of this.data.complaints || []) {
      if (c.closedOn) continue;
      const st = cm.status(c, new Date(t0).toISOString().slice(0, 10));
      const cur = st.steps[st.current];
      if (cur && cur.state === 'waiting' && cur.dueReply) { const n = diff(cur.dueReply); if (n <= days) out.push({ complaintId: c.id, caseName: c.caseName, assetName: `${c.title}${c.org ? ' (' + c.org + ')' : ''}: ${cur.name}`, kind: 'Complaint reply due', date: cur.dueReply, daysLeft: n }); }
      if (st.next && st.next.startBy) { const n = diff(st.next.startBy); if (n <= days && n >= -30) out.push({ complaintId: c.id, caseName: c.caseName, assetName: `${c.title}${c.org ? ' (' + c.org + ')' : ''}`, kind: `Last day for: ${st.next.name}`, date: st.next.startBy, daysLeft: n }); }
    }
    for (const r of ((this.data.budget || {}).regular || [])) {
      if (!r.renews) continue;
      const n = diff(r.renews);
      if (n <= days && n >= -30) out.push({ regularId: r.id, assetName: r.name, kind: 'Contract ends — check the price', date: r.renews, daysLeft: n });
      // and four weeks before, while there's still time to switch before it renews
      const early = addDaysIso(r.renews, -28), ne = diff(early);
      if (ne <= days && ne >= -28 && n > 0) out.push({ regularId: r.id, assetName: r.name, kind: `Look for a better deal (contract ends ${new Date(r.renews + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })})`, date: early, daysLeft: ne });
    }
    for (const p of this.data.policies || []) {
      if (!p.renewalDate) continue;
      const n = diff(p.renewalDate);
      if (n <= days && n >= -60) out.push({ policyId: p.id, assetName: `${p.insurer || 'Insurance'}${p.type ? ' (' + p.type + ')' : ''}`, kind: 'Insurance renewal', date: p.renewalDate, daysLeft: n });
    }
    { // steps with a date, on projects and on the Plan tab of cases
      const add = (plan, base) => { for (const t of (plan && plan.tasks) || []) { if (t.done || !t.due) continue; const n = diff(t.due); if (n <= days) out.push(Object.assign({ assetName: `${t.text} (${base.label})`, kind: n < 0 ? 'Step overdue' : 'Step due', date: t.due, daysLeft: n }, base.ref)); } };
      for (const p of this.data.projects || []) if (p.status !== 'Done') add(p.plan, { label: p.name, ref: { projectId: p.id } });
      for (const m of this.data.caseList || []) if (m.plan) add(m.plan, { label: m.name, ref: { caseName: m.name, casePlan: true } });
    }
    { // benefits and pensions: the review, the end of the award, and a payment that didn't arrive
      const A = require('./awards'), txs = ((this.data.budget || {}).transactions) || [], todayS = new Date(t0).toISOString().slice(0, 10);
      for (const a of this.data.awards || []) {
        if (a.review) { const n = diff(a.review); if (n <= Math.max(days, 60) && n >= -30) out.push({ awardId: a.id, assetName: `${a.name}${a.payer ? ' (' + a.payer + ')' : ''}`, kind: 'Award review', date: a.review, daysLeft: n }); }
        if (a.to) { const n = diff(a.to); if (n <= Math.max(days, 90) && n >= -30) out.push({ awardId: a.id, assetName: `${a.name}${a.payer ? ' (' + a.payer + ')' : ''}`, kind: 'Award ends: renew or ask what happens next', date: a.to, daysLeft: n }); }
        const c = A.check(a, txs, todayS), miss = c.expected.filter(x => x.state === 'missing').slice(-1)[0];
        if (miss && diff(miss.date) >= -45) out.push({ awardId: a.id, assetName: `${a.name}: due ${new Date(miss.date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}, not in your statements`, kind: 'Payment missing', date: miss.date, daysLeft: diff(miss.date) });
      }
    }
    for (const a of this.data.appointments || []) { // your own appointments: from a week before
      if (a.remind === false) continue; const n = diff(a.date);
      if (n <= Math.min(days, 7) && n >= 0) out.push({ appointmentId: a.id, assetName: `${a.title}${a.time ? ' at ' + a.time : ''}${a.where ? ', ' + a.where : ''}`, kind: 'Appointment', date: a.date, daysLeft: n });
    }
    { // a statement to import: an account whose latest payment is over a month old (but used in the last 4 months)
      const last = {};
      for (const t of ((this.data.budget || {}).transactions) || []) { if (t.importId === 'phone') continue; const a = t.account || 'Account'; if (!last[a] || t.date > last[a]) last[a] = t.date; }
      const acc = ((this.data.budget || {}).accounts) || {};
      for (const [a, d] of Object.entries(last)) {
        if ((acc[a] || {}).noReminder || (acc[a] || {}).kind === 'closed') continue;
        const due = addDaysIso(d, 31), n = diff(due);
        if (n <= days && n >= -90) out.push({ statement: true, account: a, assetName: `${a} (its latest statement ends ${new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })})`, kind: 'Import a statement', date: due, daysLeft: n });
      }
    }
    // The same thing twice (an MOT date on the vehicle and the MOT's next-due date in its service log): show it once.
    const seenR = new Set();
    return out.filter(r => { if (!r.assetId) return true; const k = r.assetId + '|' + r.kind.toLowerCase() + '|' + r.date; if (seenR.has(k)) return false; seenR.add(k); return true; })
      .sort((x, y) => x.daysLeft - y.daysLeft);
  }

  // ---------- Bills & budget ----------
  /** The budget data, created with the standard categories the first time. Money is in pence. */
  budget() {
    const B = require('./budget');
    if (!this.data.budget || typeof this.data.budget !== 'object') this.data.budget = {};
    const b = this.data.budget;
    if (!Array.isArray(b.categories) || !b.categories.length) b.categories = B.DEFAULT_CATEGORIES.map(c => Object.assign({}, c));
    for (const k of ['rules', 'transactions', 'regular', 'imports', 'goals']) if (!Array.isArray(b[k])) b[k] = [];
    // 2.20 filed "Savings" as a transfer; savings now have their own kind so they can be counted as saved
    for (const c of b.categories) if (c.name === 'Savings' && c.kind === 'transfer' && !b.savingsKindSet) c.kind = 'savings';
    b.savingsKindSet = true;
    if (!b.maps || typeof b.maps !== 'object') b.maps = {};
    if (!b.accounts || typeof b.accounts !== 'object') b.accounts = {};
    if (!Array.isArray(b.ignored)) b.ignored = [];
    for (const k of ['debts', 'other', 'netWorth', 'savingsMade', 'dismissed', 'receiptsWaiting', 'phoneSpends']) if (!Array.isArray(b[k])) b[k] = [];
    // well-known shops (src/shops.js): fill in payments already here with no category, once per list change
    if (b.shopsV !== SHOPS_V) { b.shopsV = SHOPS_V; let n = 0; for (const t of b.transactions) if (!t.categoryId && !t.billId && !t.goalId && !(t.splits || []).length) { const c = this._shopCat(t, b); if (c) { t.categoryId = c; n++; } } if (n) { b.shopsFilled = (b.shopsFilled || 0) + n; this.save(); } }
    b.settings = Object.assign({ monthStart: { day: 1, weekend: '' }, buffer: 0, everyday: true, style: 'categories', flexLimit: 0, debtExtra: 0, debtOrder: 'avalanche', belongings: true }, b.settings || {});
    return b;
  }
  /** The category for a payment to a well-known shop (Tesco, Asda, Morrisons, Shell…), by its standard name, or ''. Money in is left alone. */
  _shopCat(t, b) {
    if (!(t.amount < 0)) return '';
    const name = require('./shops').shopCategory(t.description); if (!name) return '';
    const c = (b || this.budget()).categories.find(x => x.name.toLowerCase() === name.toLowerCase() && x.kind === 'spend');
    return c ? c.id : '';
  }
  _budgetCat(id) { return id && this.budget().categories.some(c => c.id === id) ? id : ''; }
  saveBudgetCategories(list) {
    const b = this.budget();
    const seen = new Set();
    const B = require('./budget');
    const nowKey = B.periodOf(todayIso(), b.settings.monthStart);
    const out = (Array.isArray(list) ? list : []).map(c => { const id = c.id && /^[a-z0-9]{1,20}$/i.test(c.id) ? c.id : 'c' + uid().slice(0, 8); const was = b.categories.find(x => x.id === id) || {};
      const n = { id, name: cleanString(c.name, 60), limit: Math.max(0, Math.round(Number(c.limit) || 0)), kind: ['income', 'transfer', 'savings'].includes(c.kind) ? c.kind : 'spend' };
      // carry-over counts from the period it was turned on in
      if (c.rollover && n.kind === 'spend') { n.rollover = true; n.rolloverFrom = was.rollover && was.rolloverFrom ? was.rolloverFrom : nowKey; }
      return n; })
      .filter(c => c.name && !seen.has(c.name.toLowerCase()) && seen.add(c.name.toLowerCase())).slice(0, 80);
    if (!out.length) throw new Error('Keep at least one category.');
    const ids = new Set(out.map(c => c.id));
    for (const t of b.transactions) if (t.categoryId && !ids.has(t.categoryId)) t.categoryId = '';
    b.rules = b.rules.filter(r => ids.has(r.categoryId));
    for (const r of b.regular) if (r.categoryId && !ids.has(r.categoryId)) r.categoryId = '';
    b.categories = out;
    this.save();
    return b.categories;
  }
  saveBudgetSettings(input) {
    const b = this.budget();
    const ms = input && input.monthStart || {};
    const day = ms.day === 'last' ? 'last' : Math.max(1, Math.min(28, Math.round(Number(ms.day) || 1)));
    const prev = b.settings || {}, has = (k) => input && Object.prototype.hasOwnProperty.call(input, k);
    b.settings = { monthStart: has('monthStart') ? { day, weekend: ['before', 'after'].includes(ms.weekend) ? ms.weekend : '' } : prev.monthStart,
      buffer: has('buffer') ? Math.max(0, Math.round(Number(input.buffer) || 0)) : prev.buffer || 0,
      everyday: has('everyday') ? input.everyday !== false : prev.everyday !== false,
      style: has('style') ? (input.style === 'flex' ? 'flex' : 'categories') : prev.style || 'categories',
      flexLimit: has('flexLimit') ? Math.max(0, Math.round(Number(input.flexLimit) || 0)) : prev.flexLimit || 0,
      debtExtra: has('debtExtra') ? Math.max(0, Math.round(Number(input.debtExtra) || 0)) : prev.debtExtra || 0,
      debtOrder: has('debtOrder') ? (input.debtOrder === 'snowball' ? 'snowball' : 'avalanche') : prev.debtOrder || 'avalanche',
      belongings: has('belongings') ? input.belongings !== false : prev.belongings !== false };
    this.save();
    return b.settings;
  }
  /** What kind of account each imported account is, and whether it counts in the forecast. */
  saveBudgetAccount(name, input) {
    const b = this.budget(), key = cleanString(name, 60);
    if (!key) throw new Error('Account not found');
    const kind = ['current', 'savings', 'credit'].includes(input && input.kind) ? input.kind : 'current';
    b.accounts[key] = { kind, forecast: kind === 'current' && !(input && input.forecast === false) };
    if (input && input.remind === false) b.accounts[key].noReminder = true; // no "Import a statement" reminder for it
    this.save();
    return b.accounts[key];
  }
  // ----- debts, and other savings and assets (for net worth) -----
  saveDebt(input) {
    const b = this.budget();
    const ex = input && input.id ? b.debts.find(d => d.id === input.id) : null;
    if (input && input.id && !ex) throw new Error('Not found');
    const apr = Number(input.apr);
    const d = { id: ex ? ex.id : uid(), name: cleanString(input.name, 80), kind: ['card', 'loan', 'overdraft', 'finance', 'other'].includes(input.kind) ? input.kind : 'other',
      balance: Math.max(0, Math.round(Number(input.balance) || 0)), apr: Number.isFinite(apr) && apr >= 0 && apr < 1000 ? Math.round(apr * 100) / 100 : 0,
      minimum: Math.max(0, Math.round(Number(input.minimum) || 0)), notes: cleanString(input.notes, 1000), asOf: cleanDate(input.asOf) || todayIso() };
    if (!d.name) throw new Error('Give it a name.');
    if (ex) Object.assign(ex, d); else b.debts.push(d);
    this.save();
    return ex || d;
  }
  deleteDebt(id) { const b = this.budget(); b.debts = b.debts.filter(d => d.id !== id); this.save(); }
  saveOther(input) {
    const b = this.budget();
    const ex = input && input.id ? b.other.find(o => o.id === input.id) : null;
    if (input && input.id && !ex) throw new Error('Not found');
    const o = { id: ex ? ex.id : uid(), name: cleanString(input.name, 80), kind: ['savings', 'isa', 'pension', 'investment', 'property', 'vehicle', 'owed', 'other'].includes(input.kind) ? input.kind : 'other',
      value: Math.round(Number(input.value) || 0), asOf: cleanDate(input.asOf) || todayIso(), notes: cleanString(input.notes, 500) };
    if (!o.name) throw new Error('Give it a name.');
    if (ex) Object.assign(ex, o); else b.other.push(o);
    this.save();
    return ex || o;
  }
  deleteOther(id) { const b = this.budget(); b.other = b.other.filter(o => o.id !== id); this.save(); }
  /** Keep one net worth figure per calendar month (the latest seen that month). Saves only when it changes. */
  recordNetWorth(month, n) {
    const b = this.budget();
    const e = b.netWorth.find(x => x.month === month);
    const v = { month, total: n.total, accounts: n.accounts, other: n.other, belongings: n.belongings, debts: n.debts };
    if (e && e.total === v.total && e.belongings === v.belongings && e.debts === v.debts) return false;
    if (e) Object.assign(e, v); else b.netWorth.push(v);
    b.netWorth.sort((x, y) => x.month.localeCompare(y.month));
    b.netWorth = b.netWorth.slice(-240);
    this.save();
    return true;
  }
  /** Split a transaction across categories. The parts must add up to the transaction; an empty list removes the split. */
  setTransactionSplits(id, splits) {
    const b = this.budget(), t = b.transactions.find(x => x.id === id);
    if (!t) throw new Error('Transaction not found');
    const list = (Array.isArray(splits) ? splits : []).map(x => ({ categoryId: this._budgetCat(x.categoryId), amount: Math.round(Number(x.amount)), note: cleanString(x.note, 120) })).filter(x => Number.isFinite(x.amount) && x.amount);
    if (!list.length) { delete t.splits; this.save(); return t; }
    if (list.length < 2) throw new Error('A split needs at least two parts.');
    if (list.some(x => Math.sign(x.amount) !== Math.sign(t.amount))) throw new Error('Each part should be money ' + (t.amount < 0 ? 'out' : 'in') + ', like the transaction.');
    const sum = list.reduce((a, x) => a + x.amount, 0);
    if (sum !== t.amount) throw new Error(`The parts add up to £${(Math.abs(sum) / 100).toFixed(2)}, but the transaction is £${(Math.abs(t.amount) / 100).toFixed(2)}.`);
    t.splits = list.slice(0, 20);
    t.categoryId = list[0].categoryId; // the largest part names it in lists
    t.categoryId = list.slice().sort((a, c) => Math.abs(c.amount) - Math.abs(a.amount))[0].categoryId;
    this.save();
    return t;
  }

  /**
   * After a review: 'keep' hides the bill from Ways to save for six months; 'cancel' ends it today
   * and notes what it saves a year (shown as savings you've made).
   */
  reviewRegular(id, action) {
    const B = require('./budget');
    const b = this.budget(), r = b.regular.find(x => x.id === id);
    if (!r) throw new Error('Not found');
    const today = todayIso();
    if (action === 'cancel') {
      r.ends = addDaysIso(today, -1); r.cancelled = today; // no more payments from today
      b.savingsMade.push({ id: uid(), date: today, name: r.name, perYear: r.amount * B.PER_YEAR[r.every || 'month'], what: 'Cancelled' });
    } else r.reviewed = today;
    this.save();
    return r;
  }
  /** Note a saving you made yourself (a cheaper deal, a cut-back), to count it. */
  addSavingMade(input) {
    const b = this.budget();
    const perYear = Math.round(Number(input && input.perYear) || 0);
    if (!perYear || perYear < 0) throw new Error('Enter what it saves a year.');
    const name = cleanString(input.name, 80); if (!name) throw new Error('Say what you changed.');
    b.savingsMade.push({ id: uid(), date: cleanDate(input.date) || todayIso(), name, perYear, what: cleanString(input.what, 40) || 'Changed' });
    this.save();
  }
  removeSavingMade(id) { const b = this.budget(); b.savingsMade = b.savingsMade.filter(x => x.id !== id); this.save(); }
  /** Hide one finding (a double charge that wasn't, a fee that's fine). */
  dismissFinding(key) { const b = this.budget(); const k = cleanString(key, 80); if (k && !b.dismissed.includes(k)) b.dismissed.push(k); b.dismissed = b.dismissed.slice(-1000); this.save(); }

  /** Stop suggesting a payment the finder thought was regular. */
  ignoreFound(key) { const b = this.budget(); const k = cleanString(key, 80).toLowerCase(); if (k && !b.ignored.includes(k)) b.ignored.push(k); b.ignored = b.ignored.slice(-500); this.save(); }

  /** Remember the columns you chose for a bank's file, so next month's goes straight through. */
  saveBankMap(bankId, headings, map) {
    const b = this.budget();
    b.maps[String(bankId).slice(0, 20)] = { headings: (headings || []).map(h => cleanString(h == null ? '' : h, 80)), map: Object.fromEntries(Object.entries(map || {}).filter(([k, v]) => /^[a-z]{2,10}$/.test(k) && Number.isInteger(v) && v >= 0 && v < 200)) };
    this.save();
  }
  /**
   * Add transactions from a bank file. Ones already imported (same bank, date, amount, description, and position among identical ones) are skipped.
   * New ones are put in a category by your rules, matched to your regular bills and income, and price changes are noted.
   */
  importTransactions(txs, { bank, account, loose, file } = {}) {
    const B = require('./budget');
    const b = this.budget();
    const have = new Set(b.transactions.map(t => t.key));
    // a PDF statement: the same date and amount counts as already in (one for one). If that one came from an
    // earlier read of a PDF for this account and you haven't changed it, its description is read again from this
    // one (so re-importing a statement after the reader improves tidies the descriptions and keeps the categories)
    let refreshed = 0;
    if (loose) {
      const pdfImp = new Set((b.imports || []).filter(i => /\.pdf$/i.test(i.file || '')).map(i => i.id)), pool = new Map();
      for (const t of b.transactions) { const k = t.date + '|' + t.amount; if (!pool.has(k)) pool.set(k, []); pool.get(k).push(t); }
      for (const t of txs || []) {
        if (!t || !t.key || have.has(t.key)) continue;
        const list = pool.get(t.date + '|' + Math.round(t.amount)); if (!list || !list.length) continue;
        const i = Math.max(0, list.findIndex(x => (x.account || '') === cleanString(account, 60)));
        const old = list.splice(i, 1)[0]; have.add(t.key);
        const desc = cleanString(t.description, 300);
        if (desc && old.description !== desc && !old.edited && pdfImp.has(old.importId) && (old.account || '') === cleanString(account, 60)) { old.description = desc; old.type = cleanString(t.type, 60); refreshed++; }
      }
    }
    const imp = { id: uid(), at: nowIso(), bank: cleanString(bank, 20), account: cleanString(account, 60), file: cleanString(file, 120), added: 0 };
    const res = { added: 0, duplicates: 0, categorised: 0, matched: 0, priceChanges: [], importId: imp.id, refreshed };
    const fresh = [];
    for (const t of (Array.isArray(txs) ? txs : []).slice(0, 20000)) {
      if (!t || !t.key || have.has(t.key)) { res.duplicates++; continue; }
      have.add(t.key);
      const amount = Math.round(Number(t.amount));
      const date = cleanDate(t.date);
      if (!date || !Number.isFinite(amount)) continue;
      const n = { id: uid(), key: String(t.key).slice(0, 40), importId: imp.id, account: imp.account, date, amount, description: cleanString(t.description, 300), type: cleanString(t.type, 60), bankCategory: cleanString(t.bankCategory, 60), categoryId: '', billId: '', caseName: '', note: '' };
      if (Number.isFinite(t.balance)) n.balance = Math.round(t.balance);
      n.categoryId = B.categorise(n.description, b.rules) || this._shopCat(n, b); // your rules first, then well-known shops
      if (n.categoryId) res.categorised++;
      fresh.push(n);
    }
    fresh.sort((x, y) => x.date.localeCompare(y.date));
    res.oddDates = B.oddDates(fresh, todayIso()).slice(0, 20).map(t => ({ id: t.id, date: t.date, description: t.description, amount: t.amount }));
    const savingsCat = (b.categories.find(c => c.kind === 'savings') || {}).id || '';
    for (const n of fresh) {
      const g = n.amount < 0 && b.goals.find(x => !x.done && x.match && n.description.toLowerCase().includes(x.match.toLowerCase()));
      if (g) { n.goalId = g.id; res.toGoals = (res.toGoals || 0) + 1; if (!n.categoryId && savingsCat) { n.categoryId = savingsCat; res.categorised++; } }
    }
    for (const n of fresh) {
      const r = b.regular.find(x => B.matchesRegular(n, x));
      if (!r) continue;
      n.billId = r.id; res.matched++;
      if (!n.categoryId && r.categoryId) { n.categoryId = r.categoryId; res.categorised++; }
      if (!r.lastSeen || n.date >= r.lastSeen) {
        const ch = B.priceChange(r, n);
        if (ch && r.lastSeen) { r.history = (r.history || []).concat([ch]).slice(-50); r.amount = Math.abs(n.amount); res.priceChanges.push({ name: r.name, ...ch }); }
        r.lastSeen = n.date;
        // the payment has come, so the next one is due after it
        const day = Number(r.next ? r.next.slice(8, 10) : n.date.slice(8, 10));
        let guard = 0;
        while (r.next && r.next <= addDaysIso(n.date, 7) && guard++ < 60) r.next = B.step(r.next, r.every, day);
      }
    }
    b.transactions.push(...fresh);
    b.transactions.sort((x, y) => x.date.localeCompare(y.date));
    res.receipts = this._matchWaitingReceipts();
    imp.added = res.added = fresh.length;
    if (fresh.length) b.imports.push(imp);
    b.imports = b.imports.slice(-200);
    this.save();
    return res;
  }
  /**
   * Which of these are already in: the same key, or with `loose` (a PDF statement, whose descriptions differ
   * from the CSV's) the same date and amount, matched one for one so two equal payments on a day both count.
   */
  alreadyImported(txs, { loose } = {}) {
    const b = this.budget();
    const keys = new Set(b.transactions.map(t => t.key));
    const pool = {};
    if (loose) for (const t of b.transactions) { const k = t.date + '|' + t.amount; pool[k] = (pool[k] || 0) + 1; }
    const out = [];
    for (const t of txs || []) {
      if (keys.has(t.key)) { out.push(t); continue; }
      if (loose) { const k = t.date + '|' + Math.round(t.amount); if (pool[k] > 0) { pool[k]--; out.push(t); } }
    }
    return out;
  }
  /**
   * Spending receipts photographed in OpenSafe Capture (export version 6). Each receipt picture goes into Data
   * (folder "Receipts"). Cash: becomes a transaction in a "Cash" account, as no bank statement will show it.
   * Card: linked to the matching payment (same amount, within 4 days) once it's imported from a statement;
   * until then it waits, and each bank import tries again.
   */
  importPhoneSpending(list) {
    const b = this.budget();
    const res = { cash: 0, linked: 0, waiting: 0, skipped: 0, errors: [] };
    const seen = new Set(b.phoneSpends);
    for (const x of (Array.isArray(list) ? list : []).slice(0, 2000)) {
      try {
        if (!x || typeof x !== 'object' || !/^[0-9a-f-]{36}$/i.test(String(x.id))) continue;
        const id = String(x.id).toLowerCase();
        if (seen.has(id)) { res.skipped++; continue; }
        const pounds = cleanMoney(x.amount);
        if (!pounds || pounds <= 0) { res.errors.push(`${cleanString(x.shop, 80) || 'A receipt'}: no amount`); continue; }
        const amount = -Math.round(pounds * 100), date = cleanDate(x.date) || todayIso();
        const shop = cleanString(x.shop, 120), note = cleanString(x.note, 300);
        const cat = b.categories.find(c => c.name.toLowerCase() === cleanString(x.category, 60).toLowerCase());
        const ukd = new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
        let entryId = '';
        const r = x.receipt;
        if (r && r.data) {
          const e = this.saveLibraryEntry({ kind: 'data', title: `${shop || 'Receipt'}, ${ukd}, £${pounds.toFixed(2)}`, from: shop, docDate: date, folder: 'Receipts', notes: note, source: 'phone', phoneId: id });
          try { this.addLibraryFile(e.id, cleanString(r.name, 120) || 'receipt.jpg', Buffer.from(String(r.data), 'base64')); entryId = e.id; }
          catch (err) { this.deleteLibraryEntry(e.id); this.purgeLibraryEntry(e.id); res.errors.push(`${shop || 'Receipt'}: ${err.message}`); }
        }
        if (x.paidWith === 'cash') {
          b.transactions.push({ id: uid(), key: 'phone-' + id, importId: 'phone', account: 'Cash', date, amount, description: shop || 'Cash spending', type: 'Receipt from phone', bankCategory: '', categoryId: cat ? cat.id : '', billId: '', caseName: '', note, receiptId: entryId, source: 'phone' });
          b.transactions.sort((p, q) => p.date.localeCompare(q.date));
          res.cash++;
        } else {
          b.receiptsWaiting.push({ id, entryId, date, amount, categoryId: cat ? cat.id : '', note, shop });
          if (this._matchWaitingReceipts([id])) res.linked++; else res.waiting++;
        }
        b.phoneSpends.push(id); seen.add(id);
      } catch (e) { res.errors.push(String(e.message || e)); }
    }
    b.phoneSpends = b.phoneSpends.slice(-5000);
    this.save();
    return res;
  }
  // ---------- saved searches (Documents and Data) ----------
  /** Save a search with its filters: { name, kind: 'document'|'data', q, f: { type, folder, from, tag, caseName, sent, when, sort } }. */
  saveSearch(input) {
    const list = this.data.savedSearches = Array.isArray(this.data.savedSearches) ? this.data.savedSearches : [];
    const name = cleanString(input && input.name, 80); if (!name) throw new Error('Give it a name.');
    const kind = input.kind === 'data' ? 'data' : 'document', f = {};
    for (const k of ['type', 'folder', 'from', 'tag', 'caseName', 'sent', 'when', 'sort']) { const v = cleanString(input.f && input.f[k], 200); if (v) f[k] = v; }
    const q = cleanString(input.q, 200);
    if (!q && !Object.keys(f).filter(k => k !== 'sort').length) throw new Error('Search for something or choose a filter first.');
    const old = list.find(x => x.kind === kind && x.name.toLowerCase() === name.toLowerCase());
    const x = { id: old ? old.id : uid(), name, kind, q, f, createdAt: old ? old.createdAt : nowIso() };
    if (old) Object.assign(old, x); else list.push(x);
    if (list.length > 40) throw new Error('Up to 40 saved searches: delete one first.');
    this.save(); return x;
  }
  deleteSearch(id) { const n = (this.data.savedSearches || []).length; this.data.savedSearches = (this.data.savedSearches || []).filter(x => x.id !== id); if (this.data.savedSearches.length === n) throw new Error('Not found'); this.save(); return true; }
  // ---------- pinned to Home ----------
  /** Pin or unpin a paper ('lib'), case ('case'), item ('item') or project ('project'). Returns the pins, newest first. */
  togglePin(type, id) {
    if (!['lib', 'case', 'item', 'project'].includes(type)) throw new Error('That can\'t be pinned.');
    id = cleanString(id, 200); if (!id) throw new Error('Nothing to pin.');
    const pins = this.data.pins = Array.isArray(this.data.pins) ? this.data.pins : [];
    const i = pins.findIndex(x => x.type === type && x.id.toLowerCase() === id.toLowerCase());
    if (i >= 0) pins.splice(i, 1); else { if (pins.length >= 24) throw new Error('Up to 24 can be pinned: unpin one first.'); pins.unshift({ type, id, at: nowIso() }); }
    this.save(); return pins;
  }
  // ---------- the calendar: your appointments, and everything else with a date ----------
  saveAppointment(input) {
    input = input || {};
    const list = this.data.appointments = this.data.appointments || [];
    const old = input.id ? list.find(a => a.id === input.id) : null;
    if (input.id && !old) throw new Error('Appointment not found');
    const date = cleanDate(input.date); if (!date) throw new Error('Choose the day.');
    const title = cleanString(input.title, 160); if (!title) throw new Error('Say what it is.');
    const tm = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : '';
    const a = { id: old ? old.id : uid(), date, time: tm(input.time), endTime: tm(input.endTime), title, where: cleanString(input.where, 200), notes: cleanString(input.notes, 2000), questions: cleanString(input.questions, 4000), bring: cleanString(input.bring, 2000),
      caseName: cleanString(input.caseName, 120), libraryId: cleanString(input.libraryId, 60), remind: input.remind !== false, createdAt: old ? old.createdAt : nowIso(), updatedAt: nowIso() };
    if (old) Object.assign(old, a); else list.push(a);
    this.save(); return old || a;
  }
  deleteAppointment(id) { const n = (this.data.appointments || []).length; this.data.appointments = (this.data.appointments || []).filter(a => a.id !== id); if (this.data.appointments.length === n) throw new Error('Appointment not found'); this.save(); return true; }
  /**
   * Everything with a date between from and to: your appointments, appointments read from letters, reminders
   * (warranties, MOTs, renewals, replies due, case and project steps, award reviews…), and bills and income.
   * [{ date, time, kind: 'appt'|'letter'|'reminder'|'bill'|'income', title, sub, ref: { … } }]
   */
  calendarEvents(from, to, today) {
    const out = [], inR = (d) => d && d >= from && d <= to;
    for (const a of this.data.appointments || []) if (inR(a.date)) out.push({ date: a.date, time: a.time, endTime: a.endTime, kind: 'appt', title: a.title, sub: [a.where, a.caseName].filter(Boolean).join(' · '), ref: { appointmentId: a.id } });
    // "Happening on a date" in letters you received (an assessment, a hearing…), unless you've made it an appointment
    const linked = new Set((this.data.appointments || []).map(a => a.libraryId).filter(Boolean));
    for (const e of this._allLibrary()) for (const p of e.points || []) if (p.kind === 'event' && !p.hidden && inR(p.date) && !linked.has(e.id)) out.push({ date: p.date, kind: 'letter', title: e.title, sub: p.text.slice(0, 160), ref: { libraryId: e.id } });
    // reminders: look far enough ahead to reach the end of the range
    const t0 = today || todayIso(), ahead = Math.max(30, Math.round((Date.parse(to) - Date.parse(t0)) / 864e5) + 1);
    for (const r of this.reminders(new Date(t0 + 'T12:00:00Z'), ahead)) {
      if (!inR(r.date) || r.regularId || r.appointmentId) continue;
      out.push({ date: r.date, kind: 'reminder', title: `${r.kind}: ${r.assetName}`, sub: '', ref: Object.fromEntries(['assetId', 'libraryId', 'policyId', 'projectId', 'caseName', 'casePlan', 'awardId', 'statement', 'complaintId', 'appointmentId'].filter(k => r[k] !== undefined).map(k => [k, r[k]])) });
    }
    const B = require('./budget');
    for (const r of ((this.data.budget || {}).regular) || []) for (const d of B.occurrences(r, from, to)) out.push({ date: d, kind: r.kind === 'income' ? 'income' : 'bill', title: r.name, sub: '', amount: r.amount, ref: { regularId: r.id } });
    return out.sort((x, y) => (x.date + (x.time || '99')).localeCompare(y.date + (y.time || '99')));
  }
  // ---------- benefits, pensions and compensation ----------
  awards() { return this.data.awards || []; }
  /** Save an award. With inPlan (the default), it's also kept as regular income in Bills & income, so the forecast counts it once. */
  saveAward(input) {
    const A = require('./awards'); input = input || {};
    const list = this.data.awards = this.data.awards || [];
    const old = input.id ? list.find(a => a.id === input.id) : null;
    if (input.id && !old) throw new Error('Award not found');
    const name = cleanString(input.name, 80); if (!name) throw new Error('Give it a name, e.g. PIP.');
    const every = A.EVERY.includes(input.every) ? input.every : 'month';
    const a = {
      id: old ? old.id : uid(), name, payer: cleanString(input.payer, 120), type: A.TYPES.includes(input.type) ? input.type : 'Benefit',
      amount: Math.max(0, Math.round(Number(input.amount) || 0)), every, match: cleanString(input.match, 60),
      firstPay: cleanDate(input.firstPay), from: cleanDate(input.from), to: cleanDate(input.to), review: cleanDate(input.review),
      ref: cleanString(input.ref, 80), caseName: cleanString(input.caseName, 120), notes: cleanString(input.notes, 3000),
      parts: (Array.isArray(input.parts) ? input.parts : []).slice(0, 8).map(x => ({ name: cleanString(x && x.name, 60), amount: Math.max(0, Math.round(Number(x && x.amount) || 0)) })).filter(x => x.name),
      inPlan: input.inPlan !== false && every !== 'once', regularId: old ? old.regularId || '' : cleanString(input.regularId, 60),
      createdAt: old ? old.createdAt : nowIso(), updatedAt: nowIso()
    };
    if (old) Object.assign(old, a); else list.push(a);
    this._awardPlan(old || a);
    this.save();
    return old || a;
  }
  /** Keep the award's regular income in Bills & income in step (or take it out). */
  _awardPlan(a) {
    const b = this.budget(); let r = a.regularId ? b.regular.find(x => x.id === a.regularId) : null;
    if (!a.inPlan || !a.amount) { if (r && r.awardId === a.id) b.regular = b.regular.filter(x => x !== r); if (r && r.awardId === a.id) a.regularId = ''; return; }
    const A = require('./awards'), next = A.check(a, b.transactions, todayIso()).next || a.firstPay || todayIso();
    const inc = (b.categories.find(c => c.kind === 'income') || {}).id || '';
    const fields = { kind: 'income', name: a.name, amount: a.amount, every: a.every, next, match: a.match, categoryId: inc, ends: a.to };
    if (r) { Object.assign(r, { name: fields.name, amount: fields.amount, every: fields.every, match: fields.match || r.match, ends: fields.ends || '' }); r.awardId = a.id; }
    else { const saved = this.saveRegular(fields); saved.awardId = a.id; a.regularId = saved.id; }
  }
  deleteAward(id) {
    const list = this.data.awards || [], a = list.find(x => x.id === id); if (!a) throw new Error('Award not found');
    const b = this.budget(); b.regular = b.regular.filter(r => !(r.id === a.regularId && r.awardId === a.id));
    this.data.awards = list.filter(x => x !== a); this.save(); return true;
  }
  /** Each award with its payments checked against the statements. */
  awardsView(today) {
    const A = require('./awards'), txs = ((this.data.budget || {}).transactions) || [];
    return this.awards().map(a => Object.assign({}, a, { yearly: A.yearly(a), check: A.check(a, txs, today || todayIso()) }));
  }
  // ---------- projects (a boat restoration, house plans…) and the Plan tab on cases ----------
  _normaliseProject(input, existing) {
    const P = require('./plan');
    const ids = (v, n) => [...new Set((Array.isArray(v) ? v : []).map(String).filter(x => /^[A-Za-z0-9_-]{1,64}$/.test(x)))].slice(0, n);
    const name = cleanString(input.name, 120) || cleanString(existing.name, 120);
    return {
      id: existing.id || input.id || uid(), name, kind: cleanString(input.kind, 60), aim: cleanString(input.aim, 2000),
      status: PROJECT_STATUSES.includes(input.status) ? input.status : 'Active',
      assetIds: ids(input.assetIds, 200), docIds: ids(input.docIds, 300),
      plan: P.normPlan(input.plan !== undefined ? input.plan : existing.plan, name),
      files: (Array.isArray(existing.files) ? existing.files : []).filter(f => f && f.id && f.file).slice(0, 500), // photos: only changed by add/remove
      createdAt: existing.createdAt || nowIso(), updatedAt: nowIso()
    };
  }
  projects() { return this.data.projects || []; }
  saveProject(input) {
    input = input || {};
    const list = this.data.projects = this.data.projects || [];
    const name = cleanString(input.name, 120);
    if (!name) throw new Error('Give the project a name.');
    if (list.some(p => p.id !== input.id && p.name.toLowerCase() === name.toLowerCase())) throw new Error(`There's already a project called ${name}.`);
    const old = input.id ? list.find(p => p.id === input.id) : null;
    if (input.id && !old) throw new Error('Project not found');
    const merged = Object.assign({}, old || {}, input);
    if (old && input.plan === undefined) merged.plan = old.plan;
    const p = this._normaliseProject(merged, old || {});
    if (old && !input.plan && old.plan.map.nodes[0].text === old.name) p.plan.map.nodes[0].text = name; // the middle of the map follows the name
    if (old) list[list.indexOf(old)] = p; else list.push(p);
    this.save();
    return p;
  }
  deleteProject(id) {
    const n = (this.data.projects || []).length;
    this.data.projects = (this.data.projects || []).filter(p => p.id !== id);
    if (this.data.projects.length === n) throw new Error('Project not found');
    this.save(); return true;
  }
  /** Photos (and videos) of a project: before, during and after. Each can be about a branch of the map or a step. */
  addProjectFile(projectId, originalName, buffer) {
    const p = (this.data.projects || []).find(x => x.id === projectId); if (!p) throw new Error('Project not found');
    const ext = path.extname(originalName || '').toLowerCase();
    const kind = VIDEO_EXT.has(ext) ? 'video' : IMAGE_EXT.has(ext) ? 'photo' : null;
    if (!kind) throw new Error(`${originalName}: only photos (JPG, PNG, WebP, GIF) and videos can be added to a project.`);
    if ((p.files || []).length >= 500) throw new Error('A project can have up to 500 photos and videos.');
    const id = uid(), file = id + ext;
    this._storeFile({ id: p.id }, file, buffer);
    const rec = { id, file, name: safeFileName(originalName), kind, addedAt: nowIso(), caption: '', about: '' };
    p.files = p.files || []; p.files.push(rec);
    this.save();
    return rec;
  }
  /** Change a photo's caption, or what it's about ('' the whole project, 'n:<branch id>' or 't:<step id>'). */
  setProjectFile(projectId, fileId, patch) {
    const p = (this.data.projects || []).find(x => x.id === projectId); if (!p) throw new Error('Project not found');
    const f = (p.files || []).find(x => x.id === fileId); if (!f) throw new Error('Photo not found');
    patch = patch || {};
    if (patch.caption !== undefined) f.caption = cleanString(patch.caption, 300);
    if (patch.about !== undefined) f.about = /^[nt]:[A-Za-z0-9_-]{1,40}$/.test(String(patch.about)) ? String(patch.about) : '';
    this.save(); return f;
  }
  removeProjectFile(projectId, fileId) {
    const p = (this.data.projects || []).find(x => x.id === projectId); if (!p) throw new Error('Project not found');
    const i = (p.files || []).findIndex(x => x.id === fileId); if (i < 0) throw new Error('Photo not found');
    const [f] = p.files.splice(i, 1);
    try { fs.unlinkSync(this.attachmentPath(p.id, f.file)); } catch (_) { /* already gone */ }
    this.save(); return true;
  }
  /** A deleted project's photos, once it can no longer be undone. */
  removeProjectFolder(projectId) {
    if ((this.data.projects || []).some(x => x.id === projectId)) return false;
    try { fs.rmSync(this._assetDir(projectId), { recursive: true, force: true }); } catch (_) { /* nothing there */ }
    return true;
  }
  /** Where a plan lives: { project: id } or { caseName }. A case gets its details entry if it hasn't one yet. */
  _planHost(target, make) {
    target = target || {};
    if (target.project) { const p = (this.data.projects || []).find(x => x.id === String(target.project)); if (!p) throw new Error('Project not found'); return { host: p, title: p.name }; }
    const name = cleanString(target.caseName, 120); if (!name) throw new Error('Which plan?');
    const list = this.data.caseList = this.data.caseList || [];
    let m = list.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (!m) {
      if (!this.libraryCases().some(c => c.name.toLowerCase() === name.toLowerCase())) throw new Error('Case not found');
      if (!make) return { host: { name, plan: null }, title: name };
      m = { name, createdAt: nowIso() }; list.push(m);
    }
    return { host: m, title: m.name };
  }
  getPlan(target) { const { host, title } = this._planHost(target, false); return require('./plan').normPlan(host.plan, title); }
  savePlan(target, plan) {
    const { host, title } = this._planHost(target, true);
    host.plan = require('./plan').normPlan(plan, title);
    host.updatedAt = nowIso();
    this.save(); return host.plan;
  }
  /** Small changes made on the server, so the money and the map stay right: tick, add branches, steps or points. */
  planOp(target, op, a) {
    const P = require('./plan'); a = a || {};
    const plan = this.getPlan(target);
    if (op === 'tick') P.tickTask(plan, String(a.task), !!a.done, today());
    else if (op === 'addNodes') { for (const t of (a.texts || []).slice(0, 30)) P.addNode(plan, String(a.parent || ''), t); }
    else if (op === 'removeNode') P.removeNode(plan, String(a.node));
    else if (op === 'addTasks') { for (const t of (a.texts || []).slice(0, 50)) { const x = cleanString(t, 300); if (x) plan.tasks.push({ id: P.newId(), text: x, due: '', cost: 0, who: '', done: false, node: String(a.node || '') }); } }
    else if (op === 'addPoints') {
      const c = plan.choices.find(x => x.id === String(a.choice)); if (!c) throw new Error('Choice not found');
      const o = c.options.find(x => x.id === String(a.option)); if (!o) throw new Error('Option not found');
      for (const pt of (a.points || []).slice(0, 30)) { const x = cleanString(pt && pt.text, 300); if (x) o.points.push({ id: P.newId(), side: pt.side === 'con' ? 'con' : 'pro', text: x, w: 2 }); }
    } else throw new Error('Unknown change');
    return this.savePlan(target, plan);
  }
  /** What the secretary is given about a plan: the aim, notes, map, choices, steps, money, linked things. */
  planBrief(target) {
    const P = require('./plan');
    const { host, title } = this._planHost(target, false);
    const plan = P.normPlan(host.plan, title), st = P.planStats(plan, today());
    const gbp = (p) => '£' + (p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const lines = [];
    if (target.project) {
      lines.push(`Project: ${host.name}${host.kind ? ` (${host.kind})` : ''}`, `Status: ${host.status}`);
      if (host.aim) lines.push(`Aim: ${host.aim}`);
      const items = (host.assetIds || []).map(i => this.getAsset(i)).filter(Boolean);
      if (items.length) lines.push('Linked items: ' + items.map(a => a.name + (a.brand || a.model ? ` (${[a.brand, a.model].filter(Boolean).join(' ')})` : '') + (a.details && a.details.year ? `, ${a.details.year}` : '')).join('; '));
      const docs = (host.docIds || []).map(i => this._allLibrary().find(e => e.id === i)).filter(Boolean);
      if (docs.length) lines.push('Linked papers: ' + docs.map(e => `"${e.title}"${e.from ? ` from ${e.from}` : ''}`).join('; '));
    } else {
      lines.push(`Case: ${title}`);
      if (host.aim) lines.push(`What they want from it: ${host.aim}`);
      if (host.notes) lines.push(`Case notes: ${host.notes.slice(0, 1500)}`);
    }
    lines.push('', 'Mind map:', P.outline(plan));
    for (const c of plan.choices) {
      lines.push('', `Choice: ${c.q || 'Untitled'}`);
      for (const o of c.options) lines.push(`  Option "${o.name}" (score ${P.optionScore(o)})${c.picked === o.id ? ' — chosen' : ''}`, ...o.points.map(x => `    ${x.side === 'con' ? 'Con' : 'Pro'} (weight ${x.w}): ${x.text}`));
    }
    if (plan.tasks.length) { lines.push('', `Steps (${st.done} of ${st.tasks} done):`); for (const t of plan.tasks) lines.push(`  [${t.done ? 'x' : ' '}] ${t.text}${t.due ? `, by ${t.due}` : ''}${t.cost ? `, about ${gbp(t.cost)}` : ''}${t.who ? `, ${t.who}` : ''}`); }
    const tx = target.project ? this.projectTransactions(host.id) : [];
    const fromMoney = -tx.reduce((a, t) => a + t.amount, 0);
    lines.push('', `Money: budget ${st.budget ? gbp(st.budget) : 'not set'}, steps add up to ${gbp(st.estimate)}, spent ${gbp(st.spent + fromMoney)}${tx.length ? ` (including ${gbp(fromMoney)} in ${tx.length} payment${tx.length === 1 ? '' : 's'} from the bank)` : ''}.`);
    if (plan.notes) lines.push('', 'Notes:', plan.notes.slice(0, 4000));
    return { title, text: lines.join('\n'), plan };
  }
  // ---------- cases: New case, summary, chronology, Ask your paperwork ----------
  /** Make a case before anything is in it, or change what you want from it. */
  saveCase(input) {
    const name = cleanString(input.name, 120);
    if (!name) throw new Error('Give the case a name.');
    const list = this.data.caseList = this.data.caseList || [];
    const was = input.was ? cleanString(input.was, 120) : '';
    if (was && was.toLowerCase() !== name.toLowerCase()) {
      if (this.libraryCases().some(c => c.name.toLowerCase() === name.toLowerCase())) throw new Error(`There's already a case called ${name}.`);
      this.renameCase(was, name);
    } else if (!was && this.libraryCases().some(c => c.name.toLowerCase() === name.toLowerCase()) && !list.some(m => m.name.toLowerCase() === name.toLowerCase())) {
      // a case that already exists from its letters: just keep its details
    } else if (!was && list.some(m => m.name.toLowerCase() === name.toLowerCase())) throw new Error(`There's already a case called ${name}.`);
    let m = list.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (!m) { m = { name, createdAt: nowIso() }; list.push(m); }
    m.name = name;
    if (input.aim !== undefined) m.aim = cleanString(input.aim, 2000);
    if (input.notes !== undefined) m.notes = cleanString(input.notes, 5000);
    this.save();
    return m;
  }
  /** The story the secretary wrote for a case (see main.js case:story): kept with the case's details. */
  setCaseStory(caseName, story) {
    const name = cleanString(caseName, 120); if (!name) throw new Error('Choose a case.');
    const list = this.data.caseList = this.data.caseList || [];
    let m = list.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (!m) { m = { name, createdAt: nowIso() }; list.push(m); }
    if (story) m.story = story; else delete m.story;
    this.save(); return m;
  }
  /** Tick done (or not) one of the story's "what needs doing". */
  setStoryTodo(caseName, i, done) {
    const m = (this.data.caseList || []).find(x => x.name.toLowerCase() === String(caseName || '').toLowerCase());
    if (!m || !m.story || !m.story.todo[i]) return false;
    m.story.todo[i].done = !!done; this.save(); return true;
  }
  /**
   * What I need to prove in a case: each point, and the letters that back it up (with the words that show it).
   * [{ id, text, notes, links: [{ id: libraryId, quote }] }]. Saved whole; links to letters that are gone are dropped.
   */
  saveProof(caseName, list) {
    const name = cleanString(caseName, 120); if (!name) throw new Error('Choose a case.');
    const cl = this.data.caseList = this.data.caseList || [];
    let m = cl.find(x => x.name.toLowerCase() === name.toLowerCase());
    if (!m) { if (!this.libraryCases().some(c => c.name.toLowerCase() === name.toLowerCase())) throw new Error('Case not found'); m = { name, createdAt: nowIso() }; cl.push(m); }
    const live = new Set(this._allLibrary().map(e => e.id));
    m.proof = (Array.isArray(list) ? list : []).slice(0, 100).map(p => ({
      id: /^[0-9a-f-]{36}$/i.test(String(p && p.id)) ? String(p.id) : uid(), text: cleanString(p && p.text, 500), notes: cleanString(p && p.notes, 2000),
      links: (Array.isArray(p && p.links) ? p.links : []).filter((l, i, all) => l && live.has(String(l.id)) && all.findIndex(x => x && String(x.id) === String(l.id)) === i).map(l => ({ id: String(l.id), quote: cleanString(l.quote, 700) })).slice(0, 30)
    })).filter(p => p.text);
    this.save();
    return m.proof;
  }
  /** The points with their letters' details, for showing and printing: { text, notes, links: [{ id, title, from, date, quote }], backed }. */
  proofView(caseName) {
    const m = (this.data.caseList || []).find(x => x.name.toLowerCase() === String(caseName || '').toLowerCase());
    const all = new Map(this._allLibrary().map(e => [e.id, e]));
    return ((m && m.proof) || []).map(p => { const links = p.links.filter(l => all.has(l.id)).map(l => { const e = all.get(l.id); return { id: e.id, title: e.title, from: e.from || '', date: e.docDate || e.textDate || (e.createdAt || '').slice(0, 10), sent: !!e.sent, quote: l.quote }; });
      return { id: p.id, text: p.text, notes: p.notes, links, backed: links.length > 0 }; });
  }
  /** Remove a case's name (its letters and calls stay, out of the case). */
  deleteCase(name) {
    const n = this.renameCase(name, '');
    this.data.caseList = (this.data.caseList || []).filter(m => m.name && m.name.toLowerCase() !== String(name).toLowerCase());
    this.save();
    return n;
  }
  _caseParts(name) {
    const k = String(name || '').toLowerCase();
    const entries = this._allLibrary().filter(e => (e.caseName || '').toLowerCase() === k);
    const cps = (this.data.complaints || []).filter(c => (c.caseName || '').toLowerCase() === k);
    const meta = (this.data.caseList || []).find(m => m.name.toLowerCase() === k) || { name };
    let money = null;
    try { const tx = ((this.data.budget && this.data.budget.transactions) || []).filter(t => (t.caseName || '').toLowerCase() === k); if (tx.length) money = { in: tx.filter(t => t.amount > 0).reduce((a, t) => a + t.amount, 0), out: -tx.filter(t => t.amount < 0).reduce((a, t) => a + t.amount, 0) }; } catch (_) { money = null; }
    return { entries, cps, meta, money };
  }
  /** The case's summary and chronology (src/casebook.js), worked out from what's recorded. */
  caseSummary(name, today) {
    const { entries, cps, meta, money } = this._caseParts(name);
    const sum = require('./casebook').summary(meta.name || name, entries, cps, meta, today || todayIso(), money);
    return Object.assign(sum, { aim: meta.aim || '', notes: meta.notes || '' });
  }
  /** Ask your paperwork: the passages that best match a question, across everything or one case. */
  askPaperwork(question, caseName) {
    const k = String(caseName || '').toLowerCase();
    const list = this._allLibrary().filter(e => !k || (e.caseName || '').toLowerCase() === k);
    return require('./casebook').ask(String(question || '').slice(0, 300), list);
  }
  /** For "Ask the secretary": your things and projects that the question is about (by their names, makes, places…). */
  askThings(question, max = 4) {
    const cb = require('./casebook');
    const t = cb.terms(String(question || '').slice(0, 300)).base.filter(w => w.length > 2);
    if (!t.length) return { items: [], projects: [] };
    const score = (text) => { const ws = new Set(cb.words(text).map(cb.stem)); return t.filter(w => ws.has(w)).length; };
    const gbp = (n) => n == null || n === '' ? '' : '£' + Number(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const items = this.allAssets().filter(a => !GONE.includes(a.status) || score(a.name) > 0).map(a => {
      const d = a.details || {};
      return { a, s: score([a.name, a.brand, a.model, a.category, a.location, d.reg, d.boatName, d.make, d.model, (a.tags || []).join(' ')].filter(Boolean).join(' ')) };
    }).filter(x => x.s > 0).sort((x, y) => y.s - x.s).slice(0, max).map(({ a }) => {
      const d = a.details || {};
      const due = [['MOT due', d.motDue], ['Road tax due', d.taxDue], ['Service due', d.serviceDue], ['Mileage', d.mileage], ['Warranty ends', a.warrantyExpiry]].filter(x => x[1]).map(x => `${x[0]}: ${x[1]}`);
      const jobs = (a.jobs || []).filter(j => j.next).slice(0, 6).map(j => `${j.name} next ${j.next}`);
      const text = [`Item: ${a.name}`, [a.brand, a.model].filter(Boolean).join(' '), a.category && `Category: ${a.category}`, a.location && `Where: ${a.location}`, a.status && `Status: ${a.status}`,
        (a.purchaseDate || (a.purchasePrice != null && a.purchasePrice !== '')) && `Bought${a.purchaseDate ? `: ${a.purchaseDate}` : ''}${a.purchasePrice != null && a.purchasePrice !== '' ? ` for ${gbp(a.purchasePrice)}` : ''}${a.supplier ? ` from ${a.supplier}` : ''}`,
        a.currentValue != null && a.currentValue !== '' && `Value now: ${gbp(a.currentValue)}`, a.serial && `Serial: ${a.serial}`, ...due, jobs.length && `Jobs: ${jobs.join('; ')}`, a.notes && `Notes: ${String(a.notes).slice(0, 400)}`].filter(Boolean).join('\n');
      return { id: a.id, title: a.name, text };
    });
    const projects = (this.data.projects || []).map(p => ({ p, s: score([p.name, p.kind, p.aim, ...(p.assetIds || []).map(i => (this.getAsset(i) || {}).name)].join(' ')) * 2 + score(require('./plan').outline(p.plan)) })) // its name, aim, linked items and mind map
      .filter(x => x.s > 0).sort((x, y) => y.s - x.s).slice(0, 2).map(({ p }) => ({ id: p.id, title: p.name, text: this.planBrief({ project: p.id }).text.slice(0, 3000) }));
    return { items, projects };
  }
  /** The Inbox: letters waiting to be dealt with, newest first. */
  /** Emails for the secretary to read: new (unread) ones, and any you asked it to read. Newest first. */
  mailPrepList() { return this._allLibrary().filter(e => e.kind === 'data' && e.email && (e.prepWant || e.seen === false)).sort((a, b) => ((b.email.at || b.createdAt) || '').localeCompare((a.email.at || a.createdAt) || '')); }
  mailPrepWant(id) { const { e } = this._libFind(String(id)); e.prepWant = true; if (e.prep && e.prep.error) delete e.prep; this.save(); return true; }

  // ---------- email rules, like Outlook's: when an email matches, move it, flag it, put it in a case, mark it read ----------
  _cleanRule(r, old) {
    r = r && typeof r === 'object' ? r : {}; const w = r.when || {}, t = r.then || {};
    const rule = { id: (old && old.id) || cleanString(r.id, 80) || uid(), name: cleanString(r.name, 120), on: r.on !== false,
      when: { from: cleanString(w.from, 200), subject: cleanString(w.subject, 200), words: cleanString(w.words, 200), hasAtt: w.hasAtt === true },
      then: { folder: libFolderPath(cleanString(t.folder, 200)), flag: t.flag === true, caseName: cleanString(t.caseName, 120), read: t.read === true },
      stop: r.stop === true, createdAt: (old && old.createdAt) || nowIso() };
    if (!rule.when.from && !rule.when.subject && !rule.when.words && !rule.when.hasAtt) throw new Error('Say which emails the rule is for: who it\'s from, words in the subject, words in the email, or with attachments.');
    if (!rule.then.folder && !rule.then.flag && !rule.then.caseName && !rule.then.read) throw new Error('Say what the rule does: move to a folder, flag, put in a case, or mark as read.');
    if (!rule.name) rule.name = [rule.when.from && 'From ' + rule.when.from, rule.when.subject && 'Subject "' + rule.when.subject + '"', rule.when.words && 'Mentions "' + rule.when.words + '"', rule.when.hasAtt && 'With attachments'].filter(Boolean).join(', ').slice(0, 120);
    return rule;
  }
  mailRules() { return Array.isArray(this.data.mailRules) ? this.data.mailRules : []; }
  saveMailRule(r) {
    const list = this.data.mailRules = this.mailRules(), i = r && r.id ? list.findIndex(x => x.id === r.id) : -1;
    const rule = this._cleanRule(r, i >= 0 ? list[i] : null);
    if (rule.then.caseName && !(this.data.caseList || []).some(c => c.name.toLowerCase() === rule.then.caseName.toLowerCase())) this.saveCase({ name: rule.then.caseName });
    if (i >= 0) list[i] = rule; else list.push(rule);
    this.save(); return rule;
  }
  deleteMailRule(id) { this.data.mailRules = this.mailRules().filter(x => x.id !== String(id)); this.save(); return true; }
  moveMailRule(id, by) { const l = this.mailRules(), i = l.findIndex(x => x.id === String(id)), j = i + (by < 0 ? -1 : 1); if (i < 0 || j < 0 || j >= l.length) return false; [l[i], l[j]] = [l[j], l[i]]; this.save(); return true; }
  /** Does this email match the rule? Words in the email only count once its words have been read (needText). */
  _ruleMatches(rule, e, needText) {
    const has = (hay, needle) => String(hay || '').toLowerCase().includes(String(needle).toLowerCase());
    const m = e.email || {}, w = rule.when;
    if (w.from && !(has(e.from, w.from) || has(m.addr, w.from))) return false;
    if (w.subject && !(has(m.subject, w.subject) || has(e.title, w.subject))) return false;
    if (w.hasAtt && !(m.atts > 0)) return false;
    if (w.words) { if (needText) return null; if (!has(Object.values(e.text || {}).join(' '), w.words)) return false; }
    return true;
  }
  /** Run the rules (in order; a rule can stop the rest) over these emails, or all of them. Returns how many emails changed. */
  applyMailRules(ids, { onlyRule = '', textReady = true } = {}) {
    const rules = this.mailRules().filter(r => r.on && (!onlyRule || r.id === onlyRule));
    if (!rules.length) return 0;
    const want = ids ? new Set(ids.map(String)) : null;
    let n = 0;
    for (const e of this._allLibrary()) {
      if (e.kind !== 'data' || !e.email || (want && !want.has(e.id))) continue;
      let changed = false;
      for (const r of rules) {
        const ok = this._ruleMatches(r, e, !textReady);
        if (!ok) continue;
        const t = r.then;
        if (t.folder && e.folder !== t.folder) { e.folder = t.folder; changed = true; }
        if (t.flag && e.flag !== 'flag' && e.flag !== 'done') { e.flag = 'flag'; changed = true; }
        if (t.caseName && !e.caseName) { e.caseName = t.caseName; changed = true; }
        if (t.read && e.seen === false) { e.seen = true; changed = true; }
        if (r.stop) break;
      }
      if (changed) { e.updatedAt = nowIso(); n++; }
    }
    if (n) this.save();
    return n;
  }
  // ---------- the secretary's autopilot: after it reads a letter or email, it does the clear-cut things itself ----------
  autopilotSettings() { const a = (this.data.settings || {}).autopilot || {}; return { on: a.on === true, remind: a.remind !== false, appt: a.appt !== false, cases: a.cases !== false }; }
  setAutopilot(patch) {
    const cur = this.autopilotSettings(), p = patch || {};
    this.data.settings.autopilot = { on: p.on !== undefined ? !!p.on : cur.on, remind: p.remind !== undefined ? !!p.remind : cur.remind, appt: p.appt !== undefined ? !!p.appt : cur.appt, cases: p.cases !== undefined ? !!p.cases : cur.cases };
    this.save(); return this.autopilotSettings();
  }
  autopilotLog() { return Array.isArray(this.data.autopilotLog) ? this.data.autopilotLog : []; }
  _apLog(x) { const l = this.data.autopilotLog = this.autopilotLog(); l.push(Object.assign({ id: uid(), at: nowIso() }, x)); if (l.length > 500) l.splice(0, l.length - 500); }
  /** After the secretary has read this letter or email: set a reminder for its deadline, put its appointment in the
   *  Calendar, put it in the case it named (one you already have). Only what's clear-cut, never over what you set
   *  yourself, and each thing done is written in the log so it can be undone. Returns what was done. */
  autopilotApply(id, today = new Date().toISOString().slice(0, 10)) {
    const set = this.autopilotSettings(); if (!set.on) return [];
    let f; try { f = this._libFind(String(id)); } catch (_) { return []; }
    const e = f.e, p = e.prep; if (!p || p.error || !p.summary) return [];
    const done = [], title = e.title, mail = e.kind === 'data' && !!e.email;
    const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
    // anything you undid for this letter stays undone, even if it's read again
    const undid = new Set(this.autopilotLog().filter(x => x.entryId === e.id && x.undone).map(x => x.kind));
    if (set.remind && !undid.has('remind') && p.deadline && !e.actBy && p.deadline >= addDays(today, -7)) {
      e.actBy = p.deadline; e.actDone = false; e.updatedAt = nowIso();
      done.push({ kind: 'remind', entryId: e.id, title, mail, detail: `Reminder to deal with it by ${p.deadline}`, date: p.deadline });
    }
    if (set.appt && !undid.has('appt') && p.appointment && p.appointment.date >= today) {
      const list = this.data.appointments || [], a = p.appointment;
      const already = list.some(x => x.libraryId === e.id || (x.date === a.date && (x.time || '') === (a.time || '') && String(x.title || '').toLowerCase() === String(a.what || title).toLowerCase()));
      if (!already) {
        const appt = this.saveAppointment({ title: a.what || title, date: a.date, time: a.time || '', endTime: a.endTime || '', where: a.where || '', caseName: e.caseName || p.caseName || '', libraryId: e.id, remind: true, notes: 'Added by the secretary from "' + title + '"' });
        done.push({ kind: 'appt', entryId: e.id, title, mail, detail: `${a.what || 'Appointment'} on ${a.date}${a.time ? ' at ' + a.time : ''} added to the Calendar`, apptId: appt.id, date: a.date });
      }
    }
    if (set.cases && !undid.has('case') && p.caseName && !e.caseName) {
      const names = this.libraryCases().map(c => c.name).concat((this.data.caseList || []).map(c => c.name));
      const c = names.find(n => n.toLowerCase() === p.caseName.toLowerCase());
      if (c) { e.caseName = c; e.updatedAt = nowIso(); done.push({ kind: 'case', entryId: e.id, title, mail, detail: `Put in the case ${c}`, caseName: c }); }
    }
    for (const d of done) this._apLog(d);
    if (done.length) this.save();
    return done;
  }
  /** Undo one thing the autopilot did (or all of a day's: ids from the log). */
  autopilotUndo(ids) {
    const want = new Set((Array.isArray(ids) ? ids : [ids]).map(String)); let n = 0;
    for (const x of this.autopilotLog()) {
      if (!want.has(x.id) || x.undone) continue;
      let e = null; try { e = this._libFind(x.entryId).e; } catch (_) { /* deleted since */ }
      if (x.kind === 'remind' && e && e.actBy === x.date) { e.actBy = ''; e.actDone = false; e.updatedAt = nowIso(); }
      if (x.kind === 'case' && e && e.caseName === x.caseName) { e.caseName = ''; e.updatedAt = nowIso(); }
      if (x.kind === 'appt') { this.data.appointments = (this.data.appointments || []).filter(a => a.id !== x.apptId); }
      x.undone = nowIso(); n++;
    }
    if (n) this.save();
    return n;
  }
  /** Just-added emails: rules about the sender, subject and attachments run now, rules about words once they've been read. */
  newMailRules(ids) {
    const want = new Set((ids || []).map(String)); let marked = 0;
    for (const e of this._allLibrary()) if (want.has(e.id) && e.kind === 'data' && e.email) { e.rulesNew = true; marked++; }
    if (!marked) return 0;
    const n = this.applyMailRules([...want], { textReady: false });
    if (!n) this.save();
    return n;
  }
  inboxList() { return this._allLibrary().filter(e => e.inbox === 'new').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')); }
  /** Done with it: out of the Inbox (it stays in Documents). */
  inboxDone(ids) { let n = 0; for (const id of ids || []) { const f = this._allLibrary().find(e => e.id === id); if (f && f.inbox) { delete f.inbox; f.updatedAt = nowIso(); n++; } } if (n) this.save(); return n; }
  /** What the secretary made of a letter (summary, action, deadline, case, draft), or its error. */
  setPrep(id, prep) { const { e } = this._libFind(id); e.prep = prep ? Object.assign({ at: nowIso() }, prep) : undefined; if (!prep) delete e.prep; this.save(); return e; }
  /** Phone calls logged in OpenSafe Capture (export version 7): each becomes a Phone call document, in its case if one was chosen. */
  importPhoneCalls(list) {
    const res = { added: 0, skipped: 0, errors: [] };
    const known = new Set(this._allLibrary().map(e => e.phoneId).filter(Boolean));
    for (const x of (Array.isArray(list) ? list : []).slice(0, 2000)) {
      try {
        if (!x || typeof x !== 'object' || !/^[0-9a-f-]{36}$/i.test(String(x.id))) continue;
        const id = String(x.id).toLowerCase();
        if (known.has(id)) { res.skipped++; continue; }
        const who = cleanString(x.from, 200);
        const date = cleanDate(x.date) || todayIso();
        const title = cleanString(x.title, 200) || `Call ${x.direction === 'in' ? 'from' : 'to'} ${who || 'someone'}`;
        this.saveLibraryEntry({ kind: 'document', docType: 'Phone call', title, from: who, docDate: date, ref: cleanString(x.ref, 120), caseName: cleanString(x.caseName, 120), notes: cleanString(x.notes, 5000), actBy: cleanDate(x.promiseBy),
          call: { direction: x.direction, time: x.time, person: x.person, minutes: x.minutes, promise: x.promise, phone: x.phone }, source: 'phone', phoneId: id });
        known.add(id); res.added++;
      } catch (e) { res.errors.push(String(e.message || e)); }
    }
    if (res.added) this.save();
    return res;
  }
  /** Link card receipts waiting for their payment: the same amount, 0–4 days after the receipt's date (or a day before), not already linked. */
  _matchWaitingReceipts(only) {
    const b = this.budget();
    const day = (s) => Date.parse(s + 'T00:00:00Z') / 86400000;
    let n = 0;
    b.receiptsWaiting = b.receiptsWaiting.filter(w => {
      if (only && !only.includes(w.id)) return true;
      const cands = b.transactions.filter(t => t.amount === w.amount && t.account !== 'Cash' && !t.receiptId && !t.receiptFor && day(t.date) - day(w.date) >= -1 && day(t.date) - day(w.date) <= 4)
        .sort((p, q) => Math.abs(day(p.date) - day(w.date)) - Math.abs(day(q.date) - day(w.date)));
      const t = cands[0];
      if (!t) return true;
      t.receiptFor = w.id;
      if (w.entryId) t.receiptId = w.entryId;
      if (!t.categoryId && w.categoryId) t.categoryId = w.categoryId;
      if (w.note && !t.note) t.note = w.note;
      n++;
      return false;
    });
    return n;
  }
  /** Take back an import: removes the transactions it added. */
  /** A statement read with the wrong year: move every transaction it added by whole years (29 Feb → 28 Feb). Categories and notes stay. */
  shiftImportYears(importId, years) {
    const n = Math.trunc(Number(years)); if (!n || Math.abs(n) > 50) throw new Error('Choose how many years to move them.');
    const b = this.budget(); let moved = 0;
    for (const t of b.transactions) {
      if (t.importId !== importId) continue;
      const [y, m, d] = t.date.split('-').map(Number), ny = y + n;
      const last = new Date(Date.UTC(ny, m, 0)).getUTCDate();
      t.date = `${ny}-${String(m).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`; moved++;
    }
    if (!moved) throw new Error('That import has no transactions left.');
    this.save(); return moved;
  }
  undoImport(importId) {
    const b = this.budget();
    const before = b.transactions.length;
    b.transactions = b.transactions.filter(t => t.importId !== importId);
    b.imports = b.imports.filter(i => i.id !== importId);
    this.save();
    return before - b.transactions.length;
  }
  /** Put transactions in a category; with `rule`, also file every other transaction containing that text, now and in future imports. */
  setTransactionCategory(ids, categoryId, rule) {
    const B = require('./budget');
    const b = this.budget();
    const cat = this._budgetCat(categoryId);
    const want = new Set(ids || []);
    let n = 0;
    for (const t of b.transactions) if (want.has(t.id)) { t.categoryId = cat; delete t.splits; n++; }
    const text = cleanString(rule, 60);
    if (text && cat) {
      b.rules = b.rules.filter(r => r.text.toLowerCase() !== text.toLowerCase()).concat([{ text, categoryId: cat }]).slice(-1000);
      for (const t of b.transactions) if (!t.categoryId && B.categorise(t.description, [{ text, categoryId: cat }])) { t.categoryId = cat; n++; }
    }
    this.save();
    return n;
  }
  deleteRule(text) { const b = this.budget(); b.rules = b.rules.filter(r => r.text !== text); this.save(); }
  /** Tie transactions to a case (money in and out on a dispute), or clear with ''. */
  setTransactionCase(ids, caseName) {
    const b = this.budget(), want = new Set(ids || []), c = cleanString(caseName, 120);
    let n = 0;
    for (const t of b.transactions) if (want.has(t.id)) { t.caseName = c; n++; }
    this.save();
    return n;
  }
  /** Payments for a project: they count as Spent on its Budget & notes. '' takes them off. */
  setTransactionProject(ids, projectId) {
    const b = this.budget(), want = new Set(ids || []);
    const p = projectId ? (this.data.projects || []).find(x => x.id === String(projectId)) : null;
    if (projectId && !p) throw new Error('Project not found');
    let n = 0;
    for (const t of b.transactions) if (want.has(t.id)) { t.projectId = p ? p.id : ''; n++; }
    this.save();
    return n;
  }
  /** A project's payments from Money: [{ id, date, description, amount (pence, minus = paid out) }]. */
  projectTransactions(projectId) {
    return (((this.data.budget || {}).transactions) || []).filter(t => t.projectId && t.projectId === projectId).map(t => ({ id: t.id, date: t.date, description: t.description, amount: t.amount }));
  }
  /** Fix a transaction: its date, amount (pence, minus = money out), description or note. It's matched to bills again. */
  editTransaction(id, patch) {
    const B = require('./budget'), b = this.budget(), t = b.transactions.find(x => x.id === id);
    if (!t) throw new Error('Transaction not found');
    patch = patch || {};
    if (patch.date !== undefined) { const d = cleanDate(patch.date); if (!d) throw new Error('Enter the date.'); t.date = d; }
    if (patch.amount !== undefined) { const a = Math.round(Number(patch.amount)); if (!Number.isFinite(a) || !a) throw new Error('Enter the amount.'); if (a !== t.amount && (t.splits || []).length) t.splits = []; t.amount = a; }
    if (patch.description !== undefined) { const d = cleanString(patch.description, 300); if (!d) throw new Error('Enter what it was.'); t.description = d; }
    if (patch.note !== undefined) t.note = cleanString(patch.note, 500);
    if (patch.balance === null) delete t.balance; // a balance from a row that was read wrongly
    t.edited = nowIso();
    if (t.billId && !b.regular.some(r => r.id === t.billId && B.matchesRegular(t, r))) t.billId = '';
    if (!t.billId) { const r = b.regular.find(x => B.matchesRegular(t, x)); if (r) t.billId = r.id; }
    this.save(); return t;
  }
  /** Bill and income names with bank wording or numbers in them, and the tidy name for each (change = true to rename them). */
  tidyRegularNames(change) {
    const B = require('./budget'), b = this.budget(), out = [];
    for (const r of b.regular) { const t = B.tidyName(r.name); if (t && t !== r.name && t.length >= 2) { out.push({ id: r.id, from: r.name, to: t }); if (change) r.name = t; } }
    if (change && out.length) this.save();
    return out;
  }
  setTransactionNote(id, note) { const t = this.budget().transactions.find(x => x.id === id); if (!t) throw new Error('Transaction not found'); t.note = cleanString(note, 500); this.save(); }
  deleteTransactions(ids) { const b = this.budget(), want = new Set(ids || []); const before = b.transactions.length; b.transactions = b.transactions.filter(t => !want.has(t.id)); this.save(); return before - b.transactions.length; }
  // ----- savings goals -----
  saveGoal(input) {
    const b = this.budget();
    const ex = input && input.id ? b.goals.find(g => g.id === input.id) : null;
    if (input && input.id && !ex) throw new Error('Goal not found');
    const g = { id: ex ? ex.id : uid(), name: cleanString(input.name, 80), target: Math.max(0, Math.round(Number(input.target) || 0)), by: cleanDate(input.by),
      match: cleanString(input.match, 60), notes: cleanString(input.notes, 1000), done: !!input.done, createdAt: ex ? ex.createdAt : nowIso(), money: ex ? ex.money || [] : [] };
    if (!g.name) throw new Error('Give the goal a name.');
    if (!g.target) throw new Error('Enter how much you want to save.');
    if (!ex) { const start = Math.round(Number(input.start) || 0); if (start) g.money.push({ id: uid(), date: todayIso(), amount: start, note: 'Saved already', start: true }); }
    if (ex) Object.assign(ex, g); else b.goals.push(g);
    if (g.match) { const sc = (b.categories.find(c => c.kind === 'savings') || {}).id || ''; for (const t of b.transactions) if (!t.goalId && t.amount < 0 && t.description.toLowerCase().includes(g.match.toLowerCase())) { t.goalId = g.id; if (!t.categoryId && sc) t.categoryId = sc; } }
    this.save();
    return ex || g;
  }
  deleteGoal(id) { const b = this.budget(); b.goals = b.goals.filter(g => g.id !== id); for (const t of b.transactions) if (t.goalId === id) t.goalId = ''; this.save(); }
  /** Money put in (or taken out, as a minus) by hand. */
  addGoalMoney(id, m) {
    const g = this.budget().goals.find(x => x.id === id); if (!g) throw new Error('Goal not found');
    const amount = Math.round(Number(m && m.amount));
    if (!Number.isFinite(amount) || !amount) throw new Error('Enter an amount.');
    g.money.push({ id: uid(), date: cleanDate(m.date) || todayIso(), amount, note: cleanString(m.note, 200) });
    g.money.sort((x, y) => x.date.localeCompare(y.date));
    this.save();
  }
  removeGoalMoney(id, moneyId) { const g = this.budget().goals.find(x => x.id === id); if (!g) throw new Error('Goal not found'); g.money = g.money.filter(m => m.id !== moneyId); this.save(); }
  /** Count transactions towards a goal ('' to take them off). They go in the Savings category if they have none. */
  setTransactionGoal(ids, goalId) {
    const b = this.budget(), want = new Set(ids || []);
    const g = goalId ? b.goals.find(x => x.id === goalId) : null;
    if (goalId && !g) throw new Error('Goal not found');
    const sc = (b.categories.find(c => c.kind === 'savings') || {}).id || '';
    let n = 0;
    for (const t of b.transactions) if (want.has(t.id)) { t.goalId = g ? g.id : ''; if (g && !t.categoryId && sc) t.categoryId = sc; n++; }
    this.save();
    return n;
  }

  /** A regular bill or income. */
  saveRegular(input) {
    const B = require('./budget');
    const b = this.budget();
    const ex = input && input.id ? b.regular.find(r => r.id === input.id) : null;
    if (input && input.id && !ex) throw new Error('Not found');
    const r = {
      id: ex ? ex.id : uid(), kind: input.kind === 'income' ? 'income' : 'bill',
      name: cleanString(input.name, 80), amount: Math.max(0, Math.round(Number(input.amount) || 0)),
      every: B.EVERY[input.every] ? input.every : 'month', next: cleanDate(input.next), ends: cleanDate(input.ends),
      categoryId: this._budgetCat(input.categoryId), match: cleanString(input.match, 60), renews: cleanDate(input.renews),
      notes: cleanString(input.notes, 1000), lastSeen: ex ? ex.lastSeen || '' : '', history: ex ? ex.history || [] : [],
      subscription: !!input.subscription && input.kind !== 'income'
    };
    if (!r.name) throw new Error('Give it a name.');
    if (!r.amount) throw new Error('Enter the amount.');
    if (!r.next) throw new Error('Enter when it\'s next due.');
    if (ex && ex.amount && ex.amount !== r.amount) r.history = r.history.concat([{ date: todayIso(), from: ex.amount, to: r.amount, typed: true }]).slice(-50);
    if (ex) Object.assign(ex, r); else b.regular.push(r);
    if (r.match) for (const t of b.transactions) if (!t.billId && B.matchesRegular(t, r)) { t.billId = r.id; if (!t.categoryId && r.categoryId) t.categoryId = r.categoryId; }
    if (r.categoryId) for (const t of b.transactions) if (t.billId === r.id && !t.categoryId) t.categoryId = r.categoryId; // its payments with no category get the bill's
    this.save();
    return ex || r;
  }
  deleteRegular(id) { const b = this.budget(); b.regular = b.regular.filter(r => r.id !== id); for (const t of b.transactions) if (t.billId === id) t.billId = ''; this.save(); }

  // ---------- insurance policies ----------
  _normalisePolicy(input, existing) {
    const p = { id: (existing && existing.id) || uid(), createdAt: (existing && existing.createdAt) || nowIso() };
    const get = (k) => input[k] !== undefined ? input[k] : existing && existing[k];
    p.insurer = cleanString(get('insurer'), 120);
    p.type = POLICY_TYPES.includes(get('type')) ? get('type') : 'Other';
    p.policyNumber = cleanString(get('policyNumber'), 80);
    p.renewalDate = cleanDate(get('renewalDate'));
    p.premium = cleanMoney(get('premium'));
    p.excess = cleanMoney(get('excess'));
    p.coverLimit = cleanMoney(get('coverLimit'));
    p.claimsPhone = cleanString(get('claimsPhone'), 40);
    p.notes = cleanString(get('notes'), 2000);
    // Past terms: what each year cost and who with, to compare at renewal time.
    p.history = (existing && Array.isArray(existing.history) ? existing.history : []).filter(h => h && h.id);
    return p;
  }
  savePolicy(input) {
    if (!input || typeof input !== 'object') throw new Error('Invalid policy');
    const existing = input.id ? this.data.policies.find(p => p.id === input.id) : null;
    if (input.id && !existing) throw new Error('Policy not found');
    const p = this._normalisePolicy(input, existing);
    if (!p.insurer) throw new Error('Enter the insurer\'s name.');
    if (existing) Object.assign(existing, p); else this.data.policies.push(p);
    this.save();
    return existing || p;
  }
  /** Record a renewal: the term that's ending goes into the premium history, and the policy gets the new details. */
  renewPolicy(id, input) {
    const p = this.data.policies.find(x => x.id === id);
    if (!p) throw new Error('Policy not found');
    const premium = cleanMoney(input.premium);
    const renewalDate = cleanDate(input.renewalDate);
    if (premium === null) throw new Error('Enter the new premium in pounds.');
    if (!renewalDate) throw new Error('Enter the date the new term ends (the next renewal date).');
    if (p.renewalDate && renewalDate <= p.renewalDate) throw new Error('The next renewal date should be after the current one.');
    p.history.push({ id: uid(), endedOn: p.renewalDate, insurer: p.insurer, policyNumber: p.policyNumber, premium: p.premium, excess: p.excess, coverLimit: p.coverLimit, note: cleanString(input.note, 300), recordedAt: nowIso() });
    const insurer = cleanString(input.insurer, 120);
    if (insurer) p.insurer = insurer;
    if (input.policyNumber !== undefined && cleanString(input.policyNumber, 80)) p.policyNumber = cleanString(input.policyNumber, 80);
    if (input.excess !== undefined && input.excess !== '') p.excess = cleanMoney(input.excess);
    p.premium = premium;
    p.renewalDate = renewalDate;
    this.save();
    return p;
  }
  /** Add an earlier year by hand (e.g. from old paperwork). */
  addPolicyHistory(id, input) {
    const p = this.data.policies.find(x => x.id === id);
    if (!p) throw new Error('Policy not found');
    const premium = cleanMoney(input.premium), endedOn = cleanDate(input.endedOn);
    if (premium === null || !endedOn) throw new Error('Enter the premium and the date that term ended.');
    p.history.push({ id: uid(), endedOn, insurer: cleanString(input.insurer, 120) || p.insurer, policyNumber: '', premium, excess: cleanMoney(input.excess), coverLimit: null, note: cleanString(input.note, 300), recordedAt: nowIso() });
    p.history.sort((x, y) => (x.endedOn || '').localeCompare(y.endedOn || ''));
    this.save();
    return p;
  }
  removePolicyHistory(id, hid) {
    const p = this.data.policies.find(x => x.id === id);
    if (!p) throw new Error('Policy not found');
    p.history = p.history.filter(h => h.id !== hid);
    this.save();
  }
  deletePolicy(id) {
    const i = this.data.policies.findIndex(p => p.id === id);
    if (i < 0) return false;
    this.data.policies.splice(i, 1);
    for (const a of this.allAssets()) if (a.policyId === id) a.policyId = '';
    this.save();
    return true;
  }
  /** Link or unlink items to a policy. */
  setPolicyItems(policyId, assetIds) {
    const pol = this.data.policies.find(p => p.id === policyId);
    if (!pol) throw new Error('Policy not found');
    const want = new Set(assetIds || []);
    for (const a of this.allAssets()) {
      if (want.has(a.id)) a.policyId = policyId;
      else if (a.policyId === policyId) a.policyId = '';
    }
    this.save();
  }

  // ---------- automatic backups ----------
  setAutoBackup(patch) {
    const ab = this.data.settings.autoBackup;
    if (patch.enabled !== undefined) ab.enabled = !!patch.enabled;
    if (patch.folder !== undefined) ab.folder = cleanString(patch.folder, 500);
    if (patch.every !== undefined && ['daily', 'weekly', 'monthly'].includes(patch.every)) ab.every = patch.every;
    if (patch.keep !== undefined) { const n = parseInt(patch.keep, 10); if (n >= 1 && n <= 50) ab.keep = n; }
    if (ab.enabled && !ab.folder) throw new Error('Choose a folder for automatic backups.');
    this.save();
    return ab;
  }
  autoBackupDue(now = new Date()) {
    const ab = this.data.settings.autoBackup;
    if (!ab.enabled || !ab.folder) return false;
    if (!ab.last) return true;
    const gap = { daily: 1, weekly: 7, monthly: 30 }[ab.every] || 7;
    return (now - new Date(ab.last)) >= gap * 86400000 - 3600000; // an hour's slack
  }
  /** Make a full backup into the chosen folder and keep only the newest N. */
  runAutoBackup() {
    const ab = this.data.settings.autoBackup;
    try {
      if (!fs.existsSync(ab.folder)) throw new Error(`The backup folder isn't available: ${ab.folder}. If it's on a USB stick, plug it in.`);
      const dest = this.backupTo(ab.folder);
      const ours = fs.readdirSync(ab.folder).filter(f => /^OpenSafe-backup-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}/.test(f) && fs.statSync(path.join(ab.folder, f)).isDirectory()).sort();
      while (ours.length > ab.keep) fs.rmSync(path.join(ab.folder, ours.shift()), { recursive: true, force: true });
      ab.last = nowIso(); ab.lastError = '';
      this.save();
      return { ok: true, dest };
    } catch (e) {
      ab.lastError = e.message; ab.lastErrorAt = nowIso();
      try { this.save(); } catch (_) { /* ignore */ }
      return { ok: false, error: e.message };
    }
  }

  summary() {
    const rates = this.data.settings.depreciation || {};
    const vn = (a) => valueNow(a, rates);
    const all = this.allAssets();
    const here = all.filter(a => !GONE.includes(a.status));
    const active = here.filter(a => !NOT_MINE.includes(a.status)); // what you own: used for values and insurance
    const sum = (k) => active.reduce((t, a) => t + (a[k] || 0), 0);
    const byOwner = {};
    for (const a of active) { if (!a.owner) continue; byOwner[a.owner] = byOwner[a.owner] || { count: 0, value: 0 }; byOwner[a.owner].count++; byOwner[a.owner].value += vn(a); }
    const byCategory = {};
    for (const a of active) {
      const c = a.category || 'Uncategorised';
      byCategory[c] = byCategory[c] || { count: 0, value: 0 };
      byCategory[c].count++;
      byCategory[c].value += vn(a);
    }
    // Value and count for every place, including the places that contain it ("Home" includes "Home / Garage").
    const byLocation = {};
    for (const a of active) {
      const parts = (a.location || '').split(' / ').filter(Boolean);
      const paths = parts.length ? parts.map((_, i) => parts.slice(0, i + 1).join(' / ')) : ['No location'];
      for (const p of paths) {
        byLocation[p] = byLocation[p] || { count: 0, value: 0 };
        byLocation[p].count++;
        byLocation[p].value += vn(a);
      }
    }
    const uninsured = active.filter(a => !a.insurer && !a.policyId && (a.currentValue ?? a.purchasePrice ?? 0) > 0).length;
    const noSerial = active.filter(a => !a.serial).length;
    const noReceipt = active.filter(a => !a.documents.some(d => d.type === 'Receipt')).length;
    return {
      count: active.length,
      borrowedCount: here.length - active.length,
      totalCount: all.length,
      purchaseTotal: sum('purchasePrice'),
      currentTotal: active.reduce((t, a) => t + vn(a), 0),
      estimatedCount: active.filter(a => (a.currentValue === null || a.currentValue === undefined) && estimateValue(a, rates) !== null).length,
      insuredTotal: sum('insuredValue'),
      byCategory, byLocation, byOwner, uninsured, noSerial, noReceipt
    };
  }

  toCSV() {
    const cols = ['name', 'category', 'location', 'brand', 'model', 'serial', 'status', 'condition',
      'purchaseDate', 'purchasePrice', 'supplier', 'currentValue', 'warrantyExpiry', 'insurer',
      'policyNumber', 'insuredValue', 'barcode', 'webLink', 'foreignCurrency', 'foreignPrice', 'owner', 'borrowedFrom', 'returnBy', 'lentTo', 'lentContact', 'lentDate', 'dueBack', 'soldDate', 'soldPrice', 'soldTo',
      'reg', 'vin', 'engineNo', 'mileage', 'motDue', 'taxDue', 'hin', 'engineHours', 'tags', 'notes', 'photos', 'documents'];
    const esc = (v) => {
      let s = v === null || v === undefined ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
      return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    const rows = [cols.join(',')];
    for (const a of this.allAssets()) {
      rows.push(cols.map(c => {
        if (c === 'tags') return esc(a.tags.join('; '));
        if (['reg', 'vin', 'engineNo', 'mileage', 'motDue', 'taxDue', 'hin', 'engineHours'].includes(c)) return esc((a.details || {})[c]);
        if (c === 'insurer' && !a.insurer && a.policyId) { const p = (this.data.policies || []).find(x => x.id === a.policyId); return esc(p ? p.insurer : ''); }
        if (c === 'policyNumber' && !a.policyNumber && a.policyId) { const p = (this.data.policies || []).find(x => x.id === a.policyId); return esc(p ? p.policyNumber : ''); }
        if (c === 'photos') return esc(a.photos.length);
        if (c === 'documents') return esc(a.documents.length);
        return esc(a[c]);
      }).join(','));
    }
    return '﻿' + rows.join('\r\n');
  }

  // ---------- full backup / restore (folder copy) ----------
  backupTo(destParent) {
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
    const dest = path.join(destParent, `OpenSafe-backup-${stamp}`);
    fs.mkdirSync(dest, { recursive: true });
    for (const f of [this.file, this.binFile, this.securityFile]) {
      if (fs.existsSync(f)) fs.copyFileSync(f, path.join(dest, path.basename(f)));
    }
    if (fs.existsSync(this.attachDir)) fs.cpSync(this.attachDir, path.join(dest, 'attachments'), { recursive: true });
    return dest;
  }

  /**
   * Restore a backup folder.
   * - An encrypted backup replaces everything, including the password: OpenSafe locks
   *   and needs the password that was in use when the backup was made. Returns { locked: true }.
   * - A plain backup is restored into the current setup (and encrypted if protection is on).
   */
  restoreFrom(srcDir) {
    const sJson = path.join(srcDir, 'opensafe-data.json');
    const sBin = path.join(srcDir, 'opensafe-data.bin');
    const sSec = path.join(srcDir, 'security.json');
    const sAttach = path.join(srcDir, 'attachments');
    const encrypted = fs.existsSync(sSec);
    if (!fs.existsSync(sJson) && !fs.existsSync(sBin)) throw new Error('That folder is not an OpenSafe backup (no opensafe-data file).');
    if (encrypted && !fs.existsSync(sBin)) throw new Error('This backup is incomplete: its data file is missing.');
    if (!encrypted) {
      const raw = fs.readFileSync(sJson);
      if (sec.isSealed(raw)) throw new Error('This backup is encrypted but its security.json file is missing, so it can\'t be opened.');
      let parsed;
      try { parsed = JSON.parse(raw.toString('utf8')); } catch (_) { throw new Error('Backup file is not valid OpenSafe data.'); }
      if (!parsed || !Array.isArray(parsed.assets)) throw new Error('Backup file is not valid OpenSafe data.');
      if (this.data && this.data.vault) throw new Error('This older backup has no vault. Move your vault items out and remove the vault before restoring it, so nothing in the vault is lost.');
      this.backupTo(this.backupDir); // safety copy of what we have now
      const keepSettings = this.data.settings;
      this.data = this._migrate(parsed);
      this.data.settings.phoneToken = keepSettings.phoneToken;
      fs.rmSync(this.attachDir, { recursive: true, force: true });
      if (fs.existsSync(sAttach)) fs.cpSync(sAttach, this.attachDir, { recursive: true });
      else fs.mkdirSync(this.attachDir, { recursive: true });
      this.save();
      this._sealPending();
      return { locked: false };
    }
    try { JSON.parse(fs.readFileSync(sSec, 'utf8')).password.wrap.ct.length; } catch (_) { throw new Error('This backup\'s security.json file is damaged.'); }
    this.backupTo(this.backupDir); // safety copy (stays encrypted if it was)
    fs.copyFileSync(sSec, this.securityFile + '.restoring');
    fs.copyFileSync(sBin, this.binFile + '.restoring');
    fs.rmSync(this.attachDir, { recursive: true, force: true });
    if (fs.existsSync(sAttach)) fs.cpSync(sAttach, this.attachDir, { recursive: true });
    else fs.mkdirSync(this.attachDir, { recursive: true });
    fs.renameSync(this.binFile + '.restoring', this.binFile);
    fs.renameSync(this.securityFile + '.restoring', this.securityFile);
    if (fs.existsSync(this.file)) fs.unlinkSync(this.file);
    this.lock();
    return { locked: true };
  }

  // ---------- password protection ----------
  static validPassword(pw) {
    if (typeof pw !== 'string' || pw.length < 8) throw Object.assign(new Error('Use at least 8 characters for your password.'), { code: 'WEAK' });
    if (pw.length > 256) throw new Error('That password is too long.');
  }

  /** Walk a folder and encrypt every file that isn't encrypted yet (master key). */
  _sealTree(dir) {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { this._sealTree(p); continue; }
      if (ent.name.endsWith('.tmp')) { fs.unlinkSync(p); continue; }
      const buf = fs.readFileSync(p);
      if (sec.isSealed(buf)) continue;
      const daily = ent.name.match(/^(opensafe-\d{4}-\d{2}-\d{2})\.json$/);
      if (daily && dir === this.backupDir) {
        const bin = path.join(dir, daily[1] + '.bin');
        if (!fs.existsSync(bin)) this._atomicWrite(bin, this._seal(buf));
        fs.unlinkSync(p);
      } else {
        this._atomicWrite(p, this._seal(buf));
      }
    }
  }
  /** Decrypt every file under a folder (used when turning protection off). */
  _unsealTree(dir) {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { this._unsealTree(p); continue; }
      const buf = fs.readFileSync(p);
      if (!sec.isSealed(buf)) continue;
      const plain = this._open(buf);
      const daily = ent.name.match(/^(opensafe-\d{4}-\d{2}-\d{2})\.bin$/);
      if (daily && dir === this.backupDir) {
        this._atomicWrite(path.join(dir, daily[1] + '.json'), plain);
        fs.unlinkSync(p);
      } else {
        this._atomicWrite(p, plain);
      }
    }
  }
  /** Finish any half-done encryption (e.g. if the PC lost power while turning protection on). */
  _sealPending() {
    if (!this.isEncrypted() || this.isLocked()) return;
    this._sealTree(this.attachDir);
    this._sealTree(this.backupDir);
    for (const f of fs.readdirSync(this.dir)) {
      if (!/\.corrupt-\d+$/.test(f)) continue; // damaged copies of the data file
      const p = path.join(this.dir, f);
      const buf = fs.readFileSync(p);
      if (!sec.isSealed(buf)) this._atomicWrite(p, this._seal(buf));
    }
    if (fs.existsSync(this.binFile) && fs.existsSync(this.file)) fs.unlinkSync(this.file);
  }

  /** Turn protection on. Returns the recovery key, which is shown to the user once. */
  async enableEncryption(password) {
    if (this.isEncrypted()) throw new Error('Password protection is already on.');
    if (!this.data) throw new Error('OpenSafe is locked.');
    Store.validPassword(password);
    const mk = sec.randomKey();
    const recoveryKey = sec.newRecoveryKey();
    const pwSalt = sec.randomSalt(), recSalt = sec.randomSalt();
    const params = { N: sec.SCRYPT.N, r: sec.SCRYPT.r, p: sec.SCRYPT.p };
    const pwKek = await sec.kdf(password, pwSalt, params);
    const rec = await sec.recoveryMaterial(recoveryKey, recSalt, params);
    // The security file goes first, so an interruption never leaves files encrypted with a lost key.
    this._writeSecurity({
      version: 1, kdf: params,
      password: { salt: pwSalt, wrap: sec.wrap(pwKek, mk) },
      recovery: { salt: recSalt, wrap: sec.wrap(rec.kek, mk), pub: rec.x.publicDer }
    });
    this.keys = { [sec.KEY_MASTER]: mk };
    this.save();
    this._sealPending();
    return recoveryKey;
  }

  async _checkPassword(password) {
    const s = this._security();
    const mk = sec.unwrap(await sec.kdf(password, s.password.salt, s.kdf), s.password.wrap);
    return mk;
  }

  async unlock(password) {
    if (!this.isEncrypted()) { if (!this.data) this.load(); return true; }
    const mk = await this._checkPassword(String(password || ''));
    if (!mk) throw Object.assign(new Error('That password isn\'t right.'), { code: 'WRONG_PASSWORD' });
    this.keys = { [sec.KEY_MASTER]: mk };
    this.load();
    this._sealPending();
    return true;
  }

  /** Forgotten password: open with the recovery key and set a new password. */
  async recover(recoveryKey, newPassword) {
    if (!this.isEncrypted()) throw new Error('Password protection isn\'t on.');
    if (!sec.looksLikeRecoveryKey(recoveryKey)) throw Object.assign(new Error('A recovery key has 24 letters and numbers, like ABCD-EFGH-JKMN-PQRS-TVWX-YZ12.'), { code: 'WRONG_RECOVERY' });
    Store.validPassword(newPassword);
    const s = this._security();
    const rec = await sec.recoveryMaterial(recoveryKey, s.recovery.salt, s.kdf);
    const mk = sec.unwrap(rec.kek, s.recovery.wrap);
    if (!mk) throw Object.assign(new Error('That recovery key isn\'t right.'), { code: 'WRONG_RECOVERY' });
    const salt = sec.randomSalt();
    s.password = { salt, wrap: sec.wrap(await sec.kdf(newPassword, salt, s.kdf), mk) };
    this._writeSecurity(s);
    this.keys = { [sec.KEY_MASTER]: mk };
    this.load();
    this._sealPending();
    return true;
  }

  async changePassword(current, next) {
    if (this.isLocked() || !this.isEncrypted()) throw new Error('Unlock OpenSafe first.');
    const mk = await this._checkPassword(String(current || ''));
    if (!mk || !mk.equals(this.keys[sec.KEY_MASTER])) throw Object.assign(new Error('Your current password isn\'t right.'), { code: 'WRONG_PASSWORD' });
    Store.validPassword(next);
    const s = this._security();
    const salt = sec.randomSalt();
    s.password = { salt, wrap: sec.wrap(await sec.kdf(next, salt, s.kdf), mk) };
    this._writeSecurity(s);
    return true;
  }

  /** Replace the recovery key (the old one stops working). Returns the new key. */
  async newRecoveryKey(password) {
    if (this.isLocked() || !this.isEncrypted()) throw new Error('Unlock OpenSafe first.');
    const mk = await this._checkPassword(String(password || ''));
    if (!mk || !mk.equals(this.keys[sec.KEY_MASTER])) throw Object.assign(new Error('That password isn\'t right.'), { code: 'WRONG_PASSWORD' });
    if (this.data.vault && !this.keys[sec.KEY_VAULT]) throw Object.assign(new Error('Unlock the vault first, so the new recovery key can open it too.'), { code: 'VAULT_LOCKED' });
    const s = this._security();
    const recoveryKey = sec.newRecoveryKey();
    const recSalt = sec.randomSalt();
    const rec = await sec.recoveryMaterial(recoveryKey, recSalt, s.kdf);
    s.recovery = { salt: recSalt, wrap: sec.wrap(rec.kek, mk), pub: rec.x.publicDer };
    this._writeSecurity(s);
    if (this.data.vault) { this.data.vault.recovery = sec.wrapForRecovery(rec.x.publicDer, this.keys[sec.KEY_VAULT]); this.save(); }
    return recoveryKey;
  }

  async disableEncryption(password) {
    if (this.isLocked() || !this.isEncrypted()) throw new Error('Unlock OpenSafe first.');
    const mk = await this._checkPassword(String(password || ''));
    if (!mk || !mk.equals(this.keys[sec.KEY_MASTER])) throw Object.assign(new Error('That password isn\'t right.'), { code: 'WRONG_PASSWORD' });
    if (this.data.vault) throw new Error('Move everything out of the vault and remove it first. The vault needs password protection.');
    this._unsealTree(this.attachDir);
    this._unsealTree(this.backupDir);
    for (const f of fs.readdirSync(this.dir)) if (/\.corrupt-\d+$/.test(f)) { const p = path.join(this.dir, f); const b = fs.readFileSync(p); if (sec.isSealed(b)) this._atomicWrite(p, this._open(b)); }
    this._atomicWrite(this.file, Buffer.from(JSON.stringify(this.data, null, 2)));
    fs.unlinkSync(this.securityFile); // from here on, plain files
    if (fs.existsSync(this.binFile)) fs.unlinkSync(this.binFile);
    this.keys = null;
    this.save();
    return true;
  }

  lock() {
    this.keys = null;
    this.data = null;
    this.vault = null;
    this._vaultPlain = null;
  }

  // ---------- vault ----------
  static validPin(pin) {
    if (typeof pin !== 'string' || !/^\d{4,8}$/.test(pin)) throw Object.assign(new Error('The PIN must be 4 to 8 digits.'), { code: 'WEAK' });
  }
  vaultExists() { return !!(this.data && this.data.vault); }
  vaultUnlocked() { return !!this.vault; }

  async setupVault(pin) {
    if (!this.isEncrypted() || this.isLocked()) throw new Error('Turn on password protection first. The vault is encrypted inside it.');
    if (this.data.vault) throw new Error('The vault is already set up.');
    Store.validPin(pin);
    const vk = sec.randomKey();
    const salt = sec.randomSalt();
    const s = this._security();
    this.data.vault = {
      pin: { salt, wrap: sec.wrap(await sec.kdf(pin, salt, s.kdf), vk) },
      recovery: sec.wrapForRecovery(s.recovery.pub, vk),
      blob: null
    };
    this.keys[sec.KEY_VAULT] = vk;
    this.vault = { assets: [], fileMeta: {}, bin: [] };
    this.save();
    return true;
  }

  _openVault(vk) {
    this.keys[sec.KEY_VAULT] = vk;
    let v = { assets: [], fileMeta: {} };
    if (this.data.vault.blob) v = JSON.parse(sec.open(this.keys, Buffer.from(this.data.vault.blob, 'base64')).toString('utf8'));
    v.assets = Array.isArray(v.assets) ? v.assets.map(a => this._normaliseAsset(a, a, true)) : [];
    v.fileMeta = v.fileMeta && typeof v.fileMeta === 'object' ? v.fileMeta : {};
    v.bin = Array.isArray(v.bin) ? v.bin.filter(b => b && b.asset && b.asset.id).map(b => ({ asset: this._normaliseAsset(b.asset, b.asset, true), deletedAt: b.deletedAt || nowIso() })) : [];
    v.library = Array.isArray(v.library) ? v.library.filter(e => e && e.id).map(e => Object.assign(this._normaliseLibrary(e, e), { updatedAt: e.updatedAt || nowIso() })) : [];
    v.libBin = Array.isArray(v.libBin) ? v.libBin.filter(b => b && b.entry && b.entry.id) : [];
    v.docText = v.docText && typeof v.docText === 'object' ? v.docText : {};
    // forget names of vault files that no longer exist (items in the bin still count)
    const live = new Set();
    for (const a of [...this.data.assets, ...(this.data.bin || []).map(b => b.asset)]) for (const r of [...a.photos, ...a.documents]) if (r.vault) live.add(r.id);
    for (const id of Object.keys(v.fileMeta)) if (!live.has(id)) delete v.fileMeta[id];
    this.vault = v;
    this._vaultPlain = this.data.vault.blob ? this._vaultJson(v) : null;
  }

  async unlockVault(pin) {
    if (this.isLocked()) throw new Error('Unlock OpenSafe first.');
    if (!this.data.vault) throw new Error('The vault isn\'t set up.');
    const now = Date.now();
    this._pin = this._pin || { fails: 0, until: 0 };
    if (this._pin.until > now) {
      const secs = Math.ceil((this._pin.until - now) / 1000);
      throw Object.assign(new Error(`Too many wrong PINs. Try again in ${secs} seconds.`), { code: 'PIN_WAIT', wait: secs });
    }
    const vk = sec.unwrap(await sec.kdf(String(pin || ''), this.data.vault.pin.salt, this._security().kdf), this.data.vault.pin.wrap);
    if (!vk) {
      this._pin.fails++;
      if (this._pin.fails >= 5) this._pin.until = Date.now() + 30000 * Math.pow(2, this._pin.fails - 5);
      const left = Math.max(0, 5 - this._pin.fails);
      throw Object.assign(new Error(left ? `Wrong PIN. ${left} more ${left === 1 ? 'try' : 'tries'} before a short wait.` : 'Wrong PIN. Please wait before trying again.'), { code: 'WRONG_PIN' });
    }
    this._pin = { fails: 0, until: 0 };
    this._openVault(vk);
    try { this.purgeOldBin(); } catch (_) { /* keep the vault opening */ }
    return true;
  }

  lockVault() {
    if (this.keys) delete this.keys[sec.KEY_VAULT];
    this.vault = null;
  }

  async changePin(current, next) {
    if (!this.vault) throw new Error('Unlock the vault first.');
    const vk = sec.unwrap(await sec.kdf(String(current || ''), this.data.vault.pin.salt, this._security().kdf), this.data.vault.pin.wrap);
    if (!vk || !vk.equals(this.keys[sec.KEY_VAULT])) throw Object.assign(new Error('Your current PIN isn\'t right.'), { code: 'WRONG_PIN' });
    Store.validPin(next);
    const salt = sec.randomSalt();
    this.data.vault.pin = { salt, wrap: sec.wrap(await sec.kdf(next, salt, this._security().kdf), vk) };
    this.save();
    return true;
  }

  /** Forgotten PIN: open the vault with the recovery key and set a new PIN. */
  async recoverVaultPin(recoveryKey, newPin) {
    if (this.isLocked()) throw new Error('Unlock OpenSafe first.');
    if (!this.data.vault) throw new Error('The vault isn\'t set up.');
    if (!sec.looksLikeRecoveryKey(recoveryKey)) throw Object.assign(new Error('A recovery key has 24 letters and numbers, like ABCD-EFGH-JKMN-PQRS-TVWX-YZ12.'), { code: 'WRONG_RECOVERY' });
    Store.validPin(newPin);
    const s = this._security();
    const rec = await sec.recoveryMaterial(recoveryKey, s.recovery.salt, s.kdf);
    const vk = sec.unwrapWithRecovery(rec.x.privateKey, this.data.vault.recovery);
    if (!vk) throw Object.assign(new Error('That recovery key isn\'t right.'), { code: 'WRONG_RECOVERY' });
    const salt = sec.randomSalt();
    this.data.vault.pin = { salt, wrap: sec.wrap(await sec.kdf(newPin, salt, s.kdf), vk) };
    this._pin = { fails: 0, until: 0 };
    this._openVault(vk);
    this.save();
    return true;
  }

  removeVault() {
    if (!this.vault) throw new Error('Unlock the vault first.');
    const files = this.data.assets.reduce((n, a) => n + [...a.photos, ...a.documents].filter(r => r.vault).length, 0);
    if (this.vault.assets.length || files) throw new Error(`Move everything out of the vault first (${this.vault.assets.length} item(s) and ${files} file(s) are still in it).`);
    if ((this.vault.bin || []).length) throw new Error(`The vault's deleted items (${this.vault.bin.length}) are still in its bin. Restore them or delete them for good first.`);
    if ((this.vault.library || []).length) throw new Error(`Move the vault's documents and data (${this.vault.library.length}) out of the vault first.`);
    if ((this.vault.libBin || []).length) throw new Error(`The vault's deleted documents and data (${this.vault.libBin.length}) are still in its bin. Restore them or delete them for good first.`);
    delete this.data.vault;
    this.lockVault();
    this.save();
    return true;
  }

  _reseal(assetId, file, keyId) {
    const p = this.attachmentPath(assetId, file);
    if (!fs.existsSync(p)) return;
    const plain = this._open(fs.readFileSync(p));
    this._atomicWrite(p, sec.seal(this.keys[keyId], keyId, plain));
  }

  _moveDocText(ids, toVault) {
    if (!this.vault) return;
    const from = toVault ? (this.data.docText = this.data.docText || {}) : (this.vault.docText = this.vault.docText || {});
    const to = toVault ? (this.vault.docText = this.vault.docText || {}) : (this.data.docText = this.data.docText || {});
    for (const id of ids) if (id in from) { to[id] = from[id]; delete from[id]; }
  }
  /** Move a whole item into the vault (toVault = true) or back out. */
  moveItemToVault(id, toVault) {
    if (!this.vault) throw Object.assign(new Error('Unlock the vault first.'), { code: 'VAULT_LOCKED' });
    const inVault = this.vault.assets.find(a => a.id === id);
    const normal = this.data.assets.find(a => a.id === id);
    if (toVault) {
      if (!normal) { if (inVault) return inVault; throw new Error('Item not found'); }
      for (const r of [...normal.photos, ...normal.documents]) {
        if (r.vault) { r.name = (this.vault.fileMeta[r.id] && this.vault.fileMeta[r.id].name) || r.name; delete r.vault; delete this.vault.fileMeta[r.id]; }
        this._reseal(id, r.file, sec.KEY_VAULT);
      }
      this._moveDocText(normal.documents.map(r => r.id), true);
      this.data.assets.splice(this.data.assets.indexOf(normal), 1);
      this.vault.assets.push(normal);
      this.save();
      return normal;
    }
    if (!inVault) { if (normal) return normal; throw new Error('Item not found'); }
    for (const r of [...inVault.photos, ...inVault.documents]) this._reseal(id, r.file, sec.KEY_MASTER);
    this._moveDocText(inVault.documents.map(r => r.id), false);
    this.vault.assets.splice(this.vault.assets.indexOf(inVault), 1);
    this.data.assets.push(inVault);
    this.save();
    return inVault;
  }

  /** Put one photo or document of a normal item into the vault (or take it out). */
  moveFileToVault(assetId, attId, toVault) {
    if (!this.vault) throw Object.assign(new Error('Unlock the vault first.'), { code: 'VAULT_LOCKED' });
    const asset = this.data.assets.find(a => a.id === assetId);
    if (!asset) throw new Error(this.vault.assets.some(a => a.id === assetId) ? 'This whole item is already in the vault.' : 'Item not found');
    const r = [...asset.photos, ...asset.documents].find(x => x.id === attId);
    if (!r) throw new Error('File not found');
    if (toVault && !r.vault) {
      this._reseal(assetId, r.file, sec.KEY_VAULT);
      this.vault.fileMeta[r.id] = { name: r.name };
      r.name = 'Vault file'; r.vault = true;
      this._moveDocText([r.id], true);
    } else if (!toVault && r.vault) {
      this._reseal(assetId, r.file, sec.KEY_MASTER);
      r.name = (this.vault.fileMeta[r.id] && this.vault.fileMeta[r.id].name) || 'file';
      delete r.vault; delete this.vault.fileMeta[r.id];
      this._moveDocText([r.id], false);
    }
    asset.updatedAt = nowIso();
    this.save();
    return r;
  }

  /** Copy of the visible items for the window: vault flags and real names where allowed. */
  viewAssets() {
    const meta = this.vault ? this.vault.fileMeta : {};
    const mapRec = (r) => {
      if (!r.vault) return Object.assign({}, r);
      return this.vault ? Object.assign({}, r, { name: (meta[r.id] && meta[r.id].name) || r.name, vaultFile: true })
        : Object.assign({}, r, { vaultFile: true, locked: true });
    };
    const map = (a, inVault) => Object.assign({}, a, { inVault, photos: a.photos.map(mapRec), documents: a.documents.map(mapRec) });
    return this.data.assets.map(a => map(a, false)).concat(this.vault ? this.vault.assets.map(a => map(a, true)) : []);
  }

  securityState() {
    return {
      encrypted: this.isEncrypted(),
      locked: this.isLocked(),
      vault: { exists: !!(this.data && this.data.vault), unlocked: !!this.vault }
    };
  }
}

module.exports = { POST_METHODS, LIBRARY_DOC_TYPES, VIDEO_EXT, GONE, NOT_MINE, Store, STATUSES, CONDITIONS, DOC_TYPES, POLICY_TYPES, DETAIL_FIELDS, cleanMoney, cleanDate, cleanLocation, inLocation, cleanUrl, estimateValue, valueNow, emptyData };
