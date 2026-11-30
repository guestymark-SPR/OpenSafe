'use strict';
/* OpenSafe Capture: add items on a phone or tablet, export them as one .opensafe file,
   import that file into OpenSafe on the PC. Everything is stored on this device
   (IndexedDB) until exported. No server, no account. */
(function () {
  const $ = (id) => document.getElementById(id);
  const FORMAT = 'opensafe-export';
  const FORMAT_VERSION = 1;          // items only
  const FORMAT_VERSION_CHANGES = 2;  // items plus changes from scanning labels (needs OpenSafe 1.6 or later)
  const FORMAT_VERSION_FILES = 3;    // changes that carry photos or receipts (needs OpenSafe 1.8 or later)
  const FORMAT_VERSION_DOCS = 4;     // scanned documents (needs OpenSafe 2.6 or later)
  const FORMAT_VERSION_SHARED = 5;   // files shared to Capture from other apps (needs OpenSafe 2.15 or later)
  const FORMAT_VERSION_V6 = 6;       // vehicle details, services, spending receipts, packing ticks (needs OpenSafe 2.31 or later)
  const NEEDS_V6 = '2.31';
  const FORMAT_VERSION_V7 = 7;       // phone calls (needs OpenSafe 2.36 or later)
  const FORMAT_VERSION_V9 = 9;       // appointments added, changed or deleted (needs OpenSafe 2.57 or later)
  const FORMAT_VERSION_V8 = 8;       // project steps ticked or added, and project spending (needs OpenSafe 2.47 or later)
  // Vehicle and boat details: the same boxes as on the PC (src/store.js DETAIL_FIELDS)
  const DET = { vehicle: ['reg', 'mileage', 'vin', 'engineNo', 'fuel', 'motDue', 'taxDue', 'serviceDue', 'colour'], boat: ['boatName', 'engineHours', 'hin', 'mmsi', 'callSign', 'mooring', 'serviceDue'] };
  const detName = (kind, k) => (kind === 'boat' ? 'b_' : 'd_') + k;
  const DEFAULT_CATS = ['Vehicles', 'Electronics', 'Computers & Phones', 'Tools', 'Camping & Outdoor', 'Motorbike Gear', 'Marine', 'Furniture', 'Appliances', 'Jewellery & Watches', 'Sports & Hobbies', 'Clothing', 'Other'];
  const DEFAULT_LOCS = ['Home', 'Garage', 'Car', 'Storage', 'Boat'];
  const FIELDS = ['name', 'category', 'location', 'brand', 'model', 'serial', 'barcode', 'webLink', 'condition', 'purchasePrice', 'currentValue', 'purchaseDate', 'warrantyExpiry', 'returnUntil', 'supplier', 'notes', 'tags'];

  // ---------- IndexedDB ----------
  let dbp = null;
  function db() {
    if (!dbp) dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open('opensafe-capture', 3);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('items')) d.createObjectStore('items', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv'); // the encrypted inventory file from the PC
        if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs', { keyPath: 'id' }); // scanned documents (pages as pictures)
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return dbp;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction('items', mode);
      const store = t.objectStore('items');
      let out;
      Promise.resolve(fn(store)).then(v => { out = v; });
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('Storage error'));
    });
  }
  const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const allItems = () => tx('readonly', s => req(s.getAll()));
  const putItem = (item) => tx('readwrite', s => req(s.put(item)));
  const delItem = (id) => tx('readwrite', s => req(s.delete(id)));

  async function kvGet(k) { const d = await db(); return new Promise((res, rej) => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
  async function kvSet(k, v) { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); if (v === undefined) t.objectStore('kv').delete(k); else t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); }

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition; // speaking instead of typing (see voiceWay)
  let voiceOn = null;
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = crypto.getRandomValues(new Uint8Array(1))[0] % 16; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ukDate = (s) => s ? new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
  const todayLocal = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  const gbp = (v) => { const n = Number(String(v || '').replace(/[£,\s]/g, '')); return v !== '' && Number.isFinite(n) ? new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format(n) : ''; };

  // ---------- UI helpers ----------
  function toast(msg, ms = 2800) {
    const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), ms);
  }
  function drawIcons(root) { if (window.icon) for (const el of root.querySelectorAll('[data-icon]')) if (!el.firstChild) el.innerHTML = icon(el.dataset.icon); }
  function sheet(html) { if (voiceOn) voiceOn.r.stop(); $('sheetBody').innerHTML = html; drawIcons($('sheetBody')); addMics($('sheetBody')); $('sheet').classList.remove('hidden'); }
  function closeSheet() { $('sheet').classList.add('hidden'); $('sheetBody').innerHTML = ''; }
  const urls = [];
  function blobUrl(b) { const u = URL.createObjectURL(b); urls.push(u); return u; }
  function freeUrls() { while (urls.length) URL.revokeObjectURL(urls.pop()); }

  // ---------- images ----------
  // The date a photo was taken, from its EXIF data (JPEG). Read before shrinking, which removes it.
  // Same rules as the PC's src/exif.js. Returns 'YYYY-MM-DD' or ''.
  async function photoDate(file) {
    try {
      if (!/jpe?g/i.test(file.type || file.name || '')) return '';
      const v = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
      if (v.getUint16(0) !== 0xffd8) return '';
      let i = 2;
      while (i + 4 < v.byteLength && v.getUint8(i) === 0xff) {
        const marker = v.getUint8(i + 1), len = v.getUint16(i + 2);
        if (marker === 0xda || marker === 0xd9) break;
        if (marker === 0xe1 && v.getUint32(i + 4) === 0x45786966 && v.getUint16(i + 8) === 0) {
          const start = i + 10, end = Math.min(v.byteLength, start + len - 8);
          const le = v.getUint16(start) === 0x4949;
          const u16 = (o) => start + o + 2 <= end ? v.getUint16(start + o, le) : 0;
          const u32 = (o) => start + o + 4 <= end ? v.getUint32(start + o, le) : 0;
          if (u16(2) !== 42) return '';
          const str = (o) => { let t = ''; for (let k = 0; k < 19 && start + o + k < end; k++) t += String.fromCharCode(v.getUint8(start + o + k)); return t; };
          const ifd = (off) => { const tags = {}; const n = u16(off); if (!n || n > 500) return tags; for (let k = 0; k < n; k++) { const e = off + 2 + k * 12; const tag = u16(e), type = u16(e + 2), count = u32(e + 4); if (type === 2 && count >= 19 && count <= 64) tags[tag] = str(u32(e + 8)); else if (type === 4) tags[tag] = u32(e + 8); } return tags; };
          const i0 = ifd(u32(4)); const ex = i0[0x8769] ? ifd(i0[0x8769]) : {};
          for (const val of [ex[0x9003], ex[0x9004], i0[0x0132]]) { const m = typeof val === 'string' && val.match(/^(\d{4}):(\d{2}):(\d{2})/); if (m && m[1] >= '1990' && m[2] >= '01' && m[2] <= '12' && m[3] >= '01' && m[3] <= '31') return `${m[1]}-${m[2]}-${m[3]}`; }
          return '';
        }
        i += 2 + len;
      }
    } catch (_) { /* unusual file */ }
    return '';
  }

  async function shrink(file, max = 2000) {
    const isImg = /^image\//.test(file.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name || '');
    if (!isImg) return { blob: file, name: file.name || 'file', type: file.type || 'application/octet-stream' };
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      if (bmp.close) bmp.close();
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
      if (!blob) throw new Error('encode');
      return { blob, name: (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg', type: 'image/jpeg' };
    } catch (_) {
      return { blob: file, name: file.name || 'photo.jpg', type: file.type || 'image/jpeg' };
    }
  }

  // ---------- state ----------
  let items = [];
  let updates = []; // changes made by scanning a label, waiting to go to the PC
  async function loadUpdates() { updates = (await kvGet('updates')) || []; }
  let editing = null; // item being edited (copy)
  let deferredInstall = null;

  function learnedLists() {
    const cats = new Set(DEFAULT_CATS), locs = new Set(DEFAULT_LOCS);
    for (const it of [...items, ...((inv && inv.items) || [])]) { if (it.category) cats.add(it.category); if (it.location) locs.add(it.location); }
    for (const u of updates) if (u.changes && u.changes.location) locs.add(u.changes.location);
    const fill = (el, vals) => el.replaceChildren(...[...vals].map(v => { const o = document.createElement('option'); o.value = v; return o; }));
    fill($('cats'), cats); fill($('locs'), locs);
  }

  // ---------- views ----------
  function showHome() {
    editing = null;
    $('form').classList.add('hidden'); $('backBtn').classList.add('hidden'); $('logo').classList.remove('hidden');
    setTab(tab || 'home');
    window.scrollTo(0, 0);
  }
  // the four sections along the bottom
  const SECTIONS = { home: ['OpenSafe Capture', 'Items stay on this phone until you send them'], scan: ['Scan', 'Labels, stock checks, letters and rooms'], inv: ['My inventory', 'Copy of your PC inventory'], send: ['Send to PC', 'Everything stays on this phone until you send it'] };
  function setTab(t) {
    if (!SECTIONS[t]) t = 'home';
    tab = t;
    for (const b of document.querySelectorAll('#tabs button[data-tab]')) { b.classList.toggle('on', b.dataset.tab === t); if (b.dataset.tab === t) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
    $('tabs').classList.remove('hidden'); $('form').classList.add('hidden');
    $('dash').classList.toggle('hidden', t !== 'home'); $('home').classList.toggle('hidden', t !== 'home');
    $('scanTab').classList.toggle('hidden', t !== 'scan'); $('send').classList.toggle('hidden', t !== 'send');
    document.body.dataset.sec = t;
    if (t === 'inv') { showInv(); return; }
    $('inv').classList.add('hidden');
    $('title').textContent = SECTIONS[t][0]; $('subtitle').textContent = SECTIONS[t][1];
    if (t === 'home') { const h = new Date().getHours(); $('hello').textContent = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; $('today').textContent = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }); }
    renderList();
  }

  async function renderList() {
    items = (await allItems()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    freeUrls();
    await loadUpdates();
    docs = (await allDocs().catch(() => [])).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    spends = (await spendsAll()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    calls = (await callsAll()).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    const pendC = calls.filter(x => !x.exportedAt);
    const pendTicks = await ticksPending();
    const pendP = await projPending();
    const pendA = await apptPending();
    const pending = items.filter(i => !i.exportedAt);
    const pendU = updates.filter(u => !u.exportedAt);
    const pendD = docs.filter(d => !d.exportedAt);
    const pendS = spends.filter(x => !x.exportedAt);
    $('pendingCount').textContent = whatText(pending.length, pendU.length, pendD.length, pendS.length, pendTicks.length, true, pendC.length, pendP.length, pendA.length);
    const anyPending = pending.length || pendU.length || pendD.length || pendS.length || pendTicks.length || pendC.length || pendP.length || pendA.length;
    $('pendingText').textContent = anyPending ? 'ready to send' : ((items.length || updates.length || docs.length || spends.length || calls.length || (await projAll()).length || (await apptAll()).length) ? 'everything has been sent' : 'nothing to send yet');
    $('exportBtn').disabled = !anyPending;
    const waiting = pending.length + pendU.length + pendD.length + pendS.length + pendC.length + pendP.length + pendA.length + (pendTicks.length ? 1 : 0);
    $('dashSend').textContent = waiting; $('dashSendSub').textContent = waiting ? (pendU.length || pendD.length || pendS.length || pendTicks.length || pendC.length || pendP.length || pendA.length ? $('pendingCount').textContent : 'Tap to send them') : 'Nothing waiting';
    $('sendBadge').textContent = waiting; $('sendBadge').classList.toggle('hidden', !waiting);
    { // not sent for a while: say so on Home, so nothing is lost if the phone is lost or reset
      const ages = [...pending.map(x => x.createdAt), ...pendU.map(x => x.at), ...pendD.map(x => x.createdAt), ...pendS.map(x => x.createdAt), ...pendC.map(x => x.createdAt)].filter(Boolean).sort();
      const days = ages.length ? Math.floor((Date.now() - Date.parse(ages[0])) / 864e5) : 0;
      $('sendNag').classList.toggle('hidden', !(waiting && days >= 2));
      if (waiting && days >= 2) $('sendNagText').textContent = `${waiting} thing${waiting === 1 ? ' has' : 's have'} been waiting ${days} days to go to your PC. They're only on this phone until you send them.`;
    }
    kvGet('inventory').then(f => { $('dashInv').textContent = inv ? `${inv.count} items` : f ? 'Locked' : '—'; $('dashInvSub').textContent = inv ? `Copied ${new Date(inv.exportedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : f ? 'Enter the passphrase to open it' : 'Load it from your PC'; }).catch(() => {});
    $('onPhoneHead').classList.toggle('hidden', !(items.length || updates.length || docs.length || spends.length || calls.length));
    $('empty').classList.toggle('hidden', items.length > 0 || updates.length > 0 || docs.length > 0 || spends.length > 0 || calls.length > 0);
    $('callBox').classList.toggle('hidden', !calls.length);
    $('callList').replaceChildren(...calls.map(x => {
      const el = document.createElement('div'); el.className = 'item'; el.dataset.call = x.id;
      el.innerHTML = `<div class="ph">${window.icon ? icon('phone') : '☎'}</div><div class="t"><div class="n">${x.direction === 'in' ? 'Call from' : 'Call to'} ${esc(x.from || 'someone')}</div><div class="m">${esc([ukDate(x.date) + (x.time ? ' ' + x.time : ''), x.person, x.caseName].filter(Boolean).join(' · '))}</div>${x.promise ? `<div class="m">Promised: ${esc(x.promise)}</div>` : ''}</div>${x.exportedAt ? '<span class="pill done">Sent</span>' : '<span class="pill">New</span>'}`;
      return el;
    }));
    $('spendBox').classList.toggle('hidden', !spends.length);
    $('spendList').replaceChildren(...spends.map(x => {
      const el = document.createElement('div'); el.className = 'item'; el.dataset.spend = x.id;
      el.innerHTML = `${x.pic && /^image\//.test(x.pic.type) ? `<img src="${blobUrl(x.pic.blob)}" alt="">` : `<div class="ph">${window.icon ? icon('pound') : '£'}</div>`}<div class="t"><div class="n">${esc(x.shop || 'Receipt')} · ${esc(gbp(x.amount))}</div><div class="m">${esc([ukDate(x.date), x.category, x.paidWith === 'cash' ? 'Cash' : 'Card'].filter(Boolean).join(' · '))}</div>${x.note ? `<div class="m">${esc(x.note)}</div>` : ''}</div>${x.exportedAt ? '<span class="pill done">Sent</span>' : '<span class="pill">New</span>'}`;
      return el;
    }));
    renderComing(); renderMoney();
    $('docsBox').classList.toggle('hidden', !docs.length);
    $('docList').replaceChildren(...docs.map(d => {
      const el = document.createElement('div'); el.className = 'item'; el.dataset.doc = d.id;
      const fl = d.files || [], pic = d.pages[0] ? d.pages[0].blob : (fl.find(f => /^image\/(jpeg|png|webp|gif)/.test(f.type)) || {}).blob;
      el.innerHTML = `${pic ? `<img src="${blobUrl(pic)}" alt="">` : `<div class="ph">${fl.length ? '📎' : '📄'}</div>`}<div class="t"><div class="n">${esc(d.title)}</div><div class="m">${esc(fl.length ? (d.kind === 'data' ? 'Data' : 'Document') + ' · shared from another app' : [d.docType, d.from].filter(Boolean).join(' · ')) || '&nbsp;'}</div><div class="m">${fl.length ? `${fl.length} file${fl.length === 1 ? '' : 's'}` : `${d.pages.length} page${d.pages.length === 1 ? '' : 's'}`}</div></div>${d.exportedAt ? '<span class="pill done">Exported</span>' : '<span class="pill">New</span>'}`;
      return el;
    }));
    $('changes').classList.toggle('hidden', !updates.length);
    $('itemsHead').classList.toggle('hidden', !items.length);
    $('changeList').replaceChildren(...updates.slice().sort((a, b) => b.at.localeCompare(a.at)).map(u => {
      const d = document.createElement('div'); d.className = 'change'; d.dataset.change = u.id;
      const when = new Date(u.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      d.innerHTML = `<div class="t"><div class="n">${esc(u.itemName || itemInfo(u.itemId).name)}</div><div class="m">${esc(u.summary)}${u.note && u.kind !== 'note' ? ' · ' + esc(u.note) : ''}</div><div class="m">${esc(when)}</div></div>${u.exportedAt ? '<span class="pill done">Exported</span>' : '<span class="pill">New</span>'}`;
      return d;
    }));
    $('list').replaceChildren(...items.map(it => {
      const d = document.createElement('div'); d.className = 'item'; d.dataset.id = it.id;
      const thumb = it.photos[0] ? `<img src="${blobUrl(it.photos[0].blob)}" alt="">` : `<div class="ph">${window.icon ? icon('box') : '▣'}</div>`;
      const meta = [it.category, it.location, gbp(it.currentValue || it.purchasePrice)].filter(Boolean).join(' · ');
      d.innerHTML = `${thumb}<div class="t"><div class="n">${esc(it.name)}</div><div class="m">${esc(meta) || '&nbsp;'}</div>
        <div class="m">${it.photos.length} photo${it.photos.length === 1 ? '' : 's'}${it.receipts.length ? ' · ' + it.receipts.length + ' receipt' + (it.receipts.length > 1 ? 's' : '') : ''}</div></div>
        ${it.exportedAt ? '<span class="pill done">Exported</span>' : '<span class="pill">New</span>'}`;
      return d;
    }));
    learnedLists();
  }

  function showForm(item) {
    editing = item ? JSON.parse(JSON.stringify({ ...item, photos: [], receipts: [] })) : { id: uid(), createdAt: new Date().toISOString(), exportedAt: null };
    editing.photos = item ? item.photos.slice() : [];
    editing.receipts = item ? item.receipts.slice() : [];
    const f = $('form');
    f.reset();
    for (const k of FIELDS) if (f.elements[k]) f.elements[k].value = item ? (item[k] || '') : '';
    const det = (item && item.details) || {};
    f.elements.detKind.value = det.kind || '';
    for (const kind of Object.keys(DET)) for (const k of DET[kind]) f.elements[detName(kind, k)].value = det.kind === kind ? (det[k] || '') : '';
    showDetBoxes();
    const last = !item && items.slice().sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt))[0];
    $('copyLast').classList.toggle('hidden', !last);
    if (last) { $('copyLastText').textContent = `Same as last item (${last.name.slice(0, 30)})`; $('copyLast').dataset.id = last.id; }
    for (const id of ['labelMsg', 'receiptMsg']) $(id).classList.add('hidden');
    $('formErr').classList.add('hidden');
    $('deleteBtn').classList.toggle('hidden', !item);
    $('saveBtn').textContent = item ? 'Save changes' : 'Save item';
    for (const id of ['home', 'dash', 'scanTab', 'send', 'inv', 'tabs']) $(id).classList.add('hidden');
    f.classList.remove('hidden');
    $('backBtn').classList.remove('hidden'); $('logo').classList.add('hidden');
    $('title').textContent = item ? 'Edit item' : 'New item';
    $('subtitle').textContent = item && item.exportedAt ? 'Already exported: changes go in your next export' : 'Saved on this device';
    renderPhotos(); renderReceipts();
    window.scrollTo(0, 0);
    if (!item) setTimeout(() => f.elements.name.focus(), 50);
  }

  function renderPhotos() {
    $('thumbs').replaceChildren(...editing.photos.map((p, i) => {
      const d = document.createElement('div'); d.className = 'thumb';
      d.innerHTML = `<img src="${blobUrl(p.blob)}" alt="Photo ${i + 1}"><button type="button" class="x" aria-label="Remove photo">✕</button>`;
      d.querySelector('button').onclick = () => { editing.photos.splice(i, 1); renderPhotos(); };
      return d;
    }));
    $('readLabelBtn').classList.toggle('hidden', !editing.photos.length);
  }
  function renderReceipts() {
    $('receipts').replaceChildren(...editing.receipts.map((r, i) => {
      const d = document.createElement('div');
      d.innerHTML = `<span>🧾 ${esc(r.name)}</span><button type="button">Remove</button>`;
      d.querySelector('button').onclick = () => { editing.receipts.splice(i, 1); renderReceipts(); };
      return d;
    }));
    $('readReceiptBtn').classList.toggle('hidden', !editing.receipts.some(r => /^image\//.test(r.type)));
  }

  async function addPhotos(files) {
    for (const f of files) { const t = await photoDate(f); const s = await shrink(f); editing.photos.push({ id: uid(), name: s.name, type: s.type, blob: s.blob, takenAt: t }); }
    renderPhotos();
  }
  $('cam').onchange = (e) => { addPhotos([...e.target.files]); e.target.value = ''; };
  $('gallery').onchange = (e) => { addPhotos([...e.target.files]); e.target.value = ''; };
  $('receipt').onchange = async (e) => {
    for (const f of [...e.target.files]) {
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) editing.receipts.push({ id: uid(), name: f.name, type: 'application/pdf', blob: f });
      else { const s = await shrink(f, 2400); editing.receipts.push({ id: uid(), name: 'receipt-' + s.name, type: s.type, blob: s.blob }); }
    }
    e.target.value = '';
    renderReceipts();
  };

  $('form').onsubmit = async (e) => {
    e.preventDefault();
    const f = $('form');
    const name = f.elements.name.value.trim();
    const err = $('formErr');
    if (!name) { err.textContent = 'Give the item a name.'; err.classList.remove('hidden'); f.elements.name.focus(); return; }
    for (const k of ['purchasePrice', 'currentValue']) {
      const v = f.elements[k].value.trim();
      if (v && !Number.isFinite(Number(v.replace(/[£,\s]/g, '')))) { err.textContent = 'Money amounts must be numbers, e.g. 249.99'; err.classList.remove('hidden'); return; }
    }
    const item = { ...editing };
    for (const k of FIELDS) item[k] = (f.elements[k].value || '').trim();
    const kind = f.elements.detKind.value;
    item.details = { kind };
    if (kind) for (const k of DET[kind]) { const v = (f.elements[detName(kind, k)].value || '').trim(); if (v) item.details[k] = v; }
    item.updatedAt = new Date().toISOString();
    item.exportedAt = null; // new or changed: include in the next export
    try {
      await putItem(item);
    } catch (ex) {
      err.textContent = 'Could not save on this device: ' + (ex && ex.message || ex) + '\nYour phone may be low on storage.'; err.classList.remove('hidden'); return;
    }
    toast(`✓ "${item.name}" saved`);
    showHome();
  };

  // ---------- export ----------
  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] || '');
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }

  // Does this export need OpenSafe 2.31 or later on the PC?
  const needsV6 = (list, ups, slist, ticks) => slist.length > 0 || ticks.length > 0 || ups.some(u => u.kind === 'service') || list.some(i => i.details && i.details.kind);
  async function buildExport(list, ups, dlist = [], slist = [], ticks = [], clist = [], plist = [], alist = []) {
    const hasFiles = ups.some(u => (u.photos && u.photos.length) || (u.documents && u.documents.length));
    const out = { format: FORMAT, version: alist.length ? FORMAT_VERSION_V9 : plist.length ? FORMAT_VERSION_V8 : clist.length ? FORMAT_VERSION_V7 : needsV6(list, ups, slist, ticks) ? FORMAT_VERSION_V6 : dlist.some(d => d.files && d.files.length) ? FORMAT_VERSION_SHARED : dlist.length ? FORMAT_VERSION_DOCS : hasFiles ? FORMAT_VERSION_FILES : ups.length ? FORMAT_VERSION_CHANGES : FORMAT_VERSION, app: 'OpenSafe Capture', exportedAt: new Date().toISOString(), device: navigator.userAgent.slice(0, 200), items: [] };
    if (slist.length) {
      out.spending = [];
      for (const x of slist) {
        const o = { id: x.id, createdAt: x.createdAt, date: x.date, amount: x.amount, shop: x.shop, category: x.category, paidWith: x.paidWith, note: x.note };
        if (x.pic) o.receipt = { name: x.pic.name, type: x.pic.type, data: await blobToBase64(x.pic.blob) };
        out.spending.push(o);
      }
    }
    if (ticks.length) out.tripTicks = ticks;
    if (plist.length) out.projectChanges = plist.map(x => ({ id: x.id, kind: x.kind, projectId: x.projectId, taskId: x.taskId, done: x.done, text: x.text, due: x.due, amount: x.amount, date: x.date, at: x.at }));
    if (alist.length) out.appointments = alist.map(x => ({ id: x.id, created: !!x.created, deleted: !!x.deleted, at: x.at, date: x.date, time: x.time, endTime: x.endTime, title: x.title, where: x.where, notes: x.notes, questions: x.questions, bring: x.bring, caseName: x.caseName, remind: x.remind !== false }));
    if (clist.length) out.calls = clist.map(c => ({ id: c.id, createdAt: c.createdAt, from: c.from, caseName: c.caseName, direction: c.direction, date: c.date, time: c.time, phone: c.phone, person: c.person, ref: c.ref, minutes: c.minutes, notes: c.notes, promise: c.promise, promiseBy: c.promiseBy, title: c.title }));
    if (dlist.length) {
      out.documents = [];
      for (const d of dlist) {
        const x = { id: d.id, createdAt: d.createdAt, title: d.title, docType: d.docType, from: d.from, docDate: d.docDate, ref: d.ref, actBy: d.actBy, notes: d.notes, pages: [] };
        for (const p of d.pages) x.pages.push({ type: 'image/jpeg', data: await blobToBase64(p.blob) });
        if (d.files && d.files.length) { x.kind = d.kind; x.files = []; for (const f of d.files) x.files.push({ name: f.name, type: f.type, data: await blobToBase64(f.blob) }); }
        out.documents.push(x);
      }
    }
    for (const it of list) {
      const x = { id: it.id, createdAt: it.createdAt, updatedAt: it.updatedAt };
      for (const k of FIELDS) x[k] = it[k] || '';
      if (it.details && it.details.kind) x.details = it.details;
      x.photos = [];
      for (const p of it.photos) x.photos.push({ id: p.id, name: p.name, type: p.type, takenAt: p.takenAt || '', data: await blobToBase64(p.blob) });
      x.documents = [];
      for (const r of it.receipts) x.documents.push({ id: r.id, name: r.name, type: r.type, docType: 'Receipt', data: await blobToBase64(r.blob) });
      out.items.push(x);
    }
    for (const u of ups) {
      const x = { id: u.id, itemId: u.itemId, itemName: u.itemName, at: u.at, kind: u.kind, changes: u.changes, summary: u.summary, note: u.note };
      if (u.service) x.service = u.service;
      if (u.photos && u.photos.length) { x.photos = []; for (const p of u.photos) x.photos.push({ id: p.id, name: p.name, type: p.type, takenAt: p.takenAt || '', data: await blobToBase64(p.blob) }); }
      if (u.documents && u.documents.length) { x.documents = []; for (const d of u.documents) x.documents.push({ id: d.id, name: d.name, type: d.type, docType: 'Receipt', data: await blobToBase64(d.blob) }); }
      (out.updates = out.updates || []).push(x);
    }
    return out;
  }

  function stamp() {
    const d = new Date(), p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  }

  async function doExport(all) {
    await loadUpdates();
    const list = all ? items : items.filter(i => !i.exportedAt);
    const ups = all ? updates : updates.filter(u => !u.exportedAt);
    const dlist = all ? docs : docs.filter(d => !d.exportedAt);
    const slist = all ? spends : spends.filter(x => !x.exportedAt);
    const ticks = all ? await ticksAll() : await ticksPending();
    const clist = all ? calls : calls.filter(x => !x.exportedAt);
    const plist = all ? await projAll() : await projPending();
    const alist = all ? await apptAll() : await apptPending();
    if (!list.length && !ups.length && !dlist.length && !slist.length && !ticks.length && !clist.length && !plist.length && !alist.length) { toast('Nothing to send'); return; }
    const btn = $('exportBtn'); btn.disabled = true; btn.textContent = 'Preparing…';
    let data;
    try { data = JSON.stringify(await buildExport(list, ups, dlist, slist, ticks, clist, plist, alist)); }
    catch (ex) { toast('Export failed: ' + ex.message, 5000); btn.disabled = false; btn.textContent = 'Send to PC'; return; }
    btn.textContent = 'Send to PC'; btn.disabled = false;
    const base = `OpenSafe-${stamp()}`;
    const mb = data.length < 1048576 ? Math.max(1, Math.round(data.length / 1024)) + ' KB' : (data.length / 1048576).toFixed(1) + ' MB';
    pendingExport = { list, ups, dlist, slist, ticks, clist, plist, alist, data, base };
    const canShareFile = (name, type) => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], name, { type })] })); } catch (_) { return false; } };
    shareName = canShareFile(base + '.opensafe', 'application/octet-stream') ? [base + '.opensafe', 'application/octet-stream']
      : canShareFile(base + '.opensafe.txt', 'text/plain') ? [base + '.opensafe.txt', 'text/plain'] : null;
    const what = whatText(list.length, ups.length, dlist.length, slist.length, ticks.length, false, clist.length, plist.length, alist.length);
    sheet(`<h2>Send ${what} to your PC</h2>
      <p class="muted">One file with everything, photos included (${mb}).</p>${needsV6(list, ups, slist, ticks) ? `<p class="muted small">Vehicle details, services, spending receipts and packing ticks need OpenSafe ${NEEDS_V6} or later on the PC.</p>` : ''}${alist.length ? '<p class="muted small">Appointments need OpenSafe 2.57 or later on the PC.</p>' : ''}${plist.length ? '<p class="muted small">Project updates need OpenSafe 2.47 or later on the PC.</p>' : ''}${clist.length ? '<p class="muted small">Phone calls need OpenSafe 2.36 or later on the PC.</p>' : ''}${dlist.length ? `<p class="muted small">${dlist.some(d => d.files && d.files.length) ? 'Files shared from other apps need OpenSafe 2.15 or later on the PC.' : 'Scanned documents need OpenSafe 2.6 or later on the PC.'}</p>` : ''}${ups.length ? `<p class="muted small">Changes from scanning labels need OpenSafe ${ups.some(u => (u.photos && u.photos.length) || (u.documents && u.documents.length)) ? '1.8' : '1.6'} or later on the PC.</p>` : ''}
      ${shareName ? '<button class="btn primary" data-act="share">Send to PC…</button><p class="muted mtn4">Pick Quick Share, Bluetooth, email, Google Drive or OneDrive.</p>' : ''}
      <button class="btn ${shareName ? '' : 'primary'}" data-act="download">Save to Downloads</button>
      <p class="muted">Then on your PC, double-click the file, or in OpenSafe choose <b>Tools → Phone app → Import from phone…</b>.</p>
      <button class="btn" data-act="closeSheet">Cancel</button>`);
  }
  let pendingExport = null, shareName = null;

  async function markExported(list, ups, dlist = [], slist = [], ticks = [], clist = [], plist = [], alist = []) {
    const now = new Date().toISOString();
    for (const it of list) { it.exportedAt = now; await putItem(it); }
    for (const d of dlist) { d.exportedAt = now; await putDoc(d); }
    if (slist.length) { const all = await spendsAll(); for (const x of all) if (slist.some(y => y.id === x.id)) x.exportedAt = now; await kvSet('spends', all); }
    if (ticks.length) await kvSet('ticksSentAt', now);
    if (plist.length) { const allP = await projAll(), ids = new Set(plist.map(x => x.id)); for (const x of allP) if (ids.has(x.id)) x.exportedAt = now; await kvSet('projChanges', allP); }
    if (alist.length) { const allA = await apptAll(), ids = new Set(alist.map(x => x.key)); for (const x of allA) if (ids.has(x.key)) x.exportedAt = now; await kvSet('appts', allA); }
    if (clist.length) { const all = await callsAll(); for (const x of all) if (clist.some(y => y.id === x.id)) x.exportedAt = now; await kvSet('calls', all); }
    if (ups.length) {
      await loadUpdates();
      const ids = new Set(ups.map(u => u.id));
      for (const u of updates) if (ids.has(u.id)) u.exportedAt = now;
      await kvSet('updates', updates);
    }
  }
  async function finishExport(how) {
    const { list, ups, dlist, slist, ticks, clist, plist, alist } = pendingExport;
    await markExported(list, ups, dlist, slist, ticks, clist, plist, alist);
    pendingExport = null;
    closeSheet();
    renderList();
    toast(how === 'share' ? '✓ Sent. Import the file in OpenSafe on your PC.' : '✓ Saved to Downloads. Copy it to your PC and import it in OpenSafe.', 4500);
  }

  async function shareExport() {
    const { data } = pendingExport;
    const file = new File([data], shareName[0], { type: shareName[1] });
    try {
      await navigator.share({ files: [file], title: 'OpenSafe export', text: 'OpenSafe items to import on the PC' });
      await finishExport('share');
    } catch (ex) {
      if (ex && ex.name === 'AbortError') return; // user closed the share menu
      toast('Sharing didn\'t work here. Use Save to Downloads instead.', 5000);
    }
  }
  async function downloadExport() {
    const { data, base } = pendingExport;
    const blob = new Blob([data], { type: 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = base + '.opensafe';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    await finishExport('download');
  }

  // ---------- inventory from the PC (read-only, encrypted with a passphrase) ----------
  let tab = 'home';
  let inv = null;          // decrypted inventory, in memory while the app is open
  // After the passphrase is entered once, the AES key for that file is kept in this app's
  // storage as a non-extractable CryptoKey (the passphrase itself is never stored), so the
  // inventory opens without asking again. Loading a new file or "Lock inventory" removes it.
  let pendingItem = null;  // item id from a scanned QR label link

  const b64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  function parseView(text) {
    const f = JSON.parse(text);
    if (f.format !== 'opensafe-view') throw new Error('This isn\'t an OpenSafe inventory file.');
    return f;
  }
  async function decryptWithKey(f, key) {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(f.iv) }, key, b64(f.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  async function decryptInventory(text, pass) {
    const f = parseView(text);
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(f.salt), iterations: f.kdf.iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    let view;
    try { view = await decryptWithKey(f, key); }
    catch (_) { throw new Error('That passphrase isn\'t right.'); }
    try { await kvSet('inventoryKey', { key, salt: f.salt }); } catch (_) { /* can't remember it: it will ask again next time */ }
    return view;
  }
  // Open the inventory with the remembered key, if there is one for the file on this phone.
  async function autoOpen() {
    if (inv) return true;
    try {
      const file = await kvGet('inventory'), saved = await kvGet('inventoryKey');
      if (!file || !saved || !saved.key) return false;
      const f = parseView(file.text);
      if (saved.salt !== f.salt) { await kvSet('inventoryKey', undefined); return false; }
      inv = await decryptWithKey(f, saved.key);
      return true;
    } catch (_) { return false; }
  }

  async function showInv() {
    for (const id of ['home', 'dash', 'scanTab', 'send', 'form']) $(id).classList.add('hidden');
    $('inv').classList.remove('hidden');
    $('title').textContent = 'My inventory';
    await autoOpen();
    const file = await kvGet('inventory');
    $('invNone').classList.toggle('hidden', !!file);
    $('invUnlock').classList.toggle('hidden', !file || !!inv);
    $('invOpen').classList.toggle('hidden', !inv);
    $('subtitle').textContent = inv ? 'Read-only copy from your PC' : 'Copy of your PC inventory';
    if (file && !inv) {
      $('invInfo').textContent = `Loaded ${file.loadedAt ? new Date(file.loadedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}. Enter the passphrase you chose on the PC. You'll only need it once for this file.`;
      setTimeout(() => $('invUnlock').pass.focus(), 50);
    }
    if (inv) renderInv(); else $('invList').replaceChildren();
  }

  let grabOnly = false;
  function renderInv() {
    const q = $('invQ').value.trim().toLowerCase();
    $('grabChip').classList.toggle('on', grabOnly);
    $('grabChip').classList.toggle('hidden', !inv.items.some(a => a.grab));
    $('tripsChip').classList.toggle('hidden', !(inv.trips && inv.trips.length));
    $('docsChip').classList.toggle('hidden', !(inv.docs && inv.docs.length));
    $('contactsChip').classList.toggle('hidden', !(inv.contacts && inv.contacts.length));
    $('projectsChip').classList.toggle('hidden', !(inv.projects && inv.projects.length));
    $('docsChip').innerHTML = `${window.icon ? icon('letter') : ''}Documents${inv.docs && inv.docs.length ? ` (${inv.docs.length})` : ''}`;
    // the category and place choices, from what's in the file
    const fillSel = (sel, label, vals) => { const cur = sel.value; const want = [''].concat(vals); if (sel.options.length !== want.length || [...sel.options].some((o, i) => o.value !== want[i])) { sel.innerHTML = want.map(v => `<option value="${esc(v)}">${esc(v || label)}</option>`).join(''); } sel.value = want.includes(cur) ? cur : ''; };
    fillSel($('invCat'), 'All types', [...new Set(inv.items.map(a => a.category).filter(Boolean))].sort());
    fillSel($('invPlace'), 'Everywhere', [...new Set(inv.items.map(a => (a.location || '').split(' / ')[0]).filter(Boolean))].sort());
    const cat = $('invCat').value, place = $('invPlace').value, sortBy = $('invSort').value || 'name';
    const valueOf = (a) => Number(a.currentValue ?? a.purchasePrice ?? 0) || 0;
    const list = inv.items.filter(a => (!grabOnly || a.grab) && (!cat || a.category === cat) && (!place || (a.location || '') === place || (a.location || '').startsWith(place + ' / '))
      && (!q || [a.name, a.brand, a.model, a.serial, a.category, a.location, a.barcode, (a.details || {}).reg, (a.tags || []).join(' ')].join(' ').toLowerCase().includes(q)));
    const byName = (x, y) => x.name.localeCompare(y.name, 'en-GB');
    if (grabOnly || sortBy === 'place') list.sort((x, y) => (x.location || '~').localeCompare(y.location || '~') || byName(x, y));
    else if (sortBy === 'value') list.sort((x, y) => valueOf(y) - valueOf(x) || byName(x, y));
    else if (sortBy === 'cat') list.sort((x, y) => (x.category || '~').localeCompare(y.category || '~') || byName(x, y));
    else list.sort(byName);
    const worth = list.reduce((t, a) => t + valueOf(a), 0);
    $('invMeta').textContent = `${list.length === inv.items.length ? `${inv.count} items` : `${list.length} of ${inv.count} items`} · worth ${gbp(worth.toFixed(2))} · copied from the PC on ${new Date(inv.exportedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    shownIds = list.map(a => a.id);
    $('invOpen').classList.toggle('selmode', selMode);
    $('selChip').classList.toggle('on', selMode);
    $('invList').replaceChildren(...list.map(a => {
      const d = document.createElement('div'); d.className = 'item' + (selMode && chosen.has(a.id) ? ' chosen' : '') + (!selMode && paneId === a.id && paneShown() ? ' open' : ''); d.dataset.inv = a.id;
      if (selMode) d.setAttribute('aria-checked', chosen.has(a.id) ? 'true' : 'false');
      const meta = [a.category, a.location, gbp(a.currentValue ?? a.purchasePrice ?? '')].filter(Boolean).join(' · ');
      d.innerHTML = `${a.thumb ? `<img src="${a.thumb}" alt="">` : `<div class="ph">${window.icon ? icon('box') : '▣'}</div>`}<div class="t"><div class="n">${esc(a.name)}</div><div class="m">${esc(meta) || '&nbsp;'}</div><div class="m">${esc([a.brand, a.model].filter(Boolean).join(' '))}</div></div>${a.inVault ? '<span class="pill">🔒</span>' : ''}`;
      return d;
    }));
    if (!list.length) $('invList').innerHTML = '<div class="empty muted">No matches.</div>';
    selCountText();
    if (paneShown()) showInvItem(paneId);
  }

  function showInvItem(id) {
    const a = inv && inv.items.find(x => x.id === id);
    if (!a) { toast('That item isn\'t in the inventory on this phone. Send a newer copy from the PC.', 4500); return; }
    const d = a.details || {};
    const ukd = (s) => s ? new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
    const rows = [['Category', a.category], ['Location', a.location], ['Status', a.status !== 'Owned' ? a.status : ''], ['Brand', a.brand], ['Model', a.model], ['Serial number', a.serial], ['Barcode', a.barcode],
      ['Bought on', ukd(a.purchaseDate)], ['Bought from', a.supplier], ['Price paid', gbp(a.purchasePrice ?? '')], ['Value now', gbp(a.currentValue ?? '')], ['Warranty until', ukd(a.warrantyExpiry)], ['Can take it back until', a.returnUntil && a.returnUntil >= todayLocal() ? ukd(a.returnUntil) : ''],
      ['Owner', a.owner], ['Belongs to', a.status === 'Borrowed' ? a.borrowedFrom : ''], ['Give back by', a.status === 'Borrowed' ? ukd(a.returnBy) : ''], ['Insurer', a.insurer], ['Policy number', a.policyNumber], ['Lent to', a.lentTo], ['Their contact', a.lentContact], ['Due back', ukd(a.dueBack)],
      ['Registration', d.reg], ['VIN / frame no.', d.vin], ['Mileage', d.mileage], ['MOT due', ukd(d.motDue)], ['Road tax due', ukd(d.taxDue)], ['Hull ID', d.hin], ['Engine hours', d.engineHours], ['Mooring', d.mooring]]
      .filter(([, v]) => v);
    const pics = a.pics && a.pics.length ? a.pics : null;
    const photoHtml = pics ? `<button type="button" class="photobtn" data-act="photos" data-id="${a.id}" aria-label="Show the photos full size"><img class="big" src="${pics[0]}" alt=""><span class="photocount">${window.icon ? icon('expand') : ''}${pics.length > 1 ? `${pics.length} photos` : 'Full size'}</span></button>${pics.length > 1 ? `<div class="photostrip">${pics.slice(1, 6).map((src, i) => `<img src="${src}" alt="" data-act="photos" data-id="${a.id}" data-i="${i + 1}">`).join('')}</div>` : ''}`
      : a.thumb ? `<img class="big" src="${a.thumb}" alt="">` : '';
    const html = (`<div class="detail">${photoHtml}<h2 class="dtitle">${esc(a.name)}</h2>
      <div class="kv">${rows.map(([k, v]) => `<div><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>
      ${a.grab ? '<div class="waiting grabwarn">🚨 On the grab list</div>' : ''}
      ${/^https?:\/\//i.test(a.webLink || '') ? `<p><a class="weblink" href="${esc(a.webLink)}" target="_blank" rel="noopener noreferrer">🔗 ${esc(a.webLink.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60))}</a></p>` : ''}
      ${a.notes ? `<p class="prewrap">${esc(a.notes)}</p>` : ''}
      ${updates.filter(u => u.itemId === a.id && !u.exportedAt).map(u => `<div class="waiting">⏳ Waiting to export: ${esc(u.summary)}</div>`).join('')}
      ${(() => { const ld = (inv.docs || []).filter(x => (x.assetIds || []).includes(a.id)); return ld.length ? `<h3 class="stockh">📄 Linked documents</h3><ul class="stocklist">${ld.map(x => `<li data-act="doc" data-id="${x.id}">${esc(x.title)}<small>${esc([x.from, ukDate(x.docDate)].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul>` : ''; })()}
      <p class="muted small">${a.photos} photo${a.photos === 1 ? '' : 's'} and ${a.documents} document${a.documents === 1 ? '' : 's'} on the PC.</p>
      ${d.kind ? `<button class="btn primary" data-act="itemAction" data-kind="service" data-id="${a.id}"><span data-icon="wrench"></span>Log a service</button>` : ''}
      <button class="btn ${d.kind ? '' : 'primary'}" data-act="itemActions" data-id="${a.id}">Move, lend or report a problem…</button>
      ${GONE.includes(currentState(a.id).status) ? '' : `<button class="btn" data-act="sell" data-id="${a.id}"><span data-icon="sell"></span>Sell it</button>`}
      <div class="row2"><button class="btn" data-act="shareItem" data-id="${a.id}"><span data-icon="upload"></span>Share</button><button class="btn" data-act="stolen" data-id="${a.id}">🚨 It's been stolen</button></div>
      ${!pics && a.photos ? '<p class="muted small">For bigger photos, tick <b>Include bigger photos</b> when you save the inventory on the PC.</p>' : ''}
      <button class="btn" data-act="closeSheet">Close</button></div>`);
    if (isWide() && tab === 'inv') {
      if (!$('sheet').classList.contains('hidden')) closeSheet();
      paneId = a.id;
      const pane = $('invPane');
      pane.innerHTML = html.replace('<button class="btn" data-act="closeSheet">Close</button></div>', '<button class="btn" data-act="closePane">Close</button></div>');
      drawIcons(pane); pane.classList.remove('hidden');
      for (const el of $('invList').querySelectorAll('[data-inv]')) el.classList.toggle('open', el.dataset.inv === a.id);
      return;
    }
    sheet(html);
  }

  // ---------- two panes on a tablet: the list on the left, the item on the right ----------
  let paneId = null;
  const wideMq = window.matchMedia('(min-width: 840px)');
  const isWide = () => wideMq.matches;
  const paneShown = () => !!paneId && isWide() && !$('invPane').classList.contains('hidden');
  function closePane() { paneId = null; $('invPane').classList.add('hidden'); $('invPane').innerHTML = ''; for (const el of $('invList').querySelectorAll('.open')) el.classList.remove('open'); }
  wideMq.addEventListener('change', () => { if (!isWide()) closePane(); });

  // ---------- full-size photos (when the inventory file has bigger photos) ----------
  function showPhotos(id, start) {
    const a = inv && inv.items.find(x => x.id === id);
    if (!a || !a.pics || !a.pics.length) return;
    sheet(`<h2>${esc(a.name)}</h2><p class="muted small">${a.pics.length} photo${a.pics.length === 1 ? '' : 's'}. Pinch to zoom.</p>
      <div class="readpages">${a.pics.map((src, i) => `<img src="${src}" alt="Photo ${i + 1}" id="pic${i}" loading="${i === start ? 'eager' : 'lazy'}">`).join('')}</div>
      <button class="btn" data-act="invItemOpen" data-id="${a.id}">← Back to the item</button><button class="btn" data-act="closeSheet">Close</button>`);
    if (start) { const el = document.getElementById('pic' + start); if (el) setTimeout(() => el.scrollIntoView({ block: 'start' }), 50); }
  }

  // ---------- Sell it: an advert to copy or share ----------
  // The PC writes the starting text (src/listing.js): no notes, serial number or price paid.
  function sellSheet(id) {
    const a = inv && inv.items.find(x => x.id === id); if (!a) return;
    const l = a.listing || { title: [a.brand, a.name, a.model].filter(Boolean).join(' '), text: [a.name, '', a.condition ? 'Condition: ' + a.condition : ''].filter(Boolean).join('\n') };
    const nPics = (a.pics && a.pics.length) || (a.thumb ? 1 : 0);
    sheet(`<form id="sellForm" data-id="${a.id}" autocomplete="off" novalidate><h2>💷 Sell ${esc(a.name)}</h2>
      <p class="muted small">A starting point for eBay, Facebook Marketplace or Gumtree. Edit it first. Your notes, serial number and price paid aren't in it.</p>
      <label>Title <span class="muted small" id="sellLen"></span><input name="title" maxlength="200" value="${esc(l.title)}"></label>
      <label>Asking price (£, optional)<input name="price" inputmode="decimal" placeholder="0.00"></label>
      <label>Description<textarea name="text" rows="10">${esc(l.text)}</textarea></label>
      <div class="row2"><button type="button" class="btn" data-act="sellCopy" data-what="title"><span data-icon="copy"></span>Copy title</button><button type="button" class="btn" data-act="sellCopy" data-what="text"><span data-icon="copy"></span>Copy description</button></div>
      <button type="button" class="btn primary" data-act="sellShare"><span data-icon="upload"></span>Share${nPics ? ` with ${nPics} photo${nPics === 1 ? '' : 's'}` : ''}…</button>
      <p class="muted small">Share sends the text${nPics ? ' and photos' : ''} to an app such as Marketplace, eBay or WhatsApp. Some apps only take the photos: paste the copied text there.${a.pics ? '' : nPics ? ' The photo is the small one: tick Include bigger photos on the PC for better ones.' : ''}</p>
      <button type="button" class="btn" data-act="itemAction" data-kind="sold" data-id="${a.id}">It's sold: record the date and price</button>
      <button type="button" class="btn" data-act="closeSheet">Close</button></form>`);
    const t = $('sellForm').elements.title, len = () => { $('sellLen').textContent = `${t.value.length} characters${t.value.length > 80 ? ' (eBay allows 80)' : ''}`; };
    t.oninput = len; len();
  }
  function sellText(f) { const p = f.elements.price.value.trim().replace(/[£,\s]/g, ''); return f.elements.text.value.trim() + (p && Number.isFinite(Number(p)) ? `\n\nPrice: £${Number(p).toFixed(2)}` : ''); }
  async function copyText(text, what) {
    try { await navigator.clipboard.writeText(text); toast(`✓ ${what} copied`); }
    catch (_) { toast('Couldn\'t copy. Press and hold in the box to copy instead.', 4000); }
  }
  function dataUrlFile(src, name) { // no fetch(): the page's security rules don't allow data: URLs there
    const m = /^data:([^;,]+);base64,(.*)$/.exec(src); if (!m) throw new Error('not a picture');
    return new File([Uint8Array.from(atob(m[2]), c => c.charCodeAt(0))], name, { type: m[1] });
  }
  async function sellShare() {
    const f = $('sellForm'); if (!f) return;
    const a = inv.items.find(x => x.id === f.dataset.id);
    const title = f.elements.title.value.trim(), body = sellText(f), text = body.startsWith(title) ? body : title + '\n\n' + body;
    if (!navigator.share) { await copyText(text, 'Advert'); return; }
    let files = [];
    try { const srcs = a.pics && a.pics.length ? a.pics : a.thumb ? [a.thumb] : []; files = srcs.slice(0, 10).map((src, i) => dataUrlFile(src, `${a.name.replace(/[^\w-]+/g, '-').slice(0, 40)}-${i + 1}.jpg`)); } catch (_) { files = []; }
    const data = { title, text };
    if (files.length && navigator.canShare && navigator.canShare({ files })) data.files = files;
    try { await navigator.share(data); }
    catch (ex) { if (ex && ex.name !== 'AbortError') { await copyText(text, 'Advert'); } }
  }

  // ---------- share an item; a stolen report for the police and insurer ----------
  async function shareItem(id, stolen) {
    const a0 = inv && inv.items.find(x => x.id === id); if (!a0) return;
    const a = Object.assign({}, a0, editsFor(id)); // with what's been changed on this phone
    const d = Object.assign({}, a.details || {}, a.mileage ? { mileage: a.mileage } : {}), ukd = (s) => s ? new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
    const lines = [
      stolen ? `STOLEN: ${a.name}` : a.name,
      [a.brand, a.model].filter(Boolean).join(' ') && `Make and model: ${[a.brand, a.model].filter(Boolean).join(' ')}`,
      a.category && `Type: ${a.category}`,
      a.serial && `Serial number: ${a.serial}`,
      d.reg && `Registration: ${d.reg}`, d.vin && `VIN / frame number: ${d.vin}`, d.engineNo && `Engine number: ${d.engineNo}`, d.colour && `Colour: ${d.colour}`,
      d.hin && `Hull ID: ${d.hin}`, d.microchip && `Microchip: ${d.microchip}`,
      a.barcode && `Barcode: ${a.barcode}`,
      a.purchaseDate && `Bought: ${ukd(a.purchaseDate)}${a.supplier ? ' from ' + a.supplier : ''}${a.purchasePrice ? ' for ' + gbp(a.purchasePrice) : ''}`,
      (a.currentValue ?? a.purchasePrice) && `Value: ${gbp(a.currentValue ?? a.purchasePrice)}`,
      stolen && a.insurer && `Insurer: ${a.insurer}${a.policyNumber ? ', policy ' + a.policyNumber : ''}`,
      stolen && a.location && `Kept at: ${a.location}`,
      a.notes && (stolen ? `Distinguishing features and notes: ${a.notes.split('\n').filter(l => !/\(phone\):/.test(l)).join(' ').slice(0, 600)}` : '')
    ].filter(Boolean);
    const text = lines.join('\n') + (stolen ? `\n\nPhotos attached: ${a.pics && a.pics.length ? a.pics.length : a.thumb ? 1 : 0}. From my OpenSafe inventory, ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.` : '');
    let files = [];
    try { const srcs = a.pics && a.pics.length ? a.pics : a.thumb ? [a.thumb] : []; files = srcs.slice(0, 10).map((src, i) => dataUrlFile(src, `${a.name.replace(/[^\w-]+/g, '-').slice(0, 40)}-${i + 1}.jpg`)); } catch (_) { files = []; }
    const data = { title: lines[0], text };
    if (files.length && navigator.canShare && navigator.canShare({ files })) data.files = files;
    if (!navigator.share) { await copyText(text, stolen ? 'Stolen report' : 'Details'); return; }
    try { await navigator.share(data); } catch (ex) { if (ex && ex.name !== 'AbortError') await copyText(text, stolen ? 'Stolen report' : 'Details'); }
  }
  function stolenSheet(id) {
    const a = inv && inv.items.find(x => x.id === id); if (!a) return;
    const st = currentState(id);
    sheet(`<h2>🚨 Stolen: ${esc(a.name)}</h2>
      <ol class="steps"><li><b>Report it to the police.</b> Call <b>999</b> if it's happening now or someone is in danger; otherwise <b>101</b> or your police force's website. Ask for a crime reference number: your insurer will want it.</li>
        <li><b>Send them the details.</b> <b>Share the report</b> below puts the make, model, serial number, registration or VIN, value and photos into a message or email.</li>
        <li><b>Tell your insurer</b>${a.insurer ? ` (${esc(a.insurer)}${a.policyNumber ? ', policy ' + esc(a.policyNumber) : ''})` : ''}, with the crime reference number. On the PC, <b>More → Insurance claim pack</b> makes one PDF with the photos and receipts.</li></ol>
      <button class="btn primary" data-act="shareStolen" data-id="${id}"><span data-icon="upload"></span>Share the report</button>
      ${GONE.includes(st.status) ? '' : `<button class="btn" data-act="itemAction" data-kind="lost" data-id="${id}">Mark it lost or stolen (sent to the PC)</button>`}
      <button class="btn" data-act="closeSheet">Close</button>`);
  }

  // ---------- wish list: things you'd like to buy (on this phone only) ----------
  const wishAll = async () => (await kvGet('wish').catch(() => null)) || [];
  async function showWish() {
    const list = await wishAll();
    sheet(`<h2>Wish list</h2><p class="muted lede">Things you'd like to buy. Kept on this phone only. <b>Bought it</b> turns one into a new item.</p>
      <form id="wishForm" autocomplete="off"><div class="row2"><label>What<input name="name" maxlength="200" required></label><label>About (£)<input name="price" inputmode="decimal" placeholder="0.00"></label></div>
        <label>Where, or a link (optional)<input name="where" maxlength="300" placeholder="e.g. Halfords, or https://…"></label><button class="btn primary" type="submit">Add</button></form>
      ${list.length ? `<div class="list">${list.map(w => `<div class="item"><div class="t"><div class="n">${esc(w.name)}${w.price ? ' · ' + esc(gbp(w.price)) : ''}</div><div class="m">${/^https?:\/\//i.test(w.where) ? `<a href="${esc(w.where)}" target="_blank" rel="noopener noreferrer">${esc(w.where.replace(/^https?:\/\/(www\.)?/, '').slice(0, 50))}</a>` : esc(w.where || '')}</div></div>
        <button class="btn small" data-act="wishBought" data-id="${w.id}">Bought it</button><button class="btn small" data-act="wishDel" data-id="${w.id}" aria-label="Remove">✕</button></div>`).join('')}</div>
        <p class="muted small">Total: ${gbp(list.reduce((t, w) => t + (Number(w.price) || 0), 0).toFixed(2))}</p>` : '<p class="muted">Nothing yet.</p>'}
      <button class="btn" data-act="closeSheet">Close</button>`);
  }

  // ---------- where I parked (on this phone only) ----------
  async function showParked() {
    const p = await kvGet('parked').catch(() => null);
    const ago = p ? Math.round((Date.now() - Date.parse(p.at)) / 60000) : 0;
    const left = p && p.until ? Math.round((Date.parse(p.until) - Date.now()) / 60000) : null;
    sheet(`<h2>Where I parked</h2>
      ${p ? `<div class="card parkcard">
          <p class="pk"><b>${esc(p.note || 'Parked')}</b></p>
          <p class="muted small pk">${ago < 60 ? ago + ' minutes' : Math.floor(ago / 60) + ' h ' + (ago % 60) + ' min'} ago${p.acc ? ` · located to about ${p.acc} m` : ''}</p>
          ${left !== null ? `<p class="pk ${left < 15 ? 'error' : ''}">${left > 0 ? `Ticket ends in ${left < 60 ? left + ' minutes' : Math.floor(left / 60) + ' h ' + (left % 60) + ' min'}` : 'The ticket has run out'}</p>` : ''}
          ${p.photo ? `<img src="${p.photo}" alt="Where you parked" class="parkimg">` : ''}
          ${p.lat ? `<a class="btn primary" href="https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=walking" target="_blank" rel="noopener noreferrer">Walk back to it (Google Maps)</a>` : '<p class="muted small">No location was saved: your phone didn\'t give one.</p>'}
        </div><button class="btn" data-act="parkClear">I've got back: clear it</button>`
        : `<p class="muted lede">Saves where you are now, on this phone only. Needs location turned on for this site.</p>
          <form id="parkForm" autocomplete="off"><label>Note (optional)<input name="note" maxlength="200" placeholder="e.g. Level 3, bay 42, near the lifts"></label>
            <label>Ticket ends at (optional)<input name="until" type="time"></label>
            <label class="btn">📷 Add a photo (optional)<input type="file" accept="image/*" capture="environment" name="photo" hidden></label>
            <button class="btn primary" type="submit"><span data-icon="pin"></span>Save where I am</button></form>`}
      <button class="btn" data-act="closeSheet">Close</button>`);
  }
  async function parkSave(f) {
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Finding where you are…';
    const pos = await new Promise(res => { if (!navigator.geolocation) return res(null); navigator.geolocation.getCurrentPosition(p => res(p), () => res(null), { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }); });
    let photo = '';
    const file = f.elements.photo.files && f.elements.photo.files[0];
    if (file) { try { const b = await shrink(file, 1000); photo = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); } catch (_) {} }
    let until = '';
    if (f.elements.until.value) { const [h, m] = f.elements.until.value.split(':').map(Number), t = new Date(); t.setHours(h, m, 0, 0); if (t < new Date()) t.setDate(t.getDate() + 1); until = t.toISOString(); }
    await kvSet('parked', { at: new Date().toISOString(), lat: pos ? pos.coords.latitude.toFixed(6) : '', lng: pos ? pos.coords.longitude.toFixed(6) : '', acc: pos ? Math.round(pos.coords.accuracy) : 0, note: f.elements.note.value.trim(), until, photo });
    toast(pos ? '✓ Saved where you parked' : 'Saved, but without a location: your phone didn\'t give one (is location allowed for this site?)', 4000);
    showParked();
  }

  // ---------- tick several items, then move them in one go ----------
  let selMode = false, shownIds = [];
  const chosen = new Set();
  function selCountText() { $('selBar').classList.toggle('hidden', !selMode); $('selCount').textContent = `${chosen.size} chosen`; $('selBar').querySelector('[data-act=selMove]').disabled = !chosen.size; }
  function setSelMode(on) { selMode = on; chosen.clear(); if (on) closePane(); renderInv(); }
  function selMoveSheet() {
    if (!chosen.size) return;
    const places = [...new Set([...inv.items.map(a => currentState(a.id).location), ...items.map(i => i.location)].filter(Boolean))].sort((x, y) => x.localeCompare(y));
    sheet(`<form id="selMoveForm" autocomplete="off" novalidate><h2>📍 Move ${chosen.size} item${chosen.size === 1 ? '' : 's'}</h2>
      <label>Where to<input name="place" list="selPlaces" maxlength="120" placeholder="e.g. Garage / Shelf 2 or Box 4" required></label>
      <datalist id="selPlaces">${places.map(p => `<option value="${esc(p)}">`).join('')}</datalist>
      <p class="muted small">${[...chosen].slice(0, 8).map(id => esc(itemInfo(id).name)).join(', ')}${chosen.size > 8 ? ` and ${chosen.size - 8} more` : ''}</p>
      <div id="selErr" class="error hidden" role="alert"></div>
      <button class="btn primary" type="submit">Move them</button><button class="btn" type="button" data-act="closeSheet">Cancel</button></form>`);
  }
  async function selMoveSave(f) {
    const place = f.elements.place.value.trim();
    if (!place) { const e = $('selErr'); e.textContent = 'Enter where they are now.'; e.classList.remove('hidden'); return; }
    await loadUpdates();
    let n = 0, already = 0;
    for (const id of chosen) {
      if ((currentState(id).location || '') === place) { already++; continue; }
      const info = itemInfo(id);
      updates.push({ id: uid(), itemId: id, itemName: info.known ? info.name : '', at: new Date().toISOString(), kind: 'move', changes: { location: place }, summary: `Moved to ${place}`, note: '', exportedAt: null });
      n++;
    }
    await kvSet('updates', updates);
    closeSheet(); setSelMode(false); renderList();
    toast(n ? `✓ ${n} item${n === 1 ? '' : 's'} moved to ${place}${already ? ` (${already} already there)` : ''}. They go to the PC with your next Send.` : 'They\'re all there already.', 4500);
  }

  // ---------- torch, while the camera is scanning ----------
  let torchTrack = null, torchOn = false;
  function torchFor(stream) {
    torchTrack = null; torchOn = false;
    const t = stream && stream.getVideoTracks()[0];
    let ok = false;
    try { ok = !!(t && t.getCapabilities && t.getCapabilities().torch); } catch (_) { ok = false; }
    if (ok) torchTrack = t;
    for (const b of document.querySelectorAll('.torchbtn')) { b.classList.toggle('hidden', !ok); b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); }
  }
  async function toggleTorch() {
    if (!torchTrack) return;
    const want = !torchOn;
    try { await torchTrack.applyConstraints({ advanced: [{ torch: want }] }); torchOn = want; }
    catch (_) { toast('Couldn\'t switch the torch ' + (want ? 'on' : 'off'), 3000); }
    for (const b of document.querySelectorAll('.torchbtn')) { b.classList.toggle('on', torchOn); b.setAttribute('aria-pressed', String(torchOn)); }
  }

  $('invFile').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const text = await f.text();
    try { const j = JSON.parse(text); if (j.format !== 'opensafe-view') throw new Error(); }
    catch (_) { toast('That isn\'t an OpenSafe inventory file. Choose the .opensafe-view file from the PC.', 5000); return; }
    await kvSet('inventory', { text, loadedAt: new Date().toISOString() });
    await kvSet('inventoryKey', undefined);
    inv = null;
    showInv();
  };
  $('invUnlock').onsubmit = async (e) => {
    e.preventDefault();
    const err = $('invErr'); err.classList.add('hidden');
    const btn = e.target.querySelector('button'); btn.disabled = true; btn.textContent = 'Opening…';
    try {
      const file = await kvGet('inventory');
      inv = await decryptInventory(file.text, e.target.pass.value);
      e.target.reset();
      showInv();
      if (pendingItem) { const id = pendingItem; pendingItem = null; showActions(id); }
    } catch (ex) { err.textContent = ex.message; err.classList.remove('hidden'); }
    btn.disabled = false; btn.textContent = 'Open';
  };
  $('invQ').oninput = () => renderInv();
  for (const id of ['invSort', 'invCat', 'invPlace']) $(id).onchange = () => renderInv();

  // home-screen shortcuts (long-press the app icon): ./#do=scanItem and so on, from manifest.webmanifest
  const SHORTCUTS = new Set(['scanItem', 'docScan', 'spend', 'callNew', 'calendar']);
  function openFromHash() {
    const dm = location.hash.match(/do=([A-Za-z]+)/);
    if (dm) { history.replaceState(null, '', location.pathname); if (SHORTCUTS.has(dm[1])) { const b = document.createElement('button'); b.dataset.act = dm[1]; b.hidden = true; document.body.appendChild(b); b.click(); b.remove(); } return; }
    const pm = location.hash.match(/place=([^&]+)/);
    if (pm) { history.replaceState(null, '', location.pathname); let p = ''; try { p = decodeURIComponent(pm[1]); } catch (_) {} if (p) showPlace(p); return; }
    const m = location.hash.match(/item=([0-9a-f-]{36})/i);
    if (!m) return;
    history.replaceState(null, '', location.pathname);
    showActions(m[1].toLowerCase());
  }

  // ---------- changes from scanning an item's QR label ----------
  const ACTIONS = [
    ['edit', '✏️ Edit details', 'Name, make, serial number, prices and dates'],
    ['move', '📦 Move it', 'Change where it\'s kept'],
    ['lend', '🤝 Lend it', 'Who has it, and when it\'s due back'],
    ['returned', '↩️ It\'s back', 'Returned after lending'],
    ['needsRepair', '🔧 Needs repairing', 'Say what\'s wrong'],
    ['inRepair', '🛠️ Gone for repair', 'It\'s with a repairer'],
    ['repaired', '✅ Repaired', 'Working again'],
    ['sold', '💷 Sold', 'Date, price and buyer'],
    ['lost', '⚠️ Lost or stolen', 'Mark it missing'],
    ['disposed', '🗑️ Got rid of it', 'Thrown, recycled or given away'],
    ['service', '🔧 Log a service', 'MOT, service, tyres or repair, with the invoice'],
    ['note', '📝 Add a note', 'Anything else to remember'],
    ['photos', '📷 Add photos', 'Of the item, or of damage'],
    ['receipt', '🧾 Add a receipt', 'Photo or PDF']
  ];
  let attPending = []; // files picked in the Add photos / Add a receipt form
  const attUrls = [];
  function renderAttPending() {
    const el = $('attList'); if (!el) return;
    while (attUrls.length) URL.revokeObjectURL(attUrls.pop());
    const u = (b) => { const x = URL.createObjectURL(b); attUrls.push(x); return x; };
    el.innerHTML = attPending.length ? attPending.map((f, i) => `<div class="attrow">${/^image\//.test(f.type) ? `<img src="${u(f.blob)}" alt="">` : '<span class="ph">📄</span>'}<span>${esc(f.name)}</span><button type="button" class="iconbtn" data-act="attRemove" data-i="${i}" aria-label="Remove">✕</button></div>`).join('') : '<p class="muted small">Nothing added yet.</p>';
  }
  document.addEventListener('change', async (e) => {
    const sp = e.target.closest && e.target.closest('input[data-spendpic]');
    if (sp) { const f = sp.files[0]; sp.value = ''; if (f) spendPicked(f).catch(ex => toast(ex.message || String(ex), 5000)); return; }
    const inp = e.target.closest && e.target.closest('input[data-attach]');
    if (!inp) return;
    for (const f of [...inp.files]) {
      if (inp.dataset.attach === 'doc' && (f.type === 'application/pdf' || /\.pdf$/i.test(f.name))) attPending.push({ id: uid(), kind: 'doc', name: f.name, type: 'application/pdf', blob: f });
      else { const t = inp.dataset.attach === 'photo' ? await photoDate(f) : ''; const r = await shrink(f, inp.dataset.attach === 'doc' ? 2400 : 2000); attPending.push({ id: uid(), kind: inp.dataset.attach, name: (inp.dataset.attach === 'doc' ? 'receipt-' : '') + r.name, type: r.type, blob: r.blob, takenAt: t }); }
    }
    inp.value = '';
    if ($('actErr')) $('actErr').classList.add('hidden');
    renderAttPending();
  });
  function itemInfo(id) {
    const a = inv && inv.items.find(x => x.id === id);
    if (a) return { name: a.name, location: a.location, status: a.status, lentTo: a.lentTo, details: a.details || {}, known: true, inInv: true };
    const l = items.find(x => x.id === id);
    if (l) return { name: l.name, location: l.location, details: l.details || {}, known: true };
    return { name: 'Item ' + id.slice(0, 8), known: false };
  }
  // Details changed on this phone with Edit details (all of them, sent or not, newest last)
  function editsFor(id) { const out = {}; for (const u of updates.filter(x => x.itemId === id && x.kind === 'edit').sort((a, b) => a.at.localeCompare(b.at))) Object.assign(out, u.changes); return out; }
  // The PC copy, with any changes waiting on this phone applied on top.
  function currentState(id) {
    const st = Object.assign({}, itemInfo(id));
    for (const u of updates.filter(x => x.itemId === id).sort((a, b) => a.at.localeCompare(b.at))) Object.assign(st, u.changes);
    return st;
  }
  async function showActions(id, skipUnlock) {
    await loadUpdates();
    await autoOpen();
    if (!inv && !skipUnlock && !items.some(x => x.id === id) && await kvGet('inventory')) {
      sheet(`<form id="quickUnlock" data-id="${id}" autocomplete="off"><h2>🔒 Which item is this?</h2>
        <p class="muted">Enter your inventory passphrase to see the item's name and details.</p>
        <label>Passphrase<input type="password" name="pass" autocomplete="current-password"></label>
        <div id="quErr" class="error hidden" role="alert"></div>
        <button class="btn primary" type="submit">Open</button>
        <button class="btn" type="button" data-act="skipUnlock" data-id="${id}">Skip, record a change without the name</button></form>`);
      setTimeout(() => { const i = document.querySelector('#quickUnlock input'); if (i) i.focus(); }, 50);
      return;
    }
    const st = currentState(id);
    const haveFile = !!(await kvGet('inventory'));
    const where = [st.location && `📍 ${st.location}`, st.status && st.status !== 'Owned' && (st.status === 'Lent out' && st.lentTo ? `Lent to ${st.lentTo}` : st.status)].filter(Boolean).join(' · ');
    const waiting = updates.filter(u => u.itemId === id && !u.exportedAt);
    learnedLists();
    sheet(`<h2>${esc(st.name)}</h2>
      ${where ? `<p class="muted mtn6">${esc(where)}</p>` : ''}
      ${st.known ? '' : `<p class="muted small">${haveFile ? 'Unlock your inventory to see this item\'s name.' : 'Load your inventory from the PC (My inventory tab) to see item names here.'} You can still record a change: the PC knows which item this label belongs to.</p>${haveFile ? `<button class="btn" data-act="itemActions" data-id="${id}">🔓 Unlock inventory</button>` : ''}`}
      ${waiting.map(u => `<div class="waiting">⏳ Waiting to export: ${esc(u.summary)}</div>`).join('')}
      <div class="actions">${ACTIONS.map(([k, t, d]) => `<button class="action" data-act="itemAction" data-kind="${k}" data-id="${id}">${t}<span>${esc(d)}</span></button>`).join('')}</div>
      ${st.inInv ? `<button class="btn" data-act="itemDetails" data-id="${id}">See all details</button>` : ''}
      <button class="btn" data-act="closeSheet">Close</button>`);
  }
  function actionForm(kind, id) {
    const st = currentState(id);
    const f = (name, label, attrs = '') => `<label>${label}<input name="${name}" ${attrs}></label>`;
    const note = (label = 'Note (optional)') => `<label>${label}<textarea name="note" rows="2" maxlength="1000"></textarea></label>`;
    const today = todayLocal();
    const body = {
      move: f('location', 'Where is it now?', `list="locs" maxlength="60" value="${esc(st.location || '')}"`) + note(),
      lend: f('lentTo', 'Lent to', 'maxlength="200" autocapitalize="words"') + f('lentContact', 'Their phone number or email (optional)', 'maxlength="200"')
        + `<div class="row2">${f('lentDate', 'Lent on', `type="date" value="${today}"`)}${f('dueBack', 'Due back (optional)', 'type="date"')}</div>` + note(),
      returned: f('location', 'Where is it now? (optional)', 'list="locs" maxlength="60"') + note(),
      needsRepair: note('What\'s wrong with it?'),
      inRepair: f('repairer', 'Who is repairing it? (optional)', 'maxlength="200"') + note(),
      repaired: note(),
      sold: `<div class="row2">${f('soldDate', 'Sold on', `type="date" value="${today}"`)}${f('soldPrice', 'Price (£)', 'inputmode="decimal" placeholder="0.00"')}</div>` + f('soldTo', 'Sold to (optional)', 'maxlength="200"') + note(),
      lost: note('What happened? (optional)'),
      edit: (() => {
        const a = Object.assign({}, (inv && inv.items.find(x => x.id === id)) || {}, editsFor(id)), d = st.details || {};
        const g = (k, l, at = '') => f(k, l, `value="${esc(a[k] ?? '')}" ${at}`);
        return g('name', 'Name', 'maxlength="200"') + `<div class="row2">${g('brand', 'Make', 'maxlength="200"')}${g('model', 'Model', 'maxlength="200"')}</div>`
          + `<div class="row2">${g('category', 'Category', 'list="cats" maxlength="200"')}${g('serial', 'Serial number', 'maxlength="200"')}</div>`
          + `<div class="row2">${g('purchasePrice', 'Price paid (£)', 'inputmode="decimal"')}${g('currentValue', 'Value now (£)', 'inputmode="decimal"')}</div>`
          + `<div class="row2">${g('purchaseDate', 'Bought on', 'type="date"')}${g('supplier', 'Bought from', 'maxlength="200"')}</div>`
          + `<div class="row2">${g('warrantyExpiry', 'Warranty until', 'type="date"')}${g('returnUntil', 'Can take it back until', 'type="date"')}</div>`
          + (d.kind === 'vehicle' || d.kind === 'boat' ? f('mileage', d.kind === 'boat' ? 'Engine hours' : 'Mileage', `inputmode="numeric" value="${esc(a.mileage ?? (d.kind === 'boat' ? d.engineHours : d.mileage) ?? '')}"`) : '')
          + '<p class="muted small">Only what you change is sent. If the item is changed on the PC after this, the PC keeps its version.</p>';
      })(),
      disposed: note(),
      note: note('Note'),
      photos: `<div class="row2"><label class="btn primary">📷 Take photo<input type="file" accept="image/*" capture="environment" data-attach="photo" hidden></label><label class="btn">🖼️ From gallery<input type="file" accept="image/*" multiple data-attach="photo" hidden></label></div><div id="attList"></div>` + note(),
      receipt: `<div class="row2"><label class="btn primary">📷 Take photo<input type="file" accept="image/*" capture="environment" data-attach="doc" hidden></label><label class="btn">📄 Choose file<input type="file" accept="image/*,application/pdf" multiple data-attach="doc" hidden></label></div><div id="attList"></div>` + note(),
      service: (() => {
        const d = st.details || {}, boat = d.kind === 'boat';
        return `<div class="row2">${f('svcDate', 'Date', `type="date" value="${today}"`)}${f('svcType', 'What was done', 'list="svcTypes" maxlength="60" placeholder="Service, MOT, tyres…"')}</div>
          <div class="row2">${f('svcMileage', boat ? 'Engine hours' : 'Mileage', `inputmode="decimal" maxlength="30" placeholder="${esc((boat ? d.engineHours : d.mileage) || '')}"`)}${f('svcCost', 'Cost (£)', 'inputmode="decimal" placeholder="0.00"')}</div>
          ${f('svcBy', 'Done by (optional)', 'maxlength="120" placeholder="Garage, dealer or yourself"')}
          <label>Details (optional)<textarea name="svcDesc" rows="2" maxlength="2000" placeholder="Parts, what they found, advisories"></textarea></label>
          <label>Next one due (optional)<input name="svcNext" type="date"></label>
          <div class="chips"><button type="button" class="chip" data-act="svcNext" data-m="6">In 6 months</button><button type="button" class="chip" data-act="svcNext" data-m="12">In a year</button><button type="button" class="chip" data-act="svcNext" data-m="24">In 2 years</button></div>
          <h3 class="stockh">Invoice or receipt</h3>
          <div class="row2"><label class="btn">📷 Take photo<input type="file" accept="image/*" capture="environment" data-attach="doc" hidden></label><label class="btn">📄 Choose file<input type="file" accept="image/*,application/pdf" multiple data-attach="doc" hidden></label></div><div id="attList"></div>`;
      })()
    }[kind];
    attPending = [];
    sheet(`<form id="actForm" data-kind="${kind}" data-id="${id}" novalidate autocomplete="off"><h2>${ACTIONS.find(a => a[0] === kind)[1]}</h2><p class="muted mtn6">${esc(st.name)}</p>
      ${body}<div id="actErr" class="error hidden" role="alert"></div>
      <button class="btn primary" type="submit">Save change</button>
      <button class="btn" type="button" data-act="itemActions" data-id="${id}">Back</button></form>`);
    renderAttPending();
  }
  async function saveAction(form) {
    const kind = form.dataset.kind, id = form.dataset.id;
    const v = (n) => form.elements[n] ? form.elements[n].value.trim() : '';
    const fail = (m) => { const e = $('actErr'); e.textContent = m; e.classList.remove('hidden'); };
    const st = currentState(id);
    let note = v('note'); const c = {}; let summary, svc = null;
    switch (kind) {
      case 'move':
        if (!v('location')) return fail('Enter where it is now.');
        c.location = v('location'); summary = `Moved to ${c.location}`; break;
      case 'lend':
        if (!v('lentTo')) return fail('Enter who you lent it to.');
        if (v('dueBack') && v('lentDate') && v('dueBack') < v('lentDate')) return fail('The due-back date is before the date you lent it.');
        Object.assign(c, { status: 'Lent out', lentTo: v('lentTo'), lentContact: v('lentContact'), lentDate: v('lentDate'), dueBack: v('dueBack') });
        summary = `Lent to ${c.lentTo}${c.lentContact ? ' (' + c.lentContact + ')' : ''}${c.dueBack ? ', due back ' + ukDate(c.dueBack) : ''}`; break;
      case 'returned':
        Object.assign(c, { status: 'Owned', lentTo: '', lentContact: '', lentDate: '', dueBack: '' });
        if (v('location')) c.location = v('location');
        summary = `Returned${st.status === 'Lent out' && st.lentTo ? ' by ' + st.lentTo : ''}${c.location ? ', now in ' + c.location : ''}`; break;
      case 'needsRepair':
        if (!note) return fail('Say what\'s wrong with it.');
        c.status = 'Needs repair'; summary = 'Needs repairing'; break;
      case 'inRepair': c.status = 'In repair'; summary = `Gone for repair${v('repairer') ? ' with ' + v('repairer') : ''}`; break;
      case 'repaired': c.status = 'Owned'; summary = 'Repaired'; break;
      case 'sold': {
        const p = v('soldPrice').replace(/[£,\s]/g, '');
        if (p && !Number.isFinite(Number(p))) return fail('Enter the price as a number, like 250 or 249.99.');
        Object.assign(c, { status: 'Sold', soldDate: v('soldDate'), soldTo: v('soldTo') });
        if (p) c.soldPrice = p;
        summary = `Sold${c.soldTo ? ' to ' + c.soldTo : ''}${p ? ' for ' + gbp(p) : ''}`; break;
      }
      case 'lost': c.status = 'Lost / Stolen'; summary = 'Lost or stolen'; break;
      case 'edit': {
        const was = Object.assign({}, (inv && inv.items.find(x => x.id === id)) || {}, editsFor(id)), d = st.details || {};
        const names = { name: 'name', brand: 'make', model: 'model', category: 'category', serial: 'serial number', purchasePrice: 'price paid', currentValue: 'value', purchaseDate: 'date bought', supplier: 'shop', warrantyExpiry: 'warranty', returnUntil: 'return date', mileage: d.kind === 'boat' ? 'engine hours' : 'mileage' };
        if (!v('name')) return fail('Give it a name.');
        for (const k of Object.keys(names)) {
          if (!form.elements[k]) continue;
          const now = v(k), before = String(k === 'mileage' ? (was.mileage ?? (d.kind === 'boat' ? d.engineHours : d.mileage) ?? '') : (was[k] ?? ''));
          if (now === before) continue;
          if (/Price|Value/.test(k) && now && !Number.isFinite(Number(now.replace(/[£,\s]/g, '')))) return fail('Enter prices as numbers, like 250 or 249.99.');
          c[k] = /Price|Value/.test(k) ? (now.replace(/[£,\s]/g, '') || null) : now;
        }
        if (!Object.keys(c).length) return fail('Nothing has changed.');
        summary = 'Changed ' + Object.keys(c).map(k => names[k]).join(', ');
        if (c.name) summary += ` (now "${c.name}")`;
        break;
      }
      case 'disposed': c.status = 'Disposed'; summary = 'Got rid of it'; break;
      case 'note':
        if (!note) return fail('Write the note.');
        summary = note.slice(0, 300); note = ''; break;
      case 'service': {
        const type = v('svcType') || 'Service', cost = v('svcCost').replace(/[£,\s]/g, ''), miles = v('svcMileage').replace(/,/g, '');
        if (!v('svcDate')) return fail('Enter the date it was done.');
        if (cost && !Number.isFinite(Number(cost))) return fail('Enter the cost as a number, like 120 or 89.99.');
        if (v('svcNext') && v('svcNext') <= v('svcDate')) return fail('The next one due should be after the date it was done.');
        svc = { date: v('svcDate'), type, mileage: miles, cost, by: v('svcBy'), description: v('svcDesc'), nextDueDate: v('svcNext') };
        const boat = (st.details || {}).kind === 'boat';
        summary = `${type}${miles ? ` at ${miles}${boat ? ' hours' : ' miles'}` : ''}${cost ? ', ' + gbp(cost) : ''}${svc.by ? ' by ' + svc.by : ''}${svc.nextDueDate ? ', next due ' + ukDate(svc.nextDueDate) : ''}`;
        break;
      }
      case 'photos': case 'receipt': {
        if (!attPending.length) return fail(kind === 'photos' ? 'Take or choose at least one photo.' : 'Add the receipt first.');
        const n = attPending.length;
        summary = kind === 'photos' ? `Added ${n} photo${n === 1 ? '' : 's'}` : `Added ${n === 1 ? 'a receipt' : n + ' receipts'}`;
        break;
      }
      default: return;
    }
    await loadUpdates();
    const info = itemInfo(id);
    const rec = { id: uid(), itemId: id, itemName: info.known ? info.name : '', at: new Date().toISOString(), kind, changes: c, summary, note, exportedAt: null };
    if (kind === 'photos') rec.photos = attPending.map(({ id, name, type, blob, takenAt }) => ({ id, name, type, blob, takenAt }));
    if (kind === 'receipt' || kind === 'service') rec.documents = attPending.map(({ id, name, type, blob }) => ({ id, name, type, blob }));
    if (svc) rec.service = svc;
    attPending = [];
    updates.push(rec);
    await kvSet('updates', updates);
    closeSheet();
    toast('✓ Saved. Tap Send to send it to your PC.', 3500);
    if (tab === 'inv') showInv(); else renderList();
  }
  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'actForm') { e.preventDefault(); saveAction(e.target); }
    if (e.target.id === 'spendForm') { e.preventDefault(); spendSave(); }
    if (e.target.id === 'selMoveForm') { e.preventDefault(); selMoveSave(e.target); }
    if (e.target.id === 'callForm') { e.preventDefault(); callSave(); }
    if (e.target.id === 'sellForm') e.preventDefault();
    if (e.target.id === 'wishForm') { e.preventDefault(); const f = e.target, n = f.elements.name.value.trim(); if (!n) return; const p = f.elements.price.value.trim().replace(/[£,\s]/g, ''); const list = await wishAll(); list.push({ id: uid(), name: n, price: p && Number.isFinite(Number(p)) ? p : '', where: f.elements.where.value.trim(), addedAt: new Date().toISOString() }); await kvSet('wish', list); showWish(); }
    if (e.target.id === 'parkForm') { e.preventDefault(); parkSave(e.target); }
    if (e.target.id === 'stockForm') { e.preventDefault(); stock = { loc: e.target.loc.value, found: new Set(), unknown: new Set() }; runStockScan(); }
    if (e.target.id === 'quickUnlock') {
      e.preventDefault();
      const f = e.target, btn = f.querySelector('button[type=submit]');
      btn.disabled = true; btn.textContent = 'Opening…';
      try {
        inv = await decryptInventory((await kvGet('inventory')).text, f.pass.value);
        if (f.dataset.place) showPlace(f.dataset.place); else showActions(f.dataset.id);
        if (tab === 'inv') showInv(); else renderList();
      } catch (ex) { $('quErr').textContent = ex.message; $('quErr').classList.remove('hidden'); btn.disabled = false; btn.textContent = 'Open'; }
    }
  });
  async function scanItemLabel() {
    try {
      $('scanMsg').textContent = 'Point the camera at an OpenSafe label';
      const text = await scan(['qr_code']);
      if (!text) return;
      const place = placeFromLabel(text);
      if (place) { showPlace(place); return; }
      const m = String(text).match(/item=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
      if (m) showActions(m[1].toLowerCase()); else toast('That QR code isn\'t an OpenSafe label.', 4000);
    } catch (ex) { stopScan(); toast(ex.message, 5000); }
  }
  window.addEventListener('hashchange', openFromHash);

  // ---------- camera scanning (barcodes and QR labels) ----------
  let scanStream = null, scanTimer = null;
  async function scan(formats) {
    if (!('BarcodeDetector' in window)) throw new Error('This browser can\'t scan codes. Use Chrome on Android, or type the number in.');
    const supported = await BarcodeDetector.getSupportedFormats();
    const want = formats.filter(f => supported.includes(f));
    if (!want.length) throw new Error('This phone can\'t scan that kind of code.');
    const detector = new BarcodeDetector({ formats: want });
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    const v = $('scanVideo'); v.srcObject = scanStream; await v.play(); torchFor(scanStream);
    $('scanCount').textContent = ''; $('scanCloseBtn').textContent = 'Cancel';
    $('scanner').classList.remove('hidden');
    return new Promise((resolve) => {
      scan.cancel = () => { stopScan(); resolve(null); };
      const tick = async () => {
        try { const found = await detector.detect(v); if (found.length) { stopScan(); if (navigator.vibrate) navigator.vibrate(60); resolve(found[0].rawValue); return; } } catch (_) {}
        scanTimer = setTimeout(tick, 250);
      };
      tick();
    });
  }
  // Keeps the camera on and calls onCode for each code seen, until Finish is tapped.
  async function scanMany(formats, onCode) {
    if (!('BarcodeDetector' in window)) throw new Error('This browser can\'t scan codes. Use Chrome on Android.');
    const supported = await BarcodeDetector.getSupportedFormats();
    const want = formats.filter(f => supported.includes(f));
    if (!want.length) throw new Error('This phone can\'t scan that kind of code.');
    const detector = new BarcodeDetector({ formats: want });
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    const v = $('scanVideo'); v.srcObject = scanStream; await v.play(); torchFor(scanStream);
    $('scanCloseBtn').textContent = 'Finish';
    $('scanner').classList.remove('hidden');
    return new Promise((resolve) => {
      let last = '', lastAt = 0;
      scan.cancel = () => { stopScan(); resolve(); };
      const tick = async () => {
        if (!scanStream) return;
        try {
          for (const f of await detector.detect(v)) {
            if (f.rawValue === last && Date.now() - lastAt < 3000) continue;
            last = f.rawValue; lastAt = Date.now();
            const msg = onCode(f.rawValue);
            if (msg) { $('scanMsg').textContent = msg.text; $('scanCount').textContent = msg.count || ''; if (navigator.vibrate) navigator.vibrate(msg.warn ? [60, 80, 60] : 50); }
          }
        } catch (_) { /* keep trying */ }
        scanTimer = setTimeout(tick, 250);
      };
      tick();
    });
  }

  // ---------- stock check: scan every label in a place, see what's missing or misplaced ----------
  const GONE = ['Sold', 'Disposed', 'Lost / Stolen', 'Given back'];
  let stock = null;
  const inLoc = (loc, place) => place === '' ? !loc : !!loc && (loc === place || loc.startsWith(place + ' / '));
  const idFromLabel = (text) => { const m = String(text).match(/item=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i); return m ? m[1].toLowerCase() : null; };
  const placeFromLabel = (text) => { const m = String(text).match(/[#&]place=([^&]+)/); if (!m) return ''; try { return decodeURIComponent(m[1]); } catch (_) { return ''; } };
  // A box, shelf or room label: what's there, put items there, or stock-check it.
  async function showPlace(place, skipUnlock) {
    await loadUpdates();
    await autoOpen();
    if (!inv && !skipUnlock && await kvGet('inventory')) {
      sheet(`<form id="quickUnlock" data-place="${esc(place)}" autocomplete="off"><h2>🔒 ${esc(place)}</h2>
        <p class="muted">Enter your inventory passphrase to see what's here.</p>
        <label>Passphrase<input type="password" name="pass" autocomplete="current-password"></label>
        <div id="quErr" class="error hidden" role="alert"></div>
        <button class="btn primary" type="submit">Open</button>
        <button class="btn" type="button" data-act="skipUnlock" data-place="${esc(place)}">Skip</button></form>`);
      return;
    }
    const here = inv ? inv.items.filter(a => { const st = currentState(a.id); return inLoc(st.location || '', place) && !GONE.includes(st.status); }) : [];
    const parts = place.split(' / ');
    sheet(`<h2>📦 ${esc(parts[parts.length - 1])}</h2>${parts.length > 1 ? `<p class="muted mtn6">${esc(parts.slice(0, -1).join(' / '))}</p>` : ''}
      <button class="btn primary putbtn" data-act="placePut" data-place="${esc(place)}">📥 Put items here<span class="putsub">Scan each item's label as you put it in</span></button>
      ${inv ? `<button class="btn" data-act="placeStock" data-place="${esc(place)}">📋 Stock check here</button>` : ''}
      ${inv ? `<h3 class="stockh">In here (${here.length})</h3>${here.length ? `<ul class="stocklist">${here.map(a => { const w = currentState(a.id).location || ''; return `<li data-act="itemActions" data-id="${a.id}">${esc(a.name)}${w !== place ? `<small>${esc(w.slice(place.length + 3))}</small>` : ''}</li>`; }).join('')}</ul>` : '<p class="muted">Nothing recorded here yet.</p>'}` : '<p class="muted small">Load your inventory from the PC (My inventory tab) to see what\'s here.</p>'}
      <button class="btn" data-act="closeSheet">Close</button>`);
  }
  async function putItemsHere(place) {
    closeSheet();
    await loadUpdates();
    let moved = 0;
    const at = () => new Date().toISOString();
    try {
      $('scanMsg').textContent = `Scan each item going into ${place}`;
      $('scanCount').textContent = '';
      await scanMany(['qr_code'], (text) => {
        const id = idFromLabel(text);
        if (!id) return { text: placeFromLabel(text) ? 'That\'s a place label. Scan the items.' : 'That isn\'t an OpenSafe label', warn: true };
        const info = itemInfo(id);
        if ((currentState(id).location || '') === place) return { text: `✓ ${info.name} is already here`, count: `${moved} moved` };
        updates.push({ id: uid(), itemId: id, itemName: info.known ? info.name : '', at: at(), kind: 'move', changes: { location: place }, summary: `Moved to ${place}`, note: '', exportedAt: null });
        kvSet('updates', updates);
        moved++;
        return { text: `📥 ${info.name} → ${place.split(' / ').pop()}`, count: `${moved} moved` };
      });
    } catch (ex) { stopScan(); toast(ex.message, 5000); }
    $('scanCloseBtn').textContent = 'Cancel';
    await kvSet('updates', updates);
    if (moved) toast(`✓ ${moved} move${moved === 1 ? '' : 's'} saved. Export to send them to your PC.`, 4000);
    showPlace(place);
  }

  // ---------- packing lists (made on the PC; ticks stay on this phone) ----------
  async function tripTicks() { return (await kvGet('tripTicks')) || {}; }
  async function tripRows(t) {
    const saved = (await tripTicks())[t.id] || {};
    const tick = (r) => Object.assign({ packed: r.packed, back: r.back }, saved[r.id] || {});
    return [...t.items.map(r => { const a = inv.items.find(x => x.id === r.id); return a ? Object.assign({ key: r.id, name: a.name, where: currentState(a.id).location || '' }, tick(r)) : null; }).filter(Boolean)
      .sort((x, y) => x.where.localeCompare(y.where) || x.name.localeCompare(y.name)),
      ...t.extras.map(r => Object.assign({ key: r.id, name: r.text, where: '', extra: true }, tick(r)))];
  }
  async function setTick(tripId, key, which, on) {
    const all = await tripTicks();
    const t = all[tripId] = all[tripId] || {};
    const cur = t[key] || {};
    cur[which] = on; if (which === 'back' && on) cur.packed = true;
    cur.at = new Date().toISOString(); // goes back to the PC with the next Send
    t[key] = cur;
    await kvSet('tripTicks', all);
  }
  // ---------- documents sent from the PC (page pictures, read-only) ----------
  let docQ = '';
  function showDocs(q) {
    if (q !== undefined) docQ = q;
    const docs = (inv && inv.docs) || [];
    const words = docQ.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = (d) => [d.title, d.docType, d.from, d.ref, d.folder, d.notes, (d.tags || []).join(' '), d.files.join(' '), d.text].join(' ').toLowerCase();
    const list = docs.filter(d => words.every(w => hay(d).includes(w))).sort((a, b) => (b.docDate || '').localeCompare(a.docDate || ''));
    const snip = (d) => { const w = words.find(x => (d.text || '').toLowerCase().includes(x)); if (!w) return ''; const i = d.text.toLowerCase().indexOf(w); return '…' + d.text.slice(Math.max(0, i - 40), i + w.length + 50).replace(/\s+/g, ' ') + '…'; };
    sheet(`<h2>📄 Documents</h2>
      <input type="search" id="docQ" placeholder="Search titles, senders and the words in them" value="${esc(docQ)}" class="fullsearch">
      ${list.length ? `<ul class="stocklist">${list.map(d => `<li data-act="doc" data-id="${d.id}">${esc(d.title)}<small>${esc([d.kind === 'document' ? d.docType : (d.folder || 'Data'), d.from, ukDate(d.docDate), d.ref ? 'Ref ' + d.ref : ''].filter(Boolean).join(' · '))}</small>${words.length && snip(d) ? `<small>${esc(snip(d))}</small>` : ''}</li>`).join('')}</ul>` : `<p class="muted">${docs.length ? 'Nothing matches.' : 'No documents in this inventory file.'}</p>`}
      <p class="muted small">Copies chosen on the PC (right-click a document → Keep a copy on my phone), as they were when the file was saved.</p>
      <button class="btn" data-act="closeSheet">Close</button>`);
    const box = $('docQ');
    box.oninput = () => { const pos = box.selectionStart; showDocs(box.value); const b = $('docQ'); b.focus(); b.setSelectionRange(pos, pos); };
  }
  function showDoc(id) {
    const d = inv && (inv.docs || []).find(x => x.id === id);
    if (!d) return toast('That document isn\'t in the inventory on this phone.');
    const rows = [['Type', d.kind === 'document' ? d.docType : (d.folder || 'Data')], ['From', d.from], ['Date on it', ukDate(d.docDate)], ['Reference', d.ref], ['Reply or act by', ukDate(d.actBy)]].filter(([, v]) => v);
    const items = (d.assetIds || []).map(x => inv.items.find(a => a.id === x)).filter(Boolean);
    sheet(`<div class="detail"><h2>${esc(d.title)}</h2>
      <div class="kv">${rows.map(([k, v]) => `<div><div class="k">${k}</div><div class="v">${esc(v)}</div></div>`).join('')}</div>
      ${d.notes ? `<p class="prewrap">${esc(d.notes)}</p>` : ''}
      ${items.length ? `<p class="small">Linked to: ${items.map(a => `<a href="#" data-act="invItemOpen" data-id="${a.id}">${esc(a.name)}</a>`).join(', ')}</p>` : ''}
      <div class="readpages">${d.pages.map((src, i) => `<img src="${src}" alt="Page ${i + 1}" loading="lazy">`).join('')}</div>
      ${d.pages.length ? `<p class="muted small">${d.pages.length} page${d.pages.length === 1 ? '' : 's'}. Pinch to zoom.</p>` : '<p class="muted">No pages to show for this one.</p>'}
      ${d.missing && d.missing.length ? `<p class="muted small">Not in the phone copy: ${d.missing.map(esc).join(', ')}</p>` : ''}
      <button class="btn" data-act="docs">← All documents</button><button class="btn" data-act="closeSheet">Close</button></div>`);
  }

  function showTrips() {
    const trips = (inv && inv.trips) || [];
    sheet(`<h2>⛺ Packing lists</h2>${trips.length ? `<ul class="stocklist">${trips.map(t => `<li data-act="trip" data-id="${t.id}">${esc(t.name)}<small>${t.items.length + t.extras.length} things${t.startDate ? ' · ' + ukDate(t.startDate) : ''}</small></li>`).join('')}</ul>` : '<p class="muted">No packing lists in this inventory file. Make one on the PC, then save a new inventory file.</p>'}
      <button class="btn" data-act="closeSheet">Close</button>`);
  }
  let tripMode = 'packed';
  async function showTrip(id, mode) {
    if (mode) tripMode = mode;
    const t = inv.trips.find(x => x.id === id); if (!t) return;
    const rows = await tripRows(t);
    const done = rows.filter(r => r[tripMode]).length;
    sheet(`<h2>⛺ ${esc(t.name)}</h2>
      <div class="chips"><button class="chip mode ${tripMode === 'packed' ? 'on' : ''}" data-act="tripMode" data-id="${id}" data-mode="packed">Packing</button><button class="chip mode ${tripMode === 'back' ? 'on' : ''}" data-act="tripMode" data-id="${id}" data-mode="back">Coming home</button></div>
      <p class="muted">${done} of ${rows.length} ${tripMode === 'packed' ? 'packed' : 'back home'}${done === rows.length && rows.length ? ' ✓ All done' : ''}</p>
      <button class="btn primary" data-act="tripScan" data-id="${id}">📷 Scan labels to tick them</button>
      <ul class="stocklist">${rows.map(r => `<li data-act="tripTick" data-id="${id}" data-key="${r.key}" class="${r[tripMode] ? 'ticked' : ''}"><span class="box">${r[tripMode] ? '☑' : '☐'}</span> ${esc(r.name)}${r.where ? `<small>${esc(r.where)}</small>` : r.extra ? '<small>not in OpenSafe</small>' : ''}</li>`).join('')}</ul>
      <button class="btn" data-act="tripReset" data-id="${id}">Untick all on this phone</button>
      <button class="btn" data-act="trips">Back</button>`);
  }
  async function tripScan(id) {
    const t = inv.trips.find(x => x.id === id); if (!t) return;
    closeSheet();
    const which = tripMode;
    try {
      $('scanMsg').textContent = which === 'packed' ? 'Scan each thing as you pack it' : 'Scan each thing as you unpack it';
      let rows = await tripRows(t);
      $('scanCount').textContent = `${rows.filter(r => r[which]).length} of ${rows.length}`;
      await scanMany(['qr_code'], (text) => {
        const key = idFromLabel(text);
        if (!key) return { text: 'That isn\'t an OpenSafe item label', warn: true };
        const r = rows.find(x => x.key === key);
        if (!r) { const a = inv.items.find(x => x.id === key); return { text: `⚠ ${a ? a.name : 'That item'} isn't on this list`, warn: true }; }
        r[which] = true; if (which === 'back') r.packed = true;
        setTick(id, key, which, true);
        return { text: `✓ ${r.name}`, count: `${rows.filter(x => x[which]).length} of ${rows.length}` };
      });
    } catch (ex) { stopScan(); toast(ex.message, 5000); }
    $('scanCloseBtn').textContent = 'Cancel';
    showTrip(id);
  }

  async function startStockCheck() {
    await loadUpdates();
    if (!(await autoOpen())) {
      const have = await kvGet('inventory');
      toast(have ? 'Open My inventory first: the stock check compares your labels with it.' : 'Load your inventory from the PC first (My inventory tab).', 5000);
      setTab('inv'); return;
    }
    const counts = {};
    for (const a of inv.items) {
      const st = currentState(a.id); if (GONE.includes(st.status)) continue;
      const parts = (st.location || '').split(' / ').filter(Boolean);
      const paths = parts.length ? parts.map((_, i) => parts.slice(0, i + 1).join(' / ')) : [''];
      for (const l of paths) counts[l] = (counts[l] || 0) + 1;
    }
    const label = (l) => { if (!l) return 'No location set'; const p = l.split(' / '); return '\u00a0\u00a0'.repeat(p.length - 1) + (p.length > 1 ? '└ ' : '') + p[p.length - 1]; };
    sheet(`<form id="stockForm"><h2>📋 Stock check</h2>
      <p class="muted">Choose the place you're checking, then scan every OpenSafe label you can find there. At the end you'll see what's missing and what's in the wrong place.</p>
      <label>Place<select name="loc">${Object.keys(counts).sort((x, y) => x.localeCompare(y)).map(l => `<option value="${esc(l)}">${esc(label(l))} (${counts[l]} item${counts[l] === 1 ? '' : 's'})</option>`).join('')}<option value="*">Everywhere: just list what I find</option></select></label>
      <button class="btn primary" type="submit">📷 Start scanning</button>
      <button class="btn" type="button" data-act="closeSheet">Cancel</button></form>`);
  }
  async function runStockScan() {
    closeSheet();
    const loc = stock.loc;
    try {
      $('scanMsg').textContent = loc === '*' ? 'Scan each label' : `Scan each label in ${loc || 'items with no location'}`;
      $('scanCount').textContent = stock.found.size ? `${stock.found.size} found` : '';
      await scanMany(['qr_code'], (text) => {
        const id = idFromLabel(text);
        if (!id && placeFromLabel(text)) return { text: 'That\'s a place label. Scan the items.', warn: true };
        if (!id) return { text: 'That isn\'t an OpenSafe label', warn: true };
        const a = inv.items.find(x => x.id === id);
        if (!a) { stock.unknown.add(id); return { text: `? This label isn't in your inventory copy (${id.slice(0, 8)})`, warn: true, count: `${stock.found.size} found` }; }
        stock.found.add(id);
        const where = currentState(id).location || '';
        const ok = loc === '*' || inLoc(where, loc);
        return { text: ok ? `✓ ${a.name}` : `⚠ ${a.name}: recorded in ${where || 'no location'}`, warn: !ok, count: `${stock.found.size} found` };
      });
    } catch (ex) { stopScan(); toast(ex.message, 5000); }
    $('scanCloseBtn').textContent = 'Cancel';
    showStockResults();
  }
  function showStockResults() {
    const loc = stock.loc;
    const row = (a, extra) => `<li data-act="itemActions" data-id="${a.id}">${esc(a.name)}${extra ? `<small>${esc(extra)}</small>` : ''}</li>`;
    const found = [...stock.found].map(id => inv.items.find(x => x.id === id)).filter(Boolean);
    const here = loc === '*' ? found : found.filter(a => inLoc(currentState(a.id).location || '', loc));
    const wrong = loc === '*' ? [] : found.filter(a => !inLoc(currentState(a.id).location || '', loc));
    const missing = loc === '*' ? [] : inv.items.filter(a => { const st = currentState(a.id); return inLoc(st.location || '', loc) && !GONE.includes(st.status) && st.status !== 'Lent out' && !stock.found.has(a.id); });
    const lent = loc === '*' ? [] : inv.items.filter(a => { const st = currentState(a.id); return inLoc(st.location || '', loc) && st.status === 'Lent out' && !stock.found.has(a.id); });
    const place = loc === '*' ? 'everywhere' : (loc || 'no location');
    sheet(`<h2>📋 Stock check: ${esc(place)}</h2>
      <p class="muted mtn6">${found.length} label${found.length === 1 ? '' : 's'} scanned${loc === '*' ? '' : `, ${missing.length} not found`}.</p>
      ${wrong.length ? `<h3 class="stockh">⚠ In the wrong place (${wrong.length})</h3><ul class="stocklist">${wrong.map(a => row(a, 'Recorded in ' + (currentState(a.id).location || 'no location'))).join('')}</ul>
        <button class="btn primary" data-act="stockMove">Record ${wrong.length === 1 ? 'it' : 'all ' + wrong.length} as moved to ${esc(place)}</button>` : ''}
      ${missing.length ? `<h3 class="stockh">✗ Not found (${missing.length})</h3><ul class="stocklist">${missing.map(a => row(a)).join('')}</ul><p class="muted small">Tap an item to move it, mark it lost, or add a note.</p>` : ''}
      ${lent.length ? `<h3 class="stockh">🤝 Lent out, not expected here (${lent.length})</h3><ul class="stocklist">${lent.map(a => row(a, 'With ' + (currentState(a.id).lentTo || 'someone'))).join('')}</ul>` : ''}
      ${here.length ? `<h3 class="stockh">✓ ${loc === '*' ? 'Found' : 'Where they should be'} (${here.length})</h3><ul class="stocklist">${here.map(a => { const w = currentState(a.id).location || ''; return row(a, loc === '*' || w !== loc ? w : ''); }).join('')}</ul>` : ''}
      ${stock.unknown.size ? `<h3 class="stockh">? Labels not in your inventory copy (${stock.unknown.size})</h3><p class="muted small">They may be newer than the inventory file on this phone. Save a new one on the PC.</p>` : ''}
      <button class="btn" data-act="stockMore">📷 Scan more</button>
      <button class="btn" data-act="stockDone">Finish stock check</button>`);
  }
  async function stockMoveAll() {
    const loc = stock.loc;
    await loadUpdates();
    const wrong = [...stock.found].map(id => inv.items.find(x => x.id === id)).filter(a => a && !inLoc(currentState(a.id).location || '', loc));
    const at = new Date().toISOString();
    for (const a of wrong) updates.push({ id: uid(), itemId: a.id, itemName: a.name, at, kind: 'move', changes: { location: loc }, summary: `Moved to ${loc} (found in a stock check)`, note: '', exportedAt: null });
    await kvSet('updates', updates);
    toast(`✓ ${wrong.length} move${wrong.length === 1 ? '' : 's'} saved. Export to send them to your PC.`, 4000);
    showStockResults();
  }

  function stopScan() {
    clearTimeout(scanTimer);
    if (scanStream) scanStream.getTracks().forEach(t => t.stop());
    scanStream = null; torchFor(null);
    $('scanner').classList.add('hidden');
  }

  // ---------- scan a room: the camera recognises everyday things, on the phone ----------
  // Uses MediaPipe's object detector (files in detector/, Apache-2.0) with Google's EfficientDet-Lite0
  // model. The model is downloaded once from Google, checked against this SHA-256, and kept here.
  // The camera picture is never sent anywhere. MediaPipe's own usage metrics are blocked by the CSP.
  const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';
  const MODEL_SHA256 = '0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb';
  const ENGINE_FILES = ['detector/vision_wasm_internal.wasm', 'detector/vision_wasm_internal.js', 'detector/vision_bundle.mjs'];
  // The things worth recording, with a name and an OpenSafe category. People, pets, food, cups and so on are ignored.
  const ROOM_THINGS = {
    tv: ['TV', 'Electronics'], laptop: ['Laptop', 'Computers & Phones'], keyboard: ['Keyboard', 'Computers & Phones'], mouse: ['Computer mouse', 'Computers & Phones'],
    'cell phone': ['Phone', 'Computers & Phones'], microwave: ['Microwave', 'Appliances'], oven: ['Oven', 'Appliances'], toaster: ['Toaster', 'Appliances'],
    refrigerator: ['Fridge', 'Appliances'], 'hair drier': ['Hair dryer', 'Appliances'], couch: ['Sofa', 'Furniture'], chair: ['Chair', 'Furniture'], bed: ['Bed', 'Furniture'],
    'dining table': ['Table', 'Furniture'], bench: ['Bench', 'Furniture'], clock: ['Clock', 'Other'], vase: ['Vase', 'Other'], bicycle: ['Bicycle', 'Sports & Hobbies'],
    motorcycle: ['Motorbike', 'Vehicles'], car: ['Car', 'Vehicles'], truck: ['Van or truck', 'Vehicles'], boat: ['Boat', 'Marine'], backpack: ['Backpack', 'Camping & Outdoor'],
    suitcase: ['Suitcase', 'Other'], handbag: ['Handbag', 'Clothing'], umbrella: ['Umbrella', 'Other'], skis: ['Skis', 'Sports & Hobbies'], snowboard: ['Snowboard', 'Sports & Hobbies'],
    surfboard: ['Surfboard', 'Sports & Hobbies'], skateboard: ['Skateboard', 'Sports & Hobbies'], 'tennis racket': ['Tennis racket', 'Sports & Hobbies'], kite: ['Kite', 'Sports & Hobbies'],
    'baseball bat': ['Baseball bat', 'Sports & Hobbies'], 'baseball glove': ['Baseball glove', 'Sports & Hobbies']
  };
  let detector = null, room = null, roomTimer = null, roomStream = null;
  const mb = (n) => (n / 1048576).toFixed(1);

  async function sha256Hex(buf) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(x => x.toString(16).padStart(2, '0')).join(''); }
  async function fetchWithProgress(url, onBytes) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    if (!r.body || !r.body.getReader) { const b = await r.arrayBuffer(); onBytes(b.byteLength); return b; }
    const rd = r.body.getReader(), parts = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onBytes(value.length); }
    const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out.buffer;
  }
  // First time only: the engine (from this app's site) and the model (from Google), about 19 MB.
  async function downloadRecogniser(show) {
    const total = 14665716 + 336624 + 155990 + 4602795; let got = 0;
    const tick = (n) => { got += n; show(`Downloading the recognition files: ${mb(got)} of ${mb(total)} MB`); };
    for (const f of ENGINE_FILES) await fetchWithProgress(f, tick); // the service worker keeps these
    const model = await fetchWithProgress(MODEL_URL, tick);
    if (await sha256Hex(model) !== MODEL_SHA256) throw new Error('The downloaded model file isn\'t the expected one, so it wasn\'t used. Try again later.');
    await kvSet('detectorModel', model);
    return model;
  }
  async function getDetector(show) {
    if (detector) return detector;
    let model = await kvGet('detectorModel');
    if (!model) model = await downloadRecogniser(show);
    show('Starting the recogniser…');
    const { ObjectDetector } = await import('./detector/vision_bundle.mjs');
    const files = { wasmLoaderPath: new URL('detector/vision_wasm_internal.js', location.href).href, wasmBinaryPath: new URL('detector/vision_wasm_internal.wasm', location.href).href };
    // CPU: the int8 model isn't supported on MediaPipe's GPU path (Google lists no GPU timing for it).
    detector = await ObjectDetector.createFromOptions(files, { baseOptions: { modelAssetBuffer: new Uint8Array(model.slice(0)), delegate: 'CPU' }, runningMode: 'VIDEO', scoreThreshold: 0.45, maxResults: 20 });
    return detector;
  }

  function roomStart() {
    learnedLists();
    sheet(`<h2>🔍 Scan a room</h2>
      <p>Walk slowly round the room pointing the camera at your things. The phone recognises everyday items (TVs, laptops, sofas, chairs, fridges, bikes, motorbikes and more) and makes a draft item for each, with a photo.</p>
      <p class="muted small">It can't recognise tools, jewellery or most small things, and it doesn't know brands. Add those yourself. The camera picture stays on this phone.</p>
      <form id="roomForm"><label>Which room or place?<input name="place" list="locs" maxlength="200" placeholder="e.g. Home / Lounge" required></label>
      <div id="roomMsg" class="muted small"></div>
      <button class="btn primary" type="submit">Start scanning</button></form>
      <button class="btn" data-act="closeSheet">Cancel</button>`);
    const f = $('roomForm');
    f.elements.place.value = localStorage.getItem('roomPlace') || '';
    f.onsubmit = async (e) => {
      e.preventDefault();
      const place = f.elements.place.value.trim();
      if (!place) return;
      try { localStorage.setItem('roomPlace', place); } catch (_) {}
      const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
      const show = (t) => { if ($('roomMsg')) $('roomMsg').textContent = t; };
      try { await getDetector(show); }
      catch (ex) {
        btn.disabled = false;
        show(navigator.onLine === false || /fetch|network|HTTP/i.test(String(ex && ex.message)) ? 'The first scan needs the internet once, to download the recognition files (about 19 MB). After that it works offline.' : String(ex && ex.message || ex));
        return;
      }
      closeSheet();
      roomScan(place).catch(ex => { roomStop(); toast(ex.message || String(ex), 5000); });
    };
  }

  async function roomScan(place) {
    room = { place, best: {}, lastShot: {}, errors: 0 };
    roomStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
    const v = $('roomVideo'); v.srcObject = roomStream; await v.play(); torchFor(roomStream);
    $('roomFound').textContent = 'Point the camera at your things';
    $('roomScanner').classList.remove('hidden');
    const cv = $('roomBoxes'), g = cv.getContext('2d');
    const small = document.createElement('canvas'), sg = small.getContext('2d', { willReadFrequently: true });
    const loop = () => {
      if (!roomStream) return;
      try {
        if (v.readyState >= 2 && v.videoWidth) {
          // A small copy of the frame: quicker, and works on phones without WebGL. Boxes are scaled back up.
          const k = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
          const sw = Math.round(v.videoWidth * k), sh = Math.round(v.videoHeight * k);
          if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
          sg.drawImage(v, 0, 0, sw, sh);
          const res = detector.detectForVideo(sg.getImageData(0, 0, sw, sh), performance.now());
          const up = (b) => ({ originX: b.originX / k, originY: b.originY / k, width: b.width / k, height: b.height / k });
          const hits = (res.detections || []).map(d => ({ label: d.categories[0] && d.categories[0].categoryName, score: d.categories[0] ? d.categories[0].score : 0, box: up(d.boundingBox) })).filter(d => ROOM_THINGS[d.label]);
          drawBoxes(cv, g, v, hits);
          const byLabel = {};
          for (const h of hits) (byLabel[h.label] = byLabel[h.label] || []).push(h);
          for (const [label, list] of Object.entries(byLabel)) {
            const best = room.best[label], sum = list.reduce((s, h) => s + h.score, 0);
            const better = !best || list.length > best.count || (list.length === best.count && sum > best.sum + 0.05);
            if (better && Date.now() - (room.lastShot[label] || 0) > 700) { room.lastShot[label] = Date.now(); room.best[label] = { count: list.length, sum, shots: grab(v, list) }; }
          }
          $('roomFound').textContent = foundText() || 'Point the camera at your things';
          room.errors = 0;
        }
      } catch (ex) {
        // Keep going over the odd bad frame, but stop if it never works (for example no WebGL in this browser).
        if (++room.errors > 15) { roomStop(); room = null; sheet(`<h2>Scan a room can't run here</h2><p>This browser couldn't run the recogniser. It needs Chrome with graphics acceleration (WebGL) turned on. You can still add items with <b>+ Add item</b>.</p><p class="muted small">${esc(String(ex && ex.message || ex))}</p><button class="btn" data-act="closeSheet">OK</button>`); return; }
      }
      roomTimer = setTimeout(loop, 300);
    };
    loop();
  }
  // Boxes over the picture. The video fills the screen (object-fit: cover), so scale and offset to match.
  function drawBoxes(cv, g, v, hits) {
    const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
    const s = Math.max(W / v.videoWidth, H / v.videoHeight), ox = (W - v.videoWidth * s) / 2, oy = (H - v.videoHeight * s) / 2;
    g.lineWidth = 3; g.font = '600 15px system-ui, sans-serif';
    for (const h of hits) {
      const x = ox + h.box.originX * s, y = oy + h.box.originY * s, w = h.box.width * s, hh = h.box.height * s;
      g.strokeStyle = '#3ddbb8'; g.strokeRect(x, y, w, hh);
      const t = ROOM_THINGS[h.label][0], tw = g.measureText(t).width + 12;
      g.fillStyle = '#3ddbb8'; g.fillRect(x, Math.max(0, y - 24), tw, 24); g.fillStyle = '#062a24'; g.fillText(t, x + 6, Math.max(17, y - 7));
    }
  }
  // A copy of the frame and a close-up of each thing in it (the boxes are separate things, as they were seen together).
  function grab(v, list) {
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    const shots = { frame: null, crops: list.map(() => null) };
    c.toBlob(b => { shots.frame = b; }, 'image/jpeg', 0.85);
    list.forEach((h, i) => {
      const pad = 0.12, bx = h.box;
      const x = Math.max(0, bx.originX - bx.width * pad), y = Math.max(0, bx.originY - bx.height * pad);
      const w = Math.min(c.width - x, bx.width * (1 + 2 * pad)), hh = Math.min(c.height - y, bx.height * (1 + 2 * pad));
      const k = Math.min(1, 1400 / Math.max(w, hh)), cc = document.createElement('canvas');
      cc.width = Math.max(1, Math.round(w * k)); cc.height = Math.max(1, Math.round(hh * k));
      cc.getContext('2d').drawImage(c, x, y, w, hh, 0, 0, cc.width, cc.height);
      cc.toBlob(b => { shots.crops[i] = b; }, 'image/jpeg', 0.88);
    });
    return shots;
  }
  function foundText() {
    const parts = Object.entries(room.best).map(([l, b]) => b.count > 1 ? `${b.count} × ${ROOM_THINGS[l][0]}` : ROOM_THINGS[l][0]);
    return parts.length ? 'Found: ' + parts.join(', ') : '';
  }
  function roomStop() {
    clearTimeout(roomTimer);
    if (roomStream) roomStream.getTracks().forEach(t => t.stop());
    torchFor(null);
    roomStream = null;
    $('roomScanner').classList.add('hidden');
  }
  async function roomFinish() {
    roomStop();
    await new Promise(r => setTimeout(r, 250)); // let the last photos finish encoding
    const rows = [];
    for (const [label, b] of Object.entries(room.best)) b.shots.crops.forEach((crop, i) => { if (crop) rows.push({ label, crop, frame: b.shots.frame, n: b.count > 1 ? i + 1 : 0 }); });
    room.rows = rows;
    if (!rows.length) { sheet(`<h2>Nothing recognised</h2><p>The phone didn't recognise anything it can record in <b>${esc(room.place)}</b>. It knows everyday things such as TVs, laptops, sofas, chairs, fridges and bikes. Try again in better light, or add items yourself.</p><button class="btn primary" data-act="roomAgain">Scan again</button><button class="btn" data-act="closeSheet">Close</button>`); return; }
    sheet(`<h2>Found in ${esc(room.place)}</h2>
      <p class="muted small">Untick anything that's wrong or already in OpenSafe, and rename as you like. Each one is saved as a new item with its photo, ready to export. If there are more of something than shown, add them yourself or scan again.</p>
      <div class="roomrows">${rows.map((r, i) => `<label class="roomrow"><input type="checkbox" data-room-i="${i}" checked><img src="${blobUrl(r.crop)}" alt=""><span class="t"><input type="text" data-room-name="${i}" value="${esc(ROOM_THINGS[r.label][0])}" maxlength="200" aria-label="Name"><span class="m">${esc(ROOM_THINGS[r.label][1])}</span></span></label>`).join('')}</div>
      <button class="btn primary" data-act="roomSave">Save ${rows.length} item${rows.length === 1 ? '' : 's'}</button>
      <button class="btn" data-act="roomAgain">Scan again</button>
      <button class="btn" data-act="closeSheet">Discard</button>`);
    const upd = () => { const n = document.querySelectorAll('[data-room-i]:checked').length; const b = document.querySelector('[data-act=roomSave]'); b.textContent = `Save ${n} item${n === 1 ? '' : 's'}`; b.disabled = !n; };
    document.querySelectorAll('[data-room-i]').forEach(c => { c.onchange = upd; });
  }
  async function roomSave() {
    const now = new Date().toISOString(), day = todayLocal(), slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    let saved = 0;
    for (const c of document.querySelectorAll('[data-room-i]:checked')) {
      const i = Number(c.dataset.roomI), r = room.rows[i];
      const name = (document.querySelector(`[data-room-name="${i}"]`).value || '').trim() || ROOM_THINGS[r.label][0];
      const item = { id: uid(), createdAt: now, updatedAt: now, exportedAt: null, receipts: [], photos: [] };
      for (const k of FIELDS) item[k] = '';
      Object.assign(item, { name, category: ROOM_THINGS[r.label][1], location: room.place, tags: 'room scan' });
      item.photos.push({ id: uid(), name: `${slug(name) || 'item'}.jpg`, type: 'image/jpeg', blob: r.crop, takenAt: day });
      if (r.frame) item.photos.push({ id: uid(), name: `${slug(name) || 'item'}-in-room.jpg`, type: 'image/jpeg', blob: r.frame, takenAt: day });
      await putItem(item); saved++;
    }
    closeSheet(); room = null;
    toast(`✓ ${saved} item${saved === 1 ? '' : 's'} saved. Add brands, prices and serial numbers when you can.`, 4500);
    showHome();
  }

  // ---------- scan a document: photograph each page; it's straightened and cleaned up on the phone ----------
  // The pages go to the PC in the next export, where they become one PDF in Documents and their words are read.
  const DOC_TYPES = ['Letter', 'Bill', 'Bank statement', 'Benefits & pension', 'Medical', 'Legal', 'Tax', 'Insurance', 'Vehicle', 'Home', 'Work', 'Identity', 'Certificate', 'Other'];
  const docTx = async (mode, fn) => { const d = await db(); return new Promise((resolve, reject) => { const t = d.transaction('docs', mode); let out; Promise.resolve(fn(t.objectStore('docs'))).then(v => { out = v; }); t.oncomplete = () => resolve(out); t.onerror = () => reject(t.error); t.onabort = () => reject(t.error || new Error('Storage error')); }); };
  const allDocs = () => docTx('readonly', s => req(s.getAll()));
  const putDoc = (d) => docTx('readwrite', s => req(s.put(d)));
  const delDoc = (id) => docTx('readwrite', s => req(s.delete(id)));
  let docs = [];
  let dscan = null; // { doc, stream, timer }  scanning in progress
  let adj = null;   // { canvas (full picture), corners [{x,y}x4], mode, rotate }  adjusting one page

  // --- finding the page: the biggest bright area (paper) in a small copy of the picture ---
  function findPage(src) {
    const sw = src.videoWidth || src.width, sh = src.videoHeight || src.height;
    const W = 240, k = W / Math.max(sw, sh);
    const w = Math.max(8, Math.round(sw * k)), h = Math.max(8, Math.round(sh * k));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data, n = w * h, lum = new Uint8Array(n), hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) { const v = (px[i * 4] * 77 + px[i * 4 + 1] * 150 + px[i * 4 + 2] * 29) >> 8; lum[i] = v; hist[v]++; }
    // Otsu threshold between paper and background
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, th = 128;
    for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; th = t; } }
    const lab = new Int32Array(n).fill(-1); let bestLab = -1, bestSize = 0; const stack = new Int32Array(n);
    for (let i = 0, l = 0; i < n; i++) {
      if (lab[i] !== -1 || lum[i] <= th) continue;
      let sp = 0, size = 0; stack[sp++] = i; lab[i] = l;
      while (sp) { const j = stack[--sp]; size++; const x = j % w, y = (j / w) | 0;
        if (x > 0 && lab[j - 1] === -1 && lum[j - 1] > th) { lab[j - 1] = l; stack[sp++] = j - 1; }
        if (x < w - 1 && lab[j + 1] === -1 && lum[j + 1] > th) { lab[j + 1] = l; stack[sp++] = j + 1; }
        if (y > 0 && lab[j - w] === -1 && lum[j - w] > th) { lab[j - w] = l; stack[sp++] = j - w; }
        if (y < h - 1 && lab[j + w] === -1 && lum[j + w] > th) { lab[j + w] = l; stack[sp++] = j + w; } }
      if (size > bestSize) { bestSize = size; bestLab = l; }
      l++;
    }
    if (bestLab < 0 || bestSize < n * 0.12) return null;
    let tl = [0, 0, Infinity], tr = [0, 0, -Infinity], br = [0, 0, -Infinity], bl = [0, 0, Infinity];
    for (let i = 0; i < n; i++) { if (lab[i] !== bestLab) continue; const x = i % w, y = (i / w) | 0;
      if (x + y < tl[2]) tl = [x, y, x + y]; if (x + y > br[2]) br = [x, y, x + y]; if (x - y > tr[2]) tr = [x, y, x - y]; if (x - y < bl[2]) bl = [x, y, x - y]; }
    const q = [tl, tr, br, bl].map(p => ({ x: (p[0] + 0.5) / k, y: (p[1] + 0.5) / k }));
    const area = Math.abs(q.reduce((s, p, i) => { const r = q[(i + 1) % 4]; return s + p.x * r.y - r.x * p.y; }, 0) / 2);
    if (area < sw * sh * 0.12) return null;
    if (bestSize / (area * k * k) < 0.75) return null; // not a clean four-sided shape
    // a page that fills the whole picture means the background was bright too: don't trust it
    if (area > sw * sh * 0.97) return null;
    return q;
  }
  const defaultCorners = (w, h) => { const m = 0.06; return [{ x: w * m, y: h * m }, { x: w * (1 - m), y: h * m }, { x: w * (1 - m), y: h * (1 - m) }, { x: w * m, y: h * (1 - m) }]; };

  // --- straighten: map the four corners to a flat rectangle (perspective correction) ---
  function homography(src, dst) { // 3x3 mapping dst -> src, from 4 point pairs
    const A = [], b = [];
    for (let i = 0; i < 4; i++) { const { x, y } = dst[i], u = src[i].x, v = src[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v); }
    for (let c = 0; c < 8; c++) { // Gaussian elimination
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [b[c], b[p]] = [b[p], b[c]];
      for (let r = 0; r < 8; r++) { if (r === c) continue; const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; b[r] -= f * b[c]; }
    }
    return b.map((v, i) => v / A[i][i]);
  }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function straighten(srcCanvas, q, mode) {
    const wq = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, hq = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
    const k = Math.min(1.25, 2200 / Math.max(wq, hq));
    const W = Math.max(50, Math.round(wq * k)), H = Math.max(50, Math.round(hq * k));
    const m = homography(q, [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }]);
    const sw = srcCanvas.width, sh = srcCanvas.height;
    const sd = srcCanvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sw, sh).data;
    const out = document.createElement('canvas'); out.width = W; out.height = H;
    const og = out.getContext('2d'), od = og.createImageData(W, H), o = od.data;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const z = m[6] * x + m[7] * y + 1, u = (m[0] * x + m[1] * y + m[2]) / z, v = (m[3] * x + m[4] * y + m[5]) / z;
      const x0 = Math.max(0, Math.min(sw - 2, u | 0)), y0 = Math.max(0, Math.min(sh - 2, v | 0)), fx = Math.min(1, Math.max(0, u - x0)), fy = Math.min(1, Math.max(0, v - y0));
      const i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4, oi = (y * W + x) * 4;
      for (let ch = 0; ch < 3; ch++) o[oi + ch] = (sd[i00 + ch] * (1 - fx) + sd[i10 + ch] * fx) * (1 - fy) + (sd[i01 + ch] * (1 - fx) + sd[i11 + ch] * fx) * fy;
      o[oi + 3] = 255;
    }
    cleanUp(o, W, H, mode);
    og.putImageData(od, 0, 0);
    return out;
  }
  // Even out the light (shadows, a dim corner) by dividing by the paper's brightness around each point.
  function cleanUp(o, W, H, mode) {
    const B = 32, gw = Math.ceil(W / B), gh = Math.ceil(H / B), bg = new Float32Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
      const hist = new Uint32Array(64); let cnt = 0;
      for (let y = gy * B; y < Math.min(H, gy * B + B); y += 2) for (let x = gx * B; x < Math.min(W, gx * B + B); x += 2) { const i = (y * W + x) * 4; hist[((o[i] + o[i + 1] + o[i + 2]) / 3) >> 2]++; cnt++; }
      let acc = 0, t = 63; for (; t > 0; t--) { acc += hist[t]; if (acc >= cnt * 0.1) break; } // the brightest 10% is paper
      bg[gy * gw + gx] = Math.max(40, t * 4 + 2);
    }
    const bgAt = (x, y) => { const fx = Math.min(gw - 1, Math.max(0, x / B - 0.5)), fy = Math.min(gh - 1, Math.max(0, y / B - 0.5)); const x0 = fx | 0, y0 = fy | 0, x1 = Math.min(gw - 1, x0 + 1), y1 = Math.min(gh - 1, y0 + 1), ax = fx - x0, ay = fy - y0;
      return (bg[y0 * gw + x0] * (1 - ax) + bg[y0 * gw + x1] * ax) * (1 - ay) + (bg[y1 * gw + x0] * (1 - ax) + bg[y1 * gw + x1] * ax) * ay; };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, b = bgAt(x, y);
      if (mode === 'colour') { for (let ch = 0; ch < 3; ch++) o[i + ch] = Math.min(255, o[i + ch] * 245 / b); }
      else { let v = ((o[i] * 77 + o[i + 1] * 150 + o[i + 2] * 29) >> 8) * 255 / b; v = v >= 235 ? 255 : Math.max(0, (v - 40) * 255 / 195); o[i] = o[i + 1] = o[i + 2] = v; }
    }
  }

  // --- screens ---
  async function docNew() {
    dscan = { doc: { id: uid(), createdAt: new Date().toISOString(), exportedAt: null, title: '', docType: 'Letter', from: '', docDate: '', ref: '', actBy: '', notes: '', pages: [] } };
    await docCamera();
  }
  async function docCamera() {
    try {
      dscan.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 3840 }, height: { ideal: 2160 } }, audio: false });
    } catch (ex) { toast('The camera isn\'t available. You can choose photos instead.', 4500); docDetails(); return; }
    const v = $('docVideo'); v.srcObject = dscan.stream; await v.play(); torchFor(dscan.stream);
    $('docScanner').classList.remove('hidden');
    docCount();
    const cv = $('docOutline'), g = cv.getContext('2d');
    const loop = () => {
      if (!dscan || !dscan.stream) return;
      try {
        if (v.videoWidth) {
          const W = cv.clientWidth, H = cv.clientHeight, dpr = window.devicePixelRatio || 1;
          if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
          g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
          const q = findPage(v);
          if (q) { const s = Math.max(W / v.videoWidth, H / v.videoHeight), ox = (W - v.videoWidth * s) / 2, oy = (H - v.videoHeight * s) / 2;
            g.beginPath(); q.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, ox + p.x * s, oy + p.y * s)); g.closePath();
            g.fillStyle = 'rgba(61,219,184,.18)'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#3ddbb8'; g.stroke(); }
          $('docHint').textContent = q ? 'Page found. Hold still and tap the button.' : 'Fit the whole page in view, ideally on a darker surface.';
        }
      } catch (_) { /* keep going */ }
      dscan.timer = setTimeout(loop, 350);
    };
    loop();
  }
  function docCount() { const n = dscan ? dscan.doc.pages.length : 0; $('docDoneBtn').textContent = n ? `Done (${n} page${n === 1 ? '' : 's'})` : 'Done'; }
  function docStopCamera() { if (!dscan) return; clearTimeout(dscan.timer); if (dscan.stream) dscan.stream.getTracks().forEach(t => t.stop()); dscan.stream = null; torchFor(null); $('docScanner').classList.add('hidden'); }
  function docShoot() {
    const v = $('docVideo'); if (!v.videoWidth) return;
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    docStopCamera();
    docAdjust(c, true);
  }
  // Pick the corners, colour or black and white, and rotation.
  function docAdjust(canvas, fromCamera) {
    const q = findPage(canvas);
    adj = { canvas, corners: q || defaultCorners(canvas.width, canvas.height), found: !!q, mode: adj ? adj.mode : 'clean', rotate: 0, fromCamera };
    $('docAdjust').classList.remove('hidden');
    $('docAdjMsg').textContent = q ? 'Drag the corners if they\'re not quite on the page.' : 'Couldn\'t find the page edges. Drag the corners to the page\'s corners.';
    docAdjMode();
    requestAnimationFrame(docDrawAdjust);
  }
  function docAdjMode() { for (const b of document.querySelectorAll('[data-act=docMode]')) b.classList.toggle('on', b.dataset.mode === adj.mode); }
  function adjGeom() {
    const box = $('docAdjBox'), cw = box.clientWidth, ch = box.clientHeight, c = adj.canvas;
    const s = Math.min(cw / c.width, ch / c.height); return { s, ox: (cw - c.width * s) / 2, oy: (ch - c.height * s) / 2, cw, ch };
  }
  function docDrawAdjust() {
    if (!adj) return;
    const cv = $('docAdjCanvas'), { s, ox, oy, cw, ch } = adjGeom(), dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
    g.drawImage(adj.canvas, ox, oy, adj.canvas.width * s, adj.canvas.height * s);
    const pts = adj.corners.map(p => ({ x: ox + p.x * s, y: oy + p.y * s }));
    g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo : g.moveTo).call(g, p.x, p.y)); g.closePath();
    g.fillStyle = 'rgba(61,219,184,.15)'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#3ddbb8'; g.stroke();
    pts.forEach((p, i) => { const h = $('docH' + i); h.style.left = p.x + 'px'; h.style.top = p.y + 'px'; });
  }
  function wireAdjustHandles() {
    for (let i = 0; i < 4; i++) {
      const h = $('docH' + i);
      h.onpointerdown = (e) => {
        e.preventDefault(); h.setPointerCapture(e.pointerId);
        const move = (ev) => { const { s, ox, oy } = adjGeom(), r = $('docAdjBox').getBoundingClientRect();
          adj.corners[i] = { x: Math.max(0, Math.min(adj.canvas.width, (ev.clientX - r.left - ox) / s)), y: Math.max(0, Math.min(adj.canvas.height, (ev.clientY - r.top - oy) / s)) }; docDrawAdjust(); };
        h.onpointermove = move;
        h.onpointerup = h.onpointercancel = () => { h.onpointermove = null; };
      };
    }
  }
  function rotateCanvas(c) { const r = document.createElement('canvas'); r.width = c.height; r.height = c.width; const g = r.getContext('2d'); g.translate(r.width, 0); g.rotate(Math.PI / 2); g.drawImage(c, 0, 0); return r; }
  async function docUsePage() {
    const btn = document.querySelector('[data-act=docUse]'); btn.disabled = true; btn.textContent = 'Working…';
    await new Promise(r => setTimeout(r, 30));
    try {
      let out = straighten(adj.canvas, adj.corners, adj.mode);
      for (let i = 0; i < adj.rotate; i++) out = rotateCanvas(out);
      const blob = await new Promise(r => out.toBlob(r, 'image/jpeg', adj.mode === 'colour' ? 0.85 : 0.8));
      dscan.doc.pages.push({ id: uid(), blob, w: out.width, h: out.height });
    } catch (ex) { toast('Couldn\'t process that page: ' + (ex.message || ex), 5000); }
    btn.disabled = false; btn.textContent = 'Use this page';
    const fromCamera = adj.fromCamera;
    $('docAdjust').classList.add('hidden'); adj = { mode: adj.mode };
    if (fromCamera) await docCamera(); else docDetails();
  }
  // Pages so far, and the letter's details.
  function docDetails() {
    const d = dscan.doc;
    sheet(`<h2>📄 ${d.pages.length ? `${d.pages.length} page${d.pages.length === 1 ? '' : 's'}` : 'Scan a document'}</h2>
      <div class="docpages">${d.pages.map((p, i) => `<div class="docpage"><img src="${blobUrl(p.blob)}" alt="Page ${i + 1}"><span class="pn">${i + 1}</span><button type="button" class="x" data-act="docDelPage" data-i="${i}" aria-label="Remove page ${i + 1}">✕</button></div>`).join('')}</div>
      <div class="row2"><button class="btn" data-act="docMore">📷 Add a page</button><label class="btn">🖼 Choose photos<input type="file" accept="image/*" multiple id="docPick" hidden></label></div>
      <form id="docForm">
        <label>Title<input name="title" maxlength="200" placeholder="e.g. Pension award letter" value="${esc(d.title)}"></label>
        <label>Type<select name="docType">${DOC_TYPES.map(t => `<option${t === d.docType ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label>From<input name="from" maxlength="200" placeholder="e.g. Veterans UK, HMRC, the council" value="${esc(d.from)}"></label>
        <div class="row2"><label>Date on it<input type="date" name="docDate" value="${esc(d.docDate)}"></label><label>Reply or act by<input type="date" name="actBy" value="${esc(d.actBy)}"></label></div>
        <label>Reference<input name="ref" maxlength="120" placeholder="Account, case or claim number" value="${esc(d.ref)}"></label>
        <label>Notes<textarea name="notes" rows="2" maxlength="5000">${esc(d.notes)}</textarea></label>
        <button class="btn primary" type="submit" ${d.pages.length ? '' : 'disabled'}>Save document</button></form>
      <p class="muted small">Saved on this phone until you export. On the PC it becomes one PDF in <b>Documents</b>, and its words are read so you can search them.</p>
      <button class="btn" data-act="docCancel">${d.pages.length ? 'Discard' : 'Cancel'}</button>`);
    const f = $('docForm');
    const keepFields = () => { for (const k of ['title', 'docType', 'from', 'docDate', 'actBy', 'ref', 'notes']) d[k] = f.elements[k].value.trim(); };
    f.oninput = keepFields;
    f.onsubmit = async (e) => {
      e.preventDefault(); keepFields();
      if (!d.pages.length) return;
      if (!d.title) d.title = `${d.docType}${d.from ? ' from ' + d.from : ''} (scanned ${ukDate(todayLocal())})`;
      d.updatedAt = new Date().toISOString();
      try { await putDoc(d); } catch (ex) { toast('Couldn\'t save: ' + (ex.message || ex), 6000); return; }
      dscan = null; closeSheet();
      toast(`✓ Saved: ${d.title}. It goes to the PC in your next export.`, 4500);
      renderList();
    };
    $('docPick').onchange = async (e) => {
      keepFields();
      const files = [...e.target.files].slice(0, 30); if (!files.length) return;
      dscan.queue = files;
      docNextPicked();
    };
  }
  async function docNextPicked() {
    const f = dscan.queue && dscan.queue.shift();
    if (!f) { docDetails(); return; }
    try {
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const k = Math.min(1, 4000 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      closeSheet(); docAdjust(c, false);
    } catch (ex) { toast(`${f.name}: couldn't open that picture`, 4000); docNextPicked(); }
  }
  async function docOpen(id) {
    const d = docs.find(x => x.id === id); if (!d) return;
    if (d.files && d.files.length) { // shared from another app: kept as they are
      dscan = { doc: d, editing: true };
      sheet(`<h2>📎 ${esc(d.title)}</h2><ul class="stocklist">${d.files.map(f => `<li>${esc(f.name)}<small>${esc(sizeText(f.blob.size))}</small></li>`).join('')}</ul>
        <p class="muted small">${d.exportedAt ? `Exported to the PC on ${ukDate(d.exportedAt.slice(0, 10))}. You can delete the phone's copy to free up space.` : `Goes to ${d.kind === 'data' ? 'Data' : 'Documents'} on the PC with your next export.`}</p>
        <button class="btn danger" data-act="docDelete">Delete from this phone</button><button class="btn" data-act="closeSheet">Close</button>`);
      return;
    }
    dscan = { doc: Object.assign({}, d, { pages: d.pages.slice() }), editing: true };
    if (d.exportedAt) {
      sheet(`<h2>📄 ${esc(d.title)}</h2><div class="docpages">${d.pages.map((p, i) => `<div class="docpage"><img src="${blobUrl(p.blob)}" alt="Page ${i + 1}"><span class="pn">${i + 1}</span></div>`).join('')}</div>
        <p class="muted">${esc([d.docType, d.from, d.docDate && ukDate(d.docDate), d.ref && 'Ref ' + d.ref].filter(Boolean).join(' · '))}</p>
        <p class="muted small">Already exported to the PC on ${ukDate(d.exportedAt.slice(0, 10))}. Change its details in OpenSafe on the PC. You can delete the phone's copy to free up space.</p>
        <button class="btn danger" data-act="docDelete">Delete from this phone</button><button class="btn" data-act="closeSheet">Close</button>`);
      return;
    }
    docDetails();
    $('sheetBody').insertAdjacentHTML('beforeend', '<button class="btn danger" data-act="docDelete">Delete this document</button>');
  }


  // ---------- reading receipts and labels on the phone (Tesseract OCR, offline after a one-time download) ----------
  // The reader (tesseract.js, Apache-2.0) and its English data are served from this app's site (ocr/) and kept
  // by the service worker, so after the first time it works with no internet. The picture never leaves the phone.
  let ocrP = null;
  function loadScript(src) { return new Promise((res, rej) => { const el = document.createElement('script'); el.src = src; el.onload = res; el.onerror = () => rej(new Error('download')); document.head.appendChild(el); }); }
  function getOcr(show) {
    if (!ocrP) ocrP = (async () => {
      if (!window.Tesseract) await loadScript('ocr/tesseract.min.js');
      const base = new URL('ocr/', location.href).href;
      return Tesseract.createWorker('eng', 1, {
        workerPath: base + 'worker.min.js', corePath: base, langPath: base, workerBlobURL: false, gzip: true, cacheMethod: 'none',
        logger: (m) => { if (m && /loading|initiali/.test(m.status || '')) show('Getting the reader ready…'); else if (m && m.status === 'recognizing text') show(`Reading… ${Math.round((m.progress || 0) * 100)}%`); }
      });
    })().catch((e) => { ocrP = null; throw e; });
    return ocrP;
  }
  async function ocrText(blob, show) {
    let w;
    try { w = await getOcr(show); }
    catch (ex) { throw new Error(navigator.onLine === false || /download|fetch|network|Failed/i.test(String(ex && ex.message)) ? 'The first time, the reader needs the internet to download (about 7 MB). After that it works offline.' : 'The reader couldn\'t start on this phone: ' + (ex.message || ex)); }
    show('Reading…');
    const { data } = await w.recognize(blob);
    return data.text || '';
  }
  // The same rules as the PC's receipt reader (src/ocr.js)
  const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
  function amountsIn(line) { const out = [], re = /(?:£|GBP\s?)?\s?(\d{1,3}(?:,\d{3})+|\d{1,6})[.,](\d{2})(?!\d)/g; let m; while ((m = re.exec(line))) out.push(Number(m[1].replace(/,/g, '') + '.' + m[2])); return out; }
  function isoDate(y, m, d) { if (y < 100) y += 2000; if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return ''; const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCMonth() !== m - 1 ? '' : dt.toISOString().slice(0, 10); }
  function findDate(text) {
    const t = text.replace(/[Oo](?=\d)|(?<=\d)[Oo]/g, '0');
    let m = t.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
    if (m) { const v = isoDate(+m[1], +m[2], +m[3]); if (v) return v; }
    const re = /\b(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})\b/g;
    while ((m = re.exec(t))) { const v = isoDate(+m[3], +m[2], +m[1]); if (v) return v; }
    m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?[\s-]+(jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*[\s,-]+(\d{2,4})\b/i);
    if (m) { const v = isoDate(+m[3], MONTHS[m[2].toLowerCase()], +m[1]); if (v) return v; }
    return '';
  }
  function parseReceipt(text) {
    const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    let total = null;
    for (const l of lines.filter(l => /\b(grand\s*)?total\b|amount\s+due|balance\s+due|to\s+pay/i.test(l) && !/sub\s*-?\s*total|saving|discount|vat|tax|items?\b/i.test(l))) { const a = amountsIn(l); if (a.length) { total = a[a.length - 1]; break; } }
    if (total === null) { const all = lines.flatMap(amountsIn).filter(n => n > 0 && n < 1e6); total = all.length ? Math.max(...all) : null; }
    let shop = '';
    for (const l of lines.slice(0, 6)) {
      if ((l.match(/[A-Za-z]/g) || []).length < 3 || /receipt|invoice|vat\s*(no|reg)|tel|www\.|https?:|^\d/i.test(l)) continue;
      const clean = l.replace(/[^\w&'.\- ]/g, '').trim(); if (!clean) continue;
      shop = clean === clean.toUpperCase() ? clean.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : clean; break;
    }
    return { shop, date: findDate(String(text || '')), total };
  }
  function parseLabel(text) {
    const t = String(text || '').replace(/[|]/g, 'I');
    const pick = (re) => { for (const m of t.matchAll(re)) { const v = m[1].replace(/[.,;:]+$/, ''); if (/\d/.test(v) && v.length >= 4 && !/^(NO|NUMBER)$/i.test(v)) return v.toUpperCase(); } return ''; };
    return { serial: pick(/(?:S\s*\/\s*N|\bSN|SER(?:IAL)?\.?\s*(?:NO\.?|NUMBER|#)?)\s*[.:#]?\s*([A-Z0-9][A-Z0-9\-\/]{3,29})/gi), model: pick(/(?:M\s*\/\s*N|MODEL(?:\s*(?:NO\.?|NUMBER|#))?|\bMOD\.|TYPE)\s*[.:#]?\s*([A-Z0-9][A-Z0-9\-\/.]{2,29})/gi) };
  }
  // In the item form: fill the empty boxes only, and say what was filled
  async function readReceiptIntoForm() {
    const r = editing.receipts.slice().reverse().find(x => /^image\//.test(x.type)); if (!r) return;
    const msg = $('receiptMsg'), btn = $('readReceiptBtn'), show = (t) => { msg.textContent = t; msg.classList.remove('hidden'); };
    btn.disabled = true;
    try {
      const p = parseReceipt(await ocrText(r.blob, show)), f = $('form'), done = [];
      if (p.shop && !f.elements.supplier.value) { f.elements.supplier.value = p.shop; done.push('shop'); }
      if (p.date && !f.elements.purchaseDate.value) { f.elements.purchaseDate.value = p.date; done.push('date'); }
      if (p.total !== null && !f.elements.purchasePrice.value) { f.elements.purchasePrice.value = p.total.toFixed(2); done.push('price'); }
      show(done.length ? `Filled in the ${done.join(', ').replace(/, ([^,]*)$/, ' and $1')}. Check them: reading can make mistakes.` : (p.shop || p.date || p.total !== null) ? `Read: ${[p.shop, p.date && ukDate(p.date), p.total !== null && gbp(p.total)].filter(Boolean).join(', ')}. The boxes already had something in, so nothing was changed.` : 'Couldn\'t find a shop, date or total. Try a sharper, flatter photo in good light.');
    } catch (ex) { show(ex.message || String(ex)); }
    btn.disabled = false;
  }
  async function readLabelIntoForm() {
    const p = editing.photos[editing.photos.length - 1]; if (!p) return;
    const msg = $('labelMsg'), btn = $('readLabelBtn'), show = (t) => { msg.textContent = t; msg.classList.remove('hidden'); };
    btn.disabled = true;
    try {
      const r = parseLabel(await ocrText(p.blob, show)), f = $('form'), done = [];
      if (r.serial && !f.elements.serial.value) { f.elements.serial.value = r.serial; done.push(`serial number ${r.serial}`); }
      if (r.model && !f.elements.model.value) { f.elements.model.value = r.model; done.push(`model ${r.model}`); }
      show(done.length ? `Filled in the ${done.join(' and ')}. Check against the label.` : (r.serial || r.model) ? `Read ${[r.serial && 'serial ' + r.serial, r.model && 'model ' + r.model].filter(Boolean).join(' and ')}, but those boxes already have something in.` : 'Couldn\'t find a serial or model number. Photograph just the label, close up and straight on.');
    } catch (ex) { show(ex.message || String(ex)); }
    btn.disabled = false;
  }

  // ---------- vehicle and boat boxes in the item form ----------
  function showDetBoxes() { const k = $('detKind').value; $('detVehicle').classList.toggle('hidden', k !== 'vehicle'); $('detBoat').classList.toggle('hidden', k !== 'boat'); }
  $('detKind').onchange = showDetBoxes;
  $('form').elements.category.addEventListener('change', (e) => {
    const k = $('detKind');
    if (k.value) return;
    if (/^vehicles?$|car|van|motorbike|motorcycle/i.test(e.target.value)) { k.value = 'vehicle'; showDetBoxes(); }
    else if (/marine|boat/i.test(e.target.value)) { k.value = 'boat'; showDetBoxes(); }
  });
  // The same category, place, shop, date, condition and tags as the last item saved on this phone
  function copyLastItem() {
    const last = items.find(x => x.id === $('copyLast').dataset.id); if (!last) return;
    const f = $('form'), done = [];
    for (const [k, label] of [['category', 'category'], ['location', 'place'], ['brand', 'brand'], ['supplier', 'shop'], ['purchaseDate', 'date bought'], ['condition', 'condition'], ['tags', 'tags']]) {
      if (last[k] && !f.elements[k].value) { f.elements[k].value = last[k]; done.push(label); }
    }
    toast(done.length ? `Copied the ${done.join(', ').replace(/, ([^,]*)$/, ' and $1')} from "${last.name}"` : 'Nothing to copy: those boxes are already filled in', 3500);
    f.elements.name.focus();
  }

  // ---------- projects (made on the PC): tick steps, add steps and spending; they go back with the next Send ----------
  const pgbp = (p) => '£' + ((p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const projAll = async () => (await kvGet('projChanges').catch(() => null)) || [];
  const projPending = async () => (await projAll()).filter(x => !x.exportedAt);
  /** A project as the PC sent it, with this phone's changes on top. */
  async function projNow(p) {
    // only changes made since the PC wrote this file (older ones are in it already)
    const since = (inv && inv.exportedAt) || '', ch = (await projAll()).filter(x => x.projectId === p.id && x.at > since);
    const tasks = p.tasks.map(t => Object.assign({}, t));
    for (const x of ch) if (x.kind === 'step' && !tasks.some(t => t.id === x.id)) tasks.push({ id: x.id, text: x.text, due: x.due || '', cost: 0, who: '', done: false, part: '', mine: true });
    for (const x of ch) if (x.kind === 'tick') { const t = tasks.find(k => k.id === x.taskId); if (t) t.done = !!x.done; }
    const extra = ch.filter(x => x.kind === 'spend');
    // ticking a step with a cost counts it as spent, as on the PC (only for ticks not yet sent)
    const tickSpend = ch.filter(x => x.kind === 'tick').reduce((a, x) => { const t = p.tasks.find(k => k.id === x.taskId); return a + (t && t.cost && t.done !== !!x.done ? (x.done ? t.cost : -t.cost) : 0); }, 0);
    return { tasks, spent: p.spent + extra.reduce((a, x) => a + x.amount, 0) + tickSpend, extra };
  }
  function showProjects() {
    const ps = ((inv && inv.projects) || []).slice().sort((a, b) => (a.status === 'Done') - (b.status === 'Done') || a.name.localeCompare(b.name));
    sheet(`<h2>🚩 Projects</h2>${ps.length ? `<ul class="stocklist">${ps.map(p => `<li data-act="project" data-id="${p.id}">${esc(p.name)}<small>${esc([p.kind, p.status !== 'Active' ? p.status : '', `${p.tasks.filter(t => t.done).length} of ${p.tasks.length} steps`, p.budget ? `${pgbp(p.spent)} of ${pgbp(p.budget)}` : ''].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul>` : '<p class="muted">No projects on the PC yet.</p>'}
      <p class="muted small">Made on the PC (Home → Projects). Tick steps, and add steps and spending here; they go to the PC with your next Send.</p>
      <button class="btn" data-act="closeSheet">Close</button>`);
  }
  async function showProject(id) {
    const p = ((inv && inv.projects) || []).find(x => x.id === id); if (!p) return;
    const n = await projNow(p), today = todayLocal();
    const tasks = n.tasks.slice().sort((a, b) => (a.done - b.done) || (a.due || '9999').localeCompare(b.due || '9999'));
    const done = tasks.filter(t => t.done).length;
    sheet(`<h2>🚩 ${esc(p.name)}</h2>${p.aim ? `<p>${esc(p.aim)}</p>` : ''}
      <p class="muted">${done} of ${tasks.length} steps done${p.budget ? ` · ${pgbp(n.spent)} of ${pgbp(p.budget)} spent · ${pgbp(p.budget - n.spent)} left` : n.spent ? ` · ${pgbp(n.spent)} spent` : ''}</p>
      <h3>Steps</h3>${tasks.length ? `<ul class="stocklist">${tasks.map(t => `<li data-act="projTick" data-id="${p.id}" data-task="${t.id}" class="${t.done ? 'ticked' : ''}"><span class="box">${t.done ? '☑' : '☐'}</span> ${esc(t.text)}<small>${esc([t.part, t.due ? (t.due < today && !t.done ? 'Overdue: ' : 'By ') + ukDate(t.due) : '', t.cost ? 'about ' + pgbp(t.cost) : '', t.who, t.mine ? 'added on this phone' : ''].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul>` : '<p class="muted">No steps yet.</p>'}
      <form id="projStepForm" autocomplete="off"><label>Add a step<input name="text" maxlength="300" placeholder="e.g. Buy antifoul"></label><label>By (optional)<input name="due" type="date"></label><button class="btn" type="submit">Add the step</button></form>
      <form id="projSpendForm" autocomplete="off"><h3>Spending</h3>${n.extra.length ? `<ul class="stocklist">${n.extra.map(x => `<li>${esc(x.text || 'Spending')}<small>${ukDate(x.date)} · ${pgbp(x.amount)} · ${x.exportedAt ? 'sent to the PC' : 'not sent yet'}</small></li>`).join('')}</ul>` : ''}
        <label>What<input name="text" maxlength="200" placeholder="e.g. Sandpaper"></label><label>How much (£)<input name="amount" inputmode="decimal" placeholder="0.00"></label><label>Date<input name="date" type="date" value="${today}"></label><button class="btn" type="submit">Add spending</button></form>
      ${p.outline && p.outline.includes('\n') ? `<h3>Mind map</h3><pre class="outline">${esc(p.outline)}</pre>` : ''}
      ${(p.choices || []).length ? `<h3>Choices</h3><ul class="stocklist">${p.choices.map(c => `<li>${esc(c.q || 'A choice')}<small>${c.picked ? 'Chosen: ' + esc(c.picked) : c.options.map(o => `${esc(o.name)} ${o.score > 0 ? '+' : ''}${o.score}`).join(' · ')}</small></li>`).join('')}</ul>` : ''}
      <button class="btn" data-act="projects">Back</button>`);
    const addChange = async (x) => { const all = await projAll(); all.push(Object.assign({ id: uid(), projectId: p.id, at: new Date().toISOString(), exportedAt: null }, x)); await kvSet('projChanges', all); await renderList(); showProject(p.id); };
    $('projStepForm').onsubmit = async (e) => { e.preventDefault(); const f = e.target, text = f.elements.text.value.trim(); if (!text) { f.elements.text.focus(); return; } await addChange({ kind: 'step', text: text.slice(0, 300), due: f.elements.due.value || '' }); toast('✓ Step added. Send to PC to add it there.'); };
    $('projSpendForm').onsubmit = async (e) => { e.preventDefault(); const f = e.target, a = Math.round(parseFloat(String(f.elements.amount.value).replace(/[£,\s]/g, '')) * 100); if (!(a > 0)) { toast('Put in how much.'); f.elements.amount.focus(); return; } await addChange({ kind: 'spend', text: f.elements.text.value.trim().slice(0, 200), amount: a, date: f.elements.date.value || todayLocal() }); toast('✓ Added. Send to PC to add it there.'); };
  }
  async function projTick(id, taskId) {
    const p = ((inv && inv.projects) || []).find(x => x.id === id); if (!p) return;
    const n = await projNow(p), t = n.tasks.find(k => k.id === taskId); if (!t) return;
    let all = await projAll();
    all = all.filter(x => !(x.kind === 'tick' && x.taskId === taskId && !x.exportedAt)); // only the latest tick goes
    all.push({ id: uid(), kind: 'tick', projectId: id, taskId, done: !t.done, at: new Date().toISOString(), exportedAt: null });
    await kvSet('projChanges', all); await renderList(); showProject(id);
  }

  // ---------- packing-list ticks go back to the PC ----------
  async function ticksAll() {
    const all = await tripTicks(), out = [];
    for (const [tripId, rows] of Object.entries(all)) for (const [key, t] of Object.entries(rows)) if (t && t.at) out.push({ tripId, key, packed: !!t.packed, back: !!t.back, at: t.at });
    return out;
  }
  async function ticksPending() { const sent = (await kvGet('ticksSentAt')) || ''; return (await ticksAll()).filter(t => t.at > sent); }
  function whatText(nItems, nChanges, nDocs, nSpends, nTicks, alwaysItems, nCalls = 0, nProj = 0, nAppt = 0) {
    const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
    return [(alwaysItems || nItems) && pl(nItems, 'item'), nChanges && pl(nChanges, 'change'), nDocs && pl(nDocs, 'document'), nSpends && pl(nSpends, 'receipt'), nCalls && pl(nCalls, 'call'), nTicks && pl(nTicks, 'packing tick'), nAppt && pl(nAppt, 'appointment change'), nProj && pl(nProj, 'project update')].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
  }

  // ---------- spending receipts for Bills & budget ----------
  let spends = [];
  const spendsAll = async () => (await kvGet('spends').catch(() => null)) || [];
  const SPEND_CATS = ['Groceries', 'Eating out', 'Fuel and transport', 'Car and bike', 'Pets', 'Health', 'Clothes', 'Home', 'Children', 'Gifts', 'Holidays', 'Hobbies', 'Other'];
  let spendNow = null; // the receipt being added or changed
  function spendForm(x) {
    spendNow = x ? Object.assign({}, x, { saved: true }) : { id: uid(), createdAt: new Date().toISOString(), exportedAt: null, date: todayLocal(), amount: '', shop: '', category: '', paidWith: localStorage.getItem('paidWith') || 'card', note: '', pic: null };
    spendRender();
  }
  function spendRender() {
    const y = spendNow, cats = (inv && inv.budgetCats && inv.budgetCats.length) ? inv.budgetCats : SPEND_CATS;
    const pic = y.pic && /^image\//.test(y.pic.type) ? `<img class="spendpic" src="${blobUrl(y.pic.blob)}" alt="The receipt">` : y.pic ? `<p class="muted">📄 ${esc(y.pic.name)}</p>` : '';
    if (y.exportedAt) {
      sheet(`<h2>🧾 ${esc(y.shop || 'Receipt')}</h2>${pic}
        <p class="muted">${esc([gbp(y.amount), ukDate(y.date), y.category, y.paidWith === 'cash' ? 'Paid in cash' : 'Paid by card'].filter(Boolean).join(' · '))}</p>
        <p class="muted small">Already sent to the PC. Change it in Bills &amp; budget there. You can delete the phone's copy to free up space.</p>
        <button class="btn danger" data-act="spendDelete">Delete from this phone</button><button class="btn" data-act="closeSheet">Close</button>`);
      return;
    }
    sheet(`<form id="spendForm" autocomplete="off" novalidate><h2>🧾 Spending receipt</h2>
      ${pic}
      <div class="row2"><label class="btn primary">📷 ${y.pic ? 'Retake' : 'Photograph it'}<input type="file" accept="image/*" capture="environment" data-spendpic hidden></label><label class="btn">🖼 Choose<input type="file" accept="image/*,application/pdf" data-spendpic hidden></label></div>
      <div id="spendMsg" class="muted small readmsg hidden"></div>
      <label>Shop<input name="shop" maxlength="120" value="${esc(y.shop)}" placeholder="e.g. Tesco"></label>
      <div class="row2"><label>Amount (£) <span class="req">*</span><input name="amount" inputmode="decimal" value="${esc(y.amount)}" placeholder="0.00"></label><label>Date<input name="date" type="date" value="${esc(y.date)}"></label></div>
      <label>Category<select name="category"><option value="">Choose on the PC</option>${cats.map(c => `<option${c === y.category ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <div class="paidseg" role="group" aria-label="Paid with"><button type="button" class="btn ${y.paidWith !== 'cash' ? 'on' : ''}" data-act="spendPaid" data-v="card">Card</button><button type="button" class="btn ${y.paidWith === 'cash' ? 'on' : ''}" data-act="spendPaid" data-v="cash">Cash</button></div>
      <p class="muted small">${y.paidWith === 'cash' ? 'Cash: it goes into Bills &amp; budget as spending from a "Cash" account.' : 'Card: it\'s matched to the payment when you import your bank statement, and the receipt is kept with it.'}</p>
      <label>Note (optional)<input name="note" maxlength="300" value="${esc(y.note)}" placeholder="What it was for"></label>
      <div id="spendErr" class="error hidden" role="alert"></div>
      <button class="btn primary" type="submit">Save receipt</button>
      ${y.saved ? '<button class="btn danger" type="button" data-act="spendDelete">Delete</button>' : ''}
      <button class="btn" type="button" data-act="closeSheet">Cancel</button></form>`);
  }
  function spendKeep() { const f = $('spendForm'); if (!f) return; for (const k of ['shop', 'amount', 'date', 'category', 'note']) spendNow[k] = f.elements[k].value.trim(); }
  async function spendPicked(file) {
    spendKeep();
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) spendNow.pic = { name: file.name, type: 'application/pdf', blob: file };
    else { const r = await shrink(file, 2400); spendNow.pic = { name: 'receipt-' + r.name, type: r.type, blob: r.blob }; }
    spendRender();
    if (!/^image\//.test(spendNow.pic.type)) return;
    const me = spendNow, msg = $('spendMsg'), show = (t) => { if (spendNow === me && msg.isConnected) { msg.textContent = t; msg.classList.remove('hidden'); } };
    try {
      const p = parseReceipt(await ocrText(me.pic.blob, show));
      const f = $('spendForm'); if (!f || spendNow !== me) return;
      const done = [];
      if (p.shop && !f.elements.shop.value) { f.elements.shop.value = p.shop; done.push('shop'); }
      if (p.date) { f.elements.date.value = p.date; done.push('date'); }
      if (p.total !== null && !f.elements.amount.value) { f.elements.amount.value = p.total.toFixed(2); done.push('total'); }
      spendKeep();
      show(done.length ? `Read the ${done.join(', ').replace(/, ([^,]*)$/, ' and $1')}. Check them: reading can make mistakes.` : 'Couldn\'t read the shop, date or total. Type them in.');
    } catch (ex) { show(ex.message || String(ex)); }
  }
  async function spendSave() {
    spendKeep();
    const y = Object.assign({}, spendNow), err = (m) => { const e = $('spendErr'); e.textContent = m; e.classList.remove('hidden'); };
    const n = Number(String(y.amount).replace(/[£,\s]/g, ''));
    if (!y.amount || !Number.isFinite(n) || n <= 0) return err('Enter the amount, like 12.50.');
    y.amount = n.toFixed(2);
    if (!y.date) y.date = todayLocal();
    try { localStorage.setItem('paidWith', y.paidWith); } catch (_) {}
    const all = await spendsAll(), i = all.findIndex(z => z.id === y.id);
    y.updatedAt = new Date().toISOString();
    delete y.saved;
    if (i >= 0) all[i] = y; else all.push(y);
    try { await kvSet('spends', all); } catch (ex) { return err('Couldn\'t save on this phone: ' + (ex.message || ex)); }
    delete y.saved; spendNow = null; closeSheet();
    toast(`✓ ${y.shop || 'Receipt'} ${gbp(y.amount)} saved. It goes to the PC with your next Send.`, 4000);
    renderList();
  }

  // ---------- Log a service: choose the vehicle or boat ----------
  async function servicePick() {
    await autoOpen();
    const vehicles = inv ? inv.items.filter(a => (a.details || {}).kind && !GONE.includes(currentState(a.id).status)) : [];
    const mine = items.filter(a => a.details && a.details.kind);
    sheet(`<h2>🔧 Log a service</h2>
      <button class="btn primary" data-act="scanItem"><span data-icon="qr"></span>Scan its label</button>
      ${vehicles.length || mine.length ? `<h3 class="stockh">Or choose</h3><ul class="stocklist">${[...vehicles, ...mine].map(a => `<li data-act="itemAction" data-kind="service" data-id="${a.id}">${esc(a.name)}<small>${esc([(a.details || {}).reg, (a.details || {}).boatName, a.location].filter(Boolean).join(' · '))}</small></li>`).join('')}</ul>`
        : `<p class="muted small">${inv ? 'No vehicles or boats in your inventory copy. On the PC, set an item\'s type to vehicle or boat, then send a new inventory file.' : 'Load your inventory from the PC (Items) to choose from your vehicles and boats, or scan the item\'s label.'}</p>`}
      <p class="muted small">Any item can have a service logged: scan its label, then choose <b>Log a service</b>.</p>
      <button class="btn" data-act="closeSheet">Close</button>`);
  }

  // ---------- Coming up (from the PC's reminders, saved in the inventory file) ----------
  const daysFrom = (iso) => { const t = new Date(), t0 = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()); return Math.round((Date.parse(iso + 'T00:00:00Z') - t0) / 86400000); };
  function comingList() {
    if (!inv || !Array.isArray(inv.coming)) return [];
    // what's changed on this phone since: returned, sold or got rid of, or a new service logged
    const out = inv.coming.filter(r => {
      if (!r.itemId) return true;
      const st = currentState(r.itemId);
      if (GONE.includes(st.status)) return false;
      if (/^due back/i.test(r.kind) && st.status !== 'Lent out') return false;
      return !updates.some(u => u.itemId === r.itemId && u.service && u.service.type.toLowerCase() === r.kind.toLowerCase() && u.service.date >= addDays(r.date, -60));
    }).map(r => Object.assign({}, r));
    for (const u of updates) if (u.service && u.service.nextDueDate) out.push({ date: u.service.nextDueDate, kind: u.service.type, name: u.itemName || itemInfo(u.itemId).name, itemId: u.itemId, phone: true });
    for (const r of out) r.days = daysFrom(r.date);
    return out.filter(r => r.days >= -60).sort((a, b) => a.days - b.days);
  }
  function addDays(iso, n) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function whenText(n) { return n < -1 ? `${-n} days ago` : n === -1 ? 'yesterday' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : n < 60 ? `in ${n} days` : `in ${Math.round(n / 30.4)} months`; }
  function comingRow(r) {
    const d = new Date(r.date + 'T00:00:00Z');
    return `<div class="crow ${r.days < 0 ? 'over' : r.days <= 7 ? 'soon' : ''}" ${r.itemId ? `data-act="invItemOpen" data-id="${esc(r.itemId)}"` : ''}><span class="cd">${d.toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}<b>${d.getUTCDate()}</b></span><span class="ct"><div>${esc(r.kind)}: ${esc(r.name)}</div><div>${r.days < 0 ? 'Overdue, ' : ''}${whenText(r.days)}${r.phone ? ' · logged on this phone' : ''}</div></span></div>`;
  }
  // ---------- money: safe to spend, bills due and spending against limits, from the PC ----------
  const mgbp = (p) => (p < 0 ? '−' : '') + '£' + (Math.abs(p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  /** Safe to spend a day: what the PC worked out, shared over the days left from today on this phone. */
  function moneyNow() {
    const m = inv && inv.money; if (!m) return null;
    const today = todayLocal(), s = m.safe;
    if (!s) return { m };
    const days = Math.max(1, Math.round((Date.parse(s.payday) - Date.parse(today)) / 864e5));
    const passed = today >= s.payday;
    return { m, days, passed, perDay: passed ? null : Math.floor(s.left / days) };
  }
  function renderMoney() {
    const x = moneyNow();
    $('moneyCard').classList.toggle('hidden', !x);
    if (!x) return;
    const { m } = x, s = m.safe, next = (m.due || []).find(d => d.date >= todayLocal());
    $('moneyBody').innerHTML = s && !x.passed ? (s.left < 0 ? `<span class="mlbl">Short before payday</span><b class="mbig bad">${mgbp(-s.left)}</b>` : `<span class="mlbl">Safe to spend</span><b class="mbig">${mgbp(x.perDay)}<small> a day</small></b><span class="muted small">${mgbp(s.left)} until ${s.untilEnd ? 'the end of the month' : 'payday, ' + ukDate(s.payday)}</span>`)
      : `<span class="mlbl">Money</span><span class="muted">${m.stale ? 'Import a newer statement on the PC, then send a new inventory file.' : x.passed ? 'Payday has passed: send a new inventory file from the PC.' : 'Bills and spending from the PC.'}</span>`;
    if (next) $('moneyBody').innerHTML += `<span class="muted small">Next: ${esc(next.name)} ${next.kind === 'income' ? '+' : '−'}${mgbp(next.amount)}, ${ukDate(next.date)}</span>`;
  }
  function showMoney() {
    const x = moneyNow(); if (!x) return;
    const { m } = x, today = todayLocal(), due = (m.due || []).filter(d => d.date >= today);
    sheet(`<h2>💷 Money</h2>
      ${m.safe && !x.passed ? `<p>${m.safe.left < 0 ? `<b class="bad">Short by ${mgbp(-m.safe.left)}</b> before ${m.safe.untilEnd ? 'the end of the month' : 'payday'}.` : `<b>${mgbp(x.perDay)} a day</b> is safe to spend: ${mgbp(m.safe.left)} over the ${x.days} day${x.days === 1 ? '' : 's'} until ${m.safe.untilEnd ? 'the end of the month' : 'payday on ' + ukDate(m.safe.payday)}.`}</p>` : ''}
      <h3>Due in the next two weeks</h3>${due.length ? `<ul class="stocklist">${due.map(d => `<li>${esc(d.name)}<small>${ukDate(d.date)} · ${d.kind === 'income' ? '+' : '−'}${mgbp(d.amount)}</small></li>`).join('')}</ul>` : '<p class="muted">Nothing due.</p>'}
      ${(m.limits || []).length ? `<h3>Spending this month</h3><ul class="stocklist">${m.limits.map(c => `<li>${esc(c.name)}<small>${mgbp(c.spent)}${c.limit ? ` of ${mgbp(c.limit)} limit${c.spent > c.limit ? ' · over' : ` · ${mgbp(c.limit - c.spent)} left`}` : c.usual ? ` · usually ${mgbp(c.usual)}` : ''}</small></li>`).join('')}</ul>` : ''}
      ${(m.tips || []).length ? `<h3>Tips</h3><ul class="stocklist">${m.tips.map(t => `<li>${esc(t.title)}<small>${esc(t.text)}</small></li>`).join('')}</ul>` : ''}
      <p class="muted small">Worked out on your PC on ${ukDate(m.at)} from statements up to ${ukDate(m.latest)}${(m.leftOut || []).length ? ` (left out: ${esc(m.leftOut.join(', '))})` : ''}. Spending since then isn't counted here: import a newer statement on the PC and send a new inventory file to bring it up to date.</p>
      <button class="btn" data-act="closeSheet">Close</button>`);
  }
  function renderComing() {
    const all = comingList(), near = all.filter(r => r.days <= 30);
    $('coming').classList.toggle('hidden', !near.length);
    if (!near.length) return;
    $('comingList').innerHTML = near.slice(0, 4).map(comingRow).join('') + `<button class="more" data-act="comingAll">See all ${all.length} coming up</button>`;
  }
  function showComing() {
    const all = comingList();
    sheet(`<h2>📅 Coming up</h2><div class="comingcard">${all.length ? all.map(comingRow).join('') : '<p class="muted">Nothing in the next year.</p>'}</div>
      <p class="muted small">From the inventory file you saved on the PC on ${inv ? new Date(inv.exportedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}, plus services logged on this phone. Send a new inventory file to bring it up to date.</p>
      <button class="btn" data-act="closeSheet">Close</button>`);
  }

  // ---------- the Calendar: appointments (from the PC, and added here), what's coming up, and bills ----------
  // Changes made here are kept as a list (kv 'appts'): { key, id, created, deleted, at, exportedAt, ...fields }.
  // They go to the PC with the next Send; once a newer inventory file from the PC has them, they're shown from that.
  const apptAll = async () => (await kvGet('appts').catch(() => null)) || [];
  const apptPending = async () => (await apptAll()).filter(x => !x.exportedAt);
  const APPT_F = ['date', 'time', 'endTime', 'title', 'where', 'notes', 'questions', 'bring', 'caseName', 'remind'];
  async function apptsNow() {
    const since = (inv && inv.exportedAt) || '', map = new Map();
    for (const a of (inv && inv.appointments) || []) map.set(a.id, Object.assign({}, a));
    for (const x of (await apptAll()).sort((a, b) => a.at.localeCompare(b.at))) {
      if (x.exportedAt && x.at <= since) continue; // the PC's file already has it
      if (x.deleted) { map.delete(x.id); continue; }
      const a = map.get(x.id) || { id: x.id }; for (const k of APPT_F) a[k] = x[k]; a.mine = true; map.set(x.id, a);
    }
    return [...map.values()];
  }
  let calState = null;
  async function calEvents() {
    const out = [];
    for (const a of await apptsNow()) out.push({ date: a.date, time: a.time || '', kind: 'appt', title: a.title, sub: [a.where, a.caseName].filter(Boolean).join(' · '), id: a.id });
    for (const r of comingList()) if (!/^appointment$/i.test(r.kind)) out.push({ date: r.date, time: '', kind: 'rem', title: `${r.kind}: ${r.name}`, sub: '' });
    const m = inv && inv.money; for (const d of (m && m.due) || []) out.push({ date: d.date, time: '', kind: d.kind === 'income' ? 'in' : 'bill', title: `${d.name} ${d.kind === 'income' ? '+' : '−'}${mgbp(d.amount)}`, sub: '' });
    return out.sort((x, y) => (x.date + (x.time || '99')).localeCompare(y.date + (y.time || '99')));
  }
  const CALK = { appt: ['Appointment', 'k2'], rem: ['Reminder', 'k7'], bill: ['Bill', 'k4'], in: ['Income', 'k6'] };
  async function showCalendar(day) {
    const today = todayLocal(); calState = calState || { month: today.slice(0, 7), day: today };
    if (day) { calState.day = day; calState.month = day.slice(0, 7); }
    const c = calState, ev = await calEvents(), by = {};
    for (const x of ev) (by[x.date] = by[x.date] || []).push(x);
    const first = new Date(c.month + '-01T00:00:00Z'), lead = (first.getUTCDay() + 6) % 7, dim = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    const cells = []; for (let i = 0; i < lead; i++) cells.push('<span class="cd blank"></span>');
    for (let d = 1; d <= dim; d++) { const iso = c.month + '-' + String(d).padStart(2, '0'), L = by[iso] || [];
      cells.push(`<button type="button" class="cd${iso === today ? ' today' : ''}${iso === c.day ? ' sel' : ''}" data-act="calDay" data-d="${iso}"><span>${d}</span><i>${[...new Set(L.map(x => x.kind))].slice(0, 3).map(k => `<b class="${CALK[k][1]}"></b>`).join('')}</i></button>`); }
    const title = first.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const L = by[c.day] || [], upcoming = ev.filter(x => x.kind === 'appt' && x.date >= today).slice(0, 5);
    const row = (x) => `<li ${x.kind === 'appt' ? `data-act="apptEdit" data-id="${esc(x.id)}"` : ''} class="calrow ${CALK[x.kind][1]}">${x.time ? `<b>${esc(x.time)}</b> ` : ''}${esc(x.title)}<small>${esc([x.date !== c.day ? ukDate(x.date) : '', x.sub].filter(Boolean).join(' · ') || CALK[x.kind][0])}</small></li>`;
    sheet(`<h2><span data-icon="calendar"></span> Calendar</h2>
      <div class="calnav"><button class="btn" data-act="calMove" data-n="-1" aria-label="Previous month">‹</button><b>${esc(title)}</b><button class="btn" data-act="calMove" data-n="1" aria-label="Next month">›</button><button class="btn" data-act="calMove" data-n="0">Today</button></div>
      <div class="calg">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(w => `<span class="cw">${w}</span>`).join('')}${cells.join('')}</div>
      <h3>${esc(new Date(c.day + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }))}</h3>
      ${L.length ? `<ul class="stocklist">${L.map(row).join('')}</ul>` : '<p class="muted">Nothing on this day.</p>'}
      <button class="btn primary" data-act="apptNew" data-d="${c.day}"><span data-icon="plus"></span>Add an appointment</button>
      ${upcoming.length ? `<h3>Next appointments</h3><ul class="stocklist">${upcoming.map(row).join('')}</ul>` : ''}
      <p class="muted small">${inv ? 'Appointments and dates from the inventory file you saved on the PC, plus what you add here.' : 'Load the inventory file from your PC to see its appointments, reminders and bills here.'} New and changed appointments go to the PC with your next Send. Bills show for the next two weeks only.</p>
      <button class="btn" data-act="closeSheet">Close</button>`);
  }
  async function apptForm(id, date) {
    const a = id ? (await apptsNow()).find(x => x.id === id) : null, isNew = !a;
    const v = a || { date: date || todayLocal(), remind: true }, cases = (inv && inv.cases) || [];
    sheet(`<h2>${isNew ? 'Add an appointment' : 'Appointment'}</h2>
      <form id="apptForm" autocomplete="off">
        <label>What<input name="title" maxlength="160" required value="${esc(v.title || '')}" placeholder="e.g. PIP assessment, dentist"></label>
        <label>Day<input name="date" type="date" required value="${esc(v.date || '')}"></label>
        <div class="row2"><label>From<input name="time" type="time" value="${esc(v.time || '')}"></label><label>To<input name="endTime" type="time" value="${esc(v.endTime || '')}"></label></div>
        <label>Where<input name="where" maxlength="200" value="${esc(v.where || '')}"></label>
        ${cases.length ? `<label>Case<select name="caseName"><option value="">(none)</option>${cases.map(c => `<option${c === v.caseName ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>` : ''}
        <label>Notes<textarea name="notes" rows="2" maxlength="2000">${esc(v.notes || '')}</textarea></label>
        <label>My questions (one a line)<textarea name="questions" rows="3" maxlength="4000">${esc(v.questions || '')}</textarea></label>
        <label>To bring (one a line)<textarea name="bring" rows="2" maxlength="2000">${esc(v.bring || '')}</textarea></label>
        <label class="check"><input type="checkbox" name="remind" ${v.remind !== false ? 'checked' : ''}> Remind me the week before (on the PC)</label>
        <div id="apptErr" class="error hidden"></div>
        <button class="btn primary" type="submit">Save</button>
      </form>
      ${isNew ? '' : `<button class="btn danger" data-act="apptDel" data-id="${esc(v.id)}"><span data-icon="trash"></span>Delete</button>`}
      <button class="btn" data-act="calendar">Back</button>`);
    $('apptForm').onsubmit = async (e) => {
      e.preventDefault(); const f = e.target.elements, err = (m) => { $('apptErr').textContent = m; $('apptErr').classList.remove('hidden'); };
      if (!f.title.value.trim()) return err('Say what it is.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date.value)) return err('Choose the day.');
      if (f.endTime.value && (!f.time.value || f.endTime.value <= f.time.value)) return err('The end time must be after the start time.');
      const x = { key: uid(), id: isNew ? uid() : v.id, created: isNew || !!(v.mine && (await apptAll()).some(y => y.id === v.id && y.created)), at: new Date().toISOString(), exportedAt: null,
        date: f.date.value, time: f.time.value, endTime: f.endTime.value, title: f.title.value.trim().slice(0, 160), where: f.where.value.trim().slice(0, 200), caseName: f.caseName ? f.caseName.value : (v.caseName || ''),
        notes: f.notes.value.slice(0, 2000), questions: f.questions.value.slice(0, 4000), bring: f.bring.value.slice(0, 2000), remind: f.remind.checked };
      const all = await apptAll(); all.push(x);
      try { await kvSet('appts', all); } catch (ex) { return err('Couldn\'t save on this phone: ' + (ex.message || ex)); }
      await renderList(); toast('✓ Saved. It goes to the PC with your next Send.'); showCalendar(x.date);
    };
  }
  async function apptDelete(id) {
    if (!confirm('Delete this appointment? It will be deleted on the PC too, with your next Send.')) return;
    const all = await apptAll(), mine = all.filter(x => x.id === id);
    // made here and never sent: just forget it
    if (mine.length && mine.every(x => !x.exportedAt) && mine.some(x => x.created) && !((inv && inv.appointments) || []).some(a => a.id === id)) await kvSet('appts', all.filter(x => x.id !== id));
    else { all.push({ key: uid(), id, deleted: true, at: new Date().toISOString(), exportedAt: null }); await kvSet('appts', all); }
    await renderList(); toast('Deleted'); showCalendar();
  }

  // ---------- talk instead of typing: a microphone button on each box for writing ----------
  // The Web Speech API. Where the browser can do it on the phone itself (processLocally, after a one-time download of
  // English), that's used. Otherwise Chrome sends the sound to an online service to turn it into words: that is only
  // used after you've said yes to it (MDN: "Some browsers perform speech recognition using an online service").
  async function voiceWay() {
    if (!SR) return 'none';
    const chosen = localStorage.getItem('voice') || '';
    if (typeof SR.available === 'function') {
      let st = 'unavailable'; try { st = await SR.available({ langs: ['en-GB'], processLocally: true }); } catch (_) {}
      if (st === 'available') return 'local';
      if (st === 'downloadable' || st === 'downloading') {
        if (chosen === 'online') return 'online';
        if (confirm('To turn speech into words on this phone itself, it needs to download English once (it then works offline, and nothing you say leaves the phone). Download it now?')) {
          toast('Downloading English for speaking…', 6000);
          let ok = false; try { ok = await SR.install({ langs: ['en-GB'], processLocally: true }); } catch (_) {}
          if (ok) return 'local';
          toast('The download didn\'t work.', 4000);
        }
      }
    }
    if (chosen === 'online') return 'online';
    if (confirm('This phone can\'t turn speech into words by itself. Chrome can do it by sending what you say to an online speech service (Google\'s, for Chrome), which then sends back the words. Use that?')) { localStorage.setItem('voice', 'online'); return 'online'; }
    return 'no';
  }
  async function voiceStart(btn) {
    const ta = btn.parentElement.querySelector('textarea, input[type=text]'); if (!ta) return;
    if (voiceOn) { const was = voiceOn.btn; voiceOn.r.stop(); if (was === btn) return; }
    const way = await voiceWay(); if (way !== 'local' && way !== 'online') { if (way === 'none') toast('Speaking isn\'t available in this browser.'); return; }
    const r = new SR(); r.lang = 'en-GB'; r.interimResults = true; r.continuous = true; if (way === 'local') r.processLocally = true;
    const before = ta.value; let done = '';
    r.onresult = (e) => { let interim = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) done += t; else interim += t; }
      const add = (done + interim).trim(); ta.value = before + (before && add && !/\s$/.test(before) ? ' ' : '') + add; };
    r.onerror = (e) => { toast(e.error === 'not-allowed' ? 'Allow the microphone for this app to speak.' : e.error === 'no-speech' ? 'Nothing heard.' : e.error === 'network' ? 'No internet for speaking.' : e.error === 'service-not-allowed' && way === 'local' ? 'English for speaking isn\'t installed on this phone yet.' : 'Speaking stopped: ' + e.error, 4000); };
    r.onend = () => { btn.classList.remove('on'); btn.setAttribute('aria-pressed', 'false'); if (voiceOn && voiceOn.r === r) voiceOn = null; ta.dispatchEvent(new Event('input', { bubbles: true })); };
    try { r.start(); } catch (ex) { toast('Couldn\'t start: ' + (ex.message || ex)); return; }
    voiceOn = { r, btn }; btn.classList.add('on'); btn.setAttribute('aria-pressed', 'true'); toast(way === 'local' ? 'Listening (on this phone)… tap the microphone again to stop' : 'Listening… tap the microphone again to stop', 3000);
  }
  function addMics(root) {
    if (!SR || !root) return;
    for (const ta of root.querySelectorAll('textarea')) {
      if (ta.nextElementSibling && ta.nextElementSibling.classList.contains('micbtn')) continue;
      const b = document.createElement('button'); b.type = 'button'; b.className = 'micbtn'; b.dataset.act = 'voice'; b.setAttribute('aria-label', 'Speak instead of typing'); b.setAttribute('aria-pressed', 'false');
      b.innerHTML = window.icon ? icon('mic') : '🎤'; ta.after(b);
    }
  }

  // ---------- phone calls: log one for your cases ----------
  let calls = [], callNow = null;
  const callsAll = async () => (await kvGet('calls').catch(() => null)) || [];
  const nowTime = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  function callForm(x, preset = {}) {
    const isNew = !x;
    callNow = x ? Object.assign({}, x) : Object.assign({ id: uid(), createdAt: new Date().toISOString(), exportedAt: null, from: '', caseName: '', direction: 'out', date: todayLocal(), time: nowTime(), phone: '', person: '', ref: '', minutes: '', notes: '', promise: '', promiseBy: '' }, preset);
    const y = callNow;
    if (y.exportedAt) {
      sheet(`<h2>☎ ${y.direction === 'in' ? 'Call from' : 'Call to'} ${esc(y.from)}</h2><p class="muted">${esc([ukDate(y.date) + (y.time ? ' at ' + y.time : ''), y.person, y.ref && 'Ref ' + y.ref, y.caseName].filter(Boolean).join(' · '))}</p>${y.notes ? `<p class="prewrap">${esc(y.notes)}</p>` : ''}
        <p class="muted small">Already sent to the PC: change it there, in Documents. You can delete the phone's copy.</p><button class="btn danger" data-act="callDelete">Delete from this phone</button><button class="btn" data-act="closeSheet">Close</button>`);
      return;
    }
    const orgs = [...new Set([...((inv && inv.contacts) || []).map(c => c.name), ...((inv && inv.docs) || []).map(d => d.from).filter(Boolean), ...calls.map(c => c.from).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
    const cases = [...new Set([...((inv && inv.cases) || []), ...calls.map(c => c.caseName).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
    sheet(`<form id="callForm" autocomplete="off" novalidate><h2>☎ ${isNew ? 'Log a call' : 'Change the call'}</h2>
      <div class="paidseg" role="group" aria-label="Who phoned"><button type="button" class="btn ${y.direction !== 'in' ? 'on' : ''}" data-act="callDir" data-v="out">I phoned them</button><button type="button" class="btn ${y.direction === 'in' ? 'on' : ''}" data-act="callDir" data-v="in">They phoned me</button></div>
      <label>Who <span class="req">*</span><input name="from" list="callOrgs" maxlength="200" value="${esc(y.from)}" placeholder="e.g. Child Maintenance Service"></label>
      <datalist id="callOrgs">${orgs.map(o => `<option value="${esc(o)}">`).join('')}</datalist>
      <label>Case (optional)<input name="caseName" list="callCases" maxlength="120" value="${esc(y.caseName)}" placeholder="e.g. CMS recalculation"></label>
      <datalist id="callCases">${cases.map(o => `<option value="${esc(o)}">`).join('')}</datalist>
      <div class="row2"><label>Date<input name="date" type="date" value="${esc(y.date)}"></label><label>Time<input name="time" type="time" value="${esc(y.time)}"></label></div>
      <div class="row2"><label>Spoke to<input name="person" maxlength="120" value="${esc(y.person)}" placeholder="Name or ID"></label><label>Their call reference<input name="ref" maxlength="120" value="${esc(y.ref)}"></label></div>
      <div class="row2"><label>Number<input name="phone" inputmode="tel" maxlength="40" value="${esc(y.phone)}"></label><label>Length (minutes)<input name="minutes" inputmode="numeric" maxlength="4" value="${esc(y.minutes)}"></label></div>
      <label>What was said<textarea name="notes" rows="5" maxlength="5000" placeholder="What you asked, what they told you">${esc(y.notes)}</textarea></label>
      <label>What they promised (optional)<input name="promise" maxlength="1000" value="${esc(y.promise)}" placeholder="e.g. a decision letter within 10 working days"></label>
      <label>To be done by (optional)<input name="promiseBy" type="date" value="${esc(y.promiseBy)}"></label>
      <div class="chips"><button type="button" class="chip" data-act="callBy" data-d="7">In a week</button><button type="button" class="chip" data-act="callBy" data-d="14">2 weeks</button><button type="button" class="chip" data-act="callBy" data-d="28">28 days</button></div>
      <p class="muted small">On the PC it goes in Documents as a phone call, in the case's timeline, and in statements and bundles. A promise with a date becomes a reminder.</p>
      <div id="callErr" class="error hidden" role="alert"></div>
      <button class="btn primary" type="submit">Save call</button>
      ${isNew ? '' : '<button class="btn danger" type="button" data-act="callDelete">Delete</button>'}
      <button class="btn" type="button" data-act="closeSheet">Cancel</button></form>`);
  }
  function callKeep() { const f = $('callForm'); if (!f) return; for (const k of ['from', 'caseName', 'date', 'time', 'person', 'ref', 'phone', 'minutes', 'notes', 'promise', 'promiseBy']) callNow[k] = f.elements[k].value.trim(); }
  async function callSave() {
    callKeep();
    const y = Object.assign({}, callNow), err = (m) => { const e = $('callErr'); e.textContent = m; e.classList.remove('hidden'); };
    if (!y.from) return err('Enter who the call was with.');
    if (y.minutes && !/^\d{1,3}$/.test(y.minutes)) return err('Enter the length in whole minutes, like 25.');
    if (y.promiseBy && y.date && y.promiseBy < y.date) return err('"To be done by" is before the call.');
    y.minutes = y.minutes ? Number(y.minutes) : '';
    const all = await callsAll(), i = all.findIndex(z => z.id === y.id);
    y.updatedAt = new Date().toISOString();
    if (i >= 0) all[i] = y; else all.push(y);
    try { await kvSet('calls', all); } catch (ex) { return err('Couldn\'t save on this phone: ' + (ex.message || ex)); }
    callNow = null; closeSheet(); renderList();
    toast(`✓ Call ${y.direction === 'in' ? 'from' : 'to'} ${y.from} saved. It goes to the PC with your next Send.`, 4000);
  }
  // Contacts from the PC: tap a number to phone; when you come back, Capture offers to log the call with its length
  function showContacts() {
    const list = (inv && inv.contacts) || [];
    sheet(`<h2>👥 Contacts</h2>${list.map((c, i) => `<div class="contact card">
        <b>${esc(c.name)}</b>${c.myRef ? `<div class="muted small">Your reference: ${esc(c.myRef)}</div>` : ''}${c.hours ? `<div class="muted small">${esc(c.hours)}</div>` : ''}
        <div class="row2">${[c.phone, c.phone2].filter(Boolean).map(p => `<a class="btn primary" href="tel:${esc(p.replace(/[^\d+]/g, ''))}" data-dial="${i}" data-num="${esc(p)}">${window.icon ? icon('phone') : ''}${esc(p)}</a>`).join('')}</div>
        ${c.email ? `<a class="small" href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : ''}${c.address ? `<div class="muted small prewrap">${esc(c.address)}</div>` : ''}
        <button class="btn" data-act="callNewFor" data-i="${i}">Log a call to them</button></div>`).join('') || '<p class="muted">No contacts in the inventory file. Add them on the PC (Paperwork → Contacts), then save a new inventory for the phone.</p>'}
      <button class="btn" data-act="closeSheet">Close</button>`);
  }
  document.addEventListener('click', (e) => {
    const d = e.target.closest('a[data-dial]'); if (!d) return;
    const c = ((inv && inv.contacts) || [])[Number(d.dataset.dial)];
    if (c) { try { localStorage.setItem('dialled', JSON.stringify({ name: c.name, phone: d.dataset.num, at: Date.now() })); } catch (_) {} }
  }, true);
  function callNudge() {
    let x = null; try { x = JSON.parse(localStorage.getItem('dialled') || 'null'); } catch (_) { x = null; }
    if (!x || Date.now() - x.at < 20000 || Date.now() - x.at > 6 * 3600000) { $('callNudge').classList.add('hidden'); return; }
    $('callNudgeText').textContent = `Log your call to ${x.name}?`;
    $('callNudge').classList.remove('hidden');
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(callNudge, 300); });
  function callFromNudge() {
    let x = null; try { x = JSON.parse(localStorage.getItem('dialled') || 'null'); } catch (_) { x = null; }
    try { localStorage.removeItem('dialled'); } catch (_) {}
    $('callNudge').classList.add('hidden');
    if (!x) return;
    const start = new Date(x.at), mins = Math.max(1, Math.round((Date.now() - x.at) / 60000));
    callForm(null, { from: x.name, phone: x.phone, time: String(start.getHours()).padStart(2, '0') + ':' + String(start.getMinutes()).padStart(2, '0'), minutes: String(mins) });
    toast('The length is from when you tapped the number until now: change it if you were waiting longer or shorter.', 5000);
  }

  // ---------- lock with fingerprint (or the phone's screen lock) ----------
  // Uses the phone's own screen lock through WebAuthn: the app shows nothing until Android confirms it's you.
  // It's a lock screen for the app, not extra encryption: what's stored on the phone isn't encrypted by it.
  const LOCK_AFTER_MS = 60 * 1000;
  let hiddenAt = 0, unlocking = false;
  const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  async function lockAvailable() { try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (_) { return false; } }
  async function lockOn() { try { return !!(await kvGet('lockCred')); } catch (_) { return false; } }
  function showLock(on) { $('lockScreen').classList.toggle('hidden', !on); document.body.classList.toggle('locked', on); if (on) $('lockErr').classList.add('hidden'); }
  async function verifyUser(credId) {
    const cred = await navigator.credentials.get({ publicKey: { challenge: crypto.getRandomValues(new Uint8Array(32)), allowCredentials: [{ type: 'public-key', id: Uint8Array.from(atob(credId), c => c.charCodeAt(0)) }], userVerification: 'required', timeout: 60000 } });
    const flags = new Uint8Array(cred.response.authenticatorData)[32];
    if (!(flags & 0x04)) throw new Error('The phone didn\'t confirm it was you.'); // UV: the person was checked, not just present
    return true;
  }
  async function unlockApp() {
    if (unlocking) return; unlocking = true;
    try { const c = await kvGet('lockCred'); if (c) await verifyUser(c.id); showLock(false); }
    catch (ex) { const e = $('lockErr'); e.textContent = ex && ex.name === 'NotAllowedError' ? 'Not unlocked. Tap Unlock to try again.' : (ex.message || String(ex)); e.classList.remove('hidden'); }
    unlocking = false;
  }
  async function lockSetup() {
    if (await lockOn()) {
      sheet(`<h2>🔒 Lock with fingerprint</h2><p>OpenSafe Capture asks for your fingerprint or screen lock when it opens, and after a minute in the background.</p>
        <button class="btn danger" data-act="lockOff">Turn the lock off</button><button class="btn" data-act="closeSheet">Close</button>`);
      return;
    }
    if (!(await lockAvailable())) { sheet(`<h2>🔒 Lock with fingerprint</h2><p>This phone or browser can't do it: it needs Chrome on Android with a fingerprint, face unlock or screen lock (PIN, pattern or password) set up.</p><button class="btn" data-act="closeSheet">OK</button>`); return; }
    sheet(`<h2>🔒 Lock with fingerprint</h2>
      <p>OpenSafe Capture will ask for your fingerprint (or your phone's PIN, pattern or password) when it opens, and after it's been in the background for a minute.</p>
      <p class="muted small">It stops someone picking up your unlocked phone and looking through it. It doesn't add encryption: your inventory copy is already encrypted with its passphrase. If the phone's screen lock is ever removed, the app can't be unlocked until you clear its data (Chrome → site settings) and load your files again.</p>
      <button class="btn primary" data-act="lockOnNow">Turn it on</button><button class="btn" data-act="closeSheet">Cancel</button>`);
  }
  async function lockTurnOn() {
    try {
      const cred = await navigator.credentials.create({ publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)), rp: { name: 'OpenSafe Capture', id: location.hostname },
        user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'OpenSafe Capture', displayName: 'OpenSafe Capture' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' }, timeout: 60000, attestation: 'none' } });
      const id = b64u(cred.rawId);
      await verifyUser(id); // check it works before relying on it
      await kvSet('lockCred', { id, at: new Date().toISOString() });
      closeSheet(); toast('✓ Lock turned on', 3000); lockMenuText();
    } catch (ex) { toast(ex && ex.name === 'NotAllowedError' ? 'Not turned on: the fingerprint check was cancelled.' : 'Couldn\'t turn it on: ' + (ex.message || ex), 5000); }
  }
  async function lockTurnOff() {
    try { const c = await kvGet('lockCred'); if (c) await verifyUser(c.id); } catch (_) { toast('Confirm it\'s you to turn the lock off.', 4000); return; }
    await kvSet('lockCred', undefined); closeSheet(); toast('Lock turned off'); lockMenuText();
  }
  async function lockMenuText() { $('lockMenu').textContent = (await lockOn()) ? 'Fingerprint lock: on' : 'Lock with fingerprint…'; }
  document.addEventListener('visibilitychange', async () => {
    if (!(await lockOn())) return;
    if (document.hidden) { hiddenAt = Date.now(); showLock(true); return; } // covers the screen in the app switcher too
    if (hiddenAt && Date.now() - hiddenAt < LOCK_AFTER_MS && !unlocking) showLock(false);
  });

  // ---------- events ----------
  document.addEventListener('click', async (e) => {
    const tabBtn = e.target.closest('#tabs button[data-tab]');
    if (tabBtn) { setTab(tabBtn.dataset.tab); window.scrollTo(0, 0); return; }
    const goto = e.target.closest('[data-goto]');
    if (goto) { setTab(goto.dataset.goto); window.scrollTo(0, 0); return; }
    const ch = e.target.closest('[data-change]');
    if (ch) {
      const u = updates.find(x => x.id === ch.dataset.change);
      if (u && !u.exportedAt && confirm(`Undo this change?\n\n${u.summary}`)) { updates = updates.filter(x => x.id !== u.id); await kvSet('updates', updates); renderList(); toast('Change removed'); }
      else if (u && u.exportedAt) toast('Already exported. Change it in OpenSafe on the PC if needed.', 4000);
      return;
    }
    const invCard = e.target.closest('[data-inv]');
    if (invCard && selMode) { const id = invCard.dataset.inv; if (chosen.has(id)) chosen.delete(id); else chosen.add(id); invCard.classList.toggle('chosen', chosen.has(id)); invCard.setAttribute('aria-checked', String(chosen.has(id))); selCountText(); return; }
    if (invCard) { showInvItem(invCard.dataset.inv); return; }
    const card = e.target.closest('.item[data-id]');
    if (card) { const it = items.find(i => i.id === card.dataset.id); if (it) showForm(it); return; }
    const dcard = e.target.closest('[data-doc]');
    if (dcard) { docOpen(dcard.dataset.doc); return; }
    const ccard = e.target.closest('[data-call]');
    if (ccard) { const x = calls.find(z => z.id === ccard.dataset.call); if (x) callForm(x); return; }
    const scard = e.target.closest('[data-spend]');
    if (scard) { const x = spends.find(z => z.id === scard.dataset.spend); if (x) spendForm(x); return; }
    if (e.target.id === 'sheet') { closeSheet(); return; }
    const menuOpen = !$('menu').classList.contains('hidden');
    if (menuOpen && !e.target.closest('#menu') && e.target.id !== 'menuBtn') $('menu').classList.add('hidden');
    const a = e.target.closest('[data-act]');
    if (!a) return;
    $('menu').classList.add('hidden');
    switch (a.dataset.act) {
      case 'new': showForm(null); break;
      case 'copyLast': copyLastItem(); break;
      case 'torch': toggleTorch(); break;
      case 'callNew': calls = await callsAll(); callForm(null); break;
      case 'callNewFor': { const c = ((inv && inv.contacts) || [])[Number(a.dataset.i)]; calls = await callsAll(); callForm(null, c ? { from: c.name, phone: c.phone || '' } : {}); break; }
      case 'callDir': callKeep(); callNow.direction = a.dataset.v; for (const b of document.querySelectorAll('#callForm [data-act=callDir]')) b.classList.toggle('on', b.dataset.v === a.dataset.v); break;
      case 'callBy': { const f = $('callForm'); if (f) { const d = new Date((f.elements.date.value || todayLocal()) + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + Number(a.dataset.d)); f.elements.promiseBy.value = d.toISOString().slice(0, 10); } break; }
      case 'callDelete': if (callNow && confirm('Delete this call from the phone?')) { await kvSet('calls', (await callsAll()).filter(z => z.id !== callNow.id)); callNow = null; closeSheet(); renderList(); toast('Deleted'); } break;
      case 'contacts': showContacts(); break;
      case 'callFromNudge': calls = await callsAll(); callFromNudge(); break;
      case 'callNudgeNo': try { localStorage.removeItem('dialled'); } catch (_) {} $('callNudge').classList.add('hidden'); break;
      case 'photos': showPhotos(a.dataset.id, Number(a.dataset.i || 0)); break;
      case 'sell': sellSheet(a.dataset.id); break;
      case 'sellCopy': { const f = $('sellForm'); if (f) copyText(a.dataset.what === 'title' ? f.elements.title.value.trim() : sellText(f), a.dataset.what === 'title' ? 'Title' : 'Description'); break; }
      case 'sellShare': sellShare(); break;
      case 'shareItem': shareItem(a.dataset.id, false); break;
      case 'stolen': stolenSheet(a.dataset.id); break;
      case 'shareStolen': shareItem(a.dataset.id, true); break;
      case 'wish': showWish(); break;
      case 'wishDel': await kvSet('wish', (await wishAll()).filter(w => w.id !== a.dataset.id)); showWish(); break;
      case 'wishBought': { const list = await wishAll(), w = list.find(x => x.id === a.dataset.id); if (!w) break; await kvSet('wish', list.filter(x => x.id !== w.id)); closeSheet(); showForm(null); const f = $('form'); f.elements.name.value = w.name; if (w.price) f.elements.purchasePrice.value = w.price; if (w.where && !/^https?:/i.test(w.where)) f.elements.supplier.value = w.where; else if (w.where) f.elements.webLink.value = w.where; f.elements.purchaseDate.value = todayLocal(); toast('Taken off the wish list. Add a photo and save it.', 3500); break; }
      case 'parked': showParked(); break;
      case 'parkClear': if (confirm('Clear where you parked?')) { await kvSet('parked', null); showParked(); } break;
      case 'selMode': setSelMode(!selMode); break;
      case 'selAll': for (const id of shownIds) chosen.add(id); renderInv(); break;
      case 'selMove': selMoveSheet(); break;
      case 'closePane': closePane(); break;
      case 'readReceipt': readReceiptIntoForm(); break;
      case 'readLabel': readLabelIntoForm(); break;
      case 'spend': spendForm(null); break;
      case 'spendPaid': spendKeep(); spendNow.paidWith = a.dataset.v; spendRender(); break;
      case 'spendDelete': if (spendNow && confirm('Delete this receipt from the phone?')) { await kvSet('spends', (await spendsAll()).filter(z => z.id !== spendNow.id)); spendNow = null; closeSheet(); renderList(); toast('Deleted'); } break;
      case 'servicePick': servicePick(); break;
      case 'svcNext': { const f = $('actForm'), base = (f && f.elements.svcDate.value) || todayLocal(), d = new Date(base + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + Number(a.dataset.m)); if (f) f.elements.svcNext.value = d.toISOString().slice(0, 10); break; }
      case 'comingAll': showComing(); break;
      case 'lockSetup': lockSetup(); break;
      case 'lockOnNow': lockTurnOn(); break;
      case 'lockOff': lockTurnOff(); break;
      case 'unlockApp': unlockApp(); break;
      case 'export': doExport(false); break;
      case 'exportAll': doExport(true); break;
      case 'share': shareExport(); break;
      case 'download': downloadExport(); break;
      case 'closeSheet': closeSheet(); break;
      case 'scanClose': if (scan.cancel) scan.cancel(); break;
      case 'scanBarcode':
        try {
          $('scanMsg').textContent = 'Point the camera at the barcode';
          const code = await scan(['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf']);
          if (code) { $('form').elements.barcode.value = code; toast('Barcode added. OpenSafe on the PC can look up the product.'); }
        } catch (ex) { stopScan(); toast(ex.message, 5000); }
        break;
      case 'scanLabel': case 'scanItem': scanItemLabel(); break;
      case 'itemActions': showActions(a.dataset.id); break;
      case 'itemAction': actionForm(a.dataset.kind, a.dataset.id); break;
      case 'itemDetails': showInvItem(a.dataset.id); break;
      case 'skipUnlock': if (a.dataset.place) showPlace(a.dataset.place, true); else showActions(a.dataset.id, true); break;
      case 'placePut': putItemsHere(a.dataset.place); break;
      case 'placeStock': stock = { loc: a.dataset.place, found: new Set(), unknown: new Set() }; runStockScan(); break;
      case 'placeShow': showPlace(a.dataset.place); break;
      case 'grabFilter': grabOnly = !grabOnly; renderInv(); break;
      case 'trips': showTrips(); break;
      case 'projects': showProjects(); break;
      case 'calendar': showCalendar(); break;
      case 'calDay': showCalendar(a.dataset.d); break;
      case 'calMove': { const n = +a.dataset.n; if (!calState || !n) calState = null; else { const d = new Date(calState.month + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); calState.month = d.toISOString().slice(0, 7); calState.day = calState.month + '-01'; } showCalendar(); break; }
      case 'apptNew': apptForm(null, a.dataset.d); break;
      case 'apptEdit': apptForm(a.dataset.id); break;
      case 'apptDel': apptDelete(a.dataset.id); break;
      case 'voice': voiceStart(a); break;
      case 'money': showMoney(); break;
      case 'project': showProject(a.dataset.id); break;
      case 'projTick': projTick(a.dataset.id, a.dataset.task); break;
      case 'docs': showDocs(''); break;
      case 'doc': showDoc(a.dataset.id); break;
      case 'invItemOpen': e.preventDefault(); showInvItem(a.dataset.id); break;
      case 'trip': showTrip(a.dataset.id, 'packed'); break;
      case 'tripMode': showTrip(a.dataset.id, a.dataset.mode); break;
      case 'tripScan': tripScan(a.dataset.id); break;
      case 'tripTick': { const t = inv.trips.find(x => x.id === a.dataset.id); const r = (await tripRows(t)).find(x => x.key === a.dataset.key); if (r) await setTick(t.id, r.key, tripMode, !r[tripMode]); showTrip(t.id); break; }
      case 'tripReset': if (confirm('Untick everything on this list on this phone?')) { const all = await tripTicks(); const t = inv.trips.find(x => x.id === a.dataset.id); all[t.id] = {}; const at = new Date().toISOString(); for (const r of [...t.items, ...t.extras]) all[t.id][r.id] = { packed: false, back: false, at }; await kvSet('tripTicks', all); showTrip(t.id); } break;
      case 'stockCheck': startStockCheck(); break;
      case 'roomScan': roomStart(); break;
      case 'docScan': docNew().catch(ex => toast(ex.message || String(ex), 5000)); break;
      case 'docShoot': docShoot(); break;
      case 'docDone': docStopCamera(); docDetails(); break;
      case 'docCamCancel': docStopCamera(); docDetails(); break;
      case 'docMore': closeSheet(); docCamera(); break;
      case 'docDelPage': dscan.doc.pages.splice(Number(a.dataset.i), 1); docDetails(); break;
      case 'docCancel': if (!dscan || !dscan.doc.pages.length || dscan.editing || confirm('Discard the pages you scanned?')) { dscan = null; closeSheet(); } break;
      case 'docMode': adj.mode = a.dataset.mode; docAdjMode(); break;
      case 'docRotate': adj.rotate = (adj.rotate + 1) % 4; $('docAdjMsg').textContent = `The finished page will be turned ${adj.rotate * 90}° clockwise.`; break;
      case 'docRetake': { const cam = adj.fromCamera; $('docAdjust').classList.add('hidden'); adj = { mode: adj.mode }; if (cam) docCamera(); else docNextPicked(); break; }
      case 'docUse': docUsePage(); break;
      case 'sharedSave': sharedSave().catch(ex => toast('Couldn\'t save: ' + (ex.message || ex), 6000)); break;
      case 'sharedDrop': if (sharedNow) { await sharedForget(sharedNow); sharedNow = null; } closeSheet(); showShared(); break;
      case 'docDelete': if (dscan && confirm('Delete this document from the phone?')) { await delDoc(dscan.doc.id); dscan = null; closeSheet(); renderList(); toast('Deleted'); } break;
      case 'roomAgain': closeSheet(); roomScan(room ? room.place : '').catch(ex => { roomStop(); toast(ex.message || String(ex), 5000); }); break;
      case 'roomDone': roomFinish(); break;
      case 'roomCancel': roomStop(); room = null; break;
      case 'roomSave': roomSave(); break;
      case 'stockMore': runStockScan(); break;
      case 'stockMove': stockMoveAll(); break;
      case 'stockDone': stock = null; closeSheet(); renderList(); break;
      case 'attRemove': attPending.splice(Number(a.dataset.i), 1); renderAttPending(); break;
      case 'lockInv': inv = null; await kvSet('inventoryKey', undefined); toast('Inventory locked. It will ask for the passphrase next time.', 4000); if (tab === 'inv') showInv(); break;
      case 'forgetInv':
        if (confirm('Remove the inventory copy from this phone? Your items on the PC aren\'t affected.')) { await kvSet('inventory', undefined); await kvSet('inventoryKey', undefined); inv = null; toast('Removed'); if (tab === 'inv') showInv(); }
        break;
      case 'delete':
        if (confirm('Delete this item from this device?')) { await delItem(editing.id); toast('Deleted'); showHome(); }
        break;
      case 'clearExported': {
        const done = items.filter(i => i.exportedAt);
        await loadUpdates();
        const doneU = updates.filter(u => u.exportedAt);
        const doneS = (await spendsAll()).filter(x => x.exportedAt);
        const doneC = (await callsAll()).filter(x => x.exportedAt);
        const doneP = (await projAll()).filter(x => x.exportedAt);
        const doneA = (await apptAll()).filter(x => x.exportedAt);
        if (!done.length && !doneU.length && !doneS.length && !doneC.length && !doneP.length && !doneA.length) { toast('Nothing sent to remove'); break; }
        const what = [done.length && `${done.length} sent item${done.length === 1 ? '' : 's'}`, doneU.length && `${doneU.length} sent change${doneU.length === 1 ? '' : 's'}`, doneS.length && `${doneS.length} sent receipt${doneS.length === 1 ? '' : 's'}`, doneC.length && `${doneC.length} sent call${doneC.length === 1 ? '' : 's'}`, doneP.length && `${doneP.length} sent project update${doneP.length === 1 ? '' : 's'}`, doneA.length && `${doneA.length} sent appointment change${doneA.length === 1 ? '' : 's'}`].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1');
        if (confirm(`Remove ${what} from this device? Only do this once they're safely imported on your PC.`)) {
          for (const it of done) await delItem(it.id);
          if (doneU.length) await kvSet('updates', updates.filter(u => !u.exportedAt));
          if (doneS.length) await kvSet('spends', (await spendsAll()).filter(x => !x.exportedAt));
          if (doneC.length) await kvSet('calls', (await callsAll()).filter(x => !x.exportedAt));
          if (doneP.length) await kvSet('projChanges', (await projAll()).filter(x => !x.exportedAt));
          if (doneA.length) await kvSet('appts', (await apptAll()).filter(x => !x.exportedAt));
          toast('Removed'); renderList();
        }
        break;
      }
      case 'install':
        if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; $('installCard').classList.add('hidden'); $('installMenu').classList.add('hidden'); }
        else sheet(`<h2>Install OpenSafe Capture</h2><ol><li>In Chrome, tap <b>⋮</b> (top right).</li><li>Tap <b>Add to Home screen</b> or <b>Install app</b>.</li></ol><p class="muted">In Samsung Internet: tap <b>☰</b> → <b>Add page to</b> → <b>Home screen</b>.</p><button class="btn" data-act="closeSheet">OK</button>`);
        break;
      case 'about': {
        let est = '';
        try { const q = await navigator.storage.estimate(); est = `Using ${(q.usage / 1048576).toFixed(1)} MB on this device.`; } catch (_) {}
        sheet(`<h2>About OpenSafe Capture</h2><p>Add items here, then export them to OpenSafe on your PC. Nothing leaves this device until you export it.</p><p class="muted">Scan a room downloads its recognition files once (about 19 MB; the model comes from Google). The camera picture is never sent anywhere. Recognition uses MediaPipe by Google (Apache-2.0 licence).</p><p class="muted">Reading receipts and labels downloads the reader once (about 7 MB, from this app's site). It runs on the phone with Tesseract.js (Apache-2.0 licence).</p><p class="muted">${esc(est)} ${items.length} item${items.length === 1 ? '' : 's'} stored.</p><button class="btn" data-act="closeSheet">OK</button>`);
        break;
      }
    }
  });
  $('menuBtn').onclick = () => $('menu').classList.toggle('hidden');
  $('backBtn').onclick = () => { if (!$('form').classList.contains('hidden') && confirm('Leave without saving?')) showHome(); };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); deferredInstall = e;
    $('installCard').classList.remove('hidden'); $('installMenu').classList.remove('hidden');
  });
  window.addEventListener('appinstalled', () => { $('installCard').classList.add('hidden'); $('installMenu').classList.add('hidden'); });

  // Ask the browser not to clear our storage when space is low.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

  // Stop the camera when the app goes into the background
  document.addEventListener('visibilitychange', () => { if (document.hidden && scan.cancel) scan.cancel(); if (document.hidden && roomStream) roomFinish(); if (document.hidden && dscan && dscan.stream) { docStopCamera(); docDetails(); } });
  wireAdjustHandles();
  window.addEventListener('resize', () => { if (adj && adj.canvas && !$('docAdjust').classList.contains('hidden')) docDrawAdjust(); });

  // ---------- files shared to Capture from another app ----------
  const sizeText = (n) => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB';
  async function sharedWaiting() {
    if (!('caches' in window)) return [];
    const c = await caches.open('opensafe-shared'), keys = await c.keys(), groups = new Map();
    for (const k of keys) {
      const m = new URL(k.url).pathname.match(/\/shared\/([^/]+)\/(\d+)$/); if (!m) continue;
      const res = await c.match(k); if (!res) continue;
      const blob = await res.blob();
      if (!groups.has(m[1])) groups.set(m[1], { id: m[1], at: res.headers.get('X-At') || '', files: [], keys: [] });
      const g = groups.get(m[1]);
      g.files[+m[2]] = { name: decodeURIComponent(res.headers.get('X-Name') || 'file'), type: blob.type || res.headers.get('Content-Type') || '', blob };
      g.keys.push(k);
    }
    return [...groups.values()].map(g => Object.assign(g, { files: g.files.filter(Boolean) })).filter(g => g.files.length);
  }
  async function sharedForget(g) { const c = await caches.open('opensafe-shared'); for (const k of g.keys) await c.delete(k); }
  let sharedNow = null;
  async function showShared() {
    const waiting = await sharedWaiting().catch(() => []);
    if (location.search.includes('shared=')) history.replaceState(null, '', location.pathname + location.hash);
    if (!waiting.length) return false;
    const g = sharedNow = waiting[0];
    const first = g.files[0].name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ');
    const looksData = g.files.every(f => /\.(eml|msg|xlsx?|csv|docx?|txt)$/i.test(f.name) || /^(text\/|message\/)/.test(f.type));
    sheet(`<h2>📎 Shared to OpenSafe</h2>
      <ul class="stocklist">${g.files.map(f => `<li>${esc(f.name)}<small>${esc(sizeText(f.blob.size))}</small></li>`).join('')}</ul>
      <label>Title<input id="shTitle" value="${esc(g.files.length === 1 ? first : first + ' and ' + (g.files.length - 1) + ' more')}" maxlength="200"></label>
      <label>Keep in<select id="shKind"><option value="document" ${looksData ? '' : 'selected'}>Documents (letters and papers)${g.files.length > 1 ? ', as one document' : ''}</option><option value="data" ${looksData ? 'selected' : ''}>Data (emails and other files)</option></select></label>
      <p class="muted small">Kept on this phone until your next <b>Send to PC</b>. The files go across as they are.</p>
      <button class="btn primary" data-act="sharedSave">Save</button><button class="btn" data-act="sharedDrop">Don't keep</button>`);
    return true;
  }
  async function sharedSave() {
    const g = sharedNow; if (!g) return;
    const kind = $('shKind').value === 'data' ? 'data' : 'document';
    const title = ($('shTitle').value || '').trim() || g.files[0].name;
    const list = kind === 'data' && g.files.length > 1 ? g.files.map(f => [f.name.replace(/\.[^.]+$/, ''), [f]]) : [[title, g.files]];
    const now = new Date().toISOString();
    for (const [t, fs] of list) await putDoc({ id: uid(), createdAt: now, kind, title: t, docType: kind === 'document' ? 'Letter' : '', pages: [], files: fs.map(f => ({ name: f.name, type: f.type, blob: f.blob })) });
    await sharedForget(g); sharedNow = null;
    closeSheet(); await renderList();
    toast(`✓ Saved. It goes to ${kind === 'data' ? 'Data' : 'Documents'} on the PC with your next export.`, 4000);
    showShared();
  }

  for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = window.icon ? icon(el.dataset.icon) : '';
  addMics($('form'));
  lockOn().then(on => { if (on) { showLock(true); unlockApp(); } lockMenuText(); });
  autoOpen().finally(async () => { showHome(); openFromHash(); await showShared(); });
})();
