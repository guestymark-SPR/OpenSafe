'use strict';
/* OpenSafe renderer – plain JS, no framework. All data comes from window.keep (preload). */
(function () {
  const keep = window.keep;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const gbpFmt = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
  const gbp0 = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', maximumFractionDigits: 0 });
  const money = (n) => (n === null || n === undefined) ? '—' : gbpFmt.format(n);
  const money0 = (n) => gbp0.format(n || 0);
  const ukDate = (s) => s ? new Date(s + (s.length === 10 ? 'T00:00:00Z' : '')).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: s.length === 10 ? 'UTC' : undefined }) : '—';
  const img = (a, p) => `keep://file/${encodeURIComponent(a.id)}/${encodeURIComponent(p.file)}`;
  const INACTIVE = ['Sold', 'Disposed', 'Lost / Stolen', 'Given back'];
  // Value now: the value entered, else an estimate from the category's yearly drop, else the price paid.
  function estimate(a) {
    const r = ((state.snap && state.snap.data.settings.depreciation) || {})[a.category];
    if (!r || a.purchasePrice === null || a.purchasePrice === undefined || !a.purchaseDate) return null;
    const years = (Date.now() - new Date(a.purchaseDate + 'T00:00:00Z')) / (365.25 * 86400000);
    if (!(years > 0)) return a.purchasePrice;
    return Math.round(a.purchasePrice * Math.pow(1 - r / 100, years) * 100) / 100;
  }
  // Currencies the exchange-rate service (Frankfurter, European Central Bank reference rates) provides.
  const FX_CURRENCIES = [['EUR', 'Euro'], ['USD', 'US dollar'], ['AUD', 'Australian dollar'], ['BRL', 'Brazilian real'], ['CAD', 'Canadian dollar'], ['CHF', 'Swiss franc'], ['CNY', 'Chinese yuan'], ['CZK', 'Czech koruna'], ['DKK', 'Danish krone'], ['HKD', 'Hong Kong dollar'], ['HUF', 'Hungarian forint'], ['IDR', 'Indonesian rupiah'], ['ILS', 'Israeli shekel'], ['INR', 'Indian rupee'], ['ISK', 'Icelandic króna'], ['JPY', 'Japanese yen'], ['KRW', 'South Korean won'], ['MXN', 'Mexican peso'], ['MYR', 'Malaysian ringgit'], ['NOK', 'Norwegian krone'], ['NZD', 'New Zealand dollar'], ['PHP', 'Philippine peso'], ['PLN', 'Polish złoty'], ['RON', 'Romanian leu'], ['SEK', 'Swedish krona'], ['SGD', 'Singapore dollar'], ['THB', 'Thai baht'], ['TRY', 'Turkish lira'], ['ZAR', 'South African rand']];
  const fxMoney = (cur, n) => { try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur }).format(n); } catch (_) { return `${n} ${cur}`; } };
  const fxText = (a) => `${fxMoney(a.foreignCurrency, a.foreignPrice)} at £${Number(a.fxRate).toLocaleString('en-GB', { maximumFractionDigits: 6 })} per ${a.foreignCurrency}${a.fxDate ? ', rate of ' + ukDate(a.fxDate) : ''}`;
  const value = (a) => { if (a.currentValue !== null && a.currentValue !== undefined) return a.currentValue; const e = estimate(a); return e !== null ? e : (a.purchasePrice ?? 0); };
  // Locations can have levels: "Home / Garage / Shelf 2". A place includes everything inside it.
  const inLoc = (loc, place) => !!loc && (loc === place || loc.startsWith(place + ' / '));
  function locPaths() {
    const set = new Set();
    for (const l of [...state.snap.data.locations, ...state.snap.data.assets.map(a => a.location)]) {
      const parts = (l || '').split(' / ').filter(Boolean);
      parts.forEach((_, i) => set.add(parts.slice(0, i + 1).join(' / ')));
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'en-GB'));
  }
  const locLabel = (p) => { const parts = p.split(' / '); return '\u00a0\u00a0\u00a0'.repeat(parts.length - 1) + (parts.length > 1 ? '└ ' : '') + parts[parts.length - 1]; };

  const state = {
    snap: null,
    sel: new Set(),
    upd: null,
    updHidden: false,
    view: 'dashboard',
    itemId: null,
    tab: 'overview',
    f: { q: '', category: '', location: '', owner: '', status: 'active', sort: 'added', layout: 'table', gap: '' }
  };

  // ---------- helpers ----------
  function toast(msg, ms = 2600) {
    const t = $('#toast');
    if (/^✓/.test(String(msg))) setTimeout(() => burstAt(t), 30);
    // a change that can be undone: keep the Undo button on whatever message follows it
    const u = state.undo && Date.now() - state.undo.at < 1500 && !/^⚠/.test(msg) ? state.undo : null;
    t.textContent = msg; t.classList.remove('hidden'); t.style.position = '';
    if (/^⚠/.test(msg)) { // something went wrong: plain words, with the details ready to copy for help
      ms = Math.max(ms, 8000);
      const le = keep.lastError ? keep.lastError() : null;
      const b = document.createElement('button'); b.className = 'undo'; b.type = 'button'; b.textContent = 'Copy details';
      b.onclick = () => {
        const lines = [`OpenSafe ${state.snap ? state.snap.version : ''}`, `Page: ${state.view}`, `When: ${new Date().toLocaleString('en-GB')}`, `Message: ${msg.replace(/^⚠\s*/, '')}`];
        if (le && msg.includes(le.message)) { if (le.details) lines.push(`Details: ${le.details}`); if (le.code) lines.push(`Code: ${le.code}`); lines.push(`Action: ${le.channel}`); }
        navigator.clipboard.writeText(lines.join('\n')).then(() => { b.textContent = '✓ Copied'; }).catch(() => { b.textContent = 'Couldn\'t copy'; });
      };
      t.appendChild(b);
    }
    if (u) {
      ms = Math.max(ms, 10000);
      const b = document.createElement('button'); b.className = 'undo'; b.type = 'button'; b.textContent = 'Undo';
      b.onclick = async () => { state.undo = null; t.classList.add('hidden'); try { const label = await keep.undo(); await refresh(); toast(`↶ Undone: ${label}`); } catch (e) { toast('⚠ ' + e.message, 4000); } };
      const bar = document.createElement('span'); bar.className = 'ubar'; bar.style.animationDuration = ms + 'ms';
      t.append(b, bar);
    }
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.classList.add('hidden'); if (u && state.undo === u) state.undo = null; }, ms);
  }
  async function run(fn, okMsg) {
    try { const r = await fn(); if (okMsg) toast(okMsg); return r; }
    catch (e) { toast('⚠ ' + e.message, 5000); throw e; }
  }
  async function refresh() {
    state.snap = await keep.getData(); state.calGen = (state.calGen || 0) + 1;
    if (state.snap.locked) { showLock(); return; }
    $('#lockscreen').classList.add('hidden'); $('#lockscreen').innerHTML = '';
    const rem = state.snap.reminders.filter(r => r.daysLeft <= 7).length;
    const b = $('#remBadge'); if (String(rem) !== b.textContent && b.textContent) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); } b.textContent = rem; b.classList.toggle('hidden', !rem);
    { const n = inboxCount(); if (state.inboxSeen !== undefined && n > state.inboxSeen) state.bumpInbox = true; state.inboxSeen = n; }
    const sec = state.snap.security;
    $('#lockBtn').classList.toggle('hidden', !sec.encrypted);
    if (!state.resumed) { state.resumed = true; resumePage(); }
    render();
  }
  /** Movement on or off: the setting, or Windows' own "Animation effects" (reduced motion). */
  function applyMotion() {
    const m = lsGet('motion', 'system');
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.body.classList.toggle('anim', m === 'on' || (m === 'system' && !reduce));
  }
  /** A little burst of colour when something's done (only with animations on). */
  function burstAt(el) {
    if (!document.body.classList.contains('anim') || !el || el.classList.contains('hidden')) return;
    const r = el.getBoundingClientRect(), b = document.createElement('div'); b.className = 'burst';
    b.style.left = (r.left + Math.min(28, r.width / 2)) + 'px'; b.style.top = (r.top + r.height / 2) + 'px';
    const cols = ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6', '--c7'];
    for (let i = 0; i < 14; i++) {
      const a = (Math.PI * 2 * i) / 14 + Math.random() * 0.4, d = 34 + Math.random() * 34, k = document.createElement('i');
      k.style.setProperty('--x', Math.round(Math.cos(a) * d) + 'px'); k.style.setProperty('--y', Math.round(Math.sin(a) * d - 14) + 'px'); k.style.setProperty('--r', Math.round(Math.random() * 360) + 'deg');
      k.style.background = `var(${cols[i % cols.length]})`; k.style.animationDelay = Math.round(Math.random() * 60) + 'ms'; b.append(k);
    }
    document.body.append(b); setTimeout(() => b.remove(), 1000);
  }
  /** Numbers on a page's summary tiles count up as it opens (only with animations on). */
  function countUps(root) {
    if (!document.body.classList.contains('anim')) return;
    for (const el of root.querySelectorAll('.card.area .num, .card.tile .num, .card.stat .num')) {
      if (el.childElementCount) continue;
      const t = el.textContent, m = /([\d,]+(?:\.\d+)?)/.exec(t); if (!m) continue;
      const to = parseFloat(m[1].replace(/,/g, '')); if (!(to >= 10)) continue; // small counts ("3 items") just show
      const dec = (m[1].split('.')[1] || '').length, pre = t.slice(0, m.index), post = t.slice(m.index + m[1].length), t0 = performance.now(), dur = 650;
      const fmt = (v) => pre + v.toLocaleString('en-GB', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + post;
      el.classList.add('countup');
      const step = (now) => { if (!el.isConnected) return; const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = k < 1 ? fmt(to * e) : t; if (k < 1) requestAnimationFrame(step); };
      el.textContent = fmt(0); requestAnimationFrame(step);
    }
  }
  /** Colourful (each section and page in its own colour) or Calm (the plainer look). */
  function applyColour() { document.body.classList.toggle('colourful', lsGet('colour', 'colourful') !== 'calm'); }

  // ---------- pick up where you left off: the page, and each list's sort and filters (saved on this PC) ----------
  const RESUMABLE = ['dashboard', 'calendar', 'reminders', 'projects', 'inbox', 'items', 'item', 'docs', 'cases', 'files', 'places', 'trips', 'budget', 'policies', 'reports', 'phone', 'data', 'help', 'settings'];
  function resumePage() {
    const p = lsGet('lastPage', null);
    if (p && p.f && typeof p.f === 'object') state.f = Object.assign({}, state.f, p.f);
    if (p && p.btab) state.btab = p.btab;
    if (!lsGet('resume', true) || !p || !RESUMABLE.includes(p.view)) return;
    if (p.view === 'item' && !(state.snap.data.assets || []).some(a => a.id === p.itemId)) return;
    state.view = p.view; state.itemId = p.view === 'item' ? p.itemId : null; if (p.tab) state.tab = p.tab;
  }
  function rememberPage() {
    if (!state.snap || state.snap.locked || !RESUMABLE.includes(state.view)) return;
    lsSet('lastPage', { view: state.view, itemId: state.itemId, tab: state.tab, btab: state.btab, f: Object.assign({}, state.f, { q: '' }) });
  }

  // ---------- lock screen ----------
  function showLock(mode = 'unlock') {
    if (vstate.id) libViewClose();
    closeModal();
    const ls = $('#lockscreen');
    ls.classList.remove('hidden');
    const logo = '<div class="logo"><img src="icon.png" alt="">OpenSafe</div>';
    if (mode === 'recover') {
      ls.innerHTML = `<div class="lockbox">${logo}<h2>Forgotten your password?</h2>
        <p class="muted">Enter the recovery key you saved when you turned on password protection, then choose a new password.</p>
        <form id="recoverForm"><label class="f">Recovery key<input name="rk" class="mono" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></label>
        <label class="f">New password<input name="pw" type="password" autocomplete="new-password"></label>
        <label class="f">New password again<input name="pw2" type="password" autocomplete="new-password"></label>
        <div class="err" id="lockErr"></div>
        <button class="btn primary" type="submit">Unlock and set new password</button>
        <button class="linkbtn" type="button" data-action="lockBack">Back</button></form></div>`;
      $('#recoverForm').onsubmit = async (e) => {
        e.preventDefault();
        const f = e.target, err = $('#lockErr');
        if (f.pw.value !== f.pw2.value) { err.textContent = 'The two passwords don\'t match.'; return; }
        busy(f, true, 'Checking…');
        try { await keep.recover(f.rk.value, f.pw.value); toast('Unlocked. Your new password is set.'); await refresh(); }
        catch (ex) { err.textContent = ex.message; busy(f, false); }
      };
      return;
    }
    ls.innerHTML = `<div class="lockbox">${logo}<h2>OpenSafe is locked</h2>
      <p class="muted">Enter your password to open your inventory.</p>
      <form id="unlockForm"><input name="pw" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password">
      <div class="err" id="lockErr"></div>
      <button class="btn primary" type="submit">Unlock</button>
      <button class="linkbtn" type="button" data-action="lockForgot">Forgotten your password?</button></form></div>`;
    const f = $('#unlockForm');
    f.pw.focus();
    f.onsubmit = async (e) => {
      e.preventDefault();
      busy(f, true, 'Unlocking…');
      try { await keep.unlock(f.pw.value); await refresh(); }
      catch (ex) { $('#lockErr').textContent = ex.message; busy(f, false); f.pw.select(); }
    };
  }
  function busy(form, on, text) {
    const b = form.querySelector('button[type=submit]');
    if (!b.dataset.label) b.dataset.label = b.textContent;
    b.disabled = on; b.textContent = on ? text : b.dataset.label;
  }

  // ---------- insurance policies ----------
  function viewPolicies() {
    const pols = state.snap.data.policies || [];
    const items = state.snap.data.assets;
    const unlinked = items.filter(a => !a.policyId && !a.insurer && !INACTIVE.includes(a.status) && value(a) > 0);
    const card = (p) => {
      const covered = items.filter(a => a.policyId === p.id);
      const total = covered.reduce((t, a) => t + value(a), 0);
      // A cover limit adds up across items for contents/gadget policies; vehicle and boat limits are per item.
      const over = p.coverLimit && ['Home contents', 'Gadget', 'Travel', 'Other'].includes(p.type) && total > p.coverLimit;
      const row = (k, v) => v ? `<div><div class="k">${k}</div><div class="v">${v}</div></div>` : '';
      return `<div class="card" style="margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px"><h2 style="margin:0;flex:1">${esc(p.insurer)} <span class="muted" style="font-weight:500">· ${esc(p.type)}</span></h2>
          <button class="btn small primary" data-action="polRenew" data-pid="${p.id}">Renewed…</button><button class="btn small" data-action="polItems" data-pid="${p.id}">Items covered…</button><button class="btn small" data-action="polEdit" data-pid="${p.id}">Edit</button><button class="btn small danger" data-action="polDel" data-pid="${p.id}">Delete</button></div>
        <div class="kv">${row('Policy number', p.policyNumber ? `<span class="mono">${esc(p.policyNumber)}</span>` : '')}${row('Renews', p.renewalDate ? ukDate(p.renewalDate) + dueSoon(p.renewalDate) : '')}${row('Premium', p.premium !== null ? money(p.premium) : '')}
          ${row('Excess', p.excess !== null ? money(p.excess) : '')}${row('Cover limit', p.coverLimit !== null ? money(p.coverLimit) : '')}${row('Claims line', p.claimsPhone ? esc(p.claimsPhone) : '')}</div>
        ${p.notes ? `<div class="notes">${esc(p.notes)}</div>` : ''}
        ${premiumHistory(p)}
        <div style="margin-top:12px;padding-top:10px;border-top:1px solid var(--line2)"><b>${covered.length} item${covered.length === 1 ? '' : 's'} covered</b> <span class="muted">worth ${money0(total)}</span>
          ${over ? ` <span class="pill bad">Over the cover limit by ${money0(total - p.coverLimit)}</span>` : ''}
          ${covered.length ? `<div class="meta" style="margin-top:4px">${covered.slice(0, 12).map(a => esc(a.name)).join(' · ')}${covered.length > 12 ? ' …' : ''}</div>` : ''}</div></div>`;
    };
    // covered twice? two policies of the same kind running at the same time (say two travel policies, or a gadget policy and one from your bank)
    const today = new Date().toISOString().slice(0, 10), live = pols.filter(p => !p.renewalDate || p.renewalDate >= today);
    const byType = {}; for (const p of live) if (p.type !== 'Other') (byType[p.type] = byType[p.type] || []).push(p);
    const twice = Object.entries(byType).filter(([, l]) => l.length > 1);
    const twiceHtml = twice.length ? `<div class="card" id="coveredTwice" style="border-left:4px solid var(--warn)"><h2>${icon('alert')}Covered twice?</h2><p class="muted" style="margin-top:0">These policies are the same kind and both running now. That can be on purpose (two vehicles, say), but if they cover the same thing you may be paying twice, and you can't be paid twice for the same loss. Check what each one covers before cancelling either.</p>
        ${twice.map(([t, l]) => `<div class="rowi" style="cursor:default"><b>${esc(t)}</b><span class="meta" style="flex:1">${l.map(p => `${esc(p.insurer)}${p.premium !== null ? ' ' + money(p.premium) : ''}${p.renewalDate ? ', renews ' + ukDate(p.renewalDate) : ''}`).join(' · ')}</span></div>`).join('')}</div>` : '';
    return `<div class="head"><h1>Insurance</h1><span class="sub">${pols.length} polic${pols.length === 1 ? 'y' : 'ies'}</span><span class="spacer"></span><button class="btn primary" data-action="polNew">${icon('plus')}Add policy</button></div>
      ${twiceHtml}
      ${pols.length ? pols.slice().sort((x, y) => (x.renewalDate || '9').localeCompare(y.renewalDate || '9')).map(card).join('')
        : '<div class="card empty">No policies yet. Add your home contents, car, bike or boat insurance here. OpenSafe will remind you before each one renews, and you can link the items each policy covers.</div>'}
      ${unlinked.length ? `<div class="card"><h2>Not covered by a policy</h2><div class="meta">${unlinked.slice(0, 30).map(a => `<a href="#" data-open="${a.id}">${esc(a.name)}</a>`).join(' · ')}${unlinked.length > 30 ? ' …' : ''}</div></div>` : ''}`;
  }

  function premiumHistory(p) {
    const h = (p.history || []).slice().sort((x, y) => (y.endedOn || '').localeCompare(x.endedOn || ''));
    const rows = [{ current: true, endedOn: p.renewalDate, insurer: p.insurer, premium: p.premium, excess: p.excess }, ...h];
    if (!h.length) return `<div class="faint" style="margin-top:10px">Premium history: none yet. When the policy renews, use <b>Renewed…</b> to keep last year's price. <a href="#" data-action="polAddYear" data-pid="${p.id}">Add an earlier year</a></div>`;
    const pct = (a, b) => (a !== null && b) ? Math.round((a - b) / b * 100) : null;
    return `<div style="margin-top:12px"><h3 style="margin:0 0 4px;font-size:13px">Premium history <a href="#" class="meta" style="font-weight:400" data-action="polAddYear" data-pid="${p.id}">add an earlier year</a></h3>
      <table class="list"><thead><tr><th>Term ending</th><th>Insurer</th><th class="r">Premium</th><th class="r">Change</th><th class="r">Excess</th><th>Note</th><th></th></tr></thead><tbody>
      ${rows.map((r, i) => { const prev = rows[i + 1]; const c = prev ? pct(r.premium, prev.premium) : null; return `<tr${r.current ? ' style="font-weight:600"' : ''}><td class="nowrap">${r.endedOn ? ukDate(r.endedOn) : '—'}${r.current ? ' <span class="pill">now</span>' : ''}</td><td>${esc(r.insurer)}</td><td class="r">${r.premium !== null && r.premium !== undefined ? money(r.premium) : '—'}</td>
        <td class="r ${c > 0 ? 'neg' : ''}">${c === null ? '' : (c > 0 ? '+' : '') + c + '%'}</td><td class="r">${r.excess !== null && r.excess !== undefined ? money(r.excess) : ''}</td><td class="meta">${esc(r.note || '')}</td><td class="r">${r.current ? '' : `<button class="btn small danger" data-action="polHistRm" data-pid="${p.id}" data-hid="${r.id}">Delete</button>`}</td></tr>`; }).join('')}
      </tbody></table></div>`;
  }
  function renewForm(p, earlier) {
    const next = p.renewalDate ? (() => { const d = new Date(p.renewalDate + 'T00:00:00Z'); d.setUTCFullYear(d.getUTCFullYear() + 1); return d.toISOString().slice(0, 10); })() : '';
    openModal(`<form class="dialog narrow" id="renewForm"><div class="dh"><h2>${earlier ? 'Add an earlier year' : 'Policy renewed'}</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">${earlier ? 'From old paperwork: what an earlier term cost.' : `This year's details (${esc(p.insurer)}${p.premium !== null ? ', ' + money(p.premium) : ''}) go into the premium history, and the policy gets the new ones.`}</p>
        ${earlier ? `<label class="f">Term ended on<input name="endedOn" type="date"></label>` : `<label class="f">Next renewal date<input name="renewalDate" type="date" value="${next}"></label>`}
        <label class="f">${earlier ? 'Premium' : 'New premium'} (£)<input name="premium" inputmode="decimal"></label>
        <label class="f">Insurer<input name="insurer" value="${earlier ? '' : esc(p.insurer)}" placeholder="${esc(p.insurer)}"></label>
        ${earlier ? '' : `<label class="f">Policy number<input name="policyNumber" value="${esc(p.policyNumber || '')}"></label>`}
        <label class="f">Excess (£)<input name="excess" inputmode="decimal" value="${earlier ? '' : esc(p.excess ?? '')}"></label>
        <label class="f s3">Note<input name="note" maxlength="300" placeholder="${earlier ? 'e.g. first year with them' : 'e.g. Quote was £412, haggled down'}"></label>
        <div class="err" id="renewErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    $('#renewForm').onsubmit = async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.target).entries());
      busy(e.target, true, 'Saving…');
      try { await (earlier ? keep.addPolicyHistory(p.id, v) : keep.renewPolicy(p.id, v)); closeModal(); toast('✓ Saved'); await refresh(); }
      catch (ex) { $('#renewErr').textContent = ex.message; busy(e.target, false); }
    };
  }

  function policyForm(p) {
    const L = state.snap.lists;
    p = p || { type: 'Home contents' };
    const inp = (name, label, extra = '', cls = '') => `<label class="f ${cls}">${label}<input name="${name}" value="${esc(p[name] ?? '')}" ${extra}></label>`;
    openModal(`<form class="dialog narrow" id="polForm" novalidate><div class="dh"><h2>${p.id ? 'Edit policy' : 'Add policy'}</h2></div>
      <div class="db">${inp('insurer', 'Insurer *', 'maxlength="120"')}<label class="f">Type<select name="type">${L.policyTypes.map(t => opt(t, t, p.type)).join('')}</select></label>
        ${inp('policyNumber', 'Policy number')}${inp('renewalDate', 'Renewal date', 'type="date"')}
        ${inp('premium', 'Premium (£ a year)', 'inputmode="decimal"')}${inp('excess', 'Excess (£)', 'inputmode="decimal"')}
        ${inp('coverLimit', 'Cover limit (£)', 'inputmode="decimal"')}${inp('claimsPhone', 'Claims phone number', 'inputmode="tel"')}
        <label class="f s3">Notes<textarea name="notes" rows="3">${esc(p.notes || '')}</textarea></label><div class="err" id="polErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    $('#polForm').onsubmit = async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.target).entries());
      if (p.id) data.id = p.id;
      try { await keep.savePolicy(data); closeModal(); toast('Policy saved'); await refresh(); }
      catch (ex) { $('#polErr').textContent = ex.message; }
    };
  }

  function policyItemsForm(p) {
    const items = state.snap.data.assets.slice().sort((a, b) => a.name.localeCompare(b.name));
    openModal(`<form class="dialog narrow" id="polItems"><div class="dh"><h2>Items covered by ${esc(p.insurer)}</h2></div>
      <div class="db" style="display:block;max-height:60vh;overflow:auto">
        ${items.length ? items.map(a => `<label class="switch" style="font-weight:500;display:flex;margin:6px 0"><input type="checkbox" name="i" value="${a.id}" ${a.policyId === p.id ? 'checked' : ''}> ${esc(a.name)} <span class="meta">${esc(a.category || '')}${a.policyId && a.policyId !== p.id ? ' · currently on another policy' : ''}</span></label>`).join('') : '<div class="muted">No items yet.</div>'}
      </div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    $('#polItems').onsubmit = async (e) => {
      e.preventDefault();
      const ids = $$('#polItems input[name=i]:checked').map(x => x.value);
      await run(() => keep.setPolicyItems(p.id, ids), 'Saved'); closeModal(); await refresh();
    };
  }

  // ---------- claim pack & receipts ----------
  function claimForm(ids) {
    const names = ids.map(id => (asset(id) || {}).name).filter(Boolean);
    const vaultNote = state.snap.security.vault.exists && !state.snap.security.vault.unlocked ? '<p class="s3 note" style="margin:0">The vault is locked, so files in it won\'t be included. Unlock it first if you need them.</p>' : '';
    openModal(`<form class="dialog narrow" id="claimForm"><div class="dh"><h2>Claim pack</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">One PDF for your insurer with ${names.length === 1 ? `<b>${esc(names[0])}</b>` : `<b>${names.length} items</b>`}: every photo, serial numbers, purchase details, receipt photos, and receipt PDFs added at the end. Parts of any set are included too. All boxes below are optional.</p>
        <label class="f">Date of incident<input name="incidentDate" type="date"></label>
        <label class="f">Claim number<input name="claimNumber" maxlength="60"></label>
        <label class="f s3">Police / crime reference<input name="crimeRef" maxlength="60" placeholder="e.g. a crime reference number for theft"></label>
        <label class="f s3">What happened<textarea name="whatHappened" rows="4" maxlength="3000"></textarea></label>${vaultNote}
        <div class="err" id="claimErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save claim pack…</button></div></form>`);
    $('#claimForm').onsubmit = async (e) => {
      e.preventDefault();
      const info = Object.fromEntries(new FormData(e.target).entries());
      busy(e.target, true, 'Building PDF…');
      try { const r = await keep.claimPack(ids, info); if (r) { closeModal(); toast(`✓ Claim pack saved${r.appended ? ` with ${r.appended} PDF document${r.appended === 1 ? '' : 's'} attached` : ''}`, 4500); } else busy(e.target, false); }
      catch (ex) { $('#claimErr').textContent = ex.message; busy(e.target, false); }
    };
  }

  /** Bundle PDF: the chosen letters in date order with a contents page and page numbers. */
  function bundleForm(ids, title = '') {
    const entries = ids.map(libEntry).filter(Boolean);
    if (!entries.length) return toast('Tick the documents to put in the bundle first.');
    const files = entries.reduce((n, e) => n + e.files.length, 0);
    const undated = entries.filter(e => !e.docDate).length;
    const dates = entries.map(e => e.docDate).filter(Boolean).sort();
    openModal(`<form class="dialog narrow" id="bundleForm"><div class="dh"><h2>Bundle PDF</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">One PDF of <b>${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}</b> (${files} file${files === 1 ? '' : 's'})${dates.length ? `, dated ${ukDate(dates[0])}${dates.length > 1 && dates[0] !== dates[dates.length - 1] ? ` to ${ukDate(dates[dates.length - 1])}` : ''}` : ''}, for sending to an MP, a solicitor, a tribunal or an appeal. PDFs and photos go in as they are; emails, Word and Excel files are turned into pages.</p>
        <label class="f s3">Title<input name="title" maxlength="120" value="${esc(title || 'Bundle of documents')}" required></label>
        <label class="f s3">Order<select name="order"><option value="oldest">By the date on each one, oldest first</option><option value="newest">By the date on each one, newest first</option></select></label>
        <label class="switch s3" style="font-weight:500;display:flex;gap:10px"><input type="checkbox" name="contents" checked> Contents page at the front (date, who from, title, reference, page numbers)</label>
        <label class="switch s3" style="font-weight:500;display:flex;gap:10px"><input type="checkbox" name="numbers" checked> Page numbers on every page (“Page 3 of 40”)</label>
        ${state.view === 'case' && title ? `<label class="switch s3" style="font-weight:500;display:flex;gap:10px"><input type="checkbox" name="caseSummary" checked> The case's summary and chronology after the contents page, with document numbers</label>` : ''}
        ${state.view === 'case' && title && ((caseMetaOf(state.caseName) || {}).proof || []).length ? `<label class="switch s3" style="font-weight:500;display:flex;gap:10px"><input type="checkbox" name="proof" checked> What I need to prove, with the document numbers that show each point</label>` : ''}
        ${entries.some(isMail) ? `<label class="switch s3" style="font-weight:500;display:flex;gap:10px"><input type="checkbox" name="attachments" checked> Each email's attachments after it (PDFs, pictures, Word and Excel files), each with a page saying which email it came with</label>` : ''}
        ${entries.some(e => (e.marks || []).length) ? `<label class="switch s3" style="font-weight:500;display:flex;gap:10px"><input type="checkbox" name="marks"> Show my highlights, with my notes listed on the contents page</label>` : ''}
        <details class="s3 hidebox" ${lsGet('redactOn', false) ? 'open' : ''}><summary><b>Hide private details</b> <span class="faint">(optional)</span></summary>
          <p class="faint small" style="margin:6px 0">Blacks out what you choose on every page of this PDF. Your own copies aren't changed. Pages become pictures, so the PDF is bigger and its text can't be copied.</p>
          <div class="hidekinds">${[['ni', 'National Insurance numbers'], ['bank', 'Bank sort codes and account numbers'], ['card', 'Card numbers'], ['phone', 'Phone numbers'], ['email', 'Email addresses']].map(([k, l]) => `<label class="switch"><input type="checkbox" name="hide_${k}" ${(lsGet('redactKinds', ['ni', 'bank', 'card'])).includes(k) && lsGet('redactOn', false) ? 'checked' : ''}> ${l}</label>`).join('')}</div>
          <label class="f" style="margin-top:6px">Also hide these words (one per line: names, an address line…)<textarea name="hideWords" rows="3" maxlength="3000" placeholder="e.g. your children's names"></textarea><span class="faint small">Not saved anywhere: type them each time.</span></label>
          <p class="faint small" style="margin:4px 0 0">Scanned pages are read on this PC to find the words, which takes a few seconds a page. Always check the PDF before sending it.</p></details>
        ${undated ? `<p class="s3 note" style="margin:0">${undated === 1 ? '1 entry has' : undated + ' entries have'} no date, so ${undated === 1 ? 'it goes' : 'they go'} at the end. Add the date on the letter with <b>Edit details</b> to put ${undated === 1 ? 'it' : 'them'} in order.</p>` : ''}
        <div class="err" id="bundleErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save bundle PDF…</button></div></form>`);
    $('#bundleForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target, el = f.elements, opts = { title: el.title.value, order: el.order.value, contents: el.contents.checked, numbers: el.numbers.checked };
      if (el.caseSummary && el.caseSummary.checked) { opts.caseSummary = true; opts.caseName = state.caseName; }
      if (el.proof && el.proof.checked) { opts.proof = true; opts.caseName = state.caseName; }
      if (el.marks) opts.marks = el.marks.checked;
      if (el.attachments) opts.attachments = el.attachments.checked;
      const kinds = ['ni', 'bank', 'card', 'phone', 'email'].filter(k => el['hide_' + k].checked);
      const words = el.hideWords.value.split(/\n+/).map(w => w.trim()).filter(Boolean);
      const on = f.querySelector('.hidebox').open && (kinds.length || words.length);
      lsSet('redactOn', !!on); if (on) lsSet('redactKinds', kinds);
      if (on) opts.redact = { kinds, words };
      busy(f, true, opts.redact ? 'Building PDF and hiding details…' : 'Building PDF…');
      try { const r = await keep.libBundle(entries.map(e => e.id), opts); if (r) { closeModal(); toast(`✓ Bundle saved: ${r.documents} ${r.documents === 1 ? 'entry' : 'entries'}, ${r.pages} pages`, 4500); } else busy(f, false); }
      catch (ex) { $('#bundleErr').textContent = ex.message; busy(f, false); }
    };
  }

  function bulkForm(ids) {
    const d = state.snap.data, L = state.snap.lists;
    const pols = d.policies || [];
    openModal(`<form class="dialog narrow" id="bulkForm" autocomplete="off"><div class="dh"><h2>Change ${ids.length} item${ids.length === 1 ? '' : 's'}</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">Fill in only what you want to change. Anything left blank stays as it is on each item.</p>
        <label class="f">Location<input name="location" list="bkLocs" maxlength="200" placeholder="Keep as it is"></label>
        <label class="f">Category<input name="category" list="bkCats" maxlength="200" placeholder="Keep as it is"></label>
        <label class="f">Status<select name="status" id="bkStatus">${opt('', 'Keep as it is', '')}${L.statuses.map(x => opt(x, x, '')).join('')}</select></label>
        <label class="f">Owner<input name="owner" list="bkPeople" maxlength="200" placeholder="Keep as it is (type - to clear)"></label>
        <datalist id="bkPeople">${(d.people || []).map(p => `<option value="${esc(p)}">`).join('')}</datalist>
        <label class="f">Grab list<select name="grab">${opt('', 'Keep as it is', '')}${opt('add', 'Add to the grab list', '')}${opt('remove', 'Take off the grab list', '')}</select></label>
        <label class="f">Insurance policy<select name="policyId">${opt('__keep', 'Keep as it is', '__keep')}${opt('', 'Not linked to a policy', '__keep')}${pols.map(p => opt(p.id, `${p.insurer}${p.type ? ' · ' + p.type : ''}${p.policyNumber ? ' · ' + p.policyNumber : ''}`, '__keep')).join('')}</select></label>
        <div id="bkLend" class="s3 subgrid hidden"><h3>Lent out</h3>
          <label class="f">Lent to *<input name="lentTo" maxlength="200"></label><label class="f">Phone or email<input name="lentContact" maxlength="200"></label>
          <label class="f">Lent on<input name="lentDate" type="date" value="${new Date().toISOString().slice(0, 10)}"></label><label class="f">Due back (reminder)<input name="dueBack" type="date"></label></div>
        <div id="bkBorrow" class="s3 subgrid hidden"><h3>Borrowed</h3>
          <label class="f">Belongs to *<input name="borrowedFrom" maxlength="200"></label><label class="f">Their phone or email<input name="borrowedContact" maxlength="200"></label><label class="f">Give back by<input name="returnBy" type="date"></label></div>
        <div id="bkSold" class="s3 subgrid hidden"><h3>Sold</h3>
          <label class="f">Sold on<input name="soldDate" type="date"></label><label class="f">Sold to<input name="soldTo" maxlength="200"></label></div>
        <datalist id="bkLocs">${d.locations.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
        <datalist id="bkCats">${d.categories.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
        <div class="err" id="bkErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Change ${ids.length} item${ids.length === 1 ? '' : 's'}</button></div></form>`);
    $('#bkStatus').onchange = (e) => { $('#bkLend').classList.toggle('hidden', e.target.value !== 'Lent out'); $('#bkSold').classList.toggle('hidden', e.target.value !== 'Sold'); $('#bkBorrow').classList.toggle('hidden', e.target.value !== 'Borrowed'); };
    $('#bulkForm').onsubmit = async (e) => {
      e.preventDefault();
      const raw = Object.fromEntries(new FormData(e.target).entries());
      if (raw.policyId === '__keep') delete raw.policyId;
      if (!raw.location.trim() && !raw.category.trim() && !raw.status && !raw.grab && !raw.owner.trim() && raw.policyId === undefined) { $('#bkErr').textContent = 'Choose at least one thing to change.'; return; }
      busy(e.target, true, 'Saving…');
      try { const n = await keep.bulkUpdate(ids, raw); closeModal(); state.sel.clear(); toast(`✓ ${n} item${n === 1 ? '' : 's'} changed`); await refresh(); }
      catch (ex) { $('#bkErr').textContent = ex.message; busy(e.target, false); }
    };
  }

  function labelsForm(ids) {
    openModal(`<form class="dialog narrow" id="labForm"><div class="dh"><h2>QR labels</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">A4 sheet of 21 labels (63.5 × 38.1 mm, the same as Avery L7160 and similar sheets) for <b>${ids.length} item${ids.length === 1 ? '' : 's'}</b>. Scanning a label with your phone opens that item in OpenSafe Capture.</p>
        <label class="f">Labels already used on the sheet<input name="skip" type="number" min="0" max="20" value="0"></label>
        <div class="err" id="labErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save labels PDF…</button></div></form>`);
    $('#labForm').onsubmit = async (e) => {
      e.preventDefault();
      busy(e.target, true, 'Making labels…');
      try { const p = await keep.labels(ids, { skip: Number(e.target.skip.value) || 0 }); if (p) { closeModal(); toast('✓ Labels saved. Print at 100% (no "fit to page").', 5000); } else busy(e.target, false); }
      catch (ex) { $('#labErr').textContent = ex.message; busy(e.target, false); }
    };
  }

  async function barcodeLookup(a) {
    toast('Looking up the barcode…');
    let r;
    try { r = await keep.barcodeLookup(a.barcode); } catch (ex) { toast('⚠ ' + ex.message, 6000); return; }
    if (!r) { toast('That barcode isn\'t in the free product database.', 5000); return; }
    const row = (key, label, val, cur) => val ? `<label class="switch s3" style="font-weight:500;display:flex;gap:10px"><input type="checkbox" name="${key}" ${cur ? '' : 'checked'}> <span style="flex:1">${label}: <b>${esc(val)}</b>${cur ? ` <span class="muted">(currently ${esc(cur)})</span>` : ''}</span></label>` : '';
    openModal(`<form class="dialog narrow" id="bcForm"><div class="dh"><h2>Product found</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">From ${esc(r.source)}, a free product database. Tick what to copy into this item.</p>
        ${row('name', 'Name', r.title, a.name)}${row('brand', 'Brand', r.brand, a.brand)}${row('model', 'Model', r.model, a.model)}
        ${r.category ? `<p class="s3 faint" style="margin:0">Their category: ${esc(r.category)}</p>` : ''}</div>
      <div class="df"><button type="button" class="btn" data-action="close">Close</button><button class="btn primary" type="submit">Copy to item</button></div></form>`);
    $('#bcForm').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target, patch = { id: a.id };
      if (f.name && f.name.checked) patch.name = r.title;
      if (f.brand && f.brand.checked) patch.brand = r.brand;
      if (f.model && f.model.checked) patch.model = r.model;
      if (Object.keys(patch).length > 1) await run(() => keep.saveAsset(patch), 'Copied');
      closeModal(); await refresh();
    };
  }

  async function readLabel(a, file) {
    openModal(`<div class="dialog narrow"><div class="dh"><h2>Reading label…</h2></div><div class="db"><p class="s3 muted" style="margin:0">Reading the text on this PC (nothing is uploaded).</p></div></div>`);
    let r;
    try { r = await keep.readLabel(a.id, file); }
    catch (ex) { closeModal(); toast('⚠ ' + ex.message, 6000); return; }
    const serial = r.serial || r.imei;
    const row = (key, label, val, cur) => val ? `<label class="switch s3" style="font-weight:500;display:flex;gap:10px"><input type="checkbox" name="${key}" ${cur ? '' : 'checked'}> <span style="flex:1">${label}: <b class="mono">${esc(val)}</b>${cur ? ` <span class="muted">(currently ${esc(cur)})</span>` : ''}</span></label>` : '';
    openModal(`<form class="dialog narrow" id="lblForm"><div class="dh"><h2>Label details</h2></div>
      <div class="db">${serial || r.model ? '<p class="s3 muted" style="margin:0">Tick what to copy into this item, and check it against the label: reading isn\'t always perfect (0 and O, 1 and I are easily mixed up).</p>' : '<p class="s3" style="margin:0">Couldn\'t find a serial or model number. Try a sharper, straight-on photo of the label in good light, filling most of the picture.</p>'}
        ${row('serial', r.serial ? 'Serial number' : 'Serial number (IMEI)', serial, a.serial)}${row('model', 'Model', r.model, a.model)}
        <details class="s3"><summary class="muted" style="cursor:pointer">Text found on the label</summary><pre style="white-space:pre-wrap;font-size:12px;max-height:200px;overflow:auto">${esc(r.text)}</pre></details></div>
      <div class="df"><button type="button" class="btn" data-action="close">Close</button>${serial || r.model ? '<button class="btn primary" type="submit">Copy to item</button>' : ''}</div></form>`);
    const f = $('#lblForm');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const patch = { id: a.id };
      if (f.serial && f.serial.checked) patch.serial = serial;
      if (f.model && f.model.checked) patch.model = r.model;
      if (Object.keys(patch).length === 1) { closeModal(); return; }
      await run(() => keep.saveAsset(patch), 'Label details copied'); closeModal(); await refresh();
    };
  }

  async function readReceipt(a, file) {
    openModal(`<div class="dialog narrow"><div class="dh"><h2>Reading receipt…</h2></div><div class="db"><p class="s3 muted" style="margin:0">Reading the text on this PC (nothing is uploaded). This takes a few seconds the first time.</p></div></div>`);
    let r;
    try { r = await keep.readReceipt(a.id, file); }
    catch (ex) { closeModal(); toast('⚠ ' + ex.message, 6000); return; }
    const row = (key, label, val, shown, cur) => val ? `<label class="switch s3" style="font-weight:500;display:flex;gap:10px"><input type="checkbox" name="${key}" ${cur ? '' : 'checked'}> <span style="flex:1">${label}: <b>${esc(shown)}</b>${cur ? ` <span class="muted">(currently ${esc(cur)})</span>` : ''}</span></label>` : '';
    const found = r.shop || r.date || r.total !== null;
    openModal(`<form class="dialog narrow" id="ocrForm"><div class="dh"><h2>Receipt details</h2></div>
      <div class="db">${found ? '<p class="s3 muted" style="margin:0">Tick what to copy into this item. Check them against the receipt: reading isn\'t always perfect.</p>' : '<p class="s3" style="margin:0">Couldn\'t find a shop, date or total. A sharper, straight-on photo in good light usually helps.</p>'}
        ${row('supplier', 'Bought from', r.shop, r.shop, a.supplier)}
        ${row('purchaseDate', 'Bought on', r.date, r.date ? ukDate(r.date) : '', a.purchaseDate ? ukDate(a.purchaseDate) : '')}
        ${row('purchasePrice', 'Price paid', r.total !== null, r.total !== null ? money(r.total) : '', a.purchasePrice !== null && a.purchasePrice !== undefined ? money(a.purchasePrice) : '')}
        <details class="s3"><summary class="muted" style="cursor:pointer">Text found on the receipt</summary><pre style="white-space:pre-wrap;font-size:12px;max-height:200px;overflow:auto">${esc(r.text)}</pre></details></div>
      <div class="df"><button type="button" class="btn" data-action="close">Close</button>${found ? '<button class="btn primary" type="submit">Copy to item</button>' : ''}</div></form>`);
    const f = $('#ocrForm');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const patch = { id: a.id };
      if (f.supplier && f.supplier.checked) patch.supplier = r.shop;
      if (f.purchaseDate && f.purchaseDate.checked) patch.purchaseDate = r.date;
      if (f.purchasePrice && f.purchasePrice.checked) patch.purchasePrice = r.total;
      if (Object.keys(patch).length === 1) { closeModal(); return; }
      await run(() => keep.saveAsset(patch), 'Receipt details copied'); closeModal(); await refresh();
    };
  }

  // ---------- vault screen ----------
  function viewVault() {
    const sec = state.snap.security;
    if (!sec.vault.exists) return `<div class="head"><h1>Vault</h1></div>
      <div class="card" style="max-width:640px"><h2>${icon('lock')}A second lock for sensitive things</h2>
        <p class="muted">The vault keeps chosen items and single files (ID scans, logbooks, valuables) behind a separate PIN, on top of OpenSafe's password. Vault items stay hidden from lists, reports and the phone until you open the vault.</p>
        ${sec.encrypted ? '<button class="btn primary" data-action="vaultSetup">Set up the vault…</button>' : '<p class="note">Turn on password protection first, in <a href="#" data-nav="settings">Settings</a>. The vault needs it.</p>'}</div>`;
    if (!sec.vault.unlocked) {
      return `<div class="head"><h1>Vault</h1></div>
      <div class="card pinbox"><h2>${icon('lock')}The vault is locked</h2>
        <p class="muted">Enter your vault PIN to see the items and files you keep in it.</p>
        <form id="vaultForm" style="display:grid;gap:12px"><input name="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8" placeholder="PIN" aria-label="Vault PIN">
        <div class="err" id="vaultErr"></div>
        <button class="btn primary" type="submit">Unlock vault</button></form>
        <p style="margin-top:12px"><button class="linkbtn" data-action="vaultForgot">Forgotten your PIN?</button></p></div>`;
    }
    const items = state.snap.data.assets.filter(a => a.inVault);
    const files = [];
    for (const a of state.snap.data.assets) if (!a.inVault) for (const r of [...a.photos, ...a.documents]) if (r.vaultFile) files.push({ a, r });
    return `<div class="head"><h1>Vault</h1><span class="sub">open</span><span class="spacer"></span><button class="btn" data-action="vaultLock">${icon('lock')}Lock vault</button></div>
      <p class="muted" style="margin-top:-8px">Vault items and files have their own encryption key. They're hidden, and left out of totals and reports, whenever the vault is locked. It locks when you close or lock OpenSafe.</p>
      <div class="card" style="margin-bottom:16px"><h2>Items in the vault (${items.length})</h2>
        ${items.length ? `<div class="rows">${items.map(a => `<div class="rowi" data-open="${a.id}">${thumb(a)}<div style="flex:1"><div class="name">${esc(a.name)}</div><div class="meta">${esc([a.category, a.location].filter(Boolean).join(' · '))}</div></div><span class="meta">${value(a) ? money(value(a)) : ''}</span></div>`).join('')}</div>`
          : '<div class="muted">None yet. Open an item and choose <b>More → Move to the vault</b>.</div>'}</div>
      <div class="card"><h2>Single files in the vault (${files.length})</h2>
        ${files.length ? `<div class="rows">${files.map(({ a, r }) => `<div class="rowi" data-open="${a.id}" data-opentab="${a.photos.includes(r) ? 'photos' : 'docs'}"><span style="flex:1"><b>${esc(r.name)}</b> <span class="meta">in ${esc(a.name)}</span></span><span class="pill vault">🔒</span></div>`).join('')}</div>`
          : '<div class="muted">None yet. On an item\'s Photos or Documents tab, choose <b>To vault</b> on a file, such as an ID scan, a logbook or a receipt.</div>'}</div>`;
  }

  // ---------- security modals ----------
  function secModal(title, bodyHtml, submitLabel, onSubmit) {
    openModal(`<form class="dialog narrow" id="secForm" novalidate><div class="dh"><h2>${title}</h2></div>
      <div class="db">${bodyHtml}<div class="err" id="secErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button type="submit" class="btn primary">${submitLabel}</button></div></form>`);
    $('#secForm').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      busy(f, true, 'Working…');
      try { await onSubmit(f); } catch (ex) { $('#secErr').textContent = ex.message; busy(f, false); }
    };
  }
  const pwField = (name, label, auto = 'new-password') => `<label class="f s3">${label}<input name="${name}" type="password" autocomplete="${auto}"></label>`;
  const pinField = (name, label) => `<label class="f">${label}<input name="${name}" type="password" inputmode="numeric" maxlength="8" autocomplete="off"></label>`;

  function showRecoveryKey(rk, intro) {
    openModal(`<div class="dialog narrow"><div class="dh"><h2>Your recovery key</h2></div>
      <div class="db"><p class="s3" style="margin:0">${intro} <b>Write it down or save it now. It won't be shown again.</b></p>
      <div class="rk">${esc(rk)}</div>
      <p class="s3 muted" style="margin:0">Keep it somewhere safe and away from this PC: printed in a drawer, or on a USB stick. If you forget your password <i>and</i> lose this key, nobody can open your data, not even with OpenSafe's help.</p>
      <div class="s3" style="display:flex;gap:8px"><button class="btn" data-action="rkCopy">Copy</button><button class="btn" data-action="rkSave">Save to a file…</button></div>
      <label class="switch s3" style="font-weight:500"><input type="checkbox" id="rkOk"> I've saved my recovery key somewhere safe</label></div>
      <div class="df"><button class="btn primary" id="rkDone" disabled data-action="rkDone">Done</button></div></div>`);
    state.rk = rk;
    $('#rkOk').onchange = (e) => { $('#rkDone').disabled = !e.target.checked; };
  }

  function autoBackupCard() {
    const ab = state.snap.data.settings.autoBackup || {};
    const when = ab.last ? new Date(ab.last).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'never';
    return `<div class="card"><h2>Automatic backups</h2>
      <p class="muted">A full backup, with photos and documents, made by itself to a folder you choose: ideally OneDrive or a USB stick, so it's safe if this laptop fails. ${state.snap.security.encrypted ? 'Backups stay encrypted.' : ''}</p>
      <label class="switch" style="font-weight:500"><input type="checkbox" id="abOn" ${ab.enabled ? 'checked' : ''}> Back up automatically</label>
      <div style="display:grid;grid-template-columns:1fr auto;gap:8px;margin:10px 0">
        <input id="abFolder" readonly value="${esc(ab.folder || '')}" placeholder="No folder chosen"><button class="btn" data-action="abFolder">Choose folder…</button></div>
      <div style="display:flex;gap:10px;align-items:end;flex-wrap:wrap">
        <label class="f">How often<select id="abEvery">${[['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month']].map(([v, l]) => opt(v, l, ab.every || 'weekly')).join('')}</select></label>
        <label class="f">Keep the newest<select id="abKeep">${[3, 5, 10, 20].map(n => opt(String(n), n + ' backups', String(ab.keep || 5))).join('')}</select></label>
        <button class="btn" data-action="abSave">Save</button><button class="btn" data-action="abNow" ${ab.folder ? '' : 'disabled'}>Back up now</button></div>
      <p class="muted" style="margin-bottom:0">Last automatic backup: <b>${esc(when)}</b>${ab.lastError ? `<br><span style="color:var(--bad)">Last attempt failed: ${esc(ab.lastError)}</span>` : ''}</p>
      <p class="faint" style="margin:4px 0 0">Backups run while OpenSafe is open (and unlocked). Older ones in the folder are removed automatically.</p></div>`;
  }

  function kinCard() {
    const k = (state.snap.data && state.snap.data.kinPack) || {};
    return `<div class="card tile" id="kinCard"><h2>${icon('lock')}If something happens to me</h2>
      <p class="muted">A locked file for your next of kin: a letter from you, who to contact, your insurance, your valuable things and the documents you choose. It opens in any web browser with a passphrase you give them.</p>
      ${k.madeAt ? `<p class="faint" style="margin:0 0 8px">Last made ${esc(new Date(k.madeAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }))}. Make a new one when things change.</p>` : ''}
      <div class="acts"><button class="btn primary" data-action="kinOpen">${k.madeAt ? 'Make a new pack…' : 'Make the pack…'}</button></div></div>`;
  }
  function watchCard() {
    const w = state.snap.watch || {};
    const when = (t) => t ? new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    if (!w.folder) return `<div class="card tile adv" id="watchCard"><h2>${icon('folder')}Watch a folder</h2>
      <p class="muted">Anything saved into a folder you choose (your scanner's folder, or a folder you save emails and downloads into) is added to OpenSafe by itself, then moved into an <b>Added to OpenSafe</b> folder inside it.</p>
      <div class="acts"><button class="btn primary" data-action="watchChoose" data-kind="document">${icon('letter')}Watch a folder for Documents…</button><button class="btn" data-action="watchChoose" data-kind="data">${icon('mail')}For Emails…</button></div></div>`;
    return `<div class="card tile adv" id="watchCard"><h2>${icon('folder')}Watch a folder</h2>
      <p style="margin:0 0 6px">${w.lastError ? `<span style="color:var(--bad)">${icon('alert')}${esc(w.lastError)}</span>` : `${icon('check')}Watching: new files go to <b>${w.kind === 'data' ? 'Emails' : 'Documents'}</b>`}</p>
      <p class="muted small" style="margin:0"><span class="mono">${esc(w.folder)}</span>${w.added ? `<br>${w.added} added so far${w.lastName ? `, last: ${esc(w.lastName)} (${esc(when(w.lastAt))})` : ''}` : ''}</p>
      <p class="faint" style="margin:8px 0 0">Each file becomes its own ${w.kind === 'data' ? 'entry' : 'document'}. A file already in OpenSafe is just moved aside. While OpenSafe is locked or closed, files wait in the folder. This setting is for this PC only.</p>
      <div class="acts"><button class="btn" data-action="watchChoose" data-kind="${w.kind === 'data' ? 'data' : 'document'}">Change folder…</button><button class="btn ghost" data-action="watchStop">Stop watching</button></div></div>`;
  }
  function syncCard() {
    const y = state.snap.sync || {};
    const when = (t) => t ? new Date(t).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '';
    if (!y.enabled) {
      return `<div class="card tile adv" id="syncCard"><h2>${icon('copy')}Two PCs</h2>
        <p class="muted">Use OpenSafe on two PCs (say a laptop and a desktop) and keep them the same, through a folder both can see, such as OneDrive. Choose the same folder on each PC.</p>
        <p class="faint" style="margin-top:0">The whole inventory is handed over, not mixed: the PC with the newest changes wins. If both were changed, OpenSafe asks which to keep and saves the other as a backup. ${state.snap.security.encrypted ? 'With password protection on, the copy in the folder stays encrypted, and both PCs use the same password.' : '<b>Turn on password protection first</b>, so the copy in the folder is encrypted.'}</p>
        <div class="acts"><button class="btn primary" data-action="syncChoose">${icon('folder')}Choose shared folder…</button></div></div>`;
    }
    const r = y.remote;
    const line = y.conflict ? `<span style="color:var(--bad)">${icon('alert')}Both PCs were changed. Choose which copy to keep.</span>`
      : y.lastError ? `<span style="color:var(--bad)">${icon('alert')}${esc(y.lastError)}</span>`
      : y.dirty ? `${icon('upload')}Changes on this PC are being copied to the folder…`
      : r && r.inStep ? `${icon('check')}In step${r.mine ? '' : ` with <b>${esc(r.by || 'your other PC')}</b>`}` : 'Checking…';
    return `<div class="card tile adv" id="syncCard"><h2>${icon('copy')}Two PCs</h2>
      <p style="margin:0 0 6px">${line}</p>
      <p class="muted small" style="margin:0">Shared folder: <span class="mono">${esc(y.folder)}</span><br>This PC: <b>${esc(y.device || '')}</b>${y.lastSyncAt ? ` · last ${y.lastAction === 'pull' ? 'updated from the folder' : 'copied to the folder'} ${esc(when(y.lastSyncAt))}` : ''}${r && !r.mine ? `<br>Newest copy in the folder: from <b>${esc(r.by || '')}</b>, ${esc(when(r.at))}` : ''}</p>
      <p class="faint" style="margin:8px 0 0">OpenSafe checks every 90 seconds while it's open, and when it starts and closes. Settings are shared too, so pick an automatic-backup folder that exists on both PCs.</p>
      <div class="acts">${y.conflict ? `<button class="btn primary" data-action="syncResolve">Choose which copy…</button>` : `<button class="btn" data-action="syncNow">${icon('copy')}Check now</button>`}<button class="btn ghost" data-action="syncStop">Stop keeping in step</button></div></div>`;
  }

  function securityCard() {
    const sec = state.snap.security;
    if (!sec.encrypted) {
      return `<div class="card"><h2>Password protection</h2>
        <p class="muted">Off. Anyone who can use this Windows account can open OpenSafe and read its files.</p>
        <p>Turning it on encrypts your items, photos, receipts and daily backups with AES-256. OpenSafe will ask for your password each time it opens. You'll also get a recovery key for if you forget the password.</p>
        <button class="btn primary" data-action="secEnable">Turn on password protection…</button></div>`;
    }
    const v = sec.vault;
    return `<div class="card"><h2>Password protection</h2>
      <p><span class="pill good">On</span> Your items, photos, receipts and daily backups are encrypted.</p>
      <div class="secrow"><span>Lock OpenSafe now</span><button class="btn small" data-action="lockApp">${icon('lock')}Lock</button></div>
      <div class="secrow"><span>Change password</span><button class="btn small" data-action="secChangePw">Change…</button></div>
      <div class="secrow"><span>Make a new recovery key <span class="faint">(the old one stops working)</span></span><button class="btn small" data-action="secNewRk">New key…</button></div>
      <div class="secrow"><span>Turn off password protection</span><button class="btn small danger" data-action="secDisable">Turn off…</button></div>
      <h2 style="margin-top:18px">Vault</h2>
      ${!v.exists ? `<p class="muted">Keep sensitive items or single files (ID scans, logbooks, valuables) behind a separate PIN.</p><button class="btn" data-action="vaultSetup">Set up the vault…</button>`
      : `<div class="secrow"><span>Vault is <b>${v.unlocked ? 'open' : 'locked'}</b></span><button class="btn small" data-nav="vault">Go to vault</button></div>
         <div class="secrow"><span>Change vault PIN</span><button class="btn small" data-action="vaultChangePin">Change…</button></div>
         <div class="secrow"><span>Remove the vault <span class="faint">(it must be empty)</span></span><button class="btn small danger" data-action="vaultRemove">Remove…</button></div>`}
      </div>`;
  }
  function go(view, extra = {}) {
    if (vstate.id) libViewClose();
    Object.assign(state, { view }, extra);
    if (view !== 'item') state.itemId = null;
    render();
    $('#view').scrollTop = 0;
  }
  function asset(id) { return state.snap.data.assets.find(a => a.id === id); }
  function dueText(n) {
    if (n < 0) return `${-n} day${n === -1 ? '' : 's'} overdue`;
    if (n === 0) return 'due today';
    return `in ${n} day${n === 1 ? '' : 's'}`;
  }
  function dueSoon(d) {
    const n = Math.round((Date.parse(d + 'T00:00:00Z') - Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())) / 864e5);
    if (n < 0) return ` <span class="pill bad">${dueText(n)}</span>`;
    if (n <= state.snap.data.settings.reminderDays) return ` <span class="pill warn">${dueText(n)}</span>`;
    return '';
  }
  function warrantyPill(a) {
    if (!a.warrantyExpiry) return '';
    const n = Math.round((Date.parse(a.warrantyExpiry + 'T00:00:00Z') - Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())) / 864e5);
    if (n < 0) return '<span class="pill">Warranty ended</span>';
    if (n <= state.snap.data.settings.reminderDays) return `<span class="pill warn">Warranty ${dueText(n)}</span>`;
    return '<span class="pill good">Under warranty</span>';
  }
  const cover = (a) => a.photos.find(p => !p.locked) || null;
  function thumb(a, cls = 'thumb') {
    const p = cover(a);
    return p ? `<img class="${cls}" src="${img(a, p)}" alt="" loading="lazy">` : `<div class="${cls} ph">▣</div>`;
  }
  const vaultPill = (a) => a.inVault ? `<span class="pill vault">${icon('lock')}Vault</span>` : '';

  // ---------- Documents and Emails ----------
  // Documents: scanned letters and papers. Emails: saved emails (.eml, .msg, .mbox), plus any other files kept there ("Other files").
  // (Emails is stored as the kind 'data', its name before 2.68.)
  const LIB = {
    docs: { kind: 'document', title: 'Documents', one: 'document', many: 'documents', add: 'Add document…' },
    files: { kind: 'data', title: 'Emails', one: 'file', many: 'files', add: 'Add files…' }
  };
  const isMail = (e) => !!e.email || (e.files || []).some(f => /\.(eml|msg)$/i.test(f.name));
  /** The entries a page lists: on Emails, either the emails or the other files, by the tab that's open. */
  const libPageEntries = (kind) => { const all = libEntries(kind); if (kind !== 'data' || state.view !== 'files') return all; return state.mailTab === 'other' ? all.filter(e => !isMail(e)) : all.filter(isMail); };
  const libKindPage = (kind) => kind === 'data' || kind === 'email' ? 'files' : 'docs';
  const libEntries = (kind) => (state.snap.data.library || []).filter(e => e.kind === kind);
  const libEntry = (id) => (state.snap.data.library || []).find(e => e.id === id);
  const fileSize = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' bytes';
  const fileKind = (name) => {
    const x = (name.match(/\.([^.]+)$/) || [, ''])[1].toLowerCase();
    if (x === 'pdf') return ['PDF', 'file'];
    if (['eml', 'msg'].includes(x)) return ['Email', 'mail'];
    if (['doc', 'docx', 'odt', 'rtf', 'txt', 'md'].includes(x)) return ['Document', 'letter'];
    if (['xls', 'xlsx', 'ods', 'csv'].includes(x)) return ['Spreadsheet', 'sheet'];
    if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'bmp', 'tif', 'tiff'].includes(x)) return ['Photo', 'image'];
    if (['mp4', 'mov', 'm4v', 'webm', 'avi', 'mkv', '3gp'].includes(x)) return ['Video', 'video'];
    if (['zip', '7z', 'rar'].includes(x)) return ['Archive', 'box'];
    return [x ? x.toUpperCase() : 'File', 'file'];
  };
  const previewable = (name) => /\.(pdf|jpe?g|png|webp|gif)$/i.test(name);
  state.libThumbs = state.libThumbs || {};
  function libThumb(e, cls = 'lthumb') {
    const f = e.files.find(x => previewable(x.name));
    if (!f) { const k = fileKind((e.files[0] || { name: '' }).name); return e.files.length ? `<div class="${cls} ph">${icon(k[1])}</div>` : `<div class="${cls} ph none" title="${e.call ? 'A phone call' : 'No files'}">${icon(e.call ? 'phone' : e.sent ? 'upload' : 'letter')}</div>`; }
    const t = state.libThumbs[f.id];
    if (t) return `<img class="${cls}" src="${t}" alt="">`;
    return `<div class="${cls} ph" data-libthumb="${esc(e.id)}" data-libfile="${esc(f.id)}">${icon(fileKind(f.name)[1])}</div>`;
  }
  // Load previews for whatever is on screen (a few at a time).
  async function loadLibThumbs() {
    const todo = $$('[data-libthumb]').slice(0, 40);
    for (const el of todo) {
      const id = el.dataset.libthumb, fid = el.dataset.libfile;
      if (state.libThumbs[fid] === undefined) {
        state.libThumbs[fid] = null;
        try { state.libThumbs[fid] = await keep.libPreview(id, fid); } catch (_) { state.libThumbs[fid] = null; }
      }
      const url = state.libThumbs[fid];
      for (const t of $$(`[data-libfile="${CSS.escape(fid)}"]`)) if (url) { const im = document.createElement('img'); im.className = t.className.replace(/\bph\b/, '').trim(); im.src = url; im.alt = ''; t.replaceWith(im); }
    }
  }
  function libFiltered(kind) {
    const f = state.lf || {};
    let list = libPageEntries(kind);
    if (f.att === 'yes') list = list.filter(e => e.email && e.email.atts); else if (f.att === 'no') list = list.filter(e => !(e.email && e.email.atts));
    if (f.q && state.libHits) list = list.filter(e => state.libHits.has(e.id));
    if (kind === 'document' && f.type) list = list.filter(e => e.docType === f.type);
    if (kind === 'data' && f.folder) list = list.filter(e => (f.folder === '(none)' ? !e.folder : e.folder === f.folder));
    if (f.vault === 'only') list = list.filter(e => e.inVault);
    if (f.from) list = list.filter(e => (e.from || '').toLowerCase() === f.from.toLowerCase());
    if (f.tag) list = list.filter(e => (e.tags || []).some(t => t.toLowerCase() === f.tag.toLowerCase()));
    if (f.caseName) list = list.filter(e => f.caseName === '(none)' ? !e.caseName : (e.caseName || '').toLowerCase() === f.caseName.toLowerCase());
    if (f.when) { const t = new Date(), y = t.getFullYear(), d = (n) => new Date(t.getTime() - n * 864e5).toISOString().slice(0, 10);
      const since = f.when === '30d' ? d(30) : f.when === '90d' ? d(90) : f.when === '12m' ? d(365) : f.when === 'year' ? y + '-01-01' : f.when === 'lastyear' ? (y - 1) + '-01-01' : '';
      const until = f.when === 'lastyear' ? (y - 1) + '-12-31' : '9999';
      list = list.filter(e => { const w = onDate(e); return w >= since && w <= until; }); }
    if (f.sent === 'sent') list = list.filter(e => e.sent); else if (f.sent === 'waiting') { const rs = state.snap.data.libReplies || {}; list = list.filter(e => e.sent && rs[e.id] && !rs[e.id].replied); }
    const by = f.sort || 'added';
    const key = (e) => by === 'title' ? e.title.toLowerCase() : by === 'date' ? onDate(e) : e.createdAt;
    list.sort((a, b) => by === 'title' ? key(a).localeCompare(key(b), 'en-GB') : key(b).localeCompare(key(a)));
    return list;
  }
  function viewLibrary(page, bare) {
    if (page === 'files' && !bare) return viewEmails();
    const L = LIB[page], kind = L.kind;
    const all = libPageEntries(kind);
    if (state.lfPage !== page) { state.lf = { sort: 'added' }; state.libHits = null; state.lfPage = page; }
    const f = state.lf;
    const binN = (state.snap.data.libBin || []).filter(b => b.kind === kind).length;
    const vaultLocked = state.snap.security.vault.exists && !state.snap.security.vault.unlocked;
    const head = bare ? '' : `<div class="head"><h1>${L.title}</h1><span class="sub">${all.length} ${all.length === 1 ? L.one : L.many}</span><span class="spacer"></span>
      <button class="btn askbtn" data-action="libAsk" title="Ask anything about your papers, items and projects">${icon('users')}Ask the secretary…</button>
      ${dd('More', [kind === 'document' && { label: 'New case…', action: 'libCaseNew', icon: 'clipboard' }, kind === 'document' && { label: 'Log a phone call…', action: 'libCallNew', icon: 'phone' }, kind === 'document' && '-',
        kind === 'document' && { label: 'Scan from a scanner on this PC…', action: 'scanPc', icon: 'scan' },
        { label: 'Find documents on this PC…', action: 'pcFind', icon: 'search' },
        { label: `Add a folder of ${kind === 'data' ? 'files' : 'documents'} from the PC…`, action: 'libAddFolder', data: { kind }, icon: 'folder' },
        { label: 'Import emails from a mailbox file (.mbox)…', action: 'mboxImport', data: { kind }, icon: 'mail' }, binN && '-', binN && { label: `Deleted (${binN})`, action: 'libBin', data: { kind }, icon: 'trash' }])}
      <button class="btn primary" data-action="libAdd" data-kind="${kind}">${icon('plus')}${L.add}</button></div>`;
    const intro = kind === 'document'
      ? `<p class="lead">Keep an electronic copy of important letters and papers: bills, bank and pension letters, medical and legal letters, certificates. OpenSafe reads the words in them so you can search, and you can set a "reply by" date to get a reminder.</p>`
      : `<p class="lead">Other files kept with your emails, such as PDFs, Word and Excel files and photos. OpenSafe reads the words in most of them so you can search. Letters and papers belong in <a href="#" data-nav="docs">Documents</a>.</p>`;
    if (!all.length) return head + intro + `<div class="card empty droplib" id="libDrop" style="max-width:760px">
        <p style="margin-top:0"><b>Nothing here yet.</b> Drag files anywhere on this page, or use <b>${L.add}</b>.</p>
        ${kind === 'document' ? `<p class="muted" style="margin-bottom:0">${icon('phone')}To scan a paper letter, use OpenSafe Capture on your phone: tap <b>Scan → Scan a document</b>, photograph each page, then <b>Export to PC</b> and import the file here (<b>Phone app → Import from phone…</b>). Each scan becomes one PDF, and its words are read on this PC.</p>` : `<p class="muted" style="margin-bottom:0">To keep an email, drag it from your email program onto this page, or save it as a file first (in Outlook: <b>File → Save As</b>, or drag the email to a folder) and add that file here. The text of .eml emails can be searched; .msg files are stored but not searched.</p>`}
        ${vaultLocked ? `<p class="note" style="margin-bottom:0">Some ${L.many} may be in the vault. <a href="#" data-nav="vault">Unlock the vault</a> to see them.</p>` : ''}</div>`;
    const types = state.snap.lists.libraryTypes || [];
    const folders = [...new Set(all.map(e => e.folder).filter(Boolean))].sort();
    const reading = all.reduce((n, e) => n + (e.textPending || 0), 0);
    return head + `<div id="savedBar">${savedBarHtml(kind)}</div>` + `<div class="libbar">
        <div class="sidesearch libsearch">${icon('search')}<input id="libQ" type="search" placeholder="Search titles, senders, references and the words inside" value="${esc(f.q || '')}" autocomplete="off"></div>
        <div class="chips">${kind === 'document'
          ? chip('Type', 'type', f.type || '', [['', 'All types'], ...types.filter(t => all.some(e => e.docType === t)).map(t => [t, t])], '', false, 'setLF')
          : chip('Folder', 'folder', f.folder || '', [['', 'All folders'], ...folders.map(x => [x, x]), ...(all.some(e => !e.folder) ? [['(none)', 'No folder']] : [])], '', false, 'setLF')}
        ${libExtraChips(all, f)}
        ${chip('Sort', 'sort', f.sort || 'added', [['added', 'Newest added'], ['date', kind === 'document' ? 'Date on the letter' : 'Date'], ['title', 'Title A–Z']], 'added', true, 'setLF')}</div>
      </div>
      ${reading ? `<p class="faint small" style="margin:-6px 0 10px">${icon('search')}Reading the words in ${reading} file${reading === 1 ? '' : 's'}… They can be searched once this finishes.</p>` : ''}
      ${vaultLocked ? `<p class="faint small" style="margin:-6px 0 10px">${icon('lock')}Anything in the vault is hidden. <a href="#" data-nav="vault">Unlock the vault</a> to see and search it.</p>` : ''}
      <div id="libList" class="droplib">${libListHtml(kind)}</div>`;
  }
  // ---------- Emails: conversations on the left, the one you pick on the right ----------
  /** The subject without Re:, Fwd: and the like (the same as mailmeta.js), so replies sit with the email they answer. */
  const mailThreadKey = (subject) => { let t = String(subject || '').trim(), was; do { was = t; t = t.replace(/^\s*((re|fw|fwd|aw|wg|sv|vs|antw|rif|tr)\s*(\[\d+\])?\s*:|\[[^\]]{1,30}\]\s*)/i, '').trim(); } while (t !== was); return t.toLowerCase().replace(/\s+/g, ' ') || '(no subject)'; };
  const mailAt = (e) => (e.email && e.email.at) || (e.docDate ? e.docDate + 'T12:00:00Z' : e.createdAt);
  /** "14:05" today, "Tue" this week, "3 Nov" this year, "3 Nov 2024" before. */
  function mailWhen(iso, long) {
    const d = new Date(iso); if (isNaN(d)) return '';
    const now = new Date(), t = (x) => x.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const hasTime = !/T12:00:00(\.000)?Z$/.test(iso) || !!long;
    if (long) return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + (hasTime && !/T12:00:00(\.000)?Z$/.test(iso) ? ' at ' + t(d) : '');
    if (d.toDateString() === now.toDateString()) return hasTime ? t(d) : 'Today';
    if (now - d < 6 * 864e5 && now > d) return d.toLocaleDateString('en-GB', { weekday: 'short' });
    return d.toLocaleDateString('en-GB', d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
  }
  /** The email's title: yours if you changed it, otherwise its subject. */
  const mailTitle = (e) => { const stem = (n) => String(n || '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim(); const sub = e.email && e.email.subject; return sub && (!e.title || e.files.some(f => stem(f.name) === e.title)) ? sub : (e.title || sub || '(no subject)'); };
  const mailWho = (e) => (e.sent ? 'Me' : '') || e.from || (e.email && e.email.addr) || 'Unknown sender';
  const mailUnreadCount = () => libEntries('data').filter(e => isMail(e) && e.seen === false).length;
  const mailFolder = (e) => e.folder === 'Emails' ? '' : (e.folder || '');
  const mailSender = (e) => e.sent ? 'Me' : (e.from || (e.email && e.email.addr) || 'Unknown sender');
  const mailFlagOf = (msgs) => msgs.some(e => e.flag === 'flag') ? 'flag' : msgs.some(e => e.flag === 'done') ? 'done' : '';
  /** The emails in the box picked on the left (All, Flagged, Done, Not in a folder, a folder or a sender). */
  function mailInBox(list) {
    const b = state.mailBox || 'all';
    if (b === 'unread') return list.filter(e => e.seen === false);
    if (b === 'flag') return list.filter(e => e.flag === 'flag');
    if (b === 'done') return list.filter(e => e.flag === 'done');
    if (b === 'none') return list.filter(e => !mailFolder(e));
    if (b.startsWith('f:')) { const f = b.slice(2); return list.filter(e => mailFolder(e) === f || mailFolder(e).startsWith(f + ' / ')); }
    if (b.startsWith('s:')) { const s = b.slice(2).toLowerCase(); return list.filter(e => mailSender(e).toLowerCase() === s); }
    return list;
  }
  const MAIL_SORTS = [['new', 'Newest first'], ['old', 'Oldest first'], ['sender', 'Sender A–Z'], ['subject', 'Subject A–Z'], ['atts', 'Most attachments']];
  function mailThreads() {
    const groups = new Map();
    for (const e of mailInBox(libFiltered('data'))) {
      const k = mailThreadKey((e.email && e.email.subject) || e.title);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(e);
    }
    const out = [...groups.entries()].map(([key, msgs]) => {
      msgs.sort((a, b) => mailAt(a).localeCompare(mailAt(b)));
      const last = msgs[msgs.length - 1];
      const who = [...new Set(msgs.map(mailWho).map(x => x.split(/\s+/)[0] === 'Me' ? 'Me' : x))];
      const from = msgs.slice().reverse().find(e => !e.sent) || last;
      return { key, msgs, last, at: mailAt(last), who, sender: mailSender(from), flag: mailFlagOf(msgs), folder: mailFolder(last), atts: msgs.reduce((n, e) => n + ((e.email && e.email.atts) || 0), 0) };
    });
    const by = MAIL_SORTS.some(s => s[0] === state.lf.sort) ? state.lf.sort : 'new';
    const cmp = (a, b) => a.localeCompare(b, 'en-GB', { sensitivity: 'base' });
    if (by === 'old') out.sort((a, b) => a.at.localeCompare(b.at));
    else if (by === 'sender') out.sort((a, b) => cmp(a.sender, b.sender) || b.at.localeCompare(a.at));
    else if (by === 'subject') out.sort((a, b) => cmp(mailThreadKey(mailTitle(a.last)), mailThreadKey(mailTitle(b.last))) || b.at.localeCompare(a.at));
    else if (by === 'atts') out.sort((a, b) => (b.atts - a.atts) || b.at.localeCompare(a.at));
    else out.sort((a, b) => b.at.localeCompare(a.at));
    return out;
  }
  /** The heading a conversation sits under in the list: by date (Today, Yesterday, This week…), sender or subject letter. */
  function mailGroupOf(t, by) {
    if (by === 'sender') return t.sender;
    if (by === 'subject') { const c = mailThreadKey(mailTitle(t.last)).charAt(0).toUpperCase(); return /[A-Z]/.test(c) ? c : '#'; }
    if (by === 'atts') return t.atts ? 'With attachments' : 'No attachments';
    const d = new Date(t.at), now = new Date(); if (isNaN(d)) return 'No date';
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), diff = Math.round((day(now) - day(d)) / 864e5);
    if (diff < 0) return 'Dated in the future';
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Yesterday';
    if (diff < 7) return 'This week';
    if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()) return 'Earlier this month';
    if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('en-GB', { month: 'long' });
    return String(d.getFullYear());
  }
  // ---------- Emails, laid out like Outlook: folder pane, message list, reading pane (right, bottom or off) ----------
  const MAIL_L0 = { rail: true, railW: 220, listW: 400, listH: 300, pane: 'right', preview: true };
  const mailLayout = () => Object.assign({}, MAIL_L0, lsGet('mailLayout', {}));
  const mailLayoutSet = (patch) => lsSet('mailLayout', Object.assign(mailLayout(), patch));
  /** Exchange's long internal addresses (</o=ExchangeLabs/…>) mean nothing to a person: keep names and real addresses. */
  const mailAddrs = (s) => String(s || '').replace(/<[^<>]*>/g, (m) => m.includes('@') ? m : '').replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').trim();
  const mailUnread = (e) => isMail(e) && e.seen === false;
  /** The conversations the commands act on: the ticked ones, or the one being read. */
  function mailTargets() {
    const th = mailThreads(), keys = state.mailPicked && state.mailPicked.size ? state.mailPicked : new Set(state.mailSel ? [state.mailSel] : []);
    return th.filter(t => keys.has(t.key));
  }
  const mailTargetIds = () => mailTargets().flatMap(t => t.msgs.map(e => e.id));
  function mailListHtml(threads) {
    const anyFilter = state.lf.q || ['from', 'when', 'caseName', 'att'].some(k => state.lf[k]);
    if (!threads.length) return `<div class="mailnone faint">${anyFilter ? 'No emails match. Try fewer words or clear the filters.' : state.mailBox === 'flag' ? 'Nothing flagged. Flag an email to keep it here until it\'s done.' : state.mailBox === 'unread' ? 'Nothing unread.' : state.mailBox && state.mailBox !== 'all' ? 'No emails here.' : 'No emails yet.'}</div>`;
    const hits = state.libHits, by = state.lf.sort || 'new', L = mailLayout(), picked = state.mailPicked || new Set();
    let last = null, out = '';
    for (const t of threads.slice(0, 500)) {
      const g = mailGroupOf(t, by);
      if (g !== last) { out += `<div class="mgroup">${esc(g)}</div>`; last = g; }
      const snip = (hits && t.msgs.map(e => hits.get(e.id)).find(Boolean)) || (t.last.email && t.last.email.snippet) || '';
      const unread = t.msgs.some(mailUnread), ids = esc(JSON.stringify(t.msgs.map(e => e.id))), key = esc(t.key);
      out += `<div class="mrow${t.key === state.mailSel ? ' on' : ''}${picked.has(t.key) ? ' picked' : ''}${unread ? ' unread' : ''}${t.flag === 'done' ? ' isdone' : ''}${t.flag === 'flag' ? ' isflag' : ''}" role="option" aria-selected="${t.key === state.mailSel || picked.has(t.key)}" tabindex="${t.key === state.mailSel ? 0 : -1}" draggable="true" data-action="mailPick" data-k="${key}" data-ids="${ids}">
        <span class="mav" aria-hidden="true" style="--h:${[...t.sender].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7)}">${esc((t.sender.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1) || '@').toUpperCase())}</span>
        <button type="button" class="mtick" data-action="mailTick" data-k="${key}" title="Select" aria-label="Select this conversation" aria-pressed="${picked.has(t.key)}">${icon('check')}</button>
        <div class="mrb">
          <div class="mr1"><b class="ell">${esc(t.who.slice(-3).join(', '))}</b>${t.msgs.length > 1 ? `<span class="mcount" title="${t.msgs.length} emails">${t.msgs.length}</span>` : ''}
            <span class="mquick" data-stop="1"><button type="button" data-action="mailQuick" data-cmd="${t.flag === 'flag' ? 'unflag' : 'flag'}" data-k="${key}" title="${t.flag === 'flag' ? 'Remove the flag' : 'Flag'}">${icon('flag')}</button><button type="button" data-action="mailQuick" data-cmd="${unread ? 'read' : 'unread'}" data-k="${key}" title="${unread ? 'Mark as read' : 'Mark as unread'}">${icon('mail')}</button><button type="button" data-action="mailQuick" data-cmd="delete" data-k="${key}" title="Delete">${icon('trash')}</button></span>
            <span class="mdate">${esc(mailWhen(t.at))}</span></div>
          <div class="mr2"><span class="ell">${esc(mailTitle(t.last))}</span><span class="mmarks">${t.atts ? `<span class="mclip" title="${t.atts} attachment${t.atts === 1 ? '' : 's'}">${icon('clip')}</span>` : ''}${t.flag === 'flag' ? `<span class="mflag" title="Flagged">${icon('flag')}</span>` : t.flag === 'done' ? `<span class="mdone" title="Done">${icon('check')}</span>` : ''}</span></div>
          ${(() => { const p = (t.last.prep || {}); return p.action && MAIL_ACT[p.action] && t.flag !== 'done' ? `<div class="mract"><span class="pill warn">${esc(MAIL_ACT[p.action])}${p.deadline ? ' by ' + ukDate(p.deadline) : ''}</span></div>` : ''; })()}
          ${L.preview && snip ? `<div class="mr3">${hits && t.msgs.some(e => hits.get(e.id)) ? '…' + esc(snip) + '…' : esc(snip)}</div>` : ''}
          ${t.folder && state.mailBox !== 'f:' + t.folder || t.last.caseName ? `<div class="mr4">${t.folder && state.mailBox !== 'f:' + t.folder ? `<span class="pill" title="${esc(t.folder)}">${icon('folder')}${esc(t.folder.split(' / ').pop())}</span>` : ''}${t.last.caseName ? `<span class="pill">${icon('clipboard')}${esc(t.last.caseName)}</span>` : ''}</div>` : ''}</div></div>`;
    }
    return out + (threads.length > 500 ? `<div class="mailnone faint">Showing 500 conversations. Search or pick a folder to find the others.</div>` : '');
  }
  const mailFolderList = () => [...new Set(libEntries('data').filter(isMail).map(mailFolder).filter(Boolean).concat((state.snap.data.libFolderList || []).filter(f => f.kind === 'data').map(f => f.path)))].sort((a, b) => a.localeCompare(b, 'en-GB'));
  const mailMoveItems = () => [{ head: 'Move to a folder' }, ...mailFolderList().map(f => ({ label: f, action: 'mailCmd', icon: 'folder', data: { cmd: 'move', folder: f } })),
    { label: 'New folder…', action: 'mailCmd', icon: 'plus', data: { cmd: 'newfolder' } }, { label: 'Not in a folder', action: 'mailCmd', icon: 'mail', data: { cmd: 'move', folder: '' } },
    '-', { label: 'Move to Documents (as letters)', action: 'mailCmd', icon: 'letter', data: { cmd: 'todocs' } }];
  const MAIL_ACT = { reply: 'Reply needed', 'send something': 'Send something', pay: 'Pay', 'phone them': 'Phone them', 'go to an appointment': 'Appointment' };
  /** What the secretary made of the newest email it has read in this conversation, with one-click actions. */
  function mailSecHtml(t) {
    const ai = (state.snap.data.settings.ai || {}).on;
    const e = t.msgs.slice().reverse().find(x => x.prep && (x.prep.summary || x.prep.error)) || t.msgs[t.msgs.length - 1];
    const p = e.prep || {}, ids = JSON.stringify(t.msgs.map(x => x.id));
    const now = state.inboxNow && t.msgs.some(x => x.id === state.inboxNow.id);
    if (!p.summary) {
      if (now) return `<div class="msec busy">${icon('users')}<span>The secretary is reading this email…</span></div>`;
      if (p.error) return `<div class="msec">${icon('users')}<span>The secretary couldn't read it: ${esc(p.error)}</span><button class="btn small" data-action="ibReread" data-id="${esc(e.id)}">Try again</button></div>`;
      if (e.prepWant || e.seen === false) return ai ? `<div class="msec muted">${icon('users')}<span>Waiting for the secretary to read it.</span></div>` : '';
      return `<div class="msec muted">${icon('users')}<span>Want a summary, what to do and by when?</span><button class="btn small" data-action="mailPrep" data-id="${esc(e.id)}">Ask the secretary to read it</button></div>`;
    }
    const inCal = p.appointment && (state.snap.data.appointments || []).some(a => a.libraryId === e.id);
    return `<div class="msec card">
      <div class="msech">${icon('users')}<b>The secretary</b>${t.msgs.length > 1 && e !== t.msgs[t.msgs.length - 1] ? ` <span class="faint small">(on the email of ${esc(mailWhen(mailAt(e)))})</span>` : ''}${p.action && MAIL_ACT[p.action] ? `<span class="pill warn">${esc(MAIL_ACT[p.action])}</span>` : ''}<span class="spacer"></span><button class="btn small ghost" data-action="ibReread" data-id="${esc(e.id)}" title="Read it again">↻</button></div>
      <p class="ibsum">${esc(p.summary)}</p>${p.whatToDo ? `<p class="ibdo"><b>What to do:</b> ${esc(p.whatToDo)}</p>` : ''}
      ${p.appointment ? `<p class="ibdl">${icon('calendar')} <b>${esc(p.appointment.what || 'Appointment')}: ${ukDate(p.appointment.date)}${p.appointment.time ? ', ' + esc(p.appointment.time) + (p.appointment.endTime ? '–' + esc(p.appointment.endTime) : '') : ''}</b>${p.appointment.where ? ` <span class="meta">${esc(p.appointment.where)}</span>` : ''}</p>` : ''}
      ${p.deadline ? `<p class="ibdl">${icon('bell')} <b>By ${ukDate(p.deadline)}</b>${p.deadlineWords ? ` <span class="meta">"${esc(p.deadlineWords)}"</span>` : ''}</p>` : ''}
      <div class="ibacts">${p.deadline && e.actBy !== p.deadline ? `<button class="btn small" data-action="ibRemind" data-id="${esc(e.id)}" data-d="${esc(p.deadline)}">${icon('bell')}Remind me by ${ukDate(p.deadline)}</button>` : e.actBy ? `<span class="pill">${icon('bell')}Reminder ${ukDate(e.actBy)}</span>` : ''}
        ${p.appointment ? (inCal ? `<span class="pill good">${icon('calendar')}In your calendar</span>` : `<button class="btn small" data-action="ibAppt" data-id="${esc(e.id)}">${icon('calendar')}Add to calendar</button>`) : ''}
        ${p.caseName && !t.last.caseName ? `<button class="btn small" data-action="mailCaseTo" data-ids="${esc(ids)}" data-case="${esc(p.caseName)}">${icon('clipboard')}Put in ${esc(p.caseName)}</button>` : ''}</div>
      <p class="faint small" style="margin:6px 0 0">Written by the secretary on this PC. Check it against the email.</p></div>`;
  }
  function mailReadHtml(t, solo) {
    if (!t) return `<div class="mailempty">${icon('mail')}<p>Select an item to read</p><p class="faint small">↑ ↓ move through the list · Ctrl+click picks several · Delete deletes · Insert flags · Ctrl+Q / Ctrl+U read or unread</p></div>`;
    state.mailOpen = state.mailOpen || new Set();
    const last = t.msgs[t.msgs.length - 1];
    return `<div class="mrhead">${solo ? `<button class="btn small" data-action="mailSoloBack">${icon('back')}Back to the list</button>` : ''}
        <h2>${esc(mailTitle(last))}</h2>
        <div class="mrmeta faint">${t.flag === 'flag' ? `<span class="mflag">${icon('flag')}</span>Flagged · ` : t.flag === 'done' ? `<span class="mdone">${icon('check')}</span>Done · ` : ''}${t.msgs.length} email${t.msgs.length === 1 ? '' : 's'}${t.folder ? ` · <span title="${esc(t.folder)}">${icon('folder')}${esc(t.folder.split(' / ').pop())}</span>` : ''}${last.caseName ? ` · in the case <a href="#" data-action="libCaseOpen" data-case="${esc(last.caseName)}">${esc(last.caseName)}</a>` : ''}${last.actBy && !last.actDone ? ` · <span class="pill warn">${icon('bell')}Reply by ${ukDate(last.actBy)}</span>` : ''}
          ${t.msgs.length > 1 ? ` · <a href="#" data-action="mailAll">${t.msgs.every(e => state.mailOpen.has(e.id)) ? 'Close all' : 'Open all'}</a>` : ''}</div></div>
      ${mailSecHtml(t)}
      ${t.msgs.map((e, i) => {
        const open = state.mailOpen.has(e.id) || i === t.msgs.length - 1;
        const f = e.files.find(x => /\.(eml|msg)$/i.test(x.name)) || e.files[0];
        const em = e.email || {}, who = mailWho(e), to = mailAddrs(em.to);
        const reply = em.addr && !e.sent ? `mailto:${encodeURIComponent(em.addr)}?subject=${encodeURIComponent(/^re:/i.test(em.subject || '') ? em.subject : 'RE: ' + (em.subject || mailTitle(e)))}` : '';
        return `<div class="mmsg${open ? ' open' : ''}${e.flag === 'flag' ? ' isflag' : ''}" data-id="${esc(e.id)}">
          <div class="mmh" role="button" tabindex="0" data-action="mailToggle" data-id="${esc(e.id)}" aria-expanded="${open}">
            <span class="mav big" aria-hidden="true" style="--h:${[...mailSender(e)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 360, 7)}">${esc((who.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 1) || '@').toUpperCase())}</span>
            <div class="mmw"><div class="mmfrom"><b>${esc(who)}</b>${em.addr && em.addr !== (e.from || '').toLowerCase() ? ` <span class="faint">&lt;${esc(em.addr)}&gt;</span>` : ''}</div>
              ${open ? (to ? `<div class="faint small mmto">To: ${esc(to)}</div>` : '') : `<div class="faint small ell">${esc(em.snippet || '')}</div>`}</div>
            <div class="mmside"><span class="mmd faint small">${em.atts ? icon('clip') : ''}${e.flag === 'flag' ? `<span class="mflag">${icon('flag')}</span>` : ''}${esc(mailWhen(mailAt(e), open))}</span>
              ${open ? `<span class="mmacts" data-stop="1">${reply ? `<button type="button" class="btn small ghost" data-action="mailReply" data-href="${esc(reply)}" title="Write a reply in your email app (Outlook, Mail…)">${icon('back')}Reply</button>` : ''}
              ${dd('', [{ head: 'This email' }, { label: e.flag === 'flag' ? 'Remove the flag' : 'Flag this email', action: 'mailFlag', icon: 'flag', data: { ids: JSON.stringify([e.id]), v: e.flag === 'flag' ? '' : 'flag' } },
                { label: 'Mark as unread', action: 'mailSeen', icon: 'mail', data: { ids: JSON.stringify([e.id]), v: '' } },
                { label: 'Open on its own page', action: 'libOpen', icon: 'file', data: { lib: e.id } }, { label: 'Explain this email (secretary)', action: 'aiExplain', icon: 'users', data: { id: e.id } },
                { label: 'Make a rule for emails like this…', action: 'mailRuleNew', icon: 'check', data: { id: e.id } },
                f && { label: 'Open in Outlook or another app', action: 'mailFileOpen', icon: 'upload', data: { lib: e.id, file: f.id } }, { label: isPinned('lib', e.id) ? 'Unpin from Home' : 'Pin to Home', action: 'pinToggle', icon: 'pin', data: { type: 'lib', id: e.id } },
                '-', { label: 'Delete this email…', action: 'libDelMany', icon: 'trash', data: { ids: JSON.stringify([e.id]) } }], { cls: 'btn small ghost', iconName: 'more', title: 'More for this email' })}</span>` : ''}</div></div>
          ${open && f ? `<div class="mbody" data-lib="${esc(e.id)}" data-file="${esc(f.id)}"><div class="faint small mload">Opening…</div></div>` : ''}</div>`;
      }).join('')}`;
  }
  // ---------- Emails → Attachments: every attachment in one list, like Outlook's Files ----------
  const ATT_TYPES = [['', 'All kinds'], ['pdf', 'PDFs'], ['pic', 'Pictures'], ['doc', 'Word and text'], ['sheet', 'Spreadsheets'], ['other', 'Other']];
  const attType = (n) => { const k = fileKind(n)[0]; return k === 'PDF' ? 'pdf' : k === 'Photo' ? 'pic' : k === 'Document' ? 'doc' : k === 'Spreadsheet' ? 'sheet' : 'other'; };
  async function mailAttsLoad() { state.mailAttsBusy = true; try { state.mailAtts = await keep.mailAttachments(); } catch (e) { state.mailAtts = []; toast('⚠ ' + e.message, 5000); } state.mailAttsBusy = false; if (state.view === 'files' && state.mailBox === 'atts') render(); }
  function mailAttsHtml() {
    if (!state.mailAtts) { if (!state.mailAttsBusy) setTimeout(mailAttsLoad, 0); return `<section class="mailcol mattcol"><div class="mailempty">${icon('clip')}<p>Looking through your emails for attachments…</p></div></section>`; }
    const f = state.attF = state.attF || { type: '', from: '', q: '', kept: '' };
    const all = state.mailAtts;
    const froms = [...new Set(all.map(a => a.from).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'en-GB'));
    const q = f.q.toLowerCase();
    const list = all.filter(a => (!f.type || attType(a.name) === f.type) && (!f.from || a.from === f.from) && (!q || (a.name + ' ' + a.subject + ' ' + a.from).toLowerCase().includes(q)) && (!f.kept || (f.kept === 'no' ? !a.kept : !!a.kept)))
      .sort((a, b) => (b.at || '').localeCompare(a.at || ''));
    state.attShown = list;
    const pick = state.attPick = state.attPick || new Set(), key = (a) => a.id + '|' + a.index;
    const opt = (k, v, l) => ({ label: (String(f[k] || '') === v ? '✓ ' : '\u2003 ') + l, action: 'attF', data: { k, v } });
    const notKept = list.filter(a => !a.kept).length;
    return `<section class="mailcol mattcol" aria-label="Attachments">
      <div class="mlhead"><div class="mlt"><b>Attachments</b><span class="faint small">${list.length} of ${all.length}${notKept ? ` · ${notKept} not in Documents yet` : ''}</span></div>
        <div class="mlbar"><div class="sidesearch libsearch" style="flex:1;min-width:200px">${icon('search')}<input id="attQ" type="search" placeholder="Search names, subjects and senders" value="${esc(f.q)}" autocomplete="off"></div>
          ${dd(ATT_TYPES.find(x => x[0] === f.type)[1], ATT_TYPES.map(([v, l]) => opt('type', v, l)), { cls: 'btn small', align: 'left' })}
          ${froms.length > 1 ? dd(f.from ? 'From ' + f.from : 'From anyone', [opt('from', '', 'Anyone'), ...froms.map(x => opt('from', x, x))], { cls: 'btn small', align: 'left', scroll: true }) : ''}
          ${dd(f.kept === 'no' ? 'Not in Documents' : f.kept === 'yes' ? 'Already kept' : 'Kept or not', [opt('kept', '', 'Kept or not'), opt('kept', 'no', 'Not in Documents yet'), opt('kept', 'yes', 'Already kept somewhere')], { cls: 'btn small', align: 'left' })}
          <button class="btn small" data-action="attRefresh" title="Look again">↻</button></div>
        <div class="mlbar"><span class="faint small">${pick.size ? `${pick.size} ticked` : 'Tick some to save or add them together'}</span><span class="spacer"></span>
          <button class="btn small" data-action="attBulk" data-how="doc" ${pick.size ? '' : 'disabled'}>${icon('letter')}Add to Documents</button><button class="btn small" data-action="attBulk" data-how="save" ${pick.size ? '' : 'disabled'}>${icon('download')}Save to a folder…</button></div></div>
      <div class="maillist mattlist">${list.length ? `<table class="matt-t"><thead><tr><th><input type="checkbox" data-attall="1" aria-label="Tick all" ${list.length && list.every(a => pick.has(key(a))) ? 'checked' : ''}></th><th>Name</th><th>From</th><th>Email</th><th>Date</th><th>Kept</th><th></th></tr></thead><tbody>
        ${list.slice(0, 1000).map(a => `<tr><td><input type="checkbox" data-attpick="${esc(key(a))}" ${pick.has(key(a)) ? 'checked' : ''} aria-label="Tick ${esc(a.name)}"></td>
          <td class="ellc"><button type="button" class="matt" data-action="mailAtt" data-how="open" data-lib="${esc(a.id)}" data-file="${esc(a.fileId)}" data-i="${a.index}" title="Open ${esc(a.name)}">${icon(fileKind(a.name)[1])}<span class="ell">${esc(a.name)}</span></button><span class="faint small">${fileSize(a.size)}</span></td>
          <td class="ellc"><span class="ell">${esc(a.from)}</span></td>
          <td class="ellc"><a href="#" class="ell" data-action="attEmail" data-lib="${esc(a.id)}" title="Show the email">${esc(a.subject || '(no subject)')}</a></td>
          <td class="nowrap faint small">${esc(mailWhen(a.at || ''))}</td>
          <td>${a.kept ? `<a href="#" class="pill good" data-action="libOpen" data-lib="${esc(a.kept.id)}" title="${esc(a.kept.title)}">${icon('check')}${a.kept.kind === 'document' ? 'In Documents' : 'Kept'}</a>` : `<button class="btn small" data-action="mailAtt" data-how="doc" data-lib="${esc(a.id)}" data-file="${esc(a.fileId)}" data-i="${a.index}">${icon('letter')}Add</button>`}</td>
          <td><button class="btn small ghost iconbtn" data-action="mailAtt" data-how="save" data-lib="${esc(a.id)}" data-file="${esc(a.fileId)}" data-i="${a.index}" title="Save a copy…">${icon('download')}</button></td></tr>`).join('')}</tbody></table>`
        : `<div class="mailnone faint">${all.length ? 'No attachments match.' : 'None of your emails have attachments.'}</div>`}</div></section>`;
  }
  let attQTimer = null;
  function mailAttsWire() {
    const col = $('#view .mattcol'); if (!col) return;
    const q = $('#attQ', col); if (q) q.oninput = () => { clearTimeout(attQTimer); attQTimer = setTimeout(() => { state.attF.q = q.value; render(); const n = $('#attQ'); if (n) { n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); };
    col.onchange = (ev) => {
      const t = ev.target; state.attPick = state.attPick || new Set();
      if (t.dataset.attpick) { if (t.checked) state.attPick.add(t.dataset.attpick); else state.attPick.delete(t.dataset.attpick); }
      else if (t.dataset.attall) { for (const a of state.attShown || []) { const k = a.id + '|' + a.index; if (t.checked) state.attPick.add(k); else state.attPick.delete(k); } }
      else return;
      render();
    };
  }
  function mailRailHtml(mails, other) {
    const n = (fn) => mails.filter(fn).length, un = (fn) => mails.filter(e => fn(e) && mailUnread(e)).length;
    const b = state.mailBox || 'all';
    const box = (v, ic, label, count, unread, drop, depth, full) => `<button type="button" class="mbox${b === v ? ' on' : ''}${unread ? ' hasun' : ''}" data-action="mailBox" data-v="${esc(v)}"${drop ? ` data-fdrop="${esc(JSON.stringify(drop))}"` : ''}${depth ? ` style="padding-left:${10 + depth * 14}px"` : ''} title="${esc(full || label)}">${icon(ic)}<span class="ell">${esc(label)}</span>${unread ? `<span class="mboxu" title="${unread} unread">${unread}</span>` : count ? `<span class="mboxn">${count}</span>` : ''}</button>`;
    const folders = mailFolderList();
    const inF = (f) => (e) => mailFolder(e) === f || mailFolder(e).startsWith(f + ' / ');
    const senders = [...mails.reduce((m, e) => { const s = mailSender(e); m.set(s, (m.get(s) || 0) + 1); return m; }, new Map())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const showS = state.mailAllSenders ? senders : senders.slice(0, 8);
    return `<nav class="mrail" aria-label="Email folders">
      <div class="mrh first"><span>Favourites</span><button type="button" class="iconbtn btn ghost small" data-action="mailLayout" data-k="rail" data-v="" title="Hide the folder pane" aria-label="Hide the folder pane">${icon('back')}</button></div>
      ${box('all', 'mail', 'All emails', mails.length, un(() => true))}${box('unread', 'mail', 'Unread', 0, n(mailUnread))}${box('flag', 'flag', 'Flagged', n(e => e.flag === 'flag'), 0, { flag: 'flag' })}${box('done', 'check', 'Done', n(e => e.flag === 'done'), 0, { flag: 'done' })}${box('atts', 'clip', 'Attachments', mails.reduce((k, e) => k + ((e.email && e.email.atts) || 0), 0), 0)}
      <div class="mrh"><span>Folders</span><button type="button" class="iconbtn btn ghost small" data-action="mailNewFolder" title="New folder" aria-label="New folder">${icon('plus')}</button></div>
      ${box('none', 'mail', 'Not in a folder', n(e => !mailFolder(e)), un(e => !mailFolder(e)), { kind: 'data', folder: '' })}
      ${folders.map(f => box('f:' + f, 'folder', f.split(' / ').pop(), n(inF(f)), un(inF(f)), { kind: 'data', folder: f }, f.split(' / ').length - 1, f)).join('')}
      <button type="button" class="btn small mrsort" data-action="mailSort">${icon('folder')}Sort into folders…</button>
      ${senders.length > 1 ? `<div class="mrh"><span>Senders</span></div>${showS.map(([s, c]) => box('s:' + s, 'users', s, c, 0)).join('')}${senders.length > 8 ? `<button type="button" class="mrmore" data-action="mailSenders">${state.mailAllSenders ? 'Show fewer' : `Show all ${senders.length}`}</button>` : ''}` : ''}
      ${other.length ? `<div class="mrh"><span>Not emails</span></div><button type="button" class="mbox" data-action="mailTab" data-v="other">${icon('folder')}<span class="ell">Other files</span><span class="mboxn">${other.length}</span></button>` : ''}
    </nav>`;
  }
  function mailBoxLabel() {
    const b = state.mailBox || 'all';
    return b === 'atts' ? 'Attachments' : b === 'all' ? 'All emails' : b === 'unread' ? 'Unread' : b === 'flag' ? 'Flagged' : b === 'done' ? 'Done' : b === 'none' ? 'Not in a folder' : b.slice(2).split(' / ').pop();
  }
  function mailRibbon(binN) {
    const L = mailLayout(), sel = mailTargets(), n = sel.length, none = !n;
    const flagged = n && sel.every(t => t.flag === 'flag'), unread = sel.some(t => t.msgs.some(mailUnread));
    const b = (cmd, ic, label, title, dis, on) => `<button type="button" class="rbtn${on ? ' on' : ''}" data-action="mailCmd" data-cmd="${cmd}"${dis ? ' disabled' : ''} title="${esc(title || label)}">${icon(ic)}<span>${esc(label)}</span></button>`;
    const chk = (on, label) => (on ? '✓ ' : '  ') + label;
    return `<div class="mribbon" role="toolbar" aria-label="Email commands">
      ${L.rail ? '' : `<button type="button" class="rbtn" data-action="mailLayout" data-k="rail" data-v="1" title="Show the folder pane">${icon('folder')}<span>Folders</span></button><span class="rsep"></span>`}
      ${dd('Import emails', [{ label: 'Saved emails (.eml or .msg files)…', action: 'libAdd', data: { kind: 'email' }, icon: 'mail' }, { label: 'A mailbox file (.mbox), e.g. from Gmail…', action: 'mboxImport', data: { kind: 'data' }, icon: 'box' }, '-',
        { label: 'Find emails and papers on this PC…', action: 'pcFind', icon: 'search' }, { label: 'How do I save emails from Outlook or Gmail?', action: 'mailHow', icon: 'help' }], { cls: 'btn primary small', iconName: 'download', align: 'left' })}
      <span class="rsep"></span>
      ${b('delete', 'trash', 'Delete', n > 1 ? `Delete ${n} conversations` : 'Delete (Delete key)', none)}
      ${none ? `<button type="button" class="rbtn" disabled>${icon('folder')}<span>Move to</span></button>` : dd('Move to', mailMoveItems(), { cls: 'rbtn', iconName: 'folder', align: 'left', scroll: true })}
      ${b(flagged ? 'unflag' : 'flag', 'flag', flagged ? 'Unflag' : 'Flag', 'Flag (Insert)', none, flagged)}
      ${b('done', 'check', 'Mark done', 'Mark done', none)}
      ${b(unread ? 'read' : 'unread', 'mail', unread ? 'Mark as read' : 'Mark as unread', unread ? 'Mark as read (Ctrl+Q)' : 'Mark as unread (Ctrl+U)', none)}
      ${b('case', 'clipboard', 'Case', 'Put in a case', none)}
      ${none ? '' : dd('', [{ head: n > 1 ? `${n} conversations` : 'This conversation' }, { label: 'Flag with a reply-by date…', action: 'mailCmd', icon: 'bell', data: { cmd: 'flagdate' } }, { label: 'Link to an item…', action: 'mailCmd', icon: 'box', data: { cmd: 'link' } },
        { label: 'Keep a copy on my phone', action: 'mailCmd', icon: 'phone', data: { cmd: 'phone' } }, { label: 'Evidence PDF (with attachments)…', action: 'mailCmd', icon: 'printer', data: { cmd: 'bundle' } }, { label: 'Explain the newest email (secretary)', action: 'mailCmd', icon: 'users', data: { cmd: 'explain' } }], { cls: 'rbtn', iconName: 'more', title: 'More commands' })}
      ${n > 1 ? `<span class="rpicked">${n} selected <button type="button" class="btn small ghost" data-action="mailCmd" data-cmd="unpick">Clear</button></span>` : ''}
      <span class="rspace"></span>
      ${dd('View', [{ head: 'Layout' }, { label: chk(L.rail, 'Folder pane'), action: 'mailLayout', data: { k: 'rail', v: L.rail ? '' : '1' } }, { label: chk(L.preview, 'Preview text in the list'), action: 'mailLayout', data: { k: 'preview', v: L.preview ? '' : '1' } },
        { head: 'Reading pane' }, { label: chk(L.pane === 'right', 'Show on the right'), action: 'mailLayout', data: { k: 'pane', v: 'right' } }, { label: chk(L.pane === 'bottom', 'Show at the bottom'), action: 'mailLayout', data: { k: 'pane', v: 'bottom' } }, { label: chk(L.pane === 'off', 'Hide (open emails full size)'), action: 'mailLayout', data: { k: 'pane', v: 'off' } },
        '-', { label: 'Reset widths and layout', action: 'mailLayout', icon: 'back', data: { k: 'reset', v: '1' } }], { cls: 'rbtn', iconName: 'columns', title: 'Folder pane, reading pane and column widths' })}
      ${dd('', [{ head: 'Tidy up' }, { label: 'Rules…', action: 'mailRules', icon: 'check' }, { label: 'Run the rules now', action: 'mailRulesRun', icon: 'flag' }, { label: 'Sort emails into folders…', action: 'mailSort', icon: 'folder' }, { label: 'Find duplicates…', action: 'findDupes2', data: { scope: 'all' }, icon: 'duplicate' }, binN && { label: `Deleted (${binN})`, action: 'libBin', data: { kind: 'data' }, icon: 'trash' },
        { head: 'Add' }, { label: 'Add a folder of files from the PC…', action: 'libAddFolder', data: { kind: 'data' }, icon: 'folder' }, { label: 'Add other files (not emails)…', action: 'libAdd', data: { kind: 'data' }, icon: 'plus' }], { cls: 'rbtn', iconName: 'gear', title: 'Tidy up and add' })}
      <button class="rbtn" data-action="libAsk" title="Ask anything about your emails, papers, items and projects">${icon('users')}<span>Ask</span></button></div>`;
  }
  function viewEmails() {
    const page = 'files';
    if (state.lfPage !== page) { state.lf = { sort: 'new' }; state.libHits = null; state.lfPage = page; }
    const f = state.lf, L = mailLayout();
    const all = libEntries('data'), mails = all.filter(isMail), other = all.filter(e => !isMail(e));
    if (!state.mailTab) state.mailTab = !mails.length && other.length ? 'other' : 'mail';
    if (state.mailTab === 'other' && !other.length) state.mailTab = 'mail';
    const binN = (state.snap.data.libBin || []).filter(b => b.kind === 'data').length;
    const unread = mails.filter(mailUnread).length, flagged = mails.filter(e => e.flag === 'flag').length;
    const title = `<div class="head mailhead"><h1>Emails</h1><span class="sub">${mails.length} email${mails.length === 1 ? '' : 's'}${unread ? ` · <a href="#" data-action="mailBox" data-v="unread">${unread} unread</a>` : ''}${flagged ? ` · <a href="#" data-action="mailBox" data-v="flag">${flagged} flagged</a>` : ''}</span></div>`;
    if (state.mailTab === 'other') return title + `<div class="vtabs mailtabs"><button data-action="mailTab" data-v="mail">${icon('back')}Back to emails</button><button class="on" data-action="mailTab" data-v="other">${icon('folder')}Other files <span class="faint">${other.length}</span></button>
      <span class="spacer"></span>${dd('More', [{ label: 'Add other files…', action: 'libAdd', data: { kind: 'data' }, icon: 'plus' }, { label: 'Add a folder of files from the PC…', action: 'libAddFolder', data: { kind: 'data' }, icon: 'folder' }, binN && '-', binN && { label: `Deleted (${binN})`, action: 'libBin', data: { kind: 'data' }, icon: 'trash' }], { cls: 'btn small' })}</div>` + viewLibrary(page, true);
    const vaultLocked = state.snap.security.vault.exists && !state.snap.security.vault.unlocked;
    if (!mails.length) return title + mailRibbon(binN) + (other.length ? `<div class="vtabs mailtabs"><button class="on" data-action="mailTab" data-v="mail">${icon('mail')}Emails</button><button data-action="mailTab" data-v="other">${icon('folder')}Other files <span class="faint">${other.length}</span></button></div>` : '') + `<div class="card empty droplib mailstart" id="libDrop" style="max-width:820px">
        <h2 style="margin-top:0">${icon('mail')}Keep your important emails safe</h2>
        <p>Emails about claims, bills, bookings and orders, kept on this PC with your letters, searchable by the words in them and in their attachments, and readable without the internet.</p>
        <p><b>Drag saved emails onto this page</b>, or use <b>Import emails</b>. OpenSafe reads <b>.eml</b> and <b>.msg</b> files and <b>.mbox</b> mailbox files.</p>
        ${mailHowHtml()}
        ${vaultLocked ? `<p class="note" style="margin-bottom:0">Some emails may be in the vault. <a href="#" data-nav="vault">Unlock the vault</a> to see them.</p>` : ''}</div>`;
    const b = state.mailBox;
    if (b && !['all', 'unread', 'flag', 'done', 'none', 'atts'].includes(b) && !mails.some(e => b.startsWith('f:') ? (mailFolder(e) === b.slice(2) || mailFolder(e).startsWith(b.slice(2) + ' / ')) : mailSender(e).toLowerCase() === b.slice(2).toLowerCase()) && !(b.startsWith('f:') && mailFolderList().includes(b.slice(2)))) state.mailBox = 'all';
    const threads = mailThreads();
    if (!threads.some(t => t.key === state.mailSel)) state.mailSel = L.pane === 'off' ? '' : (threads.length ? threads[0].key : '');
    if (state.mailPicked) for (const k of [...state.mailPicked]) if (!threads.some(t => t.key === k)) state.mailPicked.delete(k);
    const sel = threads.find(t => t.key === state.mailSel);
    const solo = L.pane === 'off' && state.mailSolo && sel;
    const froms = (() => { const m = new Map(); mails.map(e => e.from).filter(Boolean).forEach(x => { const k = x.toLowerCase(); if (!m.has(k)) m.set(k, x); }); return [...m.values()].sort((a, b) => a.localeCompare(b, 'en-GB')); })();
    const cases = [...new Set(mails.map(e => e.caseName).filter(Boolean))].sort();
    const reading = mails.reduce((n, e) => n + (e.textPending || 0), 0);
    const W = [['', 'Any time'], ['30d', 'Last 30 days'], ['90d', 'Last 3 months'], ['year', 'This year'], ['lastyear', 'Last year'], ['12m', 'Last 12 months']];
    const A = [['', 'With or without attachments'], ['yes', 'With attachments'], ['no', 'Without attachments']];
    const on = [f.when && (W.find(x => x[0] === f.when) || [])[1], f.att && (A.find(x => x[0] === f.att) || [])[1], f.caseName && (f.caseName === '(none)' ? 'Not in a case' : 'Case: ' + f.caseName), f.from && 'From ' + f.from].filter(Boolean);
    const pick = (k, list) => list.map(([v, l]) => ({ label: (String(f[k] || '') === v ? '✓ ' : '  ') + l, action: 'setLF', data: { f: k, v } }));
    const filterMenu = [{ head: 'When' }, ...pick('when', W), { head: 'Attachments' }, ...pick('att', A), ...(cases.length ? [{ head: 'Case' }, ...pick('caseName', [['', 'Any case'], ...cases.map(c => [c, c]), ['(none)', 'Not in a case']])] : []), ...(froms.length > 1 ? [{ head: 'From' }, ...pick('from', [['', 'Anyone'], ...froms.map(x => [x, x])])] : [])];
    const sortNow = (MAIL_SORTS.find(s => s[0] === f.sort) || MAIL_SORTS[0]);
    const list = `<section class="mailcol" aria-label="Conversations">
          <div class="mlhead"><div class="mlt"><b>${esc(mailBoxLabel())}</b><span class="faint small">${threads.length} conversation${threads.length === 1 ? '' : 's'}</span></div>
            <div class="sidesearch libsearch">${icon('search')}<input id="libQ" type="search" placeholder="Search emails and attachments" value="${esc(f.q || '')}" autocomplete="off" aria-label="Search emails"></div>
            <div class="mlbar">${dd(sortNow[1], MAIL_SORTS.map(([v, l]) => ({ label: (sortNow[0] === v ? '✓ ' : '  ') + l, action: 'setLF', data: { f: 'sort', v } })), { cls: 'btn small', align: 'left', scroll: true, iconName: 'list', title: 'Sort' })}
              ${dd(on.length ? `Filter (${on.length})` : 'Filter', filterMenu, { cls: 'btn small' + (on.length ? ' on' : ''), iconName: 'search', scroll: true, align: 'left' })}
              ${on.length ? `<button class="btn small ghost" data-action="mailClear" title="Clear the filters">Clear</button>` : ''}</div>
            ${on.length ? `<div class="mlon faint small">${on.map(esc).join(' · ')}</div>` : ''}</div>
          <div class="maillist" id="mailList" role="listbox" aria-multiselectable="true" aria-label="Conversations">${mailListHtml(threads)}</div></section>`;
    const read = `<section class="mailread" id="mailRead" aria-label="Reading pane">${mailReadHtml(sel, solo)}</section>`;
    const split = (k, dir) => `<div class="msplit ${dir}" data-split="${k}" role="separator" aria-orientation="${dir === 'h' ? 'horizontal' : 'vertical'}" tabindex="0" title="Drag to resize · double-click to reset"></div>`;
    const main = b === 'atts' ? mailAttsHtml() : solo ? read : L.pane === 'off' ? list : L.pane === 'bottom' ? `<div class="mailmain bottom">${list}${split('listH', 'h')}${read}</div>` : `<div class="mailmain right">${list}${split('listW', 'v')}${read}</div>`;
    return title + mailRibbon(binN) + `
      ${reading ? `<p class="faint small mnote">${icon('search')}Reading the words in ${reading} email${reading === 1 ? '' : 's'}… They can be searched once this finishes.</p>` : ''}
      ${vaultLocked ? `<p class="faint small mnote">${icon('lock')}Anything in the vault is hidden. <a href="#" data-nav="vault">Unlock the vault</a> to see and search it.</p>` : ''}
      <div class="mail3 droplib${L.rail ? '' : ' norail'}" id="libList" style="--railw:${L.railW}px;--listw:${L.listW}px;--listh:${L.listH}px">${L.rail ? mailRailHtml(mails, other) + split('railW', 'v') : ''}${main}</div>`;
  }
  /** The Emails page fills the window down to the bottom, like Outlook. */
  function mailFit() { const m = $('#view .mail3'); if (!m) return; const top = m.getBoundingClientRect().top; m.style.height = Math.max(360, window.innerHeight - top - 40) + 'px'; }
  window.addEventListener('resize', () => { if (state.view === 'files') mailFit(); });
  // drag the dividers between the panes; double-click puts one back; ← → (↑ ↓ at the bottom) by keyboard
  const MAIL_LIM = { railW: [150, 420], listW: [260, 900], listH: [140, 900] };
  document.addEventListener('pointerdown', (ev) => {
    const sp = ev.target.closest && ev.target.closest('.msplit'); if (!sp) return;
    ev.preventDefault();
    const k = sp.dataset.split, m = sp.closest('.mail3'), L = mailLayout(), start = L[k], x0 = ev.clientX, y0 = ev.clientY, [lo, hi] = MAIL_LIM[k];
    const cssVar = { railW: '--railw', listW: '--listw', listH: '--listh' }[k];
    let now = start;
    sp.classList.add('dragging'); try { sp.setPointerCapture(ev.pointerId); } catch (_) { /* moves still reach the window */ } document.body.classList.add('resizing', k === 'listH' ? 'rows' : 'cols');
    const move = (e) => { now = Math.round(Math.min(hi, Math.max(lo, start + (k === 'listH' ? e.clientY - y0 : e.clientX - x0)))); m.style.setProperty(cssVar, now + 'px'); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); sp.classList.remove('dragging'); document.body.classList.remove('resizing', 'rows', 'cols'); mailLayoutSet({ [k]: now }); $$('#mailRead .vframe').forEach(fitFrame); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  });
  document.addEventListener('dblclick', (ev) => { const sp = ev.target.closest && ev.target.closest('.msplit'); if (!sp) return; mailLayoutSet({ [sp.dataset.split]: MAIL_L0[sp.dataset.split] }); render(); });
  document.addEventListener('keydown', (ev) => {
    const sp = ev.target.closest && ev.target.closest('.msplit'); if (!sp) return;
    const k = sp.dataset.split, d = { ArrowLeft: -24, ArrowRight: 24, ArrowUp: -24, ArrowDown: 24 }[ev.key]; if (!d) return;
    ev.preventDefault(); const [lo, hi] = MAIL_LIM[k], v = Math.min(hi, Math.max(lo, mailLayout()[k] + d)); mailLayoutSet({ [k]: v });
    sp.closest('.mail3').style.setProperty({ railW: '--railw', listW: '--listw', listH: '--listh' }[k], v + 'px');
  });
  /** How to get emails out of Outlook and Gmail as files (checked against Microsoft's and Google's help). */
  function mailHowHtml() {
    return `<div class="mailhow"><details open><summary><b>Outlook on the web</b> (outlook.com, Hotmail, Microsoft 365)</summary><p>Open the email, choose <b>More actions</b> (the three dots) → <b>Download</b>, and choose EML if it asks. Import the file here (.eml or .msg both work).</p></details>
      <details><summary><b>Outlook on your PC</b> (classic Outlook)</summary><p>Drag the email from Outlook onto your desktop or straight onto this page. It's saved as a .msg file. You can drag several at once.</p></details>
      <details><summary><b>Gmail</b></summary><p>For one email: open it, choose <b>More</b> (the three dots) → <b>Download message</b>. That saves an .eml file.<br>For lots: go to <b>takeout.google.com</b>, choose <b>Deselect all</b>, tick only <b>Mail</b> (under <b>All Mail data included</b> you can pick just some labels), and download it when it's ready. Unzip it, then use <b>Import emails → A mailbox file (.mbox)</b> and tick the ones to keep.</p></details></div>`;
  }
  // the reading pane: load each open email's words and pictures (nothing from the internet)
  state.mailCache = state.mailCache || new Map();
  async function mailLoadBodies() {
    for (const el of $$('#mailRead .mbody')) {
      const id = el.dataset.lib, fid = el.dataset.file;
      let m = state.mailCache.get(fid);
      if (!m) {
        try { m = await keep.libView(id, fid); } catch (err) { el.innerHTML = `<p class="vnote">${icon('alert')}${esc(err.message)}</p>`; continue; }
        state.mailCache.set(fid, m);
        if (state.mailCache.size > 40) state.mailCache.delete(state.mailCache.keys().next().value);
      }
      if (!el.isConnected) continue;
      if (m.kind !== 'email') { el.innerHTML = `<pre class="libtext libmsg vtext">${esc(m.text || m.why || 'This email could not be read.')}</pre>`; continue; }
      el.innerHTML = `${m.cc && mailAddrs(m.cc) ? `<div class="faint small" style="margin:0 0 8px">Cc: ${esc(mailAddrs(m.cc))}</div>` : ''}
        ${m.attachments.length ? `<div class="vatts matts">${m.attachments.map(a => { const dt = `data-lib="${esc(id)}" data-file="${esc(fid)}" data-i="${a.index}"`; return `<span class="vatt">
          <button type="button" class="matt" data-action="mailAtt" data-how="open" ${dt} title="Open ${esc(a.name)}">${icon(fileKind(a.name)[1])}<span class="ell">${esc(a.name)}</span><span class="faint">${fileSize(a.size)}</span></button>
          <button type="button" class="btn small ghost iconbtn" data-action="mailAtt" data-how="save" ${dt} title="Save a copy…" aria-label="Save a copy of ${esc(a.name)}">${icon('download')}</button>
          <button type="button" class="btn small ghost iconbtn" data-action="mailAtt" data-how="doc" ${dt} title="Add to Documents" aria-label="Add ${esc(a.name)} to Documents">${icon('letter')}</button></span>`; }).join('')}</div>` : ''}
        ${m.remoteImages ? `<p class="vnote">${icon('lock')}${m.remoteImages} picture${m.remoteImages === 1 ? '' : 's'} from the internet ${m.remoteImages === 1 ? 'isn\'t' : 'aren\'t'} shown. OpenSafe never loads them, because they can tell the sender you opened the email.</p>` : ''}
        ${m.html ? sandboxFrame(m.html, false) : `<pre class="libtext libmsg vtext">${esc(m.text || '')}</pre>`}`;
      const fr = $('.vframe', el); if (fr) fitFrame(fr);
    }
  }
  function mailShow(key) {
    state.mailSel = key;
    const L = mailLayout();
    if (L.pane === 'off' && !state.mailSolo) { state.mailSolo = true; render(); mailMarkRead(key); return; }
    for (const r of $$('#mailList .mrow')) { const on = r.dataset.k === key; r.classList.toggle('on', on); r.tabIndex = on ? 0 : -1; r.setAttribute('aria-selected', String(on || (state.mailPicked && state.mailPicked.has(r.dataset.k)))); }
    const t = mailThreads().find(x => x.key === key);
    const rd = $('#mailRead'); if (!rd) return;
    rd.innerHTML = mailReadHtml(t, L.pane === 'off'); rd.scrollTop = 0; a11y(rd);
    mailLoadBodies();
    mailChrome();
    mailMarkRead(key);
  }
  /** A command on one or more conversations: from the command bar, a row's quick buttons, or the keyboard. */
  async function mailRun(cmd, ts, d = {}) {
    const ids = ts.flatMap(t => t.msgs.map(e => e.id)), json = JSON.stringify(ids), lastIds = ts.map(t => t.msgs[t.msgs.length - 1].id);
    const n = ts.length, many = n > 1 ? `${n} conversations` : 'this conversation';
    const fire = (action, data) => { const b = document.createElement('button'); b.dataset.action = action; Object.assign(b.dataset, data); document.body.append(b); b.click(); b.remove(); };
    if (cmd === 'delete') {
      if (!confirm(`Delete ${many} (${ids.length} email${ids.length === 1 ? '' : 's'})?\n\nThey go to Deleted for 30 days, so you can restore them.`)) return;
      for (const id of ids) await run(() => keep.libDelete(id));
      if (state.mailPicked) state.mailPicked.clear(); state.mailSel = ''; state.mailSolo = false;
      toast(`Deleted. You can restore ${ids.length === 1 ? 'it' : 'them'} for 30 days.`, 3500); await refresh(); return;
    }
    if (cmd === 'flag' || cmd === 'unflag' || cmd === 'done') {
      const list = cmd === 'flag' ? lastIds : cmd === 'done' ? ids : ids.filter(id => (libEntry(id) || {}).flag);
      const v = cmd === 'flag' ? 'flag' : cmd === 'done' ? 'done' : '';
      const ok = await run(() => Promise.all(list.map(id => keep.libSave(Object.assign({ id, flag: v }, v === 'done' && (libEntry(id) || {}).actBy ? { actDone: true } : {})))));
      if (ok) { toast(v === 'flag' ? '✓ Flagged' : v === 'done' ? '✓ Marked done' : 'Flag removed', 1800); await refresh(); }
      return;
    }
    if (cmd === 'read' || cmd === 'unread') { await mailSetSeen(ids, cmd === 'read'); return; }
    if (cmd === 'move') { await libMoveIds(ids, { kind: 'data', folder: d.folder || '' }, d.folder ? 'the folder ' + d.folder : 'Not in a folder'); return; }
    if (cmd === 'newfolder') { if (ids.length) newFolderForm(ids); else fire('mailNewFolder', {}); return; }
    if (cmd === 'todocs') { await libMoveIds(ids, { kind: 'document' }, 'Documents'); return; }
    if (cmd === 'case') return fire('libCaseSet', { ids: json });
    if (cmd === 'link') return fire('libLinkPick', { ids: json });
    if (cmd === 'phone') return fire('libOnPhone', { ids: json, on: '1' });
    if (cmd === 'bundle') return bundleForm(ids, ts.length === 1 ? mailTitle(ts[0].last) : 'Emails');
    if (cmd === 'explain') return fire('aiExplain', { id: lastIds[lastIds.length - 1] });
    if (cmd === 'flagdate') return fire('mailFlagDate', { id: lastIds[lastIds.length - 1] });
  }
  /** Redraw the command bar, the folder pane counts and the list's marks without touching the reading pane. */
  function mailChrome() {
    const all = libEntries('data'), mails = all.filter(isMail), other = all.filter(e => !isMail(e));
    const rb = $('#view .mribbon'); if (rb) { rb.outerHTML = mailRibbon((state.snap.data.libBin || []).filter(b => b.kind === 'data').length); a11y($('#view .mribbon')); }
    const rl = $('#view .mrail'); if (rl) { const y = rl.scrollTop; rl.outerHTML = mailRailHtml(mails, other); const n = $('#view .mrail'); if (n) n.scrollTop = y; }
    for (const r of $$('#mailList .mrow')) { const ids = JSON.parse(r.dataset.ids); r.classList.toggle('unread', ids.some(id => mailUnread(libEntry(id) || {}))); r.classList.toggle('picked', !!(state.mailPicked && state.mailPicked.has(r.dataset.k))); }
  }
  // opening a conversation marks it read (quietly: the page isn't redrawn for it)
  async function mailMarkRead(key) {
    const t = mailThreads().find(x => x.key === key); if (!t) return;
    const ids = t.msgs.filter(mailUnread).map(e => e.id); if (!ids.length) return;
    try { await keep.libSeen(ids, true); } catch (_) { return; }
    for (const id of ids) { const en = libEntry(id); if (en) en.seen = true; }
    if (state.view === 'files') mailChrome();
    placeSubnav();
  }
  async function mailSetSeen(ids, seen) {
    await run(() => keep.libSeen(ids, seen));
    for (const id of ids) { const en = libEntry(id); if (en) en.seen = seen; }
    if (state.view === 'files') mailChrome();
    placeSubnav();
  }
  // ---------- email rules (like Outlook's): which emails, and what to do with them ----------
  async function mailRulesDialog() {
    const rules = await run(() => keep.mailRules()); if (!rules) return;
    const desc = (r) => { const w = r.when, t = r.then;
      const ifs = [w.from && `from <b>${esc(w.from)}</b>`, w.subject && `the subject has <b>"${esc(w.subject)}"</b>`, w.words && `the email mentions <b>"${esc(w.words)}"</b>`, w.hasAtt && 'it has attachments'].filter(Boolean).join(' and ');
      const dos = [t.folder && `move it to <b>${esc(t.folder)}</b>`, t.flag && 'flag it', t.caseName && `put it in the case <b>${esc(t.caseName)}</b>`, t.read && 'mark it read'].filter(Boolean).join(', ');
      return `When an email is ${ifs}: ${dos}${r.stop ? '; then stop' : ''}.`; };
    openModal(`<div class="dialog wide" id="mrDlg"><div class="dh"><h2>${icon('check')}Email rules</h2></div><div class="db" style="display:block">
      <p class="muted" style="margin-top:0">Rules run on every email you import, top to bottom, like Outlook's. A rule about words in the email runs once OpenSafe has read its words. Nothing is ever deleted by a rule.</p>
      ${rules.length ? rules.map((r, i) => `<div class="mrule${r.on ? '' : ' off'}"><label class="switch" title="On or off"><input type="checkbox" data-mron="${esc(r.id)}" ${r.on ? 'checked' : ''}></label>
          <div class="mrd"><b>${esc(r.name)}</b><div class="small">${desc(r)}</div></div>
          <div class="mrb">${i ? `<button class="btn small ghost" data-mrmove="${esc(r.id)}" data-by="-1" title="Run it earlier">↑</button>` : ''}${i < rules.length - 1 ? `<button class="btn small ghost" data-mrmove="${esc(r.id)}" data-by="1" title="Run it later">↓</button>` : ''}
            <button class="btn small" data-mrrun="${esc(r.id)}">Run now</button><button class="btn small" data-mredit="${esc(r.id)}">Edit</button><button class="btn small ghost" data-mrdel="${esc(r.id)}" title="Delete the rule">${icon('trash')}</button></div></div>`).join('')
        : `<div class="card empty">No rules yet. A rule could be: emails from <b>dmrc</b> go to the folder <b>Medical</b> and are flagged.</div>`}
      </div><div class="df"><button class="btn" data-action="close">Close</button><button class="btn" data-mrrunall="1" ${rules.some(r => r.on) ? '' : 'disabled'}>Run all the rules now</button><button class="btn primary" data-mrnew="1">${icon('plus')}New rule…</button></div></div>`);
    const d = $('#mrDlg');
    d.addEventListener('change', async (ev) => { const id = ev.target.dataset.mron; if (!id) return; const r = rules.find(x => x.id === id); await run(() => keep.mailRuleSave(Object.assign({}, r, { on: ev.target.checked }))); mailRulesDialog(); });
    d.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.dataset.mrnew) mailRuleForm(null, {});
      else if (b.dataset.mredit) mailRuleForm(rules.find(x => x.id === b.dataset.mredit));
      else if (b.dataset.mrdel) { if (confirm('Delete this rule? Emails it already moved stay where they are.')) { await run(() => keep.mailRuleDelete(b.dataset.mrdel)); mailRulesDialog(); } }
      else if (b.dataset.mrmove) { await run(() => keep.mailRuleMove(b.dataset.mrmove, Number(b.dataset.by))); mailRulesDialog(); }
      else if (b.dataset.mrrun || b.dataset.mrrunall) { const n = await run(() => keep.mailRulesRun(null, b.dataset.mrrun || '')); if (n !== undefined) { toast(n ? `✓ Changed ${n} email${n === 1 ? '' : 's'}` : 'Nothing to change: the emails already match', 3000); await refresh(); mailRulesDialog(); } }
    });
  }
  function mailRuleForm(r, pre) {
    r = r || { on: true, when: Object.assign({ from: '', subject: '', words: '', hasAtt: false }, pre || {}), then: { folder: '', flag: false, caseName: '', read: false } };
    const folders = mailFolderList(), cases = (state.snap.data.caseList || []).map(c => c.name);
    openModal(`<form class="dialog" id="mrForm"><div class="dh"><h2>${r.id ? 'Edit the rule' : 'New email rule'}</h2></div><div class="db">
      <div class="fsec s3">When an email…</div>
      <label class="f s3">is from (a name, an address, or part of one, e.g. dmrc or @forpen.co.uk)<input name="from" maxlength="200" value="${esc(r.when.from)}"></label>
      <label class="f s3">has these words in the subject<input name="subject" maxlength="200" value="${esc(r.when.subject)}" placeholder="e.g. AFPS"></label>
      <label class="f s3">mentions these words anywhere<input name="words" maxlength="200" value="${esc(r.when.words)}" placeholder="e.g. tribunal"></label>
      <label class="switch s3"><input type="checkbox" name="hasAtt" ${r.when.hasAtt ? 'checked' : ''}> has attachments</label>
      <div class="fsec s3">…then</div>
      <label class="f s3">Move it to the folder<input name="folder" maxlength="200" list="mrFolders" value="${esc(r.then.folder)}" placeholder="Leave empty to keep it where it is"></label>
      <datalist id="mrFolders">${folders.map(f => `<option value="${esc(f)}">`).join('')}</datalist>
      <label class="switch s3"><input type="checkbox" name="flag" ${r.then.flag ? 'checked' : ''}> Flag it</label>
      <label class="f s3">Put it in the case<input name="caseName" maxlength="120" list="mrCases" value="${esc(r.then.caseName)}" placeholder="Leave empty for none; a new name makes a new case"></label>
      <datalist id="mrCases">${cases.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <label class="switch s3"><input type="checkbox" name="read" ${r.then.read ? 'checked' : ''}> Mark it as read</label>
      <label class="switch s3"><input type="checkbox" name="stop" ${r.stop ? 'checked' : ''}> Stop here: don't run the rules after this one</label>
      <label class="f s3">Name (optional)<input name="name" maxlength="120" value="${esc(r.name || '')}" placeholder="Made from what you choose"></label>
      <label class="switch s3"><input type="checkbox" name="runNow" ${r.id ? '' : 'checked'}> Run it on the emails I already have</label></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save the rule</button></div></form>`);
    $('#mrForm').onsubmit = async (ev) => {
      ev.preventDefault(); const f = ev.target;
      const rule = { id: r.id, on: r.on !== false, name: f.elements.name.value.trim(), stop: f.stop.checked, when: { from: f.from.value.trim(), subject: f.subject.value.trim(), words: f.words.value.trim(), hasAtt: f.hasAtt.checked }, then: { folder: f.folder.value.trim(), flag: f.flag.checked, caseName: f.caseName.value.trim(), read: f.read.checked } };
      const saved = await run(() => keep.mailRuleSave(rule)); if (!saved) return;
      let n = 0; if (f.runNow.checked) n = await run(() => keep.mailRulesRun(null, saved.id)) || 0;
      toast(`✓ Rule saved${f.runNow.checked ? `: it changed ${n} email${n === 1 ? '' : 's'}` : ''}`, 3500);
      await refresh(); mailRulesDialog();
    };
  }
  // ---------- scan from a scanner on this PC: pages pile up, then save them as one document ----------
  async function scanPcDialog() {
    const st = lsGet('scanPc', { id: '', source: 'flatbed', mode: 'grey', dpi: 300 });
    openModal(`<div class="dialog wide" id="scDlg"><div class="dh"><h2>${icon('scan')}Scan a document</h2></div><div class="db" style="display:block">
      <div class="scgrid"><label class="f">Scanner<select id="scDev"><option value="">Looking for scanners…</option></select></label>
        <label class="f">Paper from<select id="scSrc"><option value="flatbed" ${st.source === 'flatbed' ? 'selected' : ''}>The glass (one page at a time)</option><option value="feeder" ${st.source === 'feeder' ? 'selected' : ''}>The feeder (all the pages in it)</option></select></label>
        <label class="f">Colour<select id="scMode"><option value="grey" ${st.mode === 'grey' ? 'selected' : ''}>Greyscale (most letters)</option><option value="colour" ${st.mode === 'colour' ? 'selected' : ''}>Colour</option><option value="text" ${st.mode === 'text' ? 'selected' : ''}>Black and white (smallest)</option></select></label>
        <label class="f">Quality<select id="scDpi">${[[200, 'Good (200 dpi)'], [300, 'Best for reading the words (300 dpi)'], [600, 'Very fine (600 dpi, slow)']].map(([v, l]) => `<option value="${v}" ${Number(st.dpi) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
      <p class="acts" style="margin:6px 0 10px"><button class="btn primary" id="scGo">${icon('scan')}Scan</button><span class="faint small" id="scMsg">Put the page on the glass (or the pages in the feeder), then press Scan. Scan again to add more pages.</span></p>
      <div id="scPages" class="scpages"></div>
      <label class="f" style="margin-top:10px">Title<input id="scTitle" maxlength="180" placeholder="e.g. CMS letter 20 November 2026"></label>
      <p class="faint small" style="margin:6px 0 0">Uses Windows' own scanning (the same as Windows Fax and Scan), so any scanner that works with Windows should work. The pages become one PDF in Documents, and OpenSafe reads the words in it.</p></div>
      <div class="df"><button class="btn" data-action="close" id="scCancel">Cancel</button><button class="btn primary" id="scSave" disabled>${icon('check')}Save as one document</button></div></div>`);
    const d = $('#scDlg'), msg = (t, bad) => { const m = $('#scMsg'); if (m) { m.textContent = t; m.style.color = bad ? 'var(--bad)' : ''; } };
    let pages = [];
    const show = () => {
      $('#scPages').innerHTML = pages.length ? pages.map((p, i) => `<figure class="scpg"><img src="${p.url}" alt="Page ${i + 1}"><figcaption>Page ${i + 1}
        <span>${i ? `<button class="btn small ghost" data-scmove="${i}" data-by="-1" title="Move earlier">←</button>` : ''}${i < pages.length - 1 ? `<button class="btn small ghost" data-scmove="${i}" data-by="1" title="Move later">→</button>` : ''}<button class="btn small ghost" data-scdel="${i}" title="Take this page out">${icon('trash')}</button></span></figcaption></figure>`).join('') : '';
      $('#scSave').disabled = !pages.length;
    };
    try { pages = await keep.scannerPages(); show(); } catch (_) { /* none yet */ }
    try {
      const list = await keep.scannerList();
      const sel = $('#scDev'); if (!sel) return;
      if (!list || !list.length) { sel.innerHTML = '<option value="">No scanner found</option>'; msg('Windows can\'t see a scanner. Check it\'s switched on and connected (and set up in Windows: Settings → Bluetooth & devices → Printers & scanners), then open this again.', true); $('#scGo').disabled = true; return; }
      sel.innerHTML = list.map(x => `<option value="${esc(x.id)}" ${x.id === st.id ? 'selected' : ''}>${esc(x.name || 'Scanner')}</option>`).join('');
    } catch (e) { $('#scDev').innerHTML = '<option value="">No scanner</option>'; $('#scGo').disabled = true; msg(e.message, true); return; }
    d.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.id === 'scGo') {
        const opts = { id: $('#scDev').value, source: $('#scSrc').value, mode: $('#scMode').value, dpi: Number($('#scDpi').value) };
        lsSet('scanPc', opts); b.disabled = true; msg('Scanning… this can take a little while.');
        try { const before = pages.length; pages = await keep.scannerScan(opts); show(); msg(`✓ ${pages.length - before} page${pages.length - before === 1 ? '' : 's'} scanned. Scan again to add more, or save.`); }
        catch (e) { msg(e.message, true); }
        b.disabled = false;
      } else if (b.dataset.scdel !== undefined) { pages = await keep.scannerRemove(Number(b.dataset.scdel)); show(); }
      else if (b.dataset.scmove !== undefined) { pages = await keep.scannerMove(Number(b.dataset.scmove), Number(b.dataset.by)); show(); }
      else if (b.id === 'scSave') {
        b.disabled = true; msg('Saving…');
        try { const r = await keep.scannerSave({ title: $('#scTitle').value }); closeModal(); await libAfterAdd(r, 'document', ''); }
        catch (e) { msg(e.message, true); b.disabled = false; }
      } else if (b.id === 'scCancel' && pages.length && confirm(`Throw away the ${pages.length} scanned page${pages.length === 1 ? '' : 's'}?`)) { await keep.scannerClear(); }
    });
  }
  // Find my cases opens in its own window (casesfind.html), with a bar that fills as it goes
  function mailHowDialog() {
    openModal(`<div class="dialog"><div class="dh"><h2>${icon('mail')}Saving emails to import</h2></div><div class="db">
      <p style="margin-top:0">OpenSafe keeps copies of emails you choose. It doesn't sign in to your email account, so nothing is sent or deleted there.</p>
      ${mailHowHtml()}
      <p class="faint small" style="margin-bottom:0">Steps are from Microsoft's and Google's help pages; the menus may look a little different on your account.</p></div>
      <div class="df"><button class="btn" data-action="close">Close</button><button class="btn primary" data-action="libAdd" data-kind="email">${icon('download')}Import emails…</button></div></div>`);
  }
  /** Filter chips that only appear when there's something to choose between. */
  function libExtraChips(all, f) {
    const uniq = (arr) => { const m = new Map(); arr.filter(Boolean).forEach(x => { const k = x.toLowerCase(); if (!m.has(k)) m.set(k, x); }); return [...m.values()].sort((a, b) => a.localeCompare(b, 'en-GB')); };
    const froms = uniq(all.map(e => e.from)), tags = uniq(all.flatMap(e => e.tags || [])), cases = uniq(all.map(e => e.caseName));
    let out = '';
    if (froms.length > 1 || f.from) out += chip('From / to', 'from', f.from || '', [['', 'Anyone'], ...froms.map(x => [x, x])], '', false, 'setLF');
    if (tags.length || f.tag) out += chip('Tag', 'tag', f.tag || '', [['', 'Any tag'], ...tags.map(x => [x, x])], '', false, 'setLF');
    if (cases.length || f.caseName) out += chip('Case', 'caseName', f.caseName || '', [['', 'Any case'], ...cases.map(x => [x, x]), ['(none)', 'Not in a case']], '', false, 'setLF');
    out += chip('When', 'when', f.when || '', [['', 'Any time'], ['30d', 'Last 30 days'], ['90d', 'Last 3 months'], ['year', 'This year'], ['lastyear', 'Last year'], ['12m', 'Last 12 months']], '', false, 'setLF');
    if (all.some(e => e.sent) || f.sent) out += chip('Sent', 'sent', f.sent || '', [['', 'Sent and received'], ['sent', 'Sent by me'], ['waiting', 'Waiting for a reply']], '', false, 'setLF');
    return out;
  }
  function replyPill(e) {
    if (!e.sent) return '';
    const st = (state.snap.data.libReplies || {})[e.id] || {};
    if (st.replied) return `<span class="pill good" title="${st.replyTitle ? esc('Reply: ' + st.replyTitle) : ''}">${icon('check')}Replied</span>`;
    if (e.expectBy) return `<span class="pill ${st.overdue ? 'bad' : 'warn'}">${icon('bell')}${st.overdue ? 'No reply since' : 'Reply due'} ${ukDate(e.expectBy)}</span>`;
    return '';
  }
  /** Paperwork → Cases: every case on its own page, with New case at the top. */
  // ---------- Projects (a boat restoration, house plans…) and the Plan tab on cases: mind map, pros and cons, steps, budget ----------
  const PROJECT_KINDS = ['Boat', 'House or home', 'Vehicle', 'Garden', 'Money', 'Health', 'Work', 'Other'];
  const planTargetHere = () => state.view === 'project' ? { project: state.projId } : { caseName: state.caseName };
  // each plan remembers which of its tools was open
  const planKey = (t) => t.project ? 'p:' + t.project : 'c:' + String(t.caseName || '').toLowerCase();
  const planTabOf = (t) => (state.planTabs || {})[planKey(t)] || 'map';
  const setPlanTab = (t, v) => { state.planTabs = state.planTabs || {}; state.planTabs[planKey(t)] = v; };
  const projOf = (id) => (state.snap.data.projects || []).find(p => p.id === id) || null;
  const caseMetaOf = (name) => (state.snap.data.caseList || []).find(x => x.name.toLowerCase() === String(name || '').toLowerCase()) || null;
  function planOf(t) {
    const host = t.project ? projOf(t.project) : caseMetaOf(t.caseName);
    const title = t.project ? (host ? host.name : 'Plan') : t.caseName;
    if (host && host.plan) return host.plan;
    return { map: { nodes: [{ id: 'root', text: title || 'Plan', parent: '', x: 0, y: 0, done: false }] }, choices: [], tasks: [], budget: 0, spend: [], notes: '' };
  }
  function setPlan(t, plan) {
    const d = state.snap.data;
    if (t.project) { const p = projOf(t.project); if (p) p.plan = plan; return; }
    let m = caseMetaOf(t.caseName);
    if (!m) { d.caseList = d.caseList || []; m = { name: t.caseName }; d.caseList.push(m); }
    m.plan = plan;
  }
  const sameTarget = (a, b) => (a.project || '') === (b.project || '') && String(a.caseName || '').toLowerCase() === String(b.caseName || '').toLowerCase();
  const showingPlan = (t) => (state.view === 'project' || (state.view === 'case' && state.caseTab === 'plan')) && sameTarget(planTargetHere(), t);
  // whole-plan saves, a moment after the last change, so typing and dragging don't save on every key
  let planTimer = null, planPending = null;
  function planSaveSoon(t, plan, now) {
    setPlan(t, plan);
    planPending = { t, plan };
    clearTimeout(planTimer);
    planTimer = setTimeout(planFlush, now ? 0 : 600);
  }
  async function planFlush() {
    clearTimeout(planTimer);
    const p = planPending; planPending = null; if (!p) return;
    try { const saved = await keep.planSave(p.t, p.plan); if (!planPending) { setPlan(p.t, saved); planSnapSoon(); } } catch (e) { toast('⚠ ' + e.message, 5000); }
  }
  // steps with dates are reminders: fetch them again (quietly, without redrawing the page you're typing in)
  let snapTimer = null;
  function planSnapSoon() {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(async () => {
      if (planPending) return;
      const sn = await keep.getData().catch(() => null);
      if (!sn || sn.locked || planPending) return;
      state.snap = sn;
      const rem = sn.reminders.filter(r => r.daysLeft <= 7).length, b = $('#remBadge'); if (b) { b.textContent = rem; b.classList.toggle('hidden', !rem); }
    }, 800);
  }
  async function planOpRun(t, op, a, msg) {
    await planFlush();
    const plan = await run(() => keep.planOp(t, op, a), msg);
    if (plan) { setPlan(t, plan); planSnapSoon(); if (showingPlan(t)) { const sc = $('#view').scrollTop; render(); $('#view').scrollTop = sc; } }
    return plan;
  }
  const rePlan = () => { const sc = $('#view').scrollTop; render(); $('#view').scrollTop = sc; };
  const planBar = (pct) => `<span class="pbar" title="${pct}% of the steps done"><i style="width:${pct}%"></i></span>`;
  // the same numbers as src/plan.js planStats (kept small here so the page doesn't wait for the main process)
  /** A project's payments from Money (tagged with Add to a project… on Transactions). */
  const projTx = (t) => t && t.project ? (((state.snap.data.budget || {}).transactions) || []).filter(x => x.projectId === t.project) : [];
  function planNums(plan, t) {
    const today = new Date().toISOString().slice(0, 10), tasks = plan.tasks || [];
    const fromMoney = -projTx(t).reduce((a, x) => a + x.amount, 0);
    const done = tasks.filter(t => t.done).length, spent = (plan.spend || []).reduce((a, s) => a + s.amount, 0) + fromMoney;
    const next = tasks.filter(t => !t.done && t.due).sort((a, b) => a.due.localeCompare(b.due))[0] || tasks.find(t => !t.done) || null;
    return { fromMoney, tasks: tasks.length, done, pct: tasks.length ? Math.round(done * 100 / tasks.length) : 0, estimate: tasks.reduce((a, t) => a + (t.cost || 0), 0), spent, budget: plan.budget || 0, overdue: tasks.filter(t => !t.done && t.due && t.due < today).length, next, today };
  }
  const optScore = (o) => (o.points || []).reduce((a, x) => a + (x.side === 'con' ? -1 : 1) * (x.w || 2), 0);
  function bestOpts(c) { const o = (c.options || []).filter(x => (x.points || []).length); if (o.length < 2) return []; const top = Math.max(...o.map(optScore)); return o.filter(x => optScore(x) === top).map(x => x.id); }
  const pid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  function viewProjects() {
    const all = state.snap.data.projects || [];
    const live = all.filter(p => p.status !== 'Done'), done = all.filter(p => p.status === 'Done');
    const card = (p) => { const n = planNums(p.plan || planOf({ project: p.id }), { project: p.id });
      return `<div class="card projcard" data-action="projOpen" data-id="${esc(p.id)}" tabindex="0">
        <div class="projtop"><b>${esc(p.name)}</b>${p.kind ? `<span class="pill">${esc(p.kind)}</span>` : ''}${p.status === 'On hold' ? '<span class="pill warn">On hold</span>' : ''}</div>
        ${p.aim ? `<div class="meta clamp2">${esc(p.aim)}</div>` : ''}
        <div class="projrow">${planBar(n.pct)}<span class="meta">${n.tasks ? `${n.done} of ${n.tasks} steps` : 'No steps yet'}</span></div>
        ${n.next ? `<div class="meta">Next: ${esc(n.next.text)}${n.next.due ? ` · <span class="${n.next.due < n.today ? 'bad' : ''}">${ukDate(n.next.due)}</span>` : ''}</div>` : ''}
        <div class="meta">${n.budget ? `${gbp(n.spent)} of ${gbp(n.budget)} spent` : n.spent ? `${gbp(n.spent)} spent` : ''}${n.overdue ? ` <span class="pill bad">${n.overdue} overdue</span>` : ''}</div></div>`; };
    return `<div class="head"><h1>Projects</h1><span class="sub">${live.length ? `${live.length} on the go` : 'None yet'}</span><span class="spacer"></span>
      <button class="btn primary" data-action="projNew" id="projNewBtn">${icon('plus')}New project…</button></div>
      ${all.length ? '' : `<p class="lead">A project is anything you're working through: restoring a boat, house plans, a garden, a move, a big decision. Each one has a <b>mind map</b> to lay out the parts, <b>pros and cons</b> to weigh up choices, <b>steps</b> with dates and costs, and a <b>budget</b>. Link the items and documents that go with it. If the secretary is set up, it can suggest ideas, steps, pros and cons, and what you might be missing. Cases have the same tools on their <b>Plan</b> tab.</p>`}
      ${live.length ? `<div class="projgrid">${live.map(card).join('')}</div>` : ''}
      ${done.length ? `<h3 class="sect">Done</h3><div class="projgrid">${done.map(card).join('')}</div>` : ''}`;
  }
  function viewProject() {
    const p = projOf(state.projId);
    if (!p) return `<div class="backline"><button class="btn ghost" data-nav="projects">${icon('back')}Projects</button></div><div class="card empty">That project has been deleted.</div>`;
    const t = { project: p.id };
    const items = (p.assetIds || []).map(id => state.snap.data.assets.find(a => a.id === id)).filter(Boolean);
    const docs = (p.docIds || []).map(id => libEntry(id)).filter(Boolean);
    return `<div class="backline"><button class="btn ghost" data-nav="projects">${icon('back')}Projects</button></div>
      <div class="head"><h1>${esc(p.name)}</h1><span class="sub">${esc([p.kind, p.status !== 'Active' ? p.status : ''].filter(Boolean).join(' · '))}</span><span class="spacer"></span>${pinBtn('project', p.id)}
        ${dd('Secretary', [{ label: 'What am I missing?', action: 'planAiWin', data: { kind: 'planReview' }, icon: 'alert' }, { label: 'What should I do next?', action: 'planAiWin', data: { kind: 'planNext' }, icon: 'check' }], { iconName: 'users', title: 'Secretary: an AI on this PC' })}
        ${dd('More', [{ label: 'Edit project…', action: 'projEdit', icon: 'edit' }, { label: 'Link items…', action: 'projLinkItems', icon: 'box' }, { label: 'Link documents…', action: 'projLinkDocs', icon: 'letter' }, '-',
          p.status !== 'Done' ? { label: 'Mark as done', action: 'projStatus', data: { v: 'Done' }, icon: 'check' } : { label: 'Open it again', action: 'projStatus', data: { v: 'Active' }, icon: 'flag' },
          p.status === 'Active' ? { label: 'Put on hold', action: 'projStatus', data: { v: 'On hold' }, icon: 'calendar' } : p.status === 'On hold' ? { label: 'Carry on with it', action: 'projStatus', data: { v: 'Active' }, icon: 'flag' } : null,
          { label: 'Print or save as PDF…', action: 'planPdf', icon: 'printer' }, { label: 'Copy the plan as text', action: 'planCopy', icon: 'copy' }, '-', { label: 'Delete project…', action: 'projDelete', icon: 'trash' }].filter(Boolean), { iconName: 'more', title: 'More' })}</div>
      ${p.aim ? `<p class="lead projaim">${esc(p.aim)}</p>` : ''}
      ${items.length || docs.length ? `<div class="projlinks">${items.map(a => `<button class="chip" data-open="${esc(a.id)}" title="Open the item">${icon('box')}${esc(a.name)}</button>`).join('')}${docs.map(e => `<button class="chip" data-action="libOpen" data-lib="${esc(e.id)}" title="Open it">${icon(e.kind === 'document' ? 'letter' : 'sheet')}${esc(e.title)}</button>`).join('')}</div>` : ''}
      ${planHtml(t, p.name)}`;
  }

  /** The four tools, on a project or a case's Plan tab. */
  function planHtml(t, title) {
    const plan = planOf(t), n = planNums(plan, t), tab = planTabOf(t), proj = t.project ? projOf(t.project) : null;
    const tabs = [['map', 'mindmap', 'Mind map'], ['choices', 'scale', 'Pros & cons'], ['tasks', 'check', `Steps${n.tasks ? ` (${n.done}/${n.tasks})` : ''}`], ['money', 'pound', 'Budget & notes']].concat(proj ? [['photos', 'camera', `Photos${(proj.files || []).length ? ` (${proj.files.length})` : ''}`]] : []);
    return `<div class="planstats">${planBar(n.pct)}<span>${n.tasks ? `<b>${n.pct}%</b> · ${n.done} of ${n.tasks} steps done` : 'No steps yet'}</span>
        ${n.overdue ? `<span class="pill bad">${n.overdue} overdue</span>` : ''}${n.budget || n.spent ? `<span>${gbp(n.spent)} spent${n.budget ? ` of ${gbp(n.budget)}` : ''}</span>` : ''}
        ${n.budget && n.spent > n.budget ? '<span class="pill bad">Over budget</span>' : ''}${n.next ? `<span class="meta">Next: ${esc(n.next.text)}${n.next.due ? ' · ' + ukDate(n.next.due) : ''}</span>` : ''}</div>
      <div class="seg plantabs" role="tablist">${tabs.map(([k, ic, l]) => `<button class="${tab === k ? 'on' : ''}" data-action="planTab" data-v="${k}">${icon(ic)}${esc(l)}</button>`).join('')}</div>
      ${tab === 'map' ? mindMapHtml(t, plan) : tab === 'choices' ? choicesHtml(t, plan) : tab === 'tasks' ? tasksHtml(t, plan) : tab === 'photos' && proj ? photosHtml(proj, plan) : moneyPlanHtml(t, plan)}`;
  }

  // --- mind map: drag to move, click to choose, double-click to rename; Tab adds a branch, Delete removes it ---
  function mindMapHtml(t, plan) {
    const nodes = plan.map.nodes, sel = nodes.find(x => x.id === state.mmSel) || null;
    const xs = nodes.map(x => x.x), ys = nodes.map(x => x.y);
    const minX = Math.min(...xs) - 160, minY = Math.min(...ys) - 70, w = Math.max(...xs) - minX + 160, h = Math.max(...ys) - minY + 70;
    state.mmOff = { x: -minX, y: -minY };
    const lines = nodes.filter(x => x.parent).map(x => { const p = nodes.find(y => y.id === x.parent); return p ? `<line data-from="${esc(p.id)}" data-to="${esc(x.id)}" x1="${p.x - minX}" y1="${p.y - minY}" x2="${x.x - minX}" y2="${x.y - minY}"/>` : ''; }).join('');
    const depth = (x) => { let d = 0, c = x; while (c && c.parent && d < 10) { c = nodes.find(y => y.id === c.parent); d++; } return d; };
    const steps = (id) => plan.tasks.filter(k => k.node === id);
    const proj = t.project ? projOf(t.project) : null, pics = (id) => ((proj && proj.files) || []).filter(f => f.about === 'n:' + id).length;
    return `<div class="mmtools">${sel ? `<b class="mmsel">${esc(sel.text)}</b>
        <button class="btn small" data-action="planNodeAdd">${icon('plus')}Add branch</button>
        <button class="btn small" data-action="planNodeEdit">${icon('edit')}Rename</button>
        ${sel.parent ? `<button class="btn small" data-action="planNodeDone">${icon('check')}${sel.done ? 'Not done' : 'Done'}</button>` : ''}
        <button class="btn small" data-action="planNodeSteps" title="Add steps for this part to the Steps list">${icon('check')}Add a step for it</button>
        <button class="btn small" data-action="planAiIdeas" title="The secretary suggests branches to add under this one">${icon('users')}Suggest ideas</button>
        <button class="btn small" data-action="planAiSteps" data-goal="${esc(sel.text)}" data-node="${esc(sel.id)}" title="The secretary breaks this part into steps">${icon('users')}Break into steps</button>
        ${sel.parent ? `<button class="btn small ghost" data-action="planNodeDel">${icon('trash')}Remove</button>` : ''}`
      : '<span class="meta">Click a bubble to choose it, then add branches. Drag bubbles to arrange them. Double-click to rename. Keys: Tab adds a branch, Enter renames, Delete removes.</span>'}</div>
      <div class="mm" id="mm" tabindex="0" aria-label="Mind map"><div class="mmin" style="width:${w}px;height:${h}px"><svg class="mmlines" width="${w}" height="${h}">${lines}</svg>
        ${nodes.map(x => `<div class="mmnode d${Math.min(depth(x), 3)}${x.id === state.mmSel ? ' sel' : ''}${x.done ? ' done' : ''}" data-node="${esc(x.id)}" style="left:${x.x - minX}px;top:${x.y - minY}px">${x.done ? icon('check') : ''}${esc(x.text)}${steps(x.id).length ? `<span class="mmcount" title="Steps for this part">${steps(x.id).filter(k => k.done).length}/${steps(x.id).length}</span>` : ''}${pics(x.id) ? `<span class="mmcount" title="Photos of this part">${icon('camera')}${pics(x.id)}</span>` : ''}</div>`).join('')}</div></div>`;
  }
  function wireMindMap() {
    const mm = $('#mm'); if (!mm) return;
    const t = planTargetHere();
    let drag = null;
    mm.onpointerdown = (e) => {
      const el = e.target.closest('.mmnode'); if (!el || e.button !== 0) return;
      const plan = planOf(t), n = plan.map.nodes.find(x => x.id === el.dataset.node); if (!n) return;
      drag = { el, n, plan, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false }; // the plan as it was when the drag began, in case the page's copy is refreshed meanwhile
      el.setPointerCapture(e.pointerId);
    };
    mm.onpointermove = (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      drag.n.x = Math.round(drag.ox + dx); drag.n.y = Math.round(drag.oy + dy);
      drag.el.style.left = (drag.n.x + state.mmOff.x) + 'px'; drag.el.style.top = (drag.n.y + state.mmOff.y) + 'px';
      for (const l of mm.querySelectorAll(`line[data-from="${CSS.escape(drag.n.id)}"]`)) { l.setAttribute('x1', drag.n.x + state.mmOff.x); l.setAttribute('y1', drag.n.y + state.mmOff.y); }
      for (const l of mm.querySelectorAll(`line[data-to="${CSS.escape(drag.n.id)}"]`)) { l.setAttribute('x2', drag.n.x + state.mmOff.x); l.setAttribute('y2', drag.n.y + state.mmOff.y); }
    };
    mm.onpointerup = () => {
      if (!drag) return;
      const d = drag; drag = null;
      if (d.moved) { planSaveSoon(t, d.plan); rePlan(); } // redrawn so the canvas grows to fit
      else { state.mmSel = d.n.id; rePlan(); const m = $('#mm'); if (m) m.focus({ preventScroll: true }); }
    };
    mm.ondblclick = (e) => { const el = e.target.closest('.mmnode'); if (el) { state.mmSel = el.dataset.node; planNodeText('edit'); } };
    mm.onkeydown = (e) => {
      if (!state.mmSel) return;
      if (e.key === 'Tab') { e.preventDefault(); planNodeText('add'); }
      else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); planNodeText('edit'); }
      else if (e.key === 'Delete') { e.preventDefault(); fire('planNodeDel'); }
      else if (e.key === 'Escape') { state.mmSel = ''; rePlan(); }
    };
  }
  /** Add a branch under the chosen bubble, or rename it. */
  function planNodeText(mode) {
    const t = planTargetHere(), plan = planOf(t), n = plan.map.nodes.find(x => x.id === state.mmSel) || plan.map.nodes[0];
    openModal(`<form class="dialog narrow" id="mmForm"><div class="dh"><h2>${mode === 'add' ? `Add a branch to "${esc(n.text)}"` : 'Rename'}</h2></div><div class="db">
      <label class="f s3">${mode === 'add' ? 'One per line, to add several' : 'Text'}${mode === 'add' ? '<textarea name="t" rows="4" maxlength="2000" placeholder="e.g. Hull\nEngine\nElectrics"></textarea>' : `<input name="t" maxlength="200" value="${esc(n.text)}">`}</label></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${mode === 'add' ? 'Add' : 'Save'}</button></div></form>`);
    const f = $('#mmForm');
    if (mode === 'add') f.elements.t.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !f.elements.t.value.includes('\n') && f.elements.t.value.trim()) { e.preventDefault(); f.requestSubmit(); } };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const v = f.elements.t.value; closeModal();
      if (mode === 'add') { const texts = v.split('\n').map(x => x.trim()).filter(Boolean); if (texts.length) await planOpRun(t, 'addNodes', { parent: n.id, texts }); }
      else if (v.trim()) { n.text = v.trim().slice(0, 200); planSaveSoon(t, plan, true); rePlan(); }
      const m = $('#mm'); if (m) m.focus({ preventScroll: true });
    };
  }

  // --- pros and cons ---
  function choicesHtml(t, plan) {
    const W = [[1, 'Small'], [2, 'Medium'], [3, 'Big']];
    const point = (c, o, x) => `<li class="pc-${x.side}"><span>${esc(x.text)}</span><select data-pe="pw" data-c="${esc(c.id)}" data-o="${esc(o.id)}" data-p="${esc(x.id)}" title="How much it matters">${W.map(([v, l]) => `<option value="${v}"${x.w === v ? ' selected' : ''}>${l}</option>`).join('')}</select><button class="x" data-action="planPointDel" data-c="${esc(c.id)}" data-o="${esc(o.id)}" data-p="${esc(x.id)}" title="Remove" aria-label="Remove">×</button></li>`;
    const opt1 = (c, o, best) => { const sc = optScore(o);
      return `<div class="pcopt${best.includes(o.id) ? ' best' : ''}${c.picked === o.id ? ' picked' : ''}">
        <div class="pchead"><input data-pe="oname" data-c="${esc(c.id)}" data-o="${esc(o.id)}" value="${esc(o.name)}" placeholder="Option" maxlength="120" aria-label="Option name"><span class="pcscore ${sc > 0 ? 'good' : sc < 0 ? 'bad' : ''}" title="Pros add their weight, cons take it away">${sc > 0 ? '+' : ''}${sc}</span></div>
        ${c.picked === o.id ? '<div class="pill ok">Chosen</div>' : best.includes(o.id) ? '<div class="pill">Best score so far</div>' : ''}
        <div class="pccols"><div><h4>Pros</h4><ul>${o.points.filter(x => x.side === 'pro').map(x => point(c, o, x)).join('')}</ul><input data-pe="padd" data-side="pro" data-c="${esc(c.id)}" data-o="${esc(o.id)}" placeholder="Add a pro, press Enter" maxlength="300"></div>
          <div><h4>Cons</h4><ul>${o.points.filter(x => x.side === 'con').map(x => point(c, o, x)).join('')}</ul><input data-pe="padd" data-side="con" data-c="${esc(c.id)}" data-o="${esc(o.id)}" placeholder="Add a con, press Enter" maxlength="300"></div></div>
        <div class="pcfoot"><button class="btn small" data-action="planAiPros" data-c="${esc(c.id)}" data-o="${esc(o.id)}">${icon('users')}Suggest pros and cons</button>
          <button class="btn small ghost" data-action="planPick" data-c="${esc(c.id)}" data-o="${esc(o.id)}">${c.picked === o.id ? 'Unchoose' : 'Choose this'}</button>
          <button class="btn small ghost" data-action="planOptDel" data-c="${esc(c.id)}" data-o="${esc(o.id)}" title="Remove this option">${icon('trash')}</button></div></div>`; };
    return `<div class="planbar"><button class="btn primary" data-action="planChoiceNew">${icon('plus')}Weigh up a choice…</button><span class="meta">e.g. "Repair the engine or replace it?", "Extend or move?". Give each option its pros and cons, and how much each matters: the score adds them up.</span></div>
      ${plan.choices.length ? plan.choices.map(c => { const best = bestOpts(c);
        return `<div class="card pcchoice"><div class="pcq"><input data-pe="cq" data-c="${esc(c.id)}" value="${esc(c.q)}" placeholder="The choice" maxlength="200" aria-label="The choice"><button class="btn small" data-action="planOptAdd" data-c="${esc(c.id)}">${icon('plus')}Add option</button><button class="btn small ghost" data-action="planChoiceDel" data-c="${esc(c.id)}">${icon('trash')}Remove</button></div>
          <div class="pcopts">${c.options.map(o => opt1(c, o, best)).join('')}</div></div>`; }).join('')
      : '<div class="card empty">No choices yet.</div>'}`;
  }

  // --- steps ---
  function tasksHtml(t, plan) {
    const today = new Date().toISOString().slice(0, 10), nodes = plan.map.nodes;
    const proj = t.project ? projOf(t.project) : null, pics = (id) => ((proj && proj.files) || []).filter(f => f.about === 't:' + id).length;
    const order = plan.tasks.slice().sort((a, b) => (a.done - b.done) || (a.done ? (b.doneAt || '').localeCompare(a.doneAt || '') : ((a.due || '9999') .localeCompare(b.due || '9999'))));
    return `<form class="planbar taskadd" id="taskAdd"><input name="text" maxlength="300" placeholder="Add a step, e.g. Book the lift-out" aria-label="New step"><input name="due" type="date" title="By when (optional)" aria-label="By when"><input name="cost" inputmode="decimal" placeholder="£ cost" title="About how much (optional)" aria-label="Cost"><input name="who" maxlength="80" placeholder="Who" title="Who's doing it (optional)" aria-label="Who">
        <button class="btn primary" type="submit">${icon('plus')}Add</button><button type="button" class="btn" data-action="planAiSteps" data-goal="">${icon('users')}Break a goal into steps…</button></form>
      ${order.length ? `<div class="card tasklist">${order.map(k => { const node = k.node && nodes.find(x => x.id === k.node);
        return `<div class="taskrow${k.done ? ' done' : ''}"><input type="checkbox" data-pe="tick" data-t="${esc(k.id)}" ${k.done ? 'checked' : ''} aria-label="Done">
          <input class="tt" data-pe="tt" data-t="${esc(k.id)}" value="${esc(k.text)}" maxlength="300" aria-label="Step">
          ${node ? `<span class="pill" title="Part of the plan">${esc(node.text)}</span>` : ''}${pics(k.id) ? `<button class="pill" data-action="planTab" data-v="photos" title="Photos of this step">${icon('camera')}${pics(k.id)}</button>` : ''}
          <input type="date" data-pe="tdue" data-t="${esc(k.id)}" value="${esc(k.due)}" class="${!k.done && k.due && k.due < today ? 'late' : ''}" aria-label="By when">
          <input class="tcost" data-pe="tcost" data-t="${esc(k.id)}" value="${k.cost ? (k.cost / 100).toFixed(2) : ''}" placeholder="£" inputmode="decimal" aria-label="Cost">
          <input class="twho" data-pe="twho" data-t="${esc(k.id)}" value="${esc(k.who)}" placeholder="Who" maxlength="80" aria-label="Who">
          <button class="x" data-action="planTaskDel" data-t="${esc(k.id)}" title="Remove" aria-label="Remove">×</button></div>`; }).join('')}</div>
        <p class="faint small">Steps with a date show in Reminders. Ticking a step with a cost adds the cost to Spent on Budget &amp; notes.</p>` : '<div class="card empty">No steps yet. Add them above, or let the secretary break a goal into steps.</div>'}`;
  }

  // --- budget and notes ---
  function moneyPlanHtml(t, plan) {
    const n = planNums(plan, t), left = n.budget ? n.budget - n.spent : null, tx = projTx(t);
    const cases = t.caseName ? caseMoneyHtml(t.caseName) : '';
    return `<div class="card"><div class="planmoney">
        <label class="f">Budget<input data-pe="budget" inputmode="decimal" value="${n.budget ? (n.budget / 100).toFixed(2) : ''}" placeholder="£"></label>
        <div><span class="meta">Steps add up to</span><b>${gbp(n.estimate)}</b></div><div><span class="meta">Spent</span><b>${gbp(n.spent)}</b></div>
        ${left !== null ? `<div><span class="meta">Left</span><b class="${left < 0 ? 'bad' : 'good'}">${gbp(left)}</b></div>` : ''}</div>
      ${n.budget && n.estimate > n.budget ? `<p class="warnline">The steps' costs come to ${gbp(n.estimate - n.budget)} more than the budget.</p>` : ''}
      <h4>Spent</h4>${(plan.spend || []).length ? `<div class="rows">${plan.spend.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(s => `<div class="rowi"><span class="meta nowrap">${s.date ? ukDate(s.date) : ''}</span><span style="flex:1">${esc(s.text || '')}${s.task ? ' <span class="pill" title="Added when the step was ticked">Step</span>' : ''}</span><b>${gbp(s.amount)}</b>${s.task ? '' : `<button class="x" data-action="planSpendDel" data-s="${esc(s.id)}" aria-label="Remove">×</button>`}</div>`).join('')}</div>` : '<p class="meta">Nothing yet.</p>'}
      ${t.project ? `<h4>From Money</h4>${tx.length ? `<div class="rows">${tx.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).map(x => `<div class="rowi"><span class="meta nowrap">${ukDate(x.date)}</span><span style="flex:1">${esc(x.description)} <span class="pill acc">${icon('pound')}Bank</span></span><b>${gbp(-x.amount)}</b></div>`).join('')}</div>` : ''}<p class="faint small">${tx.length ? 'These count as Spent. ' : ''}In <b>Money → Transactions</b>, tick payments and choose <b>Add to a project…</b> to count them here, so you don't type them in twice.</p>` : ''}
      <form class="planbar" id="spendAdd"><input name="text" maxlength="200" placeholder="What, e.g. Antifoul paint" aria-label="What"><input name="amount" inputmode="decimal" placeholder="£" aria-label="Amount"><input name="date" type="date" value="${n.today}" aria-label="Date"><button class="btn" type="submit">${icon('plus')}Add spending</button></form></div>
      ${cases}
      <div class="card"><h4>Notes</h4><textarea data-pe="notes" rows="10" maxlength="20000" placeholder="Measurements, ideas, phone numbers, what the surveyor said…">${esc(plan.notes || '')}</textarea><p class="faint small">Saved as you type.</p></div>`;
  }

  // --- photos: before, during and after; each can be about a part of the map or a step ---
  function photosHtml(p, plan) {
    const files = (p.files || []).slice().sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''));
    const f0 = state.photoAbout || '';
    const shown = files.filter(f => !f0 || (f.about || '') === f0);
    const aboutOpts = (cur) => `<option value="">The whole project</option>${plan.map.nodes.slice(1).map(n => opt('n:' + n.id, 'Part: ' + n.text, cur)).join('')}${plan.tasks.map(k => opt('t:' + k.id, 'Step: ' + k.text, cur)).join('')}`;
    const src = (f) => `keep://file/${encodeURIComponent(p.id)}/${encodeURIComponent(f.file)}`;
    return `<div class="planbar"><button class="btn primary" data-action="projPhotos">${icon('camera')}Add photos or videos…</button>
        ${files.length ? `<label class="f" style="flex-direction:row;align-items:center;gap:8px;margin:0">Show<select id="photoAbout" style="width:auto"><option value="">All (${files.length})</option>${[...new Set(files.map(f => f.about).filter(Boolean))].map(a => opt(a, (a.startsWith('n:') ? 'Part: ' + ((plan.map.nodes.find(n => n.id === a.slice(2)) || {}).text || '?') : 'Step: ' + ((plan.tasks.find(k => k.id === a.slice(2)) || {}).text || '?')), f0)).join('')}</select></label>` : ''}
        <span class="meta">Before, during and after. Say what each is about, and it shows on that part of the map or that step. They go in the PDF too.</span></div>
      ${shown.length ? `<div class="projphotos">${shown.map(f => `<div class="card pphoto">${f.kind === 'video' ? `<video src="${src(f)}" controls preload="metadata"></video>` : `<img src="${src(f)}" alt="${esc(f.caption || f.name)}" data-zoom="${src(f)}" loading="lazy">`}
          <input data-pf="caption" data-f="${esc(f.id)}" value="${esc(f.caption || '')}" maxlength="300" placeholder="Caption, e.g. Keel bolts before cleaning" aria-label="Caption">
          <div class="pphotofoot"><select data-pf="about" data-f="${esc(f.id)}" aria-label="What it's about">${aboutOpts(f.about || '')}</select><span class="meta">${ukDate(String(f.addedAt || '').slice(0, 10))}</span><button class="x" data-action="projPhotoDel" data-f="${esc(f.id)}" title="Remove" aria-label="Remove">×</button></div></div>`).join('')}</div>`
      : `<div class="card empty">${files.length ? 'None for that.' : 'No photos yet.'}</div>`}`;
  }
  document.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.id === 'photoAbout') { state.photoAbout = el.value; rePlan(); return; }
    if (!el.dataset || !el.dataset.pf || state.view !== 'project') return;
    const r = await run(() => keep.projectFileSet(state.projId, el.dataset.f, { [el.dataset.pf]: el.value }));
    if (r) { const p = projOf(state.projId), f = p && (p.files || []).find(x => x.id === r.id); if (f) Object.assign(f, r); if (el.dataset.pf === 'about') rePlan(); }
  });

  // edits typed on the page: saved a moment after the last change
  function planEditInput(el, final) {
    const t = planTargetHere(), plan = planOf(t), d = el.dataset, v = el.value;
    const ch = d.c && plan.choices.find(c => c.id === d.c), op = ch && d.o && ch.options.find(o => o.id === d.o), task = d.t && plan.tasks.find(k => k.id === d.t);
    const pounds = (s) => { const x = Math.round(parseFloat(String(s).replace(/[£,\s]/g, '')) * 100); return Number.isFinite(x) && x > 0 ? x : 0; };
    switch (d.pe) {
      case 'cq': if (ch) ch.q = v.slice(0, 200); break;
      case 'oname': if (op) op.name = v.slice(0, 120); break;
      case 'pw': if (op) { const x = op.points.find(p => p.id === d.p); if (x) x.w = Number(v) || 2; } planSaveSoon(t, plan, true); rePlan(); return;
      case 'tt': if (task) task.text = v.slice(0, 300) || task.text; break;
      case 'twho': if (task) task.who = v.slice(0, 80); break;
      case 'tdue': if (task) task.due = v; if (final) { planSaveSoon(t, plan, true); rePlan(); return; } break;
      case 'tcost': if (!final) return; if (task) task.cost = pounds(v); planSaveSoon(t, plan, true); rePlan(); return;
      case 'budget': if (!final) return; plan.budget = pounds(v); planSaveSoon(t, plan, true); rePlan(); return;
      case 'notes': plan.notes = v.slice(0, 20000); break;
      default: return;
    }
    planSaveSoon(t, plan, !!final);
  }
  document.addEventListener('input', (e) => { const d = e.target.dataset; if (d && d.pe && !['tick', 'padd', 'pw', 'tcost', 'budget'].includes(d.pe)) planEditInput(e.target, false); });
  document.addEventListener('change', async (e) => {
    const el = e.target, d = el.dataset; if (!d || !d.pe) return;
    if (d.pe === 'tick') { await planOpRun(planTargetHere(), 'tick', { task: d.t, done: el.checked }); return; }
    if (d.pe !== 'padd') planEditInput(el, true);
  });
  document.addEventListener('keydown', (e) => {
    const el = e.target, d = el.dataset || {};
    if (d.pe === 'padd' && e.key === 'Enter') {
      e.preventDefault(); const v = el.value.trim(); if (!v) return;
      const t = planTargetHere(), plan = planOf(t), c = plan.choices.find(x => x.id === d.c), o = c && c.options.find(x => x.id === d.o); if (!o) return;
      o.points.push({ id: pid(), side: d.side === 'con' ? 'con' : 'pro', text: v.slice(0, 300), w: 2 });
      planSaveSoon(t, plan, true); rePlan();
      const again = document.querySelector(`[data-pe="padd"][data-side="${d.side}"][data-o="${CSS.escape(d.o)}"]`); if (again) again.focus();
    }
  });
  function wirePlan() {
    if (state.view !== 'project' && !(state.view === 'case' && state.caseTab === 'plan')) return;
    wireMindMap();
    const ta = $('#taskAdd');
    if (ta) ta.onsubmit = (ev) => {
      ev.preventDefault();
      const f = ev.target, text = f.elements.text.value.trim(); if (!text) { f.elements.text.focus(); return; }
      const t = planTargetHere(), plan = planOf(t), c = Math.round(parseFloat(String(f.elements.cost.value).replace(/[£,\s]/g, '')) * 100);
      plan.tasks.push({ id: pid(), text: text.slice(0, 300), due: f.elements.due.value || '', cost: Number.isFinite(c) && c > 0 ? c : 0, who: f.elements.who.value.trim().slice(0, 80), done: false, doneAt: '', node: '' });
      planSaveSoon(t, plan, true); rePlan(); const n = $('#taskAdd'); if (n) n.elements.text.focus();
    };
    const sa = $('#spendAdd');
    if (sa) sa.onsubmit = (ev) => {
      ev.preventDefault();
      const f = ev.target, a = Math.round(parseFloat(String(f.elements.amount.value).replace(/[£,\s]/g, '')) * 100);
      if (!Number.isFinite(a) || a <= 0) { toast('Put in how much.'); f.elements.amount.focus(); return; }
      const t = planTargetHere(), plan = planOf(t);
      plan.spend.push({ id: pid(), date: f.elements.date.value || '', text: f.elements.text.value.trim().slice(0, 200), amount: a, task: '' });
      planSaveSoon(t, plan, true); rePlan();
    };
  }

  /** The secretary's suggestions, as a list to tick. It works while you carry on; the list opens when it's ready. */
  async function planSuggest(kind, args, title, onAdd) {
    if (!(await aiReady())) return;
    const t = planTargetHere(); await planFlush();
    const job = 'plan' + Date.now();
    toast('The secretary is thinking about it. Carry on: the suggestions open here when they\'re ready.', 5000);
    let r; try { r = await keep.planSuggest(kind, Object.assign({ target: t }, args), job); } catch (e) { toast('⚠ ' + e.message, 6000); return; }
    for (let i = 0; i < 600 && !$('#modal').classList.contains('hidden'); i++) await new Promise(ok => setTimeout(ok, 1000)); // don't cover a form you're filling in
    const groups = kind === 'planProsCons' ? [['pro', 'Pros', r.pros], ['con', 'Cons', r.cons], ['check', 'To check before deciding (tick to add as steps)', r.checks]] : [['item', '', r.items]];
    const any = groups.some(g => (g[2] || []).length);
    openModal(`<form class="dialog" id="sugForm"><div class="dh"><h2>${icon('users')}${esc(title)}</h2></div><div class="db" style="display:block">
      ${any ? `<p class="muted" style="margin-top:0">Untick any you don't want. These are suggestions from an AI on this PC: check anything about costs, rules or safety with someone qualified.</p>
        ${groups.filter(g => (g[2] || []).length).map(([k, l, list]) => `${l ? `<h4>${esc(l)}</h4>` : ''}<div class="rows">${list.map((x, i) => `<label class="rowi cprow"><input type="checkbox" name="${k}" value="${i}" ${k === 'check' ? '' : 'checked'}><span>${esc(x)}</span></label>`).join('')}</div>`).join('')}`
      : `<p>The answer couldn't be read as a list. Here's what it wrote:</p><blockquote class="pre">${esc(r.text || '(nothing)')}</blockquote>`}</div>
      <div class="df"><button type="button" class="btn" data-action="close">${any ? 'Cancel' : 'Close'}</button>${any ? '<button class="btn primary" type="submit">Add the ticked ones</button>' : ''}</div></form>`);
    $('#sugForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target, pick = (k, list) => [...f.querySelectorAll(`input[name="${k}"]:checked`)].map(c => list[Number(c.value)]).filter(Boolean);
      closeModal();
      if (kind === 'planProsCons') await onAdd({ pros: pick('pro', r.pros), cons: pick('con', r.cons), checks: pick('check', r.checks) });
      else await onAdd(pick('item', r.items));
    };
  }
  function projectForm(p) {
    openModal(`<form class="dialog" id="projForm"><div class="dh"><h2>${p ? 'Edit project' : 'New project'}</h2></div><div class="db">
      <label class="f s2">Name<input name="name" maxlength="120" required value="${esc(p ? p.name : '')}" placeholder="e.g. Boat restoration, Kitchen extension"></label>
      <label class="f">Kind<select name="kind"><option value="">—</option>${PROJECT_KINDS.map(k => opt(k, k, p ? p.kind : '')).join('')}</select></label>
      <label class="f s3">What you want to end up with (optional)<textarea name="aim" rows="3" maxlength="2000" placeholder="e.g. The boat safe to live aboard and sail by June, for under £8,000">${esc(p ? p.aim : '')}</textarea></label></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${p ? 'Save' : 'Make the project'}</button></div></form>`);
    $('#projForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const v = Object.fromEntries(new FormData(ev.target).entries()); if (p) v.id = p.id;
      const ok = await run(() => keep.projectSave(v), p ? '✓ Saved' : '✓ Project made');
      if (ok) { closeModal(); await refresh(); go('project', { projId: ok.id }); }
    };
  }
  /** Tick the items, or documents, that go with a project. */
  function projectLinks(p, which) {
    const docs = which === 'docs';
    const all = docs ? libEntries('document').concat(libEntries('data')).map(e => ({ id: e.id, name: e.title, meta: [e.from, e.kind === 'data' ? e.folder : e.docType].filter(Boolean).join(' · ') }))
      : state.snap.data.assets.map(a => ({ id: a.id, name: a.name, meta: [a.category, a.location].filter(Boolean).join(' · ') }));
    const on = new Set(docs ? p.docIds : p.assetIds);
    openModal(`<form class="dialog wide" id="plForm"><div class="dh"><h2>${docs ? 'Documents' : 'Items'} for ${esc(p.name)}</h2></div><div class="db" style="display:block">
      <input id="plQ" placeholder="Search" autocomplete="off" aria-label="Search"><div class="rows" id="plList" style="max-height:50vh;overflow:auto;margin-top:8px"></div></div>
      <div class="df"><span class="meta" id="plN" style="margin-right:auto"></span><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    const show = () => {
      const q = $('#plQ').value.trim().toLowerCase();
      const list = all.filter(x => !q || (x.name + ' ' + x.meta).toLowerCase().includes(q)).sort((a, b) => (on.has(b.id) - on.has(a.id)) || a.name.localeCompare(b.name)).slice(0, 300);
      $('#plList').innerHTML = list.length ? list.map(x => `<label class="rowi cprow"><input type="checkbox" value="${esc(x.id)}" ${on.has(x.id) ? 'checked' : ''}><span><b>${esc(x.name)}</b> <span class="meta">${esc(x.meta)}</span></span></label>`).join('') : '<p class="meta">Nothing matches.</p>';
      $('#plN').textContent = `${on.size} ticked`;
    };
    $('#plQ').oninput = show;
    $('#plList').onchange = (ev) => { const c = ev.target; if (c.type !== 'checkbox') return; if (c.checked) on.add(c.value); else on.delete(c.value); $('#plN').textContent = `${on.size} ticked`; };
    show();
    $('#plForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const ok = await run(() => keep.projectSave(Object.assign({ id: p.id, name: p.name, kind: p.kind, aim: p.aim, status: p.status, assetIds: p.assetIds, docIds: p.docIds }, docs ? { docIds: [...on] } : { assetIds: [...on] })), '✓ Saved');
      if (ok) { closeModal(); await refresh(); }
    };
  }
  async function projAction(act) {
    const a = act.dataset.action, d = act.dataset;
    const t = planTargetHere(), p = state.view === 'project' ? projOf(state.projId) : null;
    const plan = () => planOf(t);
    switch (a) {
      case 'projNew': projectForm(null); return;
      case 'projOpen': state.mmSel = ''; go('project', { projId: d.id }); return;
      case 'projEdit': if (p) projectForm(p); return;
      case 'projLinkItems': if (p) projectLinks(p, 'items'); return;
      case 'projLinkDocs': if (p) projectLinks(p, 'docs'); return;
      case 'projStatus': if (p) { await planFlush(); const ok = await run(() => keep.projectSave({ id: p.id, name: p.name, status: d.v }), d.v === 'Done' ? '✓ Marked as done' : '✓ Saved'); if (ok) await refresh(); } return;
      case 'projDelete': if (p && confirm(`Delete the project "${p.name}"? Its mind map, choices, steps and notes go too. (Linked items and documents stay.) You can undo for a minute.`)) { await planFlush(); const ok = await run(() => keep.projectDelete(p.id), 'Project deleted'); if (ok) { await refresh(); go('projects'); } } return;
      case 'projPhotos': if (p) { const r = await run(() => keep.projectFilesPick(p.id)); if (r && r.added) { toast(`✓ ${r.added} added`); await refresh(); setPlanTab(t, 'photos'); rePlan(); } if (r && r.errors.length) toast('⚠ ' + r.errors.slice(0, 3).join(' · '), 7000); } return;
      case 'projPhotoDel': if (p && confirm('Remove this photo from the project? It\'s deleted from OpenSafe.')) { const ok = await run(() => keep.projectFileRemove(p.id, d.f), 'Photo removed'); if (ok) await refresh(); } return;
      case 'planPdf': { await planFlush(); toast('Making the PDF…', 2500); await run(() => keep.planPdf(t)); return; }
      case 'planCaseOpen': state.caseTab = 'plan'; setPlanTab({ caseName: d.case }, 'tasks'); go('case', { caseName: d.case }); return;
      case 'planTab': await planFlush(); setPlanTab(t, d.v); rePlan(); return;
      case 'planCopy': { await planFlush(); const txt = await run(() => keep.planText(t)); if (txt) { await keep.copyText(txt); toast('✓ Copied the plan as text'); } return; }
      case 'planAiWin': await planFlush(); aiWindow((d.kind === 'planNext' ? 'Next on: ' : 'What am I missing: ') + (t.project ? (p && p.name) : t.caseName), d.kind, { target: t }); return;
      case 'planNodeAdd': planNodeText('add'); return;
      case 'planNodeEdit': planNodeText('edit'); return;
      case 'planNodeDone': { const pl = plan(), n = pl.map.nodes.find(x => x.id === state.mmSel); if (n && n.parent) { n.done = !n.done; planSaveSoon(t, pl, true); rePlan(); } return; }
      case 'planNodeDel': { const pl = plan(), n = pl.map.nodes.find(x => x.id === state.mmSel); if (!n || !n.parent) return; const kids = pl.map.nodes.filter(x => x.parent === n.id).length;
        if (kids && !confirm(`Remove "${n.text}" and the ${kids} branch${kids === 1 ? '' : 'es'} under it? (Steps for them stay on the Steps list.)`)) return;
        state.mmSel = n.parent; await planOpRun(t, 'removeNode', { node: n.id }); return; }
      case 'planNodeSteps': { const pl = plan(), n = pl.map.nodes.find(x => x.id === state.mmSel); if (!n) return; await planOpRun(t, 'addTasks', { texts: [n.text], node: n.parent ? n.id : '' }, '✓ Added to Steps'); return; }
      case 'planAiIdeas': { const pl = plan(), n = pl.map.nodes.find(x => x.id === state.mmSel) || pl.map.nodes[0]; const path = []; let c = pl.map.nodes.find(x => x.id === n.parent); while (c && path.length < 6) { path.unshift(c.text); c = pl.map.nodes.find(x => x.id === c.parent); }
        planSuggest('planIdeas', { node: n.text, path: path.join(' › ') }, `Ideas for "${n.text}"`, async (list) => { if (list.length) await planOpRun(t, 'addNodes', { parent: n.id, texts: list }, `✓ ${list.length} added to the map`); }); return; }
      case 'planAiSteps': {
        const go2 = (goal, node) => planSuggest('planSteps', { goal }, `Steps for "${goal}"`, async (list) => { if (list.length) { await planOpRun(t, 'addTasks', { texts: list, node }, `✓ ${list.length} step${list.length === 1 ? '' : 's'} added`); setPlanTab(t, 'tasks'); rePlan(); } });
        if (d.goal) { go2(d.goal, d.node || ''); return; }
        const title = t.project ? (p && p.name) : t.caseName, aim = t.project ? (p && p.aim) : ((caseMetaOf(t.caseName) || {}).aim);
        openModal(`<form class="dialog narrow" id="goalForm"><div class="dh"><h2>${icon('users')}Break a goal into steps</h2></div><div class="db"><label class="f s3">The goal<input name="g" maxlength="300" value="${esc(aim || title || '')}"></label></div>
          <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Ask the secretary</button></div></form>`);
        $('#goalForm').onsubmit = (ev) => { ev.preventDefault(); const g = ev.target.elements.g.value.trim(); if (!g) return; closeModal(); go2(g, ''); };
        return;
      }
      case 'planChoiceNew': {
        openModal(`<form class="dialog" id="chForm"><div class="dh"><h2>${icon('scale')}Weigh up a choice</h2></div><div class="db">
          <label class="f s3">The choice<input name="q" maxlength="200" required placeholder="e.g. Repair the engine or replace it?"></label>
          <label class="f s3">The options, one per line<textarea name="o" rows="4" maxlength="1000" placeholder="Repair it\nReplace it with a new one\nFit a reconditioned one"></textarea></label></div>
          <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Add</button></div></form>`);
        $('#chForm').onsubmit = (ev) => {
          ev.preventDefault(); const f = ev.target, pl = plan();
          let opts = f.elements.o.value.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 8);
          if (!opts.length) opts = ['Option 1', 'Option 2'];
          pl.choices.push({ id: pid(), q: f.elements.q.value.trim().slice(0, 200), picked: '', options: opts.map(n => ({ id: pid(), name: n.slice(0, 120), points: [] })) });
          closeModal(); setPlanTab(t, 'choices'); planSaveSoon(t, pl, true); rePlan();
        };
        return;
      }
      case 'planChoiceDel': { const pl = plan(), c = pl.choices.find(x => x.id === d.c); if (c && (!c.options.some(o => o.points.length) || confirm(`Remove "${c.q || 'this choice'}" and its pros and cons?`))) { pl.choices = pl.choices.filter(x => x !== c); planSaveSoon(t, pl, true); rePlan(); } return; }
      case 'planOptAdd': { const pl = plan(), c = pl.choices.find(x => x.id === d.c); if (c && c.options.length < 8) { c.options.push({ id: pid(), name: `Option ${c.options.length + 1}`, points: [] }); planSaveSoon(t, pl, true); rePlan(); } return; }
      case 'planOptDel': { const pl = plan(), c = pl.choices.find(x => x.id === d.c), o = c && c.options.find(x => x.id === d.o); if (o && (!o.points.length || confirm(`Remove "${o.name}" and its pros and cons?`))) { c.options = c.options.filter(x => x !== o); if (c.picked === o.id) c.picked = ''; planSaveSoon(t, pl, true); rePlan(); } return; }
      case 'planPick': { const pl = plan(), c = pl.choices.find(x => x.id === d.c); if (c) { c.picked = c.picked === d.o ? '' : d.o; planSaveSoon(t, pl, true); rePlan(); } return; }
      case 'planPointDel': { const pl = plan(), c = pl.choices.find(x => x.id === d.c), o = c && c.options.find(x => x.id === d.o); if (o) { o.points = o.points.filter(x => x.id !== d.p); planSaveSoon(t, pl, true); rePlan(); } return; }
      case 'planAiPros': { const pl = plan(), c = pl.choices.find(x => x.id === d.c), o = c && c.options.find(x => x.id === d.o); if (!o) return;
        planSuggest('planProsCons', { q: c.q, option: o.name, others: c.options.filter(x => x !== o).map(x => x.name).join('; ') }, `Pros and cons: ${o.name}`, async (r) => {
          const pts = r.pros.map(x => ({ side: 'pro', text: x })).concat(r.cons.map(x => ({ side: 'con', text: x })));
          if (pts.length) await planOpRun(t, 'addPoints', { choice: c.id, option: o.id, points: pts });
          if (r.checks.length) await planOpRun(t, 'addTasks', { texts: r.checks.map(x => 'Check: ' + x) }, `✓ ${r.checks.length} added to Steps`);
          else if (pts.length) toast(`✓ ${pts.length} added`);
        }); return; }
      case 'planTaskDel': { const pl = plan(), k = pl.tasks.find(x => x.id === d.t); if (k) { pl.tasks = pl.tasks.filter(x => x !== k); pl.spend = pl.spend.filter(s => s.task !== k.id); planSaveSoon(t, pl, true); rePlan(); } return; }
      case 'planSpendDel': { const pl = plan(); pl.spend = pl.spend.filter(s => s.id !== d.s); planSaveSoon(t, pl, true); rePlan(); return; }
    }
  }
  function viewCases() {
    const cs = state.snap.data.libCases || [];
    return `<div class="head"><h1>Cases</h1><span class="sub">${cs.length ? `${cs.length} case${cs.length === 1 ? '' : 's'}` : 'None yet'}</span><span class="spacer"></span>
      <button class="btn askbtn" data-action="casesFind" title="The secretary finds which letters, emails and calls belong together and makes cases of them">${icon('users')}Find my cases…</button>
      ${dd('More', [{ label: 'Ask the secretary…', action: 'libAsk', icon: 'users' }, { label: 'Log a phone call…', action: 'libCallNew', icon: 'phone' }])}
      <button class="btn primary" data-action="libCaseNew" id="casesNewBtn">${icon('plus')}New case…</button></div>
      ${cs.length ? '' : `<p class="lead">A case keeps everything about one matter together: a complaint, a claim, a dispute, a benefit application. Start one now and say what you want from it; letters, calls and files can be added to it later (open a document and choose its case, or drag it onto the case in Folders).</p>`}
      ${casesHtml()}`;
  }
  /** Emails from a mailbox file: pick which to keep (by sender, subject, label or date), then add them. */
  async function mboxDialog(kind) {
    toast('Reading the mailbox…', 2500);
    const r = await run(() => keep.mboxPick()); if (!r) return;
    const heads = r.heads;
    const show = () => {
      const q = ($('#mbQ').value || '').toLowerCase(), from = $('#mbFrom').value;
      const hits = heads.filter(h => (!from || h.date >= from) && (!q || (h.subject + ' ' + h.from + ' ' + h.labels).toLowerCase().includes(q)));
      $('#mbList').innerHTML = hits.slice(0, 400).map(h => `<label class="rowi cprow"><input type="checkbox" value="${h.i}" ${state.mbPick.has(h.i) ? 'checked' : ''}><span><b>${esc(h.subject || '(no subject)')}</b> <span class="meta">${esc([h.from, h.date ? ukDate(h.date) : '', h.labels].filter(Boolean).join(' · '))}</span></span></label>`).join('') + (hits.length > 400 ? `<p class="faint small">…and ${hits.length - 400} more. Narrow it down with the box above.</p>` : '') || '<p class="muted">Nothing matches.</p>';
      $('#mbCount').textContent = `${hits.length} of ${heads.length} shown · ${state.mbPick.size} ticked`;
      state.mbShown = hits;
    };
    state.mbPick = new Set();
    openModal(`<form class="dialog wide" id="mbForm"><div class="dh"><h2>Emails in ${esc(r.name)}</h2></div><div class="db" style="display:block">
      <p class="muted" style="margin-top:0">${heads.length} email${heads.length === 1 ? '' : 's'}. Tick the ones to keep: each is kept in ${kind === 'document' ? 'Documents' : 'Emails'} with its attachments, and its words can be searched. Emails already in OpenSafe are skipped.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end"><label class="f" style="flex:1;min-width:220px">Sender, subject or label<input id="mbQ" placeholder="e.g. Veterans UK, CMS, AFCS"></label><label class="f">From date<input type="date" id="mbFrom"></label>
        <button type="button" class="btn" id="mbAll">Tick all shown</button><button type="button" class="btn ghost" id="mbNone">Untick all</button></div>
      <div class="faint small" id="mbCount" style="margin:8px 0"></div>
      <div class="rows" id="mbList" style="max-height:48vh;overflow:auto"></div></div>
      <div class="df"><label class="f" style="margin-right:auto;flex-direction:row;align-items:center;gap:8px">Add to<select id="mbKind" style="width:auto">${opt('data', 'Emails', kind)}${opt('document', 'Documents', kind)}</select></label>
        <button type="button" class="btn" data-action="close">Cancel</button><button type="submit" class="btn primary">${icon('download')}Add the ticked emails</button></div></form>`);
    $('#mbQ').oninput = show; $('#mbFrom').onchange = show;
    $('#mbList').onchange = (ev) => { const c = ev.target; if (c.type !== 'checkbox') return; const i = Number(c.value); if (c.checked) state.mbPick.add(i); else state.mbPick.delete(i); $('#mbCount').textContent = `${state.mbShown.length} of ${heads.length} shown · ${state.mbPick.size} ticked`; };
    $('#mbAll').onclick = () => { for (const h of state.mbShown) state.mbPick.add(h.i); show(); };
    $('#mbNone').onclick = () => { state.mbPick.clear(); show(); };
    show();
    $('#mbForm').onsubmit = async (ev) => {
      ev.preventDefault();
      if (!state.mbPick.size) { toast('Tick the emails to add first.'); return; }
      const k = $('#mbKind').value, n = state.mbPick.size;
      busy($('#mbForm'), true, `Adding ${n} email${n === 1 ? '' : 's'}…`);
      const res = await run(() => keep.mboxImport([...state.mbPick], k));
      busy($('#mbForm'), false);
      if (!res) return;
      closeModal(); await refresh();
      toast(`✓ ${res.added} email${res.added === 1 ? '' : 's'} added${res.skipped.length ? `, ${res.skipped.length} already in OpenSafe skipped` : ''}${res.errors.length ? `, ${res.errors.length} couldn't be added` : ''}.${res.added ? ' Their words are being read so you can search them.' : ''}`, 6000);
    };
  }
  /** Space used: totals by kind and the biggest files. */
  async function storageDialog() {
    const r = await run(() => keep.storageReport()); if (!r) return;
    const mb = (n) => n >= 1073741824 ? (n / 1073741824).toFixed(2) + ' GB' : n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(n ? 1 : 0, Math.round(n / 1024)) + ' KB';
    const k = r.byKind, parts = [['Photos of items', k.photos], ['Receipts and manuals on items', k.itemFiles], ['Documents', k.documents], ['Emails and other files', k.data], ['Photos and videos of places', k.places], ['Automatic daily copies', k.backups]].filter(x => x[1]);
    openModal(`<div class="dialog"><div class="dh"><h2>Space used: ${mb(r.total)}</h2></div><div class="db">
      <table class="list s3"><tbody>${parts.map(([l, n]) => `<tr><td>${l}</td><td class="num">${mb(n)}</td></tr>`).join('')}</tbody></table>
      <div class="section-title" style="margin-top:14px">Biggest files</div>
      ${r.biggest.length ? `<div class="rows" style="max-height:46vh;overflow:auto">${r.biggest.filter(f => f.bytes).map(f => `<div class="rowi" data-action="storageOpen" data-o="${esc(JSON.stringify(f.open))}"><span style="flex:1;min-width:0"><b>${esc(f.name)}</b><span class="meta"> ${esc(f.what)} · ${esc(f.owner)}</span></span><span class="num nowrap">${mb(f.bytes)}</span></div>`).join('')}</div>` : '<p class="muted">No files yet.</p>'}
      <p class="faint small" style="margin-bottom:0">Click one to open what it belongs to and decide there. A deleted item, document or email stays in Deleted for 30 days in case you change your mind; a single photo or file taken off something is gone straight away.</p></div>
      <div class="df"><button class="btn primary" data-action="close">OK</button></div></div>`);
  }
  // ---------- the secretary: an AI model on this PC, through Ollama ----------
  /** Settings → Secretary: is Ollama there, is the model downloaded, on or off. */
  async function aiCardFill() {
    const box = $('#aiBody'); if (!box) return;
    let r; try { r = await keep.aiStatus(); } catch (e) { box.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    if (!$('#aiBody')) return;
    const st = r.settings, have = new Set(r.status.models.map(m => m.name)), chosen = r.models.find(m => m.name === st.model) || { name: st.model, label: st.model, size: '' };
    const hasModel = have.has(st.model) || have.has(st.model + ':latest');
    box.innerHTML = `<p class="muted" style="margin-top:0">It reads your letters and files and explains them, drafts replies, briefs you on a case and says what to do next, always pointing to the letter each thing came from. It runs on this PC through <b>Ollama</b> (free): your papers are never sent over the internet. It can be slow (a few seconds to a minute or two), and it can get things wrong, so check what it says against the letters. It isn't legal advice.</p>
      <div class="aisteps">
        <div class="aistep ${r.status.running ? 'done' : ''}"><b>1. Ollama</b> ${r.status.running ? `<span class="pill good">${icon('check')}Running${r.status.version ? ' (' + esc(r.status.version) + ')' : ''}</span>` : `<span class="pill warn">Not found</span><div class="faint small">Install Ollama for Windows (Windows 10 22H2 or newer; with an NVIDIA card, drivers 551.61 or newer). Once installed it starts with Windows. Then click Check again.</div><div class="acts"><button class="btn" data-action="aiGetOllama">${icon('download')}Get Ollama…</button><button class="btn ghost" data-action="aiRecheck">Check again</button></div>`}</div>
        <div class="aistep ${hasModel ? 'done' : ''}"><b>2. The model</b> <select id="aiModel" style="width:auto">${r.models.map(m => `<option value="${esc(m.name)}" ${m.name === st.model ? 'selected' : ''}>${esc(m.label)} · ${esc(m.size)}${have.has(m.name) ? ' · downloaded' : ''}</option>`).join('')}${r.status.models.filter(m => !r.models.some(x => x.name === m.name)).map(m => `<option value="${esc(m.name)}" ${m.name === st.model ? 'selected' : ''}>${esc(m.name)} · downloaded</option>`).join('')}</select>
          ${hasModel ? `<span class="pill good">${icon('check')}On this PC</span>` : r.status.running ? `<button class="btn" data-action="aiPullBtn" data-model="${esc(st.model)}">${icon('download')}Download it (${esc(chosen.size || 'a few GB')})</button>` : ''}
          <div id="aiPullBar" class="hidden"><div class="aibar"><span id="aiPullFill"></span></div><span class="faint small" id="aiPullText"></span> <button class="btn small ghost" data-action="aiStop">Stop</button></div></div>
        <div class="aistep"><label class="switch"><input type="checkbox" id="aiOn" ${st.on ? 'checked' : ''} ${r.status.running && hasModel ? '' : 'disabled'}> <b>3. Use the secretary</b></label> <span class="faint small">Adds a <b>Secretary</b> menu to letters and cases, and <b>Ask the secretary</b> to Ask your paperwork.</span></div>
      </div>`;
    meaningFill(r).then(() => apStepFill(st.on));
    $('#aiModel').onchange = async (ev) => { await run(() => keep.aiSettings({ model: ev.target.value })); aiCardFill(); };
    $('#aiOn').onchange = async (ev) => { await run(() => keep.aiSettings({ on: ev.target.checked })); await refresh(); };
  }
  /** Settings → Secretary, step 4: Ask by meaning (a small model that finds passages by what they mean). */
  async function meaningFill(r) {
    const box = $('#aiBody'); if (!box) return;
    let m; try { m = await keep.meaningStatus(); } catch (_) { return; }
    let el = $('#meaningStep'); if (!el) { el = document.createElement('div'); el.id = 'meaningStep'; el.className = 'aistep'; const steps = box.querySelector('.aisteps'); if (!steps) return; steps.append(el); }
    el.classList.toggle('done', m.on && m.hasModel && m.done === m.total);
    const prog = m.now && m.now.error ? `<span class="err small">${esc(m.now.error)}</span>` : m.on && m.hasModel ? `<span class="faint small" id="meaningProg">${m.done === m.total ? `${icon('check')} All ${m.total} papers ready (${m.passages} passages)` : `${m.done} of ${m.total} papers ready${m.now && m.now.title ? ` · reading ${esc(m.now.title)}` : ' · carries on in the background'}`}</span>` : '';
    el.innerHTML = `<label class="switch"><input type="checkbox" id="meaningOn" ${m.on ? 'checked' : ''} ${m.running && m.hasModel ? '' : 'disabled'}> <b>4. Ask by meaning</b></label>
      <span class="faint small">Lets <b>Ask</b> find passages that mean the same as your question even when the words differ ("when do I get paid" finds "your first payment will be made on…"). A small extra model, ${esc(m.model)}, works out the meaning of each passage in the background, on this PC. Papers in the vault are left out.</span>
      ${m.hasModel ? `<span class="pill good">${icon('check')}${esc(m.model)} on this PC</span>` : m.running ? `<button class="btn" data-action="meaningPull">${icon('download')}Download it (${esc(m.size)})</button>` : ''}
      <div id="mPullBar" class="hidden"><div class="aibar"><span></span></div><span class="faint small"></span></div> ${prog}`;
    $('#meaningOn').onchange = async (ev) => { await run(() => keep.aiSettings({ meaning: ev.target.checked })); meaningFill(); };
  }
  /** Settings → Secretary, step 5: Autopilot (it does the clear-cut things itself, with Undo). */
  function apStepFill(aiOn) {
    const steps = $('#aiBody .aisteps'); if (!steps) return;
    let el = $('#apStep'); if (!el) { el = document.createElement('div'); el.id = 'apStep'; el.className = 'aistep'; steps.append(el); }
    const a = apSet(), off = !aiOn;
    el.classList.toggle('done', a.on && aiOn);
    el.innerHTML = `<label class="switch"><input type="checkbox" id="apOn" ${a.on ? 'checked' : ''} ${off ? 'disabled' : ''}> <b>5. Autopilot</b></label>
      <span class="faint small">When the secretary reads a new letter or email, it does the clear-cut things itself instead of waiting for you to click. Only things it's sure of, never over anything you set yourself. Each one goes in <b>What the secretary did</b> (on Home and the Inbox) with Undo.${off ? ' Turn on step 3 first.' : ''}</span>
      <div class="apticks">
        <label class="chk"><input type="checkbox" id="apRemind" ${a.remind ? 'checked' : ''} ${off || !a.on ? 'disabled' : ''}> Set a reminder for its deadline (when it has none)</label>
        <label class="chk"><input type="checkbox" id="apAppt" ${a.appt ? 'checked' : ''} ${off || !a.on ? 'disabled' : ''}> Put appointments in the Calendar (not ones already there)</label>
        <label class="chk"><input type="checkbox" id="apCases" ${a.cases ? 'checked' : ''} ${off || !a.on ? 'disabled' : ''}> Put it in the case it belongs to (only cases you already have)</label></div>
      ${apLog().length ? `<a href="#" class="small" data-action="apAll">Everything it's done (${apLog().length})</a>` : ''}`;
    const save = async (patch) => { await run(() => keep.autopilotSet(patch)); await refresh(); };
    $('#apOn').onchange = (ev) => save({ on: ev.target.checked });
    $('#apRemind').onchange = (ev) => save({ remind: ev.target.checked });
    $('#apAppt').onchange = (ev) => save({ appt: ev.target.checked });
    $('#apCases').onchange = (ev) => save({ cases: ev.target.checked });
  }
  keep.onMeaningStatus(() => { if ($('#meaningStep')) meaningFill(); });
  async function aiPull(model) {
    const job = 'pull-' + Date.now(); state.aiJob = job;
    if ($('#aiPullBar')) $('#aiPullBar').classList.remove('hidden');
    const r = await run(() => keep.aiPull(model, job));
    state.aiJob = null;
    if (r) toast('✓ Downloaded. Tick "Use the secretary" to turn it on.', 5000);
    aiCardFill();
  }
  /** Ready to use? If not, say what's missing and offer to set it up. */
  async function aiReady() {
    let r; try { r = await keep.aiStatus(); } catch (_) { r = null; }
    const have = r ? new Set(r.status.models.map(m => m.name)) : new Set();
    const ok = r && r.status.running && (have.has(r.settings.model) || have.has(r.settings.model + ':latest')) && r.settings.on;
    if (ok) return true;
    openModal(`<div class="dialog narrow"><div class="dh"><h2>${icon('users')}Set up the secretary first</h2></div><div class="db"><p>The secretary is an AI that runs on this PC, so your papers stay here. It needs <b>Ollama</b> (free) and a model downloaded once (about 5 GB). ${!r || !r.status.running ? 'Ollama isn\'t running on this PC yet.' : !(have.has(r.settings.model) || have.has(r.settings.model + ':latest')) ? 'The model isn\'t downloaded yet.' : 'It\'s set up but turned off.'}</p></div>
      <div class="df"><button class="btn" data-action="close">Not now</button><button class="btn primary" data-action="aiSetup">Set it up…</button></div></div>`);
    return false;
  }
  // a little formatting for what it writes: paragraphs, lists, **bold**, and [1] links to the papers
  function aiHtml(t, sources) {
    const link = (h) => h.replace(/\[(\d{1,2})\]/g, (m, n) => { const x = (sources || []).find(y => y.n === Number(n)); return x ? `<a href="#" class="aisrc" data-action="libOpen" data-lib="${esc(x.id)}" title="${esc(x.title)}">[${n}]</a>` : m; });
    const inline = (l) => link(esc(l).replace(/^#{1,4}\s*/, '')).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    return String(t).split(/\n{2,}/).map(par => {
      const ls = par.split('\n').filter(l => l.trim());
      if (!ls.length) return '';
      const isList = ls.every(l => /^\s*([-*•]|\d+[.)])\s+/.test(l));
      if (isList) { const ol = /^\s*\d/.test(ls[0]); return `<${ol ? 'ol' : 'ul'}>${ls.map(l => `<li>${inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''))}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`; }
      return `<p>${ls.map(inline).join('<br>')}</p>`;
    }).join('');
  }
  /** Ask the secretary something, showing the answer as it's written. */
  async function aiDialog(title, kind, args, opts = {}) {
    if (!(await aiReady())) return null;
    const job = 'ai-' + Date.now(); state.aiJob = job; state.aiLast = ''; state.aiTyping = job;
    openModal(`<div class="dialog wide" id="aiDlg"><div class="dh"><h2>${icon('users')}${esc(title)}</h2></div><div class="db" style="display:block">
      <div id="aiOut" class="aiout"><p class="muted">Reading… On this PC this can take a few seconds to a minute or two.</p></div><div id="aiSrc"></div>
      <p class="faint small" style="margin-bottom:0">Written by an AI on this PC from your papers. It can get things wrong: check it against the letters (click a [number] to open one). It isn't legal advice.</p></div>
      <div class="df"><button class="btn ghost" data-action="aiStop" id="aiStopBtn">Stop</button>${opts.saveTo ? `<button class="btn" data-action="aiSaveNote" data-id="${esc(opts.saveTo)}" id="aiSaveBtn" disabled>${icon('file')}Save in its notes</button>` : ''}<button class="btn" data-action="aiCopy">${icon('copy')}Copy</button><button class="btn primary" data-action="close">Close</button></div></div>`);
    let res;
    try { res = await keep.aiRun(kind, args, job); } catch (e) {
      state.aiJob = null;
      if ($('#aiOut') && state.aiTyping === job) $('#aiOut').innerHTML = /abort/i.test(e.message) ? '<p class="muted">Stopped.</p>' : `<p class="err">${esc(String(e.message).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))}</p>`;
      return null;
    }
    state.aiJob = null; state.aiLast = res.text;
    if (state.aiTyping !== job || !$('#aiOut')) return res;
    $('#aiOut').innerHTML = aiHtml(res.text, res.sources);
    $('#aiSrc').innerHTML = res.sources.length ? `<div class="section-title" style="margin-top:12px">Read from</div>${res.sources.map(x => `<a href="#" class="aisrcrow" data-action="libOpen" data-lib="${esc(x.id)}"><b>[${x.n}]</b> ${esc(x.title)}<span class="faint"> · ${esc([x.from, x.date ? ukDate(x.date) : '', x.where].filter(Boolean).join(' · '))}</span></a>`).join('')}` : '';
    if ($('#aiStopBtn')) $('#aiStopBtn').remove();
    if ($('#aiSaveBtn')) $('#aiSaveBtn').disabled = false;
    return res;
  }
  /** Draft a reply: say what it's for, then it's written into a new letter you can change. */
  async function aiReplyForm(id) {
    if (!(await aiReady())) return;
    const e = libEntry(id); if (!e) return;
    openModal(`<form class="dialog" id="aiReplyForm"><div class="dh"><h2>${icon('edit')}Draft a reply to "${esc(e.title)}"</h2></div><div class="db">
      <label class="f s3">What should the reply do?<select name="aim">${['Ask them to explain their decision and how they worked it out', 'Ask them to look at the decision again (a mandatory reconsideration or review)', 'Send the information or evidence they asked for', 'Complain about a delay or a missed deadline', 'Accept it and confirm what happens next', 'Ask for copies of the information they hold about me (a subject access request)', 'Something else (say below)'].map(a => `<option>${esc(a)}</option>`).join('')}</select></label>
      <label class="f s3">Points to make (optional)<textarea name="points" rows="4" maxlength="2000" placeholder="e.g. my income is my Armed Forces pension and EDP, not my old Army salary; I sent payslips on 3 October"></textarea></label>
      <p class="faint small s3" style="margin:0">The secretary writes the middle of the letter from this letter${e.caseName ? ' and the case\'s timeline' : ''}. It then opens as a new letter for you to check, change and send. Anything it isn't sure of is in [square brackets].</p></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button type="submit" class="btn primary">${icon('edit')}Write the draft</button></div></form>`);
    $('#aiReplyForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target), aim = fd.get('aim'), points = fd.get('points');
      closeModal();
      await aiWindow('Reply to ' + e.title, 'reply', { id, aim, points });
    };
  }
  /** The secretary works in its own window, so OpenSafe can be used while it reads. */
  async function aiWindow(title, kind, args) {
    if (!(await aiReady())) return;
    const r = await run(() => keep.aiWindow({ title, kind, args }));
    if (r) toast('The secretary is working in its own window. Carry on: it flashes in the taskbar when it\'s ready.', 5000);
  }
  // from the secretary's window: open a letter it read, or put a drafted reply into a new letter
  keep.onNavCase((name) => { closeModal(); go('case', { caseName: name }); });
  // the story being written: a bar on the case page fills as the secretary goes
  keep.onCaseStoryProgress((d) => {
    state.storyProg = d;
    const el = $('#view .cstory .sprog'); if (!el || state.view !== 'case' || (state.caseName || '').toLowerCase() !== d.name.toLowerCase()) return;
    const p = Math.max(Number(el.dataset.p || 0), Math.min(100, Math.round(d.pct * 100))); el.dataset.p = p;
    el.querySelector('.pfill').style.width = p + '%'; el.querySelector('.ptext').textContent = `${d.text} ${p}%`;
  });
  keep.onNavLibOpen((id) => {
    id = String(id || '');
    if (id.startsWith('item:')) { const a = asset(id.slice(5)); if (a) { closeModal(); go('item', { itemId: a.id }); } else toast('That item has been deleted, or it\'s in the locked vault.'); return; }
    if (id.startsWith('project:')) { if (projOf(id.slice(8))) { closeModal(); go('project', { projId: id.slice(8) }); } else toast('That project has been deleted.'); return; }
    if (libEntry(id)) { closeModal(); go('libitem', { libId: id }); } else toast('That one has been deleted, or it\'s in the locked vault.');
  });
  keep.onAiToLetter(async ({ id, text }) => {
    const d = await run(() => keep.letterDraft(id)); if (!d) return;
    d.letter.body = String(text || '').replace(/^\s*dear [^\n]*\n+/i, '').replace(/\n+\s*yours (sincerely|faithfully)[\s\S]*$/i, '').trim();
    letterForm(d, null);
    toast('The draft is in the letter. Check every fact and fill in anything in [square brackets] before sending.', 7000);
  });
  // ---------- the Calendar: a month of everything with a date, and your own appointments ----------
  const CAL_KINDS = { appt: ['Appointments', 2], letter: ['From letters', 5], reminder: ['Reminders', 7], bill: ['Bills', 4], income: ['Income', 1] };
  const isoD = (d) => d.toISOString().slice(0, 10);
  const calToday = () => (state.snap.data.budgetCalc && state.snap.data.budgetCalc.today) || isoD(new Date(Date.now() - new Date().getTimezoneOffset() * 6e4));
  // the grid runs Monday to Sunday and covers whole weeks
  function calRange(month) {
    const first = new Date(month + '-01T00:00:00Z'), start = new Date(first); start.setUTCDate(1 - ((first.getUTCDay() + 6) % 7));
    const last = new Date(first); last.setUTCMonth(last.getUTCMonth() + 1); last.setUTCDate(0);
    const end = new Date(last); end.setUTCDate(last.getUTCDate() + (7 - ((last.getUTCDay() + 6) % 7) - 1));
    return [isoD(start), isoD(end)];
  }
  const weekOf = (d) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); const e = new Date(x); e.setUTCDate(x.getUTCDate() + 6); return [isoD(x), isoD(e)]; };
  const calSpan = (c) => c.mode === 'week' ? weekOf(c.day) : calRange(c.month);
  const HOUR0 = 7, HOUR1 = 22, HPX = 44; // the week grid: 7am to 10pm, 44px an hour
  const mins = (t) => { const m = /^(\d\d):(\d\d)$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  function weekHtml(c, byDay, today) {
    const [from] = weekOf(c.day), days = [...Array(7)].map((_, i) => { const d = new Date(from + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + i); return isoD(d); });
    const top = (m) => Math.max(0, Math.min((HOUR1 - HOUR0) * 60, m - HOUR0 * 60)) / 60 * HPX;
    const col = (d) => { const L = byDay[d] || [], timed = L.filter(x => mins(x.time) != null), allDay = L.filter(x => mins(x.time) == null);
      // side by side when they overlap
      const lanes = []; const placed = timed.map(x => { const s0 = mins(x.time), e0 = Math.max(s0 + 30, mins(x.endTime) || s0 + 60); let lane = lanes.findIndex(end => end <= s0); if (lane < 0) { lane = lanes.length; lanes.push(e0); } else lanes[lane] = e0; return { x, s0, e0, lane }; });
      const n = Math.max(1, lanes.length);
      return `<div class="wkcol${d === today ? ' today' : ''}${d === c.day ? ' sel' : ''}"><div class="wkhead" data-action="calDay" data-d="${d}"><span>${new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })}</span> <b>${+d.slice(8)}</b></div>
        <div class="wkall">${allDay.map(x => calChip(x)).join('')}</div>
        <div class="wkhours" data-action="calSlot" data-d="${d}" style="height:${(HOUR1 - HOUR0) * HPX}px">${placed.map(({ x, s0, e0, lane }) => `<div class="wkev" style="top:${top(s0)}px;height:${Math.max(20, top(e0) - top(s0) - 2)}px;left:${lane / n * 100}%;width:${100 / n}%">${calChip(x, true)}</div>`).join('')}</div></div>`; };
    return `<div class="wkgrid"><div class="wkcol wktimes"><div class="wkhead"></div><div class="wkall"></div><div class="wkhours" style="height:${(HOUR1 - HOUR0) * HPX}px">${[...Array(HOUR1 - HOUR0)].map((_, i) => `<span style="top:${i * HPX}px">${String(HOUR0 + i).padStart(2, '0')}:00</span>`).join('')}</div></div>${days.map(col).join('')}</div>`;
  }
  async function calLoad() {
    const c = state.cal; const [from, to] = calSpan(c), key = from + to + '|' + state.calGen;
    if (c.key === key && c.events) return;
    c.key = key; const ev = await keep.calendarEvents(from, to).catch(() => null);
    if (c.key !== key) return; c.events = ev || []; if (state.view === 'calendar') render();
  }
  const calRef = (x) => { const r = x.ref || {};
    return r.appointmentId && x.kind === 'appt' ? `data-action="apptEdit" data-id="${esc(r.appointmentId)}"` : r.appointmentId ? `data-action="apptEdit" data-id="${esc(r.appointmentId)}"`
      : r.awardId ? 'data-action="bTab" data-t="awards"' : r.statement ? 'data-action="bStatementRem"' : r.projectId ? `data-action="projOpen" data-id="${esc(r.projectId)}"`
      : r.casePlan ? `data-action="planCaseOpen" data-case="${esc(r.caseName)}"` : r.regularId ? `data-action="bOpenRegular" data-id="${esc(r.regularId)}"`
      : r.complaintId ? `data-action="libCaseOpen" data-case="${esc(r.caseName || '')}"` : r.libraryId ? `data-action="libOpen" data-lib="${esc(r.libraryId)}"`
      : r.policyId ? 'data-nav="policies"' : r.assetId ? `data-open="${esc(r.assetId)}"` : ''; };
  const calChip = (x, long) => `<button type="button" class="calchip k${CAL_KINDS[x.kind][1]}" ${calRef(x)} title="${esc([x.time, x.title, x.sub].filter(Boolean).join(' · '))}">${x.time ? `<i>${esc(x.time)}</i> ` : ''}${esc(x.kind === 'bill' || x.kind === 'income' ? `${x.title} ${gbp(x.kind === 'bill' ? -x.amount : x.amount, true)}` : x.title)}${long && x.sub ? `<small>${esc(x.sub)}</small>` : ''}</button>`;
  function viewCalendar() {
    const today = calToday();
    state.cal = state.cal || { month: today.slice(0, 7), day: today, hide: lsGet('calHide', []) || [] };
    const c = state.cal; c.mode = c.mode || lsGet('calMode', 'month'); const [from, to] = calRange(c.month); calLoad();
    const ev = (c.events || []).filter(x => !c.hide.includes(x.kind)), byDay = {};
    for (const x of ev) (byDay[x.date] = byDay[x.date] || []).push(x);
    const days = []; for (let d = new Date(from + 'T00:00:00Z'); isoD(d) <= to; d.setUTCDate(d.getUTCDate() + 1)) days.push(isoD(d));
    const wk = weekOf(c.day), fmt = (d, o) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', Object.assign({ timeZone: 'UTC' }, o));
    const title = c.mode === 'week' ? `${fmt(wk[0], { day: 'numeric', month: wk[0].slice(5, 7) === wk[1].slice(5, 7) ? undefined : 'short' })} – ${fmt(wk[1], { day: 'numeric', month: 'short', year: 'numeric' })}` : new Date(c.month + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const cell = (d) => { const L = byDay[d] || [], more = L.length - 4;
      return `<div class="calday${d.slice(0, 7) !== c.month ? ' other' : ''}${d === today ? ' today' : ''}${d === c.day ? ' sel' : ''}" data-action="calDay" data-d="${d}"><span class="calnum">${+d.slice(8)}</span>${L.slice(0, 4).map(x => calChip(x)).join('')}${more > 0 ? `<span class="calmore">+${more} more</span>` : ''}</div>`; };
    const dayL = byDay[c.day] || [];
    return `<div class="head"><h1>Calendar</h1><span class="sub">Everything with a date in one place: your appointments, dates in letters, reminders, and bills and income</span><span class="spacer"></span>
      <button class="btn" data-action="calPrint" title="A PDF of this ${c.mode} to print">${icon('printer')}Print…</button><button class="btn" data-action="calIcs" title="A calendar file for Google Calendar, Outlook or your phone">${icon('download')}Export…</button><button class="btn primary" data-action="apptNew" data-d="${esc(c.day)}">${icon('plus')}Add appointment</button></div>
      <div class="calbar"><button class="btn" data-action="calMove" data-n="-1" aria-label="Previous ${c.mode}">‹</button><h2 class="calt">${esc(title)}</h2><button class="btn" data-action="calMove" data-n="1" aria-label="Next ${c.mode}">›</button><button class="btn" data-action="calMove" data-n="0">Today</button>
        <span class="seg"><button type="button" class="btn${c.mode === 'month' ? ' on' : ''}" data-action="calMode" data-m="month">Month</button><button type="button" class="btn${c.mode === 'week' ? ' on' : ''}" data-action="calMode" data-m="week">Week</button></span>
        <span class="spacer"></span>${Object.entries(CAL_KINDS).map(([k, [l, n]]) => `<label class="calkind k${n}"><input type="checkbox" data-action="calKind" data-k="${k}" ${c.hide.includes(k) ? '' : 'checked'}> ${esc(l)}</label>`).join('')}</div>
      <div class="calwrap${c.mode === 'week' ? ' wide' : ''}">${c.mode === 'week' ? weekHtml(c, byDay, today) : `<div class="calgrid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(w => `<div class="calwd">${w}</div>`).join('')}${days.map(cell).join('')}</div>`}
      <div class="card calside"><h2>${esc(new Date(c.day + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }))}</h2>
        ${c.events ? dayL.length ? dayL.map(x => calChip(x, true) + (x.kind === 'appt' ? `<button type="button" class="btn sm" data-action="apptPack" data-id="${esc(x.ref.appointmentId)}">${icon('download')}Appointment pack…</button>` : '') + (x.kind === 'letter' ? `<button type="button" class="btn sm" data-action="apptFromLetter" data-lib="${esc(x.ref.libraryId)}" data-d="${esc(x.date)}" data-t="${esc(x.title)}">${icon('plus')}Make it an appointment</button>` : '')).join('') : '<p class="meta">Nothing on this day.</p>' : '<p class="meta shimmer">Loading…</p>'}
        <button class="btn" data-action="apptNew" data-d="${esc(c.day)}">${icon('plus')}Add an appointment on this day</button></div></div>`;
  }
  function calIcsForm() {
    openModal(`<form class="dialog" id="ciForm"><div class="dh"><h2>Export to Google, Outlook or your phone</h2></div><div class="db">
      <p class="s3">This saves the next 12 months as a calendar file (.ics). Import it in Google Calendar (Settings → Import &amp; export), Outlook (File → Open &amp; Export → Import/Export) or open it on your phone. It's a copy: export again after changes. A calendar may add a second copy of an entry when you import again, so it's tidiest to import into a calendar of its own (e.g. "OpenSafe") that you can clear and re-import.</p>
      ${Object.entries(CAL_KINDS).map(([k, [l]]) => `<label class="switch s3"><input type="checkbox" name="${k}" ${k === 'bill' || k === 'income' ? '' : 'checked'}> ${esc(l)}</label>`).join('')}
      <div class="err s3" id="ciErr"></div></div><div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save file…</button></div></form>`);
    $('#ciForm').onsubmit = async (ev) => {
      ev.preventDefault(); const kinds = Object.keys(CAL_KINDS).filter(k => ev.target.elements[k].checked);
      if (!kinds.length) { $('#ciErr').textContent = 'Tick at least one kind.'; return; }
      const r = await run(() => keep.calendarIcs(kinds)); if (!r) return;
      closeModal(); toast(`✓ Saved ${r.count} date${r.count === 1 ? '' : 's'} to the calendar file`, 6000);
    };
  }
  /** The secretary's suggestions for an appointment: tick the ones to keep; they're added to the questions and the list to bring. */
  async function apptSuggestForm(id) {
    const a = (state.snap.data.appointments || []).find(x => x.id === id); if (!a) return;
    openModal(`<div class="dialog"><div class="dh"><h2>Getting ready: ${esc(a.title)}</h2></div><div class="db"><p class="s3 muted">${icon('users')} The secretary is reading ${a.libraryId ? 'the letter' : ''}${a.libraryId && a.caseName ? ' and ' : ''}${a.caseName ? 'the case' : ''}… this can take a minute.</p></div><div class="df"><button type="button" class="btn" data-action="close">Cancel</button></div></div>`);
    let r; try { r = await keep.apptSuggest(id); } catch (err) { if ($('.dialog .db')) $('.dialog .db').innerHTML = `<p class="err s3">${esc(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))}</p>`; return; }
    if (!$('#modal') || $('#modal').classList.contains('hidden')) return; // closed while it was reading
    const src = (n) => { const u = r.sources.find(x => x.n === n); return u ? ` <a href="#" class="meta" data-action="libOpen" data-lib="${esc(u.id)}">[${n}] ${esc(u.title)}</a>` : ''; };
    const list = (k, rows) => rows.length ? rows.map((x, i) => `<label class="rowi"><input type="checkbox" name="${k}" value="${i}" checked><span style="flex:1;min-width:0">${esc(x.text)}${src(x.from)}</span></label>`).join('') : '<p class="meta">None suggested.</p>';
    openModal(`<form class="dialog" id="sgForm"><div class="dh"><h2>Getting ready: ${esc(a.title)}</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">Suggested by the secretary from ${r.sources.length ? r.sources.map(u => `[${u.n}]`).join(' ') : 'the case'}. Untick any you don't want; the rest are added to the appointment. Check them against the letters: it can get things wrong.</p>
      <div class="section-title s3">Questions and points to raise</div><div class="rows s3">${list('q', r.questions)}</div>
      <div class="section-title s3">To bring</div><div class="rows s3">${list('b', r.bring)}</div>
      </div><div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Add the ticked ones</button></div></form>`);
    $('#sgForm').onsubmit = async (ev) => {
      ev.preventDefault(); const f = ev.target;
      const pick = (k, rows) => [...f.querySelectorAll(`input[name=${k}]:checked`)].map(x => rows[+x.value].text);
      const join = (old, add) => { const have = String(old || '').split('\n').map(x => x.trim()).filter(Boolean), low = new Set(have.map(x => x.toLowerCase())); for (const x of add) if (!low.has(x.trim().toLowerCase())) { have.push(x.trim()); low.add(x.trim().toLowerCase()); } return have.join('\n'); };
      const cur = (state.snap.data.appointments || []).find(x => x.id === id) || a;
      const r2 = await run(() => keep.apptSave(Object.assign({}, cur, { questions: join(cur.questions, pick('q', r.questions)), bring: join(cur.bring, pick('b', r.bring)) }))); if (!r2) return;
      await refresh(); apptForm((state.snap.data.appointments || []).find(x => x.id === id)); toast('✓ Added to the appointment');
    };
  }
  /** Choose what goes in an appointment pack: the front page, then the letters ticked. */
  function packForm(a) {
    const lib = state.snap.data.library || [], k = (a.caseName || '').toLowerCase();
    const inCase = k ? lib.filter(e => (e.caseName || '').toLowerCase() === k && (e.files || []).length) : [];
    const list = [...new Map([...(a.libraryId ? lib.filter(e => e.id === a.libraryId) : []), ...inCase.sort((x, y) => onDate(y).localeCompare(onDate(x)))].map(e => [e.id, e])).values()].slice(0, 25);
    openModal(`<form class="dialog" id="pkForm"><div class="dh"><h2>Appointment pack: ${esc(a.title)}</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">One PDF to take with you: a front page with when and where, your questions with space for answers, a tick list of what to bring${a.libraryId ? ', the key points of the letter about it' : ''}${a.caseName ? ' and the latest events in the case' : ''}, then the letters you tick below, with page numbers.</p>
      ${a.caseName ? `<label class="switch s3"><input type="checkbox" name="timeline" checked> The latest events in ${esc(a.caseName)}</label>` : ''}
      <div class="section-title s3">Letters to put in</div>
      ${list.length ? `<div class="rows s3" style="max-height:40vh;overflow:auto">${list.map(e => `<label class="rowi"><input type="checkbox" name="att" value="${esc(e.id)}" ${e.id === a.libraryId ? 'checked' : ''}><span style="flex:1;min-width:0"><b>${esc(e.title)}</b> <span class="meta">${esc([e.from, ukDate(onDate(e))].filter(Boolean).join(' · '))}</span></span></label>`).join('')}</div>` : `<p class="s3 meta">${a.caseName ? 'No documents in this case have files yet.' : 'Choose a case for the appointment to pick its letters here.'}</p>`}
      </div><div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('download')}Make the PDF…</button></div></form>`);
    $('#pkForm').onsubmit = async (ev) => {
      ev.preventDefault(); const f = ev.target;
      const attach = [...f.querySelectorAll('input[name=att]:checked')].map(x => x.value);
      const r = await run(() => keep.apptPack(a.id, { attach, timeline: f.elements.timeline ? f.elements.timeline.checked : false })); if (!r) return;
      closeModal(); toast(`✓ Pack saved${r.documents ? ` with ${r.documents} letter${r.documents === 1 ? '' : 's'}` : ''}`, 5000);
    };
  }
  function apptForm(a, date) {
    a = a || { date: date || calToday(), remind: true };
    const cases = (state.snap.data.libCases || []).map(c => c.name);
    openModal(`<form class="dialog" id="apForm"><div class="dh"><h2>${a.id ? 'Edit appointment' : 'Add an appointment'}</h2></div><div class="db">
      <label class="f s3">What<input name="title" maxlength="160" required value="${esc(a.title || '')}" placeholder="e.g. PIP assessment, dentist, tribunal hearing"></label>
      <label class="f">Day<input type="date" name="date" required value="${esc(a.date || '')}"></label>
      <label class="f">From (optional)<input type="time" name="time" value="${esc(a.time || '')}"></label><label class="f">To<input type="time" name="endTime" value="${esc(a.endTime || '')}"></label>
      <label class="f s2">Where<input name="where" maxlength="200" value="${esc(a.where || '')}"></label>
      <label class="f">Case<select name="caseName"><option value="">(none)</option>${cases.map(c => opt(c, c, a.caseName || '')).join('')}</select></label>
      <label class="f s3">Notes<textarea name="notes" rows="2" maxlength="2000">${esc(a.notes || '')}</textarea></label>
      <label class="f s3">My questions and what I want to say (one a line)<textarea name="questions" rows="3" maxlength="4000" placeholder="e.g. How will the mobility part be assessed?">${esc(a.questions || '')}</textarea></label>
      <label class="f s3">To bring (one a line)<textarea name="bring" rows="2" maxlength="2000" placeholder="e.g. Photo ID&#10;List of medication">${esc(a.bring || '')}</textarea></label>
      <label class="switch s3"><input type="checkbox" name="remind" ${a.remind !== false ? 'checked' : ''}> Show it in Reminders the week before</label>
      <div class="err s3" id="apErr"></div></div>
      <div class="df">${a.id ? `<button type="button" class="btn danger" data-action="apptDelete" data-id="${esc(a.id)}" style="margin-right:auto">${icon('trash')}Delete</button><button type="button" class="btn" data-action="apptPack" data-id="${esc(a.id)}">${icon('download')}Appointment pack…</button>${(state.snap.data.settings.ai || {}).on ? `<button type="button" class="btn" data-action="apptSuggest" data-id="${esc(a.id)}" title="The secretary reads the letter and the case and suggests questions and things to bring">${icon('users')}Suggest…</button>` : ''}` : ''}<button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    $('#apForm').onsubmit = async (ev) => {
      ev.preventDefault(); const el = ev.target.elements;
      if (el.endTime.value && (!el.time.value || el.endTime.value <= el.time.value)) { $('#apErr').textContent = 'The end time must be after the start time.'; return; }
      try { await keep.apptSave({ id: a.id, libraryId: a.libraryId, title: el.title.value, date: el.date.value, time: el.time.value, endTime: el.endTime.value, where: el.where.value, caseName: el.caseName.value, notes: el.notes.value, questions: el.questions.value, bring: el.bring.value, remind: el.remind.checked }); }
      catch (err) { $('#apErr').textContent = String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); return; }
      closeModal(); toast('✓ Appointment saved'); if (state.cal) { state.cal.month = el.date.value.slice(0, 7); state.cal.day = el.date.value; } await refresh();
    };
  }
  // ---------- the Inbox: new letters, with what the secretary made of each, dealt with one click at a time ----------
  const inboxList = () => libEntries('document').filter(e => e.inbox === 'new').sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  const inboxCount = () => ((state.snap && state.snap.data && state.snap.data.library) || []).filter(e => e.inbox === 'new').length;
  keep.onInboxStatus((st) => { state.inboxNow = st;
    if (state.view === 'files') { const el = $('#mailRead .msec'), t = el && mailThreads().find(x => x.key === state.mailSel); if (el && t) el.outerHTML = mailSecHtml(t); }
    if (state.view === 'inbox') { const el = $('#inboxNow'); if (el) { el.innerHTML = inboxNowHtml(); el.style.display = st ? '' : 'none'; } } });
  const inboxNowHtml = () => state.inboxNow ? `${icon('users')} The secretary is reading <b>${esc(state.inboxNow.title)}</b>${state.inboxNow.left > 1 ? ` (${state.inboxNow.left - 1} more after it)` : ''}…` : '';
  function viewInbox() {
    const list = inboxList(), ai = (state.snap.data.settings.ai || {}).on;
    const ACT = { nothing: 'Nothing to do', reply: 'Reply', 'send something': 'Send something', pay: 'Pay', 'phone them': 'Phone them', 'go to an appointment': 'Go to an appointment', 'keep for records': 'Keep for your records' };
    const card = (e) => { const p = e.prep || {}, kp = (e.points || []).filter(x => !x.hidden).slice(0, 4);
      return `<div class="card inboxcard"><div class="ibhead"><div style="min-width:0"><a href="#" data-action="libOpen" data-lib="${esc(e.id)}"><b>${esc(e.title)}</b></a><div class="meta">${esc([e.from, ukDate(onDate(e)), e.ref ? 'Ref ' + e.ref : '', e.caseName].filter(Boolean).join(' · '))}</div></div>
          ${p.action ? `<span class="pill ${p.action === 'nothing' || p.action === 'keep for records' ? '' : 'warn'}">${esc(ACT[p.action] || p.action)}</span>` : ''}</div>
        ${p.summary ? `<p class="ibsum">${esc(p.summary)}</p>${p.whatToDo ? `<p class="ibdo"><b>What to do:</b> ${esc(p.whatToDo)}</p>` : ''}
          ${p.appointment ? `<p class="ibdl">${icon('calendar')} <b>${esc(p.appointment.what || 'Appointment')}: ${ukDate(p.appointment.date)}${p.appointment.time ? ', ' + esc(p.appointment.time) + (p.appointment.endTime ? '–' + esc(p.appointment.endTime) : '') : ''}</b>${p.appointment.where ? ` <span class="meta">${esc(p.appointment.where)}</span>` : ''}</p>` : ''}
          ${p.deadline ? `<p class="ibdl">${icon('calendar')} <b>By ${ukDate(p.deadline)}</b>${p.deadlineWords ? ` <span class="meta">"${esc(p.deadlineWords)}"</span>` : ''}</p>` : ''}`
          : p.error ? `<p class="meta">The secretary couldn't read it: ${esc(p.error)} <a href="#" data-action="ibReread" data-id="${esc(e.id)}">Try again</a></p>`
          : kp.length ? `<ul class="kpts">${kp.map(x => `<li class="kp-${x.kind}"><b>${esc(x.label)}${x.date ? ' ' + ukDate(x.date) : ''}:</b> ${esc(x.text.length > 200 ? x.text.slice(0, 200) + '…' : x.text)}</li>`).join('')}</ul>` : `<p class="meta">${!(e.files || []).length ? `No file with this letter yet, so there's nothing to read. <a href="#" data-action="libOpen" data-lib="${esc(e.id)}">Open it</a> and drop the scan or PDF onto it.` : !e.hasText ? 'OpenSafe is still reading its words.' : ai ? 'Waiting for the secretary to read it.' : 'Set up the secretary (Settings) to get a summary of each letter here.'}</p>`}
        <div class="ibacts"><button class="btn small primary" data-action="ibDone" data-id="${esc(e.id)}">${icon('check')}Done</button>
          ${p.deadline && e.actBy !== p.deadline ? `<button class="btn small" data-action="ibRemind" data-id="${esc(e.id)}" data-d="${esc(p.deadline)}">${icon('bell')}Remind me by ${ukDate(p.deadline)}</button>` : e.actBy ? `<span class="pill">${icon('bell')}Reminder ${ukDate(e.actBy)}</span>` : ''}
          ${p.appointment ? ((state.snap.data.appointments || []).some(a => a.libraryId === e.id) ? `<span class="pill good">${icon('calendar')}In your calendar</span>` : `<button class="btn small" data-action="ibAppt" data-id="${esc(e.id)}">${icon('calendar')}Add to calendar</button>`) : ''}
          ${p.caseName && !e.caseName ? `<button class="btn small" data-action="ibCase" data-id="${esc(e.id)}" data-case="${esc(p.caseName)}">${icon('folder')}Put in ${esc(p.caseName)}</button>` : ''}
          ${p.draft ? `<button class="btn small" data-action="ibDraft" data-id="${esc(e.id)}">${icon('edit')}Use the draft reply</button>` : !e.sent ? `<button class="btn small ghost" data-action="ibReply" data-id="${esc(e.id)}">Write a reply…</button>` : ''}
          <button class="btn small ghost" data-action="libOpen" data-lib="${esc(e.id)}">Open</button>${p.summary ? `<button class="btn small ghost" data-action="ibReread" data-id="${esc(e.id)}" title="Read it again">↻</button>` : ''}</div></div>`; };
    return `<div class="head"><h1>Inbox</h1><span class="sub">${list.length ? `${list.length} letter${list.length === 1 ? '' : 's'} to deal with` : 'Nothing waiting'}</span><span class="spacer"></span>
        ${list.length > 1 ? `<button class="btn" data-action="ibAllDone">${icon('check')}Mark all done</button>` : ''}<button class="btn primary" data-action="libAdd" data-kind="document">${icon('plus')}Add a letter…</button></div>
      <p class="muted" style="margin-top:0">New letters from other people land here (scanned, added, from the watched folder or your phone). ${ai ? 'The secretary on your PC reads each one in the background and says what it is, what to do and by when, which case it belongs to, and drafts a reply when one is needed. Check what it says against the letter.' : 'Set up the secretary in Settings and it will read each one for you in the background.'} <b>Done</b> takes it out of the Inbox (it stays in Documents).</p>
      <div class="note" id="inboxNow" ${state.inboxNow ? '' : 'style="display:none"'}>${inboxNowHtml()}</div>
      ${ai ? apDidHtml({ days: 7 }) : ''}
      ${list.length ? `<div class="inboxlist">${list.map(card).join('')}</div>` : `<div class="card empty">${icon('check')} Your Inbox is empty.</div>`}`;
  }
  // ---------- the secretary's autopilot: what it did by itself, each with Undo ----------
  const apLog = () => (((state.snap || {}).data || {}).autopilotLog || []);
  const apSet = () => { const a = ((((state.snap || {}).data || {}).settings || {}).autopilot) || {}; return { on: a.on === true, remind: a.remind !== false, appt: a.appt !== false, cases: a.cases !== false }; };
  const apDay = (at) => { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const apToday = () => apDay(new Date().toISOString());
  function apDayName(day) {
    const t = apToday(), y = apDay(new Date(Date.now() - 864e5).toISOString());
    return day === t ? 'Today' : day === y ? 'Yesterday' : new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
  }
  function apRowHtml(x) {
    const ic = x.kind === 'remind' ? 'bell' : x.kind === 'appt' ? 'calendar' : 'folder';
    const what = String(x.detail || '').replace(/\d{4}-\d\d-\d\d/g, (d) => ukDate(d));
    const gone = !libEntry(x.entryId);
    return `<div class="aprow${x.undone ? ' undone' : ''}" data-ap="${esc(x.id)}">${icon(ic)}<span class="apwhat"><b>${esc(what)}</b>
        <span class="meta">${x.mail ? 'email' : 'letter'}: ${gone ? esc(x.title || '') : `<a href="#" data-action="libOpen" data-lib="${esc(x.entryId)}">${esc(x.title || 'Open it')}</a>`} · ${esc(new Date(x.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}</span></span>
      ${x.undone ? '<span class="pill">Undone</span>' : `<button class="btn small ghost" data-action="apUndo" data-ids="${esc(x.id)}" title="Undo this">${icon('undo')}Undo</button>`}</div>`;
  }
  /** "What the secretary did": the last few days (Home shows only what's new since you last said Got it). */
  function apDidHtml(opts = {}) {
    const days = opts.days || 7, since = apDay(new Date(Date.now() - (days - 1) * 864e5).toISOString());
    let list = apLog().filter(x => apDay(x.at) >= since);
    if (opts.home) { const seen = lsGet('apSeenAt', ''); list = list.filter(x => !x.undone && x.at > seen); }
    if (!list.length) return opts.home || !apSet().on ? '' : `<div class="card apcard"><h2>${icon('users')}What the secretary did</h2><p class="muted" style="margin:0">Autopilot is on. Nothing done by itself in the last ${days} days. <a href="#" data-action="apAll">Everything it's done</a></p></div>`;
    const byDay = new Map(); for (const x of list.slice().reverse()) { const d = apDay(x.at); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(x); }
    const todayIds = (byDay.get(apToday()) || []).filter(x => !x.undone).map(x => x.id);
    const last = list.reduce((m, x) => x.at > m ? x.at : m, '');
    return `<div class="card apcard" style="--page:var(--c5)"><h2>${icon('users')}What the secretary did<span class="spacer"></span>
        ${todayIds.length > 1 ? `<button class="btn small" data-action="apUndo" data-ids="${esc(todayIds.join(','))}" data-all="1">${icon('undo')}Undo all of today's</button>` : ''}
        ${opts.home ? `<button class="btn small ghost" data-action="apSeen" data-at="${esc(last)}">Got it</button>` : `<a href="#" class="meta" data-action="apAll" style="font-weight:500">Everything it's done</a>`}</h2>
      <p class="faint small" style="margin:-4px 0 6px">Autopilot did these by itself after reading your letters and emails. Undo puts things back as they were${opts.home ? '' : ', and it won\'t do the same again for that letter'}.</p>
      ${[...byDay].map(([d, xs]) => `<div class="apday">${esc(apDayName(d))}</div>${xs.map(apRowHtml).join('')}`).join('')}</div>`;
  }
  function apAllDialog() {
    const list = apLog().slice().reverse();
    const byDay = new Map(); for (const x of list) { const d = apDay(x.at); if (!byDay.has(d)) byDay.set(d, []); byDay.get(d).push(x); }
    openModal(`<div class="dialog"><div class="dh"><h2>Everything the secretary did by itself</h2></div>
      <div class="db" id="apAllBody">${list.length ? [...byDay].map(([d, xs]) => `<div class="apday">${esc(apDayName(d))}${xs.some(x => !x.undone) && xs.filter(x => !x.undone).length > 1 ? ` <button class="linkbtn" data-action="apUndo" data-ids="${esc(xs.filter(x => !x.undone).map(x => x.id).join(','))}" data-all="1">Undo all of this day's</button>` : ''}</div>${xs.map(apRowHtml).join('')}`).join('') : '<p class="muted">Nothing yet. Turn autopilot on in Settings → Secretary.</p>'}</div>
      <div class="df"><button type="button" class="btn" data-action="apSettings">Autopilot settings</button><button type="button" class="btn primary" data-action="close">Close</button></div></div>`);
  }
  /** Key points read from a letter you received, with the sentence each came from. */
  function keyPointsHtml(e) {
    const pts = e.points || []; if (!pts.length) return '';
    const shown = pts.filter(p => !p.hidden), hid = pts.filter(p => p.hidden);
    return `<div class="card kpcard"><h2>${icon('search')}Key points</h2><p class="faint small" style="margin-top:-4px">Read from the letter by its wording. Check each one against the letter; hide any that are wrong.${e.caseName ? ' They show on the case\'s timeline too.' : ''} <button class="linkbtn" data-action="kpMode" data-lib="${esc(e.id)}" data-v="off" title="For your own guides and notes">Not a letter? Don't read key points from it</button></p>
      <ul class="kpts">${shown.map(p => `<li class="kp-${p.kind}"><b>${esc(p.label)}${p.date ? ' ' + ukDate(p.date) : ''}:</b> ${esc(p.text)} <button class="linkbtn faint" data-action="kpHide" data-lib="${esc(e.id)}" data-key="${esc(p.key)}">Hide</button></li>`).join('')}</ul>
      ${hid.length ? `<details class="faint small"><summary>${hid.length} hidden</summary>${hid.map(p => `<div>${esc(p.text)} <button class="linkbtn" data-action="kpShow" data-lib="${esc(e.id)}" data-key="${esc(p.key)}">Show</button></div>`).join('')}</details>` : ''}</div>`;
  }
  /** What OpenSafe read from a letter: tick what to use. */
  function sugBarHtml(e) {
    const g = e.suggest || {};
    const rows = [
      g.from && ['from', `From <b>${esc(g.from)}</b>`],
      g.docDate && ['docDate', `Dated <b>${ukDate(g.docDate)}</b>`],
      g.ref && ['ref', `Reference <b>${esc(g.ref)}</b>`],
      g.actBy && ['actBy', `Reply or act by <b>${ukDate(g.actBy)}</b> (a reminder)${g.actWhy ? `<span class="sugwhy">“${esc(g.actWhy.length > 260 ? g.actWhy.slice(0, 259) + '…' : g.actWhy)}”${g.actWorking ? ' Weekends are counted out, bank holidays aren\'t: check the date.' : ''}${/\bwithin\b/i.test(g.actWhy || '') ? ' Counted from the date on the letter.' : ''}</span>` : ''}`],
      g.expires && ['expires', `Runs out on <b>${ukDate(g.expires)}</b> (a reminder 60 days before)${g.expWhy ? `<span class="sugwhy">“${esc(g.expWhy)}”</span>` : ''}`],
      g.assetId && ['assetId', `Link it to <b>${esc(g.assetName || 'an item')}</b> (shows on the item, for a claim)${g.assetWhy ? `<span class="sugwhy">${esc(g.assetWhy)}</span>` : ''}`],
      g.caseName && ['caseName', `Put it in the case <b>${esc(g.caseName)}</b>${g.caseWhy ? `<span class="sugwhy">${esc(g.caseWhy)}</span>` : ''}`]
    ].filter(Boolean);
    if (!rows.length) return '';
    return `<div class="sugbar sugbox" id="sugBox">${icon('search')}<div class="sugbody"><b>OpenSafe read ${e.kind === 'document' ? 'this letter' : 'this file'}.</b> Tick what to use:
      ${rows.map(([k, h]) => `<label class="sugrow"><input type="checkbox" value="${k}" checked><span>${h}</span></label>`).join('')}
      <div class="sugacts"><button class="btn small primary" data-action="libSugUse">${icon('check')}Use ticked</button><button class="btn small ghost" data-action="libSugNo">No thanks</button></div></div></div>`;
  }
  function casesHtml() {
    const cs = state.snap.data.libCases || [];
    return `<div class="casegrid"><div class="card casecard casenew" data-action="libCaseNew" tabindex="0">${icon('plus')}<b>New case…</b><span class="meta">Start a case before any letters arrive, and say what you want from it</span></div>${cs.map(c => `<div class="card casecard" data-action="libCaseOpen" data-case="${esc(c.name)}" tabindex="0">
      <div class="ch"><b>${esc(c.name)}</b><span class="pill">${c.count} ${c.count === 1 ? 'entry' : 'entries'}</span></div>${c.aim ? `<div class="meta">Aim: ${esc(c.aim.length > 90 ? c.aim.slice(0, 89) + '…' : c.aim)}</div>` : ''}
      <div class="meta">${esc(c.froms.slice(0, 3).join(', '))}${c.froms.length > 3 ? '…' : ''}</div>
      ${c.refs.length ? `<div class="meta">Ref ${esc(c.refs.slice(0, 2).join(', '))}${c.refs.length > 2 ? '…' : ''}</div>` : ''}
      <div class="meta">${c.first ? ukDate(c.first) : ''}${c.last && c.last !== c.first ? (c.first ? ' – ' : '') + ukDate(c.last) : ''}</div>
      ${c.overdue ? `<span class="pill bad">${icon('bell')}${c.overdue} waiting past the date</span>` : c.waiting ? `<span class="pill warn">${icon('bell')}${c.waiting} waiting for a reply</span>` : ''}</div>`).join('')}</div>`;
  }
  /** Write (or change) a letter: laid out on A4, saved as PDF and Word in Documents, marked as sent by you. */
  function letterForm(d, entryId) {
    const L = d.letter, me = !L.fromName;
    const cases = (state.snap.data.libCases || []).map(c => c.name);
    const tb = (name, label, v, extra = '') => `<label class="f">${label}<input name="${name}" value="${esc(v || '')}" ${extra}></label>`;
    openModal(`<form class="dialog wide" id="letterForm"><div class="dh"><h2>${entryId ? 'Change letter' : d.sar ? 'Subject access request' : L.replyTo ? 'Write a reply' : 'Write a letter'}</h2></div><div class="db letterdb">
      ${d.sar ? `<p class="s3 muted" style="margin:0">Asks for a copy of the personal information they hold about you. It's free in most cases. They should reply within one calendar month of receiving it (up to two more months if it's complex, but they must tell you within the first month). OpenSafe sets the reply date and starts a complaint ladder in the case, so you know when to follow up and when you can go to the ICO. Many organisations also take requests by email or an online form: you can copy this text into one.</p>` : ''}
      <details class="s3 hidebox" ${me ? 'open' : ''}><summary><b>Your details</b> <span class="faint">${me ? '(filled in once, then remembered)' : esc(L.fromName)}</span></summary>
        <div class="grid g2" style="margin-top:8px">${tb('fromName', 'Your name', L.fromName, 'maxlength="120"')}${tb('fromPhone', 'Phone (optional)', L.fromPhone, 'maxlength="60"')}
          <label class="f">Your address<textarea name="fromAddress" rows="4" maxlength="600">${esc(L.fromAddress)}</textarea></label>${tb('fromEmail', 'Email (optional)', L.fromEmail, 'maxlength="120" type="email"')}</div></details>
      ${tb('toName', 'To', L.toName, 'maxlength="200" required list="ltTo" placeholder="e.g. Child Maintenance Service"')}<datalist id="ltTo">${Object.keys(d.addresses || {}).map(k => `<option value="${esc(k)}">`).join('')}</datalist>
      ${tb('date', 'Date', L.date, 'type="date"')}
      <label class="f">Their address<textarea name="toAddress" rows="4" maxlength="600" placeholder="As on their letter">${esc(L.toAddress)}</textarea></label>
      <div class="grid" style="gap:8px">${tb('yourRef', 'Their reference (Your ref)', L.yourRef, 'maxlength="120"')}${tb('theirDate', 'Their letter dated', L.theirDate, 'type="date"')}${tb('ourRef', 'My reference (optional)', L.ourRef, 'maxlength="120"')}</div>
      <label class="f">Greeting<input name="greeting" list="ltGreet" maxlength="120" value="${esc(L.greeting)}"><datalist id="ltGreet"><option value="Dear Sir or Madam,"><option value="Dear Mr ,"><option value="Dear Ms ,"></datalist><span class="faint small">Ends <b id="ltClose">${/sir|madam|to whom/i.test(L.greeting) ? 'Yours faithfully' : 'Yours sincerely'}</b></span></label>
      ${tb('subject', 'Subject (in bold)', L.subject, 'maxlength="200"')}
      <label class="f s3">Letter<textarea name="body" rows="12" maxlength="20000" required>${esc(L.body)}</textarea><span class="faint small">Leave a blank line between paragraphs. Your name and the ending are added for you.</span></label>
      <label class="f">Case<input name="caseName" list="ltCases" maxlength="120" value="${esc(d.caseName || '')}" placeholder="${L.replyTo ? 'Both letters go in it' : 'Optional'}"><datalist id="ltCases">${cases.map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
      <label class="f" ${d.sar ? 'style="display:none"' : ''}>Expect a reply within<select name="expect"><option value="">No reminder</option>${[14, 28, 56].map(n => `<option value="${n}" ${n === 28 && !entryId ? 'selected' : ''}>${n} days</option>`).join('')}</select></label>
      <div class="f"><span>Save as</span><span style="display:flex;gap:16px"><label class="switch"><input type="checkbox" name="fmtPdf" checked> PDF</label><label class="switch"><input type="checkbox" name="fmtDocx" checked> Word</label></span></div>
      <div class="err s3" id="ltErr"></div></div>
      <div class="df"><button type="button" class="btn" id="lfEnv" title="Print an envelope or address label for this letter">${icon('mail')}Envelope…</button><span class="spacer"></span><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('check')}${entryId ? 'Save changes' : 'Save letter'}</button></div></form>`);
    const f = $('#letterForm'), el = f.elements;
    $('#lfEnv').onclick = async () => { // the envelope from what's in the form now; the letter form stays as it is
      const L = {}; for (const k of ['fromName', 'fromAddress', 'toName', 'toAddress']) L[k] = el[k].value;
      if (!L.toName.trim() || !L.toAddress.trim()) { toast('Fill in who it\'s to and their address first.'); return; }
      const lt = lsGet('envLast', { size: 'DL', ret: true, pos: 1 });
      try { await keep.letterEnvelope({ letter: L, size: lt.size, returnAddress: lt.ret !== false, position: lt.pos }); toast(`✓ Opened the ${lt.size === 'label' ? 'label' : lt.size + ' envelope'} PDF. Change the size from the letter's More menu after saving.`, 5000); }
      catch (err) { toast('⚠ ' + String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
    };
    el.greeting.oninput = () => { $('#ltClose').textContent = /sir|madam|to whom/i.test(el.greeting.value) ? 'Yours faithfully' : 'Yours sincerely'; };
    el.toName.onchange = () => {
      const k = el.toName.value.trim().toLowerCase(), a = (d.addresses || {})[k], r = (d.refs || {})[k];
      if (a && !el.toAddress.value.trim()) el.toAddress.value = a;
      if (r && !el.yourRef.value.trim()) el.yourRef.value = r; // your reference with them, from Contacts
    };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const letter = { replyTo: L.replyTo || '' };
      for (const k of ['fromName', 'fromAddress', 'fromPhone', 'fromEmail', 'toName', 'toAddress', 'date', 'yourRef', 'theirDate', 'ourRef', 'greeting', 'subject', 'body']) letter[k] = el[k].value;
      const formats = [el.fmtPdf.checked && 'pdf', el.fmtDocx.checked && 'docx'].filter(Boolean);
      busy(f, true, 'Saving letter…');
      try {
        const r = await keep.letterSave({ letter, formats, caseName: el.caseName.value.trim(), expectDays: el.expect.value ? Number(el.expect.value) : 0, entryId: entryId || '', sar: !!d.sar });
        closeModal(); await refresh(); go('libitem', { libId: r.id }); toast('✓ Letter saved in Documents, marked as sent by you', 4500);
      } catch (ex) { $('#ltErr').textContent = ex.message; busy(f, false); }
    };
  }
  function icsDone(res) {
    openModal(`<div class="dialog narrow"><div class="dh"><h2>Calendar file saved</h2></div><div class="db"><div class="s3">
      <p style="margin-top:0">${res.count} reminder${res.count === 1 ? '' : 's'} for the next 12 months, each as an all-day event with an alert at 9am the day before.</p>
      <p><b>Outlook:</b> File → Open &amp; Export → Import/Export → <b>Import an iCalendar (.ics) or vCalendar file</b>. In the new Outlook or Outlook on the web: Calendar → <b>Add calendar</b> → <b>Upload from file</b>.<br>
      <b>Google Calendar:</b> on a computer, Settings → <b>Import &amp; export</b> → choose the file.<br>
      <b>Phone:</b> email it to yourself and open the attachment.</p>
      <p class="faint small">It's a copy of today's reminders, not a live link: save a new file when they change. Your calendar may add a second copy of events you imported before, so remove the old ones first (importing into a calendar of their own makes that easy). The names of your items and letters go into that calendar.</p>
      <p class="mono small">${esc(res.path)}</p></div></div>
      <div class="df"><button class="btn" data-action="close">Close</button></div></div>`);
  }
  /** Fill in a PDF form's boxes: suggestions from your details and earlier answers; saves a filled-in copy. */
  function formFillForm(e, fileId, f) {
    const usable = f.fields.filter(x => !x.readOnly);
    if (!usable.length) {
      openModal(`<div class="dialog narrow"><div class="dh"><h2>No boxes to fill in</h2></div><div class="db"><p class="s3" style="margin-top:0">${esc(f.name)} has no boxes OpenSafe can fill in. ${f.xfa ? 'It\'s an Adobe XFA form, which only Adobe Reader can fill.' : 'It may be a scanned or printed form: fill it in on paper, or in a PDF app that lets you type on the page.'}</p></div><div class="df"><button class="btn" data-action="close">Close</button></div></div>`);
      return;
    }
    const n = usable.filter(x => x.suggest).length;
    let lastPage = 0;
    const row = (x, i) => {
      const head = x.page && x.page !== lastPage ? `<div class="s3 fpage">Page ${x.page}</div>` : ''; lastPage = x.page || lastPage;
      const id = `ff${i}`, val = x.value || x.suggest || '';
      const inp = x.type === 'check' ? `<span class="switch"><input type="checkbox" id="${id}" data-name="${esc(x.name)}" ${x.value ? 'checked' : ''}> Tick</span>`
        : x.type === 'radio' || x.type === 'choice' ? `<select id="${id}" data-name="${esc(x.name)}"><option value="">—</option>${x.options.map(o => `<option ${o === x.value ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
        : `<input id="${id}" data-name="${esc(x.name)}" data-label="${esc(x.label)}" value="${esc(val)}" ${x.maxLength ? `maxlength="${x.maxLength}"` : ''} class="${x.suggest && !x.value ? 'suggested' : ''}">`;
      return `${head}<label class="f s3 frow" for="${id}"><span>${esc(x.label)}${x.suggest && !x.value ? ' <span class="faint small">(suggested)</span>' : ''}</span>${inp}</label>`;
    };
    openModal(`<form class="dialog wide" id="ffForm"><div class="dh"><h2>Fill in ${esc(f.name)}</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">${usable.length} box${usable.length === 1 ? '' : 'es'} on ${f.pages} page${f.pages === 1 ? '' : 's'}. ${n ? `<b>${n}</b> filled in from your details and earlier forms: check them.` : 'Type your answers below.'} Box names come from the form, so some may be unclear: open the PDF alongside if you need to see where a box is. A filled-in copy is added to this document; the empty form stays as it is.</p>
      ${f.xfa ? '<p class="s3 note" style="margin:0">This form also has an Adobe XFA version. The filled-in copy uses the ordinary PDF boxes, which most PDF apps show; check it before sending.</p>' : ''}
      ${usable.map(row).join('')}
      <label class="switch s3"><input type="checkbox" name="remember" checked> Remember my answers for other forms</label>
      <label class="switch s3"><input type="checkbox" name="flatten"> Lock the answers into the page (they can't be changed later)</label>
      <div class="err s3" id="ffErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('check')}Save filled-in copy</button></div></form>`);
    const form = $('#ffForm');
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const values = {}, labels = {};
      for (const el of form.querySelectorAll('[data-name]')) { values[el.dataset.name] = el.type === 'checkbox' ? el.checked : el.value; if (el.dataset.label) labels[el.dataset.label] = el.value; }
      busy(form, true, 'Saving…');
      try {
        const r = await keep.formFill(e.id, fileId, values, { flatten: form.elements.flatten.checked, remember: form.elements.remember.checked, labels });
        closeModal(); await refresh(); toast(`✓ Filled-in copy added (${r.filled} answer${r.filled === 1 ? '' : 's'})`, 4000);
      } catch (ex) { $('#ffErr').textContent = ex.message; busy(form, false); }
    };
  }
  // ---- complaint ladder ----
  function complaintsHtml(caseName) {
    const list = (state.snap.data.complaints || []).filter(c => (c.caseName || '').toLowerCase() === String(caseName || '').toLowerCase());
    if (!list.length) return '';
    const day = (d) => d ? ukDate(d) : '';
    return list.map(c => {
      const st = state.snap.data.complaintInfo[c.id]; if (!st) return '';
      return `<div class="card complaint ${c.closedOn ? 'closed' : ''}"><div class="ch"><h2 style="margin:0">${icon('alert')}${esc(c.title)}${c.org ? ` <span class="faint">· ${esc(c.org)}</span>` : ''}</h2><span class="spacer"></span>
          ${c.closedOn ? `<span class="pill good">${icon('check')}Closed ${day(c.closedOn)}</span>` : `<span class="pill ${/^No reply/.test(st.action) ? 'bad' : 'warn'}">${esc(st.action.replace(/(\d{4}-\d{2}-\d{2})/g, (m) => ukDate(m)))}</span>`}
          <button class="btn small ghost" data-action="libComplaintEdit" data-id="${esc(c.id)}">${icon('edit')}Edit</button></div>
        <div class="meta" style="margin:2px 0 8px">${esc(st.name)}${c.awareOn && c.type !== 'sar' ? ` · knew about the problem from ${day(c.awareOn)}` : ''}</div>
        <ol class="ladder">${st.steps.map((x, i) => {
          const isNext = !c.closedOn && i === st.current + 1, isCur = !c.closedOn && i === st.current;
          return `<li class="${x.state} ${isCur ? 'cur' : ''} ${isNext ? 'next' : ''}"><div class="lt"><b>${esc(x.name)}</b>${x.respondText ? ` <span class="faint">· they have ${esc(x.respondText)}</span>` : ''}</div>
            <div class="meta">${esc(x.how)}${x.extendNote ? ' ' + esc(x.extendNote) : ''}</div>
            <div class="ld">${[x.startedOn && `Started ${day(x.startedOn)}`, x.dueReply && `reply due ${day(x.dueReply)}`, x.replyOn && `<b>reply ${day(x.replyOn)}</b>`, !x.startedOn && x.within && (x.startBy ? `<b>start by ${day(x.startBy)}</b> (${esc(x.within.text)})` : esc(x.within.text))].filter(Boolean).join(' · ')}${x.note ? `<div class="faint">${esc(x.note)}</div>` : ''}</div>
            ${isCur && x.state === 'waiting' ? `<button class="btn small" data-action="libComplaintReply" data-id="${esc(c.id)}" data-i="${i}">${icon('check')}Got their reply…</button>` : ''}
            ${isNext || (st.current < 0 && i === 0 && !c.closedOn) ? `<button class="btn small primary" data-action="libComplaintStart" data-id="${esc(c.id)}" data-i="${i}">Start this stage…</button>` : ''}</li>`;
        }).join('')}</ol>
        <div class="faint small">Time limits from the organisations' published rules, checked ${day(st.checked)}: ${st.sources.map(([t, u]) => `<a href="#" data-action="libComplaintSource" data-url="${esc(u)}">${esc(t)}</a>`).join(' · ')}. Their final response letter should say what you can do next; if it differs, go by that. Working days count Monday to Friday; a bank holiday adds a day.
        ${c.closedOn ? (c.outcome ? ` Outcome: ${esc(c.outcome)}` : '') : ` <a href="#" data-action="libComplaintClose" data-id="${esc(c.id)}">Close it (resolved or given up)…</a>`}</div></div>`;
    }).join('');
  }
  async function complaintForm(c, caseName) {
    const T = await run(() => keep.complaintTemplates()); if (!T) return;
    const cases = (state.snap.data.libCases || []).map(x => x.name);
    const v = c || { type: 'dwp', title: '', org: '', caseName, awareOn: '', steps: [] };
    openModal(`<form class="dialog" id="cpfForm"><div class="dh"><h2>${c ? 'Edit complaint' : 'Start a complaint'}</h2></div><div class="db">
      <label class="f s3">Who it's about<select name="type">${Object.entries(T).map(([k, t]) => opt(k, t.name, v.type)).join('')}<option value="custom" ${v.type === 'custom' ? 'selected' : ''}>Someone else (set your own stages)</option></select></label>
      <label class="f s2">What it's about<input name="title" maxlength="200" required value="${esc(v.title)}" placeholder="e.g. Wrong income used in my calculation"></label>
      <label class="f">Organisation<input name="org" maxlength="200" value="${esc(v.org)}" placeholder="e.g. Child Maintenance Service"></label>
      <label class="f">Case<input name="caseName" list="cpfCases" maxlength="120" value="${esc(v.caseName || caseName || '')}"><datalist id="cpfCases">${cases.map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>
      <label class="f">When you first knew about the problem<input type="date" name="awareOn" value="${esc(v.awareOn || '')}"><span class="faint small">Some ombudsman time limits count from this.</span></label>
      ${c ? '' : `<label class="f">First stage started<input type="date" name="startedOn" value="${new Date().toISOString().slice(0, 10)}"><span class="faint small">Leave empty if you haven't complained yet.</span></label>`}
      <div class="s3" id="cpfSteps"></div>
      <div class="err s3" id="cpfErr"></div></div>
      <div class="df">${c ? '<button type="button" class="btn danger" id="cpfDel">Delete</button><span class="spacer"></span>' : ''}<button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    const f = $('#cpfForm'), el = f.elements;
    const showSteps = () => {
      const t = T[el.type.value];
      $('#cpfSteps').innerHTML = t ? `<div class="faint small">Stages: ${t.steps.map((x, i) => `${i + 1}. ${esc(x.name)}`).join(' → ')}</div>`
        : `<div class="faint small">Your stages (name, and how many days they have to reply; 0 if none):</div>${[0, 1, 2].map(i => { const cs = (v.customSteps || [])[i] || {}; return `<div style="display:flex;gap:8px;margin-top:4px"><input name="csn${i}" placeholder="Stage ${i + 1}" value="${esc(cs.name || '')}" style="flex:1"><input name="csd${i}" type="number" min="0" max="365" value="${cs.days || ''}" style="width:90px" placeholder="days"></div>`; }).join('')}`;
    };
    el.type.onchange = showSteps; showSteps();
    if (c) $('#cpfDel').onclick = async () => { if (true) { await run(() => keep.complaintDelete(c.id)); closeModal(); await refresh(); } };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const out = { id: c ? c.id : undefined, type: el.type.value, title: el.title.value, org: el.org.value, caseName: el.caseName.value.trim(), awareOn: el.awareOn.value };
      if (out.type === 'custom') out.customSteps = [0, 1, 2].map(i => ({ name: el['csn' + i].value.trim(), days: Number(el['csd' + i].value) || 0 })).filter(x => x.name);
      if (!c) out.steps = el.startedOn.value ? [{ startedOn: el.startedOn.value }] : [];
      if (out.type === 'custom' && !out.customSteps.length) { $('#cpfErr').textContent = 'Add at least one stage.'; return; }
      const ok = await run(() => keep.complaintSave(out), c ? '✓ Saved' : '✓ Complaint started');
      if (ok) { closeModal(); await refresh(); if (out.caseName && state.view !== 'case') go('case', { caseName: out.caseName }); }
    };
  }
  function complaintStep(id, i, what) {
    const c = (state.snap.data.complaints || []).find(x => x.id === id); if (!c) return;
    const st = state.snap.data.complaintInfo[id];
    const today = new Date().toISOString().slice(0, 10);
    const title = what === 'close' ? 'Close this complaint' : what === 'reply' ? `Their reply: ${st.steps[i].name}` : `Start: ${st.steps[i].name}`;
    openModal(`<form class="dialog narrow" id="csForm"><div class="dh"><h2>${esc(title)}</h2></div><div class="db">
      <label class="f s3">${what === 'reply' ? 'Date of their reply' : what === 'close' ? 'Date' : 'Date you started it'}<input type="date" name="d" value="${today}" required></label>
      <label class="f s3">${what === 'close' ? 'Outcome' : 'Note (optional)'}<textarea name="note" rows="3" maxlength="2000" placeholder="${what === 'reply' ? 'e.g. Final response: they say the income figure is right' : what === 'close' ? 'e.g. Recalculated from 1 May' : 'e.g. Sent the stage 2 form online, ref 12345'}"></textarea></label>
      ${what === 'reply' ? '<p class="s3 faint small" style="margin:0">Add their letter to this case too, so it shows in the timeline and the bundle.</p>' : ''}</div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    const f = $('#csForm');
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const d = f.elements.d.value, note = f.elements.note.value.trim();
      const steps = (c.steps || []).map(x => Object.assign({}, x));
      let patch = { id };
      if (what === 'close') patch = { id, closedOn: d, outcome: note };
      else {
        while (steps.length <= i) steps.push({ startedOn: '', replyOn: '', note: '' });
        if (what === 'reply') steps[i].replyOn = d; else steps[i].startedOn = d;
        if (note) steps[i].note = [steps[i].note, note].filter(Boolean).join(' · ');
        patch.steps = steps;
      }
      const ok = await run(() => keep.complaintSave(patch), '✓ Saved');
      if (ok) { closeModal(); await refresh(); }
    };
  }
  /** Items from an order confirmation email: suggestions to check, then items with the email as their receipt. */
  function orderForm(e, o) {
    const rows = o.lines.length ? o.lines : [{ name: '', price: o.total, qty: 1 }];
    openModal(`<form class="dialog wide" id="ordForm"><div class="dh"><h2>Make items from this order</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">${o.isOrder ? 'OpenSafe read this email and found what\'s below.' : 'This doesn\'t look like an order email, but you can still fill this in.'} Shops lay out their emails differently, so check each line. Each ticked line becomes an item, with the email saved on it as a PDF receipt and linked here.</p>
      <label class="f">Shop<input name="shop" maxlength="120" value="${esc(o.shop)}"></label>
      <label class="f">Date bought<input type="date" name="date" value="${esc(o.date || e.docDate || '')}"></label>
      <label class="f">Order number<input name="orderNo" maxlength="60" value="${esc(o.orderNo)}"></label>
      <div class="s3"><table class="list ordlines"><thead><tr><th style="width:32px"></th><th>What</th><th style="width:110px">Price (£)</th><th style="width:60px">Qty</th><th style="width:150px">Category</th><th style="width:150px">Where it lives</th></tr></thead><tbody>
        ${rows.map((x, i) => `<tr><td><input type="checkbox" name="on${i}" checked></td><td><input name="name${i}" value="${esc(x.name)}" maxlength="200" style="width:100%"></td><td><input name="price${i}" value="${x.price != null ? esc(String(x.price.toFixed ? x.price.toFixed(2) : x.price)) : ''}" inputmode="decimal" style="width:100%"></td><td><input name="qty${i}" type="number" min="1" value="${x.qty || 1}" style="width:100%"></td>
          <td><select name="cat${i}"><option value=""></option>${o.categories.map(c => `<option>${esc(c)}</option>`).join('')}</select></td><td><select name="loc${i}"><option value=""></option>${o.locations.map(c => `<option>${esc(c)}</option>`).join('')}</select></td></tr>`).join('')}
      </tbody></table>${o.total != null ? `<div class="faint small" style="margin-top:4px">Order total: £${o.total.toFixed(2)}</div>` : ''}</div>
      <div class="err s3" id="ordErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('plus')}Add ticked items</button></div></form>`);
    const f = $('#ordForm'), el = f.elements;
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const items = rows.map((_, i) => ({ on: el['on' + i].checked, name: el['name' + i].value, price: el['price' + i].value, qty: el['qty' + i].value, category: el['cat' + i].value, location: el['loc' + i].value })).filter(x => x.on && x.name.trim());
      busy(f, true, 'Adding…');
      try {
        const r = await keep.orderMake(e.id, { shop: el.shop.value, date: el.date.value, orderNo: el.orderNo.value, items });
        closeModal(); await refresh(); toast(`✓ Added ${r.ids.length} item${r.ids.length === 1 ? '' : 's'}${r.receipt ? ', each with the email as its receipt' : ''}`, 4500);
        if (r.ids.length === 1) go('item', { itemId: r.ids[0] });
      } catch (ex) { $('#ordErr').textContent = ex.message; busy(f, false); }
    };
  }
  /** Draft (or change) a statement about a case, then save it as Word and/or PDF in the case. */
  function statementForm(d, entryId) {
    openModal(`<form class="dialog wide" id="stForm"><div class="dh"><h2>${entryId ? 'Change statement' : 'Draft a statement'}</h2></div><div class="db">
      ${entryId ? '' : `<p class="s3 muted" style="margin:0">A first draft from the ${d.count} document${d.count === 1 ? '' : 's'} in <b>${esc(d.caseName)}</b>, oldest first, with what you highlighted and your notes. "Document 3" means the third in a Bundle PDF of this case (oldest first). Read it through and change anything: it's your account, in your words. Courts and tribunals can ask for particular wording, so check what they need.</p>`}
      <label class="f s3">Title<input name="title" maxlength="200" value="${esc(d.title)}" required></label>
      <label class="f s3">Statement<textarea name="text" rows="18" maxlength="200000" required>${esc(d.text)}</textarea><span class="faint small">One paragraph each, with a blank line between. Numbers are redone when it's saved, so you can add, move or delete paragraphs freely.</span></label>
      <div class="f"><span>Save as</span><span style="display:flex;gap:16px"><label class="switch"><input type="checkbox" name="fmtDocx" checked> Word</label><label class="switch"><input type="checkbox" name="fmtPdf"> PDF</label></span></div>
      <div class="err s3" id="stErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('check')}Save in the case</button></div></form>`);
    const f = $('#stForm'), el = f.elements;
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      busy(f, true, 'Saving…');
      try {
        const r = await keep.statementSave({ title: el.title.value, text: el.text.value, caseName: d.caseName, formats: [el.fmtDocx.checked && 'docx', el.fmtPdf.checked && 'pdf'].filter(Boolean), entryId: entryId || '' });
        closeModal(); await refresh(); go('libitem', { libId: r.id }); toast('✓ Statement saved in the case', 4000);
      } catch (ex) { $('#stErr').textContent = ex.message; busy(f, false); }
    };
  }
  /** "If something happens to me": choose what goes in, set a passphrase, save one locked file. */
  function kinForm(d) {
    const c = d.choices, mb = (n) => (n / 1048576).toFixed(n < 1048576 ? 2 : 1) + ' MB';
    const contacts = c.contacts.concat(Array.from({ length: Math.max(3, 6 - c.contacts.length) }, () => ({ name: '', role: '', contact: '' })));
    const docs = d.docs.slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    openModal(`<form class="dialog wide" id="kinForm"><div class="dh"><h2>If something happens to me</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">One file for your next of kin. It opens in any web browser on any computer or phone, with nothing to install, once they type the passphrase. Without the passphrase it can't be read. OpenSafe remembers what you chose here but <b>never the passphrase</b>.</p>
      <label class="f s3">A letter to them<textarea name="letter" rows="6" maxlength="20000" placeholder="Anything you want them to know or do first.">${esc(c.letter)}</textarea></label>
      <label class="f s3">Where things are<textarea name="where" rows="4" maxlength="20000" placeholder="For example: the will is with … solicitors; spare keys are …; the boiler service company is …">${esc(c.where)}</textarea><span class="faint small">Don't put passwords or bank PINs in here. Tell them where to find those instead.</span></label>
      <div class="s3"><div class="section-title" style="margin:6px 0">People to contact</div><table class="list" id="kinPeople"><thead><tr><th>Name</th><th>Who they are</th><th>Phone, email or address</th></tr></thead><tbody>
        ${contacts.map((x, i) => `<tr><td><input name="cn${i}" maxlength="120" value="${esc(x.name)}" style="width:100%"></td><td><input name="cr${i}" maxlength="120" value="${esc(x.role)}" placeholder="${i === 0 ? 'Solicitor' : i === 1 ? 'Accountant' : ''}" style="width:100%"></td><td><input name="cc${i}" maxlength="300" value="${esc(x.contact)}" style="width:100%"></td></tr>`).join('')}</tbody></table></div>
      <label class="switch s3"><input type="checkbox" name="policies" ${c.policies ? 'checked' : ''} ${d.policies ? '' : 'disabled'}> Include my insurance policies (${d.policies}): insurer, policy number, claims line and renewal date</label>
      <label class="f">Include items worth at least (£)<input name="minValue" type="number" min="0" step="1" value="${esc(String(c.minValue))}"></label>
      <div class="s3"><div class="section-title" style="margin:6px 0">Documents to put in it <span class="faint small" id="kinSize"></span></div>
        <input type="search" id="kinQ" placeholder="Filter by title or sender" style="width:100%;margin-bottom:6px">
        <div id="kinDocs" style="max-height:220px;overflow:auto;border:1px solid var(--line2);border-radius:8px;padding:4px 8px">${docs.length ? docs.map(x => `<label class="switch kindoc" style="display:flex;gap:8px;padding:3px 0" data-q="${esc((x.title + ' ' + x.from).toLowerCase())}"><input type="checkbox" name="doc" value="${esc(x.id)}" data-size="${x.size}" ${c.docIds.includes(x.id) ? 'checked' : ''}><span style="flex:1">${esc(x.title)} <span class="faint">${esc([x.from, x.date && ukDate(x.date)].filter(Boolean).join(' · '))}${x.inVault ? ' · vault' : ''}</span></span><span class="faint small nowrap">${mb(x.size)}</span></label>`).join('') : '<p class="muted">There are no documents in OpenSafe yet.</p>'}</div>
        <span class="faint small">Good ones to include: the will, life insurance, pension and mortgage letters, the deeds. Everything you tick is copied into the file, so keep it under 80 MB.</span></div>
      <label class="f">Passphrase<input type="password" name="pass" autocomplete="new-password" maxlength="200"></label>
      <label class="f">Type it again<input type="password" name="pass2" autocomplete="new-password" maxlength="200"></label>
      <p class="s3 faint small" style="margin:0">At least 12 characters: three or four random words is easy to say and hard to guess. Give it to them separately from the file (on paper, or with your will), and keep a copy. If it's lost, the file can't be opened, by anyone. Make a new pack when things change: an old copy keeps the old details.</p>
      <div class="err s3" id="kinErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button type="button" class="btn" id="kinSaveOnly">Save my choices</button><button class="btn primary" type="submit">${icon('lock')}Make the pack…</button></div></form>`);
    const f = $('#kinForm'), el = f.elements;
    const size = () => { const t = [...f.querySelectorAll('input[name=doc]:checked')].reduce((n, x) => n + Number(x.dataset.size || 0), 0); $('#kinSize').textContent = t ? `${f.querySelectorAll('input[name=doc]:checked').length} chosen, ${mb(t)}` : ''; };
    f.addEventListener('change', (ev) => { if (ev.target.name === 'doc') size(); });
    $('#kinQ').oninput = () => { const q = $('#kinQ').value.trim().toLowerCase(); f.querySelectorAll('.kindoc').forEach(r => { r.style.display = !q || r.dataset.q.includes(q) ? '' : 'none'; }); };
    size();
    const choices = () => ({ letter: el.letter.value, where: el.where.value, policies: el.policies.checked, minValue: el.minValue.value,
      contacts: contacts.map((_, i) => ({ name: el['cn' + i].value, role: el['cr' + i].value, contact: el['cc' + i].value })),
      docIds: [...f.querySelectorAll('input[name=doc]:checked')].map(x => x.value) });
    $('#kinSaveOnly').onclick = async () => { try { await keep.kinSave(choices()); closeModal(); await refresh(); toast('✓ Choices saved', 3000); } catch (ex) { $('#kinErr').textContent = ex.message; } };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      if (el.pass.value !== el.pass2.value) { $('#kinErr').textContent = 'The two passphrases don\'t match.'; return; }
      busy(f, true, 'Making…');
      try {
        const r = await keep.kinMake(choices(), el.pass.value);
        el.pass.value = el.pass2.value = '';
        if (!r) { busy(f, false); return; }
        closeModal(); await refresh();
        openModal(`<div class="dialog narrow"><div class="dh"><h2>Pack saved</h2></div><div class="db"><p class="s3" style="margin:0">Saved to <span class="mono">${esc(r.path)}</span>, with ${r.documents} document${r.documents === 1 ? '' : 's'}, ${r.items} item${r.items === 1 ? '' : 's'}, ${r.policies} polic${r.policies === 1 ? 'y' : 'ies'} and ${r.contacts} contact${r.contacts === 1 ? '' : 's'}.</p>
          <p class="s3 muted">Open it in your browser now and type the passphrase, to check it works before you hand it over. Then put it somewhere they can get to: a USB stick with your will, or a shared folder.</p></div>
          <div class="df"><button class="btn primary" data-action="close">Done</button></div></div>`);
      } catch (ex) { el.pass.value = el.pass2.value = ''; $('#kinErr').textContent = ex.message; busy(f, false); }
    };
  }
  /** A small "type a name" box (with suggestions). Resolves to the text, or null if cancelled. */
  function promptText(title, label, value = '', suggestions = []) {
    return new Promise((resolve) => {
      openModal(`<form class="dialog narrow" id="ptForm"><div class="dh"><h2>${esc(title)}</h2></div><div class="db">
        <label class="f s3">${esc(label)}<input name="v" maxlength="120" value="${esc(value)}" list="ptList" autofocus><datalist id="ptList">${suggestions.map(x => `<option value="${esc(x)}">`).join('')}</datalist></label></div>
        <div class="df"><button type="button" class="btn" id="ptCancel">Cancel</button><button class="btn primary" type="submit">OK</button></div></form>`);
      const f = $('#ptForm'); f.elements.v.focus(); f.elements.v.select();
      f.onsubmit = (ev) => { ev.preventDefault(); const v = f.elements.v.value; closeModal(); resolve(v); };
      $('#ptCancel').onclick = () => { closeModal(); resolve(null); };
    });
  }
  /** Tick documents to add to a case. */
  function casePicker(name) {
    const list = libEntries('document').concat(libEntries('data')).filter(e => (e.caseName || '').toLowerCase() !== name.toLowerCase())
      .sort((a, b) => onDate(b).localeCompare(onDate(a)));
    openModal(`<form class="dialog" id="cpForm"><div class="dh"><h2>Add to "${esc(name)}"</h2></div><div class="db"><div class="s3">
      <input type="search" id="cpQ" placeholder="Filter by title or sender" style="width:100%;margin-bottom:8px">
      <div class="rows" style="max-height:52vh;overflow:auto">${list.map(e => `<label class="rowi cprow" data-t="${esc((e.title + ' ' + (e.from || '') + ' ' + (e.ref || '')).toLowerCase())}"><input type="checkbox" value="${esc(e.id)}"> <span style="flex:1"><b>${esc(e.title)}</b> <span class="meta">${esc([e.sent ? 'to ' + (e.from || '') : e.from, e.docDate ? ukDate(e.docDate) : '', e.caseName ? 'in ' + e.caseName : ''].filter(Boolean).join(' · '))}</span></span></label>`).join('') || '<p class="muted">Nothing else to add.</p>'}</div></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Add ticked</button></div></form>`);
    $('#cpQ').oninput = (ev) => { const q = ev.target.value.toLowerCase(); $$('.cprow').forEach(r => r.style.display = r.dataset.t.includes(q) ? '' : 'none'); };
    $('#cpForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const ids = $$('#cpForm input[type=checkbox]:checked').map(x => x.value);
      if (!ids.length) return closeModal();
      const ok = await run(() => keep.libMove(ids, { caseName: name }), `✓ Added ${ids.length}`);
      if (ok !== undefined) { closeModal(); await refresh(); }
    };
  }
  /** One case: every letter, sent and received, oldest first. */
  // ---------- charts (thin marks, hairline grid, legend for 2+ series, hover tooltips, every chart has a table) ----------
  const VIZ_W = 760;
  const vizNum = (p) => { const v = Math.abs(p) / 100; const s = v >= 10000 ? (v / 1000).toFixed(v >= 100000 ? 0 : 1).replace(/\.0$/, '') + 'K' : v.toLocaleString('en-GB', { maximumFractionDigits: 0 }); return (p < 0 ? '−' : '') + '£' + s; };
  function vizTicks(min, max) {
    const span = Math.max(1, max - min), raw = span / 4, mag = Math.pow(10, Math.floor(Math.log10(raw))), step = [1, 2, 2.5, 5, 10].map(x => x * mag).find(x => x >= raw) || raw;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
    for (let v = lo; v <= hi + step / 2; v += step) out.push(Math.round(v));
    return out;
  }
  const tipAttr = (rows, head) => esc(JSON.stringify({ h: head, r: rows }));
  /** Columns, grouped or stacked. series: [{ name, values (pence), slot }] */
  function vizColumns({ labels, series, stacked, height = 230, title }) {
    const H = height, top = 12, bottom = 28, left = 58, right = 8, ph = H - top - bottom, pw = VIZ_W - left - right;
    const totals = labels.map((_, i) => stacked ? series.reduce((t, s) => t + Math.max(0, s.values[i] || 0), 0) : Math.max(...series.map(s => s.values[i] || 0)));
    const ticks = vizTicks(0, Math.max(100, ...totals)), max = ticks[ticks.length - 1];
    const y = (v) => top + ph - (v / max) * ph, band = pw / labels.length;
    const groups = stacked ? 1 : series.length, bw = Math.min(24, (band * 0.7 - (groups - 1) * 2) / groups);
    let g = ticks.map(t => `<line x1="${left}" x2="${VIZ_W - right}" y1="${y(t)}" y2="${y(t)}" class="vgrid${t === 0 ? ' vbase' : ''}"/><text x="${left - 8}" y="${y(t) + 4}" class="vtick" text-anchor="end">${vizNum(t)}</text>`).join('');
    const round = (x, yt, w, h) => h <= 0 ? '' : h < 4 ? `M${x},${yt + h}V${yt}h${w}v${h}Z` : `M${x},${yt + h}V${yt + 4}a4,4 0 0 1 4,-4h${w - 8}a4,4 0 0 1 4,4V${yt + h}Z`;
    labels.forEach((lab, i) => {
      const cx = left + band * i + band / 2;
      const rows = series.map(s => ({ v: gbp(s.values[i] || 0), l: s.name, c: s.slot }));
      if (stacked) {
        let acc = 0; const vis = series.map((s, k) => ({ s, k, v: Math.max(0, s.values[i] || 0) })).filter(x => x.v > 0);
        vis.forEach((x, j) => { const y0 = y(acc), y1 = y(acc + x.v); acc += x.v; const h = y0 - y1 - (j < vis.length - 1 ? 2 : 0); const yt = y0 - (y0 - y1);
          g += j === vis.length - 1 ? `<path d="${round(cx - bw / 2, yt, bw, y0 - y1)}" class="vs${x.s.slot}"/>` : `<rect x="${cx - bw / 2}" y="${yt + 2}" width="${bw}" height="${Math.max(0, h)}" class="vs${x.s.slot}"/>`; });
      } else series.forEach((s, k) => { const v = Math.max(0, s.values[i] || 0), x = cx - (groups * bw + (groups - 1) * 2) / 2 + k * (bw + 2); g += `<path d="${round(x, y(v), bw, y(0) - y(v))}" class="vs${s.slot}"/>`; });
      g += `<rect x="${left + band * i}" y="${top}" width="${band}" height="${ph}" class="vhit" data-tip="${tipAttr(rows.concat(stacked ? [{ v: gbp(totals[i]), l: 'Total', c: 0 }] : []), lab)}"/>`;
      if (labels.length <= 13 || i % 2 === 0) g += `<text x="${cx}" y="${H - 8}" class="vtick" text-anchor="middle">${esc(lab)}</text>`;
    });
    const legend = series.length > 1 ? `<div class="vlegend">${series.map(s => `<span><i class="vs${s.slot}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
    return `<div class="viz">${title ? `<div class="vtitle">${esc(title)}</div>` : ''}${legend}<svg viewBox="0 0 ${VIZ_W} ${H}" width="100%" role="img" aria-label="${esc(title || 'Chart')}">${g}</svg></div>`;
  }
  /** One line over dates, with an optional threshold (a solid hairline, labelled). */
  function vizLine({ points, height = 220, title, threshold, slot = 1, area }) {
    if (points.length < 2) return '';
    const H = height, top = 12, bottom = 28, left = 64, right = 12, ph = H - top - bottom, pw = VIZ_W - left - right;
    const vals = points.map(p => p.v).concat(threshold ? [threshold.v] : []), lo = Math.min(0, ...vals), hi = Math.max(...vals, 100);
    const ticks = vizTicks(lo, hi), ymin = ticks[0], ymax = ticks[ticks.length - 1];
    const y = (v) => top + ph - ((v - ymin) / (ymax - ymin || 1)) * ph, x = (i) => left + (pw * i) / (points.length - 1);
    let g = ticks.map(t => `<line x1="${left}" x2="${VIZ_W - right}" y1="${y(t)}" y2="${y(t)}" class="vgrid${t === 0 ? ' vbase' : ''}"/><text x="${left - 8}" y="${y(t) + 4}" class="vtick" text-anchor="end">${vizNum(t)}</text>`).join('');
    if (threshold) g += `<line x1="${left}" x2="${VIZ_W - right}" y1="${y(threshold.v)}" y2="${y(threshold.v)}" class="vthresh"/><text x="${VIZ_W - right}" y="${y(threshold.v) - 5}" class="vtick" text-anchor="end">${esc(threshold.label)}</text>`;
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
    if (area) g += `<path d="${d}L${x(points.length - 1)},${y(Math.max(0, ymin))}L${x(0)},${y(Math.max(0, ymin))}Z" class="varea vs${slot}"/>`;
    g += `<path d="${d}" class="vline vstroke${slot}"/>`;
    const last = points[points.length - 1];
    g += `<circle cx="${x(points.length - 1)}" cy="${y(last.v)}" r="4" class="vdot vs${slot}"/>`;
    const every = Math.ceil(points.length / 8);
    points.forEach((p, i) => { const lastX = x(points.length - 1); if ((i % every === 0 && (i === points.length - 1 || lastX - x(i) > 70)) || i === points.length - 1) g += `<text x="${x(i)}" y="${H - 8}" class="vtick" text-anchor="${i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}">${esc(p.short || p.label)}</text>`; });
    const bw = pw / (points.length - 1);
    points.forEach((p, i) => { g += `<rect x="${x(i) - bw / 2}" y="${top}" width="${bw}" height="${ph}" class="vhit" data-x="${x(i)}" data-tip="${tipAttr([{ v: gbp(p.v, true), l: p.note || '', c: slot }], p.label)}"/>`; });
    g += `<line class="vcross" x1="0" x2="0" y1="${top}" y2="${top + ph}" style="display:none"/>`;
    return `<div class="viz">${title ? `<div class="vtitle">${esc(title)}</div>` : ''}<svg viewBox="0 0 ${VIZ_W} ${H}" width="100%" role="img" aria-label="${esc(title || 'Chart')}">${g}</svg></div>`;
  }
  // one tooltip for every chart; labels go in with textContent
  (() => {
    let tip = null;
    const hide = () => { if (tip) tip.style.display = 'none'; document.querySelectorAll('.vcross').forEach(l => { l.style.display = 'none'; }); document.querySelectorAll('.vhit.on').forEach(h => h.classList.remove('on')); };
    document.addEventListener('mouseover', (e) => {
      const h = e.target.closest && e.target.closest('.vhit');
      if (!h) { hide(); return; }
      hide();
      if (!tip) { tip = document.createElement('div'); tip.className = 'vtip'; document.body.appendChild(tip); }
      let d; try { d = JSON.parse(h.dataset.tip); } catch (_) { return; }
      tip.textContent = '';
      const head = document.createElement('div'); head.className = 'vth'; head.textContent = d.h; tip.appendChild(head);
      for (const r of d.r) { const row = document.createElement('div'); row.className = 'vtr'; const k = document.createElement('i'); k.className = r.c ? 'vs' + r.c : 'vnone'; const b = document.createElement('b'); b.textContent = r.v; const l = document.createElement('span'); l.textContent = r.l; row.append(k, b, l); tip.appendChild(row); }
      tip.style.display = 'block';
      h.classList.add('on');
      if (h.dataset.x) { const l = h.ownerSVGElement.querySelector('.vcross'); l.setAttribute('x1', h.dataset.x); l.setAttribute('x2', h.dataset.x); l.style.display = ''; }
    });
    document.addEventListener('mousemove', (e) => { if (tip && tip.style.display === 'block') { const w = tip.offsetWidth; tip.style.left = Math.min(window.innerWidth - w - 8, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; } });
  })();

  // ---------- Bills & budget ----------
  const gbp = (p, sign) => (p < 0 ? '−' : sign && p > 0 ? '+' : '') + '£' + (Math.abs(p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toPence = (v) => { const t = String(v || '').replace(/[£,\s]/g, ''); return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : NaN; };
  const EVERY_L = { week: 'Every week', '2weeks': 'Every 2 weeks', '4weeks': 'Every 4 weeks', month: 'Every month', quarter: 'Every 3 months', half: 'Every 6 months', year: 'Every year' };
  const thisMonth = () => new Date().toISOString().slice(0, 7);
  const calMonthName = (m) => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  /** A budget period's name: the month, or "27 Nov – 27 Dec" when it runs payday to payday. */
  const monthName = (m) => { const p = bPeriod(m); if (p.calendar) return calMonthName(m); const f = (d, y) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', Object.assign({ day: 'numeric', month: 'short', timeZone: 'UTC' }, y ? { year: 'numeric' } : {})); return `${f(p.from)} – ${f(p.last, true)}`; };
  const bPeriodKey = (d) => (Object.values((state.snap.data.budgetCalc || {}).periods || {}).find(p => d >= p.from && d < p.to) || { key: d.slice(0, 7) }).key;
  const bPeriod = (m) => ((state.snap.data.budgetCalc || {}).periods || {})[m] || { key: m, from: m + '-01', to: shiftMonth(m, 1) + '-01', last: '', calendar: true };
  const inP = (d, m) => { const p = bPeriod(m); return d >= p.from && d < p.to; };
  const keyFor = (d) => Object.keys((state.snap.data.budgetCalc || {}).periods || {}).find(k => inP(d, k)) || d.slice(0, 7);
  const nowKey = () => (state.snap.data.budgetCalc || {}).nowKey || thisMonth();
  const shiftMonth = (m, n) => { const d = new Date(m + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
  function bdata() { return state.snap.data.budget || { categories: [], rules: [], transactions: [], regular: [], imports: [], maps: {} }; }
  function bcat(id) { return bdata().categories.find(c => c.id === id); }
  function bStep(s, every, day) {
    const d = new Date(s + 'T00:00:00Z');
    const addM = (n) => { const y = d.getUTCFullYear(), m = d.getUTCMonth() + n, last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return new Date(Date.UTC(y, m, Math.min(day, last))).toISOString().slice(0, 10); };
    if (every === 'week' || every === '2weeks' || every === '4weeks') { d.setUTCDate(d.getUTCDate() + { week: 7, '2weeks': 14, '4weeks': 28 }[every]); return d.toISOString().slice(0, 10); }
    return addM({ quarter: 3, half: 6, year: 12 }[every] || 1);
  }
  function bOccur(r, from, to) { const out = []; if (!r.next) return out; const day = +r.next.slice(8, 10); let d = r.next, g = 0; while (d <= to && g++ < 1000) { if (d >= from && (!r.ends || d <= r.ends)) out.push(d); d = bStep(d, r.every, day); } return out; }
  function bMonthly(r) { const a = r.amount || 0; return Math.round({ week: a * 52 / 12, '2weeks': a * 26 / 12, '4weeks': a * 13 / 12, quarter: a / 3, half: a / 6, year: a / 12 }[r.every] ?? a); }
  function bSummary(month) {
    const c = (state.snap.data.budgetCalc || {}).months || {}, m = c[month] || { income: 0, spend: 0, saved: 0, left: 0, by: {}, uncategorised: 0 };
    return { income: m.income, spend: m.spend, saved: m.saved || 0, left: m.left, by: m.by || {}, unc: m.uncategorised, flex: m.flex || 0 };
  }
  const bCalc = () => state.snap.data.budgetCalc || { plan: { income: 0, lines: [], spend: 0, goals: [], toGoals: 0, left: 0 }, goals: {}, months: {}, today: new Date().toISOString().slice(0, 10) };

  function viewBudget() {
    const b = bdata();
    state.bm = state.bm || nowKey();
    const t = state.btab = btabNow(state.btab);
    const tabName = (HUBS.find(h => h.id === 'money').pages.find(p => p[0] === 'budget:' + t) || [0, 'Bills & budget'])[1];
    const body = t === 'tx' ? budgetTx() : t === 'regular' ? budgetRegular() + `<div class="section-title" style="margin-top:22px">${icon('bell')} The next 6 weeks</div>` + budgetCalendar() : t === 'budgets' ? budgetLimits() + `<div class="section-title" style="margin-top:22px">${icon('pound')} Savings goals</div>` + budgetGoals() : t === 'reports' ? budgetOverview() + budgetPlan() + `<div class="section-title" style="margin-top:22px">${icon('chart')} Net worth and debts</div>` + budgetWorth() : t === 'save' ? budgetSave() : t === 'awards' ? budgetAwards() : budgetToday();
    const monthNav = (t === 'tx' && !['week'].includes(state.bchip)) || t === 'reports' ? `<span class="seg"><button data-action="bMonth" data-n="-1" title="Previous month">‹</button><button disabled style="min-width:150px;color:var(--ink)">${esc(monthName(state.bm))}</button><button data-action="bMonth" data-n="1" title="Next month">›</button></span>` : '';
    return `<div class="head"><h1>${esc(tabName)}</h1><span class="sub">${b.transactions.length ? `${b.transactions.length.toLocaleString('en-GB')} transactions` : 'Import a statement from your bank to start'}</span><div class="spacer"></div>
      ${monthNav}
      ${dd('More', [...(t === 'tx' ? [{ label: 'Export this list as Excel…', action: 'bExport', data: { f: 'xlsx' }, icon: 'download' }, { label: 'Export this list as CSV…', action: 'bExport', data: { f: 'csv' }, icon: 'download' }, '-'] : []), { label: 'Income and expenditure statement…', action: 'bIe', icon: 'printer' }, '-', { label: 'Categories and monthly limits…', action: 'bCats', icon: 'tag' }, { label: 'Your category rules…', action: 'bRules', icon: 'check' }, { label: 'Imports (take one back, change the year)…', action: 'bImports', icon: 'download' }, { label: 'Budget settings: month, warning, accounts…', action: 'bSettings', icon: 'gear' }])}
      <button class="btn primary" data-action="bImport">${icon('upload')}Import a statement…</button></div>
      ${state.bAsk ? `<div class="note" style="margin-bottom:12px;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span style="flex:1">Put every payment containing <b>"${esc(state.bAsk.text)}"</b> in <b>${esc((bcat(state.bAsk.cat) || {}).name || '')}</b>, now and in future imports?</span>
        <button class="btn small primary" data-action="bAskYes">Yes, always</button><button class="btn small" data-action="bAskNo">Just this one</button></div>` : ''}
      ${body}`;
  }
  /** Today: what you can spend until payday, what's due this week, how this month is going, and what needs doing. */
  function budgetToday() {
    const b = bdata(), C = bCalc(), S = C.safe, H = C.habits, today = C.today || new Date().toISOString().slice(0, 10);
    if (!b.transactions.length) return `<div class="card today-start"><h2>${icon('pound')}Get started</h2>
      <ol class="steps"><li><b>Import a statement</b> from your bank (a CSV download, or a PDF statement): <button class="btn small primary" data-action="bImport">${icon('upload')}Import a statement…</button></li>
        <li>OpenSafe finds your <b>bills and income</b> in it, and sorts payments to well-known shops into categories.</li>
        <li>Then this page shows what you can <b>safely spend each day until payday</b>, what's due this week, and how the month is going.</li></ol>
      <p class="muted">You can also add bills and income by hand on <a href="#" data-action="bTab" data-t="regular">Bills &amp; income</a>.</p></div>`;
    // this month, or (when the statements don't reach it yet) the latest month they cover
    let key = nowKey(); const lastTx = b.transactions.reduce((m, t) => t.date > m ? t.date : m, '');
    const fallback = lastTx && !b.transactions.some(t => inP(t.date, key)); if (fallback) key = bPeriodKey(lastTx);
    const kind = Object.fromEntries(b.categories.map(c => [c.id, c.kind]));
    const mine = b.transactions.filter(t => inP(t.date, key));
    const moneyIn = mine.filter(t => t.amount > 0 && !['transfer', 'savings'].includes(kind[t.categoryId])).reduce((a, t) => a + t.amount, 0);
    const billsPaid = -mine.filter(t => t.amount < 0 && t.billId).reduce((a, t) => a + t.amount, 0);
    const everyday = -mine.filter(t => t.amount < 0 && !t.billId && !t.goalId && !['transfer', 'savings', 'income'].includes(kind[t.categoryId])).reduce((a, t) => a + t.amount, 0);
    const saved = -mine.filter(t => t.amount < 0 && (kind[t.categoryId] === 'savings' || t.goalId)).reduce((a, t) => a + t.amount, 0);
    const unc = mine.filter(t => !t.categoryId && !(t.splits || []).length).length;
    const lastDate = b.transactions.reduce((m, t) => t.date > m ? t.date : m, '');
    const stale = lastDate ? Math.round((Date.parse(today) - Date.parse(lastDate)) / 864e5) : 0;
    const longDay = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    // safe to spend
    let hero;
    const lo = (C.leftOut || []).map(a => `<b>${esc(a.name)}</b> (${a.why === 'balance' ? `its latest balance is from ${ukDate(a.date)}, much older than its latest payments: a date may have been read wrongly` : `its statements stop on ${ukDate(a.date)}`}) <a href="#" data-action="bAcctTx" data-acct="${esc(a.name)}">see its payments</a>`);
    const loHtml = lo.length ? `<div class="warnline">Left out of this: ${lo.join('; ')}. Import a newer statement for it, or untick it in <a href="#" data-action="bSettings">Budget settings</a>.</div>` : '';
    if (S && S.stale) hero = `<div class="card today-hero"><div class="lbl">Safe to spend</div><div class="muted">Your latest statement ends ${ukDate(S.from)}, ${S.gap + 1} days ago: too long ago to work out what's safe to spend now. <a href="#" data-action="bImport">Import a newer statement</a>.</div>${loHtml}</div>`;
    else if (S) {
      const short = S.left < 0;
      hero = `<div class="card today-hero ${short ? 'short' : ''}"><div class="lbl">${short ? 'Short before payday' : 'Safe to spend'}</div>
        <div class="big">${short ? gbp(-S.left) : `${gbp(Math.max(0, S.perDay))} <span>a day</span>`}</div>
        <div>${short ? `Your bills before ${S.untilEnd ? 'the end of the month' : 'payday'} come to more than you have.` : `${gbp(S.left)} in all, ${S.untilEnd ? 'until the end of the month' : `until payday on <b>${longDay(S.payday)}</b>`} (${S.days} day${S.days === 1 ? '' : 's'}).`}</div>
        <div class="faint small">From your balance at the end of your latest statement (${ukDate(S.from)}), less ${gbp(S.billsTotal)} of bills due before then${S.buffer ? `, your ${gbp(S.buffer)} buffer` : ''}${S.since ? ` and about ${gbp(S.since)} of everyday spending since the statement (your usual)` : ''}.${S.untilEnd ? ' Add your income on Bills &amp; income to count up to payday instead.' : ''}</div>
        ${stale > 10 ? `<div class="warnline">Your latest statement ends ${ukDate(lastDate)}, ${stale} days ago: <a href="#" data-action="bImport">import a newer one</a> for a truer figure.</div>` : ''}${loHtml}</div>`;
    } else if (lo.length) hero = `<div class="card today-hero"><div class="lbl">Safe to spend</div>${loHtml}</div>`;
    else hero = `<div class="card today-hero"><div class="lbl">Safe to spend</div><div class="muted">Not worked out yet: it needs your current account's balance.</div>
        <div class="heroacts"><button class="btn small primary" data-action="bImport">${icon('upload')}Import a statement with balances…</button><button class="btn small" data-action="bSettings" title="Choose which accounts count towards Safe to spend">Choose the account…</button></div>
        <div class="faint small">Most CSV downloads and PDF statements show the balance after each payment.</div></div>`;
    const week = C.week || [];
    const weekHtml = `<div class="card"><h2>${icon('calendar')}Due this week</h2>${week.length ? `<div class="rows">${week.map(x => `<div class="rowi"><span class="meta nowrap today-d">${x.date === today ? '<b>Today</b>' : longDay(x.date)}</span><span style="flex:1">${esc(x.name)}</span><b class="${x.kind === 'income' ? 'good' : ''}">${x.kind === 'income' ? '+' : '−'}${gbp(x.amount)}</b></div>`).join('')}</div>` : '<p class="muted">No bills or income due in the next 7 days.</p>'}
      <a href="#" data-action="bTab" data-t="regular" class="small">All bills &amp; income →</a></div>`;
    // everyday spending by category against usual
    const usual = Object.fromEntries(((H && H.categories) || []).map(r => [r.id, r.usual]));
    const byCat = {}; for (const t of mine) if (t.amount < 0 && !t.billId && !t.goalId && !['transfer', 'savings', 'income'].includes(kind[t.categoryId])) byCat[t.categoryId || ''] = (byCat[t.categoryId || ''] || 0) - t.amount;
    const catRows = Object.entries(byCat).map(([id, v]) => ({ id, name: id ? ((bcat(id) || {}).name || 'Other') : 'No category', v, u: usual[id] || 0, limit: id ? ((bcat(id) || {}).limit || 0) : 0 })).sort((a, b) => b.v - a.v).slice(0, 8);
    const catHtml = `<div class="card"><h2>${icon('chart')}Everyday spending ${fallback ? 'in ' + esc(monthName(key)) : 'this month'}</h2>${catRows.length ? `<table class="list"><tbody>${catRows.map(r => { const ref = r.limit || r.u, pct = ref ? Math.min(100, Math.round(r.v * 100 / ref)) : 0;
        return `<tr><td><a href="#" data-action="bCatTx" data-cat="${esc(r.id || 'none')}">${esc(r.name)}</a></td><td class="num">${gbp(r.v)}</td><td class="today-bar">${ref ? `<div class="bmeter" title="${pct}% of ${r.limit ? 'your limit' : 'your usual month'}"><span style="width:${pct}%" class="${r.v > ref ? 'over' : r.v > ref * 0.85 ? 'near' : ''}"></span></div><div class="meta faint">${r.limit ? 'limit' : 'usually'} ${gbp(ref)}</div>` : ''}</td></tr>`; }).join('')}</tbody></table>` : '<p class="muted">Nothing yet this month.</p>'}</div>`;
    const tips = ((H && H.tips) || []).slice(0, 2);
    const latest = b.transactions.slice().sort((a, c) => c.date.localeCompare(a.date)).slice(0, 8);
    return `${alertsHtml()}
      <div class="today-top">${hero}${weekHtml}</div>
      <div class="tiles bstats today-tiles"><div class="card tile"><div class="lbl">Money in</div><div class="num">${gbp(moneyIn)}</div><div class="faint small">${esc(monthName(key))}${fallback ? ' (your latest statement)' : ''}</div></div>
        <div class="card tile"><div class="lbl">Bills paid</div><div class="num">${gbp(billsPaid)}</div><div class="faint small">Matched to your bills</div></div>
        <div class="card tile"><div class="lbl">Everyday spending</div><div class="num">${gbp(everyday)}</div><div class="faint small">Shopping, food, fuel and the rest</div></div>
        <div class="card tile"><div class="lbl">${saved ? 'Saved' : 'Left over'}</div><div class="num">${gbp(saved || Math.max(0, moneyIn - billsPaid - everyday))}</div><div class="faint small">${saved ? 'To savings and goals' : fallback ? 'In that month' : 'So far this month'}</div></div></div>
      ${(b.pendingStatements || []).length ? `<div class="note today-todo"><span>${icon('upload')} <b>${b.pendingStatements.length}</b> bank statement${b.pendingStatements.length === 1 ? '' : 's'} found in your watched folder (${esc(b.pendingStatements.map(p => p.name).slice(0, 3).join(', '))}${b.pendingStatements.length > 3 ? '…' : ''}). <a href="#" data-action="bImport">Import ${b.pendingStatements.length === 1 ? 'it' : 'them'}</a> · <a href="#" data-action="bPendingNo">Not now</a></span></div>` : ''}
      ${unc || (C.found || []).length ? `<div class="note today-todo">${unc ? `<span>${icon('tag')} <b>${unc}</b> payment${unc === 1 ? '' : 's'} ${fallback ? 'in ' + esc(monthName(key)) : 'this month'} ${unc === 1 ? 'has' : 'have'} no category. <a href="#" data-action="bChip" data-v="none">Sort them out</a></span>` : ''}${(C.found || []).length ? `<span>${icon('search')} <b>${C.found.length}</b> regular payment${C.found.length === 1 ? '' : 's'} found in your statements. <a href="#" data-action="bTab" data-t="regular">Check and add them</a></span>` : ''}</div>` : ''}
      <div class="today-grid">${catHtml}
        <div class="card"><h2>${icon('sheet')}Latest payments</h2><div class="rows">${latest.map(t => `<div class="rowi"><span class="meta nowrap today-d">${ukDate(t.date)}</span><span style="flex:1;min-width:0"><span class="clip">${esc(t.description.split(' — ')[0])}</span><span class="meta faint">${esc(t.categoryId ? ((bcat(t.categoryId) || {}).name || '') : 'No category')}</span></span><b class="${t.amount > 0 ? 'good' : ''}">${gbp(t.amount, true)}</b></div>`).join('')}</div>
          <a href="#" data-action="bTab" data-t="tx" class="small">All transactions →</a></div></div>
      ${tips.length ? `<div class="section-title" style="margin-top:18px">${icon('pound')} Tips from your spending</div><div class="habittips">${tips.map(x => `<div class="card habittip"><div class="habittop"><b>${esc(x.title)}</b>${x.yearly ? `<span class="pill good">up to ${gbp(x.yearly)} a year</span>` : ''}</div><div>${esc(x.text)}</div><div class="habitacts"><a href="#" data-action="bTab" data-t="save" class="small">More ways to save →</a></div></div>`).join('')}</div>` : ''}`;
  }
  /** Benefits, pensions and compensation: each award, its dates, and whether each payment arrived. */
  const AWARD_EV = { week: 'a week', '2weeks': 'every 2 weeks', '4weeks': 'every 4 weeks', month: 'a month', quarter: 'every 3 months', year: 'a year', once: 'one payment' };
  function budgetAwards() {
    const list = state.snap.data.awardsView || [], sug = state.snap.data.awardSuggest || [];
    const dd2 = (n) => n < 0 ? `${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'today' : `in ${n} day${n === 1 ? '' : 's'}`;
    const card = (a) => { const c = a.check || {}, st = { received: ['✓', 'good', 'arrived'], different: ['≠', 'warn', 'a different amount'], missing: ['✗', 'bad', 'not in your statements'] };
      return `<div class="card award"><div class="awhead"><div><b class="awname">${esc(a.name)}</b>${a.payer ? ` <span class="meta">${esc(a.payer)}</span>` : ''} <span class="pill">${esc(a.type)}</span></div>
          <div class="awamt">${gbp(a.amount)} <span class="meta">${AWARD_EV[a.every] || ''}</span>${a.yearly ? `<div class="meta">${gbp(a.yearly)} a year</div>` : ''}</div></div>
        ${(a.parts || []).length ? `<div class="meta">${a.parts.map(x => `${esc(x.name)} ${gbp(x.amount)}`).join(' · ')}</div>` : ''}
        <div class="awfacts">${a.from || a.to ? `<span>Award ${a.from ? ukDate(a.from) : ''}${a.to ? ' to ' + ukDate(a.to) : ' (no end date)'}</span>` : ''}${c.through != null ? `<span class="pbar" title="${c.through}% of the award period"><i style="width:${c.through}%"></i></span>` : ''}
          ${a.review ? `<span class="${c.reviewIn != null && c.reviewIn <= 60 ? 'warn' : ''}">Review ${ukDate(a.review)} (${dd2(c.reviewIn)})</span>` : ''}${a.ref ? `<span>Ref ${esc(a.ref)}</span>` : ''}
          ${c.next ? `<span>Next payment about ${ukDate(c.next)}</span>` : ''}</div>
        ${a.every !== 'once' ? (a.match ? `<div class="awpays">${(c.expected || []).length ? c.expected.map(x => `<span class="awpay ${st[x.state][1]}" title="Due ${ukDate(x.date)}: ${st[x.state][2]}${x.paidOn ? ` (${gbp(x.paid)} on ${ukDate(x.paidOn)})` : ''}">${st[x.state][0]}<small>${new Date(x.date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</small></span>`).join('') : '<span class="meta">No payments found in your statements yet.</span>'}</div>
          ${c.missing ? `<div class="warnline">${c.missing} payment${c.missing === 1 ? '' : 's'} not found in your statements. Check with ${esc(a.payer || 'them')}${a.ref ? ` (ref ${esc(a.ref)})` : ''}, or check the words to look for.</div>` : ''}
          ${c.changed ? `<div class="note">The latest payment was ${gbp(c.changed.to)} on ${ukDate(c.changed.on)}, not ${gbp(c.changed.from)}: if the award has changed, <a href="#" data-action="awEdit" data-id="${esc(a.id)}">update it</a>.</div>` : ''}`
          : `<div class="meta">Add the words that appear on your statement for it (e.g. "DWP PIP") to check each payment.</div>`) : `<div class="meta">${c.paid ? '✓ Paid: found in your statements.' : 'One payment: not found in your statements yet.'}</div>`}
        <div class="awacts"><button class="btn small" data-action="awEdit" data-id="${esc(a.id)}">${icon('edit')}Edit</button>${a.caseName ? `<button class="btn small" data-action="libCaseOpen" data-case="${esc(a.caseName)}">${icon('folder')}${esc(a.caseName)}</button>` : ''}${a.match ? `<button class="btn small ghost" data-action="awTx" data-q="${esc(a.match)}">Its payments</button>` : ''}${a.inPlan ? '<span class="faint small">Counted in Bills &amp; income</span>' : ''}</div></div>`; };
    const total = list.reduce((t, a) => t + (a.yearly || 0), 0);
    return `<div class="planbar"><button class="btn primary" data-action="awNew">${icon('plus')}Add a benefit, pension or award…</button><span class="meta">Each award with its amount, how often it's paid, the award period and review date. Payments are checked against your bank statements, and you're reminded before a review or the end of an award, and if a payment doesn't arrive.</span></div>
      ${sug.length ? `<div class="note" style="margin-bottom:10px">${icon('search')} In Bills &amp; income, these look like benefits or pensions: ${sug.map(r => `<button class="btn small" data-action="awFromRegular" data-id="${esc(r.id)}">${esc(r.name)} ${gbp(r.amount)}</button>`).join(' ')} Click one to track it here.</div>` : ''}
      ${list.length ? `<p class="muted">${list.length} award${list.length === 1 ? '' : 's'}${total ? `, about <b>${gbp(total)}</b> a year in all` : ''}.</p><div class="awards">${list.map(card).join('')}</div>` : '<div class="card empty">No benefits, pensions or awards yet.</div>'}`;
  }
  function awardForm(a, preset) {
    a = a || Object.assign({ type: 'Benefit', every: 'month', inPlan: true, parts: [] }, preset || {});
    const cases = (state.snap.data.libCases || []).map(c => c.name);
    openModal(`<form class="dialog" id="awForm"><div class="dh"><h2>${a.id ? 'Edit award' : 'Add a benefit, pension or award'}</h2></div><div class="db">
      <label class="f">Name<input name="name" maxlength="80" required value="${esc(a.name || '')}" placeholder="e.g. PIP, AFCS GIP, Armed Forces pension"></label>
      <label class="f">Paid by<input name="payer" maxlength="120" value="${esc(a.payer || '')}" placeholder="e.g. DWP, Veterans UK"></label>
      <label class="f">Kind<select name="type">${['Benefit', 'Pension', 'Compensation', 'Other'].map(x => opt(x, x, a.type)).join('')}</select></label>
      <label class="f">Amount (£)<input name="amount" inputmode="decimal" value="${a.amount ? (a.amount / 100).toFixed(2) : ''}" placeholder="0.00"></label>
      <label class="f">How often<select name="every">${Object.entries(AWARD_EV).map(([k, v]) => opt(k, v, a.every)).join('')}</select></label>
      <label class="f">First (or a recent) payment date<input type="date" name="firstPay" value="${esc(a.firstPay || '')}"></label>
      <label class="f">Award from<input type="date" name="from" value="${esc(a.from || '')}"></label><label class="f">Award to (if it ends)<input type="date" name="to" value="${esc(a.to || '')}"></label>
      <label class="f">Review date<input type="date" name="review" value="${esc(a.review || '')}"></label>
      <label class="f">Reference<input name="ref" maxlength="80" value="${esc(a.ref || '')}"></label>
      <label class="f s2">Words on your statement<input name="match" maxlength="60" value="${esc(a.match || '')}" placeholder="e.g. DWP PIP (to check each payment)"></label>
      <label class="f">Case<select name="caseName"><option value="">(none)</option>${cases.map(c => opt(c, c, a.caseName || '')).join('')}</select></label>
      <label class="f s3">Parts (optional, one per line: name £amount)<textarea name="parts" rows="2" placeholder="Daily living (enhanced) £114.60&#10;Mobility (standard) £30.30">${esc((a.parts || []).map(x => `${x.name} £${(x.amount / 100).toFixed(2)}`).join('\n'))}</textarea></label>
      <label class="f s3">Notes<textarea name="notes" rows="2" maxlength="3000">${esc(a.notes || '')}</textarea></label>
      <label class="switch s3"><input type="checkbox" name="inPlan" ${a.inPlan !== false ? 'checked' : ''}> Count it as regular income in Bills &amp; income (for Today and the forecast)</label>
      <div class="err s3" id="awErr"></div></div>
      <div class="df">${a.id ? `<button type="button" class="btn danger" data-action="awDelete" data-id="${esc(a.id)}" style="margin-right:auto">${icon('trash')}Delete</button>` : ''}<button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    $('#awForm').onsubmit = async (ev) => {
      ev.preventDefault(); const el = ev.target.elements;
      const amt = el.amount.value.trim() ? Math.round(parseFloat(el.amount.value.replace(/[£,\s]/g, '')) * 100) : 0;
      if (!Number.isFinite(amt) || amt < 0) { $('#awErr').textContent = 'The amount isn\'t a number.'; return; }
      const parts = el.parts.value.split('\n').map(l => { const m = /^(.*?)\s*£?\s*([\d,]+(?:\.\d{1,2})?)\s*$/.exec(l.trim()); return m ? { name: m[1].trim(), amount: Math.round(parseFloat(m[2].replace(/,/g, '')) * 100) } : null; }).filter(Boolean);
      const v = { id: a.id, regularId: a.regularId, name: el.name.value, payer: el.payer.value, type: el.type.value, amount: amt, every: el.every.value, firstPay: el.firstPay.value, from: el.from.value, to: el.to.value, review: el.review.value, ref: el.ref.value, match: el.match.value, caseName: el.caseName.value, notes: el.notes.value, parts, inPlan: el.inPlan.checked };
      try { await keep.awardSave(v); closeModal(); await refresh(); toast('✓ Saved'); } catch (e) { $('#awErr').textContent = e.message; }
    };
  }
  /** Budgets: a monthly limit for each category, next to what you usually spend and what's gone this month. */
  function budgetLimits() {
    const b = bdata(), C = bCalc(), H = C.habits, key = nowKey(), s = bSummary(key), carry = (C.carried || {})[key] || {};
    const usual = Object.fromEntries(((H && H.categories) || []).map(r => [r.id, r.usual]));
    const billsIn = {}; for (const r of b.regular) if (r.kind !== 'income' && r.categoryId) billsIn[r.categoryId] = (billsIn[r.categoryId] || 0) + bMonthly(r);
    const all = b.categories.filter(c => c.kind === 'spend');
    const used = (c) => c.limit || usual[c.id] || billsIn[c.id] || s.by[c.id];
    const cats = all.filter(used), rest = all.filter(c => !used(c));
    const suggest = cats.filter(c => !c.limit && (usual[c.id] || 0) >= 2000);
    const up5 = (p) => Math.ceil(p / 500) * 500;
    return `<p class="muted" style="margin-top:0">Give a category a monthly limit and OpenSafe warns you on Today when you're close (85%) or over. ${H && H.months ? `"Usually" is your middle month from ${H.months} month${H.months === 1 ? '' : 's'} of statements.` : 'Import a few months of statements to see what you usually spend.'}</p>
      ${suggest.length ? `<div class="note" style="margin-bottom:10px">${icon('check')} ${suggest.length} categor${suggest.length === 1 ? 'y has' : 'ies have'} no limit yet. <button class="btn small" data-action="bLimitsFromUsual">Set them to what you usually spend</button></div>` : ''}
      <div class="card" style="padding:0"><table class="list"><thead><tr><th>Category</th><th class="num">Usually</th><th class="num">This month</th><th>Monthly limit</th><th style="width:28%"></th></tr></thead><tbody>
        ${cats.map(c => { const spent = s.by[c.id] || 0, lim = Math.max(0, (c.limit || 0) + (carry[c.id] || 0)), pct = lim ? Math.min(100, Math.round(spent / lim * 100)) : 0;
          return `<tr><td><a href="#" data-action="bCatTx" data-cat="${esc(c.id)}">${esc(c.name)}</a></td><td class="num faint">${usual[c.id] ? gbp(usual[c.id]) : billsIn[c.id] ? `${gbp(billsIn[c.id])}<div class="small">bills</div>` : '—'}</td><td class="num">${gbp(spent)}</td>
            <td><span class="limitbox">£<input data-blimit="${esc(c.id)}" inputmode="decimal" value="${c.limit ? (c.limit / 100).toFixed(0) : ''}" placeholder="none" aria-label="Monthly limit for ${esc(c.name)}"></span>${!c.limit && usual[c.id] >= 2000 ? ` <button class="linkbtn small" data-action="bSetLimit" data-cat="${esc(c.id)}" data-amt="${up5(usual[c.id])}">use ${gbp(up5(usual[c.id]))}</button>` : ''}</td>
            <td>${lim ? `<div class="bmeter" title="${pct}% of the limit"><span style="width:${pct}%" class="${spent > lim ? 'over' : spent > lim * 0.85 ? 'near' : ''}"></span></div><div class="meta faint">${spent > lim ? `${gbp(spent - lim)} over` : `${gbp(lim - spent)} left`}</div>` : ''}</td></tr>`; }).join('')}
      </tbody></table></div>${rest.length ? `<details class="faint small" style="margin-top:6px"><summary>${rest.length} more categor${rest.length === 1 ? 'y' : 'ies'} with nothing in them yet</summary><div class="restcats">${rest.map(c => `<span>${esc(c.name)} <span class="limitbox">£<input data-blimit="${esc(c.id)}" inputmode="decimal" value="" placeholder="none" aria-label="Monthly limit for ${esc(c.name)}"></span></span>`).join('')}</div></details>` : ''}
      <p class="faint small"><a href="#" data-action="bCats">Add, rename or remove categories, carry over what's left…</a></p>`;
  }
  function budgetOverview() {
    const b = bdata(), s = bSummary(state.bm);
    const regs = b.regular;
    const billsPlan = regs.filter(r => r.kind !== 'income').reduce((t, r) => t + bMonthly(r), 0), incomePlan = regs.filter(r => r.kind === 'income').reduce((t, r) => t + bMonthly(r), 0);
    const cats = b.categories.filter(c => c.kind === 'spend' && (c.limit || c.rollover || s.by[c.id]));
    const carry = (bCalc().carried || {})[state.bm] || {};
    const rows = cats.map(c => {
      const cr = carry[c.id] || 0, spent = s.by[c.id] || 0, lim = Math.max(0, (c.limit || 0) + cr), pct = lim ? Math.min(100, Math.round(spent / lim * 100)) : 0, over = lim && spent > lim;
      return `<tr><td><a href="#" data-action="bCatTx" data-cat="${esc(c.id)}">${esc(c.name)}</a></td><td class="num">${gbp(spent)}</td><td class="num faint">${lim || c.rollover ? gbp(lim) : '—'}${cr ? `<div class="small" title="Carried over from earlier months">${cr > 0 ? '+' : '−'}${gbp(Math.abs(cr))} carried</div>` : ''}</td>
        <td style="width:34%">${lim ? `<div class="bmeter" title="${pct}% of the limit"><span style="width:${pct}%" class="${over ? 'over' : spent > lim * 0.85 ? 'near' : ''}"></span></div>` : ''}</td>
        <td class="num">${lim ? (over ? `<span class="pill bad">${icon('alert')}${gbp(spent - lim)} over</span>` : `${gbp(lim - spent)} left`) : ''}</td></tr>`;
    }).join('');
    const unc = s.by[''] || 0;
    return `${!b.transactions.length ? `<div class="card" style="max-width:720px"><h2>Start with a statement</h2><p class="muted">Download your transactions as a CSV file from your bank, then use <b>Import bank CSV…</b> and choose your bank from the list. Nothing is sent anywhere: the file is read on this PC. Account numbers are never kept.</p>
        <p class="muted">PDF statements work too, including scanned ones: each row is checked against the statement's running balance. You can choose several files at once, or a whole folder.</p><p class="muted" style="margin-bottom:0">You can also add your regular bills and income under <b>Bills &amp; income</b> first, to see what's coming up.</p></div>` : ''}
      ${alertsHtml()}
      <div class="tiles bstats"><div class="card tile"><div class="lbl">Money in</div><div class="num">${gbp(s.income)}</div>${incomePlan ? `<div class="faint small">Regular income about ${gbp(incomePlan)} a month</div>` : ''}</div>
        <div class="card tile"><div class="lbl">Money out</div><div class="num">${gbp(s.spend)}</div>${billsPlan ? `<div class="faint small">Regular bills about ${gbp(billsPlan)} a month</div>` : ''}</div>
        <div class="card tile"><div class="lbl">Saved</div><div class="num">${gbp(s.saved)}</div><div class="faint small">Payments in the Savings category</div></div>
        <div class="card tile"><div class="lbl">${s.left < 0 ? 'Short by' : 'Left over'}</div><div class="num" style="color:${s.left < 0 ? 'var(--bad)' : 'inherit'}">${gbp(Math.abs(s.left))}</div><div class="faint small">Moves between your own accounts aren't counted</div></div></div>
      ${s.unc ? `<div class="note" style="margin:12px 0">${s.unc} transaction${s.unc === 1 ? '' : 's'} in ${esc(monthName(state.bm))} ${s.unc === 1 ? 'has' : 'have'} no category yet. <a href="#" data-action="bCatTx" data-cat="none">Sort them out</a></div>` : ''}
      ${(b.settings || {}).style === 'flex' ? flexMeter(s) : ''}
      <div class="card" style="padding:0;margin-top:12px"><table class="list"><thead><tr><th>Category</th><th class="num">Spent</th><th class="num">${(b.settings || {}).style === 'flex' ? '' : 'Limit'}</th><th></th><th class="num"></th></tr></thead><tbody>
        ${rows || `<tr><td colspan="5" class="muted">No spending in ${esc(monthName(state.bm))} yet.${b.categories.some(c => c.limit) ? '' : ' Set monthly limits under More → Categories and monthly limits.'}</td></tr>`}
        ${unc ? `<tr><td><a href="#" data-action="bCatTx" data-cat="none"><i>No category</i></a></td><td class="num">${gbp(unc)}</td><td></td><td></td><td></td></tr>` : ''}</tbody></table></div>`;
  }
  /** Your spending habits, learned from your statements (src/habits.js), and tips that follow from them. */
  function habitsHtml() {
    const H = bCalc().habits;
    const ask = `${dd('Ask the secretary', [{ label: 'Ideas for saving more', action: 'bAiMoney', icon: 'pound' }, { label: 'Ask about my spending…', action: 'bAiMoneyAsk', icon: 'search' }], { iconName: 'users', title: 'The secretary: an AI on this PC that reads these figures' })}`;
    if (!H || !H.months) return `<div class="section-title" style="margin-top:18px">${icon('chart')} Your spending habits</div><p class="muted">Once you've imported at least one whole month of statements, OpenSafe learns your usual month, where the money goes and when, and gives tips from it.</p>`;
    const mon = (k) => k ? new Date(k + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
    const live = H.categories.some(r => r.soFar != null);
    return `<div class="section-title habitshead" style="margin-top:18px">${icon('chart')} Your spending habits <span class="spacer"></span>${ask}</div>
      <p class="muted" style="margin:-4px 0 8px">Learned from ${H.months} whole month${H.months === 1 ? '' : 's'} of your statements (${mon(H.from)}${H.months > 1 ? ' to ' + mon(H.to) : ''}), everyday spending only: bills, transfers and savings are left out. It's worked out again with every import.</p>
      ${H.tips.length ? `<div class="habittips">${H.tips.map(t => `<div class="card habittip"><div class="habittop"><b>${esc(t.title)}</b>${t.yearly ? `<span class="pill good">up to ${gbp(t.yearly)} a year</span>` : ''}</div><div>${esc(t.text)}</div>
        <div class="habitacts">${t.category ? `<button class="btn small" data-action="bTab" data-t="overview">See this month</button>` : ''}<button class="btn small ghost" data-action="bTipHide" data-key="${esc(t.key)}" title="Hide this tip for three months">Not for me</button></div></div>`).join('')}</div>` : ''}
      <div class="habitgrid"><div class="card" style="padding:0"><table class="list"><thead><tr><th>A usual month</th><th class="num">Usually</th>${live ? '<th class="num">This month</th>' : ''}</tr></thead><tbody>
        ${H.categories.map(r => `<tr><td>${esc(r.name)}</td><td class="num">${gbp(r.usual)}</td>${live ? `<td class="num">${r.soFar != null ? gbp(r.soFar) : ''}${r.pace != null && r.pace > r.usual * 1.2 ? ` <span class="pill warn" title="On course for ${gbp(r.pace)}">▲</span>` : ''}</td>` : ''}</tr>`).join('')}
        <tr><td><b>In all</b></td><td class="num"><b>${gbp(H.usualTotal)}</b></td>${live ? '<td></td>' : ''}</tr></tbody></table></div>
      <div class="card" style="padding:0"><table class="list"><thead><tr><th>Where it goes</th><th class="num">A month</th><th class="num">Visits</th><th class="num">A time</th></tr></thead><tbody>
        ${H.places.map(p => `<tr><td>${esc(p.name)}${p.category ? `<div class="meta">${esc(p.category)}</div>` : ''}</td><td class="num">${gbp(p.perMonth)}</td><td class="num">${p.visits}</td><td class="num">${gbp(p.average)}</td></tr>`).join('') || '<tr><td class="muted">Nothing over £10 a month yet.</td></tr>'}</tbody></table></div></div>
      <p class="faint small">${[H.payday && `${H.payday.share}% of it is spent in the week after money comes in.`, H.weekend != null && `${H.weekend}% on weekends.`, H.eatingOut && H.eatingOut.times && `Eating out about ${H.eatingOut.times} times a month.`, H.groceries && H.groceries.trips && `About ${H.groceries.trips} food shops a month.`].filter(Boolean).join(' ')}</p>`;
  }
  /** Ways to save: findings from your own statements, each with what it's worth a year and what to do. */
  function budgetSave() {
    const C = bCalc().check || { twice: [], fees: [], small: [], rising: [], doubles: [], bills: [], made: { list: [], perYear: 0 } }, b = bdata();
    if (!b.transactions.length) return `<div class="card" style="max-width:720px"><h2>Ways to save</h2><p class="muted">Import a few months of statements and OpenSafe looks through them for money you could save: bank charges, small spending that adds up, categories creeping up, bills that have gone up, subscriptions, and possible double charges. Three months or more gives the best picture.</p></div>`;
    const EV = { week: 'a week', '2weeks': 'every 2 weeks', '4weeks': 'every 4 weeks', month: 'a month', quarter: 'a quarter', half: 'every 6 months', year: 'a year' };
    const sec = (title, sub, body) => `<div class="section-title" style="margin-top:18px">${title}</div>${sub ? `<p class="muted" style="margin:-4px 0 8px">${sub}</p>` : ''}${body}`;
    let h = `<div class="tiles bstats" style="grid-template-columns:repeat(2,minmax(0,1fr))">
      <div class="card tile"><div class="lbl">Could save</div><div class="num">${gbp(C.potential)} <span style="font-size:14px;font-weight:400" class="muted">a year</span></div><div class="faint small">If you made every change below: no bank charges, half the small spending, categories back to where they were, and any double charges refunded. From ${C.days} days of your statements.</div></div>
      <div class="card tile"><div class="lbl">Savings you've made</div><div class="num">${gbp(C.made.perYear)} <span style="font-size:14px;font-weight:400" class="muted">a year</span></div><div class="faint small">${C.made.list.length ? `${C.made.list.length} change${C.made.list.length === 1 ? '' : 's'} so far. ` : ''}Cancel something below, or <a href="#" data-action="bMadeNew">note a saving you made</a> (a cheaper deal, say).</div></div></div>`;
    if (C.leftover) h += `<div class="note" style="margin-top:12px">${icon('check')} ${C.leftover.months === 1 ? 'Last month' : `Over the last ${C.leftover.months} months`} you had about <b>${gbp(C.leftover.perMonth)} a month</b> left over. Moving it to savings on payday, before it gets spent, is the simplest saving of all. <a href="#" data-action="bLeftGoal" data-amt="${C.leftover.perMonth}">Start a savings goal with it</a></div>`;
    h += habitsHtml();
    // double charges
    if ((C.twice || []).length) h += sec(`${icon('duplicate')} Paying twice?`, 'Things you may be paying for more than once: two regular payments to the same place, the same subscription from two accounts, or two services that do the same job. They may be on purpose: these are just worth a look.', `<div class="card" style="padding:0"><table class="list"><tbody>${C.twice.map(t => `<tr><td><b>${esc(t.title)}</b><div class="meta">${t.names.map((n, i) => esc(n) + (t.amounts ? ' ' + gbp(t.amounts[i]) : '')).join(' · ')}</div></td><td class="num nowrap">${t.perYear ? `up to ${gbp(t.perYear)} a year` : ''}</td></tr>`).join('')}</tbody></table></div>`);
    if (C.doubles.length) h += sec(`${icon('alert')} Possible double charges`, 'The same amount to the same place within a day. If one is a mistake, ask the shop or your bank for it back.', `<div class="card" style="padding:0"><table class="list"><tbody>${C.doubles.map(d => `<tr><td>${esc(d.description)}</td><td class="meta nowrap">${ukDate(d.date)}</td><td class="num">${gbp(d.amount)} twice</td><td style="text-align:right"><button class="btn small" data-action="bDismiss" data-key="dbl:${esc(d.b)}">It's fine</button></td></tr>`).join('')}</tbody></table></div>`);
    // fees
    if (C.fees.list) h += sec('Bank charges and interest', `About <b>${gbp(C.fees.perYear)} a year</b> at this rate. Overdraft charges and interest can often be avoided by keeping a little buffer, or asked back if they were a one-off. Some banks charge for spending abroad; others don't.`, `<div class="card" style="padding:0"><table class="list"><tbody>${C.fees.list.map(f => `<tr><td>${esc(f.description)}</td><td class="meta nowrap">${ukDate(f.date)}</td><td class="num">${gbp(f.amount)}</td><td style="text-align:right"><button class="btn small" data-action="bDismiss" data-key="fee:${esc(f.id)}" title="Not a charge">Not a charge</button></td></tr>`).join('')}</tbody></table></div>`);
    // small spending
    if (C.small.length) h += sec('Small spending that adds up', 'Places you pay often, £15 or less a time. Each is fine on its own; together they\'re often the easiest place to save.', `<div class="card" style="padding:0"><table class="list"><thead><tr><th>Where</th><th class="num">Times</th><th class="num">Usually</th><th class="num">A year at this rate</th><th class="num">Half as often saves</th><th></th></tr></thead><tbody>
      ${C.small.map(g => `<tr><td>${esc(g.name)}</td><td class="num">${g.count}</td><td class="num">${gbp(g.average)}</td><td class="num"><b>${gbp(g.perYear)}</b></td><td class="num">${gbp(Math.round(g.perYear / 2))}</td><td style="text-align:right"><button class="btn small" data-action="bCutGoal" data-name="${esc(g.name)}" data-amt="${Math.round(g.perYear / 2)}" title="Put what you save towards a goal">Save it</button></td></tr>`).join('')}</tbody></table></div>`);
    // rising categories
    if (C.rising.length) h += sec('Spending that\'s going up', 'Your last 3 months against the 3 before. Setting a limit gets you a warning when you\'re close.', `<div class="card" style="padding:0"><table class="list"><thead><tr><th>Category</th><th class="num">Was</th><th class="num">Now</th><th class="num">Extra a year</th><th></th></tr></thead><tbody>
      ${C.rising.map(r => `<tr><td>${esc(r.name)}</td><td class="num">${gbp(r.was)} a month</td><td class="num"><b>${gbp(r.now)}</b> a month</td><td class="num">${gbp(r.perYear)}</td><td style="text-align:right">${r.limit ? `<span class="faint small">limit ${gbp(r.limit)}</span>` : `<button class="btn small" data-action="bSetLimit" data-cat="${esc(r.categoryId)}" data-amt="${r.was}">Set a ${gbp(r.was)} limit</button>`}</td></tr>`).join('')}</tbody></table></div>`);
    // bills
    if (C.bills.length) h += sec('Bills and subscriptions to review', 'Biggest first, with price rises at the top. Cancel what you don\'t use. For a bill that\'s gone up, check what new customers pay or compare on a price comparison site before it renews. "Keep" hides it here for six months.', `<div class="card" style="padding:0"><table class="list"><tbody>
      ${C.bills.map(r => `<tr><td><b>${esc(r.name)}</b>${r.subscription ? ' <span class="pill">Subscription</span>' : ''}${r.risen ? ` <span class="pill warn">▲ ${r.risen.pct}% since ${gbp(r.risen.from)}</span>` : ''}${r.renews ? `<div class="meta">Contract ends ${ukDate(r.renews)}</div>` : ''}</td>
        <td class="num">${gbp(r.amount)} ${EV[r.every] || ''}</td><td class="num"><b>${gbp(r.yearly)}</b> a year</td>
        <td style="text-align:right" class="nowrap"><button class="btn small" data-action="bReview" data-id="${esc(r.id)}" data-a="keep">Keep</button> <button class="btn small danger" data-action="bReview" data-id="${esc(r.id)}" data-a="cancel" title="I've cancelled it: stop it in the plan and count the saving">I've cancelled it</button></td></tr>`).join('')}</tbody></table></div>
      <p class="faint small">"I've cancelled it" doesn't cancel anything for you: cancel with the company first, then press it to take the bill out of your plan and count the saving.</p>`);
    if (!(C.twice || []).length && !C.doubles.length && !C.fees.list && !C.small.length && !C.rising.length && !C.bills.length) h += `<div class="card empty" style="margin-top:12px">Nothing stands out at the moment. Add your bills under Bills &amp; income to review them here.</div>`;
    if (C.made.list.length) h += sec('Savings you\'ve made', '', `<div class="card" style="padding:0"><table class="list"><tbody>${C.made.list.map(m => `<tr><td>${esc(m.what)}: ${esc(m.name)}</td><td class="meta">${ukDate(m.date)}</td><td class="num"><b>${gbp(m.perYear)}</b> a year</td><td style="text-align:right"><button class="btn small" data-action="bMadeDel" data-id="${esc(m.id)}" title="Remove">${icon('trash')}</button></td></tr>`).join('')}</tbody></table></div>`);
    return h + `<p class="faint small" style="margin-top:14px">Worked out from your imported statements only, on this PC. OpenSafe doesn't know other companies' prices, so it can't tell you a cheaper deal: it shows where your money goes so you can decide.</p>`;
  }
  function madeForm() {
    openModal(`<form class="dialog narrow" id="mdForm"><div class="dh"><h2>Note a saving you made</h2></div><div class="db">
      <label class="f s3">What you changed<input name="name" maxlength="80" placeholder="For example: switched energy to a fixed deal" autofocus></label>
      <label class="f s3">It saves a year (£)<input name="perYear" inputmode="decimal"></label><div class="err s3" id="mdErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Add</button></div></form>`);
    $('#mdForm').onsubmit = async (ev) => { ev.preventDefault(); const el = ev.target.elements, p = toPence(el.perYear.value); if (!Number.isFinite(p) || p <= 0) { $('#mdErr').textContent = 'Enter an amount, like 120'; return; }
      try { await keep.budgetSavingMade({ name: el.name.value, perYear: p, what: 'Changed' }); closeModal(); await refresh(); toast('✓ Added'); } catch (ex) { $('#mdErr').textContent = ex.message; } };
  }
  /** Everything worth a look this month: the forecast, limits, unusual payments, price rises. */
  function alertsHtml() {
    const a = bCalc().alerts || { limits: [], unusual: [], rises: [] };
    const items = [];
    for (const l of a.limits) items.push(`${icon('alert')} <b>${esc(l.name)}</b>: ${gbp(l.spent)} of ${gbp(l.limit)}${l.over ? ` — <b>${gbp(l.spent - l.limit)} over</b>` : ' — nearly at the limit'}`);
    for (const u of a.unusual.slice(0, 5)) items.push(`${icon('alert')} Unusual: <b>${esc(u.description)}</b> ${gbp(-u.amount)} on ${ukDate(u.date)} (usually about ${gbp(u.usual)})`);
    for (const r of a.rises.slice(0, 5)) items.push(`${icon('alert')} Price rise: <b>${esc(r.name)}</b> ${gbp(r.from)} → ${gbp(r.to)} (${ukDate(r.date)})`);
    return forecastNote() + (items.length ? `<div class="card" id="bAlerts" style="margin:0 0 12px;border-left:4px solid var(--warn)"><h2 style="margin:0 0 6px">Worth a look</h2>${items.map(x => `<div class="meta" style="margin:3px 0">${x}</div>`).join('')}</div>` : '');
  }
  function flexMeter(s) {
    const lim = (bdata().settings || {}).flexLimit || 0, spent = s.flex || 0, pct = lim ? Math.min(100, Math.round(spent / lim * 100)) : 0;
    return `<div class="card" style="margin-top:12px"><div style="display:flex;align-items:baseline;gap:10px"><h2 style="margin:0;flex:1">Everyday spending</h2><span class="num" style="font-size:20px;font-weight:650">${gbp(spent)}</span><span class="muted">${lim ? `of ${gbp(lim)}` : ''}</span></div>
      ${lim ? `<div class="bmeter" style="margin:10px 0 6px"><span style="width:${pct}%" class="${spent > lim ? 'over' : spent > lim * 0.85 ? 'near' : ''}"></span></div><div class="meta">${spent > lim ? `<b>${gbp(spent - lim)} over</b>` : `${gbp(lim - spent)} left`} for ${esc(monthName(state.bm))}</div>` : `<div class="meta">Set an amount in More → Budget settings.</div>`}
      <div class="faint small" style="margin-top:6px">Everything except your regular bills, savings and moves between your accounts.</div></div>`;
  }
  /** Money in and out by month, and spending by category, for the Plan tab. */
  function budgetCharts() {
    const keys = Object.keys(bCalc().months).sort().filter(x => x <= nowKey()).slice(-12);
    if (keys.length < 2) return '';
    const M = bCalc().months, lab = (k) => new Date(k + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' }) + (k.endsWith('-01') ? ' ' + k.slice(2, 4) : '');
    const inout = vizColumns({ title: 'Money in and out', labels: keys.map(lab), series: [{ name: 'Money in', values: keys.map(k => M[k].income), slot: 1 }, { name: 'Money out', values: keys.map(k => M[k].spend), slot: 2 }] });
    const last6 = keys.slice(-6), b = bdata();
    const tot = {}; for (const k of last6) for (const [c, v] of Object.entries(M[k].by || {})) tot[c] = (tot[c] || 0) + v;
    const top = Object.entries(tot).filter(([, v]) => v > 0).sort((a, c) => c[1] - a[1]).slice(0, 5).map(([c]) => c);
    const series = top.map((c, i) => ({ name: c ? ((bcat(c) || {}).name || 'Other') : 'No category', values: last6.map(k => (M[k].by || {})[c] || 0), slot: i + 1 }));
    const rest = last6.map(k => Object.entries(M[k].by || {}).filter(([c]) => !top.includes(c)).reduce((t, [, v]) => t + v, 0));
    if (rest.some(v => v > 0)) series.push({ name: 'Everything else', values: rest, slot: 6 });
    const cats = series.length ? (state.bCatTable
      ? `<div class="vtitle">Spending by category</div><table class="list small"><thead><tr><th>Category</th>${last6.map(k => `<th class="num">${esc(lab(k))}</th>`).join('')}</tr></thead><tbody>${series.map(se => `<tr><td>${esc(se.name)}</td>${se.values.map(v => `<td class="num">${gbp(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
      : vizColumns({ title: 'Spending by category', labels: last6.map(lab), series, stacked: true })) : '';
    return `<div class="card" style="margin-top:12px">${inout}<div class="faint small">The table under Month by month has the same figures.</div></div>
      ${cats ? `<div class="card" style="margin-top:12px">${cats}<div class="faint small"><a href="#" data-action="bCatTable">${state.bCatTable ? 'Show as a chart' : 'Show as a table'}</a> · Your 5 biggest categories over the last 6 months; the rest are together.</div></div>` : ''}`;
  }
  function budgetWorth() {
    const C = bCalc(), n = C.netWorth || { total: 0, accounts: 0, other: 0, belongings: 0, debts: 0 }, b = bdata(), st = b.settings || {};
    const hist = (b.netWorth || []);
    const KIND = { savings: 'Savings', isa: 'ISA', pension: 'Pension', investment: 'Investments', property: 'Property', vehicle: 'Vehicle', owed: 'Money owed to you', other: 'Other' };
    const DK = { card: 'Credit card', loan: 'Loan', overdraft: 'Overdraft', finance: 'Car or other finance', other: 'Other' };
    const P = C.debts || { debts: [] };
    const fmtM = (m) => m ? new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '';
    return `<div class="tiles bstats"><div class="card tile"><div class="lbl">Net worth</div><div class="num">${gbp(n.total, true)}</div><div class="faint small">What you have, minus what you owe</div></div>
        <div class="card tile"><div class="lbl">Bank accounts</div><div class="num">${gbp(n.accounts, true)}</div><div class="faint small">Latest imported balances</div></div>
        <div class="card tile"><div class="lbl">Savings, pensions and other</div><div class="num">${gbp(n.other, true)}</div><div class="faint small">${st.belongings !== false ? `Plus belongings ${gbp(n.belongings)}` : 'Belongings not counted'}</div></div>
        <div class="card tile"><div class="lbl">Debts</div><div class="num">${gbp(n.debts)}</div><div class="faint small">${P.debts.length ? (P.never ? 'Not paid off at these payments' : `Clear by ${fmtM(P.clearBy)}`) : 'None added'}</div></div></div>
      ${hist.length >= 2 ? `<div class="card" style="margin-top:12px">${vizLine({ title: 'Net worth', points: hist.map(h => ({ v: h.total, label: fmtM(h.month), short: new Date(h.month + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: '2-digit', timeZone: 'UTC' }) })) })}
        <table class="list small" style="margin-top:6px"><thead><tr><th>Month</th><th class="num">Net worth</th><th class="num">Accounts</th><th class="num">Other</th><th class="num">Belongings</th><th class="num">Debts</th></tr></thead><tbody>${hist.slice().reverse().slice(0, 12).map(h => `<tr><td>${esc(fmtM(h.month))}</td><td class="num"><b>${gbp(h.total, true)}</b></td><td class="num">${gbp(h.accounts, true)}</td><td class="num">${gbp(h.other, true)}</td><td class="num">${gbp(h.belongings)}</td><td class="num">${gbp(h.debts)}</td></tr>`).join('')}</tbody></table>
        <div class="faint small">OpenSafe notes your net worth once a month when it's open.</div></div>` : `<p class="faint small">Your net worth over time appears here from next month: OpenSafe notes it once a month.</p>`}
      <div class="section-title" style="display:flex;align-items:center;gap:8px">Savings, pensions and other things you own<div style="flex:1"></div><button class="btn small" data-action="bOtherNew">${icon('plus')}Add</button></div>
      <div class="card" style="padding:0;margin-bottom:16px"><table class="list"><tbody>
        ${(C.accounts || []).map(a => `<tr><td>${esc(a.name)} <span class="faint small">${a.kind === 'credit' ? 'credit card (owed)' : a.kind === 'savings' ? 'savings account' : 'current account'}, from your statements</span></td><td class="num">${gbp(a.kind === 'credit' ? -Math.abs(a.balance) : a.balance, true)}</td><td class="meta">${ukDate(a.date)}</td></tr>`).join('')}
        ${b.other.map(o => `<tr data-action="bOtherEdit" data-id="${esc(o.id)}" style="cursor:pointer"><td>${esc(o.name)} <span class="faint small">${esc(KIND[o.kind] || '')}</span></td><td class="num">${gbp(o.kind === 'owed' ? Math.abs(o.value) : o.value, true)}</td><td class="meta">${ukDate(o.asOf)}</td></tr>`).join('')}
        ${st.belongings !== false ? `<tr><td>Belongings <span class="faint small">your items' value now, in Items</span></td><td class="num">${gbp(n.belongings)}</td><td class="meta"><a href="#" data-action="bBelongings">Don't count</a></td></tr>` : `<tr><td class="muted">Belongings aren't counted. <a href="#" data-action="bBelongings">Count them</a></td><td></td><td></td></tr>`}
        ${!(C.accounts || []).length && !b.other.length ? `<tr><td colspan="3" class="muted">Add savings, ISAs, pensions or property here. Bank accounts appear by themselves once you import a statement with a balance.</td></tr>` : ''}</tbody></table></div>
      <div class="section-title" style="display:flex;align-items:center;gap:8px">Debts<div style="flex:1"></div><button class="btn small" data-action="bDebtNew">${icon('plus')}Add a debt</button></div>
      ${b.debts.length ? `<div class="card" style="padding:0"><table class="list"><thead><tr><th>Debt</th><th class="num">Owed</th><th class="num">Interest</th><th class="num">Minimum</th><th>Paid off</th><th class="num">Interest to pay</th></tr></thead><tbody>
        ${b.debts.map(d => { const p = P.debts.find(x => x.id === d.id) || {}; return `<tr data-action="bDebtEdit" data-id="${esc(d.id)}" style="cursor:pointer"><td><b>${esc(d.name)}</b><div class="meta faint">${esc(DK[d.kind] || '')} · balance at ${ukDate(d.asOf)}</div></td><td class="num">${gbp(d.balance)}</td><td class="num">${d.apr}%</td><td class="num">${gbp(d.minimum)}</td>
          <td>${d.balance <= 0 ? 'Paid off' : p.months ? `${esc(fmtM(p.clearBy))} <span class="faint small">(${p.months} month${p.months === 1 ? '' : 's'})</span>` : '<span class="pill bad">Not at this rate</span>'}</td><td class="num">${p.months ? gbp(p.interest) : '—'}</td></tr>`; }).join('')}</tbody>
        <tfoot><tr><td><b>Total</b></td><td class="num"><b>${gbp(n.debts)}</b></td><td></td><td class="num"><b>${gbp(P.perMonth || 0)}</b><div class="meta faint">a month with extra</div></td><td><b>${P.never ? '—' : esc(fmtM(P.clearBy))}</b></td><td class="num"><b>${P.never ? '—' : gbp(P.interest)}</b></td></tr></tfoot></table></div>
        <div class="card" style="margin-top:10px"><form id="dpForm" style="display:flex;gap:12px;align-items:end;flex-wrap:wrap"><label class="f" style="max-width:220px">Extra a month on top of the minimums (£)<input name="extra" inputmode="decimal" value="${st.debtExtra ? (st.debtExtra / 100).toFixed(2) : '0'}"></label>
          <label class="f" style="max-width:320px">Pay off first<select name="order"><option value="avalanche">the highest interest (costs least)</option><option value="snowball" ${st.debtOrder === 'snowball' ? 'selected' : ''}>the smallest balance (quick wins)</option></select></label><button class="btn" type="submit">Work it out</button></form>
          <p class="faint small" style="margin:8px 0 0">${P.never ? '<b>At these payments at least one debt is never paid off</b>: its minimum is less than the interest added each month. ' : ''}When one debt is cleared, its minimum goes to the next. Interest is worked out monthly at the yearly rate ÷ 12: an estimate, as cards usually charge daily and their minimum payment falls as you pay it down. Update each balance from your statements now and then. To keep payments in the plan and forecast, add them under Bills &amp; income too.</p></div>` : `<div class="card empty">No debts added. Add credit cards, loans or overdrafts to see when they'll be paid off and what the interest will cost.</div>`}`;
  }
  function debtForm(d) {
    d = d || { kind: 'card' };
    const DK = { card: 'Credit card', loan: 'Loan', overdraft: 'Overdraft', finance: 'Car or other finance', other: 'Other' };
    openModal(`<form class="dialog" id="debtForm"><div class="dh"><h2>${d.id ? esc(d.name) : 'Add a debt'}</h2></div><div class="db">
      <label class="f s3">Name<input name="name" maxlength="80" value="${esc(d.name || '')}" placeholder="For example: Barclaycard" autofocus></label>
      <label class="f">Kind<select name="kind">${Object.entries(DK).map(([k, l]) => `<option value="${k}" ${d.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f">Owed now (£)<input name="balance" inputmode="decimal" value="${d.balance ? (d.balance / 100).toFixed(2) : ''}"></label>
      <label class="f">Interest rate (APR %)<input name="apr" inputmode="decimal" value="${d.apr != null ? d.apr : ''}" placeholder="For example: 24.9"><span class="faint small">On your statement. 0 for interest-free.</span></label>
      <label class="f">Minimum or monthly payment (£)<input name="minimum" inputmode="decimal" value="${d.minimum ? (d.minimum / 100).toFixed(2) : ''}"></label>
      <label class="f">Balance as of<input type="date" name="asOf" value="${esc(d.asOf || new Date().toISOString().slice(0, 10))}"></label>
      <label class="f s3">Notes<textarea name="notes" rows="2" maxlength="1000">${esc(d.notes || '')}</textarea></label><div class="err s3" id="debtErr"></div></div>
      <div class="df">${d.id ? `<button type="button" class="btn danger" id="debtDel">${icon('trash')}Delete</button><div style="flex:1"></div>` : ''}<button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    if ($('#debtDel')) $('#debtDel').onclick = async () => { await run(() => keep.budgetDebtDelete(d.id)); closeModal(); await refresh(); };
    $('#debtForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const el = ev.target.elements, bal = toPence(el.balance.value || '0'), min = toPence(el.minimum.value || '0'), apr = Number(String(el.apr.value || '0').replace('%', ''));
      if (!Number.isFinite(bal) || !Number.isFinite(min)) { $('#debtErr').textContent = 'Use amounts like 1200 or 1200.50'; return; }
      if (!Number.isFinite(apr) || apr < 0) { $('#debtErr').textContent = 'The interest rate should be a number, like 24.9'; return; }
      try { await keep.budgetDebtSave({ id: d.id, name: el.name.value, kind: el.kind.value, balance: bal, apr, minimum: min, asOf: el.asOf.value, notes: el.notes.value }); closeModal(); await refresh(); toast('✓ Saved'); } catch (ex) { $('#debtErr').textContent = ex.message; }
    };
  }
  function otherForm(o) {
    o = o || { kind: 'savings' };
    const KIND = { savings: 'Savings account', isa: 'ISA', pension: 'Pension', investment: 'Investments', property: 'Property', vehicle: 'Vehicle', owed: 'Money owed to you', other: 'Other' };
    openModal(`<form class="dialog narrow" id="othForm"><div class="dh"><h2>${o.id ? esc(o.name) : 'Add savings or something you own'}</h2></div><div class="db">
      <label class="f s3">Name<input name="name" maxlength="80" value="${esc(o.name || '')}" placeholder="For example: Armed Forces Pension" autofocus></label>
      <label class="f s3">Kind<select name="kind">${Object.entries(KIND).map(([k, l]) => `<option value="${k}" ${o.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f s3">Value now (£)<input name="value" inputmode="decimal" value="${o.value ? (Math.abs(o.value) / 100).toFixed(2) : ''}"><span class="faint small">For a pension, the transfer value or pot size on its latest statement, if it shows one.</span></label>
      <label class="f s3">As of<input type="date" name="asOf" value="${esc(o.asOf || new Date().toISOString().slice(0, 10))}"></label>
      <label class="f s3">Notes<input name="notes" maxlength="500" value="${esc(o.notes || '')}"></label><div class="err s3" id="othErr"></div></div>
      <div class="df">${o.id ? `<button type="button" class="btn danger" id="othDel">${icon('trash')}Delete</button><div style="flex:1"></div>` : ''}<button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    if ($('#othDel')) $('#othDel').onclick = async () => { await run(() => keep.budgetOtherDelete(o.id)); closeModal(); await refresh(); };
    $('#othForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const el = ev.target.elements, v = toPence(el.value.value);
      if (!Number.isFinite(v)) { $('#othErr').textContent = 'Enter the value, like 12500 or 12500.00'; return; }
      try { await keep.budgetOtherSave({ id: o.id, name: el.name.value, kind: el.kind.value, value: v, asOf: el.asOf.value, notes: el.notes.value }); closeModal(); await refresh(); toast('✓ Saved'); } catch (ex) { $('#othErr').textContent = ex.message; }
    };
  }
  function splitForm(t) {
    const b = bdata(), sign = t.amount < 0 ? -1 : 1;
    const rows = (t.splits && t.splits.length ? t.splits : [{ categoryId: t.categoryId, amount: t.amount }, { categoryId: '', amount: 0 }]).concat([{ categoryId: '', amount: 0 }]);
    const opts = (sel) => `<option value="">No category</option>${b.categories.map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
    openModal(`<form class="dialog" id="spForm"><div class="dh"><h2>Split across categories</h2></div><div class="db">
      <p class="s3" style="margin:0"><b>${esc(t.description)}</b> · ${ukDate(t.date)} · ${gbp(Math.abs(t.amount))}</p>
      <div class="s3"><table class="list"><thead><tr><th>Category</th><th>Amount (£)</th><th>Note</th></tr></thead><tbody>${rows.map((r, i) => `<tr><td><select data-sp="${i}" data-k="cat">${opts(r.categoryId)}</select></td><td><input data-sp="${i}" data-k="amt" inputmode="decimal" value="${r.amount ? (Math.abs(r.amount) / 100).toFixed(2) : ''}" style="width:110px"></td><td><input data-sp="${i}" data-k="note" maxlength="120" value="${esc(r.note || '')}"></td></tr>`).join('')}</tbody></table></div>
      <div class="s3 meta" id="spLeft"></div><div class="err s3" id="spErr"></div></div>
      <div class="df">${t.splits && t.splits.length ? `<button type="button" class="btn" id="spClear">Don't split</button><div style="flex:1"></div>` : ''}<button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    const f = $('#spForm');
    const read = () => rows.map((_, i) => ({ categoryId: f.querySelector(`[data-sp="${i}"][data-k=cat]`).value, amount: toPence(f.querySelector(`[data-sp="${i}"][data-k=amt]`).value || '0'), note: f.querySelector(`[data-sp="${i}"][data-k=note]`).value }));
    const left = () => { const l = read(); const sum = l.reduce((a, x) => a + (Number.isFinite(x.amount) ? x.amount : 0), 0), rem = Math.abs(t.amount) - sum; $('#spLeft').innerHTML = rem === 0 ? '✓ Adds up' : rem > 0 ? `${gbp(rem)} still to put in a category` : `${gbp(-rem)} too much`; };
    f.addEventListener('input', left); left();
    if ($('#spClear')) $('#spClear').onclick = async () => { await run(() => keep.budgetTxSplits(t.id, [])); closeModal(); await refresh(); };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const l = read().filter(x => x.amount);
      if (l.some(x => !Number.isFinite(x.amount))) { $('#spErr').textContent = 'Use amounts like 12.50'; return; }
      try { await keep.budgetTxSplits(t.id, l.map(x => ({ categoryId: x.categoryId, amount: sign * x.amount, note: x.note }))); closeModal(); await refresh(); toast('✓ Split saved'); } catch (ex) { $('#spErr').textContent = ex.message; }
    };
  }
  /** The run-short warning (or all-clear) from the forecast. */
  function forecastNote() {
    const f = bCalc().forecast, st = bdata().settings || {};
    if (!f) return '';
    const stale = f.stale > 7 ? ` Your latest statement ends ${ukDate(f.from)}: import a newer one for a truer picture.` : '';
    if (f.short) return `<div class="note" style="margin:0 0 12px;border-left:4px solid var(--bad);background:var(--bad-bg);color:var(--ink)">${icon('alert')} <b>You may run short.</b> Your balance could go below ${st.buffer ? gbp(st.buffer) : '£0'} on <b>${ukDate(f.short)}</b>, and lowest is about <b>${gbp(f.low, true)}</b> on ${ukDate(f.lowDate)}. <a href="#" data-action="bTab" data-t="calendar">See why</a>.${stale}</div>`;
    return `<div class="note" style="margin:0 0 12px">${icon('check')} Your bills are covered for the next six weeks: the lowest your balance should get is about <b>${gbp(f.low, true)}</b> on ${ukDate(f.lowDate)}. <a href="#" data-action="bTab" data-t="calendar">See the days</a>.${stale}</div>`;
  }
  function monthByMonth(months) {
    if (!months.length) return '';
    return `<div class="section-title">Month by month</div><div class="card" style="padding:0"><table class="list"><thead><tr><th>Month</th><th class="num">Money in</th><th class="num">Money out</th><th class="num">Saved</th><th class="num">Left over</th></tr></thead><tbody>
      ${months.map(x => { const v = bCalc().months[x]; return `<tr><td><a href="#" data-action="bGoMonth" data-m="${x}">${esc(monthName(x))}</a>${x === nowKey() ? ' <span class="faint small">so far</span>' : ''}</td><td class="num">${gbp(v.income)}</td><td class="num">${gbp(v.spend)}</td><td class="num">${gbp(v.saved || 0)}</td><td class="num" style="color:${v.left < 0 ? 'var(--bad)' : 'inherit'}">${gbp(v.left, true)}</td></tr>`; }).join('')}</tbody></table></div>`;
  }
  function flexPlanHtml(s, goalPut) {
    const F = bCalc().flex || { income: 0, fixed: 0, nonMonthly: 0, goals: 0, flexible: 0, left: 0 }, b = bdata(), m = state.bm;
    const fixedPaid = b.transactions.filter(t => t.billId && inP(t.date, m) && t.amount < 0).reduce((x, t) => x - t.amount, 0);
    const goalsPut = b.goals.filter(g => !g.done).reduce((t, g) => t + goalPut(g.id), 0);
    const row = (name, plan, actual, note) => `<tr><td>${name}${note ? ` <span class="faint small">${note}</span>` : ''}</td><td class="num">${gbp(plan)}</td><td class="num">${actual == null ? '' : gbp(actual)}</td></tr>`;
    return `<div class="tiles bstats"><div class="card tile"><div class="lbl">Regular income</div><div class="num">${gbp(F.income)}</div><div class="faint small">A month, on average</div></div>
        <div class="card tile"><div class="lbl">Bills</div><div class="num">${gbp(F.fixed + F.nonMonthly)}</div><div class="faint small">Monthly, plus yearly ones put aside</div></div>
        <div class="card tile"><div class="lbl">Everyday spending</div><div class="num">${gbp(F.flexible)}</div><div class="faint small">One amount for everything else</div></div>
        <div class="card tile"><div class="lbl">${F.left < 0 ? 'Planned more than comes in' : 'Not planned yet'}</div><div class="num" style="color:${F.left < 0 ? 'var(--bad)' : 'inherit'}">${gbp(Math.abs(F.left))}</div><div class="faint small">After savings goals (${gbp(F.goals)})</div></div></div>
      <div class="card" style="padding:0;margin-top:12px"><table class="list"><thead><tr><th>${esc(monthName(m))}</th><th class="num">Plan</th><th class="num">Actual</th></tr></thead><tbody>
        ${row('<b>Money in</b>', F.income, s.income)}${row('Monthly bills', F.fixed, fixedPaid, 'regular payments matched on your statements')}${row('Yearly and occasional bills', F.nonMonthly, null, 'put aside each month')}
        ${row('Savings goals', F.goals, goalsPut)}${row('Everyday spending', F.flexible, s.flex || 0, 'everything else')}</tbody></table></div>
      <p class="faint small">You're using one amount for everyday spending (More → Budget settings). Category limits still show on This month if you've set any, but the plan uses the one amount.</p>`;
  }
  function budgetPlan() {
    const b = bdata(), P = bCalc().plan, s = bSummary(state.bm), m = state.bm;
    const billPaid = (id) => b.transactions.filter(t => t.billId === id && inP(t.date, m)).reduce((x, t) => x - t.amount, 0);
    const goalPut = (id) => { const g = b.goals.find(x => x.id === id) || { money: [] }; return g.money.filter(x => !x.start && inP(x.date, m)).reduce((t, x) => t + x.amount, 0) + b.transactions.filter(t => t.goalId === id && inP(t.date, m)).reduce((x, t) => x - t.amount, 0); };
    const act = (l) => l.categoryId ? (s.by[l.categoryId] || 0) : billPaid(l.billId);
    const cell = (planned, actual, spendLike) => { const over = spendLike ? actual > planned : actual < planned; return `<td class="num">${gbp(planned)}</td><td class="num">${gbp(actual)}</td><td class="num">${planned || actual ? `<span style="color:${over ? (spendLike ? 'var(--bad)' : 'var(--warn)') : 'inherit'}">${spendLike ? (over ? gbp(actual - planned) + ' over' : gbp(planned - actual) + ' left') : (over ? gbp(planned - actual) + ' to go' : 'done')}</span>` : ''}</td>`; };
    const actualSpend = P.lines.reduce((t, l) => t + act(l), 0), actualGoals = P.goals.reduce((t, g) => t + goalPut(g.id), 0);
    if (!P.income && !P.lines.length && !P.goals.length) return `<div class="card" style="max-width:720px"><h2>Make a plan</h2><p class="muted">The plan is built from what you've told OpenSafe: your regular <b>income</b> and <b>bills</b> (under Bills &amp; income), the <b>monthly limits</b> on your categories (More → Categories and monthly limits), and what your <b>savings goals</b> need each month. Add some of those and it appears here, with what's left to plan.</p></div>`;
    const months = Object.keys(bCalc().months).sort().filter(x => x <= nowKey()).slice(-6).reverse();
    if ((b.settings || {}).style === 'flex') return flexPlanHtml(s, goalPut) + sinkingHtml() + budgetCharts() + monthByMonth(months);
    return `<div class="tiles bstats"><div class="card tile"><div class="lbl">Regular income</div><div class="num">${gbp(P.income)}</div><div class="faint small">A month, on average</div></div>
        <div class="card tile"><div class="lbl">Planned spending</div><div class="num">${gbp(P.spend)}</div><div class="faint small">Bills and category limits</div></div>
        <div class="card tile"><div class="lbl">For savings goals</div><div class="num">${gbp(P.toGoals)}</div><div class="faint small">What they need each month</div></div>
        <div class="card tile"><div class="lbl">${P.left < 0 ? 'Planned more than comes in' : 'Not planned yet'}</div><div class="num" style="color:${P.left < 0 ? 'var(--bad)' : 'inherit'}">${gbp(Math.abs(P.left))}</div><div class="faint small">${P.left < 0 ? 'Lower a limit or a goal, or push a goal\'s date back' : 'Free to save or spend'}</div></div></div>
      <div class="card" style="padding:0;margin-top:12px"><table class="list"><thead><tr><th>${esc(monthName(m))}</th><th class="num">Plan</th><th class="num">Actual</th><th class="num"></th></tr></thead><tbody>
        <tr><td><b>Money in</b></td>${cell(P.income, s.income, false)}</tr>
        ${P.lines.map(l => `<tr><td>${l.categoryId ? `<a href="#" data-action="bCatTx" data-cat="${esc(l.categoryId)}">${esc(l.name)}</a>` : esc(l.name)}${l.bills && l.limit && l.bills > l.limit ? ' <span class="faint small">(its bills come to more than its limit)</span>' : l.bills && !l.limit ? ' <span class="faint small">bills</span>' : ''}</td>${cell(l.amount, act(l), true)}</tr>`).join('')}
        ${P.goals.map(g => `<tr><td>${icon('pound')} ${esc(g.name)} <span class="faint small">goal</span></td>${cell(g.amount, goalPut(g.id), false)}</tr>`).join('')}
      </tbody><tfoot><tr><td><b>Planned out</b></td><td class="num"><b>${gbp(P.spend + P.toGoals)}</b></td><td class="num"><b>${gbp(actualSpend + actualGoals)}</b></td><td></td></tr></tfoot></table></div>
      ${sinkingHtml()}
      <p class="faint small">Weekly and yearly amounts are turned into a monthly average (a weekly £100 is about £433 a month). Each category's plan is its limit, or the bills filed in it if those come to more. Actual spending in categories without a plan isn't in this table: see This month.</p>
      ${budgetCharts()}
      ${months.length ? `<div class="section-title">Month by month</div><div class="card" style="padding:0"><table class="list"><thead><tr><th>Month</th><th class="num">Money in</th><th class="num">Money out</th><th class="num">Saved</th><th class="num">Left over</th></tr></thead><tbody>
        ${months.map(x => { const v = bCalc().months[x]; return `<tr><td><a href="#" data-action="bGoMonth" data-m="${x}">${esc(monthName(x))}</a>${x === nowKey() ? ' <span class="faint small">so far</span>' : ''}</td><td class="num">${gbp(v.income)}</td><td class="num">${gbp(v.spend)}</td><td class="num">${gbp(v.saved || 0)}</td><td class="num" style="color:${v.left < 0 ? 'var(--bad)' : 'inherit'}">${gbp(v.left, true)}</td></tr>`; }).join('')}</tbody></table></div>
      <p class="faint small">Saved is money going out to the Savings category on your statements. Money you add to a goal by hand isn't counted here, so nothing is counted twice.</p>` : ''}`;
  }
  function budgetGoals() {
    const b = bdata(), G = bCalc().goals;
    const STATE = { done: ['good', 'Reached'], ontrack: ['good', 'On track'], behind: ['warn', 'Behind'], late: ['bad', 'Date passed'], open: ['', 'No date set'], new: ['acc', 'Just started'] };
    const list = (b.goals || []).slice().sort((x, y) => (x.done - y.done) || (x.by || '9').localeCompare(y.by || '9'));
    return `<div style="display:flex;align-items:center;gap:8px;margin-bottom:12px"><span class="muted" style="flex:1">Put money towards a goal by hand, or tick transactions and choose <b>Put towards a goal…</b>. With <b>words to look for</b>, transfers that match are added when you import.</span><button class="btn primary" data-action="bGoalNew">${icon('plus')}Add a goal</button></div>
      ${!list.length ? `<div class="card empty">No savings goals yet.</div>` : `<div class="tiles">${list.map(g => { const st = G[g.id] || { saved: 0, pct: 0, need: 0, avg3: 0, state: 'open', left: g.target, monthsLeft: 0 }; const [cls, lbl] = STATE[st.state] || ['', ''];
        return `<div class="card tile goal" data-goal="${esc(g.id)}" style="${g.done ? 'opacity:.7' : ''}"><div style="display:flex;gap:8px;align-items:center"><h2 style="margin:0;flex:1">${esc(g.name)}</h2>${g.done ? '<span class="pill">Finished</span>' : `<span class="pill ${cls}">${lbl}</span>`}</div>
          <div style="margin:10px 0 4px"><span class="num" style="font-size:22px;font-weight:650">${gbp(st.saved)}</span> <span class="muted">of ${gbp(g.target)}</span></div>
          <div class="bmeter"><span style="width:${st.pct}%" class="${st.state === 'done' ? '' : ''}"></span></div>
          <div class="meta" style="margin-top:8px">${st.state === 'done' ? 'Target reached.' : g.by ? `${gbp(st.left)} to go by ${ukDate(g.by)}: about <b>${gbp(st.need)} a month</b> for ${st.monthsLeft} month${st.monthsLeft === 1 ? '' : 's'}.` : `${gbp(st.left)} to go. Set a date to see how much a month that needs.`}</div>
          ${st.state !== 'done' && g.by && st.avgMonths ? `<div class="meta faint">Last ${st.avgMonths === 1 ? 'month' : st.avgMonths + ' months'}: ${gbp(st.avg3)}${st.avgMonths === 1 ? '' : ' a month on average'}.</div>` : ''}
          <div class="acts" style="margin-top:10px"><button class="btn small" data-action="bGoalMoney" data-id="${esc(g.id)}">${icon('plus')}Add money…</button><button class="btn small" data-action="bGoalEdit" data-id="${esc(g.id)}">${icon('edit')}Edit</button></div></div>`; }).join('')}</div>`}`;
  }
  function goalForm(g) {
    g = g || {};
    openModal(`<form class="dialog" id="goalForm"><div class="dh"><h2>${g.id ? esc(g.name) : 'Add a savings goal'}</h2></div><div class="db">
      <label class="f s3">What it's for<input name="name" maxlength="80" value="${esc(g.name || '')}" placeholder="For example: Boat deposit" autofocus></label>
      <label class="f">Target (£)<input name="target" inputmode="decimal" value="${g.target ? (g.target / 100).toFixed(2) : ''}"></label>
      <label class="f">By<input type="date" name="by" value="${esc(g.by || '')}"><span class="faint small">Optional. With a date, OpenSafe works out how much a month it needs.</span></label>
      ${g.id ? '' : `<label class="f">Saved already (£)<input name="start" inputmode="decimal" placeholder="0.00"></label>`}
      <label class="f">Words to look for on statements<input name="match" maxlength="60" value="${esc(g.match || '')}" placeholder="For example: TO SAVINGS SPACE"><span class="faint small">Money going out with these words counts towards the goal.</span></label>
      <label class="f s3">Notes<textarea name="notes" rows="2" maxlength="1000">${esc(g.notes || '')}</textarea></label>
      ${g.id ? `<label class="switch s3"><input type="checkbox" name="done" ${g.done ? 'checked' : ''}> Finished with this goal (it stays, but leaves the plan)</label>` : ''}
      ${g.id ? goalEntriesHtml(g) : ''}
      <div class="err s3" id="goalErr"></div></div>
      <div class="df">${g.id ? `<button type="button" class="btn danger" id="goalDel">${icon('trash')}Delete</button><div style="flex:1"></div>` : ''}<button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    const f = $('#goalForm');
    if ($('#goalDel')) $('#goalDel').onclick = async () => { await run(() => keep.budgetGoalDelete(g.id)); closeModal(); await refresh(); };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const el = f.elements, target = toPence(el.target.value), start = el.start ? toPence(el.start.value || '0') : 0;
      if (!Number.isFinite(target) || target <= 0) { $('#goalErr').textContent = 'Enter the target, like 5000 or 5000.00'; return; }
      if (!Number.isFinite(start)) { $('#goalErr').textContent = 'Saved already isn\'t a number.'; return; }
      try { await keep.budgetGoalSave({ id: g.id, name: el.name.value, target, by: el.by.value, start, match: el.match.value, notes: el.notes.value, done: el.done ? el.done.checked : false }); closeModal(); await refresh(); toast('✓ Saved'); }
      catch (ex) { $('#goalErr').textContent = ex.message; }
    };
  }
  function goalEntriesHtml(g) {
    const tx = bdata().transactions.filter(t => t.goalId === g.id).map(t => ({ date: t.date, amount: -t.amount, note: t.description, tx: true }));
    const all = (g.money || []).map(m => Object.assign({ mid: m.id }, m)).concat(tx).sort((x, y) => y.date.localeCompare(x.date));
    if (!all.length) return '';
    return `<div class="s3"><div class="section-title" style="margin:4px 0">Money in this goal</div><div style="max-height:200px;overflow:auto"><table class="list small"><tbody>${all.map(m => `<tr><td class="meta nowrap">${ukDate(m.date)}</td><td>${esc(m.note || '')}${m.tx ? ' <span class="faint">(from a statement)</span>' : ''}</td><td class="num nowrap">${gbp(m.amount, true)}</td><td>${m.mid ? `<button type="button" class="btn small" data-action="bGoalMoneyDel" data-id="${esc(g.id)}" data-mid="${esc(m.mid)}" title="Remove">${icon('trash')}</button>` : ''}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  function goalMoneyForm(g) {
    openModal(`<form class="dialog narrow" id="gmForm"><div class="dh"><h2>${esc(g.name)}</h2></div><div class="db">
      <label class="f s3">Amount (£)<input name="amount" inputmode="decimal" autofocus><span class="faint small">Put a minus in front for money taken out.</span></label>
      <label class="f s3">Date<input type="date" name="date" value="${new Date().toISOString().slice(0, 10)}"></label>
      <label class="f s3">Note<input name="note" maxlength="200" placeholder="Optional"></label><div class="err s3" id="gmErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Add</button></div></form>`);
    $('#gmForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const el = ev.target.elements, raw = el.amount.value.trim(), neg = /^[-−]/.test(raw), p = toPence(raw.replace(/^[-−]/, ''));
      if (!Number.isFinite(p) || !p) { $('#gmErr').textContent = 'Enter an amount, like 50 or -20'; return; }
      try { await keep.budgetGoalMoney(g.id, { amount: neg ? -p : p, date: el.date.value, note: el.note.value }); closeModal(); await refresh(); toast('✓ Added'); } catch (ex) { $('#gmErr').textContent = ex.message; }
    };
  }
  function goalPickForm(ids) {
    const goals = bdata().goals.filter(g => !g.done);
    openModal(`<form class="dialog narrow" id="gpForm"><div class="dh"><h2>Put towards a goal</h2></div><div class="db">
      <label class="f s3">${ids.length} transaction${ids.length === 1 ? '' : 's'} towards<select name="g">${goals.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('')}<option value="">No goal (take them off)</option></select></label>
      <p class="s3 faint small" style="margin:0">Money going out counts as saved towards the goal. Any without a category go in Savings.</p></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">OK</button></div></form>`);
    $('#gpForm').onsubmit = async (ev) => { ev.preventDefault(); const gid = ev.target.elements.g.value; closeModal(); await run(() => keep.budgetTxGoal(ids, gid), gid ? '✓ Put towards the goal' : 'Taken off the goal'); state.bPick = new Set(); await refresh(); };
  }
  function budgetTxList() {
    const b = bdata(), q = (state.bq || '').toLowerCase(), c = state.bchip === 'none' ? 'none' : (state.bc || ''), chip = state.bchip || '';
    const wk = new Date(Date.parse((bCalc().today || new Date().toISOString().slice(0, 10))) - 6 * 864e5).toISOString().slice(0, 10);
    const kind = Object.fromEntries(b.categories.map(x => [x.id, x.kind]));
    const acct = state.bacct || '';
    const chipOk = (t) => (!acct || (t.account || 'Account') === acct) &&  (chip === 'bills' ? !!t.billId : chip === 'in' ? t.amount > 0 && !['transfer', 'savings'].includes(kind[t.categoryId]) : chip === 'out' ? t.amount < 0 && !['transfer', 'savings'].includes(kind[t.categoryId]) : chip === 'week' ? t.date >= wk : true);
    const f = txFilters(), dated = !!(f.from || f.to);
    const fOk = (t) => (!f.from || t.date >= f.from) && (!f.to || t.date <= f.to) && (f.min === '' || Math.abs(t.amount) >= f.min * 100) && (f.max === '' || Math.abs(t.amount) <= f.max * 100) && (!f.type || (t.type || '') === f.type) && (!f.note || !!t.note);
    const list = b.transactions.map((t, i) => [t, i]).filter(([t]) => (acct || dated || chip === 'week' || chip === 'none' || state.bAll || inP(t.date, state.bm)) && chipOk(t) && fOk(t) && (!q || (t.description + ' ' + (t.note || '')).toLowerCase().includes(q))
      && (!c || (c === 'none' ? !t.categoryId : t.categoryId === c || (t.splits || []).some(x => x.categoryId === c))));
    const by = txSortKey(), catName = (t) => t.splits && t.splits.length ? 'Split' : ((bcat(t.categoryId) || {}).name || '');
    const abc = (x, y) => String(x || '').localeCompare(String(y || ''), 'en-GB', { sensitivity: 'base', numeric: true });
    const newest = (a, z) => z[0].date.localeCompare(a[0].date) || z[1] - a[1];
    const cmp = {
      new: newest,
      old: (a, z) => a[0].date.localeCompare(z[0].date) || a[1] - z[1],
      az: (a, z) => abc(a[0].description, z[0].description) || newest(a, z),
      za: (a, z) => abc(z[0].description, a[0].description) || newest(a, z),
      out: (a, z) => a[0].amount - z[0].amount || newest(a, z),
      in: (a, z) => z[0].amount - a[0].amount || newest(a, z),
      big: (a, z) => Math.abs(z[0].amount) - Math.abs(a[0].amount) || newest(a, z),
      small: (a, z) => Math.abs(a[0].amount) - Math.abs(z[0].amount) || newest(a, z),
      cat: (a, z) => (!catName(a[0]) - !catName(z[0])) || abc(catName(a[0]), catName(z[0])) || newest(a, z),
      catz: (a, z) => (!catName(a[0]) - !catName(z[0])) || abc(catName(z[0]), catName(a[0])) || newest(a, z),
      acct: (a, z) => abc(a[0].account, z[0].account) || newest(a, z),
    }[by] || newest;
    return list.sort(cmp).map(x => x[0]);
  }
  // ---------- getting ready for a phone call ----------
  async function callPrepDialog(o) {
    if (!(await aiReady())) return;
    const lib = state.snap.data.library || [], caseName = o.caseName || '';
    let who = o.who || '';
    if (!who && caseName) { const n = new Map(); for (const e of lib) if ((e.caseName || '') === caseName && e.from && !e.sent) n.set(e.from, (n.get(e.from) || 0) + 1); who = ([...n].sort((a, b) => b[1] - a[1])[0] || [''])[0]; }
    const names = [...new Set((state.snap.data.contacts || []).map(c => c.name).concat(lib.filter(e => e.from && !e.sent && (!caseName || e.caseName === caseName)).map(e => e.from)))].sort();
    openModal(`<form class="dialog" id="cpForm"><div class="dh"><h2>${icon('phone')}Get ready for a phone call</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">The secretary reads ${caseName ? `the case <b>${esc(caseName)}</b>` : 'their letters'} and your earlier calls, and makes a sheet: your references, what was said last time, questions to ask and what to have to hand.</p>
      <label class="f s3">Who are you phoning?<input name="who" list="cpWho" value="${esc(who)}" maxlength="120" required><datalist id="cpWho">${names.map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>
      <label class="f s3">What do you want from the call? (optional)<textarea name="aim" rows="2" maxlength="1000" placeholder="e.g. find out why my pension hasn't been used yet, and when they'll decide"></textarea></label>
      <div class="err s3" id="cpErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('users')}Get it ready</button></div></form>`);
    $('#cpForm').onsubmit = async (ev) => {
      ev.preventDefault(); const el = ev.target.elements, ask = { caseName, who: el.who.value.trim(), aim: el.aim.value.trim() };
      $('#cpForm .db').insertAdjacentHTML('beforeend', '<p class="s3 muted shimmer" id="cpWait">The secretary is reading… (up to a minute or two)</p>'); ev.target.querySelector('button[type=submit]').disabled = true;
      let r; try { r = await keep.callPrep(ask); } catch (e) { if ($('#cpErr')) { $('#cpErr').textContent = e.message; $('#cpWait') && $('#cpWait').remove(); ev.target.querySelector('button[type=submit]').disabled = false; } return; }
      state.callSheet = Object.assign(r, { aim: ask.aim }); callSheetShow();
    };
  }
  function callSheetText(r) {
    const L = (l) => l.map(x => `- ${x.text}`).join('\n');
    return [`Call to ${r.who}${r.caseName ? ` (${r.caseName})` : ''}`, r.phone && `Number: ${r.phone}`, r.purpose && `What I want: ${r.purpose}`, r.opening && `To start: ${r.opening}`,
      r.references.length && `My references:\n${r.references.map(x => `- ${x.label}: ${x.value}`).join('\n')}`, r.lastTime.length && `Last time:\n${L(r.lastTime)}`,
      r.ask.length && `Questions:\n${r.ask.map(x => `- ${x.text}\n  Answer: `).join('\n')}`, r.haveReady.length && `Have to hand:\n${L(r.haveReady)}`,
      'Who I spoke to:', 'What they said or agreed:', 'What happens next, and by when:'].filter(Boolean).join('\n\n');
  }
  function callSheetShow() {
    const r = state.callSheet; if (!r) return;
    const src = (f) => { const u = f && r.sources.find(x => x.n === f); return u ? ` <a href="#" class="srcn" data-action="cpOpen" data-lib="${esc(u.id)}" title="${esc(u.title)}${u.date ? ' · ' + esc(ukDate(u.date)) : ''}">[${f}]</a>` : ''; };
    const sec = (title, ic, l) => l.length ? `<h3>${icon(ic)}${title}</h3><ul>${l.map(x => `<li>${esc(x.text)}${src(x.from)}</li>`).join('')}</ul>` : '';
    openModal(`<div class="dialog wide" id="cpSheet"><div class="dh"><h2>${icon('phone')}Call to ${esc(r.who)}</h2></div><div class="db callsheet">
      <div class="s3">${r.phone ? `<p class="cpphone">${icon('phone')}<b>${esc(r.phone)}</b></p>` : ''}${r.purpose ? `<p><b>What you want:</b> ${esc(r.purpose)}</p>` : ''}${r.opening ? `<p class="cpopen"><b>To start:</b> "${esc(r.opening)}"</p>` : ''}
      ${r.references.length ? `<h3>${icon('tag')}Your references</h3><table class="list small"><tbody>${r.references.map(x => `<tr><td>${esc(x.label)}</td><td><b class="mono">${esc(x.value)}</b>${src(x.from)}</td></tr>`).join('')}</tbody></table>` : ''}
      ${sec('Last time', 'back', r.lastTime)}${sec('Ask', 'help', r.ask)}${sec('Have to hand', 'clip', r.haveReady)}
      <p class="faint small">Made by the secretary (${esc(r.model)}) from ${r.sources.length} letter${r.sources.length === 1 ? '' : 's'} and call${r.sources.length === 1 ? '' : 's'}. The [numbers] open where each point came from; check them, it can get things wrong.</p></div></div>
      <div class="df"><button type="button" class="btn" data-action="cpCopy">${icon('copy')}Copy</button><button type="button" class="btn" data-action="close">Close</button><button type="button" class="btn primary" data-action="cpLog">${icon('phone')}Start the call note</button></div></div>`);
  }
  // ---------- the secretary suggests categories for payments with none ----------
  keep.onBudgetAiCatsProgress((x) => { if (x.job !== state.aiCatsJob) return; const f = $('#acFill'), t = $('#acText'); if (f) f.style.width = (x.total ? Math.round(100 * x.done / x.total) : 0) + '%'; if (t) t.textContent = `${x.done} of ${x.total} payees read`; });
  async function aiCatsDialog() {
    const job = 'cats-' + Date.now(); state.aiCatsJob = job;
    openModal(`<div class="dialog wide" id="acDlg"><div class="dh"><h2>${icon('users')}Suggest categories</h2></div><div class="db" id="acBody">
      <p class="s3 muted" style="margin:0">The secretary on this PC is reading the payments with no category, one payee at a time. This can take a minute or two.</p>
      <div class="s3"><div class="aibar"><span id="acFill" style="width:0%"></span></div><span class="faint small" id="acText">Starting…</span></div></div>
      <div class="df"><button type="button" class="btn ghost" data-action="acStop">Stop</button></div></div>`);
    let r; try { r = await keep.budgetAiCats(job); } catch (e) { if (state.aiCatsJob === job && $('#acBody')) $('#acBody').innerHTML = `<p class="err s3">${esc(e.message)}</p>`; return; }
    if (state.aiCatsJob !== job || !$('#acDlg')) return;
    state.aiCats = r.groups;
    const cats = bdata().categories, opts = (sel) => `<option value="">Choose…</option>${cats.map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
    const sure = r.groups.filter(g => g.categoryId).length;
    $('#acDlg').outerHTML = `<form class="dialog wide" id="acDlg"><div class="dh"><h2>${icon('users')}Suggested categories</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">${sure} of ${r.groups.length} payee${r.groups.length === 1 ? '' : 's'} have a suggestion; the rest it couldn't tell, so choose one or leave them. Untick anything that's wrong, or change the category. <b>Next time</b> makes a rule so new payments from that payee go in the same category. Nothing changes until you press the button.${r.left ? ` ${r.left} more payees weren't read this time: run it again after.` : ''}</p>
      <div class="s3 aclist">${r.groups.map((g, i) => `<div class="acrow"><input type="checkbox" name="pick" value="${i}" ${g.categoryId ? 'checked' : ''} aria-label="Use this">
          <div class="acdesc"><b>${esc(g.desc)}</b><div class="meta">${g.count > 1 ? `${g.count} payments, ` : ''}${esc(g.dates.split(' to ').map(d => ukDate(d)).join(' to '))}${g.type ? ' · ' + esc(g.type) : ''}${g.why ? ` · <i>${esc(g.why)}</i>` : ''}</div></div>
          <span class="num nowrap" style="color:${g.amount > 0 ? 'var(--good)' : 'inherit'}">${gbp(g.amount, true)}</span>
          <select name="cat${i}" class="small">${opts(g.categoryId)}</select>
          ${g.rule ? `<label class="chk small" title="New payments containing &quot;${esc(g.rule)}&quot; go in this category"><input type="checkbox" name="rule${i}" checked> Next time ("${esc(g.rule)}")</label>` : '<span></span>'}</div>`).join('')}</div>
      <p class="s3 faint small" style="margin:0">Suggested by the secretary (${esc(r.model)}) from the descriptions only: it can be wrong.</p><div class="err s3" id="acErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('check')}Put the ticked ones in their categories</button></div></form>`;
    const f = $('#acDlg');
    f.addEventListener('change', (ev) => { const m = /^cat(\d+)$/.exec(ev.target.name || ''); if (m && ev.target.value) { const pk = f.querySelector(`input[name=pick][value="${m[1]}"]`); if (pk) pk.checked = true; } });
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const picks = [...f.querySelectorAll('input[name=pick]:checked')].map(x => +x.value).filter(i => f.elements['cat' + i].value);
      if (!picks.length) { $('#acErr').textContent = 'Tick at least one with a category chosen.'; return; }
      let n = 0;
      try { for (const i of picks) { const g = state.aiCats[i], rule = f.elements['rule' + i] && f.elements['rule' + i].checked ? g.rule : ''; n += await keep.budgetTxCategory(g.ids, f.elements['cat' + i].value, rule) || 0; } }
      catch (e) { $('#acErr').textContent = e.message; return; }
      closeModal(); await refresh(); toast(`✓ ${n} payment${n === 1 ? '' : 's'} put in a category`);
    };
  }
  // ---------- Transactions: sort and filter (remembered) ----------
  const TX_SORTS = [['new', 'Date: newest first'], ['old', 'Date: oldest first'], ['az', 'Description: A to Z'], ['za', 'Description: Z to A'], ['out', 'Biggest money out first'], ['in', 'Biggest money in first'], ['big', 'Amount: largest first'], ['small', 'Amount: smallest first'], ['cat', 'Category: A to Z'], ['catz', 'Category: Z to A'], ['acct', 'Account']];
  /** The sort chosen, or newest first (oldest first when showing one account, so it reads like the statement). */
  const txSortKey = () => lsGet('txSort', '') || (state.bacct ? 'old' : 'new');
  function txFilters() { const f = state.txf || (state.txf = lsGet('txFilters', {}) || {}); return { from: f.from || '', to: f.to || '', min: f.min === undefined || f.min === null || f.min === '' ? '' : +f.min, max: f.max === undefined || f.max === null || f.max === '' ? '' : +f.max, type: f.type || '', note: !!f.note }; }
  const txFilterCount = () => { const f = txFilters(); return [f.from || f.to, f.min !== '', f.max !== '', f.type, f.note].filter(Boolean).length; };
  function setTxFilters(patch) { const f = Object.assign({}, state.txf || {}, patch); for (const k of Object.keys(f)) if (f[k] === '' || f[k] === false || f[k] === null) delete f[k]; state.txf = f; lsSet('txFilters', f); }
  /** A column heading that sorts by it (click again to turn it round). */
  function txTh(label, a, z, cls = '') {
    const by = txSortKey(), on = by === a || by === z, next = by === a ? z : a;
    return `<th class="${cls}"><button type="button" class="thsort${on ? ' on' : ''}" data-action="txSort" data-by="${next}" title="Sort by ${label.toLowerCase()} (click again to turn it round)">${label}${on ? `<span class="sortarr" title="${esc((TX_SORTS.find(x => x[0] === by) || ['', ''])[1])}">${['old', 'az', 'cat', 'out', 'small'].includes(by) ? '▲' : '▼'}</span>` : ''}</button></th>`;
  }
  function txFilterPanel(b) {
    const f = txFilters(), types = [...new Set(b.transactions.map(t => t.type).filter(Boolean))].sort();
    return `<div class="card txfilters" id="txFilters"><div class="txfgrid">
      <label class="f">From<input type="date" id="txfFrom" value="${esc(f.from)}"></label>
      <label class="f">To<input type="date" id="txfTo" value="${esc(f.to)}"></label>
      <label class="f">At least £<input id="txfMin" inputmode="decimal" placeholder="any" value="${f.min === '' ? '' : esc(String(f.min))}"></label>
      <label class="f">At most £<input id="txfMax" inputmode="decimal" placeholder="any" value="${f.max === '' ? '' : esc(String(f.max))}"></label>
      ${types.length ? `<label class="f">Type<select id="txfType"><option value="">Any</option>${types.map(x => `<option ${x === f.type ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>` : ''}
      <label class="switch" style="align-self:end"><input type="checkbox" id="txfNote" ${f.note ? 'checked' : ''}> Has a note</label></div>
      <p class="faint small" style="margin:6px 0 0">Amounts are either way (in or out). A From or To date looks through every month. ${txFilterCount() ? '<button type="button" class="linkbtn" data-action="txfClear">Clear these filters</button>' : ''}</p></div>`;
  }
  // ---------- which bank and account each transaction came from, each account with its own colour ----------
  const ACCT_COLOURS = ['#2f80c8', '#d9822b', '#3a9d5d', '#8a5cc7', '#c94f6d', '#1f9aa3', '#b08a1e', '#5b6b7c', '#d4572f', '#6b8e23'];
  if (!state.bankNames) { state.bankNames = {}; keep.budgetBanks().then(l => { for (const x of l || []) state.bankNames[x.id] = x.name; if (state.view === 'budget') render(); }).catch(() => {}); }
  /** { key (as the account filter uses it), name, bank, colour } for a transaction. */
  function txAccount(t, imps) {
    const i = imps.get(t.importId) || {}, bank = i.bank && i.bank !== 'other' ? (state.bankNames[i.bank] || i.bank) : '';
    const key = t.account || 'Account', name = t.account || bank || 'Account';
    return { key, name, bank, colour: acctColour(key) };
  }
  function acctColour(key) {
    const m = lsGet('acctColours', {});
    if (m[key] === undefined) { const used = Object.values(m); let i = 0; while (used.includes(i) && i < ACCT_COLOURS.length - 1) i++; m[key] = used.includes(i) ? Object.keys(m).length % ACCT_COLOURS.length : i; lsSet('acctColours', m); }
    return ACCT_COLOURS[m[key] % ACCT_COLOURS.length];
  }
  function acctLegendHtml(b, imps) {
    const accts = new Map();
    for (const t of b.transactions) { const a = txAccount(t, imps); if (!accts.has(a.key)) accts.set(a.key, Object.assign({ n: 0 }, a)); accts.get(a.key).n++; }
    if (!accts.size) return '';
    return `<div class="acctlegend">${[...accts.values()].map(a => `<span class="acctchip${state.bacct === a.key ? ' on' : ''}" style="--acc:${a.colour}">
        <button type="button" class="accsw" data-action="acctColour" data-acct="${esc(a.key)}" title="Change the colour" aria-label="Change the colour of ${esc(a.name)}"></button>
        <button type="button" class="accname" data-action="bAcctTx" data-acct="${state.bacct === a.key ? '' : esc(a.key)}" title="${state.bacct === a.key ? 'Show every account' : 'Show only this account'}"><b>${esc(a.name)}</b>${a.bank && !a.name.toLowerCase().includes(a.bank.toLowerCase()) ? ` <span class="faint">${esc(a.bank)}</span>` : ''} <span class="faint">${a.n.toLocaleString('en-GB')}</span></button></span>`).join('')}</div>`;
  }
  function budgetTx() {
    const b = bdata(), list = budgetTxList(), pick = state.bPick || (state.bPick = new Set());
    const imps = new Map((b.imports || []).map(i => [i.id, i]));
    for (const id of [...pick]) if (!list.some(t => t.id === id)) pick.delete(id);
    const opts = (sel) => `<option value="">No category</option>${b.categories.map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
    const tot = list.reduce((x, t) => x + t.amount, 0);
    const chips = [['', 'All'], ['none', 'Needs a category'], ['week', 'Last 7 days'], ['bills', 'Bills'], ['in', 'Money in'], ['out', 'Money out']];
    return `<div class="chips txchips">${chips.map(([v, l]) => `<button class="chip ${(state.bchip || '') === v ? 'on' : ''}" data-action="bChip" data-v="${v}">${l}${v === 'none' ? (n => n ? ` (${n})` : '')(b.transactions.filter(t => !t.categoryId && !(t.splits || []).length).length) : ''}</button>`).join('')}</div>
      ${acctLegendHtml(b, imps)}
      ${(n => n ? `<div class="aicatbar">${((state.snap.data.settings || {}).ai || {}).on ? `<button class="btn small" data-action="bAiCats">${icon('users')}Secretary: suggest categories for the ${n} with none</button>` : (state.bchip === 'none' ? `<span class="faint small">The secretary can suggest a category for each of these. <a href="#" data-action="aiSetup">Set it up</a></span>` : '')}</div>` : '')(b.transactions.filter(t => !t.categoryId && !(t.splits || []).length).length)}
      ${state.bacct ? `<div class="note" style="margin-bottom:8px">Showing only <b>${esc(state.bacct)}</b>, all months, ${esc((TX_SORTS.find(x => x[0] === txSortKey()) || ['', ''])[1].toLowerCase())}. <button class="btn small" data-action="bAcctTx" data-acct="">Show every account</button></div>` : ''}
      <div class="toolbar" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><input type="search" id="bq" placeholder="Search descriptions" value="${esc(state.bq || '')}" style="flex:1;min-width:200px">
        <select id="bc"><option value="">All categories</option><option value="none" ${state.bc === 'none' ? 'selected' : ''}>No category</option>${b.categories.map(c => `<option value="${esc(c.id)}" ${state.bc === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
        <select id="txSortSel" title="Sort by" aria-label="Sort by">${TX_SORTS.map(([k, l]) => `<option value="${k}" ${txSortKey() === k ? 'selected' : ''}>Sort: ${esc(l)}</option>`).join('')}</select>
        <button type="button" class="btn${txFilterCount() ? ' on' : ''}" data-action="txfToggle" aria-expanded="${state.txfOpen ? 'true' : 'false'}">${icon('list')}Filters${txFilterCount() ? ` <b class="badge">${txFilterCount()}</b>` : ''}</button>
        <label class="switch"><input type="checkbox" id="bAll" ${state.bAll ? 'checked' : ''}> All months</label></div>
      ${state.txfOpen ? txFilterPanel(b) : txFilterCount() ? `<div class="faint small" style="margin:-4px 0 8px">${txFilterCount()} filter${txFilterCount() === 1 ? '' : 's'} on. <button type="button" class="linkbtn" data-action="txfToggle">Show</button> · <button type="button" class="linkbtn" data-action="txfClear">Clear</button></div>` : ''}
      ${pick.size ? `<div class="selbar" style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><b>${pick.size} chosen</b><select id="bSelCat"><option value="">Put in category…</option>${b.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select>
        ${b.goals && b.goals.some(g => !g.done) ? `<button class="btn small" data-action="bSelGoal">${icon('pound')}Put towards a goal…</button>` : ''}<button class="btn small" data-action="bSelCase">${icon('folder')}Add to a case…</button>${(state.snap.data.projects || []).length ? `<button class="btn small" data-action="bSelProject">${icon('flag')}Add to a project…</button>` : ''}<button class="btn small danger" data-action="bSelDel">${icon('trash')}Delete</button><button class="btn small" data-action="bSelNone">Clear</button></div>` : ''}
      ${!list.length ? `<div class="card empty">${!b.transactions.length ? 'No transactions yet. Use <b>Import a statement…</b> to add some.' : (() => {
        const filtered = state.bq || state.bc || state.bchip || state.bacct || txFilterCount();
        if (filtered) return `Nothing matches. <button class="btn small" data-action="txfClearAll">Clear the search and filters</button>`;
        const last = b.transactions.reduce((m, t) => t.date > m ? t.date : m, '');
        return `Nothing in ${esc(monthName(state.bm || nowKey()))}. Your latest payment is from <b>${ukDate(last)}</b>. <button class="btn small" data-action="txLatest" data-m="${esc(keyFor(last))}">Show ${esc(monthName(keyFor(last)))}</button> <button class="btn small ghost" data-action="txAllMonths">Show all months</button>`; })()}</div>` : `<div class="card" style="padding:0"><table class="list btx"><thead><tr><th style="width:30px"></th>${txTh('Date', 'new', 'old')}${txTh('Description', 'az', 'za')}${txTh('Category', 'cat', 'catz')}${txTh('Amount', 'out', 'in', 'num')}</tr></thead><tbody>
        ${list.slice(0, 1500).map(t => { const ac = txAccount(t, imps); return `<tr class="acctrow${pick.has(t.id) ? ' sel' : ''}" style="--acc:${ac.colour}"><td><input type="checkbox" data-bpick="${esc(t.id)}" ${pick.has(t.id) ? 'checked' : ''}></td><td class="nowrap meta">${ukDate(t.date)}</td>
          <td><a href="#" class="txdesc" data-action="bTxEdit" data-id="${esc(t.id)}" title="Change its date, amount or description">${esc(t.description)}</a>${t.edited ? ' <span class="pill" title="Changed by you">edited</span>' : ''}${t.billId ? ` <span class="pill acc" title="Matched to a regular payment">${icon('calendar')}${esc((b.regular.find(r => r.id === t.billId) || {}).name || 'Regular')}</span>` : ''}${t.caseName ? ` <span class="pill case" data-action="libCaseOpen" data-case="${esc(t.caseName)}">${icon('folder')}${esc(t.caseName)}</span>` : ''}${t.projectId && projOf(t.projectId) ? ` <span class="pill case" data-action="projOpen" data-id="${esc(t.projectId)}" title="Open the project">${icon('flag')}${esc(projOf(t.projectId).name)}</span>` : ''}${t.receiptId ? ` <span class="pill" data-action="libTxReceipt" data-id="${esc(t.receiptId)}" title="Open the receipt photographed on your phone" style="cursor:pointer">${icon('letter')}Receipt</span>` : ''}${t.goalId ? ` <span class="pill good">${icon('pound')}${esc(((b.goals || []).find(g => g.id === t.goalId) || {}).name || 'Goal')}</span>` : ''}
            <div class="meta"><span class="acctag" title="Which bank and account this came from">${esc(ac.bank && !ac.name.toLowerCase().includes(ac.bank.toLowerCase()) ? `${ac.bank} · ${ac.name}` : ac.name)}</span>${t.type ? ` <span class="faint">${esc(t.type)}</span>` : ''}</div>${t.note ? `<div class="meta">${esc(t.note)}</div>` : ''}</td>
          <td class="nowrap">${t.splits && t.splits.length ? `<button class="btn small" data-action="bSplit" data-id="${esc(t.id)}" title="${esc(t.splits.map(x => ((bcat(x.categoryId) || {}).name || 'No category') + ' ' + gbp(Math.abs(x.amount))).join(', '))}">Split: ${t.splits.length} parts</button>` : `<select data-btxcat="${esc(t.id)}" class="small">${opts(t.categoryId)}</select> <button class="btn small ghost adv" data-action="bSplit" data-id="${esc(t.id)}" title="Split across categories (for example a shop that was half food, half clothes)">Split</button>`}</td>
          <td class="num nowrap" style="color:${t.amount > 0 ? 'var(--good)' : 'inherit'}">${gbp(t.amount, true)}</td></tr>`; }).join('')}</tbody>
        <tfoot><tr><td></td><td colspan="3" class="muted">${list.length.toLocaleString('en-GB')} shown${list.length > 1500 ? ' (the first 1,500 are listed: search or choose a category to narrow it down)' : ''}</td><td class="num"><b>${gbp(tot, true)}</b></td></tr></tfoot></table></div>`}`;
  }
  function tidyHtml() {
    const l = bCalc().tidy || []; if (!l.length) return '';
    return `<div class="note" style="margin-bottom:12px">${icon('edit')} ${l.length} name${l.length === 1 ? '' : 's'} could be tidier: ${l.slice(0, 6).map(x => `<span class="nowrap">"${esc(x.from)}" → <b>${esc(x.to)}</b></span>`).join(', ')}${l.length > 6 ? '…' : ''}. <button class="btn small" data-action="bTidyNames">Tidy them</button> <span class="faint small">(they're still matched to your payments in the same way)</span></div>`;
  }
  /** An income and expenditure statement: choose the months and what goes in, see the totals, then save it as a PDF. */
  async function ieForm() {
    const cases = (state.snap.data.libCases || []).map(c => c.name);
    openModal(`<form class="dialog" id="ieForm"><div class="dh"><h2>${icon('printer')}Income and expenditure statement</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">Your monthly income and spending, averaged over whole months of your imported statements and grouped by category, with your regular bills and debts, and a line to sign. For CMS, a benefit claim, a debt adviser or a landlord. It's OpenSafe's own layout, not an official form.</p>
      <label class="f">Months to average<select name="months"><option value="3">The last 3</option><option value="6">The last 6</option><option value="12">The last 12</option></select></label>
      <label class="f s2">Who it's for (optional)<input name="purpose" maxlength="120" placeholder="e.g. the Child Maintenance Service"></label>
      <label class="switch"><input type="checkbox" name="bills" checked> Regular bills</label><label class="switch"><input type="checkbox" name="debts" checked> Debts</label>
      <label class="switch s3"><input type="checkbox" name="keep"> Keep a copy in Documents${cases.length ? `, in the case <select name="caseName" style="width:auto"><option value="">(no case)</option>${cases.map(c => opt(c, c, '')).join('')}</select>` : ''}</label>
      <div class="s3" id="ieOut"></div><div class="err s3" id="ieErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('printer')}Save as PDF…</button></div></form>`);
    const f = $('#ieForm');
    const show = async () => {
      const r = await keep.budgetIePreview(f.elements.months.value).catch(() => null);
      $('#ieOut').innerHTML = !r || !r.months ? '<div class="note">Import at least one whole month of bank statements first.</div>'
        : `<div class="card" style="margin:0"><b>${r.months} whole month${r.months === 1 ? '' : 's'}</b> (${esc(monthName(r.from))}${r.months > 1 ? ' to ' + esc(monthName(r.to)) : ''}): income ${gbp(r.totalIn)} a month, spending ${gbp(r.totalOut)}${r.saved ? `, savings ${gbp(r.saved)}` : ''}, <b>${r.left < 0 ? 'short by ' + gbp(-r.left) : gbp(r.left) + ' left over'}</b>.${r.unsorted ? ` <span class="faint">${gbp(r.unsorted)} a month isn't in a category: <a href="#" data-action="bChip" data-v="none">sort it first</a> for a clearer statement.</span>` : ''}${r.months < Number(f.elements.months.value) ? ` <span class="faint">Only ${r.months} whole month${r.months === 1 ? ' is' : 's are'} covered by your statements.</span>` : ''}</div>`;
    };
    f.elements.months.onchange = show; show();
    f.onsubmit = async (ev) => {
      ev.preventDefault(); const el = f.elements;
      try { const r = await keep.budgetIePdf({ months: el.months.value, purpose: el.purpose.value, bills: el.bills.checked, debts: el.debts.checked, keep: el.keep.checked, caseName: el.caseName ? el.caseName.value : '' }); closeModal(); if (r && r.kept) { toast('✓ Saved, and a copy kept in Documents'); await refresh(); } else if (r && r.path) toast('✓ Saved'); }
      catch (e) { $('#ieErr').textContent = e.message; }
    };
  }
  /** Fix a transaction that was read wrongly: date, amount, description, note; or delete it. */
  function txEditForm(t) {
    if (!t) return;
    openModal(`<form class="dialog" id="txEditForm"><div class="dh"><h2>Change a transaction</h2></div><div class="db">
      <label class="f">Date<input type="date" name="date" value="${esc(t.date)}" required></label>
      <label class="f">Money<select name="dir"><option value="out" ${t.amount < 0 ? 'selected' : ''}>Out (paid)</option><option value="in" ${t.amount > 0 ? 'selected' : ''}>In (received)</option></select></label>
      <label class="f">Amount (£)<input name="amount" inputmode="decimal" value="${(Math.abs(t.amount) / 100).toFixed(2)}" required></label>
      <label class="f s3">What it was<input name="description" maxlength="300" value="${esc(t.description)}" required></label>
      <label class="f s3">Note<input name="note" maxlength="500" value="${esc(t.note || '')}"></label>
      ${t.balance != null ? `<label class="switch s3"><input type="checkbox" name="noBalance"> Ignore the balance read from this row (${gbp(t.balance, true)}): it was read wrongly</label>` : ''}
      <p class="faint small s3">${esc(t.account || '')}${t.type ? ' · ' + esc(t.type) : ''}. Changing it here doesn't change your bank's records; if you import the same statement again, it's recognised and not added twice.</p><div class="err s3" id="txErr"></div></div>
      <div class="df"><button type="button" class="btn danger" data-action="bTxDelOne" data-id="${esc(t.id)}" style="margin-right:auto">${icon('trash')}Delete</button><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    $('#txEditForm').onsubmit = async (ev) => {
      ev.preventDefault(); const el = ev.target.elements;
      const p = Math.round(parseFloat(String(el.amount.value).replace(/[£,\s]/g, '')) * 100);
      if (!Number.isFinite(p) || p <= 0) { $('#txErr').textContent = 'Enter the amount.'; return; }
      const patch = { date: el.date.value, amount: el.dir.value === 'out' ? -p : p, description: el.description.value, note: el.note.value };
      if (el.noBalance && el.noBalance.checked) patch.balance = null;
      try { await keep.budgetTxEdit(t.id, patch); closeModal(); await refresh(); toast('✓ Changed (Ctrl+Z to undo)'); } catch (e) { $('#txErr').textContent = e.message; }
    };
  }
  function budgetRegular() {
    const b = bdata();
    const row = (r) => { const last = (r.history || []).slice(-1)[0], c = bcat(r.categoryId);
      return `<tr data-action="bRegEdit" data-id="${esc(r.id)}" style="cursor:pointer"><td><b>${esc(r.name)}</b>${r.subscription ? ' <span class="pill">Subscription</span>' : ''}${c ? `<div class="meta faint">${esc(c.name)}</div>` : ''}</td><td class="num">${gbp(r.amount)}</td><td class="meta">${esc(EVERY_L[r.every] || '')}</td>
        <td class="meta nowrap">${r.next ? ukDate(r.next) : ''}</td>
        <td>${last ? `<span class="pill ${last.to > last.from ? 'warn' : 'good'}" title="Changed ${esc(ukDate(last.date))}">${last.to > last.from ? '▲' : '▼'} from ${gbp(last.from)}</span>` : ''}
          ${r.renews ? `<span class="pill ${r.renews <= new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10) ? 'warn' : ''}">${icon('calendar')}Contract ends ${ukDate(r.renews)}</span>` : ''}${r.match ? '' : ` <span class="faint small">not matched to statements</span>`}</td></tr>`; };
    const sect = (kind, title) => { const l = b.regular.filter(r => (r.kind === 'income') === (kind === 'income')).sort((x, y) => (x.next || '').localeCompare(y.next || ''));
      const tot = l.reduce((t, r) => t + bMonthly(r), 0);
      return `<div class="section-title" style="display:flex;align-items:center;gap:8px">${title}<span class="faint small">${l.length ? `about ${gbp(tot)} a month` : ''}</span><div class="spacer" style="flex:1"></div><button class="btn small" data-action="bRegNew" data-kind="${kind}">${icon('plus')}Add</button></div>
        <div class="card" style="padding:0;margin-bottom:16px"><table class="list"><thead><tr><th>Name</th><th class="num">Amount</th><th>How often</th><th>Next</th><th></th></tr></thead><tbody>${l.map(row).join('') || `<tr><td colspan="5" class="muted">None yet.</td></tr>`}</tbody></table></div>`; };
    return tidyHtml() + foundHtml() + subsHtml() + sect('bill', 'Bills') + sect('income', 'Income') + `<p class="faint small">When a statement is imported, payments containing a bill's <b>words to look for</b> are matched to it, its next date moves on, and if the amount has changed the old price is kept so you can see it went up.</p>`;
  }
  /** Regular payments found in your statements that aren't bills or income yet. */
  function foundHtml() {
    const f = bCalc().found || [];
    if (!f.length) return '';
    const EV = { week: 'weekly', '2weeks': 'every 2 weeks', '4weeks': 'every 4 weeks', month: 'monthly', quarter: 'every 3 months', half: 'every 6 months', year: 'yearly' };
    return `<div class="card" id="bFound" style="margin-bottom:16px"><h2>${icon('search')}Found in your statements</h2><p class="muted" style="margin-top:0">These look regular but aren't in your bills or income yet. Tick the ones to add; you can change them afterwards.</p>
      <table class="list"><tbody>${f.map((x, i) => `<tr><td style="width:30px"><input type="checkbox" data-found="${i}" checked></td><td><b>${esc(x.name)}</b> <span class="faint">${x.kind === 'income' ? 'income' : 'bill'}, ${EV[x.every]}, ${x.count} times since ${ukDate(x.first)}</span>
        ${x.same ? '' : `<div class="meta warn">Amount varies: ${gbp(x.low)} to ${gbp(x.high)} (the latest is used)</div>`}
        <div class="meta">Category <select data-foundcat="${i}" class="foundcat" aria-label="Category for ${esc(x.name)}"><option value="">No category</option>${bdata().categories.filter(c => x.kind === 'income' ? c.kind === 'income' : c.kind !== 'income').map(c => opt(c.id, c.name, x.categoryId || '')).join('')}</select>${x.guessed ? ' <span class="faint">(a guess from its name)</span>' : ''}</div></td><td class="num nowrap">${gbp(x.amount)}<div class="meta faint">${gbp(x.yearly)} a year</div></td><td class="meta nowrap">next ${ukDate(x.next)}</td>
        <td style="text-align:right"><button class="btn small" data-action="bFoundIgnore" data-key="${esc(x.key)}" title="Not regular: stop suggesting it">Not regular</button></td></tr>`).join('')}</tbody></table>
      <div class="acts" style="margin-top:8px"><button class="btn primary small" data-action="bFoundAdd">${icon('plus')}Add the ticked ones</button></div></div>`;
  }
  function subsHtml() {
    const l = bdata().regular.filter(r => r.subscription && (!r.ends || r.ends >= bCalc().today));
    if (!l.length) return '';
    const PY = { week: 52, '2weeks': 26, '4weeks': 13, month: 12, quarter: 4, half: 2, year: 1 };
    const tot = l.reduce((t, r) => t + r.amount * (PY[r.every] || 12), 0);
    return `<div class="card" style="margin-bottom:16px"><h2>Subscriptions <span class="faint" style="font-weight:400">${gbp(tot)} a year</span></h2>
      <table class="list"><tbody>${l.sort((a, b) => b.amount * (PY[b.every] || 12) - a.amount * (PY[a.every] || 12)).map(r => `<tr data-action="bRegEdit" data-id="${esc(r.id)}" style="cursor:pointer"><td>${esc(r.name)}</td><td class="num">${gbp(r.amount)} <span class="faint">${esc((EVERY_L[r.every] || '').toLowerCase())}</span></td><td class="num"><b>${gbp(r.amount * (PY[r.every] || 12))}</b> a year</td><td class="meta">${r.lastSeen ? 'last paid ' + ukDate(r.lastSeen) : ''}</td></tr>`).join('')}</tbody></table>
      <p class="faint small" style="margin-bottom:0">Mark a bill as a subscription in its details. Anything you don't use any more is worth cancelling.</p></div>`;
  }
  function budgetCalendar() {
    const f = bCalc().forecast, st = bdata().settings || {};
    const dname = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
    if (f) {
      const rows = f.days.filter(d => d.date >= bCalc().today && (d.items.length || d.date === f.lowDate || d.date === f.short));
      const pts = f.days.filter(d => d.date >= bCalc().today).map(d => ({ v: d.balance, label: ukDate(d.date), short: new Date(d.date + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }), note: d.items.map(i => i.name).join(', ') || 'Expected balance' }));
      return `${forecastNote()}<div class="card" style="margin-bottom:12px">${vizLine({ title: 'Expected balance', points: pts, threshold: { v: st.buffer || 0, label: st.buffer ? 'Warn below ' + gbp(st.buffer) : '£0' }, area: true })}</div><p class="muted" style="margin-top:0">Starting from ${gbp(f.start)} in ${esc(f.accounts.join(' and '))} on ${ukDate(f.from)} (the end of your latest statement${f.accounts.length > 1 ? 's' : ''}), adding your regular income and taking off your regular bills${f.daily ? ` and about <b>${gbp(f.daily)} a day</b> of everyday spending (your average over the last 3 months, not counting bills, savings or transfers)` : ''}.
        ${f.mixedDates ? ' Your accounts\' statements end on different days, so the start is approximate.' : ''} <a href="#" data-action="bSettings">Change what's counted</a></p>
        <div class="card" style="padding:0"><table class="list"><thead><tr><th>Date</th><th>What</th><th class="num">Amount</th><th class="num">Balance after</th></tr></thead><tbody>
        ${rows.map(d => (d.items.length ? d.items : [{ name: d.date === f.short ? 'Goes below ' + (st.buffer ? gbp(st.buffer) : '£0') : 'Lowest point', amount: null }]).map((it, i) => `<tr class="${d.balance < (st.buffer || 0) ? 'warnrow' : ''}"><td class="nowrap">${i ? '' : `<b>${dname(d.date)}</b>`}</td><td>${esc(it.name)}</td>
          <td class="num" style="color:${it.amount > 0 ? 'var(--good)' : 'inherit'}">${it.amount == null ? '' : gbp(it.amount, true)}</td><td class="num">${i === (d.items.length || 1) - 1 ? `<span style="color:${d.balance < (st.buffer || 0) ? 'var(--bad)' : 'inherit'}">${gbp(d.balance, true)}</span>` : ''}</td></tr>`).join('')).join('')}
        </tbody></table></div><p class="faint small">Balances are a forecast, not what your bank will show: payments can come out a day or two either side, and amounts change.</p>`;
    }
    const b = bdata(), from = new Date().toISOString().slice(0, 10), to = new Date(Date.now() + 42 * 864e5).toISOString().slice(0, 10);
    const ev = [];
    for (const r of b.regular) for (const d of bOccur(r, from, to)) ev.push({ d, r });
    ev.sort((x, y) => x.d.localeCompare(y.d) || x.r.name.localeCompare(y.r.name));
    if (!ev.length) return `<div class="card empty">Nothing due in the next six weeks. Add your bills and income under <b>Bills &amp; income</b>.</div>`;
    let run = 0, last = '';
    return `<p class="muted" style="margin-top:0">The next six weeks of your regular bills and income, with the running total of money in minus money out. Import a statement that has a balance column to see your expected balance instead.</p><div class="card" style="padding:0"><table class="list"><thead><tr><th>Date</th><th>What</th><th class="num">Amount</th><th class="num">Running total</th></tr></thead><tbody>
      ${ev.map(({ d, r }) => { const a = r.kind === 'income' ? r.amount : -r.amount; run += a; const show = d !== last; last = d;
        return `<tr><td class="nowrap">${show ? `<b>${dname(d)}</b>` : ''}</td><td>${esc(r.name)}</td><td class="num" style="color:${a > 0 ? 'var(--good)' : 'inherit'}">${gbp(a, true)}</td><td class="num" style="color:${run < 0 ? 'var(--bad)' : 'inherit'}">${gbp(run, true)}</td></tr>`; }).join('')}</tbody></table></div>`;
  }
  function regularForm(r, kind) {
    const b = bdata(); r = r || { kind, every: 'month', amount: 0 };
    const inc = r.kind === 'income';
    openModal(`<form class="dialog" id="regForm"><div class="dh"><h2>${r.id ? esc(r.name) : inc ? 'Add income' : 'Add a bill'}</h2></div><div class="db">
      <label class="f s3">Name<input name="name" maxlength="80" value="${esc(r.name || '')}" placeholder="${inc ? 'For example: AFCS payment' : 'For example: Octopus Energy'}" autofocus></label>
      <label class="f">Amount (£)<input name="amount" inputmode="decimal" value="${r.amount ? (r.amount / 100).toFixed(2) : ''}"></label>
      <label class="f">How often<select name="every">${Object.entries(EVERY_L).map(([k, l]) => `<option value="${k}" ${r.every === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="f">Next due<input type="date" name="next" value="${esc(r.next || '')}"></label>
      <label class="f">Category<select name="categoryId"><option value="">None</option>${b.categories.map(c => `<option value="${esc(c.id)}" ${c.id === r.categoryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      <label class="f">Words to look for on statements<input name="match" maxlength="60" value="${esc(r.match || '')}" placeholder="For example: OCTOPUS"><span class="faint small">As they appear in your bank's description. Leave blank not to match.</span></label>
      ${inc ? '' : `<label class="switch s3"><input type="checkbox" name="subscription" ${r.subscription ? 'checked' : ''}> A subscription (streaming, apps, memberships): listed with its yearly cost</label>`}
      ${inc ? '' : `<label class="f">Contract or fixed price ends<input type="date" name="renews" value="${esc(r.renews || '')}"><span class="faint small">You'll get a reminder four weeks before, to look for a better deal, and on the day.</span></label>`}
      <label class="f">Last payment<input type="date" name="ends" value="${esc(r.ends || '')}"><span class="faint small">Only if it stops on a date.</span></label>
      <label class="f s3">Notes<textarea name="notes" rows="2" maxlength="1000">${esc(r.notes || '')}</textarea></label>
      ${(r.history || []).length ? `<div class="s3"><div class="section-title" style="margin:4px 0">Price changes</div><table class="list"><tbody>${r.history.slice().reverse().map(h => `<tr><td class="meta">${ukDate(h.date)}</td><td>${gbp(h.from)} → <b>${gbp(h.to)}</b></td><td class="meta">${h.to > h.from ? `up ${gbp(h.to - h.from)} (${Math.round((h.to - h.from) / h.from * 100)}%)` : `down ${gbp(h.from - h.to)}`}${h.typed ? ' · typed in' : ' · from a statement'}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div class="err s3" id="regErr"></div></div>
      <div class="df">${r.id ? `<button type="button" class="btn danger" id="regDel">${icon('trash')}Delete</button><div style="flex:1"></div>` : ''}<button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    const f = $('#regForm');
    if ($('#regDel')) $('#regDel').onclick = async () => { await run(() => keep.budgetRegularDelete(r.id)); closeModal(); await refresh(); };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const el = f.elements, amount = toPence(el.amount.value);
      if (!Number.isFinite(amount) || amount <= 0) { $('#regErr').textContent = 'Enter the amount, like 45.99'; return; }
      try { await keep.budgetRegularSave({ id: r.id, kind: inc ? 'income' : 'bill', name: el.name.value, amount, every: el.every.value, next: el.next.value, categoryId: el.categoryId.value, match: el.match.value, renews: el.renews ? el.renews.value : '', ends: el.ends.value, notes: el.notes.value, subscription: el.subscription ? el.subscription.checked : false });
        closeModal(); await refresh(); toast('✓ Saved'); } catch (ex) { $('#regErr').textContent = ex.message; }
    };
  }
  function multiTable(r) {
    return `<table class="list small" style="margin-top:8px"><thead><tr><th>File</th><th class="num">Transactions</th><th>Dates</th><th>Check</th></tr></thead><tbody>${r.parts.map(p => `<tr><td>${esc(p.name)}</td>
      <td class="num">${p.ok ? p.count + (p.already ? ` <span class="faint">(${p.already} already in)</span>` : '') : ''}</td><td class="meta nowrap">${p.ok && p.count ? `${ukDate(p.from)} – ${ukDate(p.to)}` : ''}</td>
      <td>${!p.ok ? `<span class="err">${esc(p.needPassword ? 'Needs the password' : p.reason)}</span>` : p.fromPdf ? (p.check && p.check.checked ? (p.check.matched === p.check.checked ? `<span style="color:var(--good)">${icon('check')} adds up</span>` : `<span class="err">${p.check.checked - p.check.matched} rows don't add up</span>`) : '<span class="warn">no balance to check</span>') : 'CSV'}
        ${p.problemCount ? `<div class="err small">${p.problems.slice(0, 3).map(esc).join('<br>')}</div>` : ''}</td></tr>`).join('')}</tbody></table>`;
  }
  async function bankImportForm() {
    const banks = await run(() => keep.budgetBanks());
    const last = state.bBank || (bdata().imports.slice(-1)[0] || {}).bank || '';
    openModal(`<form class="dialog" id="bkForm"><div class="dh"><h2>Import a bank statement</h2></div><div class="db">
      <label class="f s3">Your bank<select name="bank" id="bkBank"><option value="">Choose your bank…</option>${banks.map(x => `<option value="${esc(x.id)}" ${x.id === last ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
      <p class="s3 muted small" id="bkHow" style="margin:0"></p>
      <label class="f s3">Account name<input name="account" maxlength="60" placeholder="For example: Starling current account (optional, to tell accounts apart)"></label>
      <div class="s3" id="bkOut"></div><div class="err s3" id="bkErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button type="button" class="btn" id="bkPick">${icon('file')}Choose files…</button><button type="button" class="btn" id="bkFolder">${icon('folder')}Choose a folder…</button><button class="btn primary" type="submit" id="bkGo" disabled>Import</button></div></form>`);
    const f = $('#bkForm'); let cur = null;
    const pend = bdata().pendingStatements || [];
    if (pend.length) { $('#bkOut').innerHTML = `<div class="note" style="margin-bottom:8px">${icon('upload')} ${pend.length} statement${pend.length === 1 ? '' : 's'} from your watched folder: ${esc(pend.map(p => p.name).join(', '))}. <button type="button" class="btn small primary" id="bkPend">Use ${pend.length === 1 ? 'it' : 'them'}</button></div>`; if (pend[0].bank && !$('#bkBank').value) { $('#bkBank').value = pend[0].bank; } }
    const how = () => { const x = banks.find(y => y.id === $('#bkBank').value); $('#bkHow').textContent = x ? x.how : ''; if (x && !f.elements.account.value) f.elements.account.placeholder = x.name + ' (optional, to tell accounts apart)'; };
    $('#bkBank').onchange = () => { how(); cur = null; $('#bkOut').innerHTML = ''; $('#bkGo').disabled = true; };
    how();
    const checkLine = (c) => !c ? '' : c.checked ? (c.matched === c.checked ? `<span style="color:var(--good)">${icon('check')} Checked against the printed balance on ${c.checked} of ${c.rows} rows: all add up.</span>` : `<span style="color:var(--bad)">${icon('alert')} ${c.checked - c.matched} of ${c.checked} rows don't add up to the printed balance (listed below).</span>`) : `<span class="warn">${icon('alert')} This statement has no running balance, so the amounts couldn't be checked. Compare them with the PDF.</span>`;
    const show = (r) => {
      cur = r; $('#bkErr').textContent = '';
      if (r.needPassword) {
        $('#bkOut').innerHTML = `<div class="note" style="margin-bottom:8px">${r.wrongPassword ? 'That password didn\'t open it. ' : ''}${r.multi ? 'Some of these PDFs have' : 'This PDF has'} a password (often your date of birth or part of your account details: your bank\'s letter will say). It's used to read ${r.multi ? 'them' : 'it'} now and isn't saved.</div>
          <div style="display:flex;gap:8px"><input type="password" id="bkPw" autocomplete="off" placeholder="PDF password" style="max-width:260px"><button type="button" class="btn" id="bkPwGo">Open</button></div>${r.multi ? '<div id="bkMulti"></div>' : ''}`;
        $('#bkPwGo').onclick = async () => { try { show(await keep.budgetPdfPassword(r.token, $('#bkPw').value)); } catch (ex) { $('#bkErr').textContent = ex.message; } };
        $('#bkPw').onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('#bkPwGo').click(); } };
        if (r.multi) { $('#bkMulti').innerHTML = multiTable(r); }
        $('#bkGo').disabled = true; return;
      }
      if (r.multi) {
        $('#bkOut').innerHTML = `<div class="card" style="margin:0"><b>${r.count.toLocaleString('en-GB')} transactions</b> from ${r.parts.filter(x => x.ok).length} of ${r.parts.length} files${r.count ? `, ${ukDate(r.from)} to ${ukDate(r.to)}` : ''}.${r.already ? `<br>${r.already} are already in OpenSafe and won't be added twice.` : ''}
          ${multiTable(r)}<div class="faint small" style="margin-top:6px">Each file is imported separately, so you can take one back under More → Imports.</div></div>`;
        $('#bkGo').disabled = !r.ok || r.count - r.already <= 0; return;
      }
      if (!r.ok && r.fromPdf) { $('#bkOut').innerHTML = `<div class="note">${esc(r.reason || 'Nothing could be read from this PDF.')}</div>`; $('#bkGo').disabled = true; return; }
      if (!r.ok) {
        const cols = r.headings.map((h, i) => h == null ? '' : `<option value="${i}">${esc(h || 'Column ' + (i + 1))}</option>`).join('');
        const sel = (f2, label, req) => `<label class="f">${label}${req ? '' : ' <span class="faint">(if there is one)</span>'}<select data-map="${f2}"><option value="">—</option>${cols}</select></label>`;
        const two = r.map && r.map.out != null && r.map.in != null;
        $('#bkOut').innerHTML = `<div class="note" style="margin-bottom:10px">${esc(r.reason || '')}</div>
          <div class="grid2" style="display:grid;grid-template-columns:1fr 1fr;gap:8px 14px">${sel('date', 'Date', 1)}${sel('payee', 'Who (payee)', 0)}${sel('desc', 'Description or reference', 0)}${sel('type', 'Type', 0)}
          <label class="f s3" style="grid-column:1/-1">Amounts are in<select id="bkTwo"><option value="1">one column, with a minus for money out</option><option value="2" ${two ? 'selected' : ''}>two columns: money out and money in</option></select></label>
          <span id="bkOne" style="display:contents">${sel('amount', 'Amount', 1)}</span><span id="bkPair" style="display:contents">${sel('out', 'Money out', 1)}${sel('in', 'Money in', 1)}</span>${sel('balance', 'Balance', 0)}</div>
          ${r.sample.length ? `<div class="faint small" style="margin-top:8px">First rows of the file:</div><div style="overflow:auto;max-height:150px"><table class="list small"><thead><tr>${r.headings.map(h => `<th>${h == null ? '<i>not read</i>' : esc(h)}</th>`).join('')}</tr></thead><tbody>${r.sample.map(row => `<tr>${row.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>` : ''}
          <button type="button" class="btn" id="bkApply" style="margin-top:10px">Use these columns</button>`;
        for (const [k, v] of Object.entries(r.map || {})) { const s = f.querySelector(`[data-map="${k}"]`); if (s) s.value = String(v); }
        const pair = () => { const t = $('#bkTwo').value === '2'; $('#bkOne').style.display = t ? 'none' : 'contents'; $('#bkPair').style.display = t ? 'contents' : 'none'; };
        $('#bkTwo').onchange = pair; pair();
        $('#bkApply').onclick = async () => {
          const map = {}; f.querySelectorAll('[data-map]').forEach(s => { if (s.value !== '' && s.offsetParent !== null) map[s.dataset.map] = Number(s.value); });
          if ($('#bkTwo').value === '2') delete map.amount; else { delete map.out; delete map.in; }
          try { show(await keep.budgetRemap(r.token, map)); } catch (ex) { $('#bkErr').textContent = ex.message; }
        };
        $('#bkGo').disabled = true; return;
      }
      $('#bkOut').innerHTML = `<div class="card" style="background:var(--surface2,transparent);margin:0"><b>${r.count.toLocaleString('en-GB')} transaction${r.count === 1 ? '' : 's'}</b> from ${ukDate(r.from)} to ${ukDate(r.to)} in <span class="mono">${esc(r.name)}</span>.
        ${r.already ? `<br>${r.already} of them ${r.already === 1 ? 'is' : 'are'} already in OpenSafe and won't be added twice.` : ''}${r.skipped ? `<br><span class="faint">${r.skipped} row${r.skipped === 1 ? '' : 's'} left out (balance lines${r.problemCount ? ', or rows whose date or amount couldn\'t be read' : ''}).</span>` : ''}
        ${r.problemCount ? `<div class="err" style="margin-top:6px">${r.problems.map(esc).join('<br>')}</div>` : ''}
        ${r.fromPdf ? `<div style="margin-top:6px">${checkLine(r.check)}${r.scanned ? '<br><span class="faint small">This is a scanned statement, read with text recognition.</span>' : ''}</div>` : ''}
        <div class="faint small" style="margin-top:8px">Check these look right: money out should be minus.</div>
        <table class="list small" style="margin-top:4px"><tbody>${r.preview.map(t => `<tr><td class="nowrap">${ukDate(t.date)}</td><td>${esc(t.description)}</td><td class="num nowrap">${gbp(t.amount, true)}</td></tr>`).join('')}</tbody></table></div>`;
      $('#bkGo').disabled = r.count - r.already <= 0;
    };
    const pick = async (mode) => {
      const bank = $('#bkBank').value; if (!bank) { $('#bkErr').textContent = 'Choose your bank first.'; return; }
      state.bBank = bank;
      $('#bkOut').innerHTML = '<div class="muted">Reading…</div>';
      try { const r = mode === 'pending' ? await keep.budgetReadPending(bank) : await keep.budgetRead(bank, mode); if (r) show(r); else $('#bkOut').innerHTML = ''; } catch (ex) { $('#bkOut').innerHTML = ''; $('#bkErr').textContent = ex.message; }
    };
    if ($('#bkPend')) $('#bkPend').onclick = () => pick('pending');
    $('#bkPick').onclick = () => pick('files');
    $('#bkFolder').onclick = () => pick('folder');
    f.onsubmit = async (ev) => {
      ev.preventDefault(); if (!cur || !cur.ok) return;
      busy(f, true, 'Importing…');
      try {
        const r = await keep.budgetImport(cur.token, f.elements.account.value.trim());
        closeModal(); state.btab = 'tx'; await refresh(); state.bm = cur.to ? keyFor(cur.to) : nowKey(); render();
        openModal(`<div class="dialog narrow"><div class="dh"><h2>Imported</h2></div><div class="db"><p class="s3" style="margin:0">${r.added} transaction${r.added === 1 ? '' : 's'} added${r.files ? ` from ${r.files} files` : ''}${r.duplicates ? `, ${r.duplicates} already here` : ''}${r.refreshed ? ` (${r.refreshed} of those had their descriptions read again from this statement; categories kept)` : ''}. ${r.categorised} put in a category${r.matched ? `, ${r.matched} matched to your regular bills and income` : ''}.</p>
          ${r.short ? `<div class="s3 err"><b>Your balance could run short on ${ukDate(r.short.date)}.</b> See Coming up.</div>` : ''}
          ${(r.unusual || []).length ? `<div class="s3"><b>Unusual payments to check:</b><br>${r.unusual.map(u => `${esc(u.description)} ${gbp(-u.amount)} on ${ukDate(u.date)} (usually about ${gbp(u.usual)})`).join('<br>')}</div>` : ''}
          ${r.receipts ? `<div class="s3">${r.receipts} receipt${r.receipts === 1 ? '' : 's'} from your phone matched to ${r.receipts === 1 ? 'its payment' : 'their payments'}.</div>` : ''}
          ${(r.oddDates || []).length ? `<div class="s3 err"><b>${r.oddDates.length} date${r.oddDates.length === 1 ? ' looks' : 's look'} wrong</b> (years away from the rest of the statement, or in the future), so ${r.oddDates.length === 1 ? 'it was' : 'they were'} probably read wrongly:<br>${r.oddDates.map(o => `${ukDate(o.date)}: ${esc(o.description)} ${gbp(o.amount, true)} <button type="button" class="btn small" data-action="bTxEdit" data-id="${esc(o.id)}">Fix</button>`).join('<br>')}</div>` : ''}
          ${r.priceChanges.length ? `<div class="s3"><b>Price changes:</b><br>${r.priceChanges.map(c => `${esc(c.name)}: ${gbp(c.from)} → <b>${gbp(c.to)}</b> (${ukDate(c.date)})`).join('<br>')}</div>` : ''}
          ${r.added - r.categorised > 0 ? `<p class="s3 muted">Give the rest a category in the list. When you do, OpenSafe offers to do the same for every payment like it.</p>` : ''}</div>
          <div class="df"><button class="btn primary" data-action="close">Done</button></div></div>`);
      } catch (ex) { $('#bkErr').textContent = ex.message; busy(f, false); }
    };
  }
  /** Bills that don't come every month, and what to put aside for them. */
  function sinkingHtml() {
    const l = bCalc().sinking || [];
    if (!l.length) return '';
    const per = l.reduce((t, x) => t + x.perMonth, 0), by = l.reduce((t, x) => t + x.byNow, 0);
    return `<div class="section-title">Yearly and occasional bills</div><div class="card" style="padding:0"><table class="list"><thead><tr><th>Bill</th><th class="num">Amount</th><th>Next</th><th class="num">Put aside a month</th><th class="num">Should be put aside by now</th></tr></thead><tbody>
      ${l.map(x => `<tr data-action="bRegEdit" data-id="${esc(x.id)}" style="cursor:pointer"><td>${esc(x.name)}</td><td class="num">${gbp(x.amount)}</td><td class="meta nowrap">${ukDate(x.next)}</td><td class="num">${gbp(x.perMonth)}</td><td class="num">${gbp(x.byNow)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="3"><b>Total</b></td><td class="num"><b>${gbp(per)}</b></td><td class="num"><b>${gbp(by)}</b></td></tr></tfoot></table></div>
      <p class="faint small">These are already in the plan as monthly amounts. Putting that much aside each month (a savings goal or a savings space works) means the money is there when each one comes. "By now" is the share of the time to the next payment that has passed. Add yearly bills such as the MOT, insurance or the TV licence under Bills &amp; income with <b>Every year</b>.</p>`;
  }
  function budgetSettingsForm() {
    const b = bdata(), st = b.settings || { monthStart: { day: 1, weekend: '' }, buffer: 0, everyday: true }, accts = bCalc().accounts || [];
    const day = st.monthStart.day;
    openModal(`<form class="dialog" id="bsForm"><div class="dh"><h2>Budget settings</h2></div><div class="db">
      <div class="section-title s3" style="margin:0">Your budget month</div>
      <label class="f">Starts on<select name="day"><option value="1" ${day === 1 ? 'selected' : ''}>the 1st (calendar months)</option>${Array.from({ length: 27 }, (_, i) => i + 2).map(n => `<option value="${n}" ${day === n ? 'selected' : ''}>the ${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}</option>`).join('')}<option value="last" ${day === 'last' ? 'selected' : ''}>the last day of the month</option></select><span class="faint small">Set it to the day your main income arrives, to budget payday to payday.</span></label>
      <label class="f">If that's a weekend<select name="weekend"><option value="">start that day anyway</option><option value="before" ${st.monthStart.weekend === 'before' ? 'selected' : ''}>start the Friday before</option><option value="after" ${st.monthStart.weekend === 'after' ? 'selected' : ''}>start the Monday after</option></select><span class="faint small">Match how your income is paid when the day falls on a weekend. Bank holidays aren't counted.</span></label>
      <div class="section-title s3" style="margin:6px 0 0">How you budget</div>
      <label class="f s3">Budget with<select name="style"><option value="categories">a limit for each category</option><option value="flex" ${st.style === 'flex' ? 'selected' : ''}>one amount for everyday spending (bills and goals planned separately)</option></select></label>
      <label class="f">Everyday spending a month (£)<input name="flexLimit" inputmode="decimal" value="${st.flexLimit ? (st.flexLimit / 100).toFixed(2) : ''}"><span class="faint small">Used with "one amount".</span></label>
      <label class="switch f" style="align-self:end"><input type="checkbox" name="belongings" ${st.belongings !== false ? 'checked' : ''}> Count my belongings in net worth</label>
      <div class="section-title s3" style="margin:6px 0 0">Run-short warning</div>
      <label class="f">Warn me if my balance could go below (£)<input name="buffer" inputmode="decimal" value="${st.buffer ? (st.buffer / 100).toFixed(2) : '0'}"></label>
      <label class="switch f" style="align-self:end"><input type="checkbox" name="everyday" ${st.everyday !== false ? 'checked' : ''}> Allow for everyday spending (your 3-month average)</label>
      ${accts.length ? `<div class="s3"><div class="section-title" style="margin:6px 0">Accounts</div><table class="list"><thead><tr><th>Account</th><th class="num">Latest balance</th><th>Kind</th><th>In the forecast</th><th>Remind me to import</th></tr></thead><tbody>
        ${accts.map((a, i) => `<tr><td>${esc(a.name)}</td><td class="num">${gbp(a.balance, true)}<div class="meta faint">${ukDate(a.date)}${a.sure ? '' : ' · several on that day, order unclear'}</div></td>
          <td><select data-acct="${i}" data-k="kind"><option value="current">Current account</option><option value="savings" ${a.kind === 'savings' ? 'selected' : ''}>Savings</option><option value="credit" ${a.kind === 'credit' ? 'selected' : ''}>Credit card</option></select></td>
          <td><input type="checkbox" data-acct="${i}" data-k="forecast" ${a.forecast ? 'checked' : ''}></td><td><input type="checkbox" data-acct="${i}" data-k="remind" ${a.remind !== false ? 'checked' : ''} title="An 'Import a statement' reminder when its latest statement is a month old"></td></tr>`).join('')}</tbody></table>
        <p class="faint small" style="margin:4px 0 0">Balances come from the balance column of each account's latest import. Only current accounts count in the forecast.</p></div>` : `<p class="s3 faint small">Accounts appear here once you've imported a statement with a balance column.</p>`}
      <div class="err s3" id="bsErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    $('#bsForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const el = ev.target.elements, buffer = toPence(el.buffer.value || '0'), flexLimit = toPence(el.flexLimit.value || '0');
      if (!Number.isFinite(buffer)) { $('#bsErr').textContent = 'The warning amount isn\'t a number.'; return; }
      if (!Number.isFinite(flexLimit)) { $('#bsErr').textContent = 'The everyday spending amount isn\'t a number.'; return; }
      try {
        await keep.budgetSettings({ monthStart: { day: el.day.value === 'last' ? 'last' : Number(el.day.value), weekend: el.weekend.value }, buffer, everyday: el.everyday.checked, style: el.style.value, flexLimit, belongings: el.belongings.checked });
        for (const [i, a] of accts.entries()) {
          const kind = ev.target.querySelector(`[data-acct="${i}"][data-k=kind]`).value, fc = ev.target.querySelector(`[data-acct="${i}"][data-k=forecast]`).checked, rm = ev.target.querySelector(`[data-acct="${i}"][data-k=remind]`).checked;
          if (kind !== a.kind || fc !== a.forecast || rm !== (a.remind !== false)) await keep.budgetAccount(a.name, { kind, forecast: fc, remind: rm });
        }
        closeModal(); state.bm = null; await refresh(); toast('✓ Saved');
      } catch (ex) { $('#bsErr').textContent = ex.message; }
    };
  }
  function budgetCatsForm() {
    const b = bdata(); const rows = b.categories.concat([{ id: '', name: '', limit: 0, kind: 'spend' }, { id: '', name: '', limit: 0, kind: 'spend' }]);
    openModal(`<form class="dialog" id="bcForm"><div class="dh"><h2>Categories and monthly limits</h2></div><div class="db"><div class="s3" style="max-height:60vh;overflow:auto"><table class="list"><thead><tr><th>Name</th><th>Monthly limit (£)</th><th>Kind</th><th class="adv" title="What's left at the end of the month is added to next month's limit; overspending is taken off it">Carry over</th></tr></thead><tbody>
      ${rows.map((c, i) => `<tr data-i="${i}" data-id="${esc(c.id)}"><td><input data-k="name" maxlength="60" value="${esc(c.name)}" style="width:100%"></td><td><input data-k="limit" inputmode="decimal" value="${c.limit ? (c.limit / 100).toFixed(2) : ''}" style="width:110px"></td>
        <td><select data-k="kind"><option value="spend">Spending</option><option value="income" ${c.kind === 'income' ? 'selected' : ''}>Income</option><option value="savings" ${c.kind === 'savings' ? 'selected' : ''}>Savings</option><option value="transfer" ${c.kind === 'transfer' ? 'selected' : ''}>Transfer (not counted)</option></select></td><td class="adv" style="text-align:center"><input type="checkbox" data-k="rollover" ${c.rollover ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></div>
      <p class="s3 faint small adv" style="margin:0">Carry over: what's left in a spending category at the end of the month is added to the next month's limit, and overspending is taken off it, counting from this month.</p><p class="s3 faint small" style="margin:0">Clear a name to remove that category: its transactions go back to "No category". Leave a limit blank for no limit.</p><div class="err s3" id="bcErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    $('#bcForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const list = [...$('#bcForm').querySelectorAll('tbody tr')].map(tr => ({ id: tr.dataset.id, name: tr.querySelector('[data-k=name]').value.trim(), limit: toPence(tr.querySelector('[data-k=limit]').value || '0'), kind: tr.querySelector('[data-k=kind]').value, rollover: tr.querySelector('[data-k=rollover]').checked })).filter(c => c.name);
      if (list.some(c => !Number.isFinite(c.limit))) { $('#bcErr').textContent = 'A limit isn\'t a number. Use amounts like 250 or 250.00'; return; }
      try { await keep.budgetCategories(list); closeModal(); await refresh(); toast('✓ Saved'); } catch (ex) { $('#bcErr').textContent = ex.message; }
    };
  }
  function budgetRulesForm() {
    const b = bdata();
    openModal(`<div class="dialog"><div class="dh"><h2>Your category rules</h2></div><div class="db"><p class="s3 muted" style="margin:0">Payments whose description contains these words go in that category when they're imported. Rules are made when you choose "Yes, always" after changing a category.</p>
      <div class="s3">${b.rules.length ? `<table class="list"><tbody>${b.rules.slice().sort((x, y) => x.text.localeCompare(y.text)).map(r => `<tr><td>"${esc(r.text)}"</td><td>→ ${esc((bcat(r.categoryId) || {}).name || '')}</td><td style="text-align:right"><button class="btn small" data-action="bRuleDel" data-text="${esc(r.text)}">${icon('trash')}</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">No rules yet.</p>'}</div></div>
      <div class="df"><button class="btn primary" data-action="close">Done</button></div></div>`);
  }
  function budgetImportsForm() {
    const b = bdata();
    const span = (id) => { const ds = b.transactions.filter(t => t.importId === id).map(t => t.date).sort(); return ds.length ? [ds[0], ds[ds.length - 1], ds.length] : null; };
    openModal(`<div class="dialog"><div class="dh"><h2>Imports</h2></div><div class="db"><p class="s3 muted" style="margin:0">Imported the wrong file, or chose the wrong bank? Take it back: every transaction it added is removed. Dates in the wrong year (a statement that prints dates without the year)? <b>Change the year…</b> moves them and keeps their categories.</p>
      <div class="s3">${b.imports.length ? `<table class="list"><tbody>${b.imports.slice().reverse().map(i => `<tr><td>${ukDate(i.at)}</td><td>${esc(i.account || i.bank)}${i.file ? `<div class="meta faint">${esc(i.file)}</div>` : ""}</td><td>${i.added} added${(sp => sp ? `<div class="meta faint">${ukDate(sp[0])} to ${ukDate(sp[1])}</div>` : '')(span(i.id))}</td><td style="text-align:right;white-space:nowrap">${span(i.id) ? `<button class="btn small" data-action="bShiftYears" data-id="${esc(i.id)}">Change the year…</button> ` : ''}<button class="btn small danger" data-action="bUndo" data-id="${esc(i.id)}">Take back</button></td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nothing imported yet.</p>'}</div></div>
      <div class="df"><button class="btn primary" data-action="close">Done</button></div></div>`);
  }
  function wireBudget() {
    if ($('#dpForm')) $('#dpForm').onsubmit = async (ev) => { ev.preventDefault(); const el = ev.target.elements, x = toPence(el.extra.value || '0'); if (!Number.isFinite(x)) { toast('The extra amount isn\'t a number'); return; } await run(() => keep.budgetSettings({ debtExtra: x, debtOrder: el.order.value })); await refresh(); };
    const keepScroll = () => { const sc = $('#view').scrollTop; render(); $('#view').scrollTop = sc; };
    if ($('#bq')) $('#bq').oninput = () => { state.bq = $('#bq').value; const pos = $('#bq').selectionStart; render(); const n = $('#bq'); n.focus(); n.setSelectionRange(pos, pos); };
    if ($('#bc')) $('#bc').onchange = () => { state.bc = $('#bc').value; render(); };
    if ($('#bAll')) $('#bAll').onchange = () => { state.bAll = $('#bAll').checked; render(); };
    if ($('#txSortSel')) $('#txSortSel').onchange = () => { lsSet('txSort', $('#txSortSel').value); keepScroll(); };
    if ($('#txFilters')) {
      const money = (v) => { const x = String(v || '').replace(/[£,\s]/g, ''); return x === '' || !Number.isFinite(+x) ? '' : Math.abs(+x); };
      const upd = (patch, focus) => { setTxFilters(patch); keepScroll(); if (focus && $(focus)) { const n = $(focus); n.focus(); if (n.setSelectionRange && n.type !== 'date') { const l = n.value.length; n.setSelectionRange(l, l); } } };
      $('#txfFrom').onchange = (ev) => upd({ from: ev.target.value });
      $('#txfTo').onchange = (ev) => upd({ to: ev.target.value });
      $('#txfMin').onchange = (ev) => upd({ min: money(ev.target.value) });
      $('#txfMax').onchange = (ev) => upd({ max: money(ev.target.value) });
      if ($('#txfType')) $('#txfType').onchange = (ev) => upd({ type: ev.target.value });
      $('#txfNote').onchange = (ev) => upd({ note: ev.target.checked });
    }
    if ($('#bSelCat')) $('#bSelCat').onchange = async () => { const c = $('#bSelCat').value; if (!c) return; const ids = [...state.bPick]; await run(() => keep.budgetTxCategory(ids, c, ''), `✓ ${ids.length} put in ${(bcat(c) || {}).name}`); state.bPick = new Set(); await refresh(); };
    $$('[data-btxcat]').forEach(sel => { sel.onchange = async () => {
      const id = sel.dataset.btxcat, cat = sel.value, t = bdata().transactions.find(x => x.id === id);
      await run(() => keep.budgetTxCategory([id], cat, ''));
      const text = cat && t ? (t.description.split(' — ')[0].replace(/••••\d{4}/g, '').replace(/\b\d[\d/.:-]*\b/g, '').replace(/\s+/g, ' ').trim().slice(0, 40)) : '';
      state.bAsk = text && bdata().transactions.some(x => x.id !== id && !x.categoryId && x.description.toLowerCase().includes(text.toLowerCase())) || (text && !bdata().rules.some(r => r.text.toLowerCase() === text.toLowerCase())) ? { id, cat, text } : null;
      await refresh(); keepScroll();
    }; });
  }
  /** Money in and out tied to a case, for its page. */
  function caseMoneyHtml(name) {
    const l = (bdata().transactions || []).filter(t => (t.caseName || '').toLowerCase() === name.toLowerCase());
    if (!l.length) return '';
    const inn = l.filter(t => t.amount > 0).reduce((x, t) => x + t.amount, 0), out = l.filter(t => t.amount < 0).reduce((x, t) => x - t.amount, 0);
    return `<div class="card" id="caseMoney" style="margin-bottom:14px"><h2>${icon('pound')}Money on this case</h2>
      <div class="muted" style="margin-bottom:6px">In ${gbp(inn)} · Out ${gbp(out)} · Overall <b>${gbp(inn - out, true)}</b></div>
      <table class="list small"><tbody>${l.map(t => `<tr><td class="nowrap meta">${ukDate(t.date)}</td><td>${esc(t.description)}${t.note ? `<div class="meta">${esc(t.note)}</div>` : ''}</td><td class="num nowrap">${gbp(t.amount, true)}</td></tr>`).join('')}</tbody></table></div>`;
  }

  // The date on a document or file: the one entered, else the one read from its words, else (last) the day it was added.
  function onDate(e) { return e.docDate || e.textDate || e.createdAt.slice(0, 10); }
  function dateHtml(e) {
    if (e.docDate) return ukDate(e.docDate);
    if (e.textDate) return `${ukDate(e.textDate)} <span class="faint" title="The date written on it, read by OpenSafe. Edit it to enter the date yourself.">(read from it)</span>`;
    return `<span class="faint" title="No date found on it: this is the day it was added. Edit it to enter the date on it.">Added ${ukDate(e.createdAt)}</span>`;
  }
  // ---------- a case's summary and chronology (src/casebook.js: facts from what's recorded, nothing made up) ----------
  function caseSum(name) {
    state.caseSums = state.caseSums || {};
    const k = name.toLowerCase(), have = state.caseSums[k];
    if (!have || Date.now() - have.at > 3000) keep.caseSummary(name).then(sm => { state.caseSums[k] = { sm, at: Date.now() }; if (state.view === 'case' && (state.caseName || '').toLowerCase() === k) render(); }).catch(() => {});
    return have ? have.sm : null;
  }
  function caseSummaryHtml(name) {
    const sm = caseSum(name);
    if (!sm) return '<div class="card casesum"><span class="muted">Working out the summary…</span></div>';
    const open = state.sumOpen !== false;
    return `<div class="card casesum"><div class="ch"><h2>${icon('file')}Summary</h2><span class="spacer"></span><button class="btn small ghost" data-action="caseSumToggle">${open ? 'Hide' : 'Show'}</button></div>
      ${open ? `${sm.paras.map(p => `<p>${esc(p)}</p>`).join('')}
        ${(sm.said || []).length ? `<div class="sumlist"><b>What they've said</b> <span class="faint small">(read from their letters: check each one)</span>${sm.said.map(x => `<a href="#" data-action="libOpen" data-lib="${esc(x.id)}"><b>${esc(x.label)}${x.on ? ' ' + ukDate(x.on) : ''}:</b> ${esc(x.text.length > 200 ? x.text.slice(0, 199) + '…' : x.text)} <span class="faint">(${esc(x.title)}, ${ukDate(x.date)})</span></a>`).join('')}</div>` : ''}
        ${sm.missed.length ? `<div class="sumlist"><b class="bad">Their missed deadlines</b>${sm.missed.map(m => `<a href="#" ${m.id ? `data-action="libOpen" data-lib="${esc(m.id)}"` : ''}>${esc(m.title)}: ${esc(m.text)}</a>`).join('')}</div>` : ''}
        ${sm.yourMissed.length ? `<div class="sumlist"><b class="warn">Yours, not marked done</b>${sm.yourMissed.map(m => `<a href="#" data-action="libOpen" data-lib="${esc(m.id)}">${esc(m.title)}: ${esc(m.text)}</a>`).join('')}</div>` : ''}
        ${!sm.aim ? '<p class="faint small" style="margin:6px 0 0"><a href="#" data-action="libCaseEdit">Add what you want from this case</a>: it goes at the top of the summary.</p>' : ''}
        <p class="faint small" style="margin:6px 0 0">Worked out from the dates, letters, calls and replies recorded here: nothing is guessed. Dates marked (read from it) in the timeline come from the letters' own words.</p>` : ''}</div>`;
  }
  function caseChronHtml(name) {
    const sm = caseSum(name);
    if (!sm) return '';
    const kinds = { received: ['Received', 'download'], sent: ['Sent', 'upload'], call: ['Phone call', 'phone'], complaint: ['Complaint', 'alert'] };
    return `<div class="card" style="padding:0"><table class="list chron"><thead><tr><th style="width:110px">Date</th><th style="width:230px">What</th><th style="width:170px">Who</th><th>Details</th></tr></thead><tbody>
      ${sm.rows.map(r => `<tr ${r.id ? `data-action="libOpen" data-lib="${esc(r.id)}"` : ''}><td class="nowrap">${ukDate(r.date)}${r.time ? `<div class="meta">${esc(r.time)}</div>` : ''}</td>
        <td>${icon(kinds[r.kind][1])}<b>${kinds[r.kind][0]}</b><div>${esc(r.title)}</div>${r.ref ? `<div class="meta">Ref ${esc(r.ref)}</div>` : ''}</td><td class="meta">${esc(r.who || '')}</td>
        <td>${r.text ? `<div>${esc(r.text)}</div>` : ''}${(r.points || []).length ? `<ul class="kpts">${r.points.map(p => `<li class="kp-${p.kind}"><b>${esc(p.label)}${p.date ? ' ' + ukDate(p.date) : ''}:</b> ${esc(p.text.length > 240 ? p.text.slice(0, 239) + '…' : p.text)} <button class="linkbtn faint" data-action="kpHide" data-lib="${esc(r.id)}" data-key="${esc(p.key)}" title="Hide this point: it's wrong or doesn't matter">Hide</button></li>`).join('')}</ul>` : ''}${r.flags.map(f => `<div><span class="pill ${f.kind === 'missed' ? 'bad' : f.kind === 'late' ? 'warn' : f.kind === 'waiting' ? '' : 'good'}">${esc(f.text)}</span></div>`).join('')}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing yet.</td></tr>'}</tbody></table></div>`;
  }
  function caseForm(name) {
    const c = (state.snap.data.libCases || []).find(x => x.name.toLowerCase() === String(name || '').toLowerCase());
    const meta = (state.snap.data.caseList || []).find(x => x.name.toLowerCase() === String(name || '').toLowerCase()) || {};
    openModal(`<form class="dialog" id="caseForm"><div class="dh"><h2>${name ? 'Edit case' : 'New case'}</h2></div><div class="db">
      <label class="f s3">Name<input name="name" maxlength="120" required value="${esc(name || '')}" placeholder="e.g. CMS recalculation"></label>
      <label class="f s3">What you want from it (optional)<textarea name="aim" rows="3" maxlength="2000" placeholder="e.g. CMS to work out my maintenance from my pension and EDP, not my old Army salary, and refund what I've overpaid">${esc(meta.aim || (c && c.aim) || '')}</textarea><span class="faint small">Shown at the top of the case's summary and in its PDF</span></label>
      <label class="f s3">Notes (optional)<textarea name="notes" rows="3" maxlength="5000">${esc(meta.notes || '')}</textarea></label></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${name ? 'Save' : 'Make the case'}</button></div></form>`);
    $('#caseForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const v = Object.fromEntries(new FormData(ev.target).entries()); if (name) v.was = name;
      const ok = await run(() => keep.caseSave(v), name ? '✓ Saved' : '✓ Case made');
      if (ok) { closeModal(); state.caseSums = {}; await refresh(); go('case', { caseName: ok.name }); }
    };
  }
  // ---------- Ask the secretary: one place to ask anything about your papers, items and projects ----------
  // With the secretary set up, the answer opens in its own window, with [numbers] to where it came from.
  // Without it (or with "Show the matching passages"), the passages in your papers that best match are quoted here.
  function askDialog(caseName = '') {
    const cases = (state.snap.data.libCases || []).map(c => c.name);
    openModal(`<form class="dialog wide" id="askForm"><div class="dh"><h2>${icon('users')}Ask the secretary</h2></div><div class="db" style="display:block">
      <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap"><label class="f" style="flex:1;min-width:300px">Your question<input name="q" maxlength="300" autocomplete="off" placeholder="e.g. what did CMS say about my pension? when is the boat's survey due?" value="${esc(state.askQ || '')}"></label>
        <label class="f" style="width:240px">Look in<select name="c"><option value="">Everything: papers, items and projects</option>${cases.map(c => opt(c, 'Case: ' + c, caseName)).join('')}</select></label>
        <button class="btn primary" type="submit">${icon('users')}Ask</button></div>
      <p class="faint small" style="margin:8px 0">The secretary reads the passages in your letters, files and call notes that match your question${caseName ? '' : ', and the items and projects it\'s about'}, and answers in its own window with [numbers] to where each thing came from. It runs on this PC, so nothing leaves it. <button type="button" class="linkbtn" id="askFind">Show the matching passages here instead</button></p>
      <div id="askOut"></div></div><div class="df"><button class="btn" type="button" data-action="close">Close</button></div></form>`);
    const f = $('#askForm');
    f.elements.q.focus();
    const passages = async (q, why) => {
      const r = await run(() => keep.askPaperwork(q, f.elements.c.value));
      if (!r || !$('#askOut')) return;
      const mark = (t) => { let h = esc(t); for (const w of r.terms.concat(r.results.length ? r.results[0].hits : [])) { if (w.length < 3) continue; h = h.replace(new RegExp(`\\b(${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\w*)`, 'gi'), '<mark>$1</mark>'); } return h; };
      $('#askOut').innerHTML = (why || '') + (r.results.length ? r.results.map(x => `<div class="card askhit"><div class="meta">${esc([x.from, ukDate(x.date), x.caseName, x.where].filter(Boolean).join(' · '))}</div>
          <div><b>${esc(x.title)}</b></div><blockquote>${mark(x.passage)}</blockquote><button type="button" class="btn small" data-action="dupOpen" data-lib="${esc(x.id)}">Open</button></div>`).join('')
        : `<div class="card empty">Nothing found in your papers for "${esc(q)}". Try other words (for example "pension" or "income"), or check the letters have been read: this only works on the words OpenSafe found in them.</div>`);
    };
    const question = () => { const q = f.elements.q.value.trim(); state.askQ = q; if (!q) { toast('Type a question first.'); f.elements.q.focus(); } return q; };
    $('#askFind').onclick = () => { const q = question(); if (q) passages(q, ''); };
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const q = question(); if (!q) return;
      let r = null; try { r = await keep.aiStatus(); } catch (_) {}
      const have = r ? new Set(r.status.models.map(m => m.name)) : new Set();
      const ready = r && r.settings.on && r.status.running && (have.has(r.settings.model) || have.has(r.settings.model + ':latest'));
      if (ready) { const c = f.elements.c.value; closeModal(); aiWindow((c ? c + ': ' : 'Ask: ') + q, 'ask', { q, caseName: c }); return; }
      const why = !r || !r.settings.on ? 'isn\'t set up yet' : !r.status.running ? 'can\'t reach Ollama (it may not be running)' : 'doesn\'t have its model downloaded yet';
      passages(q, `<div class="note" style="margin-bottom:10px">The secretary ${why}, so here are the passages in your papers that best match. <button type="button" class="linkbtn" data-action="aiSetup">Set up the secretary…</button></div>`);
    };
  }
  // ---------- Envelopes and address labels ----------
  function envForm(src) {
    const last = lsGet('envLast', { size: 'DL', ret: true, pos: 1 });
    openModal(`<form class="dialog narrow" id="envForm"><div class="dh"><h2>${icon('mail')}Envelope or address label</h2></div><div class="db">
      <div class="section-title s3">Print on</div>
      <div class="rows s3">${[['DL', 'A DL envelope (220 × 110 mm): A4 folded in three'], ['C5', 'A C5 envelope (229 × 162 mm): A4 folded in half'], ['label', 'One address label on an A4 sheet of 21 (63.5 × 38.1 mm, like Avery L7160)']].map(([k, l]) => `<label class="rowi"><input type="radio" name="size" value="${k}" ${last.size === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
      <label class="f s3" id="envPos">Which label on the sheet (1 is top left, counting across)<input type="number" name="pos" min="1" max="21" value="${Number(last.pos) || 1}"></label>
      <label class="switch s3" id="envRet"><input type="checkbox" name="ret" ${last.ret !== false ? 'checked' : ''}> Put my address at the top left, for returns</label>
      <p class="s3 faint small" style="margin:0">It opens as a PDF to print. Check your printer's envelope setting and which way round the envelope goes in: printers differ.</p><div class="err s3" id="envErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('printer')}Make the PDF</button></div></form>`);
    const f = $('#envForm'), sync = () => { const lab = f.elements.size.value === 'label'; $('#envPos').classList.toggle('hidden', !lab); $('#envRet').classList.toggle('hidden', lab); };
    for (const r of f.querySelectorAll('input[name=size]')) r.onchange = sync; sync();
    f.onsubmit = async (ev) => {
      ev.preventDefault(); const size = f.elements.size.value, pos = Math.max(1, Math.min(21, Number(f.elements.pos.value) || 1));
      lsSet('envLast', { size, ret: f.elements.ret.checked, pos: size === 'label' ? (pos % 21) + 1 : pos }); // next time, the next label along
      try { await keep.letterEnvelope(Object.assign({ size, returnAddress: f.elements.ret.checked, position: pos }, src)); closeModal(); toast('✓ Opened the PDF: print it from there'); }
      catch (err) { $('#envErr').textContent = String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }
    };
  }
  // ---------- Find documents on this PC ----------
  const kb = (n) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  async function pcFind() {
    const P = await keep.scanPlaces(); state.pcf = { places: P.places, types: P.types, res: null };
    pcFindStart();
  }
  function pcFindStart() {
    const f = state.pcf;
    openModal(`<form class="dialog" id="pcfForm"><div class="dh"><h2>${icon('search')}Find documents on this PC</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">OpenSafe looks through the places you tick for document files and lists them for you to choose from. Nothing is added until you say, and nothing leaves this PC. It skips Windows' own folders, programs, and hidden and system folders.</p>
      <div class="section-title s3">Where to look</div>
      <div class="rows s3">${f.places.map((p, i) => `<label class="rowi"><input type="checkbox" name="pl" value="${i}" ${p.on ? 'checked' : ''}><span style="flex:1;min-width:0"><b>${esc(p.label)}</b> <span class="meta">${esc(p.path)}</span>${p.note ? `<div class="faint small">${esc(p.note)}</div>` : ''}</span></label>`).join('')}</div>
      <p class="s3" style="margin:4px 0 0"><button type="button" class="btn small" data-action="pcfPlace">${icon('plus')}Another folder or drive…</button></p>
      <div class="section-title s3">What to look for</div>
      <div class="rows s3">${f.types.map(t => `<label class="rowi"><input type="checkbox" name="ty" value="${esc(t.k)}" ${t.on ? 'checked' : ''}><span>${esc(t.label)}</span></label>`).join('')}</div>
      <div class="err s3" id="pcfErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('search')}Look</button></div></form>`);
    $('#pcfForm').onsubmit = async (ev) => {
      ev.preventDefault(); const fm = ev.target;
      f.places.forEach((p, i) => { p.on = fm.querySelector(`input[name=pl][value="${i}"]`).checked; });
      f.types.forEach(t => { t.on = fm.querySelector(`input[name=ty][value="${t.k}"]`).checked; });
      const paths = f.places.filter(p => p.on).map(p => p.path), types = f.types.filter(t => t.on).map(t => t.k);
      if (!paths.length) { $('#pcfErr').textContent = 'Tick at least one place.'; return; }
      if (!types.length) { $('#pcfErr').textContent = 'Tick at least one kind of file.'; return; }
      openModal(`<div class="dialog narrow"><div class="dh"><h2>${icon('search')}Looking…</h2></div><div class="db"><p id="pcfProg" class="shimmer">Starting…</p><p class="faint small" id="pcfAt"></p></div><div class="df"><button class="btn" data-action="pcfStop">Stop</button></div></div>`);
      let r; try { r = await keep.scanStart({ paths, types }); } catch (err) { closeModal(); toast('⚠ ' + String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); return; }
      f.res = r; f.hideHave = true; f.open = new Set();
      f.tick = new Set(r.files.filter(x => !x.have && !x.copyOf).map(x => x.path));
      pcFindResults();
    };
  }
  keep.onScanProgress((p) => {
    const el = $('#pcfProg'); if (!el) return;
    el.textContent = p.phase === 'looking' ? `Looked in ${p.folders.toLocaleString('en-GB')} folders · found ${p.found.toLocaleString('en-GB')} files` : p.phase === 'checking' ? `Checking which are already in OpenSafe: ${p.done} of ${p.of}` : `Adding: ${p.done} of ${p.of}`;
    const at = $('#pcfAt'); if (at) at.textContent = p.at || '';
  });
  function pcFindResults() {
    const f = state.pcf, r = f.res, files = r.files.filter(x => !(f.hideHave && x.have));
    const groups = new Map(); for (const x of files) { if (!groups.has(x.folder)) groups.set(x.folder, []); groups.get(x.folder).push(x); }
    const nHave = r.files.filter(x => x.have).length, nCopy = r.files.filter(x => x.copyOf && !x.have).length, ticked = files.filter(x => f.tick.has(x.path)).length;
    const row = (x) => `<label class="rowi pcfile"><input type="checkbox" data-action="pcfTick" data-p="${esc(x.path)}" ${f.tick.has(x.path) ? 'checked' : ''}><span style="flex:1;min-width:0"><b>${esc(x.name)}</b> <span class="meta">${esc(ukDate(x.mtime))} · ${kb(x.size)}</span>${x.have ? ` <span class="pill good">In OpenSafe: ${esc(x.have.title)}</span>` : x.copyOf ? ' <span class="pill">A copy of one above</span>' : x.cloud ? ' <span class="pill">OneDrive</span>' : ''}</span></label>`;
    const grp = ([name, list]) => { const on = list.filter(x => f.tick.has(x.path)).length, open = f.open.has(name);
      return `<div class="pcgroup"><div class="pcgh"><input type="checkbox" data-action="pcfTickFolder" data-f="${esc(name)}" ${on === list.length ? 'checked' : ''} ${on && on < list.length ? 'data-mixed="1"' : ''}><button type="button" class="linklike" data-action="pcfOpen" data-f="${esc(name)}">${icon(open ? 'down' : 'chevron')}<b>${esc(name)}</b></button><span class="meta">${on} of ${list.length} ticked</span></div>${open ? list.map(row).join('') : ''}</div>`; };
    openModal(`<div class="dialog wide" id="pcfRes"><div class="dh"><h2>${icon('search')}Found ${r.files.length.toLocaleString('en-GB')} file${r.files.length === 1 ? '' : 's'}</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">In ${r.folders.toLocaleString('en-GB')} folders${r.stopped ? ' (stopped before the end)' : ''}${r.more ? '; only the first 5,000 are listed, so look in fewer places at a time for the rest' : ''}. ${nHave ? `<b>${nHave}</b> already in OpenSafe. ` : ''}${nCopy ? `<b>${nCopy}</b> are copies of another file found. ` : ''}New ones are ticked; open a folder to see its files. Each goes into a folder in Documents named after where it was found.</p>
      ${nHave ? `<label class="switch s3"><input type="checkbox" data-action="pcfHide" ${f.hideHave ? 'checked' : ''}> Hide the ${nHave} already in OpenSafe</label>` : ''}
      <p class="s3" style="margin:0"><button type="button" class="btn small" data-action="pcfAll" data-on="1">Tick all</button> <button type="button" class="btn small" data-action="pcfAll" data-on="">Untick all</button></p>
      <div class="s3 pcgroups">${[...groups].map(grp).join('') || '<p class="meta">Nothing new found.</p>'}</div></div>
      <div class="df"><button type="button" class="btn" data-action="pcfBack">Look again</button><span class="spacer"></span><button type="button" class="btn" data-action="close">Cancel</button><button type="button" class="btn primary" data-action="pcfAdd" ${ticked ? '' : 'disabled'}>${icon('plus')}Add ${ticked.toLocaleString('en-GB')} ticked</button></div></div>`);
    for (const c of $$('#pcfRes [data-mixed]')) c.indeterminate = true;
  }
  // ---------- Read aloud: a bar at the bottom while it reads ----------
  function readBar(st) {
    let b = $('#readbar');
    if (!st.speaking) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('div'); b.id = 'readbar'; b.className = 'readbar'; document.body.append(b);
      const vs = window.ReadAloud.voices(), cur = window.ReadAloud.voice(), r = window.ReadAloud.rate();
      b.innerHTML = `<span class="rbic">${icon('volume')}</span><b id="rbTitle">Reading aloud</b>
        <button class="btn small" data-action="readPause" id="rbPause">${icon('pause')}Pause</button><button class="btn small" data-action="readStop">${icon('stop')}Stop</button>
        <select id="rbVoice" title="Voice (installed in Windows)">${vs.map(v => `<option value="${esc(v.voiceURI)}"${v.voiceURI === cur ? ' selected' : ''}>${esc(v.name.replace(/^Microsoft /, '').replace(/ - .*$/, ''))} (${esc(v.lang)})</option>`).join('')}</select>
        <select id="rbRate" title="Speed">${[[0.8, 'Slower'], [1, 'Normal'], [1.2, 'Faster'], [1.4, 'Fast']].map(([v, l]) => `<option value="${v}"${Math.abs(v - r) < 0.01 ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
      $('#rbVoice').onchange = (ev) => { window.ReadAloud.voice(ev.target.value); if (state.reading) window.ReadAloud.speak(state.reading.text); };
      $('#rbRate').onchange = (ev) => { window.ReadAloud.rate(Number(ev.target.value)); if (state.reading) window.ReadAloud.speak(state.reading.text); };
    }
    $('#rbTitle').textContent = state.reading ? `Reading: ${state.reading.title}` : 'Reading aloud';
    $('#rbPause').innerHTML = st.paused ? `${icon('play')}Carry on` : `${icon('pause')}Pause`;
  }
  if (window.ReadAloud) window.ReadAloud.onState((st) => { if (st.error) toast(`Reading stopped (${st.error}).`); if (!st.speaking) state.reading = null; readBar(st); });
  async function readAloud(title, text) {
    if (!window.ReadAloud) return toast('Reading aloud isn\'t available here.');
    state.reading = { title, text };
    const r = await window.ReadAloud.speak(text);
    if (!r.ok) { state.reading = null;
      if (r.why === 'novoice') openModal(`<div class="dialog narrow"><div class="dh"><h2>${icon('volume')}No voice to read with</h2></div><div class="db"><p>OpenSafe reads aloud with the voices installed in Windows, on this PC. None were found.</p><p>To add one: Windows <b>Settings → Time &amp; language → Speech</b>, then under <b>Manage voices</b> select <b>Add voices</b> and add <b>English (United Kingdom)</b>. Then close and reopen OpenSafe.</p></div><div class="df"><button class="btn primary" data-action="close">OK</button></div></div>`);
      else if (r.why === 'empty') toast('There are no words in this one to read yet.'); else toast('Reading aloud isn\'t available here.'); }
  }
  // ---------- Compare two letters ----------
  function cmpPick(id) {
    const e = libEntry(id); if (!e) return;
    const same = (x) => (e.caseName && x.caseName === e.caseName ? 2 : 0) + (e.from && x.from && x.from.toLowerCase() === e.from.toLowerCase() ? 1 : 0);
    const list = (state.snap.data.library || []).filter(x => x.id !== id && x.kind === 'document' && !x.call).sort((a, b) => same(b) - same(a) || onDate(b).localeCompare(onDate(a))).slice(0, 200);
    openModal(`<div class="dialog"><div class="dh"><h2>Compare "${esc(e.title)}" with…</h2></div><div class="db">
      <input class="s3" id="cmpQ" placeholder="Type to find a letter" autocomplete="off">
      <div class="rows s3" id="cmpList" style="max-height:50vh;overflow:auto">${list.map(x => `<button type="button" class="rowi" data-action="cmpOpen" data-a="${esc(id)}" data-b="${esc(x.id)}" data-q="${esc((x.title + ' ' + (x.from || '') + ' ' + (x.caseName || '')).toLowerCase())}"><span style="flex:1;min-width:0;text-align:left"><b>${esc(x.title)}</b> <span class="meta">${esc([x.sent ? 'You sent' : x.from, ukDate(onDate(x)), x.caseName].filter(Boolean).join(' · '))}</span></span>${same(x) ? `<span class="pill">${same(x) >= 2 ? 'Same case' : 'Same sender'}</span>` : ''}</button>`).join('') || '<p class="meta">No other letters yet.</p>'}</div>
      </div><div class="df"><button type="button" class="btn" data-action="close">Cancel</button></div></div>`);
    const q = $('#cmpQ'); q.focus(); q.oninput = () => { const v = q.value.trim().toLowerCase(); for (const b of $$('#cmpList [data-q]')) b.classList.toggle('hidden', !!v && !b.dataset.q.includes(v)); };
  }
  async function cmpLoad(a, b) {
    state.cmp = { a, b, data: null, same: false };
    go('compare');
    try { state.cmp.data = await keep.libCompare(a, b); } catch (err) { state.cmp.error = String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); }
    if (state.view === 'compare') render();
  }
  function viewCompare() {
    const c = state.cmp; if (!c) return '<div class="card empty">Choose two letters to compare: open a letter, then More → Compare with another letter.</div>';
    if (c.error) return `<div class="card empty">${esc(c.error)}</div>`;
    const d = c.data; if (!d) return '<div class="card empty"><span class="shimmer">Reading both letters…</span></div>';
    const ai = !!((state.snap.data.settings || {}).ai || {}).on;
    const head = (x, n) => `<div class="card cmpside"><span class="cmpno">${n}</span><div style="min-width:0"><a href="#" data-action="libOpen" data-lib="${esc(x.id)}"><b>${esc(x.title)}</b></a><div class="meta">${esc([x.from, ukDate(x.date), x.ref ? 'Ref ' + x.ref : '', x.caseName].filter(Boolean).join(' · '))}</div>${x.words ? '' : '<div class="err small">OpenSafe hasn\'t read any words in this one yet.</div>'}</div></div>`;
    const CH = { changed: ['Changed', 'warn'], 'only-a': ['Only in the older', ''], 'only-b': ['Only in the newer', ''], same: ['Same', 'good'] };
    const rows = d.rows.filter(r => c.same || r.change !== 'same'), nSame = d.rows.length - d.rows.filter(r => r.change !== 'same').length;
    const cell = (f) => f ? `<b class="${f.type === 'money' ? 'num' : ''}">${esc(f.shown)}</b><div class="meta cmpwords" title="${esc(f.sentence)}">${esc(f.sentence)}</div>` : '<span class="meta">—</span>';
    const pts = (x) => x.points.length ? `<ul class="kpts">${x.points.map(p => `<li class="kp-${p.kind}"><b>${esc(p.label)}${p.date ? ' ' + ukDate(p.date) : ''}:</b> ${esc(p.text.length > 220 ? p.text.slice(0, 220) + '…' : p.text)}</li>`).join('')}</ul>` : '<p class="meta">No key points read from this one.</p>';
    return `<div class="head"><button class="btn ghost" data-action="libOpen" data-lib="${esc(d.b.id)}">${icon('back')}Back to the letter</button><h1>Compare two letters</h1><span class="spacer"></span>
        <button class="btn" data-action="cmpSwap" title="Pick a different letter to compare with">${icon('columns')}Compare with another…</button>
        ${ai ? `<button class="btn primary" data-action="cmpAi">${icon('users')}Explain what changed</button>` : `<button class="btn" data-action="aiSetup" title="An AI on this PC that can explain the differences in plain words">${icon('users')}Set up the secretary to explain</button>`}</div>
      <div class="cmpgrid">${head(d.a, 1)}${head(d.b, 2)}</div>
      <div class="card"><h2>${icon('search')}Amounts and dates${d.rows.length ? ` <span class="faint small">${d.rows.filter(r => r.change === 'changed').length} changed</span>` : ''}</h2>
        <p class="muted small" style="margin-top:0">Every amount of money and date in each letter, paired up by the words just before it. This is done by matching words, not by reading for meaning, so check anything important against the letters themselves.</p>
        ${rows.length ? `<table class="list cmptable"><thead><tr><th style="width:110px"></th><th>1. Older</th><th>2. Newer</th></tr></thead><tbody>${rows.map(r => `<tr class="cmp-${r.change}"><td><span class="pill ${CH[r.change][1]}">${CH[r.change][0]}</span><div class="meta">${r.type === 'money' ? 'Money' : 'Date'}</div></td><td>${cell(r.a)}</td><td>${cell(r.b)}</td></tr>`).join('')}</tbody></table>` : `<p class="meta">${d.rows.length ? 'Nothing changed in the amounts and dates.' : 'No amounts of money or dates found in these letters.'}</p>`}
        ${nSame ? `<label class="switch" style="margin-top:8px"><input type="checkbox" data-action="cmpSame" ${c.same ? 'checked' : ''}> Show the ${nSame === 1 ? 'one that is' : nSame + ' that are'} the same</label>` : ''}</div>
      <div class="cmpgrid"><div class="card"><h2>${icon('list')}Key points: 1</h2>${pts(d.a)}</div><div class="card"><h2>${icon('list')}Key points: 2</h2>${pts(d.b)}</div></div>`;
  }
  // ---------- What I need to prove: the points of a case, and the letters that back each one up ----------
  const proofOf = (name) => JSON.parse(JSON.stringify((caseMetaOf(name) || {}).proof || []));
  async function proofPut(name, list, msg) { const r = await run(() => keep.proofSave(name, list), msg); if (r) await refresh(); return r; }
  /** The secretary's check of the evidence list: tick what to keep; notes go on the points, missing points are added. */
  async function proofCheckForm(name) {
    openModal(`<div class="dialog"><div class="dh"><h2>Checking: ${esc(name)}</h2></div><div class="db"><p class="s3 muted shimmer">${icon('users')} The secretary is reading your points and the letters… this can take a minute or two.</p></div><div class="df"><button type="button" class="btn" data-action="close">Cancel</button></div></div>`);
    let r; try { r = await keep.proofCheck(name); } catch (err) { if ($('.dialog .db')) $('.dialog .db').innerHTML = `<p class="err s3">${esc(String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))}</p>`; return; }
    if (!$('#modal') || $('#modal').classList.contains('hidden')) return;
    const list = proofOf(name), S = { strong: ['Looks strong', 'good'], some: ['Some evidence', ''], weak: ['Looks weak', 'warn'] };
    const pts = r.points.map((x, i) => { const p = list.find(q => q.id === x.id); if (!p) return ''; const note = [x.why, x.more && 'Could help: ' + x.more].filter(Boolean).join(' ');
      return `<label class="rowi" style="align-items:flex-start"><input type="checkbox" name="pt" value="${i}" ${x.more ? 'checked' : ''}><span style="flex:1;min-width:0"><b>${esc(p.text)}</b> ${x.strength ? `<span class="pill ${S[x.strength][1]}">${S[x.strength][0]}</span>` : ''}<div class="meta">${esc(x.why)}</div>${x.more ? `<div class="small"><b>Could help:</b> ${esc(x.more)}</div>` : ''}</span></label>`; }).join('');
    const miss = r.missing.map((x, i) => `<label class="rowi" style="align-items:flex-start"><input type="checkbox" name="mi" value="${i}"><span style="flex:1;min-width:0"><b>${esc(x.text)}</b>${x.why ? `<div class="meta">${esc(x.why)}</div>` : ''}</span></label>`).join('');
    openModal(`<form class="dialog" id="pcForm"><div class="dh"><h2>The secretary's check: ${esc(name)}</h2></div><div class="db">
      <p class="s3 muted" style="margin:0">From your points, the words you linked and ${r.sources.length} letter${r.sources.length === 1 ? '' : 's'} in the case. It's a second pair of eyes, not a verdict: it can get things wrong, and it can't say whether a claim will succeed.</p>
      <div class="section-title s3">Your points</div><div class="rows s3">${pts || '<p class="meta">Nothing to say about these.</p>'}</div>
      <p class="s3 faint small" style="margin:0">Ticked ones have the secretary's note added to the point's notes.</p>
      <div class="section-title s3">Points you might also need to show</div><div class="rows s3">${miss || '<p class="meta">None suggested.</p>'}</div>
      </div><div class="df"><button type="button" class="btn" data-action="close">Close</button><button class="btn primary" type="submit">Keep the ticked ones</button></div></form>`);
    $('#pcForm').onsubmit = async (ev) => {
      ev.preventDefault(); const f = ev.target, cur = proofOf(name), stamp = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      for (const i of [...f.querySelectorAll('input[name=pt]:checked')].map(x => +x.value)) { const x = r.points[i], p = cur.find(q => q.id === x.id); if (!p) continue;
        const note = `Secretary (${stamp}): ${[x.why, x.more && 'Could help: ' + x.more].filter(Boolean).join(' ')}`; p.notes = [p.notes, note].filter(Boolean).join('\n').slice(0, 2000); }
      for (const i of [...f.querySelectorAll('input[name=mi]:checked')].map(x => +x.value)) cur.push({ text: r.missing[i].text, notes: r.missing[i].why ? `Secretary: ${r.missing[i].why}` : '', links: [] });
      closeModal(); await proofPut(name, cur, '✓ Kept');
    };
  }
  function proofWire() {
    const f = $('#pfAdd'); if (!f || f.dataset.wired) return; f.dataset.wired = '1';
    f.onsubmit = async (ev) => { ev.preventDefault(); const name = state.caseName, t = f.elements.text.value.trim(); if (!t) return;
      const list = proofOf(name); list.push({ text: t, notes: '', links: [] }); await proofPut(name, list, '✓ Point added'); const n = $('#pfAdd'); if (n) n.elements.text.focus(); };
  }
  function proofHtml(name) {
    const list = proofOf(name), lib = new Map((state.snap.data.library || []).map(e => [e.id, e])), backed = list.filter(p => p.links.some(l => lib.has(l.id))).length;
    const finds = state.proofFinds || {};
    const card = (p, i) => {
      const links = p.links.filter(l => lib.has(l.id)), f = finds[p.id];
      return `<div class="card proofpt${links.length ? '' : ' gap'}"><div class="pfhead"><span class="pfno">${i + 1}</span><div style="flex:1;min-width:0"><b>${esc(p.text)}</b>${p.notes ? `<div class="meta">${esc(p.notes)}</div>` : ''}</div>
          <span class="pill ${links.length ? 'good' : 'warn'}">${links.length ? `${icon('check')}${links.length} letter${links.length === 1 ? '' : 's'}` : 'No evidence yet'}</span>
          ${dd('', [{ label: 'Edit the point…', action: 'proofEdit', data: { case: name, id: p.id }, icon: 'edit' }, { label: 'Move up', action: 'proofMove', data: { case: name, id: p.id, n: '-1' }, icon: 'up' }, { label: 'Move down', action: 'proofMove', data: { case: name, id: p.id, n: '1' }, icon: 'down' }, '-', { label: 'Delete the point', action: 'proofDel', data: { case: name, id: p.id }, icon: 'trash' }], { iconName: 'more', title: 'More' })}</div>
        ${links.map(l => { const e = lib.get(l.id); return `<div class="pflink"><a href="#" data-action="libOpen" data-lib="${esc(e.id)}"><b>${esc(e.title)}</b></a> <span class="meta">${esc([e.sent ? 'You sent' : e.from, ukDate(onDate(e))].filter(Boolean).join(' · '))}</span>${l.quote ? `<blockquote>${esc(l.quote)}</blockquote>` : ''}<button class="btn ghost small" data-action="proofUnlink" data-case="${esc(name)}" data-id="${esc(p.id)}" data-lib="${esc(e.id)}" title="Take this letter off the point">${icon('trash')}</button></div>`; }).join('')}
        <div class="pfacts"><button class="btn small" data-action="proofLink" data-case="${esc(name)}" data-id="${esc(p.id)}">${icon('plus')}Link a letter…</button><button class="btn small" data-action="proofFind" data-case="${esc(name)}" data-id="${esc(p.id)}">${icon('search')}Find letters that might show it</button></div>
        ${f ? `<div class="pffind"><div class="pffh"><span class="meta">Passages in this case that might show it (by their words${(state.snap.data.settings.ai || {}).meaning ? ' and meaning' : ''}); check each one:</span><button class="btn ghost small" data-action="proofFindClose" data-id="${esc(p.id)}">Close</button></div>${f.loading ? '<span class="meta">Looking…</span>' : f.hits.length ? f.hits.map(h => `<div class="pflink"><a href="#" data-action="libOpen" data-lib="${esc(h.id)}"><b>${esc(h.title)}</b></a> <span class="meta">${esc([h.from, ukDate(h.date)].filter(Boolean).join(' · '))}</span><blockquote>${esc(h.passage)}</blockquote>${p.links.some(l => l.id === h.id) ? '<span class="pill good">Linked</span>' : `<button class="btn small" data-action="proofUse" data-case="${esc(name)}" data-id="${esc(p.id)}" data-lib="${esc(h.id)}" data-q="${esc(h.passage)}">${icon('plus')}Link, with these words</button>`}</div>`).join('') : '<span class="meta">Nothing in this case matches. Try other words in the point, or link a letter yourself.</span>'}</div>` : ''}
      </div>`;
    };
    return `<div class="proof">
      <p class="muted" style="margin:0 0 8px">The points you need to show, for a tribunal, a review, a complaint or your MP, and the letters that back each one up, with the words that show it. ${list.length ? `<b>${backed} of ${list.length}</b> backed up${list.length - backed ? `; <b>${list.length - backed}</b> still need${list.length - backed === 1 ? 's' : ''} evidence` : ''}. It can go at the front of the case's bundle (Print or PDF → Bundle PDF).` : ''}</p>
      ${list.length ? `<p style="margin:-2px 0 10px">${((state.snap.data.settings || {}).ai || {}).on ? `<button class="btn" data-action="proofCheck" data-case="${esc(name)}">${icon('users')}What am I missing?</button> <span class="faint small">The secretary reads your points, the linked letters and the case, and says which points look weak and what else could help.</span>` : `<a href="#" data-action="aiSetup">Set up the secretary</a> <span class="faint small">to have it check this list for weak points and anything missing.</span>`}</p>` : ''}
      ${list.map(card).join('')}
      <form class="card pfadd" id="pfAdd"><input name="text" maxlength="500" placeholder="A point to prove, e.g. My income is my pension, not my Army salary" required><button class="btn primary" type="submit">${icon('plus')}Add</button></form></div>`;
  }
  // ---------- the case's story, written by the secretary: where we are, what needs doing, and how it got here, with links ----------
  function caseStoryHtml(name, list) {
    const m = caseMetaOf(name) || {}, st = m.story, ai = (state.snap.data.settings.ai || {}).on;
    const busy = state.storyBusy === name.toLowerCase();
    const sp = busy && state.storyProg && state.storyProg.name.toLowerCase() === name.toLowerCase() ? Math.round(state.storyProg.pct * 100) : 0;
    const bar = busy ? `<div class="sprog" data-p="${sp}"><div class="pbar"><div class="pfill" style="width:${sp}%"></div></div><span class="ptext faint small">${esc(sp && state.storyProg.text || 'The secretary is reading the case…')} ${sp}%</span><span class="faint small"> You can carry on using OpenSafe.</span></div>` : '';
    if (!st) return `<div class="card cstory empty-story">${icon('users')}<div><b>The story of this case</b><p class="muted small" style="margin:2px 0 0">The secretary reads everything in the case (letters, emails, phone calls and your replies) and writes where things stand, what needs doing and by when, and the story so far, with a link to each one it uses.</p></div>
      <button class="btn primary" data-action="caseStory" data-case="${esc(name)}" ${busy || !list.length ? 'disabled' : ''}>${busy ? 'Writing…' : 'Write the story'}</button>${!ai ? '<span class="faint small">Set up the secretary in Settings first.</span>' : ''}${bar}</div>`;
    const byN = new Map((st.items || []).map(x => [x.n, x.id]));
    const ref = (t) => esc(t).replace(/\[(\d+)\]/g, (m, d) => { const id = byN.get(Number(d)), e = id && libEntry(id); return e ? `<a href="#" class="sref" data-action="libOpen" data-lib="${esc(id)}" title="${esc(e.title + (e.from ? ' · ' + e.from : '') + ' · ' + ukDate(onDate(e)))}">${icon(e.call ? 'phone' : isMail(e) ? 'mail' : e.sent ? 'upload' : 'letter')}${d}</a>` : ''; });
    const refList = (a) => (a || []).map(n => ref(`[${n}]`)).join('');
    const newer = list.length - (st.count || 0), changed = newer > 0 || (list.length && list[list.length - 1].id !== st.lastId);
    const today = new Date().toISOString().slice(0, 10);
    const open = state.storyOpen === undefined ? true : state.storyOpen;
    return `<div class="card cstory">
      <div class="csh">${icon('users')}<b>Where we are</b><span class="spacer"></span><span class="faint small">Written ${ukDate(st.at.slice(0, 10))}${changed ? ` · <b>${newer > 0 ? `${newer} new item${newer === 1 ? '' : 's'}` : 'changed'} since</b>` : ''}</span>
        <button class="btn small${changed ? ' primary' : ''}" data-action="caseStory" data-case="${esc(name)}" ${busy ? 'disabled' : ''}>${busy ? 'Writing…' : changed ? 'Update the story' : 'Write it again'}</button></div>${bar}
      ${st.where ? `<p class="cswhere">${ref(st.where)}</p>` : ''}
      ${st.todo.length ? `<div class="csl"><b>What needs doing</b><ul class="cstodo">${st.todo.map((t, i) => `<li class="${t.done ? 'done' : ''}"><label><input type="checkbox" data-storytodo="${i}" data-case="${esc(name)}" ${t.done ? 'checked' : ''}> <span>${esc(t.what)}</span></label>
          <span class="csmeta">${t.who === 'them' ? '<span class="pill">Them</span>' : ''}${t.by ? `<span class="pill ${t.by < today && !t.done ? 'bad' : 'warn'}">${icon('calendar')}By ${ukDate(t.by)}</span>` : ''}${refList(t.refs)}
          ${t.done ? '' : `<button class="btn small ghost" data-action="storyStep" data-case="${esc(name)}" data-i="${i}" title="Add to the case's Plan as a step">${icon('check')}Add as a step</button>`}</span></li>`).join('')}</ul></div>` : ''}
      ${st.waiting.length ? `<div class="csl"><b>Waiting for</b><ul class="cswait">${st.waiting.map(w => `<li><span>${esc(w.what)}</span> <span class="csmeta">${w.since ? `<span class="faint small">since ${ukDate(w.since)}</span>` : ''}${refList(w.refs)}</span></li>`).join('')}</ul></div>` : ''}
      ${st.story ? `<details class="csstory" ${open ? 'open' : ''} data-storyopen="1"><summary><b>The story so far</b></summary>${st.story.split(/\n+/).filter(Boolean).map(p => `<p>${ref(p)}</p>`).join('')}</details>` : ''}
      <p class="faint small" style="margin:6px 0 0">Written by the secretary on this PC from the ${st.count} item${st.count === 1 ? '' : 's'} in the case. Each number opens the letter, email or call it comes from: check anything important there.</p></div>`;
  }
  function viewCase() {
    const name = state.caseName || '';
    const list = libEntries('document').concat(libEntries('data')).filter(e => (e.caseName || '').toLowerCase() === name.toLowerCase())
      .sort((a, b) => (onDate(a) + a.createdAt).localeCompare(onDate(b) + b.createdAt));
    const c = (state.snap.data.libCases || []).find(x => x.name.toLowerCase() === name.toLowerCase());
    const ids = JSON.stringify(list.map(e => e.id));
    let lastYear = '';
    return `<div class="backline"><button class="btn ghost" data-nav="cases">${icon('back')}Cases</button></div><div class="head"><h1>${esc(name)}</h1><span class="sub">${(n => `${n} letter${n === 1 ? '' : 's'}`)(list.filter(x => !x.call).length)}${list.some(x => x.call) ? ` · ${list.filter(x => x.call).length} call${list.filter(x => x.call).length === 1 ? '' : 's'}` : ''}${c && c.refs.length ? ' · Ref ' + esc(c.refs.join(', ')) : ''}</span><span class="spacer"></span>${pinBtn('case', name)}
        ${dd('Secretary', [{ label: (caseMetaOf(name) || {}).story ? 'Update the story' : 'Write the story of this case', action: 'caseStory', data: { case: name }, icon: 'edit' }, { label: 'Find more for this case and others…', action: 'casesFind', icon: 'users' }, { label: 'Get ready for a phone call…', action: 'callPrep', data: { case: name }, icon: 'phone' }, state.callSheet && state.callSheet.caseName === name && { label: 'Show the last call sheet', action: 'cpShow', icon: 'list' }, '-', { label: 'Ask about this case…', action: 'libAsk', data: { case: name }, icon: 'search' }, { label: 'Brief me on this case', action: 'aiCase', data: { case: name, mode: 'caseBrief' }, icon: 'clipboard' }, { label: 'What should I do next?', action: 'aiCase', data: { case: name, mode: 'caseNext' }, icon: 'check' }], { iconName: 'users', title: 'Secretary: an AI on this PC that reads your papers' })}
        ${dd('Print or PDF', [{ label: 'Bundle PDF of the case…', action: 'libBundle', data: { ids }, icon: 'printer' }, { label: 'Summary & chronology PDF…', action: 'libCasePdf', icon: 'file' }], { iconName: 'printer', title: 'Print or PDF' })}
        ${dd('More', [{ label: 'Edit case: name, aim and notes…', action: 'libCaseEdit', icon: 'edit' }, '-', { label: 'Start a complaint…', action: 'libComplaintNew', icon: 'alert' }, { label: 'Subject access request…', action: 'libSarNew', icon: 'mail' }, { label: 'Draft a statement…', action: 'libStatementNew', icon: 'file' }, { label: 'Write a letter in this case…', action: 'libLetterNew', icon: 'edit' }, { label: 'Log a phone call…', action: 'libCallNew', icon: 'phone' }, { label: 'Add documents to this case…', action: 'libCaseAdd', icon: 'plus' }, '-', { label: 'Rename case…', action: 'libCaseEdit', icon: 'edit' }, { label: 'Delete case…', action: 'libCaseDelete', icon: 'trash', danger: true }])}</div>
      ${caseSummaryHtml(name)}
      ${caseStoryHtml(name, list)}
      <div class="seg casetabs" role="tablist"><button class="${!['chron', 'plan', 'proof'].includes(state.caseTab) ? 'on' : ''}" data-action="caseTab" data-v="time">${icon('calendar')}Timeline</button><button class="${state.caseTab === 'chron' ? 'on' : ''}" data-action="caseTab" data-v="chron">${icon('sheet')}Chronology</button><button class="${state.caseTab === 'plan' ? 'on' : ''}" data-action="caseTab" data-v="plan" title="Mind map, pros and cons, steps and budget for this case">${icon('mindmap')}Plan${(p => p && p.tasks.length ? ` (${p.tasks.filter(k => k.done).length}/${p.tasks.length})` : '')((caseMetaOf(name) || {}).plan)}</button><button class="${state.caseTab === 'proof' ? 'on' : ''}" data-action="caseTab" data-v="proof" title="The points you need to show, and the letters that back each one up">${icon('check')}What I need to prove${(p => p.length ? ` (${p.filter(x => x.links.length).length}/${p.length})` : '')((caseMetaOf(name) || {}).proof || [])}</button></div>
      ${state.caseTab === 'proof' ? proofHtml(name) : ''}
      ${state.caseTab === 'plan' ? `<div class="caseplan">${dd('Ask about the plan', [{ label: 'What am I missing?', action: 'planAiWin', data: { kind: 'planReview' }, icon: 'alert' }, { label: 'What should I do next on the plan?', action: 'planAiWin', data: { kind: 'planNext' }, icon: 'check' }], { iconName: 'users', title: 'Secretary: an AI on this PC' })}<button class="btn" data-action="planPdf">${icon('printer')}PDF of the plan…</button><button class="btn" data-action="planCopy">${icon('copy')}Copy as text</button></div>${planHtml({ caseName: name }, name)}` : ''}
      ${state.caseTab === 'chron' ? caseChronHtml(name) : ''}
      ${['plan', 'proof'].includes(state.caseTab) ? '' : complaintsHtml(name)}
      ${['plan', 'proof'].includes(state.caseTab) ? '' : caseMoneyHtml(name)}
      ${['chron', 'plan', 'proof'].includes(state.caseTab) ? '' : !list.length ? '<div class="card empty">Nothing in this case yet. Add letters with <b>More → Add documents to this case…</b>, log a call, or write a letter in it.</div>' : `<div class="timeline">${list.map(e => {
        const d = onDate(e), y = d.slice(0, 4);
        const yr = y !== lastYear ? `<div class="tyear">${esc(y)}</div>` : ''; lastYear = y;
        return `${yr}<div class="titem ${e.call ? 'call' : e.sent ? 'sent' : 'recv'}" data-action="libOpen" data-lib="${esc(e.id)}">
          <div class="tdot">${icon(e.call ? 'phone' : e.sent ? 'upload' : 'download')}</div>
          <div class="tcard card"><div class="tmeta">${dateHtml(e)}${e.call && e.call.time ? ' ' + esc(e.call.time) : ''} · ${e.call ? `<b>Phone call</b>${e.call.direction === 'in' ? ' from ' : ' to '}${esc(e.from || '')}${e.call.person ? ` (${esc(e.call.person)})` : ''}${e.call.minutes ? ` · ${e.call.minutes} min` : ''}` : e.sent ? `<b>Sent</b>${e.from ? ' to ' + esc(e.from) : ''}${e.posting && e.posting.method ? ` · ${esc(e.posting.method)}` : ''}${e.posting && e.posting.deliveredOn ? ` · delivered ${ukDate(e.posting.deliveredOn)}` : ''}` : `<b>Received</b>${e.from ? ' from ' + esc(e.from) : ''}`}</div>
            <div><b>${esc(e.title)}</b> ${replyPill(e)} ${e.actBy && !e.actDone ? `<span class="pill ${e.actBy < new Date().toISOString().slice(0, 10) ? 'bad' : 'warn'}">${icon('calendar')}${e.call ? 'Promised by' : 'Reply by'} ${ukDate(e.actBy)}</span>` : ''}</div>
            ${e.ref ? `<div class="meta">${e.call ? 'Call ref' : 'Ref'} ${esc(e.ref)}</div>` : ''}${e.call && e.call.promise ? `<div class="meta">Promised: ${esc(e.call.promise)}</div>` : ''}${e.notes ? `<div class="meta snippet">${esc(e.notes)}</div>` : ''}
            ${(e.points || []).some(p => !p.hidden) ? `<ul class="kpts">${e.points.filter(p => !p.hidden).map(p => `<li class="kp-${p.kind}"><b>${esc(p.label)}${p.date ? ' ' + ukDate(p.date) : ''}:</b> ${esc(p.text.length > 220 ? p.text.slice(0, 219) + '…' : p.text)} <button class="linkbtn faint" data-action="kpHide" data-lib="${esc(e.id)}" data-key="${esc(p.key)}" title="Hide this point: it's wrong or doesn't matter">Hide</button></li>`).join('')}</ul>` : ''}</div></div>`;
      }).join('')}</div>`}`;
  }
  function libListHtml(kind) {
    const list = libFiltered(kind);
    if (!list.length) return `<div class="card empty">${state.lf.q ? `Nothing matches "<b>${esc(state.lf.q)}</b>".` : 'Nothing matches.'}</div>`;
    state.libPick = state.libPick || new Set();
    for (const id of [...state.libPick]) if (!libEntry(id) || libEntry(id).kind !== kind) state.libPick.delete(id);
    const allOn = list.length && list.every(e => state.libPick.has(e.id));
    return libSelBar(kind) + `<div class="card" style="padding:0"><table class="list libtable"><thead><tr><th style="width:34px"><input type="checkbox" data-action="libSelAll" title="Select all shown" ${allOn ? 'checked' : ''}></th><th style="width:64px"></th><th>Title</th><th>${kind === 'document' ? 'Type' : 'Folder'}</th><th>From</th><th>Date</th><th class="r">Files</th></tr></thead><tbody>
      ${list.map(e => {
        const hit = state.libHits && state.libHits.get(e.id);
        const due = e.actBy && !e.actDone ? `<span class="pill ${e.actBy < new Date().toISOString().slice(0, 10) ? 'bad' : 'warn'}">${icon('calendar')}Reply by ${ukDate(e.actBy)}</span>` : '';
        const sg = e.suggest || {};
        const exp = e.expires && !e.renewed ? (() => { const n = Math.round((Date.parse(e.expires) - Date.parse(new Date().toISOString().slice(0, 10))) / 864e5); return `<span class="pill ${n < 0 ? 'bad' : n <= 60 ? 'warn' : ''}">${icon('calendar')}${n < 0 ? 'Ran out' : 'Runs out'} ${ukDate(e.expires)}</span>`; })() : '';
        const sug = (sg.assetId ? `<span class="pill sug" title="${esc(sg.assetWhy || '')}. Open it to check and use it.">${icon('box')}${esc(sg.assetName || 'Item')}?</span> ` : '') + (sg.expires ? `<span class="pill sug" title="Read from it. Open it to check and use it.">${icon('calendar')}Runs out ${ukDate(sg.expires)}?</span> ` : '') + (sg.actBy ? `<span class="pill sug" title="Read from the letter. Open it to check and use it.">${icon('calendar')}Reply by ${ukDate(sg.actBy)}?</span>` : '') + (sg.caseName ? ` <span class="pill sug" title="${esc(sg.caseWhy || '')}. Open it to check and use it.">${icon('folder')}${esc(sg.caseName)}?</span>` : '');
        return `<tr data-action="libOpen" data-lib="${esc(e.id)}" draggable="true" class="${state.libPick.has(e.id) ? 'sel' : ''}"><td><input type="checkbox" data-action="libSelBox" data-lib="${esc(e.id)}" ${state.libPick.has(e.id) ? 'checked' : ''} aria-label="Select"></td><td>${libThumb(e)}</td>
          <td><b>${esc(e.title)}</b> ${e.inVault ? `<span class="pill vault">${icon('lock')}Vault</span>` : ''} ${e.onPhone ? `<span class="pill" title="A copy goes in the inventory file for your phone">${icon('phone')}Phone</span>` : ''} ${due}${exp}${sug}
            ${replyPill(e)}${e.caseName ? ` <span class="pill case" data-action="libCaseOpen" data-case="${esc(e.caseName)}" title="Open the case">${icon('folder')}${esc(e.caseName)}</span>` : ''}
            ${e.ref ? `<div class="meta">Ref ${esc(e.ref)}</div>` : ''}${hit ? `<div class="meta snippet">…${esc(hit)}…</div>` : ''}</td>
          <td class="meta">${kind === 'document' ? esc(e.docType) : e.folder ? esc(e.folder) : `<span class="faint">${esc(fileKind((e.files[0] || { name: '' }).name)[0])}</span>`}</td>
          <td class="meta">${e.sent ? `<span class="faint">To</span> ` : ''}${esc(e.from || '')}</td>
          <td class="meta nowrap">${dateHtml(e)}</td>
          <td class="r meta nowrap">${e.files.length || ''}${e.textPending ? ` <span class="faint" title="Reading the words">…</span>` : ''}${e.files.length ? ` <span class="dragout" draggable="true" data-dragout="${esc(e.id)}" title="Drag ${e.files.length === 1 ? 'the file' : 'its ' + e.files.length + ' files'} to your desktop, a folder or an email to copy ${e.files.length === 1 ? 'it' : 'them'} there">${icon('download')}</span>` : ''}</td></tr>`;
      }).join('')}</tbody></table></div>`;
  }
  function savedBarHtml(kind) {
    const f = state.lf || {};
    const saved = (state.snap.data.savedSearches || []).filter(x => x.kind === kind), active = !!(f.q || Object.keys(f).some(k => k !== 'sort' && k !== 'q' && f[k]));
    return saved.length || active ? `<div class="savedbar">${saved.length ? `<span class="meta">${icon('search')}Saved:</span>${saved.map(x => `<span class="savedchip${state.lfSaved === x.id ? ' on' : ''}"><button type="button" data-action="ssOpen" data-id="${esc(x.id)}" title="${esc([x.q && `"${x.q}"`, ...Object.entries(x.f).filter(([k]) => k !== 'sort').map(([k, v]) => `${k}: ${v}`)].filter(Boolean).join(', '))}">${esc(x.name)}</button><button type="button" class="x" data-action="ssDel" data-id="${esc(x.id)}" title="Delete this saved search" aria-label="Delete ${esc(x.name)}">×</button></span>`).join('')}` : ''}
        ${active ? `${state.lfSaved ? '' : `<button type="button" class="btn small" data-action="ssSave">${icon('plus')}Save this search…</button>`}<button type="button" class="btn small ghost" data-action="ssClear">Clear</button>` : ''}</div>` : '';
  }
  function refreshLibList() { const kind = LIB[state.view] && LIB[state.view].kind;
    if (state.view === 'files' && state.mailTab !== 'other') { const ml = $('#mailList'); if (ml) { const th = mailThreads(); ml.innerHTML = mailListHtml(th); a11y(ml); } if ($('#savedBar')) $('#savedBar').innerHTML = savedBarHtml(kind); return; }
    if (kind && $('#libList')) { $('#libList').innerHTML = libListHtml(kind); loadLibThumbs(); } if (kind && $('#savedBar')) $('#savedBar').innerHTML = savedBarHtml(kind); }
  let libSearchTimer = null;
  function wireLibrary() {
    const kind = LIB[state.view].kind;
    const q = $('#libQ');
    if (q) q.oninput = () => {
      clearTimeout(libSearchTimer);
      libSearchTimer = setTimeout(async () => {
        state.lf.q = q.value.trim(); state.lfSaved = '';
        if (!state.lf.q) state.libHits = null;
        else { const r = await keep.libSearch(kind, state.lf.q).catch(() => []); state.libHits = new Map(r.map(x => [x.id, x.snippet])); }
        refreshLibList();
      }, 200);
    };
    wireLibDrop($('#libDrop') || $('#libList'), kind, '');
    loadLibThumbs();
  }
  function wireLibDrop(z) {
    if (!z) return; // the files themselves are added by the page-wide drop handler (see events)
    z.ondragover = (e) => { e.preventDefault(); z.classList.add('over'); };
    z.ondragleave = () => z.classList.remove('over');
    z.addEventListener('drop', () => z.classList.remove('over'));
  }
  async function libAfterAdd(r, kind, entryId) {
    if (!r) return;
    const sk = (r.skipped || []).length ? ` Skipped ${r.skipped.length} already in OpenSafe.` : '';
    if (r.errors.length) toast(`Added ${r.added}.${sk} Not added: ${r.errors.join('; ')}`, 8000);
    else if (r.added) toast(`✓ Added ${r.added} file${r.added === 1 ? '' : 's'}.${sk}`, sk ? 5000 : 3000);
    else if (sk) toast(sk.trim(), 4000);
    await refresh();
    // a new document: open it and ask for its details
    if (!entryId && kind === 'document' && r.ids.length === 1) { go('libitem', { libId: r.ids[0] }); libForm(libEntry(r.ids[0]), true); }
    else if (!entryId && r.ids.length && state.view !== libKindPage(kind)) go(libKindPage(kind));
  }

  function viewLibItem() {
    const e = libEntry(state.libId);
    if (!e) return `<div class="head"><button class="btn ghost" data-nav="docs">${icon('back')}Back</button></div><div class="card empty">This has been deleted, or it's in the vault and the vault is locked.</div>`;
    const L = LIB[libKindPage(e.kind)];
    // the file shown in the preview box: the one clicked last, or the first that can be previewed
    state.libSel = state.libSel || {};
    const sel = e.files.find(x => x.id === state.libSel[e.id]) || e.files.find(x => previewable(x.name)) || e.files[0];
    const first = sel;
    let big = '';
    if (sel && previewable(sel.name)) big = `<div class="libbigwrap" data-action="libFileView" data-file="${esc(sel.id)}" title="Click to read it">${state.libThumbs[sel.id] ? `<img class="libbig" src="${state.libThumbs[sel.id]}" alt="">` : `<div class="libbig ph" data-libthumb="${esc(e.id)}" data-libfile="${esc(sel.id)}">${icon('file')}</div>`}</div>`;
    else if (sel && /\.eml$/i.test(sel.name)) big = `<pre class="libtext libmsg libprevmsg" id="libMsg" data-action="libFileView" data-file="${esc(sel.id)}" title="Click to read it">Loading…</pre>`;
    else if (sel) big = `<div class="libbig ph libnoprev" data-action="libFileView" data-file="${esc(sel.id)}" title="Click to read it">${icon(fileKind(sel.name)[1])}<span>${esc(fileKind(sel.name)[0])}: no preview picture</span></div>`;
    const row = (label, v) => v ? `<div class="lkv"><span class="k">${label}</span><span class="v">${v}</span></div>` : '';
    const today = new Date().toISOString().slice(0, 10);
    const filesHtml = () => `      <div class="card" id="libFiles"><h2>${icon('file')}Files <span class="faint">(${e.files.length})</span></h2>
        ${e.files.length ? `<div class="rows">${e.files.map(x => { const k = fileKind(x.name); return `<div class="rowi libfile ${x.id === sel.id ? 'on' : ''}" data-libsel="${esc(x.id)}" title="Click to preview, double-click to open. Drag the arrow to your desktop or a folder to copy it there.">${icon(k[1])}<span style="flex:1;min-width:0"><b class="ell">${esc(x.name)}</b><div class="meta">${k[0]} · ${fileSize(x.size || 0)} · ${(e.textByFile || {})[x.id] !== undefined ? '' : ''}<span data-textstate="${esc(x.id)}">${libTextState(e, x)}</span></div></span><span class="dragout" draggable="true" data-dragout="${esc(e.id)}" data-file="${esc(x.id)}" title="Drag to your desktop, a folder or an email to copy this file there">${icon('download')}</span>
          <button class="btn small primary" data-action="libFileView" data-file="${esc(x.id)}">${icon('file')}View</button>
          <span class="menuwrap"><button class="btn small" data-action="moreMenu">${icon('more')}</button><div class="menu hidden">
            <button data-action="libFileOpen" data-file="${esc(x.id)}">${icon('upload')}Open in another app</button>
            <button data-action="libFileCopy" data-file="${esc(x.id)}">${icon('download')}Save a copy…</button>
            ${/\.pdf$/i.test(x.name) ? `<button data-action="libFormFill" data-file="${esc(x.id)}">${icon('edit')}Fill in this form…</button>` : ''}
            <button data-action="libFileText" data-file="${esc(x.id)}">${icon('search')}Show the words found</button>
            <button data-action="libFileRemove" data-file="${esc(x.id)}" class="danger">${icon('trash')}Remove this file</button></div></span></div>`; }).join('')}</div>` : '<p class="muted">No files.</p>'}
        <div class="drop" id="libDrop2">Drag more files anywhere on this page, or <a href="#" data-action="libAddMore">choose files…</a>${e.kind === 'document' ? ' (for example the other pages of the letter)' : ''}</div></div>`;
    return `<div class="head"><button class="btn ghost" data-nav="${libKindPage(e.kind)}">${icon('back')}${L.title}</button><span class="spacer"></span>${pinBtn('lib', e.id)}
      ${dd('Secretary', [{ label: e.kind === 'document' ? 'Explain this letter' : 'Explain this', action: 'aiExplain', data: { id: e.id }, icon: 'search' }, e.kind === 'document' && !e.sent && !e.call && { label: 'Draft a reply…', action: 'aiReply', data: { id: e.id }, icon: 'edit' }, e.caseName && '-', e.caseName && { label: `Brief me on "${e.caseName}"`, action: 'aiCase', data: { case: e.caseName, mode: 'caseBrief' }, icon: 'clipboard' }], { iconName: 'users', title: 'Secretary: an AI on this PC that reads your papers' })}
      <span class="menuwrap"><button class="btn" data-action="moreMenu">${icon('more')}More</button><div class="menu hidden">
        ${state.snap.security.vault.unlocked ? `<button data-action="libVault" data-to="${e.inVault ? '' : '1'}">${icon(e.inVault ? 'unlock' : 'lock')}${e.inVault ? 'Move out of the vault' : 'Move into the vault'}</button>` : state.snap.security.vault.exists ? '' : ''}
        ${e.statement ? `<button data-action="libStatementEdit">${icon('edit')}Change this statement…</button>` : ''}
        ${e.files.some(f => /\.(eml|msg)$/i.test(f.name)) ? `<button data-action="libOrderItems">${icon('box')}Make items from this order…</button>` : ''}
        ${e.reply ? `<button data-action="envForm" data-id="${esc(e.id)}">${icon('mail')}Print an envelope or label…</button>` : ''}
        ${e.reply ? `<button data-action="libLetterEdit">${icon('edit')}Change this letter…</button>` : e.statement ? '' : !e.sent ? `<button data-action="libLetterReply">${icon('edit')}Write a reply…</button>` : ''}
        ${e.kind === 'document' && !e.sent && !e.call ? ((e.points || []).length ? `<button data-action="kpMode" data-lib="${esc(e.id)}" data-v="off">${icon('search')}Don't read key points from this</button>` : `<button data-action="kpMode" data-lib="${esc(e.id)}" data-v="on">${icon('search')}Read key points from this</button>`) : ''}
        <button data-action="readLetter" data-id="${esc(e.id)}">${icon('volume')}Read it aloud</button>
        ${e.kind === 'document' && !e.call ? `<button data-action="cmpPick" data-id="${esc(e.id)}">${icon('columns')}Compare with another letter…</button>` : ''}
        <button data-action="libOnPhone" data-ids="${esc(JSON.stringify([e.id]))}" data-on="${e.onPhone ? '' : '1'}">${icon('phone')}${e.onPhone ? 'Take off my phone' : 'Keep a copy on my phone'}</button>
        <button data-action="libBundle" data-ids="${esc(JSON.stringify([e.id]))}">${icon('printer')}Make a PDF with contents page…</button>
        <button data-action="libDel" class="danger">${icon('trash')}Delete</button></div></span>
      <button class="btn primary" data-action="libEdit">${icon('edit')}Edit details</button></div>
    <div class="dhead libhead"><div><div class="meta">${esc(e.kind === 'document' ? e.docType : isMail(e) ? 'Email' : (e.folder || 'Emails › Other files'))}${e.from ? (e.sent ? ' · to ' : ' · ') + esc(e.from) : ''}</div><h1 style="margin:2px 0 6px">${esc(e.title)}</h1>
      <div>${e.inVault ? `<span class="pill vault">${icon('lock')}Vault</span> ` : ''}${e.onPhone ? `<span class="pill">${icon('phone')}On my phone</span> ` : ''}${e.sent ? `<span class="pill">${icon('upload')}Sent by me</span> ${replyPill(e)} ` : ''}${e.caseName ? `<span class="pill case" data-action="libCaseOpen" data-case="${esc(e.caseName)}">${icon('folder')}${esc(e.caseName)}</span> ` : ''}${e.actBy ? (e.actDone ? `<span class="pill good">${icon('check')}Done (was due ${ukDate(e.actBy)})</span>` : `<span class="pill ${e.actBy < today ? 'bad' : 'warn'}">${icon('calendar')}Reply or act by ${ukDate(e.actBy)}</span>`) : ''}</div></div></div>
    ${e.autoSorted && e.folder === e.autoSorted.folder && !e.autoSorted.reviewed ? `<div class="sugbar">${icon('folder')}<span><b>Put in ${esc(e.folder)} automatically.</b> ${esc(e.autoSorted.why)}.</span><span class="spacer"></span><button class="btn small" data-action="libSortUndo">Undo</button></div>` : ''}
    ${sugBarHtml(e)}
    ${keyPointsHtml(e)}
    <div class="libgrid"><div class="libleft">
      ${e.files.length ? filesHtml() : ''}
      ${(e.marks || []).length ? `<div class="card"><h2>${icon('edit')}Your highlights and notes <span class="count">(${e.marks.length})</span></h2><div class="rows">${e.marks.slice().sort((a, b) => a.fileId.localeCompare(b.fileId) || a.page - b.page || a.y0 - b.y0).map(k => `<div class="rowi" data-action="libMarkOpen" data-mark="${esc(k.id)}"><span class="sw ${k.color}" style="width:12px;height:12px;border-radius:3px;flex:none"></span><span style="flex:1">${k.note ? `<b>${esc(k.note)}</b>` : ''}${k.text ? `<div class="meta">“${esc(k.text.slice(0, 160))}${k.text.length > 160 ? '…' : ''}”</div>` : ''}</span><span class="meta nowrap">${esc((e.files.find(f => f.id === k.fileId) || { name: '' }).name)} · p.${k.page}</span></div>`).join('')}</div></div>` : ''}
      ${callCard(e, row)}${postingCard(e, row)}
      <div class="card"><h2>Details</h2>
        ${e.call ? '' : row(e.kind === 'document' ? 'Type' : 'Folder', esc(e.kind === 'document' ? e.docType : e.folder))}${e.call ? '' : row(e.sent ? 'To' : 'From', esc(e.from))}${row('Case', e.caseName ? `<a href="#" data-action="libCaseOpen" data-case="${esc(e.caseName)}">${esc(e.caseName)}</a>` : '')}${e.sent ? row('Reply expected by', e.expectBy ? ukDate(e.expectBy) : '') : ''}${row(e.kind === 'document' ? 'Date on it' : 'Date', e.docDate ? ukDate(e.docDate) : '')}${row('Reference', esc(e.ref))}${row('Runs out on', e.expires ? ukDate(e.expires) + (e.renewed ? ' (renewed)' : '') : '')}
        ${row('Tags', e.tags.map(t => `<span class="pill">${esc(t)}</span>`).join(' '))}
        ${e.notes ? `<div class="lkv" style="display:block"><span class="k">Notes</span><div class="v" style="white-space:pre-wrap;margin-top:4px">${esc(e.notes)}</div></div>` : ''}
        ${row('Added', ukDate(e.createdAt) + (e.source === 'phone' ? ' · scanned on the phone' : ''))}
        ${e.actBy && !e.actDone ? `<p style="margin:12px 0 0"><button class="btn small" data-action="libDone">${icon('check')}Mark as done</button></p>` : ''}
        ${!e.from && !e.docDate && !e.ref && e.kind === 'document' && !e.call ? `<p class="muted small" style="margin:10px 0 0">Add who it's from, its date and any reference with <b>Edit details</b>.</p>` : ''}</div>
      ${e.files.length ? '' : `<div class="drop slim" id="libDrop2">${icon('file')}<span>No files${e.call ? ' (a recording, notes or a letter about the call can go here)' : ''}. Drag them anywhere on this page, or <a href="#" data-action="libAddMore">choose files…</a></span></div>`}
    </div><div class="libright">
      ${big ? `<div class="card libpreview">${big}<p class="faint small" style="margin:8px 0 0"><b>${esc(first.name)}</b>${first.name.toLowerCase().endsWith('.pdf') ? ' · first page' : ''}. ${e.files.length > 1 ? 'Click a file to preview it here; double-click to open it.' : 'Click to read it, or double-click the file.'}</p></div>` : ''}
    </div></div>`;
  }
  // ---------- Contacts: the organisations you deal with ----------
  function viewContacts() {
    const cv = state.cv;
    if (!cv || Date.now() - state.cvAt > 4000) { keep.contactsView().then(r => { state.cv = r; state.cvAt = Date.now(); if (state.view === 'contacts') render(); }).catch(() => {}); }
    if (!cv) return `<div class="head"><h1>Contacts</h1></div><div class="card empty"><span class="shimmer">Loading…</span></div>`;
    const q = (state.cq || '').toLowerCase();
    const match = (c) => !q || [c.name, ...(c.aliases || []), c.phone, c.email, c.myRef, c.address].join(' ').toLowerCase().includes(q);
    const counts = (st) => [st.letters && `${st.letters} letter${st.letters === 1 ? '' : 's'}`, st.sent && `${st.sent} sent`, st.calls && `${st.calls} call${st.calls === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
    const card = (c, i) => `<div class="card contactcard">
        <div class="ch"><b>${esc(c.name)}</b>${c.stats.last ? `<span class="meta">last ${ukDate(c.stats.last)}</span>` : ''}</div>
        ${c.aliases && c.aliases.length ? `<div class="meta">Also: ${esc(c.aliases.join(', '))}</div>` : ''}
        <div class="ckv">${c.phone ? `<div>${icon('phone')}<span>${esc(c.phone)}</span></div>` : ''}${c.phone2 ? `<div>${icon('phone')}<span>${esc(c.phone2)}</span></div>` : ''}${c.email ? `<div>${icon('mail')}<a href="#" data-action="libOpenUrl" data-url="mailto:${esc(c.email)}">${esc(c.email)}</a></div>` : ''}
          ${c.website ? `<div>${icon('search')}<a href="#" data-action="libOpenUrl" data-url="${esc(/^https?:/i.test(c.website) ? c.website : 'https://' + c.website)}">${esc(c.website.replace(/^https?:\/\//, ''))}</a></div>` : ''}
          ${c.address ? `<div>${icon('pin')}<span style="white-space:pre-line">${esc(c.address)}</span></div>` : ''}${c.myRef ? `<div>${icon('tag')}<span>Your reference: <b>${esc(c.myRef)}</b></span></div>` : ''}
          ${c.person ? `<div>${icon('users')}<span>${esc(c.person)}</span></div>` : ''}${c.hours ? `<div>${icon('calendar')}<span>${esc(c.hours)}</span></div>` : ''}</div>
        ${c.notes ? `<div class="meta" style="white-space:pre-wrap">${esc(c.notes)}</div>` : ''}
        <div class="meta">${counts(c.stats) || 'Nothing on file from them yet'}${c.stats.cases.length ? ' · ' + c.stats.cases.map(n => `<a href="#" data-action="libCaseOpen" data-case="${esc(n)}">${esc(n)}</a>`).join(', ') : ''}</div>
        ${c.fill ? `<div class="sugbar small">${icon('search')}<span>Found in their letters: ${esc([c.fill.phone, c.fill.email, c.fill.website, c.fill.address && c.fill.address.split('\n').join(', ')].filter(Boolean).join(' · '))}</span><span class="spacer"></span><button class="btn small primary" data-action="ctFill" data-i="${i}">Add these</button></div>` : ''}
        <div class="acts">${c.stats.letters + c.stats.sent + c.stats.calls ? `<button class="btn small primary" data-action="ctTimeline" data-name="${esc(c.name)}">${icon('list')}Everything with them</button>` : ''}<button class="btn small" data-action="ctEdit" data-i="${i}">${icon('edit')}Edit</button><button class="btn small" data-action="ctLetter" data-name="${esc(c.name)}">${icon('edit')}Write a letter</button><button class="btn small" data-action="libCallNew" data-from="${esc(c.name)}">${icon('phone')}Log a call</button></div></div>`;
    const list = cv.contacts.filter(match), sug = cv.suggested.filter(c => !q || c.name.toLowerCase().includes(q));
    return `<div class="head"><h1>Contacts</h1><span class="sub">${cv.contacts.length} contact${cv.contacts.length === 1 ? '' : 's'}</span><span class="spacer"></span>
        <input type="search" id="ctQ" placeholder="Search contacts" value="${esc(state.cq || '')}" style="width:220px">
        <button class="btn primary" data-action="ctNew">${icon('plus')}New contact…</button></div>
      <p class="muted" style="margin-top:0">The organisations you deal with: their phone numbers, email, address and your reference with them. Writing a letter to one fills in their address and your reference. They go to the phone in the inventory file, to phone them and log the call.</p>
      ${list.length ? `<div class="contactgrid">${list.map(c => card(c, cv.contacts.indexOf(c))).join('')}</div>` : cv.contacts.length ? '<div class="card empty">No contacts match.</div>' : ''}
      ${sug.length ? `<h2 class="fsec" style="margin-top:18px">In your paperwork, not in Contacts yet</h2><p class="muted small" style="margin-top:0">Details found in their letters are suggestions: check them before saving. Your own address and phone number are left out.</p>
        <div class="card" style="padding:0"><table class="list"><tbody>${sug.map((c, i) => `<tr><td><b>${esc(c.name)}</b><div class="meta">${counts(c.stats)}${c.stats.cases.length ? ' · ' + esc(c.stats.cases.join(', ')) : ''}</div></td>
          <td class="meta">${esc([c.phone, c.email, c.address && c.address.split('\n').slice(-1)[0]].filter(Boolean).join(' · ')) || '<span class="faint">no details found</span>'}</td>
          <td class="r"><button class="btn small primary" data-action="ctAdd" data-i="${i}">${icon('plus')}Add as a contact</button></td></tr>`).join('')}</tbody></table></div>` : ''}`;
  }
  /** One organisation: every letter, call and appointment with them, newest first. */
  function viewContact() {
    const n = state.ctName, t = state.ctTl;
    if (!t || t.name !== n) { state.ctTl = { name: n, rows: null }; keep.contactTimeline(n).then(rows => { if (state.ctTl && state.ctTl.name === n) { state.ctTl.rows = rows; if (state.view === 'contact') render(); } }).catch(() => {}); }
    const rows = state.ctTl.rows, c = ((state.cv || {}).contacts || []).find(x => x.name === n) || {}, k = state.ctCase || '';
    const KIND = { received: ['Letter from them', 'letter', 'k2'], sent: ['You sent', 'upload', 'k5'], call: ['Phone call', 'phone', 'k6'], appt: ['Appointment', 'calendar', 'k7'] };
    const cases = rows ? [...new Set(rows.map(r => r.caseName).filter(Boolean))] : [];
    const list = (rows || []).filter(r => !k || r.caseName === k);
    const promises = list.filter(r => r.promise);
    const row = (r) => `<div class="tlrow ${KIND[r.kind][2]}" ${r.kind === 'appt' ? `data-action="apptEdit" data-id="${esc(r.appointmentId)}"` : `data-action="libOpen" data-lib="${esc(r.id)}"`}><span class="tldate">${ukDate(r.date)}</span><span class="tldot">${icon(KIND[r.kind][1])}</span>
      <div class="tlbody"><b>${esc(r.title)}</b> <span class="meta">${esc([KIND[r.kind][0], r.ref ? 'Ref ' + r.ref : '', !k && r.caseName].filter(Boolean).join(' · '))}</span>${r.sub ? `<div class="meta">${esc(r.sub)}</div>` : ''}${r.promise ? `<div class="tlpromise">${icon('check')}<b>They promised:</b> ${esc(r.promise)}</div>` : ''}</div></div>`;
    return `<div class="head"><button class="btn ghost" data-nav="contacts">${icon('back')}Contacts</button><h1>${esc(n)}</h1><span class="sub">${rows ? `${rows.length} thing${rows.length === 1 ? '' : 's'} on file` : ''}</span><span class="spacer"></span>
        ${state.callSheet && !state.callSheet.caseName && state.callSheet.who === n ? `<button class="btn ghost" data-action="cpShow">${icon('list')}Show the last call sheet</button>` : ''}<button class="btn" data-action="callPrep" data-who="${esc(n)}" title="The secretary reads their letters and your earlier calls and makes a sheet for the call">${icon('users')}Get ready for a call…</button><button class="btn" data-action="libCallNew" data-from="${esc(n)}">${icon('phone')}Log a call…</button><button class="btn primary" data-action="ctLetter" data-name="${esc(n)}">${icon('edit')}Write a letter…</button></div>
      ${c.phone || c.myRef ? `<p class="muted" style="margin-top:0">${[c.phone && `${icon('phone')} ${esc(c.phone)}`, c.myRef && `Your reference: <b>${esc(c.myRef)}</b>`].filter(Boolean).join(' · ')}</p>` : ''}
      ${cases.length > 1 ? `<div class="chips" style="margin-bottom:10px"><button class="chip${k ? '' : ' on'}" data-action="ctCase" data-case="">All</button>${cases.map(x => `<button class="chip${k === x ? ' on' : ''}" data-action="ctCase" data-case="${esc(x)}">${esc(x)}</button>`).join('')}</div>` : ''}
      ${promises.length ? `<div class="card"><h2>${icon('check')}What they promised on calls</h2>${promises.map(r => `<div class="rowi" data-action="libOpen" data-lib="${esc(r.id)}"><span class="meta" style="min-width:90px">${ukDate(r.date)}</span><span>${esc(r.promise)}</span></div>`).join('')}</div>` : ''}
      ${!rows ? '<div class="card empty"><span class="shimmer">Loading…</span></div>' : list.length ? `<div class="card tl">${list.map(row).join('')}</div>` : '<div class="card empty">Nothing on file with them yet.</div>'}`;
  }
  function contactForm(c) {
    const refs = (c.stats && c.stats.refs) || [];
    openModal(`<form class="dialog" id="ctForm"><div class="dh"><h2>${c.id ? 'Edit contact' : 'New contact'}</h2></div><div class="db">
      <label class="f s2">Name<input name="name" maxlength="200" required value="${esc(c.name || '')}" placeholder="e.g. Child Maintenance Service"></label>
      <label class="f">Other names they go by<input name="aliases" maxlength="400" value="${esc((c.aliases || []).join(', '))}" placeholder="e.g. CMS, Child Maintenance"><span class="faint small">Separate with commas. Letters from any of these names count as theirs.</span></label>
      <label class="f">Phone<input name="phone" maxlength="40" value="${esc(c.phone || '')}"></label>
      <label class="f">Another phone<input name="phone2" maxlength="40" value="${esc(c.phone2 || '')}" placeholder="e.g. textphone or a direct line"></label>
      <label class="f">Email<input name="email" type="email" maxlength="200" value="${esc(c.email || '')}"></label>
      <label class="f">Website<input name="website" maxlength="300" value="${esc(c.website || '')}"></label>
      <label class="f">Your reference with them<input name="myRef" maxlength="120" list="ctRefs" value="${esc(c.myRef || refs[0] || '')}"><datalist id="ctRefs">${refs.map(r => `<option value="${esc(r)}">`).join('')}</datalist><span class="faint small">Filled in as "Your ref" when you write to them</span></label>
      <label class="f">Who deals with you<input name="person" maxlength="120" value="${esc(c.person || '')}" placeholder="e.g. case worker's name"></label>
      <label class="f s3">Address<textarea name="address" rows="4" maxlength="600">${esc(c.address || '')}</textarea></label>
      <label class="f">Opening hours<input name="hours" maxlength="200" value="${esc(c.hours || '')}" placeholder="e.g. Mon–Fri 8am–6pm"></label>
      <label class="f s3">Notes<textarea name="notes" rows="3" maxlength="5000">${esc(c.notes || '')}</textarea></label></div>
      <div class="df">${c.id ? '<button type="button" class="btn danger" data-action="ctDelete">Delete</button><span class="spacer"></span>' : ''}<button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    state.ctEditing = c;
    $('#ctForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const v = Object.fromEntries(new FormData(ev.target).entries()); v.id = c.id;
      const ok = await run(() => keep.contactSave(v), '✓ Contact saved');
      if (ok) { closeModal(); state.cv = null; await refresh(); }
    };
  }
  // ---------- phone calls and proof of posting ----------
  // Royal Mail's own link for a tracking number (their published format for linking to results; other numbers go to their tracking page)
  function trackUrl(n) {
    const t = String(n || '').toUpperCase().replace(/\s+/g, '');
    return /^[A-Z]{2}\d{9}GB$/.test(t) && !/^(EA|EB|EC|ED|EE|CP)/.test(t) ? `https://www.royalmail.com/portal/rm/track?trackNumber=${t}` : 'https://www.royalmail.com/trackyouritem';
  }
  function callCard(e, row) {
    const c = e.call; if (!c) return '';
    return `<div class="card"><h2>${icon('phone')}Phone call</h2>
      ${row('Call', esc(c.direction === 'in' ? `${e.from || 'They'} phoned you` : `You phoned ${e.from || ''}`))}${row('When', esc(ukDate(e.docDate || e.textDate) + (c.time ? ' at ' + c.time : '')))}${row('Number', esc(c.phone))}${row('Spoke to', esc(c.person))}
      ${row('Length', c.minutes ? `${c.minutes} minute${c.minutes === 1 ? '' : 's'}` : '')}${row('Call reference', esc(e.ref))}${row('They promised', esc(c.promise))}
      ${row('To be done by', e.actBy ? esc(ukDate(e.actBy)) + (e.actDone ? ' · done' : e.actBy < new Date().toISOString().slice(0, 10) ? ' <span class="pill bad">not done</span>' : '') : '')}</div>`;
  }
  function postingCard(e, row) {
    if (!e.sent || e.call) return '';
    const p = e.posting;
    if (!p) return `<div class="card"><h2>${icon('mail')}How it was sent</h2><p class="muted" style="margin:0">Not recorded. <a href="#" data-action="libEdit">Edit details</a> to add how you sent it (Signed For, Special Delivery, email…), the tracking number and when it was delivered: proof that they got it.</p></div>`;
    const rm = /royal mail/i.test(p.method || '') || /^[A-Z]{2}\d{9}GB$/.test(p.tracking || '');
    return `<div class="card"><h2>${icon('mail')}How it was sent</h2>
      ${row('Sent by', esc(p.method))}${row('Tracking number', p.tracking ? esc(p.tracking) + (rm ? ` <a href="#" data-action="libOpenUrl" data-url="${esc(trackUrl(p.tracking))}">Track on Royal Mail</a>` : '') : '')}
      ${row('Posted on', esc(ukDate(p.postedOn)))}${row('Delivered on', p.deliveredOn ? esc(ukDate(p.deliveredOn)) : (p.tracking ? '<span class="faint">not recorded yet: check the tracking, then Edit details</span>' : ''))}${row('Signed for by', esc(p.signedBy))}
      <p class="faint small" style="margin:8px 0 0">Add the Post Office receipt or a screenshot of the tracking page to this letter as files: they go in bundles with it.</p></div>`;
  }
  function libTextState(e, x) {
    if (!(e.textByFile && x.id in e.textByFile)) return 'reading the words…';
    const n = e.textByFile[x.id];
    return n > 20 ? 'words can be searched' : /\.(msg|doc|xls|ppt|zip|mp4|mov)$/i.test(x.name) ? 'words can\'t be read from this kind of file' : 'no words found';
  }
  async function loadLibItem() {
    try {
      const full = await keep.libGet(state.libId);
      const i = (state.snap.data.library || []).findIndex(x => x.id === full.id);
      if (i >= 0) state.snap.data.library[i] = Object.assign({}, state.snap.data.library[i], { textByFile: full.textByFile });
      const e = libEntry(state.libId);
      for (const x of e.files) { const el = $(`[data-textstate="${CSS.escape(x.id)}"]`); if (el) el.textContent = libTextState(e, x); }
    } catch (_) { /* deleted or locked */ }
    wireLibDrop($('#libDrop2'), (libEntry(state.libId) || {}).kind, state.libId);
    const m = $('#libMsg'), em = libEntry(state.libId), ef = m && em && em.files.find(x => x.id === m.dataset.file);
    if (m && ef) keep.libText(em.id, ef.id).then(t => { m.textContent = t && t.trim() ? t : 'The message text will appear here once OpenSafe has read the file.'; }).catch(() => { m.textContent = ''; });
    loadLibThumbs();
  }
  function libForm(e, isNew) {
    const doc = e.kind === 'document';
    const types = state.snap.lists.libraryTypes || [];
    const folders = state.snap.lists.libraryFolders || [];
    const c = e.call || { direction: 'out' }, pst = e.posting || {};
    const isCall = e.docType === 'Phone call';
    openModal(`<form class="dialog" id="libForm"><div class="dh"><h2>${isNew && isCall ? 'Log a phone call' : isNew ? (doc ? 'New document' : 'New entry') : 'Edit details'}</h2></div><div class="db">
      ${isNew && !isCall ? `<p class="muted s3" style="margin-top:0">Fill in what you know; everything except the title is optional. You can change it later.</p>` : ''}
      <div class="s3 lfCall" style="display:flex;gap:16px;flex-wrap:wrap"><label class="switch"><input type="radio" name="callDir" value="out" ${c.direction !== 'in' ? 'checked' : ''}> I phoned them</label><label class="switch"><input type="radio" name="callDir" value="in" ${c.direction === 'in' ? 'checked' : ''}> They phoned me</label></div>
      <label class="f s2">Title<input name="title" maxlength="200" required value="${esc(e.title)}"></label>
      ${doc ? `<label class="f">Type<select name="docType">${types.map(t => opt(t, t, e.docType)).join('')}</select></label>` : `<label class="f">Folder<input name="folder" list="libFolders" maxlength="120" value="${esc(e.folder)}" placeholder="e.g. Emails, Tax, Holiday"><datalist id="libFolders">${folders.map(x => `<option value="${esc(x)}">`).join('')}</datalist></label>`}
      <label class="f s3 lfNotCall" style="flex-direction:row;align-items:center;gap:10px"><span class="switch"><input type="checkbox" name="sent" id="lfSent" ${e.sent ? 'checked' : ''}> I sent this</span><span class="faint small">a letter or email from you, so you can keep track of the reply</span></label>
      <label class="f"><span id="lfFromLbl">${e.sent ? 'To' : 'From'}</span><input name="from" maxlength="200" value="${esc(e.from)}" placeholder="${doc ? 'e.g. Veterans UK, HMRC, the council' : ''}"></label>
      <label class="f">Case<input name="caseName" list="libCases" maxlength="120" value="${esc(e.caseName || '')}" placeholder="e.g. CMS recalculation"><datalist id="libCases">${(state.snap.data.libCases || []).map(c => `<option value="${esc(c.name)}">`).join('')}</datalist></label>
      <label class="f"><span id="lfDateLbl">${doc ? 'Date on it' : 'Date'}</span><input type="date" name="docDate" value="${esc(e.docDate)}"></label>
      <label class="f lfCall">Time<input type="time" name="callTime" value="${esc(c.time || '')}"></label>
      <label class="f lfCall">Spoke to<input name="callPerson" maxlength="120" value="${esc(c.person || '')}" placeholder="Their name or ID"></label>
      <label class="f lfCall">Number<input name="callPhone" maxlength="40" value="${esc(c.phone || '')}" list="lfPhones"><datalist id="lfPhones">${(state.snap.data.contacts || []).flatMap(x => [x.phone, x.phone2]).filter(Boolean).map(n => `<option value="${esc(n)}">`).join('')}</datalist></label>
      <label class="f lfCall">Length (minutes)<input name="callMinutes" inputmode="numeric" maxlength="4" value="${esc(c.minutes || '')}"></label>
      <label class="f"><span id="lfRefLbl">Reference</span><input name="ref" maxlength="120" value="${esc(e.ref)}" placeholder="Account, case or claim number"></label>
      <label class="f s3 lfCall">What they promised<input name="callPromise" maxlength="1000" value="${esc(c.promise || '')}" placeholder="e.g. a decision letter within 10 working days"></label>
      <label class="f lfRecv"><span id="lfActLbl">Reply or act by</span><input type="date" name="actBy" value="${esc(e.actBy)}"><span class="faint small">Shows in Reminders until marked done</span></label>
      <label class="f lfRecv" style="align-self:center"><span class="switch"><input type="checkbox" name="actDone" ${e.actDone ? 'checked' : ''}> Done</span></label>
      <label class="f lfNotCall">Runs out on<input type="date" name="expires" value="${esc(e.expires || '')}"><span class="faint small">Passport, licence, certificate, card: a reminder 60 days before</span></label>
      <label class="f lfNotCall" style="align-self:center"><span class="switch"><input type="checkbox" name="renewed" ${e.renewed ? 'checked' : ''}> Renewed</span></label>
      <label class="f lfSent">How it was sent<select name="postMethod"><option value="">—</option>${(state.snap.lists.postMethods || []).map(m => opt(m, m, pst.method)).join('')}</select></label>
      <label class="f lfSent">Tracking number<input name="postTracking" maxlength="40" value="${esc(pst.tracking || '')}" placeholder="e.g. AB123456789GB" style="text-transform:uppercase"></label>
      <label class="f lfSent">Posted or sent on<input type="date" name="postedOn" value="${esc(pst.postedOn || '')}"></label>
      <label class="f lfSent">Delivered on<input type="date" name="deliveredOn" value="${esc(pst.deliveredOn || '')}"><span class="faint small">From the tracking: the day they received it</span></label>
      <label class="f lfSent">Signed for by<input name="signedBy" maxlength="80" value="${esc(pst.signedBy || '')}" placeholder="The name on the tracking"></label>
      <label class="f lfSent">Expect a reply by<input type="date" name="expectBy" value="${esc(e.expectBy || '')}"><span class="faint small">${[14, 20, 28, 56].map(d => `<a href="#" data-days="${d}">${d} days</a>`).join(' · ')} after <span id="lfDaysFrom">the date on it</span></span></label>
      <label class="f lfSent" style="align-self:center"><span class="switch"><input type="checkbox" name="replyDone" ${e.replyDone ? 'checked' : ''}> Reply received</span><span class="faint small">or add their reply to the same case</span></label>
      <label class="f s3">Tags<input name="tags" maxlength="400" value="${esc(e.tags.join(', '))}" placeholder="Separate with commas"></label>
      <label class="f s3"><span id="lfNotesLbl">Notes</span><textarea name="notes" rows="4" maxlength="5000">${esc(e.notes)}</textarea></label></div>
      <div class="df"><button type="button" class="btn" data-action="close">${isNew && !isCall ? 'Later' : 'Cancel'}</button><button class="btn primary" type="submit">Save</button></div></form>`);
    const lf = $('#libForm');
    const call = () => !!(lf.elements.docType && lf.elements.docType.value === 'Phone call');
    const showSent = () => {
      const cl = call(), on = !cl && lf.elements.sent.checked;
      if (cl) lf.elements.sent.checked = false;
      lf.querySelectorAll('.lfCall').forEach(x => x.style.display = cl ? '' : 'none');
      lf.querySelectorAll('.lfNotCall').forEach(x => x.style.display = cl ? 'none' : '');
      lf.querySelectorAll('.lfSent').forEach(x => x.style.display = on ? '' : 'none'); lf.querySelectorAll('.lfRecv').forEach(x => x.style.display = on ? 'none' : '');
      $('#lfFromLbl').textContent = cl ? 'Who with' : on ? 'To' : 'From';
      $('#lfRefLbl').textContent = cl ? 'Their call reference' : 'Reference';
      $('#lfActLbl').textContent = cl ? 'To be done by' : 'Reply or act by';
      if (doc) $('#lfDateLbl').textContent = cl ? 'Date of the call' : 'Date on it';
      $('#lfNotesLbl').textContent = cl ? 'What was said' : 'Notes';
      lf.elements.title.placeholder = cl ? 'Leave blank for "Call to …"' : '';
      const base = lf.elements.deliveredOn.value ? 'the day it was delivered' : lf.elements.postedOn.value ? 'the day you sent it (add the delivered date for the exact day)' : 'the date on it';
      $('#lfDaysFrom').textContent = base;
    };
    lf.elements.sent.onchange = showSent; if (lf.elements.docType) lf.elements.docType.onchange = showSent;
    lf.elements.deliveredOn.onchange = showSent; lf.elements.postedOn.onchange = showSent; showSent();
    if (isCall && !lf.elements.title.value) lf.elements.title.required = false;
    lf.querySelectorAll('[data-days]').forEach(a => a.onclick = (ev) => {
      ev.preventDefault();
      const base = lf.elements.deliveredOn.value || lf.elements.postedOn.value || lf.elements.docDate.value || new Date().toISOString().slice(0, 10);
      const d = new Date(base + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + Number(a.dataset.days));
      lf.elements.expectBy.value = d.toISOString().slice(0, 10);
    });
    $('#libForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target), v = Object.fromEntries(fd.entries());
      v.id = e.id; v.actDone = fd.get('actDone') === 'on'; v.renewed = fd.get('renewed') === 'on'; v.tags = String(v.tags || '').split(',');
      v.sent = fd.get('sent') === 'on'; v.replyDone = fd.get('replyDone') === 'on';
      if (v.docType === 'Phone call') {
        v.sent = false;
        v.call = { direction: fd.get('callDir') === 'in' ? 'in' : 'out', time: v.callTime, person: v.callPerson, phone: v.callPhone, minutes: v.callMinutes, promise: v.callPromise };
        if (!String(v.title || '').trim()) v.title = `Call ${v.call.direction === 'in' ? 'from' : 'to'} ${String(v.from || '').trim() || 'someone'}`;
      }
      if (v.sent) v.posting = { method: v.postMethod, tracking: v.postTracking, postedOn: v.postedOn, deliveredOn: v.deliveredOn, signedBy: v.signedBy };
      for (const k of ['callDir', 'callTime', 'callPerson', 'callPhone', 'callMinutes', 'callPromise', 'postMethod', 'postTracking', 'postedOn', 'deliveredOn', 'signedBy']) delete v[k];
      const ok = await run(() => keep.libSave(v), isNew && v.call ? '✓ Call saved' : '✓ Saved');
      if (ok) { closeModal(); await refresh(); }
    };
  }
  function libBinForm(kind) {
    const list = (state.snap.data.libBin || []).filter(b => b.kind === kind);
    openModal(`<div class="dialog narrow"><div class="dh"><h2>Deleted ${kind === 'document' ? 'documents' : 'data'}</h2></div><div class="db"><div class="s3">
      <p class="muted" style="margin-top:0">Kept for 30 days, then deleted for good.</p>
      ${list.length ? `<div class="rows">${list.map(b => `<div class="rowi"><span style="flex:1"><b>${esc(b.title)}</b><div class="meta">${b.files} file${b.files === 1 ? '' : 's'} · deleted ${ukDate(b.deletedAt)}${b.inVault ? ' · vault' : ''}</div></span>
        <button class="btn small" data-action="libRestore" data-lib="${esc(b.id)}">Restore</button><button class="btn small danger" data-action="libPurge" data-lib="${esc(b.id)}">Delete for good</button></div>`).join('')}</div>` : '<p class="muted">Nothing here.</p>'}</div></div>
      <div class="df"><button class="btn" data-action="close">Close</button></div></div>`);
  }
  async function libTextModal(id, fileId) {
    const t = await run(() => keep.libText(id, fileId));
    if (t === undefined) return;
    openModal(`<div class="dialog"><div class="dh"><h2>Words found in this file</h2></div><div class="db"><div class="s3">
      ${t && t.trim() ? `<p class="faint small" style="margin-top:0">Read automatically, so there may be mistakes, especially in handwriting or poor photos. This is what search looks through.</p><pre class="libtext">${esc(t)}</pre>` : '<p class="muted">No words were found in this file. It may be a photo without writing, a handwritten page, or a kind of file OpenSafe can\'t read (such as Outlook .msg or old .doc files).</p>'}</div></div>
      <div class="df">${t && t.trim() ? '<button class="btn" data-action="libCopyText">Copy text</button>' : ''}<button class="btn" data-action="close">Close</button></div></div>`);
    state.libTextCopy = t;
  }
  async function libAction(act) {
    const e = state.libId && libEntry(state.libId);
    switch (act.dataset.action) {
      case 'libAddFolder': { const kind = act.dataset.kind; toast('Adding the folder: a big one can take a minute…', 4000); const r = await run(() => keep.libPickFolder(kind)); if (!r) return true; await libAfterAdd(r, kind, ''); if (r.found) toast(`✓ ${r.added} of ${r.found} file${r.found === 1 ? '' : 's'} added from "${r.folder}"${r.skipped.length ? `; ${r.skipped.length} left out as duplicates` : ''}`, 6000); return true; }
      case 'libAdd': { const kind = act.dataset.kind; const r = await run(() => keep.libPick(kind, '')); await libAfterAdd(r, kind, ''); return true; }
      case 'libAddMore': { if (!e) return true; const r = await run(() => keep.libPick(e.kind, e.id)); await libAfterAdd(r, e.kind, e.id); return true; }
      case 'libOpen': go('libitem', { libId: act.dataset.lib }); return true;
      case 'libEdit': if (e) libForm(e, false); return true;
      case 'libDone': if (e) { await run(() => keep.libSave({ id: e.id, actDone: true }), '✓ Marked as done'); await refresh(); } return true;
      case 'libDel': if (e) { const ok = await run(() => keep.libDelete(e.id)); if (ok) { toast('Deleted. You can restore it for 30 days.', 4000); await refresh(); go(libKindPage(e.kind)); } } return true;
      case 'libVault': if (e) { const to = !!act.dataset.to; const ok = await run(() => keep.libVault(e.id, to), to ? '✓ Moved into the vault' : '✓ Moved out of the vault'); if (ok) await refresh(); } return true;
      case 'libFileOpen': { const id = e ? e.id : vstate.id; if (id) await run(() => keep.libOpen(id, act.dataset.file)); return true; }
      case 'libFileView': if (e) await libViewOpen(e.id, act.dataset.file); return true;
      case 'libFileCopy': { const id = e ? e.id : vstate.id; if (id) { const p = await run(() => keep.libSaveCopy(id, act.dataset.file)); if (p) toast('✓ Copy saved'); } return true; }
      case 'libFileText': if (e) await libTextModal(e.id, act.dataset.file); return true;
      case 'libCopyText': await run(() => keep.copyPlain(state.libTextCopy || ''), '✓ Copied'); return true;
      case 'libFileRemove': if (e) { const f = e.files.find(x => x.id === act.dataset.file); if (f && confirm(`Remove "${f.name}" from this ${e.kind === 'document' ? 'document' : 'entry'}?\n\nThis deletes the file from OpenSafe and can't be undone. (Use Save a copy first if you want to keep it.)`)) { await run(() => keep.libRemoveFile(e.id, f.id), 'File removed'); await refresh(); } } return true;
      case 'libBin': libBinForm(act.dataset.kind); return true;
      case 'libSugUse': if (e) { const keys = $$('#sugBox .sugrow input').filter(c => c.checked).map(c => c.value); await run(() => keep.libSuggestion(e.id, true, keys), keys.length ? '✓ Done. Change it any time with Edit details.' : 'Nothing ticked, so nothing changed.'); await refresh(); } return true;
      case 'libSugNo': if (e) { await run(() => keep.libSuggestion(e.id, false)); await refresh(); } return true;
      case 'libSelClear': state.libPick.clear(); refreshLibList(); return true;
      case 'libOnPhone': { const ids = JSON.parse(act.dataset.ids), on = !!act.dataset.on; const ok = await run(() => keep.libOnPhone(ids, on), on ? `✓ ${ids.length === 1 ? 'It goes' : 'They go'} on your phone next time you use Phone app → Save inventory for phone` : 'Taken off the phone copy (next time you save it)'); if (ok !== undefined) await refresh(); return true; }
      case 'libMode': go(act.dataset.v === 'cases' ? 'cases' : 'docs'); return true;
      case 'libCaseOpen': go('case', { caseName: act.dataset.case }); return true;
      case 'libSortUndo': if (e) { const ok = await run(() => keep.libSortUndo(e.id), 'Taken out of the folder. It won\'t be sorted automatically again.'); if (ok !== undefined) await refresh(); } return true;
      case 'libTxReceipt': if (libEntry(act.dataset.id)) openLibEntry(act.dataset.id); else toast('That receipt is no longer in OpenSafe.'); return true;
      case 'libCaseNew': caseForm(''); return true;
      case 'libCaseEdit': caseForm(state.caseName); return true;
      case 'libCaseDelete': if (confirm(`Delete the case "${state.caseName}"? Its letters, emails, calls and files stay in Documents and Emails, just not in a case.`)) { const ok = await run(() => keep.caseDelete(state.caseName), 'Case deleted'); if (ok !== undefined) { await refresh(); go('cases'); } } return true;
      case 'libCasePdf': await run(() => keep.casePdf(state.caseName)); return true;
      case 'libAsk': askDialog(act.dataset.case || ''); return true;
      case 'libCaseRename': {
        const to = await promptText('Rename case', 'New name for this case', state.caseName);
        if (to && to.trim() && to.trim() !== state.caseName) { const ok = await run(() => keep.libRenameCase(state.caseName, to.trim()), '✓ Renamed'); if (ok !== undefined) { state.caseName = to.trim(); await refresh(); } }
        return true;
      }
      case 'libCaseAdd': casePicker(state.caseName); return true;
      case 'libMarkOpen': {
        const k = (e.marks || []).find(x => x.id === act.dataset.mark); if (!k) return true;
        await libViewOpen(e.id, k.fileId);
        for (let i = 0; i < 30 && !$(`#viewer .vpage[data-n="${k.page}"]`); i++) await new Promise(r => setTimeout(r, 100));
        await viewerAction({ dataset: { action: 'libMarkGo', mark: k.id } });
        return true;
      }
      case 'libFormFill': { const f = await run(() => keep.formRead(e.id, act.dataset.file)); if (f) formFillForm(e, act.dataset.file, f); return true; }
      case 'libComplaintNew': complaintForm(null, state.view === 'case' ? state.caseName : ''); return true;
      case 'libComplaintEdit': complaintForm((state.snap.data.complaints || []).find(c => c.id === act.dataset.id), ''); return true;
      case 'libComplaintReply': complaintStep(act.dataset.id, Number(act.dataset.i), 'reply'); return true;
      case 'libComplaintStart': complaintStep(act.dataset.id, Number(act.dataset.i), 'start'); return true;
      case 'libComplaintClose': complaintStep(act.dataset.id, -1, 'close'); return true;
      case 'libComplaintSource': await run(() => keep.openLink(act.dataset.url)); return true;
      case 'libOpenUrl': await run(() => keep.openLink(act.dataset.url)); return true;
      case 'libCallNew': libForm({ kind: 'document', docType: 'Phone call', title: '', from: act.dataset.from || '', caseName: act.dataset.case || (state.view === 'case' ? state.caseName : ''), docDate: new Date().toISOString().slice(0, 10), ref: '', actBy: '', tags: [], notes: '', call: { direction: 'out', time: '' } }, true); return true;
      case 'libSarNew': { const org = await promptText('Subject access request', 'Which organisation? (e.g. Child Maintenance Service)', '', Object.keys((await keep.sarDraft('')).addresses || {})); if (org && org.trim()) { const d = await run(() => keep.sarDraft(org.trim())); if (d) { d.addresses = d.addresses || {}; d.letter.toAddress = d.addresses[org.trim().toLowerCase()] || ''; d.caseName = state.view === 'case' ? state.caseName : ''; d.sar = true; letterForm(d, null); } } return true; }
      case 'libOrderItems': { const o = await run(() => keep.orderRead(e.id)); if (o) orderForm(e, o); return true; }
      case 'libStatementNew': { const d = await run(() => keep.statementDraft(state.caseName)); if (d) statementForm({ title: d.title, text: d.text, caseName: state.caseName, count: d.count }, null); return true; }
      case 'libStatementEdit': statementForm({ title: e.title, text: e.statement.text, caseName: e.caseName || '' }, e.id); return true;
      case 'libLetterReply': { const d = await run(() => keep.letterDraft(e.id)); if (d) letterForm(d, null); return true; }
      case 'libLetterNew': { const d = await run(() => keep.letterDraft('')); if (d) { if (state.view === 'case') d.caseName = state.caseName; letterForm(d, null); } return true; }
      case 'libLetterEdit': { const d = await run(() => keep.letterDraft('')); if (d) letterForm({ letter: Object.assign({}, e.reply), caseName: e.caseName || '', addresses: d.addresses, expectBy: e.expectBy }, e.id); return true; }
      case 'libCaseSet': { const ids = JSON.parse(act.dataset.ids); const name = await promptText('Put in a case', 'Case name (a new one, or one you already have)', '', (state.snap.data.libCases || []).map(c => c.name)); if (name !== null && name !== undefined) { const ok = await run(() => keep.libMove(ids, { caseName: name.trim() }), name.trim() ? `✓ Put in "${name.trim()}"` : '✓ Taken out of the case'); if (ok !== undefined) { state.libPick && state.libPick.clear(); await refresh(); } } return true; }
      case 'libBundle': bundleForm(act.dataset.ids ? JSON.parse(act.dataset.ids) : [...(state.libPick || [])], state.view === 'case' ? state.caseName : ''); return true;
      case 'libMoveTo': { const ids = JSON.parse(act.dataset.ids), to = { kind: act.dataset.kind }; if (act.dataset.folder !== undefined) to.folder = act.dataset.folder; await libMoveIds(ids, to, to.kind === 'document' ? 'Documents' : to.folder ? 'Emails › ' + to.folder : 'Emails'); return true; }
      case 'libMoveNewFolder': newFolderForm(JSON.parse(act.dataset.ids)); return true;
      case 'libLinkPick': linkPick(act.dataset.ids ? JSON.parse(act.dataset.ids) : [state.libId]); return true;
      case 'libUnlink': { const ok = await run(() => keep.libLink([act.dataset.lib], act.dataset.asset, false), 'Unlinked'); if (ok !== undefined) await refresh(); return true; }
      case 'libVaultMany': { const ids = JSON.parse(act.dataset.ids), to = !!act.dataset.to; await run(() => Promise.all(ids.map(id => keep.libVault(id, to))), to ? '✓ Moved into the vault' : '✓ Moved out of the vault'); if (state.libPick) state.libPick.clear(); await refresh(); return true; }
      case 'libDelMany': { const ids = act.dataset.ids ? JSON.parse(act.dataset.ids) : [...(state.libPick || [])]; if (!ids.length || !confirm(`Delete ${ids.length === 1 ? 'this entry' : ids.length + ' entries'}?

They go to the bin for 30 days, so you can restore them.`)) return true; for (const id of ids) await run(() => keep.libDelete(id)); if (state.libPick) state.libPick.clear(); toast('Deleted. You can restore them for 30 days.', 4000); await refresh(); if (state.view === 'libitem' && !libEntry(state.libId)) go('docs'); return true; }
      case 'libRestore': { const ok = await run(() => keep.libRestore(act.dataset.lib), '✓ Restored'); if (ok) { await refresh(); const k = (state.snap.data.library.find(x => x.id === act.dataset.lib) || {}).kind; libBinForm(k || LIB[state.view] && LIB[state.view].kind || 'document'); } return true; }
      case 'libPurge': { const ok = await run(() => keep.libPurge(act.dataset.lib)); if (ok) { toast('Deleted for good'); await refresh(); libBinForm(LIB[state.view] ? LIB[state.view].kind : 'document'); } return true; }
    }
    return false;
  }

  // ---------- moving and linking (Documents, Data, items, places) ----------
  const libFolders = () => [...new Set((state.snap.data.library || []).filter(e => e.kind === 'data' && e.folder && e.folder !== 'Emails').map(e => e.folder))].sort((a, b) => a.localeCompare(b, 'en-GB'));
  /** "Move to" choices for library entries. */
  function libMoveItems(ids) {
    const kinds = new Set(ids.map(id => (libEntry(id) || {}).kind));
    const unlocked = state.snap.security.vault.unlocked, inV = ids.every(id => (libEntry(id) || {}).inVault);
    const data = JSON.stringify(ids);
    return [{ head: 'Move to' },
      !(kinds.size === 1 && kinds.has('document')) && { label: 'Documents', action: 'libMoveTo', icon: 'letter', data: { ids: data, kind: 'document' } },
      !(kinds.size === 1 && kinds.has('data')) && { label: 'Emails', action: 'libMoveTo', icon: 'mail', data: { ids: data, kind: 'data', folder: '' } },
      ...libFolders().map(f => ({ label: 'Emails › ' + f, action: 'libMoveTo', icon: 'folder', data: { ids: data, kind: 'data', folder: f } })),
      { label: 'New folder in Emails…', action: 'libMoveNewFolder', icon: 'plus', data: { ids: data } },
      '-', { label: 'Link to an item…', action: 'libLinkPick', icon: 'box', data: { ids: data } },
      { label: 'Put in a case…', action: 'libCaseSet', icon: 'folder', data: { ids: data } },
      ids.every(id => (libEntry(id) || {}).onPhone) ? { label: 'Take off my phone', action: 'libOnPhone', icon: 'phone', data: { ids: data, on: '' } } : { label: 'Keep a copy on my phone', action: 'libOnPhone', icon: 'phone', data: { ids: data, on: '1' } },
      unlocked && { label: inV ? 'Move out of the vault' : 'Move into the vault', action: 'libVaultMany', icon: inV ? 'unlock' : 'lock', data: { ids: data, to: inV ? '' : '1' } }];
  }
  function libSelBar(kind) {
    const n = state.libPick ? state.libPick.size : 0;
    if (!n) return '';
    const ids = [...state.libPick];
    return `<div class="selbar"><b>${n} selected</b>${dd('Move to', libMoveItems(ids), { cls: 'btn primary small', iconName: 'folder', align: 'left', scroll: true })}
      <button class="btn small" data-action="libLinkPick" data-ids="${esc(JSON.stringify(ids))}">${icon('box')}Link to an item…</button>
      <button class="btn small" data-action="libBundle" data-ids="${esc(JSON.stringify(ids))}">${icon('printer')}Bundle PDF…</button>
      <button class="btn small danger" data-action="libDelMany">${icon('trash')}Delete…</button><button class="btn small" data-action="libSelClear">Clear selection</button></div>`;
  }
  /** A searchable list to choose from: rows [{ id, title, sub, thumb }]. */
  function pickerModal(title, rows, onPick, { hint = '', empty = 'Nothing to choose from.' } = {}) {
    openModal(`<div class="dialog narrow picker"><div class="dh"><h2>${esc(title)}</h2></div><div class="db"><div class="s3">
      ${hint ? `<p class="muted small" style="margin:0 0 8px">${hint}</p>` : ''}
      <div class="sidesearch libsearch" style="margin:0 0 8px;max-width:none">${icon('search')}<input id="pkQ" type="search" placeholder="Search" autocomplete="off"></div>
      <div class="rows pkrows" id="pkRows"></div></div></div>
      <div class="df"><button class="btn" data-action="close">Cancel</button></div></div>`);
    const draw = () => {
      const q = ($('#pkQ').value || '').toLowerCase().trim();
      const list = rows.filter(r => !q || (r.title + ' ' + (r.sub || '')).toLowerCase().includes(q)).slice(0, 80);
      $('#pkRows').innerHTML = list.length ? list.map(r => `<div class="rowi pkrow" data-pick="${esc(r.id)}">${r.thumb || ''}<span style="flex:1;min-width:0"><b class="ell" style="display:block">${esc(r.title)}</b>${r.sub ? `<span class="meta">${esc(r.sub)}</span>` : ''}</span>${icon('chevron')}</div>`).join('') : `<p class="muted">${q ? 'Nothing matches.' : esc(empty)}</p>`;
      $$('#pkRows [data-pick]').forEach(el => { el.onclick = async () => { closeModal(); await onPick(el.dataset.pick); }; });
    };
    $('#pkQ').oninput = draw; draw(); setTimeout(() => $('#pkQ').focus(), 30);
  }
  function itemPicker(title, onPick, hint) {
    const rows = state.snap.data.assets.filter(a => !INACTIVE.includes(a.status)).sort((a, b) => a.name.localeCompare(b.name, 'en-GB')).map(a => ({ id: a.id, title: a.name, sub: [a.category, a.location].filter(Boolean).join(' · '), thumb: thumb(a) }));
    pickerModal(title, rows, onPick, { hint, empty: 'You have no items yet.' });
  }
  function placePicker(title, onPick, hint) {
    const rows = locPaths().map(p => ({ id: p, title: p.split(' / ').pop(), sub: p.includes(' / ') ? p : '' }));
    pickerModal(title, rows, onPick, { hint, empty: 'No places yet.' });
  }
  async function moveItemsTo(ids, loc) {
    const n = await run(() => keep.bulkUpdate(ids, { location: loc }));
    if (n === undefined) return;
    toast(`✓ ${ids.length === 1 ? (asset(ids[0]) || {}).name || '1 item' : ids.length + ' items'} moved to ${loc}`, 3500);
    state.sel.clear(); await refresh();
  }
  async function libMoveIds(ids, to, label) {
    const n = await run(() => keep.libMove(ids, to));
    if (n === undefined) return;
    toast(`✓ ${ids.length === 1 ? '1 entry' : ids.length + ' entries'} moved to ${label}`, 3500);
    if (state.libPick) state.libPick.clear();
    await refresh();
  }
  function newFolderForm(ids) {
    openModal(`<form class="dialog narrow" id="nfForm"><div class="dh"><h2>New folder in Emails</h2></div><div class="db">
      <label class="f s3">Folder name<input name="folder" maxlength="120" required placeholder="e.g. Tax, Car, Holiday"></label></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Move here</button></div></form>`);
    $('#nfForm').onsubmit = async (ev) => { ev.preventDefault(); const f = ev.target.folder.value.trim(); if (!f) return; closeModal(); await libMoveIds(ids, { kind: 'data', folder: f }, 'Emails › ' + f); };
  }
  function linkPick(ids) {
    itemPicker(ids.length === 1 ? 'Link to an item' : `Link ${ids.length} entries to an item`, async (aid) => {
      const n = await run(() => keep.libLink(ids, aid, true));
      if (n !== undefined) { toast(`✓ Linked to ${(asset(aid) || {}).name || 'the item'}. It shows on the item's page.`, 4000); if (state.libPick) state.libPick.clear(); await refresh(); }
    }, 'The document stays where it is and also shows on the item’s page, under Documents and files.');
  }

  // ---------- right-click menus ----------
  function contextMenu(x, y, items) {
    closeMenus();
    const m = document.createElement('div');
    m.className = 'menu ctx';
    m.innerHTML = menuItems(items);
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(x, window.innerWidth - r.width - 8) + 'px';
    m.style.top = (y + r.height > window.innerHeight - 8 ? Math.max(8, y - r.height) : y) + 'px';
    const first = m.querySelector('button'); if (first) first.focus({ preventScroll: true });
  }
  document.addEventListener('contextmenu', (e) => {
    if (e.target.closest('input, textarea, .vframe')) return; // keep copy and paste
    const itemEl = e.target.closest('[data-open]');
    const libRow = e.target.closest('tr[data-lib]');
    const fileRow = e.target.closest('[data-libsel]');
    const placeRow = e.target.closest('.prow[data-place]');
    let items = null;
    if (fileRow && state.libId) {
      const f = fileRow.dataset.libsel;
      items = [{ label: 'View', action: 'libFileView', icon: 'file', data: { file: f } }, { label: 'Open in another app', action: 'libFileOpen', icon: 'upload', data: { file: f } }, { label: 'Save a copy…', action: 'libFileCopy', icon: 'download', data: { file: f } }, { label: 'Show the words found', action: 'libFileText', icon: 'search', data: { file: f } }, '-', { label: 'Remove this file', action: 'libFileRemove', icon: 'trash', danger: true, data: { file: f } }];
    } else if (libRow) {
      const id = libRow.dataset.lib, ids = state.libPick && state.libPick.has(id) && state.libPick.size > 1 ? [...state.libPick] : [id];
      items = [ids.length === 1 && { label: 'Open', action: 'libOpen', icon: 'file', data: { lib: id } }, ...libMoveItems(ids), '-', { label: ids.length > 1 ? `Bundle PDF of ${ids.length}…` : 'Make a PDF with contents page…', action: 'libBundle', icon: 'printer', data: { ids: JSON.stringify(ids) } }, '-', { label: ids.length > 1 ? `Delete ${ids.length}…` : 'Delete…', action: 'libDelMany', icon: 'trash', danger: true, data: { ids: JSON.stringify(ids) } }];
    } else if (itemEl && asset(itemEl.dataset.open)) {
      const a = asset(itemEl.dataset.open), ids = state.sel.has(a.id) && state.sel.size > 1 ? [...state.sel] : [a.id];
      items = ids.length > 1
        ? [{ head: `${ids.length} items` }, { label: 'Move to a place…', action: 'ctxMove', icon: 'pin', data: { ids: JSON.stringify(ids) } }, { label: 'Change…', action: 'bulkSel', icon: 'edit' }, { label: 'QR labels…', action: 'labelsSel', icon: 'qr' }, '-', { label: 'Delete…', action: 'deleteSel', icon: 'trash', danger: true }]
        : [{ label: 'Open', action: 'ctxOpen', icon: 'box', data: { id: a.id } }, { label: 'Edit…', action: 'ctxEdit', icon: 'edit', data: { id: a.id } }, { label: 'Move to a place…', action: 'ctxMove', icon: 'pin', data: { ids: JSON.stringify([a.id]) } }, { label: 'Link a document…', action: 'ctxLinkDoc', icon: 'letter', data: { id: a.id } }, '-',
          { label: 'Duplicate', action: 'ctxDup', icon: 'duplicate', data: { id: a.id } }, { label: 'Print QR label…', action: 'ctxLabel', icon: 'qr', data: { id: a.id } }, '-', { label: 'Delete', action: 'ctxDel', icon: 'trash', danger: true, data: { id: a.id } }];
    } else if (placeRow) {
      const p = placeRow.dataset.place;
      items = [{ head: p.split(' / ').pop() }, { label: 'Show in Items', action: 'filterLoc', icon: 'box', data: { loc: p } }, { label: 'Print label', action: 'placeLabelOne', icon: 'qr', data: { place: p } }];
    }
    if (!items) return;
    e.preventDefault();
    contextMenu(e.clientX, e.clientY, items);
  });

  // ---------- dragging items and documents onto a panel of places and folders ----------
  let dragInfo = null;
  function dropPanel(title, targets) {
    const p = document.createElement('div');
    p.className = 'droppanel'; p.id = 'dropPanel';
    p.innerHTML = `<div class="dh"><b>${esc(title)}</b><span class="meta">Drop on a place below</span></div><div class="db">${targets.map(t => t.head ? `<div class="mh menu-h">${esc(t.head)}</div>` : `<div class="droptarget" data-drop="${esc(JSON.stringify(t.to))}" style="padding-left:${10 + (t.depth || 0) * 16}px">${icon(t.icon || 'pin')}<span class="ell">${esc(t.label)}</span>${t.count !== undefined ? `<span class="c">${t.count}</span>` : ''}</div>`).join('')}</div>`;
    document.body.appendChild(p);
    $$('.droptarget', p).forEach(el => {
      el.ondragover = (ev) => { ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; el.classList.add('over'); };
      el.ondragleave = () => el.classList.remove('over');
      el.ondrop = async (ev) => { ev.preventDefault(); ev.stopPropagation(); el.classList.remove('over'); const to = JSON.parse(el.dataset.drop), info = dragInfo; endDrag(); await dropOn(info, to); };
    });
  }
  function endDrag() { const p = $('#dropPanel'); if (p) p.remove(); $$('.mrail.dropping').forEach(x => x.classList.remove('dropping')); $$('.dragging').forEach(x => x.classList.remove('dragging')); dragInfo = null; }
  async function dropOn(info, to) {
    if (!info) return;
    if (info.type === 'items') {
      if (to.newPlace) newPlaceForm((loc) => moveItemsTo(info.ids, loc));
      else await moveItemsTo(info.ids, to.loc);
    } else if (info.type === 'lib') {
      if (to.flag) { await run(() => Promise.all(info.ids.slice(to.flag === 'flag' ? -1 : 0).map(id => keep.libSave({ id, flag: to.flag }))), to.flag === 'flag' ? '✓ Flagged' : '✓ Marked done'); await refresh(); }
      else if (to.newFolder) newFolderForm(info.ids);
      else if (to.link) linkPick(info.ids);
      else if (to.vault !== undefined) { await run(() => Promise.all(info.ids.map(id => keep.libVault(id, to.vault)))); await refresh(); }
      else await libMoveIds(info.ids, to, to.caseName ? 'the case ' + to.caseName : (to.kind === 'document' ? 'Documents' : 'Emails') + (to.folder ? ' › ' + to.folder : ''));
    }
  }
  // dragging a file out of OpenSafe, to the desktop, a folder or an email: Windows does the copying
  document.addEventListener('dragstart', (e) => {
    const out = e.target.closest && e.target.closest('[data-dragout]');
    if (!out) return;
    e.preventDefault(); e.stopImmediatePropagation();
    keep.dragOut(out.dataset.dragout, out.dataset.file || '');
  }, true);
  document.addEventListener('dragstart', (e) => {
    if (e.target.closest && e.target.closest('[data-dragout]')) return;
    const mailRow = e.target.closest && e.target.closest('.mrow[draggable][data-ids]');
    if (mailRow) { // a conversation onto a folder (or Flagged, Done) on the left
      e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('application/x-opensafe', '1');
      dragInfo = { type: 'lib', ids: JSON.parse(mailRow.dataset.ids) };
      mailRow.classList.add('dragging'); $('.mrail') && $('.mrail').classList.add('dropping');
      return;
    }
    const libRow = e.target.closest && e.target.closest('tr[data-lib][draggable]');
    const itemEl = e.target.closest && e.target.closest('[data-open][draggable]');
    if (!libRow && !itemEl) return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-opensafe', '1');
    if (libRow) {
      const id = libRow.dataset.lib, ids = state.libPick && state.libPick.has(id) ? [...state.libPick] : [id];
      dragInfo = { type: 'lib', ids };
      const unlocked = state.snap.security.vault.unlocked;
      const t = [{ head: 'Move to' }, { label: 'Documents', icon: 'letter', to: { kind: 'document' } }, { label: 'Emails', icon: 'mail', to: { kind: 'data', folder: '' } },
        ...libFolders().map(f => ({ label: f, icon: 'folder', depth: 1, to: { kind: 'data', folder: f } })), { label: 'New folder in Emails…', icon: 'plus', depth: 1, to: { newFolder: true } },
        { head: 'Also' }, { label: 'Link to an item…', icon: 'box', to: { link: true } }, unlocked && { label: 'Vault', icon: 'lock', to: { vault: true } }].filter(Boolean);
      dropPanel(ids.length === 1 ? 'Move 1 entry' : `Move ${ids.length} entries`, t);
      $$('tr[data-lib]').forEach(r => { if (ids.includes(r.dataset.lib)) r.classList.add('dragging'); });
    } else {
      const id = itemEl.dataset.open, ids = state.sel.has(id) ? [...state.sel] : [id];
      dragInfo = { type: 'items', ids };
      const by = state.snap.summary.byLocation || {};
      const t = locPaths().map(p => ({ label: p.split(' / ').pop(), depth: p.split(' / ').length - 1, icon: p.includes(' / ') ? 'box' : 'pin', count: (by[p] || {}).count || 0, to: { loc: p } }));
      t.push({ label: 'New place…', icon: 'plus', to: { newPlace: true } });
      dropPanel(ids.length === 1 ? `Move ${(asset(id) || {}).name || 'item'}` : `Move ${ids.length} items`, t);
      $$('[data-open]').forEach(r => { if (ids.includes(r.dataset.open)) r.classList.add('dragging'); });
    }
    const g = document.createElement('div'); g.className = 'dragghost'; g.textContent = dragInfo.ids.length === 1 ? (dragInfo.type === 'items' ? (asset(dragInfo.ids[0]) || {}).name : (libEntry(dragInfo.ids[0]) || {}).title) || '1' : `${dragInfo.ids.length} selected`;
    document.body.appendChild(g); e.dataTransfer.setDragImage(g, 10, 10); setTimeout(() => g.remove(), 0);
  });
  document.addEventListener('dragend', () => setTimeout(endDrag, 50));
  // Outlook's keys on the Emails page: Delete, Insert (flag), Ctrl+Q (read), Ctrl+U (unread)
  document.addEventListener('keydown', (e) => {
    if (state.view !== 'files' || state.mailTab === 'other' || !$('#mailList') || $('#modal:not(.hidden)')) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    const ts = mailTargets(); if (!ts.length) return;
    const k = e.key.toLowerCase();
    if (e.key === 'Delete' && !e.ctrlKey) { e.preventDefault(); mailRun('delete', ts); }
    else if (e.key === 'Insert') { e.preventDefault(); mailRun(ts.every(t => t.flag === 'flag') ? 'unflag' : 'flag', ts); }
    else if (e.ctrlKey && !e.shiftKey && k === 'q') { e.preventDefault(); mailRun('read', ts); }
    else if (e.ctrlKey && !e.shiftKey && k === 'u') { e.preventDefault(); mailRun('unread', ts); }
  });
  // a case story's "what needs doing": tick done; the story folds away and stays folded
  document.addEventListener('change', async (e) => {
    const t = e.target; if (!t.dataset || t.dataset.storytodo === undefined) return;
    await run(() => keep.caseStoryTodo(t.dataset.case, Number(t.dataset.storytodo), t.checked)); await refresh();
  });
  document.addEventListener('toggle', (e) => { if (e.target.dataset && e.target.dataset.storyopen) state.storyOpen = e.target.open; }, true);
  // the Emails list by keyboard: ↑ ↓ read the next or previous conversation
  document.addEventListener('keydown', (e) => {
    const r = e.target.closest && e.target.closest('#mailList .mrow');
    if (!r || e.ctrlKey || e.altKey || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    const rows = $$('#mailList .mrow'), i = rows.indexOf(r), n = rows[i + (e.key === 'ArrowDown' ? 1 : -1)];
    e.preventDefault();
    if (n) { mailShow(n.dataset.k); n.focus(); n.scrollIntoView({ block: 'nearest' }); }
  });
  // the folder tree by keyboard: ↑ ↓ move, → opens, ← closes or goes up, Enter opens the folder
  document.addEventListener('keydown', (e) => {
    const r = e.target.closest && e.target.closest('.frow');
    if (!r || e.ctrlKey || e.altKey) return;
    const rows = $$('.ftree .frow'), i = rows.indexOf(r), k = r.dataset.k, exp = r.getAttribute('aria-expanded');
    const refocus = (key) => { const x = $$('.ftree .frow').find(y => y.dataset.k === key); if (x) x.focus(); };
    if (e.key === 'ArrowDown' && rows[i + 1]) { e.preventDefault(); rows[i + 1].focus(); }
    else if (e.key === 'ArrowUp' && rows[i - 1]) { e.preventDefault(); rows[i - 1].focus(); }
    else if (e.key === 'ArrowRight' && exp === 'false') { e.preventDefault(); fOpen().add(k); fOpen().delete('-' + k); fSaveOpen(); render(); refocus(k); }
    else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (exp === 'true') { const t = r.querySelector('.ftog'); if (t) t.click(); refocus(k); }
      else { const pre = /^[dac]:/.test(k) ? k.slice(0, 2) : '', F = pre ? k.slice(2) : k, up = F.includes(' / ') ? pre + F.split(' / ').slice(0, -1).join(' / ') : pre; if (up !== k) refocus(up); }
    } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); r.click(); refocus(k); }
  });
  // folders and places in the folder browser take drops too
  document.addEventListener('dragover', (e) => {
    const t = dragInfo && e.target.closest && e.target.closest('[data-fdrop]');
    if (!t) return;
    const to = JSON.parse(t.dataset.fdrop);
    if ((dragInfo.type === 'items') !== (to.loc !== undefined)) return; // items onto places, documents onto folders
    e.preventDefault(); e.dataTransfer.dropEffect = 'move';
    $$('.fover').forEach(x => x !== t && x.classList.remove('fover')); t.classList.add('fover');
    // hovering on a closed folder opens it after a moment, like Outlook
    if (t.classList.contains('frow') && t.getAttribute('aria-expanded') === 'false') { clearTimeout(dragInfo.openT); dragInfo.openT = setTimeout(() => { if (dragInfo && t.isConnected) { fOpen().add(t.dataset.k); fSaveOpen(); const keepInfo = dragInfo; render(); dragInfo = keepInfo; } }, 900); }
  });
  document.addEventListener('dragleave', (e) => { const t = e.target.closest && e.target.closest('[data-fdrop]'); if (t) t.classList.remove('fover'); });
  document.addEventListener('drop', async (e) => {
    const t = dragInfo && e.target.closest && e.target.closest('[data-fdrop]');
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    const to = JSON.parse(t.dataset.fdrop), info = dragInfo; endDrag();
    await dropOn(info, to);
  }, true);

  // ---------- one search for everything ----------
  // ---------- Help and What's new ----------
  const NEWS = [
    ['2.80.1', 'Bug fixes', ['Paperwork → Folders, moving files, the phone app page and other places still said <b>Data</b>: they now say <b>Emails</b>.', 'Headings no longer split a word in two (for example "Subscription s").', 'Inbox: a letter with no file attached says so (and how to add one) instead of "still reading its words" for ever.', 'Transactions: an empty month says when your latest payment was, with buttons to show it or all months; <b>Split</b> shows when you point at a row, so it doesn\'t look like part of the amount.', 'Save more: council tax, rent, mortgage and water are no longer offered as bills to cancel; "the last 1 months" now reads "Last month".']],
    ['2.80.0', 'Suggested categories, and getting ready for a call', ['<b>Transactions → Secretary: suggest categories</b>: the secretary suggests a category for each payment with none, grouped by payee. Tick or change them; <b>Next time</b> makes a rule for that payee. Nothing changes until you press the button.', '<b>Get ready for a phone call</b> (a case\'s Secretary menu, or a contact\'s page): a sheet with the number, your references, what was said last time, questions to ask and what to have to hand, each pointing to its letter. <b>Start the call note</b> turns it into the call\'s notes.']],
    ['2.79.2', 'Cleaner descriptions from PDF statements', ['Fixed: boxes beside the transaction table and small print below it (on Nationwide\'s PDFs: "Receiving an international payment? BIC… IBAN…", the alerts text) ended up in the descriptions.', 'To tidy a statement you imported before, import the same PDF again: nothing is added twice, and the descriptions are read again (categories and notes stay; anything you changed yourself is left alone).']],
    ['2.79.1', 'PDF statements in the right year', ['Fixed: statements that print dates without the year (Nationwide\'s PDFs) could be read years out, because of an old date in the small print, so they sorted below your other accounts. The year is now worked out from the statement\'s own dates.', 'To fix one already imported: Transactions → More → <b>Imports…</b> → <b>Change the year…</b> (categories and notes stay).']],
    ['2.79.0', 'Sort and filter transactions', ['Money → Transactions has a <b>Sort</b> list: date (newest or oldest first), description A to Z or Z to A, biggest money out or in, amount largest or smallest, category A to Z or Z to A, or account. It\'s remembered.', 'Click the <b>Date</b>, <b>Description</b>, <b>Category</b> or <b>Amount</b> heading to sort by it; click again to turn it round.', '<b>Money out</b> is a new quick filter, and <b>Filters</b> adds From and To dates, at least and at most £, the type of payment (contactless, direct debit…) and Has a note. <b>Clear these filters</b> turns them off.']],
    ['2.78.0', 'Secretary autopilot', ['<b>Settings → Secretary → 5. Autopilot</b> (off until you turn it on): when the secretary reads a new letter or email, it does the clear-cut things itself: a reminder for the deadline, the appointment in your Calendar, and putting it in the case it belongs to (only a case you already have). Tick off any of the three.', 'It never changes anything you set yourself, and doesn\'t add an appointment that\'s already in your Calendar.', '<b>What the secretary did</b> on Home and the Inbox lists each thing with a link to the letter and <b>Undo</b>, plus <b>Undo all of today\'s</b> and <b>Everything it\'s done</b>. Anything you undo isn\'t done again for that letter.', 'A Windows notification says how many things it did when OpenSafe isn\'t in front.']],
    ['2.77.1', 'The secretary no longer gets stuck', ['Fixed: <b>Find my cases</b> and <b>Write the story</b> could sit at the same percentage for ever. Small models on a laptop sometimes keep writing blank lines (or the same words) and never finish. OpenSafe now notices that, stops it, and uses what was written; there\'s a limit on how long an answer can be, and a plain message if the secretary stops answering for four minutes.', 'The bar keeps moving while the secretary writes, and shows how many words it has written so far.']],
    ['2.77.0', 'Which bank each payment came from, in colour', ['In <b>Transactions</b> every payment shows its bank and account, and each account has its own colour (a bar and tint on its rows). The key at the top shows every account: click one to see only that account, or its coloured dot to change its colour.']],
    ['2.76.0', 'Find my cases in its own window, with a progress bar', ['<b>Find my cases</b> opens in its own window, so you can carry on using OpenSafe. A bar fills to 100% as it goes, and the taskbar button flashes when it\'s ready; it fills again while it writes the stories of the cases you make.', 'The secretary reads them in parts of about 25, grouped by sender, which works better on a laptop.', '<b>Write the story</b> on a case shows a bar too, and you can use the rest of OpenSafe meanwhile.']],
    ['2.75.1', 'Find my cases: better suggestions', ['Before the secretary reads anything, <b>Find my cases</b> now finds what clearly goes with a case you have: the same email conversation, the case\'s reference, or the same sender. Each suggestion says why, and the secretary then looks at the rest, grouped by sender. Works without the secretary too.', 'The ticks in Find my cases are the right size again, and "The papers don\'t say" no longer shows as a reason.']],
    ['2.75.0', 'The secretary builds your cases and tells their story', ['<b>Cases → Find my cases…</b>: the secretary reads your letters, emails and calls that aren\'t in a case and suggests new cases for what belongs together, and what belongs to cases you have. You tick what\'s right; nothing moves until you say.', 'At the top of a case, <b>Write the story</b>: where we are, what needs doing and by when (Add as a step, tick when done), what you\'re waiting for, and the story so far, with a numbered link on every fact that opens the letter, email or call it came from. <b>Update the story</b> when new things arrive.']],
    ['2.74.0', 'Scan from your scanner', ['<b>Documents → More → Scan from a scanner on this PC…</b>: the glass or the feeder, colour or greyscale, as many pages as you like, put in order, saved as one PDF document whose words OpenSafe reads. It uses Windows\' own scanning, so nothing else is installed.']],
    ['2.73.0', 'Attachments, and evidence PDFs of emails', ['<b>Emails → Attachments</b>: every attachment of every email in one list, with who sent it, the email it came with, and whether it\'s already kept in Documents (by its contents). Filter it, tick several, then <b>Add to Documents</b> or <b>Save to a folder…</b>.', 'A conversation\'s <b>⋯ → Evidence PDF (with attachments)…</b>: each email with its attachments straight after it, each after a page saying which email it came with. Bundle PDFs with emails in them have the same option.']],
    ['2.72.0', 'The secretary reads your emails; email rules', ['New emails are read by the secretary in the background: the reading pane shows what each is about, what to do and by when, any appointment and its case, with Remind me, Add to calendar and Put in case. The list shows <b>Reply needed</b>, <b>Pay</b> and the like. Older emails: <b>Ask the secretary to read it</b>.', '<b>Rules</b>, like Outlook\'s (⚙ → Rules…, or an email\'s ⋯ → Make a rule for emails like this…): who it\'s from, words in the subject or the email, attachments → move to a folder, flag, put in a case, mark read. They run on every email you import, and <b>Run now</b> runs them on the ones you have.', 'Importing emails now stays on the Emails page.']],
    ['2.71.0', 'Emails, like Outlook', ['A command bar along the top (Import, Delete, Move to, Flag, Mark done, Read/Unread, Case, View…), the folder pane, the message list and the reading pane.', '<b>Drag the dividers</b> to make columns wider or narrower; <b>«</b> hides the folder pane; <b>View ▾</b> puts the reading pane on the right, at the bottom, or hides it. Your layout is remembered.', '<b>Unread</b> emails are bold until you open them, with counts in the folder pane and the sidebar. <b>Ctrl+click</b> or <b>Shift+click</b> to pick several; quick flag, read and delete buttons on each row; Delete, Insert, Ctrl+Q and Ctrl+U keys.', '<b>Reply</b> opens your own email app with the address and subject filled in. Long Exchange addresses are tidied, and nothing scrolls sideways any more.']],
    ['2.70.0', 'Emails: folders, flags and sorting', ['Emails has three columns, like Outlook: <b>All emails</b>, <b>Flagged</b>, <b>Done</b>, your <b>folders</b> and your <b>senders</b> on the left, the conversations in the middle, and the one you\'re reading on the right.', '<b>Flag</b> a conversation to keep it in Flagged until you <b>Mark done</b>; flag it with a reply-by date to see it in Reminders and the Calendar. The number flagged shows beside Emails in the sidebar.', '<b>Sort into folders…</b> suggests a folder for every conversation, or <b>a folder for each sender</b>; <b>Move ▾</b>, or drag a conversation onto a folder on the left.', '<b>Sort ▾</b>: newest, oldest, sender, subject or most attachments, with headings; <b>Filter ▾</b> for when, attachments, case and sender. ↑ and ↓ move through the list. Attachments have their own Save and Add to Documents buttons.']],
    ['2.69.0', 'Find duplicates checks everything, by what\'s inside', ['Every <b>Find duplicates…</b> button now looks through everything at once: items, documents, emails, places, folders and cases.', 'Files are compared by their contents, not their names: the exact same file under any name, different files with the same words inside (a letter scanned twice, a PDF downloaded twice), and the same email saved twice (.eml and .msg).', 'Items with the same photo, receipt or manual are found too, and a file kept with an item and also in Documents or Emails is shown for you to decide.']],
    ['2.68.0', 'Data is now Emails', ['<b>Paperwork → Data</b> is now <b>Emails</b>, made for reading emails: conversations on the left (replies and forwards sit with the email they answer), the one you pick on the right, newest email open, with who it\'s from and to, the date and time, and its attachments.', '<b>Import emails ▾</b>: .eml and .msg files, or a whole .mbox mailbox (Gmail\'s download), plus <b>How do I save emails from Outlook or Gmail?</b> with the steps.', 'An attachment\'s <b>⋯ → Add to Documents</b> keeps it as a letter, dated and from the same as the email. <b>Conversation ▾</b> puts a whole conversation in a case, on your phone or in a Bundle PDF.', 'Filters for From, When, Case and Attachments. Emails you kept before have their details read in the background.', 'Other files that were in Data are under <b>Other files</b>. <b>Find documents on this PC</b> now puts emails in Emails and spreadsheets in Documents.']],
    ['2.67.0', 'Envelopes; the secretary plans your week', ['On a letter you wrote: <b>More → Print an envelope or label…</b> (DL or C5 envelope, or one address label on a sheet of 21, at the position you choose). The letter form has an <b>Envelope…</b> button too.', 'Home → <b>Plan my week</b>: the secretary reads the next seven days (appointments, reminders, dates in letters, bills) and the Inbox, and writes a plan: what to do first, then day by day.']],
    ['2.66.0', 'Pin to Home; saved searches', ['A <b>pin</b> button on papers, cases, items and projects puts them in a <b>Pinned</b> row at the top of Home, one click away. Click it again to unpin.', 'Documents and Data: a new <b>When</b> filter (last 30 days, 3 months, this year, last year, 12 months), and <b>Save this search…</b> keeps a search with its filters. It sits above the list and always shows what matches now.']],
    ['2.65.0', 'Find documents on this PC', ['Documents → <b>More → Find documents on this PC…</b>: tick where to look (Documents, Desktop, Downloads, OneDrive, other drives, or any folder) and what kinds of file, and OpenSafe lists what it finds, folder by folder.', 'Ones already in OpenSafe, and copies of the same file, are marked. Untick any you don\'t want; the rest go into folders named after where they were found.', 'Nothing is added until you say, and found papers don\'t fill up the Inbox.']],
    ['2.64.0', 'Read aloud', ['On a letter: <b>More → Read it aloud</b>. A bar at the bottom pauses or stops it, and picks the voice and speed.', 'The secretary\'s window has <b>Read aloud</b> for its answer too.', 'It uses the voices installed in Windows, on this PC, so nothing is sent anywhere. If there are none, it says how to add one.']],
    ['2.63.0', 'Evidence check; everything with one organisation', ['Case → <b>What I need to prove → What am I missing?</b>: the secretary reads your points, the words you linked and the case, says how strong each point looks and what else could help, and suggests points you might also need to show. Tick what to keep.', 'Contacts → <b>Everything with them</b>: every letter, reply, phone call (with what they promised) and appointment with that organisation, newest first, by case if you like.']],
    ['2.62.0', 'Compare two letters; appointments from letters', ['On a letter: <b>More → Compare with another letter…</b> puts the amounts of money and dates from both side by side, with what changed, what\'s only in one, and (if you want) what stayed the same. <b>Explain what changed</b> has the secretary go through it, quoting both letters.', '<b>Inbox:</b> when a new letter sets an appointment, assessment, hearing or call, the secretary picks out the date, time and place, and <b>Add to calendar</b> fills them in for you.']],
    ['2.61.1', 'Menus on top again', ['Fixed: More and other drop-down menus opened behind the cards and filters below them, so they couldn\'t be read. Every menu now opens on top.', 'A long menu that doesn\'t fit the window now fits and scrolls inside.']],
    ['2.61.0', 'More colour and movement', ['<b>Colourful</b> look (Settings → Look & layout → Colour): each section and page in its own colour, in the sidebar, across the top of each page and on the cards. <b>Calm</b> keeps the plainer look.', 'More movement: figures count up, the section you open hops, new counts bump, today rings in the Calendar, and a ✓ gives a little burst of colour.', 'Fixed: animations only started after changing the Animations setting; they now follow it from the start (and turn off when Windows asks for less motion).']],
    ['2.60.0', 'Simpler to use', ['The secretary has its own <b>Settings → Secretary</b> tab, and every "Set it up" link goes straight there.', '<b>Getting started</b> now includes starting a case, the secretary and the phone app.', 'Phone calls open with what was said first; letters and calls with no files no longer show empty boxes, blank pictures or "0".', 'Money → Today: when Safe to spend can\'t be worked out, it says why in one line with the buttons to fix it.', 'Settings → how many days ahead you\'re reminded saves as soon as you change it.']],
    ['2.59.0', 'What I need to prove', ['A new tab on every case: the points you need to show, and the letters that back each one up, with the words that show it. Points with no evidence yet stand out.', '<b>Find letters that might show it</b> looks through the case for you; one click links a letter with the words it found.', 'In the case\'s <b>Bundle PDF</b>, the list can go at the front with the document number for each piece of evidence.']],
    ['2.58.0', 'Print the calendar; the secretary gets you ready', ['<b>Calendar → Print…</b>: the month or the week as a PDF to print.', 'In an appointment, <b>Suggest…</b>: the secretary reads the letter and the case and suggests questions to ask and things to bring. Tick the ones you want; they go into the appointment and its pack.']],
    ['2.57.0', 'Calendar and speaking on the phone', ['<b>OpenSafe Capture → Calendar</b>: a month with your appointments, reminders and bills. Add, change or delete appointments on the phone; they come to the PC with your next Send.', '<b>Speak instead of typing</b>: a microphone button on every box for writing in Capture. On the phone itself where Chrome can (after a one-time English download); otherwise it asks before using Chrome\'s online speech service.', 'Capture\'s quick buttons now include <b>Calendar</b> and <b>Log a call</b>.']],
    ['2.56.0', 'Week view and appointment packs', ['<b>Calendar → Week</b>: appointments as blocks at their times, side by side when they overlap. Click an empty half-hour to add one there.', 'Appointments can hold <b>your questions</b> and <b>what to bring</b>.', '<b>Appointment pack…</b> makes one PDF to take along: when and where, your questions with space for answers, a tick list of what to bring, the letter\'s key points, the latest events in the case, then the letters you choose.']],
    ['2.55.0', 'Ask by meaning', ['<b>Settings → Secretary → 4. Ask by meaning</b>: a small extra model (nomic-embed-text, 274 MB) works out what each passage of your papers means, in the background on this PC.', 'Then <b>Ask the secretary</b> also finds letters that say the same thing in other words, not just the same words, and puts both kinds of match together.', 'Only numbers are kept (not your words), encrypted when password protection is on. Papers in the vault are left out.']],
    ['2.54.0', 'Calendar', ['<b>Home → Calendar</b>: a month of everything with a date: your appointments, dates found in letters (assessments, hearings), reminders, and bills and income. Tick the kinds you want to see.', 'Click a day to see it in full, and anything on it to open it. <b>Add appointment</b> with a time and place; it shows in Reminders the week before. A date from a letter can be made an appointment in one click.', '<b>Export…</b> saves the next 12 months as a calendar file for Google Calendar, Outlook or your phone. It\'s a copy, so export again after changes.']],
    ['2.53.0', 'Inbox, with the secretary reading in the background', ['<b>Paperwork → Inbox</b>: new letters from other people land here (added, scanned, from the watched folder or your phone).', 'If the secretary is set up, it reads each one in the background, one at a time, and says what it is, what to do and by when (with the letter\'s own words), which case it belongs to, and drafts a reply when one is needed. It waits while you\'re using the secretary yourself.', 'One click each: <b>Done</b>, <b>Remind me by…</b>, <b>Put in the case</b>, <b>Use the draft reply</b>. Without the secretary, the key points show instead.']],
    ['2.52.0', 'Benefits & pensions', ['<b>Money → Benefits &amp; pensions</b>: each benefit, pension or compensation award with its amount, how often it\'s paid, its parts (e.g. PIP daily living and mobility), the award period, review date, reference and case.', 'Every payment is checked against your bank statements: ✓ arrived, ≠ a different amount, ✗ not found. You\'re reminded before a review (60 days) or the end of an award (90 days), and when a payment doesn\'t arrive.', 'Income in Bills &amp; income that looks like a benefit or pension is suggested, so one click starts tracking it. An award is kept in Bills &amp; income for you, so Today and the forecast count it once.']],
    ['2.51.0', 'Statements out, statements in', ['<b>Income and expenditure statement</b> (Money → More): your monthly income and spending averaged over 3, 6 or 12 whole months, grouped like such statements usually are, with your regular bills, debts and a line to sign, as a PDF, and a copy in Documents (in a case) if you want. For CMS, benefits, a debt adviser or a landlord.', '<b>Export</b> the Transactions list as it\'s filtered, to Excel or CSV (Transactions → More).', '<b>Search everything</b> finds payments too, by name, category, account or amount (type 45.99).', 'Bank statements saved into your <b>watched folder</b> are recognised, kept in Documents, and offered on Money → Today to import.', '<b>Ask the secretary about my spending</b> now reads the payments your question is about, with the totals worked out for it, so it can answer "how much did I spend at Tesco in October?"']],
    ['2.50.0', 'Fix transactions, tidy names, statement reminders, and Money on your phone', ['<b>Change a transaction</b>: click its description in Transactions to fix the date, amount, description or note, ignore a balance that was read wrongly, or delete it (Ctrl+Z undoes it).', 'When you import, dates that don\'t fit the rest of the statement (years away, or in the future) are listed with a <b>Fix</b> button.', '<b>Tidy names</b>: bills and income named like "Bank credit JS••••3744A DWP PIP ••••1356" become "DWP PIP"; Bills &amp; income offers to tidy ones you\'ve already added.', '<b>Import a statement</b> reminders, once an account\'s latest statement is a month old (switch it off per account in Budget settings).', 'OpenSafe Capture shows <b>Money</b> on Home: safe to spend a day, bills due in the next two weeks, spending against your limits and tips, from your latest inventory file.']],
    ['2.49.1', 'Fix: safe to spend and the run-short warning', ['An account whose latest balance was years old (for example a row with a date read wrongly) made <b>Today</b> and the run-short warning count years of everyday spending, giving a huge shortfall. Such an account is now left out, and named, with a link to its payments so you can check them. An account whose statements stop 6 weeks or more before your others is left out too.', 'If your latest statement is more than 6 weeks old, Today asks for a newer one instead of guessing.', 'When your statements don\'t reach this month yet, Today shows the latest month they cover.']],
    ['2.49.0', 'Money, made simpler', ['Money now has six pages in the order you need them: <b>Today</b>, <b>Transactions</b>, <b>Bills &amp; income</b>, <b>Budgets &amp; goals</b>, <b>Save more</b> and <b>Reports</b>.', '<b>Today</b> shows what you can <b>safely spend each day until payday</b>, what\'s due this week, money in, bills paid and everyday spending this month, spending by category against your usual, the latest payments, and what needs sorting.', '<b>Transactions</b> has quick filters: needs a category, last 7 days, bills, money in. <b>Bills &amp; income</b> now includes the next 6 weeks and your expected balance.', '<b>Budgets &amp; goals</b>: type a monthly limit next to each category and what you usually spend, or set them all from your usual in one go. Savings goals are on the same page.', 'Bills found in your statements get a category from their name (rent, council tax, a gym, energy, a known shop), which you can change before adding them.']],
    ['2.48.0', 'Your spending habits, and saving tips from them', ['<b>Money → Ways to save → Your spending habits</b>: your usual month for each category, where the money goes, how much goes in the week after payday and at weekends, and how this month is going, learned from your statements.', '<b>Tips</b> from your habits, each with what it could save a year. <b>Not for me</b> hides one for three months.', '<b>Ask the secretary → Ideas for saving more</b>: the AI on your PC reads the same figures and suggests savings, showing how each is worked out.']],
    ['2.47.2', 'Shopping gets its category on its own', ['Payments to well-known shops now get a category without a rule: Tesco, Sainsbury\'s, Asda, Morrisons, Aldi, Lidl and other supermarkets in <b>Groceries</b>; their petrol stations and Shell, BP and Esso in <b>Fuel and transport</b>; plus cafés and takeaways, phone, energy, water, DIY, clothes, pets, chemists and more.', 'Your own rules still come first, and a category you\'ve chosen is never changed. Payments already imported with no category are filled in once.']],
    ['2.47.1', 'Fix: bills and income not found in your statements', ['<b>Found in your statements</b> (Money → Bills &amp; income) missed most regular payments when your latest statement was a few weeks old, when the bank adds a reference that changes each time, when one payment moved because of a weekend or bank holiday, and for payments 30 days apart (wrongly tried as every 4 weeks). All four are fixed.']],
    ['2.47.0', 'Projects on your phone, and shortcuts', ['<b>OpenSafe Capture → Items → Projects</b>: tick steps, add steps and spending on the phone; they come back to the PC with your next Send (load a new inventory file on the phone first).', 'Long-press the Capture icon for shortcuts: Scan a label, Scan a letter, Spending receipt, Log a call.']],
    ['2.46.0', 'Project photos, payments and PDFs; key points only from letters', ['<b>Photos</b> on projects: before, during and after, with a caption, and linked to a part of the mind map or a step.', '<b>Money → Transactions → Add to a project…</b>: bank payments count as Spent on the project, so nothing is typed in twice.', '<b>Print or save as PDF</b> for a project or a case\'s plan: the mind map drawn, choices, steps, money, notes and photos.', '<b>Key points</b> now come only from letters and papers from someone else, not your own guides and notes. On any document, <b>More → Don\'t read key points from this</b> (or <b>Read key points from this</b>) decides for that one.']],
    ['2.45.1', 'One place to ask: Ask the secretary', ['<b>Ask your paperwork</b> is now <b>Ask the secretary…</b>: one box for any question, on Documents, Cases and Folders, in the Home buttons and Ctrl+K (on a case: <b>Secretary → Ask about this case…</b>).', 'As well as your letters and files, it now finds the <b>items</b> and <b>projects</b> your question is about, and its [numbers] open them.', 'If the secretary isn\'t set up or Ollama isn\'t running, the same box shows the matching passages from your papers instead, as before.']],
    ['2.45.0', 'Projects: mind maps, pros and cons, steps and a budget', ['<b>Home → Projects</b> (or <b>New → Project…</b>) is for anything you\'re working through: restoring a boat, house plans, a garden, a big decision. Link the items and documents that go with it.', 'Each project has a <b>mind map</b> (drag the bubbles, Tab adds a branch), <b>pros and cons</b> with how much each matters and a score, <b>steps</b> with dates, costs and who (dated steps show in Reminders), and a <b>budget</b> with spending and notes.', 'Every case has the same tools on a new <b>Plan</b> tab.', 'With the secretary set up, it can suggest branches, break a goal into steps, suggest pros and cons, and say what you might be missing or do next. You tick which suggestions to add.']],
    ['2.44.1', 'The secretary works in its own window', ['Explain, Draft a reply, Brief me, What next and Ask the secretary now open in their own window, so you can carry on using OpenSafe while it reads. Its taskbar button flashes when the answer is ready, and you can have more than one going.', 'In that window, click a [number] to open the letter in OpenSafe. A drafted reply has <b>Put it in a letter</b>, which opens it as a new letter in OpenSafe.']],
    ['2.44.0', 'Key points, and a secretary on your PC', ['<b>Key points</b>: when OpenSafe reads a letter, it picks out decisions, money, levels, what they want, dates, deadlines and your right to challenge it, with the letter\'s own sentence. They show on the letter, on the case\'s timeline, and in the case summary as <b>What they\'ve said</b>. Hide any that are wrong.', '<b>The secretary</b>: an AI that runs on this PC (through the free Ollama app), so your papers never leave it. <b>Explain this letter</b>, <b>Draft a reply…</b>, <b>Brief me on this case</b>, <b>What should I do next?</b> and <b>Ask the secretary</b>, each pointing to the letters it read. Set it up in Settings → Look &amp; layout → Secretary.']],
    ['2.43.1', 'Fix: menus closing by themselves', ['A menu (such as <b>More</b> on a letter) no longer closes by itself when OpenSafe finishes reading a file in the background.', 'Behind the scenes: the automatic checks that had stopped working (password protection and the vault, the document reader, letters) work again.']],
    ['2.43.0', 'Phone app: sort, edit, share, stolen, wish list, parking', ['Capture (the phone app): sort the inventory by name, value, place or type, show one type or place, and see what it\'s worth.', '<b>Edit details</b> on the phone: name, make, serial number, prices, dates and mileage, sent to the PC like other changes.', '<b>Share</b> an item, and <b>It\'s been stolen</b>: what to do, and a report with the serial number, registration and photos for the police and your insurer.', '<b>Wish list</b> and <b>Where I parked</b> (with walking directions back), on the phone only.', 'A reminder on the phone when things have been waiting two days to go to the PC.', '<b>Can take it back until</b> on items (PC and phone): the last day to return it, with a reminder.', '<b>Include manuals</b> when saving the inventory for the phone, to read them offline.']],
    ['2.42.0', 'Upkeep, fuel, meters, pets, emails and faulty goods', ['A new <b>Upkeep</b> tab on every item: jobs that come round again (a service every year or 10,000 miles, flea treatment every month, a boiler service), with reminders. <b>Done…</b> notes it in the service log and sets the next one. Quick-add buttons suggest the usual ones.', '<b>Spares and parts</b> on Upkeep: what you keep for it, the part number and where.', 'Vehicles and boats get a <b>Fuel</b> tab: fill-ups, miles per gallon, cost per mile and what you spent in the last year.', 'New kinds of item: <b>a pet</b> (microchip, vet, food; a vet and care log) and <b>a meter</b> (gas, electricity, water) with a <b>Readings</b> tab showing use per day.', '<b>More → It\'s faulty: letter to the seller…</b> on an item writes a letter under the Consumer Rights Act 2015, worded for how long you\'ve had it (30 days, six months, after that).', '<b>Import emails from a mailbox file (.mbox)</b>: Gmail\'s download from Google Takeout, or Thunderbird. Pick which emails to keep by sender, subject, label or date.']],
    ['2.41.0', 'Expiry dates, receipts for items, paying twice and space used', ['<b>Runs out on</b> for documents and Data (passport, licence, MOT certificate, card): a reminder 60 days before. OpenSafe reads it from the words too ("Date of expiry", "Valid until", the passport style "12 MAR /MARS 30") and asks you to tick it.', 'A receipt, order or invoice that mentions something you own (serial number, barcode, model or its name) offers <b>Link it to …</b> that item, so it\'s there for a claim.', '<b>Covered twice?</b> on Insurance: two policies of the same kind running at once.', '<b>Paying twice?</b> on Ways to save: two payments to the same place, the same subscription from two accounts, or two services doing the same job.', '<b>Space used</b> in Import &amp; backup: what takes up room, and the biggest files.']],
    ['2.40.0', 'Reply-by dates and cases read from letters', ['When OpenSafe reads a letter, it now looks for the date you\'re asked to reply or act by ("please send … within 28 days of the date of this letter", "return the form by 12 December 2026") and shows the sentence it came from. Tick it to get a reminder.', 'It also suggests the case a letter belongs to when its reference is the same as letters already in a case.', 'Everything it suggests is ticked on the letter\'s page: untick what\'s wrong and click <b>Use ticked</b>. Waiting ones show as dashed pills in Documents and in Home → Needs you.', 'Letters already in OpenSafe are looked at too, the next time it opens.', 'On a narrow window, a page\'s main button stays on the right.', 'Fixed: the Settings tabs (and so <b>Updates</b> on Look & layout) had gone missing in 2.39.0. <b>Check for updates</b> is in Ctrl+K too.']],
    ['2.39.0', 'A tidier OpenSafe', ['Each page now has at most three buttons along the top: the main one, Ask, and <b>More ▾</b> for the rest. Nothing has gone: <b>Sort into folders</b>, <b>Find duplicates</b>, <b>Add a folder from the PC</b>, <b>New case</b>, <b>Log a phone call</b> and <b>Deleted</b> are under More; on a case, the bundle and the summary PDF are under <b>Print or PDF</b>.', 'The tabs along the top of each page are gone, because the same pages are listed in the sidebar. To have the tabs back, untick the sidebar list in Settings → Look & layout → Sections and pages.', 'The <b>All / Cases</b> switch in Documents has gone: cases have their own page, <b>Paperwork → Cases</b>.', 'Home: smaller quick buttons on one line, and the items missing a receipt, photo, serial number or insurer are one line in Needs you, not four.', 'A long case name no longer pushes its buttons onto a second line, and on a narrow window the Ask buttons shrink to the magnifying glass.']],
    ['2.38.1', 'Fix: Add documents to this case', ['The list in <b>More → Add documents to this case…</b> was squashed: each tick box filled the row and the titles were crushed into a narrow column on the right. Each document is one line again, with its sender and date.']],
    ['2.38.0', 'New case, and easier to get about', ['<b>Paperwork → Cases</b> is its own page now, with a big <b>New case…</b> button. New case is also in <b>+ New</b> at the bottom of the sidebar, on Home and in Ctrl+K.', 'The pages of the section you\'re in are listed under it in the sidebar, so any page is one click away. (Settings → Look & layout → Sections and pages turns this off.)', '<b>Back and forward</b>: the arrows at the top of the sidebar, Alt+← and Alt+→, or your mouse\'s side buttons.', '<b>Ctrl+1 to Ctrl+5</b> open Home, Things, Paperwork, Money and Tools.', 'Home has quick buttons for what you do most, and <b>Recently opened</b> items, documents and cases. They\'re in Ctrl+K too.', '<b>+ New → Phone call…</b> logs a call from anywhere.']],
    ['2.37.0', 'Case summaries, chronologies and Ask your paperwork', ['<b>New case…</b> in Documents: start a case before any letters arrive, and say what you want from it.', 'Each case now opens with a <b>Summary</b>: who, references, how long it\'s been going, how long they take to reply, their missed deadlines and late replies, your own deadlines, and what\'s next. All worked out from what\'s recorded: nothing guessed.', '<b>Chronology</b>: the case as a table with a flag on every row (replied late, no reply and how overdue, promise broken). <b>Summary &amp; chronology PDF…</b> saves it, and case bundles can put it after the contents page with document numbers.', '<b>Ask your paperwork…</b>: type a question and it quotes the passages in your letters, call notes and highlights that answer it, with where each came from. Offline, and it never writes an answer of its own.']],
    ['2.36.0', 'Phone calls, proof of posting and Contacts', ['<b>Log a phone call</b> (Documents, a case\'s More menu, or a contact): who you spoke to, their call reference, what was said and what they promised, with a reminder for the promise. Calls show on case timelines, in statements and in bundles. On the phone: <b>Scan → Log a call</b>, or tap a contact\'s number and Capture offers to log the call when you come back.', '<b>How it was sent</b> on letters you send: Signed For, Special Delivery, email and so on, the tracking number, posted and delivered dates and who signed. Reply reminders count from the day it was delivered, and statements and bundles include it.', '<b>Paperwork → Contacts</b>: the organisations you deal with, with phone numbers, email and address read from their letters, and your reference with them. Writing to a contact fills in their address and reference. Contacts go to the phone too.']],
    ['2.35.0', 'Sort into folders, and dates read from letters', ['<b>Paperwork → Folders → Sort into folders…</b> reads what\'s in your documents and files (on this PC) and suggests a folder for each one that isn\'t in a folder: your own folders first (a folder called "Harley" gets things that mention Harley), then senders you\'ve filed before, then everyday topics such as Tax, Benefits, Child maintenance, Bank &amp; money, Vehicles, Health and Travel. Check and change them, then move the ticked ones.', 'Tick <b>Sort new documents and files automatically</b> to file new things once they\'ve been read, when it\'s sure. Anything it files says so, with <b>Undo</b>. Things already in a folder are never moved. <b>A folder for each year</b> puts them in Tax / 2026 and so on.', 'Timelines, lists and bundles now go by the <b>date written on</b> a letter or file, read from its words, when you haven\'t entered one, marked <b>(read from it)</b>. The date it was added is only used when there\'s no date on it.']],
    ['2.34.0', 'Phone app: photos, selling, moving and tablets', ['<b>Include bigger photos</b> (Phone app → Save inventory for phone): every photo at a size you can zoom into on the phone, to check a serial number or damage.', '<b>Sell it</b> on the phone: the same advert as the PC, ready to copy or share with the photos to Marketplace, eBay or WhatsApp, then <b>It\'s sold</b> to record it.', '<b>Select</b> in the phone\'s Items: tick several things and <b>Move to…</b> a room, shelf or box in one go.', 'A <b>torch</b> button while the phone\'s camera is scanning.', 'On a tablet in landscape, the item opens <b>beside the list</b>.']],
    ['2.33.0', 'Find duplicates', ['<b>Paperwork → Folders → Find duplicates…</b> finds the same file kept twice (it compares the files themselves, not just their names) and the same letter kept twice, for example scanned and emailed (same title, date and sender). Keep the ticked one: files it doesn\'t have are copied in, missing details filled in, and the rest go to Deleted.', 'It also finds folders and cases with the same name written differently ("Tax" and "tax"), and puts them together.', '<b>Things → Places → Find duplicates…</b> finds places like "Living room" and "living-room", or "Garage" and "Home / Garage", and puts everything into the one you tick. <b>Not the same</b> stops one being shown again.']],
    ['2.32.0', 'Folders, like Outlook', ['<b>Things</b> now opens on <b>Places</b>: a list of places on the left that opens and closes like Outlook\'s folders, and on the right the places inside the one you\'re in, as folders to click into, then the items kept right there.', '<b>Paperwork</b> now opens on <b>Folders</b>: Documents, Cases and Data the same way. Make a folder before anything is in it, rename it, or remove an empty one.', 'Drag items onto a place, or documents onto a folder or case, on either side. Hold over a closed folder and it opens. Places can be renamed too: their items, photos and videos go with them.', 'Keyboard: ↑ ↓ to move, → to open, ← to close, Enter to go in.']],
    ['2.31.0', 'More from the phone app', ['<b>Read a receipt</b> on the phone: it fills in the shop, date and price, and <b>Read serial number</b> reads a label. It runs on the phone, offline after a one-time download of about 7 MB.', '<b>Log a service</b> on the phone (Scan → Log a service, or after scanning a label): type, mileage, cost, who did it, next due and a photo of the invoice. It goes into the item\'s service log, and updates the mileage and MOT date.', '<b>Vehicle or boat</b> boxes when adding an item on the phone: registration, VIN, mileage, MOT, tax and service dates (or a boat\'s details).', '<b>Coming up</b> on the phone\'s Home page: warranties, MOT, tax, services, insurance renewals, letters and things due back, from your next inventory file.', '<b>Spending receipts</b>: photograph a receipt on the phone for Bills &amp; budget. Cash ones are added as spending from a "Cash" account; card ones are matched to the payment when you import your bank statement, with a <b>Receipt</b> link on the transaction.', '<b>Same as last item</b> copies the category, place, shop and date when adding several things, and <b>packing-list ticks</b> made on the phone now come back to the PC.', '<b>Lock with fingerprint</b> (Capture\'s ⋮ menu): it asks for your fingerprint or screen lock when it opens and after a minute away.']],
    ['2.30.0', 'A new phone app layout', ['OpenSafe Capture has a <b>bar along the bottom</b>: Home, Scan, Items and Send, with a round <b>+</b> in the middle to add an item.', '<b>Home</b> shows what\'s waiting to send and your inventory, with quick buttons to scan a label, a letter or a room. <b>Send</b> has a red number when things are waiting.', 'The same colours and line icons as the PC app, and <b>dark mode</b> that follows the phone. Open Capture once with internet to get the new version.']],
    ['2.29.0', 'A new layout', ['The sidebar is now five sections: <b>Home, Things, Paperwork, Money and Tools</b>. Each has its pages as tabs along the top, and opens on the page you were last on.', '<b>Home</b> is an overview: a tile for each area with its key number, <b>Needs you</b> (what\'s worth doing) and <b>Coming up</b>, then a summary of your things.', 'Bills &amp; budget\'s tabs are Money\'s tabs. <b>Settings</b> is in three tabs: Security &amp; reminders, Your lists, and Look &amp; layout.', 'Settings → Look &amp; layout → <b>Sections and pages</b> hides a page or a whole section; hold and drag a section to reorder.']],
    ['2.28.0', 'Easier to find your way', ['<b>Getting started</b> on Home: seven first steps that tick themselves as you do them.', '<b>?</b> by each page\'s heading explains the page; words like APR and Net worth explain themselves when you point at them.', '<b>Ctrl+K</b>: type to go anywhere or do anything. Press <b>?</b> for all the keyboard shortcuts, including Ctrl+S to save a form and Ctrl+I to import a statement.', 'Clearer messages when something goes wrong, with <b>Copy details</b>; better for keyboards, screen readers and high-contrast themes; and <b>Simple mode</b> (Settings) to hide the advanced options.']],
    ['2.27.0', 'Your own layout, and easier to use', ['<b>Hold and drag</b> sections of the sidebar to reorder them; right-click to hide one. The sidebar is now grouped as Your things, Paperwork, Money and Tools.', '<b>Undo</b> after deleting or changing something (or Ctrl+Z), <b>text size</b> (or Ctrl + and −), and OpenSafe <b>opens where you left off</b>.', 'More depth and gentle <b>animations</b> (Settings to turn them off), and <b>drag files out</b> of Documents and Data to your desktop or an email.']],
    ['2.26.0', 'A bit more colour', ['Each part of OpenSafe has its own colour, in the sidebar, by each page\'s heading and on its cards: the teal stays.', '<b>Notebook tabs</b> on Bills &amp; budget and on each item: each tab is its own colour, and the open one joins the page.', 'Colour in dark mode too, in brighter shades.']],
    ['2.25.0', 'PDF statements and whole folders', ['<b>PDF bank statements</b>, including scanned ones: every row is checked against the statement\'s running balance before it\'s added.', 'Import <b>several statements or a whole folder</b> at once; months already imported (from a CSV or PDF) aren\'t added twice.', '<b>Add a folder…</b> in Documents and Data adds every file in it, each as its own entry. You can also drag a folder in.']],
    ['2.24.0', 'Ways to save', ['A new <b>Ways to save</b> tab in Bills &amp; budget: possible double charges, bank charges, small spending that adds up, categories creeping up, and bills and subscriptions to review, each with what it\'s worth a year.', 'Cancel a subscription and the saving is counted in <b>Savings you\'ve made</b>; turn what you\'d save into a savings goal in one click.']],
    ['2.23.0', 'Net worth, debts and charts', ['<b>Net worth &amp; debts</b>: everything you have minus what you owe, over time, and when each debt will be paid off (with extra payments, highest interest or smallest first).', '<b>Worth a look</b>: categories near or over their limit, unusual payments and price rises, also in the Monday summary.', '<b>Charts</b> of money in and out, spending by category and your expected balance; <b>split</b> a transaction across categories; or budget with <b>one amount</b> for everyday spending.']],
    ['2.22.0', 'Know what\'s coming', ['<b>Run-short warning</b>: from your latest statement\'s balance, your bills, income and everyday spending, Bills &amp; budget shows your balance for the next six weeks and warns you if it could drop too low.', '<b>Found in your statements</b>: regular payments OpenSafe spots that aren\'t bills yet, to add in one go, and a <b>Subscriptions</b> list with yearly costs.', '<b>Payday to payday</b> months, <b>carry-over</b> for categories, <b>yearly bills</b> with what to put aside, and a reminder <b>four weeks before</b> a contract ends.']],
    ['2.21.0', 'A budget plan and savings goals', ['<b>Plan</b> (Bills &amp; budget): your regular income, minus bills and category limits, minus what your savings goals need, gives what\'s not planned yet. Each line shows plan against actual for the month, and a month-by-month table shows money in, out, saved and left over.', '<b>Savings goals</b>: a target and a date. OpenSafe works out how much a month it needs and whether you\'re on track. Add money by hand, tick transactions and choose Put towards a goal…, or give it words to look for so transfers are counted when you import.', 'A new <b>Savings</b> kind of category: money going to savings is counted as saved, not spent.']],
    ['2.20.0', 'Bills & budget', ['A new <b>Bills &amp; budget</b> page: import a CSV from your bank (choose your bank from the list), give spending categories and monthly limits, and see money in, out and left each month.', 'Your regular <b>bills and income</b> are matched to statements: next dates move on by themselves and price rises are noted.', '<b>Coming up</b> shows the next six weeks of payments, and transactions can be added to a case.']],
    ['2.19.0', 'Order emails, a weekly summary, and a pack for your family', ['<b>Make items from this order…</b> (More, on an order email in Data or Documents): the things you bought become items, each with the email as its receipt.', '<b>Monday summary</b>: a notification on Mondays with what\'s due that week and letters waiting for a reply (Settings to turn it off).', '<b>If something happens to me</b> (Import & backup): one locked file for your next of kin with a letter, contacts, insurance, valuable things and chosen documents. It opens in any web browser with a passphrase.']],
    ['2.18.0', 'Complaints and subject access', ['<b>Start a complaint…</b> (a case\'s More menu, or + New): each stage with its time limits for DWP and the CMS, Veterans UK, government, councils, banks, energy and phone companies, from their published rules. Deadlines go into Reminders.', '<b>Subject access request…</b>: a letter asking for the information an organisation holds on you, with the one-month reply date and what to do next.']],
    ['2.17.0', 'Statements and forms', ['<b>Draft a statement…</b> on a case (More menu): a numbered, dated account built from its letters, your highlights and notes, to edit and save as Word or PDF.', '<b>Fill in this form…</b> on a PDF\'s ⋯ menu: fillable forms get your name, address and earlier answers suggested; a filled-in copy is saved.']],
    ['2.16.0', 'Highlights and notes', ['In the reader, <b>Highlight</b> and drag over a PDF page to mark it; click a highlight to add a note. OpenSafe keeps the words under it, and search finds your notes.', 'A document\'s page lists its highlights; Bundle PDF can show them, with your notes on the contents page.']],
    ['2.15.0', 'Getting things in, and your calendar', ['<b>Watch a folder</b> (Import & backup): files saved into it are added to Documents or Data by themselves.', '<b>Share to OpenSafe</b> on the phone: share a PDF, photo or email from another app straight into Capture.', '<b>Add to my calendar…</b> on Reminders: a calendar file for Outlook, Google Calendar or your phone.']],
    ['2.14.0', 'Write letters, hide details', ['<b>Write a reply…</b> on a letter (More menu), or <b>+ New → Letter…</b>: a properly laid-out letter with their reference and date filled in, saved as PDF and Word, marked as sent and put in the case.', '<b>Hide private details</b> in Bundle PDF: black out NI numbers, bank details, card and phone numbers, emails and any words you type, including on scanned pages.']],
    ['2.13.0', 'Cases and replies', ['<b>Cases</b>: put letters about one matter in a case and see them as a timeline, sent and received, with a Bundle PDF of the whole case.', '<b>I sent this</b>: track letters you sent; Reminders shows "No reply yet" after the date, until their reply is added to the case.', 'Filter Documents and Data by who it\'s from or to, by tag and by case; a warning when the same file is added twice.']],
    ['2.12.0', 'Help and checks', ['This page: what changed in recent versions, and a short checklist for trying the new features on your own PC and phone.']],
    ['2.11.0', 'Two PCs', ['Keep OpenSafe the same on two PCs through a shared folder such as OneDrive (Import & backup → Two PCs). If both were changed, it asks which copy to keep and saves the other as a backup.']],
    ['2.10.0', 'Bundles and documents on the phone', ['<b>Bundle PDF</b>: tick letters → one PDF in date order with a contents page and page numbers.', '<b>Keep a copy on my phone</b>: chosen documents go in the phone inventory file, to read offline in Capture.']],
    ['2.9.0', 'Search everything', ['One search box for items, Documents and Data, including the words inside letters and the receipts and manuals on items.', 'Who a letter is from, its date and reference are suggested after it\'s read.', 'Outlook .msg emails can be read inside OpenSafe.']],
    ['2.8.0', 'New look', ['Drop-down menus, filter chips, right-click menus and <b>+ New</b>.', 'Drag items onto places; move entries between Documents and Data; link documents to items.']],
    ['2.7.x', 'Reading files', ['PDFs, emails, Word and Excel files open inside OpenSafe. Click to preview, double-click to read. Drag and drop anywhere on Documents and Data.']],
    ['2.6.0', 'Documents and Data', ['Keep letters and files that aren\'t about one item, searchable by the words in them, with <b>📄 Scan a document</b> on the phone. Capture also gained <b>Scan a room</b> around this time.']]
  ];
  const CHECKS = [
    ['pdf', 2, 'Open one of your real PDF letters', 'Documents → click a letter, then double-click its PDF. Every page should show, and zoom should work.'],
    ['search', 1, 'Search for a word inside a letter', 'Type a word that\'s only in the body of a letter (not its title) in <b>Search everything</b>. The letter should be found, with the word highlighted.'],
    ['msg', 2, 'Add an Outlook email', 'In classic Outlook, drag an email to your desktop (it saves as a .msg file), then drag that file onto Emails. Its subject and date should fill in, and it should open in the reader.'],
    ['bundle', 1, 'Make a bundle', 'Tick two or three letters and choose <b>Bundle PDF…</b>; the PDF should open with a contents page and "Page 1 of …" at the bottom of every page.'],
    ['drag', 1, 'Drag with the mouse', 'Items → drag an item by its row. A panel of places should appear; drop it on one and its place should change.'],
    ['label', 1, 'Scan a QR label with the phone', 'Print one label (an item → More → Print QR label…), scan it with Capture. The item should open.'],
    ['phonedoc', 2, 'Read a document on the phone', 'Right-click a letter → <b>Keep a copy on my phone</b>, then Phone app → Save inventory for phone, and load it in Capture. It should be under My inventory → 📄 Documents.'],
    ['scan', 2, 'Scan a paper letter', 'Capture → Scan → Scan a document, take one page, send it, import on the PC. It should arrive in Documents as a PDF.'],
    ['room', 2, 'Scan a room (optional)', 'Capture → Scan a room, point at a TV or laptop. Draft items should appear. The first time downloads about 15 MB.'],
    ['reminder', 0, 'Reminders while closed (optional, takes a day)', 'Settings → Keep reminders running. With something due in the next 7 days, a Windows notification should appear once a day, even with OpenSafe closed.'],
    ['reply', 2, 'Write a reply', 'Open a letter → More → <b>Write a reply…</b>, type a line and save. The PDF and Word file should be in Documents, marked "Sent by me", with their reference and date at the top.'],
    ['hide', 2, 'Hide details in a bundle', 'Tick a letter with your NI number on it → Bundle PDF… → <b>Hide private details</b>, tick National Insurance numbers. In the PDF, the number should be blacked out.'],
    ['share', 1, 'Share a PDF to Capture on the phone', 'In your phone\'s Files or Gmail app, share a PDF and pick <b>OpenSafe</b>. Capture should open and ask where to keep it. (Capture must be installed on the home screen; the Share option may not appear straight away after the update.)'],
    ['mark', 1, 'Highlight a line in a PDF', 'Open a PDF letter in the reader, click <b>Highlight</b> and drag across a line. Click the yellow box and add a note. Searching for a word in your note should find the letter.'],
    ['statement', 2, 'Draft a statement', 'Open a case → More → <b>Draft a statement…</b>. Each letter should be a numbered paragraph in date order, with your highlights and notes. Save it and open the Word file.'],
    ['form', 2, 'Fill in a real form', 'Add a fillable PDF form you need (for example from a council or government site) and choose <b>⋯ → Fill in this form…</b>. Your name and address should be suggested; check the filled-in copy in your PDF app.'],
    ['complaint', 2, 'Start a complaint', 'Open a case → More → <b>Start a complaint…</b>, pick who it\'s about and the date you complained. The stages should appear with their time limits; click <b>Got their reply…</b> and the date for the next stage should be worked out.'],
    ['order', 2, 'Items from an order email', 'Drag an order confirmation email (.eml, or .msg from Outlook) into Emails, open it, then More → <b>Make items from this order…</b>. The shop, order number and lines should be filled in; check them, add, and each item should have the email as a PDF receipt.'],
    ['weekly', 3, 'Monday summary', 'Settings → <b>Show it now</b>. A Windows notification should appear with this week\'s reminders. Next Monday it should come by itself when you open OpenSafe (or from the tray, with Keep reminders running on).'],
    ['budget', 1, 'Bank statement import', 'Bills &amp; budget → <b>Import bank CSV…</b>. Choose your bank, then a CSV downloaded from it. Check the dates and amounts in the preview (money out should be minus) before you import. If it says the columns don\'t match, choose them and tell me which bank, so the list can be corrected.'],
    ['bills', 2, 'Bills matched to statements', 'Add a bill under <b>Bills &amp; income</b> with words that appear in its statement line (like OCTOPUS). Import a statement: the payment should show the bill\'s name, and its next date should move on.'],
    ['goals', 2, 'Savings goals and the plan', 'Bills &amp; budget → Savings goals → <b>Add a goal</b> with a target and date. Add money to it. The Plan tab should show what it needs each month, and Not planned yet should be your income minus bills, limits and goals.'],
    ['forecast', 1, 'Run-short warning', 'Import a statement with a balance column, add your bills and income, then look at Bills &amp; budget → Coming up. The starting balance should match your bank\'s balance on the statement\'s last day.'],
    ['found', 2, 'Regular payments found', 'Bills &amp; income → Found in your statements. Check the ones listed really are regular, and that nothing obvious is missing (it needs 3 payments at a steady gap).'],
    ['payday', 3, 'Payday months', 'More → Budget settings: set the day your income arrives. The month at the top should run from that day, and This month\'s totals should change to match.'],
    ['networth', 2, 'Net worth and debts', 'Bills &amp; budget → Net worth &amp; debts. Add a pension or savings and a debt with its interest rate. Check the paid-off date against your card statement\'s own estimate if it shows one.'],
    ['split', 3, 'Split a transaction', 'Transactions → Split, by a category. Split a shop into two categories; This month should count each part in its own category.'],
    ['save', 1, 'Ways to save', 'Bills &amp; budget → Ways to save, after importing a few months of statements. Check each finding against your statement: a "double charge" may be two real purchases, and a "fee" may not be one (press It\'s fine or Not a charge).'],
    ['pdfstatement', 1, 'PDF bank statements', 'Bills &amp; budget → Import bank CSV… → Choose files… and pick a PDF statement from Starling, Nationwide or NatWest. The preview should say every row adds up to the printed balance. If it can\'t find the table, or rows don\'t add up, tell me which bank: the reader can be taught its layout.'],
    ['addfolder', 2, 'Add a folder', 'Documents → Add a folder… and choose a folder with a few files and a folder inside it. Each file should become its own document, filed under the folder\'s name.'],
    ['sidebar', 1, 'Reorder the sidebar', 'Hold the mouse button down on a sidebar section for a moment, then drag it up or down and let go. Close and reopen OpenSafe: the order should stay. Right-click a section to hide it; Settings → Look & layout → Sections and pages puts it back.'],
    ['undo', 1, 'Undo', 'Delete an item: the message at the bottom should have Undo, and pressing it should bring the item straight back. Change a transaction\'s category and press Ctrl+Z.'],
    ['dupes2', 1, 'Find duplicates', 'Paperwork → Folders → More → Find duplicates… (it checks everything: items, documents, emails, places). Check anything it shows really is the same before merging; merged documents can be restored from Deleted.'],
    ['folders', 1, 'Folders, like Outlook', 'Things → Places: click the arrows on the left to open and close places, click a place to go in. Drag an item onto another place in the list: it should move. Paperwork → Folders: make a New folder, drag a document onto it, and Rename it.'],
    ['phone2', 1, 'The new phone app', 'Open Capture on your phone with internet (close it fully and open it again if it looks the same). The bar along the bottom should show Home, Scan, +, Items and Send. Add an item with +: Send should show a red 1.'],
    ['hubs', 1, 'The new layout', 'Click each of the five sections in the sidebar: its pages should be tabs along the top. Go to Things → Places, then Home, then Things again: it should open on Places.'],
    ['hometiles', 1, 'Home', 'Home → click each of the four tiles: each should open its area. Click a line under "Needs you": it should go to the right place.'],
    ['ctrlk', 1, 'Ctrl+K', 'Press Ctrl+K and type part of an item\'s name or brand: it should be at the top; Enter opens it. Try "import" too: Enter should open the bank import.'],
    ['gs', 1, 'Getting started', 'Home → Getting started: the steps you\'ve already done should be ticked. Click one to go to its page; Hide should put the guide away.'],
    ['simple', 2, 'Simple mode', 'Settings → Simple mode. Bills & budget should lose the Plan and Net worth tabs, and Import & backup the Two PCs and Watch a folder cards. Turn it off and they come back.'],
    ['a11y', 3, 'Keyboard only (if you use one)', 'Without the mouse: Tab to a sidebar section, Alt+↓ to move it, Enter to open it; in a form, Tab should stay in the form and Ctrl+S save it. With Windows Narrator on, buttons should be read out by name.'],
    ['dragout', 2, 'Drag a file out', 'Documents → drag the arrow at the end of a row onto your desktop. A copy of the file should appear there; the original stays in OpenSafe.'],
    ['kinpack', 1, 'If something happens to me', 'Import & backup → <b>Make the pack…</b>. Tick a document, set a passphrase, save. Double-click the saved file: it should open in your browser, refuse a wrong passphrase, and show everything with the right one. Try opening a document from it, and try it on your phone too.'],
    ['phonereceipt', 1, 'Read a receipt on the phone', 'Capture → + → Add receipt (a photo of a till receipt) → <b>Read the receipt</b>. The first time needs the internet (about 7 MB). The shop, date and price should fill in; check them.'],
    ['phoneservice', 1, 'Log a service on the phone', 'Save a new inventory file for the phone first. Capture → Scan → Log a service → choose the bike, fill in MOT and the mileage, add the invoice photo, Send. On the PC the service log should have it, with the invoice, and the mileage should change.'],
    ['phonespend', 1, 'A spending receipt', 'Capture → Spending receipt → photograph a card receipt, Send, import. Then import the bank statement with that payment: the transaction should show a <b>Receipt</b> link.'],
    ['phonecoming', 2, 'Coming up on the phone', 'Phone app → Save inventory for phone, load it in Capture. Home should show what\'s due in the next 30 days.'],
    ['phonelock', 2, 'Fingerprint lock', 'Capture → ⋮ → Lock with fingerprint → Turn it on. Close Capture and open it: it should ask for your fingerprint.'],
    ['twopc', 3, 'Two PCs (only if you have a second PC)', 'Choose the same OneDrive folder on both under Import & backup → Two PCs. Add an item on one; once OneDrive has copied it (usually a few minutes), it should appear on the other.']
  ];
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (_) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* not kept */ } };
  // at start: these used to be set only when changed in Settings, so animations never ran until then
  applyMotion(); applyColour();
  try { window.matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', applyMotion); } catch (_) {}
  function newsBanner() {
    const v = state.snap.version, seen = lsGet('seenVersion', null);
    if (seen === v) return '';
    if (seen === null) { lsSet('seenVersion', v); return ''; } // first run: nothing "new" yet
    const n = NEWS.find(x => v && v.startsWith(x[0].replace('.x', '')));
    return `<div class="card sugbar newsbar">${icon('bell')}<span><b>OpenSafe was updated to ${esc(v)}</b>${n ? `: ${esc(n[1])}` : ''}.</span><span class="spacer"></span><button class="btn small primary" data-action="newsOpen">What's new</button><button class="btn small ghost" data-action="newsHide">Hide</button></div>`;
  }
  function viewHelp() {
    const done = lsGet('checks', {});
    const n = CHECKS.filter(c => done[c[0]]).length;
    return `<div class="head"><h1>Help and what's new</h1><span class="sub">OpenSafe ${esc(state.snap.version || '')}</span><span class="spacer"></span><button class="btn" data-action="helpGuide">${icon('help')}Full guide (opens GitHub)</button></div>
    <div class="grid g2 helpgrid">
      <div class="card" style="--page:var(--c7)"><h2>${icon('bell')}What's new</h2>
        ${NEWS.map(([ver, title, lines]) => `<div class="news"><div class="nv"><span class="pill">${esc(ver)}</span> <b>${esc(title)}</b></div><ul>${lines.map(l => `<li>${l}</li>`).join('')}</ul></div>`).join('')}</div>
      <div class="card"><h2>${icon('help')}Finding your way</h2><ul class="helplist">
        <li><b>Search everything</b> (top left) finds items, letters and files, and the words inside them.</li>
        <li><b>Right-click</b> an item, document, file or place for what you can do with it.</li>
        <li><b>Drag</b> items onto places, or papers between Documents and Emails; tick several first to move them together.</li>
        <li><b>+ New</b> (bottom left) adds an item, document, files, packing list or policy from any page.</li>
        <li><b>More ▾</b> on each page holds the less-used actions.</li>
        <li>Your data stays on this PC. Only barcode look-ups, recall checks, currency rates and updates use the internet.</li></ul>
        <h2 style="margin-top:14px">${icon('shield')}Keeping it safe</h2><ul class="helplist">
        <li>Turn on <b>password protection</b> (Settings) and keep the recovery key somewhere safe.</li>
        <li>Set up <b>Automatic backups</b> to OneDrive or a USB stick (Import & backup).</li></ul></div>
    </div>
    <div class="card" style="margin-top:16px"><div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><h2 style="margin:0">${icon('check')}Check it on your own PC and phone</h2><span class="pill checkcount ${n === CHECKS.length ? 'good' : ''}">${n} of ${CHECKS.length} done</span><span class="spacer"></span>
        <button class="btn small" data-action="checksCopy">${icon('copy')}Copy results</button><button class="btn small ghost" data-action="checksReset">Clear ticks</button></div>
      <p class="muted">These were tested on test machines, not on your own devices. The first five take about 7 minutes on this PC; the phone ones need your phone. If something doesn't happen as described, untick it, write what you saw, and use <b>Copy results</b> to paste it to whoever is helping you.</p>
      <div class="checks">${CHECKS.map(([id, mins, title, how]) => `<div class="checkrow ${done[id] ? 'done' : ''}"><label class="switch"><input type="checkbox" data-action="checkTick" data-id="${id}" ${done[id] ? 'checked' : ''}><span><b>${esc(title)}</b>${mins ? ` <span class="faint">· about ${mins} min</span>` : ''}<br><span class="muted">${how}</span></span></label>
        <input class="checknote" data-check="${id}" placeholder="What happened? (optional)" value="${esc(lsGet('checkNotes', {})[id] || '')}"></div>`).join('')}</div></div>`;
  }

  function viewSearch() {
    const q = state.gq || '', r = state.gres || { items: [], library: [] };
    if (q.length < 2) return `<div class="head"><h1>Search</h1></div><div class="card empty">Type in the search box at the top of the menu to search your items, the words in their receipts and manuals, Documents and Emails.</div>`;
    const items = r.items.map(x => Object.assign({ a: asset(x.id) }, x)).filter(x => x.a);
    const libs = r.library.map(x => Object.assign({ e: libEntry(x.id) }, x)).filter(x => x.e);
    const docs = libs.filter(x => x.e.kind === 'document'), data = libs.filter(x => x.e.kind === 'data');
    const pays = (r.transactions || []);
    const total = items.length + libs.length + pays.length;
    const mark = (t) => { let h = esc(t); for (const w of q.toLowerCase().split(/\s+/).filter(x => x.length > 1)) h = h.replace(new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`); return h; };
    const section = (title, ico, list, row, more) => list.length ? `<div class="card srch"><h2>${icon(ico)}${title} <span class="faint">(${list.length})</span><span class="spacer"></span>${more}</h2><div class="rows">${list.slice(0, 8).map(row).join('')}</div>${list.length > 8 ? `<p class="meta" style="margin:8px 0 0">${list.length - 8} more…</p>` : ''}</div>` : '';
    return `<div class="head"><h1>Search</h1><span class="sub">${total ? `${total} result${total === 1 ? '' : 's'} for "${esc(q)}"` : `Nothing found for "${esc(q)}"`}</span></div>
      ${!total ? `<div class="card empty">Nothing matches "<b>${esc(q)}</b>". Search looks through item details, the words in their receipts and manuals, and Documents and Emails (including the words inside letters, PDFs and emails). Words still being read can't be found yet.</div>` : ''}
      <div class="srchgrid">
      ${section('Items', 'box', items, x => `<div class="rowi" data-open="${x.a.id}">${thumb(x.a)}<span style="flex:1;min-width:0"><b>${mark(x.a.name)}</b><div class="meta">${esc([x.a.category, x.a.location].filter(Boolean).join(' · '))}</div>${x.snippet ? `<div class="meta snippet">In ${esc(x.inDoc)}: …${mark(x.snippet)}…</div>` : ''}</span>${icon('chevron')}</div>`, `<button class="btn small" data-action="srchItems">Show in Items</button>`)}
      ${section('Documents', 'letter', docs, x => `<div class="rowi" data-action="libOpen" data-lib="${esc(x.e.id)}">${libThumb(x.e)}<span style="flex:1;min-width:0"><b>${mark(x.e.title)}</b><div class="meta">${esc([x.e.docType, x.e.from, x.e.docDate && ukDate(x.e.docDate)].filter(Boolean).join(' · '))}</div>${x.snippet ? `<div class="meta snippet">…${mark(x.snippet)}…</div>` : ''}</span>${icon('chevron')}</div>`, `<button class="btn small" data-action="srchLib" data-page="docs">Show in Documents</button>`)}
      ${section('Payments', 'pound', pays, x => `<div class="rowi" data-action="bTxEdit" data-id="${esc(x.id)}"><span class="meta nowrap" style="min-width:90px">${ukDate(x.date)}</span><span style="flex:1;min-width:0"><b>${mark(x.description)}</b><div class="meta">${esc([x.category, x.account].filter(Boolean).join(' · '))}</div></span><b class="${x.amount > 0 ? 'good' : ''}">${gbp(x.amount, true)}</b></div>`, `<a href="#" class="small" data-action="bSearchTx">See them in Transactions</a>`)}
      ${section('Emails', 'mail', data, x => `<div class="rowi" data-action="libOpen" data-lib="${esc(x.e.id)}">${libThumb(x.e)}<span style="flex:1;min-width:0"><b>${mark(x.e.title)}</b><div class="meta">${esc([x.e.folder, x.e.from].filter(Boolean).join(' · '))}</div>${x.snippet ? `<div class="meta snippet">…${mark(x.snippet)}…</div>` : ''}</span>${icon('chevron')}</div>`, `<button class="btn small" data-action="srchLib" data-page="files">Show in Emails</button>`)}
      </div>`;
  }

  // ---------- reading a file inside OpenSafe ----------
  const vstate = { id: '', fileId: '', model: null, zoom: 1, sheet: 0, obs: null, pageImgs: {}, marking: false };
  const VMAX = 920; // page width at 100%
  async function libViewOpen(id, fileId) {
    const e = libEntry(id); if (!e) return;
    Object.assign(vstate, { id, fileId, model: null, zoom: 1, sheet: 0, pageImgs: {}, marking: false });
    const v = $('#viewer'); v.classList.remove('hidden'); document.body.classList.add('viewing');
    v.innerHTML = `<div class="vbody"><div class="vmsg">${icon('file')}Opening…</div></div>`;
    libViewBar();
    try { vstate.model = await keep.libView(id, fileId); }
    catch (err) { $('#viewer .vbody').innerHTML = `<div class="vmsg">${icon('alert')}${esc(err.message || 'Couldn\'t open this file.')}</div>`; return; }
    if (vstate.fileId !== fileId) return; // moved on meanwhile
    libViewBar(); libViewBody();
  }
  function libViewClose() { const v = $('#viewer'); if (vstate.obs) vstate.obs.disconnect(); v.classList.add('hidden'); v.innerHTML = ''; document.body.classList.remove('viewing'); vstate.model = null; vstate.id = ''; }
  function libViewBar() {
    const e = libEntry(vstate.id); if (!e) return;
    const f = e.files.find(x => x.id === vstate.fileId) || { name: '' }, i = e.files.indexOf(f), m = vstate.model;
    const zoomable = m && (m.kind === 'pdf' || m.kind === 'image');
    const bar = `<div class="vbar">
      <button class="btn ghost" data-action="libViewClose" title="Close (Esc)">${icon('back')}Back</button>
      <div class="vtitle"><b class="ell">${esc(f.name)}</b><span class="meta ell">${esc(e.title)}${m && m.kind === 'pdf' ? ` · ${m.pages.length} page${m.pages.length === 1 ? '' : 's'}` : ''}</span></div>
      ${e.files.length > 1 ? `<span class="vnav"><button class="btn small" data-action="libViewFile" data-step="-1" ${i <= 0 ? 'disabled' : ''} title="Previous file">‹</button><span class="meta">File ${i + 1} of ${e.files.length}</span><button class="btn small" data-action="libViewFile" data-step="1" ${i >= e.files.length - 1 ? 'disabled' : ''} title="Next file">›</button></span>` : ''}
      ${zoomable ? `<span class="vnav"><button class="btn small" data-action="libViewZoom" data-z="-1" title="Smaller">−</button><span class="meta vz">${Math.round(vstate.zoom * 100)}%</span><button class="btn small" data-action="libViewZoom" data-z="1" title="Bigger">+</button><button class="btn small" data-action="libViewZoom" data-z="0">Fit</button></span>` : ''}
      <span class="spacer"></span>
      ${m && m.kind === 'pdf' ? `<button class="btn small ${vstate.marking ? 'primary' : ''}" data-action="libMarkMode" title="Drag over the page to highlight; click a highlight to add a note">${icon('edit')}${vstate.marking ? 'Highlighting: drag over the page' : 'Highlight'}</button>
        ${(() => { const ms = libMarks(e); return ms.length ? dd(`Notes (${ms.length})`, ms.map(k => ({ label: `p.${k.page} · ${(k.note || k.text || 'Highlight').slice(0, 60)}`, action: 'libMarkGo', data: { mark: k.id } })), { cls: 'btn small', scroll: true }) : ''; })()}` : ''}
      <button class="btn small" data-action="libFileCopy" data-file="${esc(f.id)}">${icon('download')}Save a copy…</button>
      <button class="btn small" data-action="libFileOpen" data-file="${esc(f.id)}" title="Open it in Word, your PDF app, your email program…">${icon('upload')}Open in another app</button></div>`;
    const old = $('#viewer .vbar');
    if (old) old.outerHTML = bar; else $('#viewer').insertAdjacentHTML('afterbegin', bar);
  }
  // a document shown in a sandbox: no scripts, nothing from the internet (the window's security policy applies to it too)
  function sandboxFrame(html, page) {
    const css = `<style>html{background:${page ? '#e9ecea' : '#fff'}}body{font:15px/1.55 "Segoe UI",system-ui,sans-serif;color:#1d1d1b;margin:0;padding:${page ? '28px 0' : '18px 22px'};overflow-wrap:anywhere}
      ${page ? '.pg{background:#fff;max-width:760px;margin:0 auto;padding:56px 64px;box-shadow:0 2px 12px rgba(0,0,0,.12);min-height:600px}' : ''}
      img{max-width:100%;height:auto} table{border-collapse:collapse;max-width:100%} td,th{border:1px solid #ccc;padding:4px 8px;vertical-align:top} a{color:#1d6b62}</style>`;
    return `<iframe class="vframe" sandbox="allow-same-origin" referrerpolicy="no-referrer" srcdoc="${esc('<!doctype html><meta charset="utf-8">' + css + (page ? '<div class="pg">' + html + '</div>' : html))}"></iframe>`;
  }
  function fitFrame(fr) {
    const fit = () => { try { const d = fr.contentDocument; if (!d) return; fr.style.height = Math.max(200, d.documentElement.scrollHeight + 4) + 'px';
      // links: ask before opening them in your web browser
      d.addEventListener('click', (ev) => { const a = ev.target.closest && ev.target.closest('a[href]'); if (!a) return; ev.preventDefault(); const href = a.getAttribute('href') || ''; if (/^(https?|mailto):/i.test(href)) keep.openLink(href).catch(() => {}); }, true);
      for (const im of d.images) im.addEventListener('load', () => { fr.style.height = Math.max(200, d.documentElement.scrollHeight + 4) + 'px'; }); } catch (_) { /* not ready */ } };
    fr.addEventListener('load', fit); fit();
  }
  function libViewBody() {
    const m = vstate.model, body = document.createElement('div'); body.className = 'vbody';
    const old = $('#viewer .vbody'); if (old) old.replaceWith(body); else $('#viewer').appendChild(body);
    if (!m) return;
    const note = m.note ? `<p class="vnote">${icon('alert')}${esc(m.note)}</p>` : '';
    if (m.kind === 'pdf') {
      body.innerHTML = `<div class="vpages">${m.pages.map((p, i) => `<div class="vpage" data-n="${i + 1}" data-ar="${(p.h / p.w).toFixed(5)}"><span class="pn">${i + 1}</span></div>`).join('')}</div>`;
      libViewLayout();
      if (vstate.obs) vstate.obs.disconnect();
      vstate.obs = new IntersectionObserver((ents) => { for (const en of ents) if (en.isIntersecting) libViewPage(en.target); }, { root: body, rootMargin: '600px 0px' });
      $$('.vpage', body).forEach(el => vstate.obs.observe(el));
      drawMarks(); wireMarking(body);
    } else if (m.kind === 'image') {
      body.innerHTML = `<div class="vpages"><img class="vimg" src="${esc(m.url)}" alt=""></div>`;
      libViewLayout();
    } else if (m.kind === 'email') {
      body.innerHTML = `<div class="vmail"><div class="card vmhead"><h2>${esc(m.subject || '(no subject)')}</h2>
        ${[['From', m.from], ['To', m.to], ['Cc', m.cc], ['Date', m.date]].filter(x => x[1]).map(([k, v]) => `<div class="lkv"><span class="k">${k}</span><span class="v">${esc(v)}</span></div>`).join('')}
        ${m.attachments.length ? `<div class="vatts">${m.attachments.map(a => `<span class="vatt">${icon(fileKind(a.name)[1])}<span class="ell" title="${esc(a.name)}">${esc(a.name)}</span><span class="faint">${fileSize(a.size)}</span>
          <span class="menuwrap"><button class="btn small" data-action="moreMenu">${icon('more')}</button><div class="menu hidden">
            <button data-action="libAttOpen" data-i="${a.index}">${icon('upload')}Open</button><button data-action="libAttSave" data-i="${a.index}">${icon('download')}Save a copy…</button><button data-action="libAttKeep" data-i="${a.index}">${icon('letter')}Add to Documents</button></div></span></span>`).join('')}</div>` : ''}
        ${m.remoteImages ? `<p class="vnote">${icon('lock')}${m.remoteImages} picture${m.remoteImages === 1 ? '' : 's'} from the internet ${m.remoteImages === 1 ? 'isn\'t' : 'aren\'t'} shown. OpenSafe never loads them, because they can tell the sender you opened the email.</p>` : ''}</div>
        ${m.html ? sandboxFrame(m.html, false) : `<pre class="libtext libmsg vtext">${esc(m.text)}</pre>`}</div>`;
      const fr = $('.vframe', body); if (fr) fitFrame(fr);
    } else if (m.kind === 'html') {
      body.innerHTML = note + sandboxFrame(m.html, true);
      fitFrame($('.vframe', body));
    } else if (m.kind === 'sheet') {
      const s = m.sheets[vstate.sheet] || { rows: [] };
      const cols = Math.max(1, ...s.rows.map(r => r.length));
      const letter = (n) => { let t = ''; n++; while (n) { const r = (n - 1) % 26; t = String.fromCharCode(65 + r) + t; n = (n - r - 1) / 26; } return t; };
      body.innerHTML = `${m.sheets.length > 1 ? `<div class="vtabs">${m.sheets.map((x, i) => `<button class="${i === vstate.sheet ? 'on' : ''}" data-action="libViewSheet" data-i="${i}">${esc(x.name)}</button>`).join('')}</div>` : ''}
        <div class="vsheet"><table><thead><tr><th></th>${Array.from({ length: cols }, (_, i) => `<th>${letter(i)}</th>`).join('')}</tr></thead><tbody>
        ${s.rows.map((r, ri) => `<tr><th>${ri + 1}</th>${Array.from({ length: cols }, (_, ci) => `<td>${esc(r[ci] || '')}</td>`).join('')}</tr>`).join('')}</tbody></table>
        ${s.truncated ? '<p class="vnote">Only the first 1,000 rows are shown. Open it in Excel to see the rest.</p>' : ''}${!s.rows.length ? '<p class="vnote">This sheet is empty.</p>' : ''}</div>`;
    } else if (m.kind === 'text') {
      body.innerHTML = note + `<pre class="libtext libmsg vtext">${esc(m.text && m.text.trim() ? m.text : 'No text could be read from this file.')}</pre>`;
    } else {
      body.innerHTML = `<div class="vmsg">${icon('file')}<div>${esc(m.why || 'OpenSafe can\'t show this kind of file.')}</div><button class="btn primary" data-action="libFileOpen" data-file="${esc(vstate.fileId)}">${icon('upload')}Open in another app</button></div>`;
    }
  }
  function libViewWidth() { const b = $('#viewer .vbody'); return Math.max(200, Math.min(VMAX, (b ? b.clientWidth : 900) - 48)) * vstate.zoom; }
  function libViewLayout() {
    const w = libViewWidth();
    for (const el of $$('#viewer .vpage')) { el.style.width = w + 'px'; el.style.height = w * Number(el.dataset.ar) + 'px'; const im = el.querySelector('img'); if (im && Number(im.dataset.w) < w * (window.devicePixelRatio || 1) * 0.9) { im.remove(); delete vstate.pageImgs[el.dataset.n]; libViewPage(el); } }
    const im = $('#viewer .vimg'); if (im) im.style.width = vstate.zoom === 1 ? '' : (im.naturalWidth * vstate.zoom) + 'px', im.classList.toggle('fit', vstate.zoom === 1);
    const z = $('#viewer .vz'); if (z) z.textContent = Math.round(vstate.zoom * 100) + '%';
  }
  async function libViewPage(el) {
    const n = Number(el.dataset.n), key = vstate.fileId;
    if (el.querySelector('img') || vstate.pageImgs[n] === 'loading') return;
    const want = Math.round(parseFloat(el.style.width) * (window.devicePixelRatio || 1));
    vstate.pageImgs[n] = 'loading';
    try {
      const url = await keep.libPdfPage(vstate.id, key, n, want);
      if (vstate.fileId !== key || !el.isConnected) return;
      const im = document.createElement('img'); im.src = url; im.alt = `Page ${n}`; im.dataset.w = want; el.appendChild(im);
      vstate.pageImgs[n] = true;
    } catch (err) { vstate.pageImgs[n] = false; el.classList.add('bad'); el.dataset.err = String((err && err.message) || '').slice(0, 200); }
  }
  // ---- highlights and notes on PDF pages ----
  const libMarks = (e) => ((e && e.marks) || []).filter(k => k.fileId === vstate.fileId).sort((a, b) => a.page - b.page || a.y0 - b.y0);
  function drawMarks() {
    const e = libEntry(vstate.id);
    $$('#viewer .vmark').forEach(x => x.remove());
    for (const k of libMarks(e)) {
      const pg = $(`#viewer .vpage[data-n="${k.page}"]`); if (!pg) continue;
      const d = document.createElement('div');
      d.className = `vmark ${k.color}`; d.dataset.mark = k.id; d.dataset.action = 'libMarkEdit';
      Object.assign(d.style, { left: k.x0 * 100 + '%', top: k.y0 * 100 + '%', width: (k.x1 - k.x0) * 100 + '%', height: (k.y1 - k.y0) * 100 + '%' });
      d.title = k.note || k.text || 'Highlight (click to add a note)';
      if (k.note) d.innerHTML = `<span class="vmnote">${icon('edit')}</span>`;
      pg.appendChild(d);
    }
  }
  const mdrag = { start: null, box: null, pg: null };
  function wireMarking(body) {
    body.addEventListener('mousedown', (ev) => {
      if (!vstate.marking || ev.button !== 0 || ev.target.closest('.vmark')) return;
      const pg = ev.target.closest('.vpage'); if (!pg) return;
      ev.preventDefault();
      const r = pg.getBoundingClientRect();
      mdrag.pg = pg; mdrag.start = { x: (ev.clientX - r.left) / r.width, y: (ev.clientY - r.top) / r.height };
      mdrag.box = document.createElement('div'); mdrag.box.className = 'vmark drawing ' + (state.markColor || 'yellow'); pg.appendChild(mdrag.box);
    });
  }
  {
    window.addEventListener('mousemove', (ev) => {
      const { start, box, pg } = mdrag;
      if (!start || !pg) return;
      const r = pg.getBoundingClientRect(), x = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)), y = Math.max(0, Math.min(1, (ev.clientY - r.top) / r.height));
      Object.assign(box.style, { left: Math.min(x, start.x) * 100 + '%', top: Math.min(y, start.y) * 100 + '%', width: Math.abs(x - start.x) * 100 + '%', height: Math.abs(y - start.y) * 100 + '%' });
      box.dataset.x0 = Math.min(x, start.x); box.dataset.x1 = Math.max(x, start.x); box.dataset.y0 = Math.min(y, start.y); box.dataset.y1 = Math.max(y, start.y);
    });
    window.addEventListener('mouseup', async () => {
      const { start, box, pg } = mdrag;
      if (!start || !pg) return;
      const b = box, page = Number(pg.dataset.n); mdrag.start = null; mdrag.pg = null; mdrag.box = null;
      const m = { fileId: vstate.fileId, page, x0: +b.dataset.x0, x1: +b.dataset.x1, y0: +b.dataset.y0, y1: +b.dataset.y1, color: state.markColor || 'yellow' };
      b.remove();
      if (!(m.x1 - m.x0 > 0.005 && m.y1 - m.y0 > 0.003)) return;
      const mk = await run(() => keep.markAdd(vstate.id, m));
      if (mk) { await refresh(); libViewBar(); drawMarks(); markEditor(mk.id); }
    });
  }
  function markEditor(markId) {
    const e = libEntry(vstate.id), k = e && (e.marks || []).find(x => x.id === markId); if (!k) return;
    openModal(`<form class="dialog narrow" id="markForm"><div class="dh"><h2>Highlight on page ${k.page}</h2></div><div class="db">
      ${k.text ? `<p class="s3 markq">“${esc(k.text)}”</p>` : `<p class="s3 faint small" style="margin:0">No words could be read under this highlight (it may be a scan). Your note is still searchable.</p>`}
      <label class="f s3">Your note<textarea name="note" rows="4" maxlength="2000" placeholder="e.g. This is wrong: my income changed on 1 May">${esc(k.note)}</textarea></label>
      <div class="s3 markcolors">${['yellow', 'green', 'pink', 'blue'].map(c => `<label><input type="radio" name="color" value="${c}" ${k.color === c ? 'checked' : ''}><span class="sw ${c}"></span></label>`).join('')}</div></div>
      <div class="df"><button type="button" class="btn danger" id="markDel">${icon('trash')}Remove</button><span class="spacer"></span><button type="button" class="btn" data-action="close">Close</button><button class="btn primary" type="submit">Save</button></div></form>`);
    const f = $('#markForm');
    f.onsubmit = async (ev) => { ev.preventDefault(); state.markColor = f.elements.color.value; const ok = await run(() => keep.markUpdate(vstate.id, markId, { note: f.elements.note.value, color: f.elements.color.value })); if (ok) { closeModal(); await refresh(); libViewBar(); drawMarks(); } };
    $('#markDel').onclick = async () => { const ok = await run(() => keep.markRemove(vstate.id, markId)); if (ok) { closeModal(); await refresh(); libViewBar(); drawMarks(); } };
  }
  async function viewerAction(act) {
    const e = libEntry(vstate.id);
    switch (act.dataset.action) {
      case 'libViewClose': libViewClose(); return true;
      case 'libViewFile': { if (!e) return true; const i = e.files.findIndex(x => x.id === vstate.fileId) + Number(act.dataset.step); if (e.files[i]) libViewOpen(e.id, e.files[i].id); return true; }
      case 'libViewZoom': { const z = Number(act.dataset.z); const steps = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 2, 3]; let i = steps.indexOf(vstate.zoom); if (i < 0) i = 3; vstate.zoom = z === 0 ? 1 : steps[Math.max(0, Math.min(steps.length - 1, i + z))]; libViewLayout(); return true; }
      case 'libViewSheet': vstate.sheet = Number(act.dataset.i); libViewBody(); return true;
      case 'libMarkEdit': markEditor(act.dataset.mark); return true;
      case 'libMarkMode': vstate.marking = !vstate.marking; $('#viewer').classList.toggle('marking', vstate.marking); libViewBar(); return true;
      case 'libMarkGo': { const k = (libEntry(vstate.id).marks || []).find(x => x.id === act.dataset.mark); const pg = k && $(`#viewer .vpage[data-n="${k.page}"]`); if (pg) { $('#viewer .vbody').scrollTop = pg.offsetTop + pg.offsetHeight * k.y0 - 80; const mk = pg.querySelector(`.vmark[data-mark="${k.id}"]`); if (mk) { mk.classList.add('flash'); setTimeout(() => mk.classList.remove('flash'), 1400); } } closeMenus(); return true; }
      case 'libAttOpen': await run(() => keep.libMailAttachment(vstate.id, vstate.fileId, Number(act.dataset.i), 'open')); return true;
      case 'libAttSave': { const p = await run(() => keep.libMailAttachment(vstate.id, vstate.fileId, Number(act.dataset.i), 'save')); if (p) toast('✓ Attachment saved'); return true; }
      case 'libAttKeep': { const r = await run(() => keep.libMailAttachment(vstate.id, vstate.fileId, Number(act.dataset.i), 'doc')); if (r && r.added) { toast('✓ Added to Documents', 4000); await refresh(); } else if (r && r.errors.length) toast(r.errors.join('; '), 6000); return true; }
    }
    return false;
  }

  // ---------- drop-down menus ----------
  function closeMenus() { $$('.menu').forEach(x => x.classList.add('hidden')); $$('.menuwrap.open').forEach(w => w.classList.remove('open')); $$('.menu.ctx').forEach(m => m.remove()); }
  function toggleMenu(btn) {
    const wrap = btn.closest('.menuwrap'), m = wrap && wrap.querySelector(':scope > .menu');
    if (!m) return;
    const opening = m.classList.contains('hidden');
    closeMenus();
    if (!opening) return;
    m.classList.remove('hidden', 'up'); m.style.maxHeight = ''; m.style.overflowY = ''; m.style.position = m.style.top = m.style.left = m.style.right = m.style.bottom = ''; wrap.classList.add('open');
    // inside a box that scrolls (the Emails reading pane), the menu floats over the page so the box doesn't cut it off
    const box = wrap.closest('.mailread, .mailcol, .mrail, .mribbon');
    if (box) {
      const b = btn.getBoundingClientRect(), h = m.offsetHeight, w = m.offsetWidth;
      m.style.position = 'fixed'; m.style.bottom = 'auto'; m.style.right = 'auto';
      m.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, m.classList.contains('left') ? b.left : b.right - w)) + 'px';
      const below = window.innerHeight - b.bottom - 14;
      if (h <= below || below >= b.top - 14) { m.style.top = (b.bottom + 6) + 'px'; if (h > below) { m.style.maxHeight = below + 'px'; m.style.overflowY = 'auto'; } }
      else { const top = Math.max(8, b.top - 6 - h); m.style.top = top + 'px'; if (h > b.top - 14) { m.style.maxHeight = (b.top - 14) + 'px'; m.style.overflowY = 'auto'; } }
      box.addEventListener('scroll', closeMenus, { once: true });
      const first = m.querySelector('button'); if (first) first.focus({ preventScroll: true });
      return;
    }
    // open upwards if there's no room below; if it doesn't fit either way, it fits the room below and scrolls
    const r = m.getBoundingClientRect(), b = btn.getBoundingClientRect(), v = $('#view');
    const bottom = Math.min(window.innerHeight, v && v.contains(m) ? v.getBoundingClientRect().bottom : window.innerHeight) - 8;
    if (r.bottom > bottom) {
      if (b.top > r.height + 16) m.classList.add('up');
      else { const below = bottom - r.top, above = b.top - 16; if (above > below + 80) { m.classList.add('up'); m.style.maxHeight = above + 'px'; } else m.style.maxHeight = Math.max(160, below) + 'px'; m.style.overflowY = 'auto'; }
    }
    const first = m.querySelector('button'); if (first) first.focus({ preventScroll: true });
  }
  const dataAttrs = (d) => Object.entries(d || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  function menuItems(items) {
    return items.filter(Boolean).map(x => x === '-' ? '<hr>' : x.head ? `<div class="mh">${esc(x.head)}</div>`
      : `<button type="button" data-action="${esc(x.action)}"${dataAttrs(x.data)}${x.danger ? ' class="danger"' : ''}${x.disabled ? ' disabled' : ''}>${x.icon ? icon(x.icon) : ''}<span>${esc(x.label)}</span>${x.kbd ? `<span class="kbd">${esc(x.kbd)}</span>` : ''}</button>`).join('');
  }
  /** A filter chip: shows the current choice; its menu sets state.f[key]. */
  function chip(label, key, cur, options, def = '', noClear = false, action = 'setF') {
    const curOpt = options.find(o => o[0] === (cur || '')) || options[0];
    const on = (cur || '') !== def;
    return `<span class="menuwrap dd"><button type="button" class="chip ${on ? 'on' : ''}" data-action="moreMenu"><span class="k">${esc(label)}:</span> ${esc(curOpt[1].replace(/^[\u00a0└ ]+/, ''))}${on && !noClear ? `<span class="x" data-action="${action}" data-f="${esc(key)}" data-v="${esc(def)}" title="Clear">${icon('plus', 'xrot')}</span>` : icon('down', 'caret')}</button>
      <div class="menu hidden left scroll">${options.map(([v, l]) => `<button type="button" data-action="${action}" data-f="${esc(key)}" data-v="${esc(v)}" class="${v === (cur || '') ? 'cur' : ''}">${v === (cur || '') ? icon('check') : '<span class="ic"></span>'}<span>${esc(l)}</span></button>`).join('')}</div></span>`;
  }
  /** A button with a drop-down menu. items: [{ label, action, icon, data, danger, kbd } | '-' | { head }] */
  function dd(label, items, { cls = 'btn', align = 'right', iconName = '', title = '', scroll = false } = {}) {
    return `<span class="menuwrap dd"><button type="button" class="${cls} ddbtn" data-action="moreMenu"${title ? ` title="${esc(title)}"` : ''}>${iconName ? icon(iconName) : ''}${label ? `<span>${esc(label)}</span>${icon('down', 'caret')}` : iconName ? '' : icon('down', 'caret')}</button><div class="menu hidden${align === 'left' ? ' left' : ''}${scroll ? ' scroll' : ''}">${menuItems(items)}</div></span>`;
  }
  // keyboard: arrows move through an open menu, Esc closes it
  document.addEventListener('keydown', (e) => {
    const m = $$('.menu').find(x => !x.classList.contains('hidden'));
    if (!m) return;
    const btns = $$('button:not(:disabled)', m), i = btns.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMenus(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = btns[(i + (e.key === 'ArrowDown' ? 1 : btns.length - 1)) % btns.length]; if (n) n.focus(); }
  }, true);


  // ---------- 2.28: getting started, "?" help, Ctrl+K, shortcuts, clearer errors, keyboard and screen readers, simple mode ----------
  /** Getting started: ticks itself off from what's in OpenSafe; hidden when done or when you close it. */
  function gettingStartedHtml() {
    if (lsGet('gsHidden', false)) return '';
    const d = state.snap.data, sec = state.snap.security || {};
    const steps = [
      ['Add a few things you own', (d.assets || []).length >= 3, 'items', 'Start with what would cost most to replace.'],
      ['Add a photo or receipt to one', (d.assets || []).some(a => (a.photos || []).length || (a.documents || []).length), 'items', 'Proof of ownership helps with a claim.'],
      ['Add your insurance', (d.policies || []).length > 0, 'policies', 'So renewals remind you and claims are quicker.'],
      ['Keep a letter or document', (d.library || []).length > 0, 'docs', 'Drag files in, or add a whole folder.'],
      ['Turn on automatic backups', !!((d.settings || {}).autoBackup || {}).enabled, 'data', 'A copy somewhere safe, like a USB stick or OneDrive.'],
      ['Protect it with a password', !!sec.encrypted, 'settings', 'Everything is then encrypted on this PC.'],
      ['Import a bank statement', ((d.budget || {}).transactions || []).length > 0, 'budget', 'For Money: a CSV or PDF from your bank.'],
      ['Start a case', (d.libCases || []).length > 0 || (d.caseList || []).length > 0, 'cases', 'One place for everything about a claim, a complaint or a dispute.'],
      ['Set up the secretary', !!((d.settings || {}).ai || {}).on, 'settings', 'An AI on this PC that explains letters and drafts replies. Free and private.'],
      ['Add something from your phone', (d.assets || []).some(a => a.source === 'phone') || (d.library || []).some(e => e.source === 'phone'), 'phone', 'OpenSafe Capture: photos, letters, receipts and calls, sent to this PC.']];
    const done = steps.filter(s => s[1]).length;
    if (done === steps.length) return '';
    return `<div class="card gs" id="gettingStarted" style="--page:var(--c1)"><div style="display:flex;align-items:center;gap:10px"><h2 style="margin:0;flex:1">${icon('check')}Getting started</h2><span class="meta">${done} of ${steps.length} done</span><button class="btn small" data-action="gsHide" title="Hide this guide">Hide</button></div>
      <div class="bmeter" style="margin:10px 0 12px"><span style="width:${Math.round(done / steps.length * 100)}%"></span></div>
      <div class="gsteps">${steps.map((x, i) => x.concat(i)).filter(x => !x[1]).slice(0, 3).map(([t, ok, nav, why, i]) => `<button type="button" class="gstep" ${nav === 'settings' && /secretary/i.test(t) ? 'data-action="aiSetup"' : `data-nav="${nav}"`}><span class="gnum">${i + 1}</span><span><b>${esc(t)}</b><span class="meta">${esc(why)}</span></span></button>`).join('')}</div>
      ${steps.length - done > 3 ? `<div class="faint small" style="margin-top:8px">Then ${steps.filter(x => !x[1]).slice(3).map(x => x[0].toLowerCase()).join(', ')}.</div>` : ''}</div>`;
  }

  /** What each page is for, in plain English (the "?" by the heading). */
  const PAGE_HELP = {
    dashboard: ['Home', 'An overview of everything. The four tiles are your areas: click one to go there. "Needs you" lists what\'s worth doing (overdue reminders, payments with no category, items with no receipt…); "Coming up" is what\'s due soonest. Below is a summary of your things.'],
    projects: ['Projects', 'Anything you\'re working through: restoring a boat, house plans, a garden, a big decision. Each project has a mind map, pros and cons, steps with dates and costs, and a budget and notes. Link the items and documents that go with it. Steps with a date show in Reminders. If the secretary is set up (Settings → Secretary), it can suggest ideas, steps, pros and cons, and what you might be missing. Cases have the same tools on their Plan tab.'],
    reminders: ['Reminders', 'Warranties ending, services due, insurance renewals, documents with deadlines and letters waiting for a reply, soonest first. Set how far ahead you\'re reminded in Settings.'],
    items: ['Items', 'Everything you own that\'s worth recording. Add photos, receipts, serial numbers and where it is. Tick several to change or move them together; drag one onto a place to move it.'],
    item: ['An item', 'Everything about one thing you own: details, photos, documents and its service log. The value history shows how its value has changed.'],
    docs: ['Documents', 'Letters and paperwork: drag files in, or add a whole folder. OpenSafe reads the words in them so you can search, and you can group them into cases, reply to letters and set deadlines.'],
    calendar: ['Calendar', 'Everything with a date on one page: appointments you add, appointments and hearings found in your letters, reminders (warranties, MOTs, renewals, replies due, case and project steps, benefit reviews) and your bills and income. Tick or untick the kinds at the top. Click a day to see it in full; click anything to open it. Export saves the next 12 months as a calendar file (.ics) that Google Calendar, Outlook or your phone can import; it is a copy, so it does not update by itself.'],
    inbox: ['Inbox', 'New letters from other people wait here until you\'ve dealt with them: scanned, added, from your watched folder or your phone. If the secretary is set up, it reads each one in the background and says what it is, what to do and by when, which case it belongs to, and drafts a reply when one is needed. Done takes a letter out of the Inbox; it stays in Documents.'],
    cases: ['Cases', 'Each case gathers the letters, phone calls and files about one matter (a complaint, a claim, a dispute) so you can see it in order. New case starts one, even before any letters arrive. Open a case for its summary, chronology, plan, bundle PDF, and Secretary → Ask about this case.'],
    files: ['Emails', 'Emails you want to keep: from Outlook (.msg or .eml), Gmail (.eml, or a whole .mbox download) and others. Laid out like Outlook: drag the dividers to resize the columns, and use View to move or hide the reading pane or hide the folder pane. On the left: All emails, Unread, Flagged, Done, your folders and your senders. Replies are put with the email they answer, so each conversation reads top to bottom. Flag a conversation to deal with it, then Mark done. Move it to a folder with Move, by dragging it onto a folder, or with Sort into folders. Search finds the words in emails and their attachments. Any other files kept here are under Other files.'],
    places: ['Places', 'Your things by where they are, like folders in Outlook: the list on the left opens and closes (click the arrow), and clicking a place shows the places inside it as folders, then the items kept right there. Drag items onto a place to move them. New place adds a room, cupboard, shelf or box inside the one you\'re in.'],
    folders: ['Folders', 'Documents, cases and Emails as folders, like Outlook: open and close them on the left, click a folder to see the folders inside it and what\'s in it. Drag documents onto a folder (or a case) to move them. New folder makes one, even before anything is in it.'],
    trips: ['Packing lists', 'Lists for trips made from the things in OpenSafe, so you know what you took and what came back.'],
    budget: ['Money', 'Import your bank statements (CSV or PDF) with the button at the top right, and OpenSafe does the rest. The pages: Today (what you can safely spend each day until payday, what\'s due this week, how the month is going), Transactions (with quick filters: needs a category, last 7 days, bills, money in), Bills & income (your regular payments, and the next 6 weeks with your expected balance), Benefits & pensions (each award, its review date, and whether each payment arrived), Budgets & goals (a monthly limit for each category, and savings goals), Save more (your spending habits, tips, and things to cut or check), and Reports (month by month, charts, net worth and debts).'],
    policies: ['Insurance', 'Your policies, what they cover, when they renew and what they cost each year, so you can compare at renewal.'],
    vault: ['Vault', 'A locked area with its own PIN for the most private things. Items and documents in it can\'t be seen until you open it.'],
    reports: ['Reports & printing', 'Printable lists and claim packs for insurers, solicitors or your own records, as PDF or Word.'],
    phone: ['Phone app', 'OpenSafe Capture on your phone: photograph items, receipts and documents and send them here over your Wi-Fi.'],
    data: ['Import & backup', 'Bring things in from a spreadsheet, make a backup, set up automatic backups and the pack for your family.'],
    settings: ['Settings', 'Four tabs: Security & reminders (password protection, how far ahead you\'re reminded), Your lists (categories and places), Look & layout (colours, text size, simple mode, which sections and pages show, updates) and Secretary (the AI on this PC, and Ask by meaning).'],
    help: ['Help and what\'s new', 'What changed in each version, and a checklist to try new features on your own PC.']
  };
  function pageHelp(view) {
    const h = PAGE_HELP[view] || PAGE_HELP.dashboard;
    openModal(`<div class="dialog narrow" role="document"><div class="dh"><h2>${icon('help')}${esc(h[0])}</h2></div><div class="db"><p class="s3" style="margin:0">${esc(h[1])}</p>
      <p class="s3 faint small" style="margin:6px 0 0">Press <span class="kbd">?</span> any time to see the keyboard shortcuts, and <span class="kbd">Ctrl+K</span> to go anywhere or do anything.</p></div>
      <div class="df"><button class="btn" data-action="shortcuts">Keyboard shortcuts</button><button class="btn primary" data-action="close">OK</button></div></div>`);
  }
  /** Words that explain themselves when you point at them. */
  const TERMS = {
    'APR': 'Annual percentage rate: the yearly cost of borrowing, including interest and fees, as a percentage.',
    'Net worth': 'Everything you have (money, savings, belongings) minus everything you owe.',
    'Carry over': 'Money left in a category at the end of the month is added to next month\'s limit; overspending is taken off it.',
    'Avalanche': 'Paying the debt with the highest interest first: costs the least interest overall.',
    'Snowball': 'Paying the smallest debt first: clears debts sooner, for a sense of progress.',
    'Subscription': 'A regular payment for a service, like streaming or an app. Worth checking you still use each one.',
    'Value now': 'What the item is worth today, from its price paid and age (or a valuation you entered).',
    'Insured value': 'What your insurer would pay for the items that have an insurer set.',
    'Not planned yet': 'Your regular income, minus your bills, category limits and savings goals: what\'s still free.',
    'Everyday spending': 'Everything except your regular bills, savings and moves between your own accounts.'
  };
  function markTerms(root) {
    const words = Object.keys(TERMS);
    root.querySelectorAll('.lbl, th, h2, .section-title, label').forEach(el => {
      if (el.querySelector('abbr.term')) return;
      for (const w of words) {
        // whole words only: "Subscription" mustn't split "Subscriptions" (headings lay their parts out with gaps)
        const re = new RegExp('(^|[^A-Za-z])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z])');
        const node = [...el.childNodes].find(n => n.nodeType === 3 && re.test(n.nodeValue));
        if (!node) continue;
        const m = re.exec(node.nodeValue), i = m.index + m[1].length, after = node.splitText(i); after.splitText(w.length);
        const ab = document.createElement('abbr'); ab.className = 'term'; ab.title = TERMS[w]; ab.textContent = w; after.replaceWith(ab);
        break;
      }
    });
  }

  /** Ctrl+K: type to go anywhere or do anything. */
  function commands() {
    const d = state.snap.data, list = [];
    const page = (k, l, words) => list.push({ label: 'Go to ' + l, words, run: () => go(k), icon: 'chevron' });
    page('dashboard', 'Home', 'start summary'); page('reminders', 'Reminders', 'due warranty'); page('items', 'Items', 'things inventory'); page('docs', 'Documents', 'letters paperwork'); page('folders', 'Folders', 'paperwork documents data cases tree');
    page('cases', 'Cases', 'case complaint claim matter dispute'); page('files', 'Emails', 'email emails mail outlook gmail eml msg mbox data files'); page('places', 'Places', 'rooms locations'); page('trips', 'Packing lists', 'trip'); page('budget', 'Bills & budget', 'money bank spending');
    page('policies', 'Insurance', 'policy cover'); page('vault', 'Vault', 'private pin'); page('reports', 'Reports & printing', 'print pdf claim'); page('phone', 'Phone app', 'capture');
    page('data', 'Import & backup', 'backup restore'); page('settings', 'Settings', 'options password'); page('help', 'Help and what\'s new', 'news');
    const act = (label, words, fn, ic = 'plus') => list.push({ label, words, run: fn, icon: ic });
    recentOpen().slice(0, 8).forEach(r => list.push({ label: r.label, sub: 'Opened lately', words: 'recent last opened', run: () => openRecent(r), icon: r.icon }));
    act('Add an item', 'new item', () => itemForm());
    act('Add a document from files', 'new document upload', () => { go('docs'); fire('libAdd', { kind: 'document' }); });
    act('Add a folder of documents', 'folder import', () => { go('docs'); fire('libAddFolder', { kind: 'document' }); });
    act('Find documents on this PC', 'search pc scan drive all documents', () => { go('docs'); fire('pcFind'); });
    act('Plan my week (secretary)', 'week plan diary what to do', () => fire('weekPlan'));
    act('Import a bank statement', 'csv pdf bank statement transactions', () => { go('budget'); fire('bImport'); }, 'upload');
    act('Write a letter', 'letter reply', () => fire('libLetterNew'), 'edit');
    act('Log a phone call', 'call phoned rang spoke', () => fire('libCallNew'), 'phone');
    act('Check for updates', 'update new version upgrade', () => { state.stab = 'app'; go('settings'); setTimeout(() => { const u = $('#updMsg'); if (u) u.scrollIntoView({ block: 'center' }); fire('updCheck'); }, 50); }, 'download');
    act('Ask the secretary', 'ask question find what did say secretary paperwork ai', () => askDialog(''), 'users');
    act('New case', 'case new matter', () => fire('libCaseNew'), 'folder');
    act('New project', 'project plan mind map pros cons boat house', () => fire('projNew'), 'flag');
    (state.snap.data.projects || []).filter(p => p.status !== 'Done').forEach(p => list.push({ label: p.name, sub: 'Project', words: 'project plan ' + (p.kind || ''), run: () => go('project', { projId: p.id }), icon: 'flag' }));
    act('Add a savings goal', 'save goal', () => { state.btab = 'goals'; go('budget'); goalForm(null); }, 'pound');
    act('Find duplicates (items, documents, emails, places, folders)', 'duplicates same copies twice items places rooms merge files', () => dupesDialog('all'), 'duplicate');
    act('Ways to save', 'save money cut back', () => { state.btab = 'save'; go('budget'); }, 'pound');
    act('Make text bigger', 'zoom larger font size', () => keep.setZoom(Math.min(1.6, (state.snap.zoom || 1) + 0.15)).then(refresh), 'search');
    act('Make text smaller', 'zoom smaller font size', () => keep.setZoom(Math.max(0.8, (state.snap.zoom || 1) - 0.15)).then(refresh), 'search');
    act('Switch to dark mode', 'dark theme night', () => keep.setTheme('dark').then(refresh), 'sun');
    act('Switch to light mode', 'light theme day', () => keep.setTheme('light').then(refresh), 'sun');
    act(lsGet('simple', false) ? 'Turn simple mode off' : 'Turn simple mode on', 'simple easy basic advanced', () => setSimple(!lsGet('simple', false)), 'check');
    act('Keyboard shortcuts', 'keys help', () => shortcutsHelp(), 'help');
    act('Undo the last change', 'undo back', async () => { try { const l = await keep.undo(); await refresh(); toast('↶ Undone: ' + l); } catch (e) { toast('⚠ ' + e.message, 3500); } }, 'back');
    for (const a of (d.assets || []).slice(0, 2000)) list.push({ label: a.name, sub: ['Item', a.category, a.location].filter(Boolean).join(' · '), words: [a.brand, a.model, a.serial].join(' '), run: () => go('item', { itemId: a.id }), icon: 'box' });
    for (const e of (d.library || []).slice(0, 2000)) list.push({ label: e.title || 'Untitled', sub: [e.kind === 'document' ? 'Document' : isMail(e) ? 'Email' : 'Emails › other file', e.from, e.caseName].filter(Boolean).join(' · '), words: (e.ref || ''), run: () => openLibEntry(e.id), icon: e.kind === 'document' ? 'letter' : 'folder' });
    for (const r of ((d.budget || {}).regular || [])) list.push({ label: r.name, sub: r.kind === 'income' ? 'Income' : 'Bill', words: r.match || '', run: () => { state.btab = 'regular'; go('budget'); regularForm(r); }, icon: 'pound' });
    for (const p of (d.policies || [])) list.push({ label: [p.insurer, p.type].filter(Boolean).join(' '), sub: 'Insurance', words: p.policyNumber || '', run: () => go('policies'), icon: 'shield' });
    return list;
  }
  /** Press a button that isn't on screen (the palette runs page actions from anywhere). */
  function fire(action, data = {}) { const b = document.createElement('button'); b.dataset.action = action; Object.assign(b.dataset, data); b.style.display = 'none'; document.body.appendChild(b); b.click(); b.remove(); }
  function openLibEntry(id) { fire('libOpen', { lib: id }); }
  function palette() {
    if (document.getElementById('palette')) return;
    const all = commands();
    const w = document.createElement('div'); w.id = 'palette'; w.className = 'palette'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Go to or do');
    w.innerHTML = `<div class="pbox"><input id="pq" type="text" placeholder="Go to or do anything… (pages, items, documents, bills, actions)" aria-label="Type to search" autocomplete="off"><div class="plist" id="plist" role="listbox"></div><div class="pfoot">↑ ↓ to choose · Enter to go · Esc to close</div></div>`;
    document.body.appendChild(w);
    let shown = [], cur = 0;
    const score = (c, q) => { const t = (c.label + ' ' + (c.sub || '') + ' ' + (c.words || '')).toLowerCase(); if (!q) return c.icon === 'chevron' || c.icon === 'plus' ? 1 : 0; const ws = q.split(/\s+/); if (!ws.every(x => t.includes(x))) return 0; return (c.label.toLowerCase().startsWith(q) ? 3 : 1) + (c.label.toLowerCase().includes(q) ? 1 : 0); };
    const draw = () => {
      const q = $('#pq').value.trim().toLowerCase();
      shown = all.map(c => [c, score(c, q)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]);
      cur = Math.min(cur, Math.max(0, shown.length - 1));
      $('#plist').innerHTML = shown.length ? shown.map((c, i) => `<div class="pitem ${i === cur ? 'on' : ''}" data-pi="${i}" role="option" aria-selected="${i === cur}">${icon(c.icon)}<span><b>${esc(c.label)}</b>${c.sub ? `<span class="meta"> ${esc(c.sub)}</span>` : ''}</span></div>`).join('') : '<div class="pempty">Nothing found. Try another word.</div>';
    };
    const close = () => w.remove();
    const pick = (i) => { const c = shown[i]; close(); if (c) c.run(); };
    $('#pq').oninput = () => { cur = 0; draw(); };
    $('#pq').onkeydown = (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); cur = Math.min(shown.length - 1, cur + 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); cur = Math.max(0, cur - 1); draw(); }
      else if (e.key === 'Enter') { e.preventDefault(); pick(cur); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    };
    w.onclick = (e) => { const it = e.target.closest('[data-pi]'); if (it) pick(Number(it.dataset.pi)); else if (e.target === w) close(); };
    draw(); $('#pq').focus();
  }
  const SHORTCUTS = [['Ctrl+K', 'Go to or do anything'], ['Ctrl+N', 'Add an item'], ['Ctrl+F', 'Search your items'], ['Ctrl+I', 'Import a bank statement'], ['Ctrl+Z', 'Undo the last change'],
    ['Ctrl+S', 'Save the open form'], ['Ctrl + or −', 'Bigger or smaller text'], ['Ctrl+0', 'Normal text size'], ['Esc', 'Close a form, menu or preview'], ['?', 'This list'],
    ['Alt+← or Alt+→', 'Back or forward (the mouse\'s side buttons too)'], ['Ctrl+1 to Ctrl+5', 'Home, Things, Paperwork, Money, Tools'],
    ['Alt+↑ or Alt+↓', 'Move the sidebar section you\'re on up or down']];
  function shortcutsHelp() {
    openModal(`<div class="dialog narrow"><div class="dh"><h2>Keyboard shortcuts</h2></div><div class="db"><table class="list s3"><tbody>${SHORTCUTS.map(([k, t]) => `<tr><td class="nowrap"><span class="kbd">${esc(k)}</span></td><td>${esc(t)}</td></tr>`).join('')}</tbody></table>
      <p class="s3 faint small" style="margin:0">Tab moves between buttons and boxes; Enter or Space presses the one that's highlighted.</p></div><div class="df"><button class="btn primary" data-action="close">OK</button></div></div>`);
  }

  /** Simple mode: the advanced options are tucked away until you want them. */
  function setSimple(on) { lsSet('simple', !!on); document.body.classList.toggle('simple', !!on); render(); toast(on ? 'Simple mode on: advanced options are hidden. Settings or Ctrl+K to turn it off.' : 'Simple mode off: everything is showing.', 4000); }

  /** After each page is drawn: names for icon-only buttons, tabs as tabs, the current page marked. */
  function a11y(root) {
    root.querySelectorAll('button, a.btn, [data-action]').forEach(b => {
      if (b.getAttribute('aria-label') || (b.textContent || '').trim()) return;
      const t = b.getAttribute('title'); if (t) b.setAttribute('aria-label', t);
    });
    root.querySelectorAll('svg').forEach(s => { if (!s.getAttribute('role')) s.setAttribute('aria-hidden', 'true'); });
    root.querySelectorAll('.tabs').forEach(t => { t.setAttribute('role', 'tablist'); t.querySelectorAll('button').forEach(b => { b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', b.classList.contains('on') ? 'true' : 'false'); }); });
    root.querySelectorAll('tr[data-action], tr[data-open], tr[data-lib], .rowi[data-action], .gstep').forEach(r => { if (!r.hasAttribute('tabindex')) r.setAttribute('tabindex', '0'); });
    $$('#nav > button').forEach(b => { if (b.classList.contains('on')) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  }

  // ---------- the five sections (hubs) and the pages inside each ----------
  // [view, label, icon, colour]; Money's pages are the tabs of Bills & budget.
  const HUBS = [
    { id: 'home', label: 'Home', icon: 'home', c: 1, pages: [['dashboard', 'Overview', 'home', 1], ['calendar', 'Calendar', 'calendar', 2], ['reminders', 'Reminders', 'bell', 7], ['projects', 'Projects', 'flag', 4]] },
    { id: 'things', label: 'Things', icon: 'box', c: 2, pages: [['places', 'Places', 'pin', 6], ['items', 'All items', 'box', 2], ['trips', 'Packing lists', 'bag', 4]] },
    { id: 'paperwork', label: 'Paperwork', icon: 'letter', c: 5, pages: [['inbox', 'Inbox', 'mail', 3], ['folders', 'Folders', 'folder', 5], ['docs', 'Documents', 'letter', 7], ['cases', 'Cases', 'clipboard', 3], ['files', 'Emails', 'at', 8], ['contacts', 'Contacts', 'users', 4], ['policies', 'Insurance', 'shield', 1], ['vault', 'Vault', 'lock', 5]] },
    { id: 'money', label: 'Money', icon: 'pound', c: 3, pages: [['budget:today', 'Today', 'home', 1], ['budget:tx', 'Transactions', 'sheet', 3], ['budget:regular', 'Bills & income', 'calendar', 2], ['budget:awards', 'Benefits & pensions', 'shield', 4], ['budget:budgets', 'Budgets & goals', 'check', 5], ['budget:save', 'Save more', 'pound', 6], ['budget:reports', 'Reports', 'chart', 7]] },
    { id: 'tools', label: 'Tools', icon: 'printer', c: 8, pages: [['reports', 'Reports & printing', 'printer', 8], ['phone', 'Phone app', 'phone', 2], ['data', 'Import & backup', 'database', 6], ['help', 'Help & what\'s new', 'help', 3]] }
  ];
  /** The page of a hub that a view belongs to (item → items, a document → docs or files…). */
  function pageOf(view) {
    if (view === 'item' || view === 'bin') return 'items';
    if (view === 'libitem') return libKindPage((libEntry(state.libId) || {}).kind);
    if (view === 'case') return 'cases';
    if (view === 'compare') return 'docs';
    if (view === 'contact') return 'contacts';
    if (view === 'project') return 'projects';
    if (view === 'budget') return 'budget:' + btabNow(state.btab);
    return view;
  }
  function hubOf(view) { const p = pageOf(view); return HUBS.find(h => h.pages.some(x => x[0] === p)) || null; }
  const pageHidden = (key) => new Set((lsGet('navLayout', {}) || {}).hidden || []).has(key);
  const pageKeyOf = (p) => 'n:' + (p.startsWith('budget:') ? 'b' + p.slice(7) : p);
  function hubPages(h) { const simple = lsGet('simple', false); return h.pages.filter(p => !(simple && p[4] === 'adv') && !pageHidden(pageKeyOf(p[0]))); }
  /** Open a page, or a hub (the page you were last on in it). */
  const BTAB_OLD = { overview: 'today', calendar: 'regular', goals: 'budgets', plan: 'reports', worth: 'reports' };
  const btabNow = (t) => BTAB_OLD[t] || t || 'today';
  function openPage(p) { if (p.startsWith('budget:')) { state.btab = btabNow(p.slice(7)); state.bPick = new Set(); if (state.view === 'budget') render(); else go('budget'); } else go(p); }
  function openHub(id) {
    const h = HUBS.find(x => x.id === id); if (!h) return;
    const last = (lsGet('hubLast', {}) || {})[id], pages = hubPages(h);
    const p = pages.find(x => x[0] === last) || pages[0] || h.pages[0];
    if (p[0] === 'items') state.f.gap = '';
    openPage(p[0]);
  }
  /** The sub-menu along the top of each hub. */
  function hubBar(h, cur) {
    const rem = state.snap.reminders.filter(r => r.daysLeft <= 7).length, sec = state.snap.security;
    const extra = (p) => p === 'reminders' && rem ? ` <b class="badge">${rem}</b>` : p === 'vault' && sec.vault.exists ? ` <span class="vstate">${sec.vault.unlocked ? 'open' : 'locked'}</span>` : '';
    return `<div class="hubbar"><div class="hubname">${icon(h.icon)}${esc(h.label)}</div><div class="tabs hubtabs" role="navigation" aria-label="${esc(h.label)} pages">${hubPages(h).map(([p, l, ic, c]) => `<button type="button" style="--tab:var(--c${c});--tab-soft:var(--c${c}s)" ${p.startsWith('budget:') ? `data-action="bTab" data-t="${p.slice(7)}"` : `data-nav="${p}"`} class="${p === cur ? 'on' : ''}" ${p === cur ? 'aria-current="page"' : ''}>${icon(ic)}${esc(l)}${extra(p)}</button>`).join('')}</div></div>`;
  }

  // ---------- getting about: back and forward, recently opened, the pages under each section ----------
  // Where you are: enough to come back to the same page.
  const here = () => ({ view: state.view, projId: state.projId || null, itemId: state.itemId || null, libId: state.libId || null, caseName: state.caseName || null, btab: state.btab || null, tripId: state.tripId || null });
  const sameHere = (a, b) => !!a && !!b && a.view === b.view && (a.view === 'item' ? a.itemId === b.itemId : a.view === 'libitem' ? a.libId === b.libId : a.view === 'case' ? a.caseName === b.caseName : a.view === 'project' ? a.projId === b.projId : a.view === 'budget' ? a.btab === b.btab : true);
  const hist = { back: [], fwd: [], cur: null, moving: false };
  function trackHere() {
    const h = here();
    if (sameHere(h, hist.cur)) { hist.cur = h; return; }
    if (hist.cur && !hist.moving) { hist.back.push(hist.cur); if (hist.back.length > 60) hist.back.shift(); hist.fwd = []; }
    hist.cur = h; hist.moving = false;
    // recently opened: things, documents and cases
    let rec = null;
    if (h.view === 'item' && h.itemId) { const a = asset(h.itemId); if (a) rec = { k: 'i:' + a.id, view: 'item', id: a.id, label: a.name, icon: 'box' }; }
    else if (h.view === 'libitem' && h.libId) { const e = libEntry(h.libId); if (e) rec = { k: 'l:' + e.id, view: 'libitem', id: e.id, label: e.title, icon: e.kind === 'document' ? (e.call ? 'phone' : 'letter') : 'sheet' }; }
    else if (h.view === 'project' && h.projId) { const p = projOf(h.projId); if (p) rec = { k: 'p:' + p.id, view: 'project', id: p.id, label: p.name, icon: 'flag' }; }
    else if (h.view === 'case' && h.caseName) rec = { k: 'c:' + h.caseName.toLowerCase(), view: 'case', id: h.caseName, label: h.caseName, icon: 'clipboard' };
    if (rec) { const R = (lsGet('recentOpen', []) || []).filter(x => x && x.k !== rec.k); R.unshift(rec); lsSet('recentOpen', R.slice(0, 12)); }
  }
  function goHere(h) {
    hist.moving = true;
    if (h.view === 'budget') state.btab = h.btab || 'overview';
    go(h.view, { itemId: h.itemId, libId: h.libId, caseName: h.caseName, projId: h.projId, tripId: h.tripId || state.tripId });
    if (h.view === 'libitem' && !libEntry(h.libId)) go('dashboard');
  }
  function navBack() { while (hist.back.length) { const h = hist.back.pop(); if (!okHere(h)) continue; hist.fwd.push(hist.cur); goHere(h); return true; } toast('Nothing to go back to', 1200); return false; }
  function navFwd() { while (hist.fwd.length) { const h = hist.fwd.pop(); if (!okHere(h)) continue; hist.back.push(hist.cur); goHere(h); return true; } return false; }
  /** Is a remembered page still there (the item or document may have been deleted)? */
  function okHere(h) {
    if (!h) return false;
    if (h.view === 'item') return !!asset(h.itemId);
    if (h.view === 'libitem') return !!libEntry(h.libId);
    if (h.view === 'case') return (state.snap.data.libCases || []).some(c => c.name.toLowerCase() === (h.caseName || '').toLowerCase());
    return true;
  }
  /** Pinned to Home: the ones still there, with their names and icons. */
  const isPinned = (type, id) => (state.snap.data.pins || []).some(x => x.type === type && x.id.toLowerCase() === String(id).toLowerCase());
  const pinBtn = (type, id) => `<button class="btn ghost iconbtn${isPinned(type, id) ? ' pinned' : ''}" data-action="pinToggle" data-type="${type}" data-id="${esc(id)}" title="${isPinned(type, id) ? 'Unpin from Home' : 'Pin to Home'}" aria-pressed="${isPinned(type, id)}">${icon('pin')}</button>`;
  function pinnedList() {
    return (state.snap.data.pins || []).map(p => {
      if (p.type === 'lib') { const e = libEntry(p.id); return e && { p, label: e.title, sub: [e.sent ? 'You sent' : e.from, ukDate(onDate(e))].filter(Boolean).join(' · '), icon: e.call ? 'phone' : e.kind === 'data' ? 'database' : 'letter', open: () => go('libitem', { libId: e.id }) }; }
      if (p.type === 'item') { const a = asset(p.id); return a && { p, label: a.name, sub: a.category || '', icon: 'box', open: () => go('item', { itemId: a.id }) }; }
      if (p.type === 'project') { const j = projOf(p.id); return j && { p, label: j.name, sub: j.kind || 'Project', icon: 'flag', open: () => go('project', { projId: j.id }) }; }
      const c = (state.snap.data.libCases || []).find(x => x.name.toLowerCase() === p.id.toLowerCase()); return c && { p, label: c.name, sub: 'Case', icon: 'clipboard', open: () => go('case', { caseName: c.name }) };
    }).filter(Boolean);
  }
  /** Recently opened, still there. */
  function recentOpen() {
    return (lsGet('recentOpen', []) || []).filter(r => r && (r.view === 'item' ? !!asset(r.id) : r.view === 'libitem' ? !!libEntry(r.id) : r.view === 'case' ? (state.snap.data.libCases || []).some(c => c.name.toLowerCase() === String(r.id).toLowerCase()) : r.view === 'project' ? !!projOf(r.id) : false))
      .map(r => Object.assign({}, r, { label: r.view === 'item' ? asset(r.id).name : r.view === 'libitem' ? libEntry(r.id).title : r.label }));
  }
  function openRecent(r) { if (r.view === 'item') go('item', { itemId: r.id }); else if (r.view === 'libitem') go('libitem', { libId: r.id }); else if (r.view === 'project') go('project', { projId: r.id }); else go('case', { caseName: r.id }); }
  function navButtons() {
    const b = $('#navBack'), f = $('#navFwd');
    if (b) b.disabled = !hist.back.some(okHere);
    if (f) f.disabled = !hist.fwd.some(okHere);
  }
  /** The pages of the section you're in, listed under it in the sidebar: one click to any of them. */
  function placeSubnav() {
    $$('#nav .subnav').forEach(x => x.remove());
    if (lsGet('subnav', true) === false || document.body.classList.contains('navdragging')) return;
    const hub = hubOf(state.view), btn = hub && $(`#nav > button[data-hub="${hub.id}"]`);
    if (!btn || btn.classList.contains('navhidden')) return;
    const cur = pageOf(state.view), pages = hubPages(hub);
    if (pages.length < 2) return;
    const rem = state.snap.reminders.filter(r => r.daysLeft <= 7).length;
    const div = document.createElement('div'); div.className = 'subnav'; div.setAttribute('role', 'group'); div.setAttribute('aria-label', hub.label + ' pages');
    div.innerHTML = pages.map(([p, l, ic, c]) => `<button type="button" style="--sc:var(--c${c || 1}b)" class="subbtn${p === cur ? ' on' : ''}" ${p === cur ? 'aria-current="page"' : ''} ${p.startsWith('budget:') ? `data-action="bTab" data-t="${p.slice(7)}"` : `data-nav="${p}"`}>${icon(ic)}<span>${esc(l)}</span>${p === 'reminders' && rem ? `<b class="badge">${rem}</b>` : ''}${p === 'inbox' && inboxCount() ? `<b class="badge${state.bumpInbox ? ' bump' : ''}">${inboxCount()}</b>` : ''}${p === 'files' && mailUnreadCount() ? `<b class="badge soft" title="Unread emails">${mailUnreadCount()}</b>` : ''}</button>`).join('');
    btn.after(div);
  }

  // ---------- render ----------
  function render() {
    if (!state.snap) return;
    if (state.view === 'budget') { const ok = hubPages(HUBS.find(h => h.id === 'money')).map(p => p[0].slice(7)); if (!ok.includes(state.btab || 'overview')) state.btab = ok[0] || 'overview'; }
    rememberPage(); trackHere();
    const cur = pageOf(state.view), hub = hubOf(state.view);
    placeSubnav(); state.bumpInbox = false; navButtons();
    document.body.classList.toggle('sidepages', lsGet('subnav', true) !== false);
    $$('.side [data-nav]').forEach(b => b.classList.toggle('on', b.dataset.nav === cur));
    $$('.side [data-hub]').forEach(b => b.classList.toggle('on', !!hub && b.dataset.hub === hub.id));
    if (hub) { const L = lsGet('hubLast', {}) || {}; if (L[hub.id] !== cur) { L[hub.id] = cur; lsSet('hubLast', L); } }
    const v = $('#view');
    // the page takes its colour from its tab (the heading mark, card icons, section titles)
    const pg = hub && hub.pages.find(x => x[0] === cur), c = pg ? String(pg[3]) : state.view === 'settings' ? '8' : '1';
    v.style.setProperty('--page', `var(--c${c})`); v.style.setProperty('--page-soft', `var(--c${c}s)`);
    const pageKey = [state.view, state.itemId, state.libId, state.view === 'budget' ? state.btab : '', state.view === 'item' ? state.tab : ''].join('|');
    const entering = pageKey !== state.lastPageKey;
    if (entering) { state.lastPageKey = pageKey; v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter'); }
    else v.classList.remove('enter');
    const views = { contact: viewContact, compare: viewCompare, calendar: viewCalendar, inbox: viewInbox, projects: viewProjects, project: viewProject, dashboard: viewDashboard, items: viewItems, item: viewItem, reminders: viewReminders, phone: viewPhone, reports: viewReports, settings: viewSettings, vault: viewVault, policies: viewPolicies, bin: viewBin, trips: viewTrips, places: viewPlaces, folders: viewFolders, data: viewData, docs: () => viewLibrary('docs'), files: () => viewLibrary('files'), libitem: viewLibItem, search: viewSearch, help: viewHelp, case: viewCase, cases: viewCases, budget: viewBudget, contacts: viewContacts };
    v.innerHTML = (hub ? hubBar(hub, cur) : '') + (views[state.view] || viewDashboard)();
    const h1 = $('.head h1', v);
    if (h1 && PAGE_HELP[state.view]) h1.insertAdjacentHTML('beforeend', `<button type="button" class="helpq" data-action="pageHelp" title="What's this page for?" aria-label="What's this page for?">?</button>`);
    markTerms(v); a11y(v);
    if (entering) countUps(v);
    if (state.view === 'phone') { loadCapture(); loadPhone(); const d = $('#wifiDetails'); if (d) d.ontoggle = () => { state.wifiOpen = d.open; }; }
    if (state.view === 'item') wireDrop();
    if (state.view === 'case' && state.caseTab === 'proof') proofWire();
    wirePlan();
    if (state.view === 'docs' || state.view === 'files') wireLibrary();
    if (state.view === 'files') { mailFit(); mailLoadBodies(); mailAttsWire(); } // the first conversation shows on its own, but only one you pick is marked read
    if (state.view === 'libitem') loadLibItem();
    if (state.view === 'search' || state.view === 'folders') loadLibThumbs();
    if (state.view === 'items' && state.f.q.trim().length > 1 && (!state.itemHits || state.itemHits.q !== state.f.q.trim())) {
      const q = state.f.q.trim();
      keep.searchAll(q).then(r => { state.itemHits = { q, ids: new Set(r.items.map(x => x.id)), why: new Map(r.items.filter(x => x.snippet).map(x => [x.id, x])) }; if (state.view === 'items' && state.f.q.trim() === q && r.items.some(x => x.snippet)) { const qi = $('#q'), pos = qi && qi.selectionStart, had = document.activeElement === qi; render(); if (had) { const n = $('#q'); n.focus(); n.setSelectionRange(pos, pos); } } }).catch(() => {});
    }
    if (state.view === 'budget') wireBudget();
    if (state.view === 'vault') wireVaultForm();
    if (state.view === 'reports') spendingCard();
    if (state.view === 'trips' && $('#extraForm')) $('#extraForm').onsubmit = async (e) => { e.preventDefault(); const v = e.target.text.value; if (!v.trim()) return; await run(() => keep.addTripExtra(state.tripId, v)); await refresh(); };
    if (state.view === 'settings' && !state.bg) keep.bgGet().then(b => { state.bg = b; if (state.view === 'settings' && $('#bgOn')) { $('#bgOn').checked = b.enabled; $('#weeklyOn').checked = b.weekly !== false; } }).catch(() => {});
    if (state.view === 'settings' && $('#remDays')) $('#remDays').onchange = async (ev) => { const n = Math.round(Number(ev.target.value)); if (!(n >= 1 && n <= 365)) { toast('Choose 1 to 365 days'); ev.target.value = state.snap.data.settings.reminderDays; return; } await run(() => keep.updateSettings({ reminderDays: n }), `✓ Reminding you ${n} days ahead`); await refresh(); };
    if (state.view === 'settings' && $('#simpleOn')) $('#simpleOn').onchange = (ev) => setSimple(ev.target.checked);
    if (state.view === 'settings' && $('#resumeOn')) $('#resumeOn').onchange = (ev) => { lsSet('resume', ev.target.checked); toast(ev.target.checked ? '✓ OpenSafe will open where you left off' : 'OpenSafe will open on Home', 2500); };
    if (state.view === 'settings' && $('#aiBody')) aiCardFill();
    if (state.view === 'settings' && $('#subnavOn')) $('#subnavOn').onchange = (ev) => { lsSet('subnav', ev.target.checked); render(); };
    if (state.view === 'settings') $$('[data-navshow]').forEach(c => { c.onchange = () => setNavHidden(c.dataset.navshow, !c.checked); });
    if (state.view === 'settings' && $('#weeklyOn')) $('#weeklyOn').onchange = async (ev) => { const on = ev.target.checked; await run(() => keep.summarySet(on), on ? '✓ Monday summary on' : 'Monday summary off'); if (state.bg) state.bg.weekly = on; };
  }

  /** Home: the things you do most, one click each, and what you had open lately. */
  function pinbarHtml(PN = pinnedList()) {
    return PN.length ? `<div class="pinbar">${PN.map((x, i) => `<button type="button" class="card pincard" data-action="openPinned" data-i="${i}" title="${esc(x.label)}"><span class="pinic">${icon(x.icon)}</span><span class="pintx"><b>${esc(x.label)}</b><span class="meta">${esc(x.sub)}</span></span></button>`).join('')}</div>` : '';
  }
  function quickHtml() {
    const q = [['new', 'box', 'Add item', ''], ['libAdd', 'letter', 'Add document', 'data-kind="document"'], ['libCaseNew', 'clipboard', 'New case', ''], ['projNew', 'flag', 'New project', ''], ['libCallNew', 'phone', 'Log a call', ''], ['bImportGo', 'upload', 'Import statement', ''], ['libAsk', 'users', 'Ask the secretary', '']];
    if (((state.snap.data.settings || {}).ai || {}).on) q.push(['weekPlan', 'calendar', 'Plan my week', '']);
    const R = recentOpen().slice(0, 6), PN = pinnedList();
    return `${pinbarHtml(PN)}<div class="quickbar" role="group" aria-label="Quick actions">${q.map(([a, ic, l, x]) => `<button type="button" class="btn small quick" data-action="${a}" ${x}>${icon(ic)}${l}</button>`).join('')}</div>
      ${R.length ? `<div class="recentbar"><span class="meta">Recently opened</span>${R.map((r, i) => `<button type="button" class="chipbtn" data-action="openRecent" data-i="${i}" title="${esc(r.label)}">${icon(r.icon)}<span>${esc(r.label.length > 34 ? r.label.slice(0, 33) + '…' : r.label)}</span></button>`).join('')}</div>` : ''}`;
  }
  function viewDashboard() {
    const s = state.snap.summary;
    const assets = state.snap.data.assets;
    if (!assets.length) {
      return `<div class="head"><h1>Welcome to OpenSafe</h1></div>${pinbarHtml()}${apDidHtml({ home: true, days: 3 })}
      <div class="card" style="max-width:640px;margin-bottom:16px">
        <h2>Start your inventory</h2>
        <p class="muted">Record what you own, with photos, receipts, serial numbers, warranties and service history. It all stays on this PC.</p>
        <p><button class="btn primary" data-action="new">${icon('plus')}Add your first item</button>
        <button class="btn" data-nav="phone">Add items from your phone</button></p>
      </div>${gettingStartedHtml()}`;
    }
    const d = state.snap.data, bc = d.budgetCalc || {}, b = d.budget || {}, reminders = state.snap.reminders;
    const cats = Object.entries(s.byCategory).sort((a, b) => b[1].value - a[1].value);
    const max = Math.max(1, ...cats.map(c => c[1].value));
    const locs = Object.entries(s.byLocation || {}).filter(([p]) => p !== 'No location').sort((a, b) => a[0].localeCompare(b[0], 'en-GB'));
    const recent = assets.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 5);
    const rem = reminders.slice(0, 7);
    const gapsN = { serial: s.noSerial, receipt: s.noReceipt, insurer: s.uninsured, photo: assets.filter(a => !INACTIVE.includes(a.status) && a.status !== 'Borrowed' && !a.photos.length).length };
    const topLocs = locs.filter(([p]) => p.split(' / ').length <= 2).slice(0, 6);
    // the four areas
    const docs = (d.library || []).filter(e => e.kind === 'document').length, files = (d.library || []).filter(e => e.kind !== 'document').length;
    const docDue = reminders.filter(r => r.libraryId && r.daysLeft <= 30).length;
    const m = (bc.months || {})[bc.nowKey], hasTx = (b.transactions || []).length > 0, fc = bc.forecast;
    const pols = d.policies || [], polRem = reminders.filter(r => r.policyId).sort((x, y) => x.daysLeft - y.daysLeft)[0];
    const yearly = pols.reduce((t, p) => t + (Number(p.premium) || 0), 0);
    const tile = (hub, c, ic, title, num, foot, warn) => `<button type="button" class="card area" data-hub="${hub}" style="--page:var(--c${c});--page-soft:var(--c${c}s)">
        <span class="areah">${icon(ic)}${title}</span><span class="num">${num}</span><span class="foot${warn ? ' warnt' : ''}">${foot}</span></button>`;
    const tiles = [
      tile('things', 2, 'box', 'Things', `${s.count} item${s.count === 1 ? '' : 's'}`, `Worth ${money0(s.currentTotal)} now${locs.length ? ` · ${locs.length} place${locs.length === 1 ? '' : 's'}` : ''}`),
      tile('paperwork', 5, 'letter', 'Paperwork', `${docs} document${docs === 1 ? '' : 's'}`, docDue ? `${docDue} repl${docDue === 1 ? 'y' : 'ies'} or deadline${docDue === 1 ? '' : 's'} soon` : `${files} in Emails`, docDue > 0),
      tile('money', 3, 'pound', 'Money', hasTx && m ? (m.left < 0 ? `${gbp(-m.left)} over` : `${gbp(m.left)} left`) : 'Not set up', hasTx ? (fc && fc.short ? `May run short on ${ukDate(fc.short)}` : fc ? 'Bills covered for six weeks' : 'This month, after bills and saving') : 'Import a bank statement to start', !!(fc && fc.short)),
      tile('paperwork" data-page="policies', 1, 'shield', 'Insurance', `${pols.length} polic${pols.length === 1 ? 'y' : 'ies'}`, polRem ? `${esc(polRem.assetName)}: ${dueText(polRem.daysLeft)}` : yearly ? `${money0(yearly)} a year` : 'Add your policies to get renewal reminders', !!polRem && polRem.daysLeft <= 30)
    ].join('');
    // what needs you
    const need = [];
    const over = reminders.filter(r => r.daysLeft < 0).length;
    if (over) need.push(['bad', 'bell', `${over} reminder${over === 1 ? ' is' : 's are'} overdue`, 'data-nav="reminders"']);
    if (fc && fc.short) need.push(['bad', 'alert', `You may run short on ${ukDate(fc.short)}`, 'data-action="bTab" data-t="calendar"']);
    for (const l of ((bc.alerts || {}).limits || []).filter(x => x.over)) need.push(['warn', 'pound', `Over the limit: ${esc(l.name)} (${gbp(l.spent)} of ${gbp(l.limit)})`, 'data-action="bTab" data-t="overview"']);
    if (m && m.uncategorised) need.push(['warn', 'tag', `${m.uncategorised} payment${m.uncategorised === 1 ? '' : 's'} this month with no category`, 'data-action="bTab" data-t="tx"']);
    if (inboxCount()) need.push(['acc', 'mail', `${inboxCount()} letter${inboxCount() === 1 ? '' : 's'} in your Inbox`, 'data-nav="inbox"']);
    if ((bc.found || []).length) need.push(['acc', 'calendar', `${bc.found.length} regular payment${bc.found.length === 1 ? '' : 's'} found in your statements`, 'data-action="bTab" data-t="regular"']);
    { // letters where OpenSafe read a reply-by date or a case, waiting for you to check
      const sl = (d.library || []).filter(e => e.suggest && (e.suggest.actBy || e.suggest.caseName || e.suggest.expires || e.suggest.assetId)).sort((x, y) => (x.suggest.actBy || '9').localeCompare(y.suggest.actBy || '9'));
      if (sl.length) need.push([sl.some(e => e.suggest.actBy) ? 'warn' : 'acc', 'calendar', `${sl.length} document${sl.length === 1 ? '' : 's'} with a date, case or item to check${sl[0].suggest.actBy ? ` (soonest ${ukDate(sl[0].suggest.actBy)})` : ''}`, `data-action="libOpen" data-lib="${esc(sl[0].id)}"`]);
    }
    if (!((d.settings || {}).autoBackup || {}).enabled) need.push(['warn', 'download', 'Automatic backups are off', 'data-nav="data"']);
    { // items with details missing: one row, the biggest gap first (click it to see those items)
      const gaps = [['receipt', 'receipt'], ['photo', 'photo'], ['serial', 'serial number'], ['insurer', 'insurer']].filter(([k]) => gapsN[k]).sort((x, y) => gapsN[y[0]] - gapsN[x[0]]);
      if (gaps.length) need.push(['', 'box', `Items missing details: ${gaps.map(([k, l]) => `${gapsN[k]} with no ${l}`).join(', ')}`, `data-action="gap" data-gap="${gaps[0][0]}"`]);
    }
    const hr = new Date().getHours(), hello = hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
    return `<div class="head"><h1>${hello}</h1><span class="sub">${esc(new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))}</span></div>
    ${newsBanner()}
    ${quickHtml()}
    ${gettingStartedHtml()}
    ${apDidHtml({ home: true, days: 3 })}
    <div class="areas">${tiles}</div>
    <div class="dash2">
      <div class="card" style="--page:var(--c3)"><h2>${icon('check')}Needs you${need.length ? ` <span class="pill warn">${need.length}</span>` : ''}</h2>
        ${need.length ? `<div class="rows">${need.map(([cls, ic, t, attr]) => `<div class="rowi need ${cls}" ${attr}>${icon(ic)}<span style="flex:1">${t}</span>${icon('chevron')}</div>`).join('')}</div>` : `<div class="muted">${icon('check')} Nothing needs you right now.</div>`}</div>
      <div class="card" style="--page:var(--c7)"><h2>${icon('bell')}Coming up<span class="spacer"></span><a href="#" class="meta" data-nav="reminders" style="font-weight:500">All reminders</a></h2>
        ${rem.length ? `<div class="rows">${rem.map(r => `<div class="rowi" ${r.appointmentId ? `data-action="apptEdit" data-id="${esc(r.appointmentId)}"` : r.awardId ? `data-action="bTab" data-t="awards"` : r.statement ? `data-action="bStatementRem"` : r.projectId ? `data-action="projOpen" data-id="${esc(r.projectId)}"` : r.casePlan ? `data-action="planCaseOpen" data-case="${esc(r.caseName)}"` : r.regularId ? 'data-action="bOpenRegular" data-id="' + esc(r.regularId) + '"' : r.libraryId ? `data-action="libOpen" data-lib="${esc(r.libraryId)}"` : r.policyId ? 'data-nav="policies"' : `data-open="${r.assetId}"`}>
            <span class="pill ${r.daysLeft < 0 ? 'bad' : 'warn'}">${esc(r.kind)}</span>
            <span style="flex:1">${esc(r.assetName)}</span><span class="meta nowrap">${dueText(r.daysLeft)}</span></div>`).join('')}</div>`
          : '<div class="muted">Nothing due in the next ' + d.settings.reminderDays + ' days.</div>'}</div>
    </div>
    <div class="section-title dsec">${icon('box')}Your things</div>
    <div class="dash">
      <div class="dash-main">
        <div class="card" style="--page:var(--c2)"><h2>${icon('chart')}Value by category</h2>
          <div class="bars">${cats.map(([c, v]) => `
            <div class="barrow" data-action="filterCat" data-cat="${esc(c)}" title="${esc(c)}: ${money(v.value)} across ${v.count} item${v.count === 1 ? '' : 's'}">
              <span class="lab">${esc(c)} <span class="faint">(${v.count})</span></span>
              <span class="track"><span class="fill" style="width:${(v.value / max * 100).toFixed(1)}%;display:block"></span></span>
              <span class="v">${money0(v.value)}</span></div>`).join('')}</div></div>
        <div class="card" style="--page:var(--c2)"><h2>${icon('box')}Recently added<span class="spacer"></span><a href="#" class="meta" data-nav="items" style="font-weight:500">All items</a></h2>
          <div class="rows">${recent.map(a => `<div class="rowi" data-open="${a.id}">${thumb(a)}
            <div style="flex:1;min-width:0"><div class="name">${esc(a.name)}</div><div class="meta">${esc([a.category, a.location].filter(Boolean).join(' · '))}</div></div>
            ${a.source === 'phone' ? '<span class="pill acc">from phone</span>' : ''}<span class="meta nowrap">${ukDate(a.createdAt.slice(0, 10))}</span></div>`).join('')}</div></div>
        ${recallsCard()}
      </div>
      <div class="dash-side">
        <div class="card stat"><div class="lbl">Value now</div><div class="num">${money0(s.currentTotal)}</div><div class="foot">Paid ${money0(s.purchaseTotal)} · insured for ${money0(s.insuredTotal)}</div>${s.totalCount - s.count - (s.borrowedCount || 0) || s.borrowedCount ? `<div class="foot">${s.totalCount - s.count - (s.borrowedCount || 0)} sold, given away or lost${s.borrowedCount ? ` · ${s.borrowedCount} borrowed` : ''}</div>` : ''}</div>
        ${topLocs.length ? `<div class="card" style="--page:var(--c6)"><h2>${icon('pin')}Places<span class="spacer"></span><a href="#" class="meta" data-nav="places" style="font-weight:500">All places</a></h2><div class="rows">${topLocs.map(([p, v]) => `<div class="rowi" data-action="goPlace" data-place="${esc(p)}"><span style="flex:1">${esc(locLabel(p))}</span><span class="meta nowrap">${v.count} · ${money0(v.value)}</span></div>`).join('')}</div></div>` : ''}
        ${Object.keys(s.byOwner || {}).length ? `<div class="card" style="--page:var(--c5)"><h2>${icon('users')}Who owns what</h2><div class="rows">${Object.entries(s.byOwner).sort((x, y) => y[1].value - x[1].value).map(([p, v]) => `<div class="rowi" data-action="filterOwner" data-owner="${esc(p)}"><span style="flex:1">${esc(p)}</span><span class="meta">${v.count} · ${money0(v.value)}</span></div>`).join('')}</div><div class="faint" style="margin-top:6px">Items with no owner count as yours.</div></div>` : ''}
      </div>
    </div>`;
  }

  function filtered() {
    const f = state.f;
    const q = f.q.trim().toLowerCase();
    let list = state.snap.data.assets.filter(a => {
      if (f.status === 'active' && INACTIVE.includes(a.status)) return false;
      if (f.status && f.status !== 'active' && f.status !== 'all' && a.status !== f.status) return false;
      if (f.category && a.category !== f.category) return false;
      if (f.location && !inLoc(a.location, f.location)) return false;
      if (f.owner && a.owner !== f.owner) return false;
      if (f.gap === 'serial' && a.serial) return false;
      if (f.gap === 'receipt' && a.documents.some(d => d.type === 'Receipt')) return false;
      if (f.gap === 'insurer' && (a.insurer || a.policyId || !value(a))) return false;
      if (f.gap === 'photo' && a.photos.length) return false;
      if (f.gap && f.gap !== 'grab' && a.status === 'Borrowed') return false; // gaps are about your own things
      if (f.gap === 'grab' && !a.grab) return false;
      if (f.gap === 'noloc' && a.location) return false;
      if (q) {
        const d = a.details || {};
        const hay = [a.name, a.brand, a.model, a.serial, a.barcode, a.category, a.location, a.notes, a.supplier, a.tags.join(' '), a.lentTo, a.lentContact, a.soldTo, a.insurer, a.policyNumber,
          d.reg, d.vin, d.engineNo, d.boatName, d.hin, d.sso, d.mmsi, d.callSign, d.mooring].filter(Boolean).join(' ').toLowerCase();
        if (!q.split(/\s+/).every(w => hay.includes(w)) && !(state.itemHits && state.itemHits.q === f.q.trim() && state.itemHits.ids.has(a.id))) return false;
      }
      return true;
    });
    const sorts = {
      added: (a, b) => b.createdAt.localeCompare(a.createdAt),
      name: (a, b) => a.name.localeCompare(b.name),
      value: (a, b) => value(b) - value(a),
      bought: (a, b) => (b.purchaseDate || '').localeCompare(a.purchaseDate || ''),
      category: (a, b) => (a.category || '').localeCompare(b.category || '') || a.name.localeCompare(b.name)
    };
    return list.sort(sorts[f.sort] || sorts.added);
  }

  function opt(v, label, cur) { return `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`; }

  function viewItems() {
    const f = state.f, d = state.snap.data;
    const list = filtered();
    const total = list.reduce((t, a) => t + (a.status === 'Borrowed' ? 0 : value(a)), 0); // borrowed things aren't yours
    const gapNames = { serial: 'no serial number', receipt: 'no receipt', insurer: 'no insurer', photo: 'no photo', noloc: 'no location set' };
    const chipsHtml = [
      chip('Category', 'category', f.category, [['', 'All categories'], ...d.categories.map(c => [c, c])]),
      (state.snap.data.people || []).length ? chip('Owner', 'owner', f.owner || '', [['', 'Everyone'], ...state.snap.data.people.map(p => [p, p])]) : '',
      chip('Place', 'location', f.location, [['', 'All places'], ...locPaths().map(c => [c, locLabel(c)])]),
      chip('Status', 'status', f.status, [['active', 'Active items'], ['all', 'All statuses'], ...state.snap.lists.statuses.map(x => [x, x])], 'active'),
      chip('Sort', 'sort', f.sort, [['added', 'Newest first'], ['name', 'Name A–Z'], ['value', 'Highest value'], ['bought', 'Recently bought'], ['category', 'Category']], 'added', true)
    ].join('');
    const toolbar = `<div class="toolbar">
      <div class="sidesearch libsearch itemsearch">${icon('search')}<input type="search" id="q" placeholder="Search name, serial, barcode, reg, who has it, notes…" value="${esc(f.q)}"></div>
      <div class="chips">${chipsHtml}</div>
    </div>
    ${f.gap ? `<div style="margin:-4px 0 12px"><span class="pill warn">${f.gap === 'grab' ? 'Showing the grab list' : `Showing items with ${gapNames[f.gap]}`}</span> <button class="btn small" data-action="clearGap">Clear</button></div>` : ''}`;
    const binN = (state.snap.data.bin || []).length;
    const head = `<div class="head"><h1>Items</h1><span class="sub">${list.length} shown · ${money0(total)}</span><span class="spacer"></span>
      ${dd('More', [{ head: 'Tidy up' }, { label: 'Find duplicates…', action: 'findDupes', icon: 'duplicate' }, { label: binN ? `Deleted items (${binN})` : 'Deleted items', action: 'goBin', icon: 'trash' }, '-', { head: 'Import and export' },
        { label: 'Import from a spreadsheet…', action: 'csvPick', icon: 'sheet' }, { label: 'Import from phone…', action: 'importPick', icon: 'phone' }, { label: 'Export to a spreadsheet (CSV)…', action: 'csv', icon: 'download' }, '-',
        { head: 'Print' }, { label: 'Inventory report…', action: 'goReports', icon: 'printer' }, { label: 'QR labels for items shown…', action: 'labelsShown', icon: 'qr' }], { iconName: 'more' })}
      <span class="seg"><button data-layout="table" class="${f.layout === 'table' ? 'on' : ''}" title="List">${icon('sheet')}List</button><button data-layout="grid" class="${f.layout === 'grid' ? 'on' : ''}" title="Photos">${icon('image')}Photos</button></span>
      <button class="btn primary" data-action="new">${icon('plus')}Add item</button></div>`;
    if (!list.length) return head + toolbar + `<div class="card empty">${d.assets.length ? 'No items match these filters.' : 'No items yet. Add one here or from your phone.'}</div>`;
    if (f.layout === 'grid') {
      return head + toolbar + `<div class="cards">${list.map(a => `<div class="icard" data-open="${a.id}" draggable="true">
        <div class="img">${cover(a) ? `<img src="${img(a, cover(a))}" alt="" loading="lazy">` : '▣'}</div>
        <div class="body"><div class="name">${esc(a.name)}</div><div class="meta">${esc(a.category || '')}</div><div class="val">${value(a) ? money(value(a)) : '<span class="faint">No value</span>'}</div></div></div>`).join('')}</div>`;
    }
    const ids = list.map(a => a.id);
    for (const id of [...state.sel]) if (!state.snap.data.assets.some(a => a.id === id)) state.sel.delete(id);
    const allOn = ids.length && ids.every(id => state.sel.has(id));
    const selBar = state.sel.size ? `<div class="selbar"><b>${state.sel.size} selected</b>${dd('Move to', [{ head: 'Move to a place' }, ...locPaths().map(p => ({ label: locLabel(p), action: 'moveSel', icon: p.includes(' / ') ? '' : 'pin', data: { loc: p } })), '-', { label: 'New place…', action: 'moveSelNew', icon: 'plus' }], { cls: 'btn primary small', iconName: 'pin', scroll: true, align: 'left' })}<button class="btn small" data-action="bulkSel">Change…</button><button class="btn small" data-action="claimSel">Claim pack…</button><button class="btn small" data-action="labelsSel">QR labels…</button><button class="btn small danger" data-action="deleteSel">Delete…</button><button class="btn small" data-action="selClear">Clear selection</button></div>` : '';
    const placeLink = f.location ? `<div class="meta" style="margin:-6px 0 12px">Showing items in <b>${esc(f.location)}</b> and anything inside it · <a href="#" data-action="goPlace" data-place="${esc(f.location)}">Photos, videos and label for this place</a></div>` : '';
    return head + toolbar + placeLink + selBar + `<table class="list"><thead><tr><th style="width:34px"><input type="checkbox" class="selall" title="Select all shown" ${allOn ? 'checked' : ''}></th><th style="width:60px"></th><th>Item</th><th>Category</th><th>Location</th><th>Serial no.</th><th>Bought</th><th class="r">Value now</th><th></th></tr></thead><tbody>
      ${list.map(a => `<tr data-open="${a.id}" draggable="true" class="${state.sel.has(a.id) ? 'sel' : ''}" title="Drag onto a place to move it; right-click for more"><td><input type="checkbox" class="selbox" data-id="${a.id}" ${state.sel.has(a.id) ? 'checked' : ''} aria-label="Select ${esc(a.name)}"></td><td>${thumb(a)}</td>
        <td><div class="name">${esc(a.name)}${partsOf(a.id).length ? ` <span class="pill">Set of ${partsOf(a.id).length + 1}</span>` : ''}</div>${state.itemHits && state.itemHits.q === f.q.trim() && state.itemHits.why.has(a.id) ? `<div class="meta snippet">In ${esc(state.itemHits.why.get(a.id).inDoc)}: …${esc(state.itemHits.why.get(a.id).snippet)}…</div>` : ''}<div class="meta">${esc([a.brand, a.model].filter(Boolean).join(' '))}${a.partOf && asset(a.partOf) ? `${a.brand || a.model ? ' · ' : ''}Part of ${esc(asset(a.partOf).name)}` : ''}</div></td>
        <td>${esc(a.category)}</td><td>${esc(a.location)}</td><td class="mono">${esc(a.serial) || '<span class="faint">—</span>'}</td>
        <td class="nowrap">${ukDate(a.purchaseDate)}</td><td class="r nowrap">${value(a) ? money(value(a)) : '—'}</td>
        <td>${vaultPill(a)}${a.status !== 'Owned' ? `<span class="pill">${esc(a.status)}</span>` : ''}${a.source === 'phone' ? '<span class="pill acc">phone</span>' : ''}${warrantyPill(a).includes('warn') ? warrantyPill(a) : ''}</td></tr>`).join('')}
    </tbody></table>`;
  }

  function itemVaultBtn(a) {
    const sec = state.snap.security;
    if (!sec.vault.exists) return '';
    if (a.inVault) return '<button class="btn" data-action="vaultOut">Move out of vault</button>';
    return `<button class="btn" data-action="vaultIn">${icon('lock')}Move to vault</button>`;
  }
  function fileVaultBtn(a, r, isDoc) {
    const sec = state.snap.security;
    if (!sec.vault.exists || a.inVault) return '';
    const cls = isDoc ? 'btn small' : '';
    return r.vaultFile ? `<button class="${cls}" data-action="fileVaultOut" data-att="${r.id}">Out of vault</button> ` : `<button class="${cls}" data-action="fileVaultIn" data-att="${r.id}">🔒 To vault</button> `;
  }

  const partsOf = (id) => state.snap.data.assets.filter(x => x.partOf === id);
  function setCard(a) {
    if (a.partOf) {
      const main = asset(a.partOf);
      return `<div class="card" style="margin-top:14px"><h2>Part of a set</h2>${main ? `<div class="rows"><div class="rowi" data-open="${main.id}">${thumb(main)}<span style="flex:1"><b>${esc(main.name)}</b></span><span class="meta">${partsOf(main.id).length + 1} items in the set</span></div></div>` : '<div class="muted">The main item is in the locked vault.</div>'}</div>`;
    }
    const parts = partsOf(a.id);
    if (!parts.length) return `<div class="card sidecard"><div class="dsec-h">Set</div><p class="muted">Group what goes with it, like batteries and a charger. Claim packs include them all.</p><button class="btn small" data-action="pickParts">${icon('plus')}Add parts…</button></div>`;
    const total = parts.reduce((t, x) => t + value(x), value(a));
    return `<div class="card" style="margin-top:14px"><h2 style="display:flex;align-items:center">Parts in this set (${parts.length})<span class="spacer"></span><span class="meta" style="font-weight:500;margin-right:10px">Whole set: ${money(total)}</span><button class="btn small" data-action="pickParts">Change parts…</button></h2>
      <div class="rows">${parts.map(x => `<div class="rowi" data-open="${x.id}">${thumb(x)}<span style="flex:1"><b>${esc(x.name)}</b> <span class="meta">${esc([x.brand, x.model].filter(Boolean).join(' '))}</span>${x.serial ? ` <span class="mono meta">${esc(x.serial)}</span>` : ''}</span><span class="meta">${value(x) ? money(value(x)) : ''}</span></div>`).join('')}</div></div>`;
  }
  function valueCard(a) {
    const h = (a.valueHistory || []).map((v, i) => Object.assign({ i }, v)).sort((x, y) => y.date.localeCompare(x.date) || y.i - x.i); // newest first; same day: latest added first
    const paid = a.purchasePrice !== null && a.purchasePrice !== undefined && a.purchaseDate ? { date: a.purchaseDate, value: a.purchasePrice } : null;
    if (!h.length) return `<div class="card sidecard"><div class="dsec-h">Value history</div><p class="muted">Each change of value is recorded here with the date. Add a valuation from a jeweller or dealer.</p><button class="btn small" data-action="addValuation">${icon('plus')}Add valuation…</button></div>`;
    return `<div class="card" style="margin-top:14px"><h2 style="display:flex;align-items:center">Value history<span class="spacer"></span><button class="btn small" data-action="addValuation">Add valuation…</button></h2>
      <table class="list"><thead><tr><th>Date</th><th class="r">Value</th><th class="r">Change</th><th>Note</th><th></th></tr></thead><tbody>
      ${h.map((v, i) => { const prev = h[i + 1] || paid; const ch = prev ? v.value - prev.value : null; return `<tr><td class="nowrap">${ukDate(v.date)}</td><td class="r nowrap">${money(v.value)}</td><td class="r nowrap ${ch < 0 ? 'neg' : ''}">${ch === null || ch === 0 ? '' : (ch > 0 ? '+' : '−') + money(Math.abs(ch))}</td><td>${esc(v.note)}</td><td class="r"><button class="btn small danger" data-action="rmValuation" data-vid="${v.id}">Delete</button></td></tr>`; }).join('')}
      ${paid ? `<tr class="faint"><td class="nowrap">${ukDate(paid.date)}</td><td class="r nowrap">${money(paid.value)}</td><td></td><td>Price paid</td><td></td></tr>` : ''}
      </tbody></table></div>`;
  }
  function valuationForm(a) {
    openModal(`<form class="dialog narrow" id="valForm"><div class="dh"><h2>Add valuation</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">${esc(a.name)}. If this is the newest valuation, it becomes the item's value now.</p>
        <label class="f">Date<input name="date" type="date" value="${new Date().toISOString().slice(0, 10)}"></label>
        <label class="f">Value (£)<input name="value" inputmode="decimal" placeholder="0.00"></label>
        <label class="f s3">Note<input name="note" maxlength="300" placeholder="e.g. Valued by the jeweller for insurance"></label>
        <div class="err" id="valErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Add</button></div></form>`);
    $('#valForm').onsubmit = async (e) => {
      e.preventDefault();
      busy(e.target, true, 'Saving…');
      try { await keep.addValuation(a.id, Object.fromEntries(new FormData(e.target).entries())); closeModal(); toast('✓ Valuation added'); await refresh(); }
      catch (ex) { $('#valErr').textContent = ex.message; busy(e.target, false); }
    };
  }

  function csvForm(r) {
    const fields = Object.entries(r.labels);
    openModal(`<form class="dialog wide" id="csvForm"><div class="dh"><h2>Import ${esc(r.name)}</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">${r.total} row${r.total === 1 ? '' : 's'}${r.capped ? ' (only the first 20,000 are read)' : ''}. Check what each column holds. Columns set to "Don't import" are left out. Dates are read the UK way, day first (14/03/2025).</p>
        <div class="s3" style="overflow:auto;max-height:52vh"><table class="list csvmap"><thead><tr><th>Column</th><th>First rows</th><th>Import as</th></tr></thead><tbody>
        ${r.headers.map((h, i) => `<tr><td><b>${esc(h)}</b></td><td class="meta">${r.sample.map(row => esc(String(row[i] ?? '').slice(0, 40))).filter(Boolean).join('<br>') || '<span class="faint">(empty)</span>'}</td>
          <td><select data-col="${i}">${opt('', "Don't import", r.mapping[i])}${fields.map(([k, l]) => opt(k, l, r.mapping[i])).join('')}</select></td></tr>`).join('')}
        </tbody></table></div>
        <label class="switch s3" style="font-weight:500"><input type="checkbox" name="skipDup" checked> Skip rows that are already in OpenSafe (same name and serial number, or same name, location and date bought)</label>
        <div class="err" id="csvErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Import</button></div></form>`);
    $('#csvForm').onsubmit = async (e) => {
      e.preventDefault();
      const mapping = [...document.querySelectorAll('#csvForm [data-col]')].map(sel => sel.value);
      const dup = mapping.filter(Boolean).find((f, i, arr) => arr.indexOf(f) !== i);
      if (!mapping.includes('name')) { $('#csvErr').textContent = 'Choose which column holds the item names.'; return; }
      if (dup) { $('#csvErr').textContent = `Two columns are set to "${r.labels[dup]}". Choose one.`; return; }
      busy(e.target, true, 'Importing…');
      try {
        const x = await keep.csvRun(mapping, { skipDuplicates: e.target.skipDup.checked });
        closeModal(); await refresh();
        openModal(`<div class="dialog narrow"><div class="dh"><h2>Spreadsheet imported</h2></div><div class="db"><p class="s3" style="margin:0"><b>${x.added}</b> item${x.added === 1 ? '' : 's'} added${x.duplicates ? `, <b>${x.duplicates}</b> already in OpenSafe so skipped` : ''}.</p>
          ${x.problemCount ? `<div class="s3"><p class="muted" style="margin:6px 0">Worth checking (${x.problemCount}):</p><ul class="s3 meta" style="margin:0;padding-left:18px">${x.problems.map(p => `<li>${esc(p)}</li>`).join('')}</ul></div>` : ''}</div>
          <div class="df"><button class="btn primary" data-action="close">OK</button></div></div>`);
      } catch (ex) { $('#csvErr').textContent = ex.message; busy(e.target, false); }
    };
  }

  function partsForm(a) {
    const chosen = new Set(partsOf(a.id).map(x => x.id));
    const candidates = state.snap.data.assets.filter(x => x.id !== a.id && !partsOf(x.id).length).sort((x, y) => x.name.localeCompare(y.name, 'en-GB'));
    openModal(`<form class="dialog" id="partsForm"><div class="dh"><h2>Parts of ${esc(a.name)}</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">Tick the items that belong with it. Each part keeps its own details, photos and serial number. Items with parts of their own aren't listed.</p>
        <input type="search" id="partsQ" class="s3" placeholder="Search…">
        <div class="s3 partlist">${candidates.map(x => { const other = x.partOf && x.partOf !== a.id ? asset(x.partOf) : null; return `<label class="partrow" data-name="${esc((x.name + ' ' + x.brand + ' ' + x.model + ' ' + x.serial).toLowerCase())}"><input type="checkbox" name="part" value="${x.id}" ${chosen.has(x.id) ? 'checked' : ''}> <span style="flex:1"><b>${esc(x.name)}</b> <span class="meta">${esc([x.category, x.location].filter(Boolean).join(' · '))}</span>${other ? ` <span class="pill">now part of ${esc(other.name)}</span>` : ''}</span></label>`; }).join('') || '<div class="muted">No other items yet.</div>'}</div>
        <div class="err" id="partsErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save parts</button></div></form>`);
    $('#partsQ').oninput = (e) => { const q = e.target.value.trim().toLowerCase(); for (const r of document.querySelectorAll('.partrow')) r.style.display = !q || r.dataset.name.includes(q) ? '' : 'none'; };
    $('#partsForm').onsubmit = async (e) => {
      e.preventDefault();
      const ids = [...e.target.querySelectorAll('input[name=part]:checked')].map(i => i.value);
      busy(e.target, true, 'Saving…');
      try { const n = await keep.setParts(a.id, ids); closeModal(); toast(n ? `✓ ${n} part${n === 1 ? '' : 's'} in this set` : 'This item no longer has parts'); await refresh(); }
      catch (ex) { $('#partsErr').textContent = ex.message; busy(e.target, false); }
    };
  }

  function viewItem() {
    const a = asset(state.itemId);
    if (!a) { state.view = 'items'; return viewItems(); }
    const t = state.tab;
    const kv = (k, v) => `<div><div class="k">${k}</div><div class="v">${v || '<span class="faint">—</span>'}</div></div>`;
    const kindOf = (a.details || {}).kind || '';
    const tabs = [['overview', 'Details'], ['photos', `Photos (${a.photos.length})`], ['docs', `Documents (${a.documents.length})`], ['service', `${kindOf === 'pet' ? 'Vet and care log' : 'Service log'} (${a.service.length})`], ['upkeep', `Upkeep (${(a.jobs || []).length + (a.spares || []).length})`]];
    if (kindOf === 'vehicle' || kindOf === 'boat') tabs.push(['fuel', `Fuel (${(a.fuel || []).length})`]);
    if (kindOf === 'meter') tabs.push(['readings', `Readings (${(a.readings || []).length})`]);
    let body = '';
    if (t === 'overview') {
      // Only filled-in details are shown, in sections; the important missing ones are listed once.
      const row = (k, v) => v ? `<div><div class="k">${k}</div><div class="v">${v}</div></div>` : '';
      const section = (title, html) => html.trim() ? `<div class="dsec"><div class="dsec-h">${title}</div><div class="kv">${html}</div></div>` : '';
      const pol = (state.snap.data.policies || []).find(p => p.id === a.policyId);
      const web = a.webLink ? `<a href="#" data-action="openLink" title="${esc(a.webLink)}">${esc((() => { try { const u = new URL(a.webLink); return u.hostname.replace(/^www\./, '') + (u.pathname.length > 1 ? u.pathname.slice(0, 24) + (u.pathname.length > 24 ? '…' : '') : ''); } catch (_) { return a.webLink; } })())}</a>` : '';
      const item = row('Category', esc(a.category)) + row('Brand', esc(a.brand)) + row('Model', esc(a.model)) + row('Serial number', a.serial ? `<span class="mono">${esc(a.serial)}</span>` : '')
        + row('Barcode', a.barcode ? `<span class="mono">${esc(a.barcode)}</span> <button class="btn small ghost" data-action="bcLookup">Look up</button>` : '') + row('Condition', esc(a.condition)) + row('Owner', esc(a.owner)) + row('Web page', web)
        + row('Tags', a.tags.map(x => `<span class="pill">${esc(x)}</span>`).join(''));
      const paid = a.purchasePrice !== null ? money(a.purchasePrice) + (a.foreignCurrency && a.foreignPrice !== null ? ` <span class="faint">(${esc(a.fxRate ? fxText(a) : fxMoney(a.foreignCurrency, a.foreignPrice))})</span>` : '') : a.foreignCurrency && a.foreignPrice !== null ? esc(fxMoney(a.foreignCurrency, a.foreignPrice)) : '';
      const nowV = a.currentValue !== null ? money(a.currentValue) : estimate(a) !== null ? `≈ ${money(estimate(a))} <span class="faint">estimated, ${state.snap.data.settings.depreciation[a.category]}% a year</span>` : '';
      const purchase = row('Bought on', a.purchaseDate ? ukDate(a.purchaseDate) : '') + row('Bought from', esc(a.supplier)) + row('Price paid', paid) + row('Value now', nowV) + row('Can take it back until', a.returnUntil && a.returnUntil >= new Date().toISOString().slice(0, 10) ? ukDate(a.returnUntil) + dueSoon(a.returnUntil) : '') + row('Warranty until', a.warrantyExpiry ? ukDate(a.warrantyExpiry) + ' ' + warrantyPill(a) : '');
      const insurance = pol ? row('Insured by', `<a href="#" data-nav="policies">${esc(pol.insurer)}</a>${pol.type ? ' · ' + esc(pol.type) : ''}`) + row('Policy number', esc(pol.policyNumber)) + row('Insured value', a.insuredValue !== null ? money(a.insuredValue) : '')
        : row('Insurer', esc(a.insurer)) + row('Policy number', esc(a.policyNumber)) + row('Insured value', a.insuredValue !== null ? money(a.insuredValue) : '');
      const statusRows = a.status === 'Borrowed' ? row('Belongs to', esc(a.borrowedFrom)) + row('Their contact', esc(a.borrowedContact)) + row('Give back by', a.returnBy ? ukDate(a.returnBy) + dueSoon(a.returnBy) : '')
        : a.status === 'Lent out' ? row('Lent to', esc(a.lentTo)) + row('Contact', esc(a.lentContact)) + row('Lent on', a.lentDate ? ukDate(a.lentDate) : '') + row('Due back', a.dueBack ? ukDate(a.dueBack) + dueSoon(a.dueBack) : '')
        : a.status === 'Sold' ? row('Sold on', a.soldDate ? ukDate(a.soldDate) : '') + row('Sold for', a.soldPrice !== null && a.soldPrice !== undefined ? money(a.soldPrice) : '') + row('Sold to', esc(a.soldTo)) : '';
      const veh = a.details && a.details.kind ? DETAIL_UI[a.details.kind].map(([k, label, type]) => row(label, a.details[k] ? (type === 'date' ? ukDate(a.details[k]) + dueSoon(a.details[k]) : `<span class="${/vin|hin|engineNo|reg|sso|mmsi/.test(k) ? 'mono' : ''}">${esc(a.details[k])}</span>`) : '')).join('') : '';
      const missing = [[!a.serial, 'serial number'], [!a.purchaseDate, 'date bought'], [a.purchasePrice === null, 'price paid'], [!a.photos.length, 'photo'], [!a.documents.some(d => d.type === 'Receipt'), 'receipt'], [!a.policyId && !a.insurer, 'insurer']].filter(x => x[0]).map(x => x[1]);
      const hint = (() => { if (a.purchaseDate || (state.snap.data.dismissedHints || []).includes(a.id)) return ''; const d = a.photos.map(p => p.takenAt).filter(Boolean).sort()[0]; return d ? `<div class="card hintcard">${icon('camera')}<span style="flex:1">The first photo was taken on <b>${ukDate(d)}</b>. Use that as the date bought? It's only a guess.</span><button class="btn small primary" data-action="useDateHint" data-date="${d}">Use ${ukDate(d)}</button><button class="btn small ghost" data-action="dismissDateHint">No thanks</button></div>` : ''; })();
      body = `${hint}<div class="itemgrid"><div>
        <div class="card dcard">${section(a.status === 'Owned' ? 'Item' : esc(a.status), statusRows) + section('Item', item) + section('Purchase and value', purchase) + section('Insurance', insurance) + section(({ boat: 'Boat', pet: 'Pet', meter: 'Meter' })[(a.details || {}).kind] || 'Vehicle', veh)}
          ${a.notes ? `<div class="dsec"><div class="dsec-h">Notes</div><div class="notes" style="margin:0;padding:0;border:0">${esc(a.notes)}</div></div>` : ''}
          ${missing.length ? `<div class="missing">Missing: ${missing.join(', ')} · <a href="#" data-action="${missing.includes('photo') && missing.length === 1 ? 'pick' : 'edit'}" ${missing.includes('photo') && missing.length === 1 ? 'data-kind="photo"' : ''}>Add details</a></div>` : ''}</div>
        ${[setCard(a), valueCard(a)].filter(x => !x.includes('sidecard')).join('')}</div>
        <div class="sidecol">
          <div class="card"><div class="dsec-h">Where it is</div><div class="big">${a.location ? `<a href="#" data-action="goPlace" data-place="${esc(a.location)}">${esc(a.location)}</a>` : '<span class="faint">No location set</span>'}</div>
            <div class="dsec-h" style="margin-top:14px">Status</div><div>${esc(a.status)}${a.status === 'Lent out' && a.lentTo ? ` to ${esc(a.lentTo)}` : ''}</div>
            <div class="faint" style="margin-top:14px;font-size:12px">Added ${ukDate(a.createdAt.slice(0, 10))}${a.source === 'phone' ? ' from the phone' : ''} · changed ${ukDate(a.updatedAt.slice(0, 10))}</div></div>
          ${linkedDocsCard(a)}
          ${[setCard(a), valueCard(a)].filter(x => x.includes('sidecard')).join('')}
        </div></div>`;
    } else if (t === 'photos') {
      body = `<div class="drop" id="drop">Drag photos here, or <button class="btn small" data-action="pick" data-kind="photo">Choose photos…</button></div>
      ${a.photos.length ? `<div class="gallery">${a.photos.map((p, i) => p.locked ? `<div class="ph-tile locked" data-nav="vault"><div>${icon('lock')}<br>Vault photo<br><small>Unlock the vault to see it</small></div></div>` : `<div class="ph-tile">
        <img src="${img(a, p)}" alt="${esc(p.name)}" data-zoom="${img(a, p)}">
        ${i === 0 ? '<span class="pill acc coverflag">Cover</span>' : ''}${p.vaultFile ? `<span class="pill vault coverflag" style="left:auto;right:6px">${icon('lock')}Vault</span>` : ''}
        <div class="acts">${i ? `<button data-action="cover" data-att="${p.id}">Make cover</button>` : ''}<button data-action="ocr" data-file="${esc(p.file)}" title="Read a photo of a receipt">Read receipt</button><button data-action="ocrLabel" data-file="${esc(p.file)}" title="Read the serial and model number from a photo of the label">Read label</button>${fileVaultBtn(a, p)}<button data-action="rmAtt" data-att="${p.id}">Delete</button></div></div>`).join('')}</div>`
        : '<div class="empty">No photos yet. Photos of the item, its serial plate and its box all help with insurance claims.</div>'}`;
    } else if (t === 'docs') {
      body = `<div class="drop" id="drop">Drag receipts, manuals, warranty cards or videos here as
        <select id="docType" style="width:auto;min-width:120px;margin:0 6px">${state.snap.lists.docTypes.map(x => opt(x, x, 'Receipt')).join('')}</select>
        or <button class="btn small" data-action="pick" data-kind="document">Choose files…</button></div>
      ${a.documents.length ? `<table class="list"><thead><tr><th>Name</th><th>Type</th><th>Added</th><th></th></tr></thead><tbody>
        ${a.documents.map(d => d.locked ? `<tr><td colspan="3">${icon('lock')} <b>Vault file</b> <span class="muted">(unlock the vault to see its name and open it)</span></td><td class="r"><button class="btn small" data-nav="vault">Unlock vault</button></td></tr>`
        : `<tr><td data-action="openDoc" data-file="${esc(d.file)}" data-name="${esc(d.name)}"><b>${esc(d.name)}</b> ${d.vaultFile ? `<span class="pill vault">${icon('lock')}Vault</span>` : ''}</td><td><span class="pill ${d.type === 'Receipt' ? 'good' : ''}">${esc(d.type)}</span></td>
        <td>${ukDate(d.addedAt.slice(0, 10))}</td><td class="r nowrap"><button class="btn small" data-action="openDoc" data-file="${esc(d.file)}" data-name="${esc(d.name)}">Open</button> ${/\.(jpe?g|png|webp|gif)$/i.test(d.file) ? `<button class="btn small" data-action="ocr" data-file="${esc(d.file)}">Read receipt</button> <button class="btn small" data-action="ocrLabel" data-file="${esc(d.file)}">Read label</button> ` : ''}${fileVaultBtn(a, d, true)}<button class="btn small danger" data-action="rmAtt" data-att="${d.id}">Delete</button></td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">No documents yet.</div>'}`;
    } else if (t === 'upkeep') {
      body = upkeepHtml(a);
    } else if (t === 'fuel') {
      body = fuelHtml(a);
    } else if (t === 'readings') {
      body = readingsHtml(a);
    } else if (t === 'service') {
      const cost = a.service.reduce((x, s) => x + (s.cost || 0), 0);
      body = `<div class="toolbar"><button class="btn primary" data-action="newService">${icon('plus')}Add entry</button><span class="muted">${a.service.length ? `Total spent: ${money(cost)}` : ''}</span></div>
      ${a.service.length ? `<table class="list"><thead><tr><th>Date</th><th>Type</th><th>Details</th><th>By</th><th>Mileage</th><th class="r">Cost</th><th>Next due</th><th></th></tr></thead><tbody>
        ${a.service.map(s => `<tr data-action="editService" data-sid="${s.id}"><td class="nowrap">${ukDate(s.date)}</td><td>${esc(s.type)}</td><td>${esc(s.description)}</td><td>${esc(s.by)}</td><td>${esc(s.mileage)}</td>
        <td class="r nowrap">${s.cost !== null ? money(s.cost) : '—'}</td><td class="nowrap">${s.nextDueDate ? ukDate(s.nextDueDate) : '—'}</td>
        <td class="r"><button class="btn small danger" data-action="rmService" data-sid="${s.id}">Delete</button></td></tr>`).join('')}
      </tbody></table>` : '<div class="empty">No service history. Log MOTs, services, repairs, battery changes and inspections here. Set a "next due" date to get a reminder.</div>'}`;
    }
    const vaultItem = state.snap.security.vault.exists ? (a.inVault ? `<button data-action="vaultOut">${icon('unlock')}Move out of the vault</button>` : `<button data-action="vaultIn">${icon('lock')}Move to the vault</button>`) : '';
    return `<div class="head"><button class="btn ghost" data-action="back">${icon('back')}Items</button><span class="spacer"></span>${pinBtn('item', a.id)}
      <button class="btn" data-action="newService" data-tab-go="service" title="Add a service or repair entry">${icon('wrench')}Log service</button>
      <span class="menuwrap"><button class="btn" data-action="moreMenu">${icon('more')}More</button>
        <div class="menu hidden">
          <button data-action="dup">${icon('duplicate')}Duplicate</button>
          <button data-action="labelOne">${icon('qr')}Print QR label…</button>
          <button data-action="claimOne">${icon('clipboard')}Insurance claim pack…</button>
          <button data-action="faultyLetter">${icon('edit')}It's faulty: letter to the seller…</button>
          ${INACTIVE.includes(a.status) || a.status === 'Borrowed' ? '' : `<button data-action="sell">${icon('sell')}Sell…</button>`}
          ${vaultItem}<hr><button class="danger" data-action="del">${icon('trash')}Delete</button></div></span>
      <button class="btn primary" data-action="edit">${icon('edit')}Edit</button></div>
    ${a.inVault ? `<div class="note" style="margin-bottom:14px">${icon('lock')} This item is in the vault. It's hidden, and left out of totals and reports, whenever the vault is locked.</div>` : ''}
    <div class="detail-head">
      ${cover(a) ? `<img class="cover" src="${img(a, cover(a))}" data-zoom="${img(a, cover(a))}" alt="">` : `<div class="cover" data-tab="photos" title="Add photos">${icon('camera')}</div>`}
      <div style="flex:1;min-width:0"><h1>${esc(a.name)}</h1><div class="muted">${esc([[a.brand, a.model].filter(Boolean).join(' '), a.category].filter(Boolean).join(' · '))}</div>
        <div style="margin-top:10px">${recallsFor(a.id).length ? `<span class="pill bad" data-action="showRecalls" style="cursor:pointer">${icon('alert')}Possible product recall</span>` : ''}${a.grab ? `<span class="pill bad">${icon('fire')}Grab list</span>` : ''}${a.status !== 'Owned' ? `<span class="pill warn">${esc(a.status)}</span>` : ''}${warrantyPill(a)}${a.policyId || a.insurer ? `<span class="pill good">${icon('shield')}Insured</span>` : ''}</div></div>
      <div class="valuebox">${value(a) ? `<div class="lbl">${a.currentValue !== null ? 'Value now' : estimate(a) !== null ? 'Estimated value' : 'Price paid'}</div><div class="num">${money(value(a))}</div>` : '<div class="lbl">No value yet</div>'}${a.purchasePrice !== null && a.currentValue !== null ? `<div class="faint">Paid ${money(a.purchasePrice)}</div>` : ''}</div>
    </div>
    <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${t === k ? 'on' : ''}">${l}</button>`).join('')}</div>${body}`;
  }

  function placeCard(place) {
    if (!place) return '';
    const e = (state.snap.data.places || {})[place];
    const files = e ? e.files : [];
    return `<div class="card"><h2 style="display:flex;align-items:center">${icon('video')}Photos and videos<span class="spacer"></span><button class="btn small" data-action="placeAdd" data-place="${esc(place)}">${icon('plus')}Add photos or videos…</button></h2>
      ${files.length ? `<div class="rows">${files.map(x => `<div class="rowi">${icon(x.kind === 'video' ? 'video' : 'image')}<span style="flex:1"><b>${esc(x.name)}</b> <span class="meta">${ukDate(x.addedAt.slice(0, 10))}</span></span>
        <button class="btn small" data-action="placeOpen" data-place="${esc(place)}" data-file="${esc(x.file)}" data-name="${esc(x.name)}">${x.kind === 'video' ? 'Play' : 'Open'}</button><button class="btn small danger" data-action="placeRm" data-place="${esc(place)}" data-fid="${x.id}">Delete</button></div>`).join('')}</div>`
      : '<div class="muted">A slow video of each room, opening cupboards and drawers, is good evidence for an insurance claim. Videos up to 1 GB, stored like your other files (encrypted if password protection is on).</div>'}</div>`;
  }

  const recallsFor = (id) => ((state.snap.data.recalls || {}).matches || []).filter(m => m.assetId === id);
  function recallRows(list) {
    return `<div class="rows">${list.map(m => `<div class="rowi" style="align-items:flex-start"><span class="pill ${m.risk === 'serious' || m.risk === 'high' ? 'bad' : 'warn'}">${esc(m.type === 'product-recall' ? 'Recall' : m.type === 'product-safety-alert' ? 'Safety alert' : 'Safety report')}${m.risk && m.risk !== 'not-provided' ? ' · ' + esc(m.risk) + ' risk' : ''}</span>
      <span style="flex:1"><b data-open="${m.assetId}" style="cursor:pointer">${esc(m.assetName)}</b><div class="meta">${esc(m.title)}${m.date ? ' · ' + ukDate(m.date) : ''}</div></span>
      <button class="btn small" data-action="openRecall" data-link="${esc(m.link)}">Read on GOV.UK</button><button class="btn small" data-action="dismissRecall" data-aid="${m.assetId}" data-link="${esc(m.link)}" title="Not my product">Not mine</button></div>`).join('')}</div>`;
  }
  function recallsCard() {
    const r = state.snap.data.recalls;
    const busyNow = state.recallBusy;
    return `<div class="card"><h2 style="display:flex;align-items:center">${icon('recall')}Product recalls<span class="spacer"></span><button class="btn small" data-action="checkRecalls" ${busyNow ? 'disabled' : ''}>${busyNow ? `Checking… ${busyNow}` : 'Check for recalls'}</button></h2>
      ${r ? (r.matches.length ? `<p class="muted" style="margin-top:0">Possible matches from the UK's product safety alerts, reports and recalls. Check each one against your item's exact model and batch.</p>${recallRows(r.matches)}`
        : `<div class="muted">No matches found for the ${r.checked} item${r.checked === 1 ? '' : 's'} checked on ${ukDate(r.checkedAt.slice(0, 10))}.</div>`) + (r.skipped ? `<div class="faint" style="margin-top:6px">${r.skipped} item${r.skipped === 1 ? '' : 's'} weren't checked because they have no model number.</div>` : '')
        : '<div class="muted">Checks the items that have a model number against the UK government\'s product safety alerts, reports and recalls (GOV.UK). Only the model numbers and brands are sent.</div>'}</div>`;
  }
  // The item with the most information: ticked by default as the one to keep.
  const richest = (ids) => ids.map(asset).filter(Boolean).map(x => ({ id: x.id, score: x.photos.length * 3 + x.documents.length * 3 + ['brand', 'model', 'serial', 'barcode', 'category', 'location', 'supplier', 'purchaseDate', 'warrantyExpiry', 'notes'].filter(k => x[k]).length + (x.purchasePrice !== null ? 1 : 0) + (x.currentValue !== null ? 1 : 0) + x.name.length / 100 })).sort((p, q) => q.score - p.score)[0]?.id;
  async function duplicatesView() { return dupesDialog('all'); }
  // ---------- duplicates: documents and data, and places, folders and cases with the same name ----------
  /** scope 'paper': Documents and Data entries, folders and cases; scope 'places': places. */
  // ---------- sort Documents and Data into folders by what's in them ----------
  async function sortDialog(onlyMail) {
    let list = await run(() => keep.libSortSuggest());
    if (list === undefined) return;
    if (onlyMail) { // Emails: every email not in a folder, with a suggestion where there is one
      // one row for each conversation not in a folder, so a conversation is never split between folders
      const sug = new Map(list.map(x => [x.id, x])), convs = new Map();
      for (const e of libEntries('data').filter(e => isMail(e) && !mailFolder(e))) { const k = mailThreadKey((e.email && e.email.subject) || e.title); if (!convs.has(k)) convs.set(k, []); convs.get(k).push(e); }
      list = [...convs.values()].map(msgs => {
        msgs.sort((a, b) => mailAt(a).localeCompare(mailAt(b)));
        const last = msgs[msgs.length - 1], from = msgs.slice().reverse().find(e => !e.sent) || last;
        const ss = msgs.map(e => sug.get(e.id)).filter(Boolean).sort((a, b) => (b.sure - a.sure) || (a.id === from.id ? -1 : b.id === from.id ? 1 : 0));
        const best = ss[0];
        return { id: last.id, ids: msgs.map(e => e.id), kind: 'data', title: mailTitle(last) + (msgs.length > 1 ? ` (${msgs.length} emails)` : ''), from: mailSender(from), sender: mailSender(from), docDate: (from.docDate || ''),
          folder: best ? best.folder : '', why: best ? best.why : 'No suggestion yet: type a folder, or use the sender', sure: !!(best && best.sure) };
      }).sort((a, b) => (b.sure - a.sure) || a.sender.localeCompare(b.sender, 'en-GB') || a.title.localeCompare(b.title));
      state.sortMail = true;
    } else state.sortMail = false;
    const st = (state.snap.data.settings && state.snap.data.settings.autoSort) || { on: false, byYear: false };
    state.sortList = list;
    const folders = [...new Set([...libEntries('document'), ...libEntries('data')].map(e => e.folder).filter(Boolean).concat((state.snap.data.libFolderList || []).map(f => f.path)).concat(list.map(x => x.folder)))].sort((a, b) => a.localeCompare(b));
    const sure = list.filter(x => x.sure).length;
    openModal(`<form class="dialog wide" id="sortForm"><div class="dh"><h2>${onlyMail ? 'Sort emails into folders' : 'Sort into folders'}</h2></div>
      <div class="db" style="display:block">
        <p class="muted" style="margin-top:0">OpenSafe reads the words in your documents and files (on this PC; nothing is sent anywhere) and suggests a folder for each one that isn't in a folder yet. It uses your own folders first: a folder called "Harley" gets things that mention Harley. A sender you've filed before goes where you put them last time. It matches words, so check before moving. Ticked ones are the ones it's sure about.</p>
        <label class="switch" style="font-weight:500"><input type="checkbox" id="sortAuto" ${st.on ? 'checked' : ''}> Sort new documents and files automatically, once they've been read</label>
        <label class="switch" style="font-weight:500;margin-left:16px"><input type="checkbox" id="sortYear" ${st.byYear ? 'checked' : ''}> A folder for each year inside (Tax / 2026)</label>
        <p class="faint small" style="margin:4px 0 12px">Automatic sorting only files things it's sure about, and only once: anything it files shows <b>Put here automatically</b> with an <b>Undo</b> button. Things already in a folder are never moved.</p>
        ${onlyMail && list.length ? `<p class="acts" style="margin:0 0 10px"><button type="button" class="btn small" data-action="sortBySender">${icon('users')}A folder for each sender</button><span class="faint small">Fills in the sender's name (CMS, Nationwide…) where there's no folder yet and ticks it. You can change any of them before moving.</span></p>` : ''}
        ${list.length ? `<div class="sortrows">${list.map((x, i) => `<label class="duprow sortrow"><input type="checkbox" name="pick" value="${i}" ${x.sure ? 'checked' : ''}>
            <span style="flex:1;min-width:0"><b>${esc(x.title)}</b> <span class="pill">${x.kind === 'document' ? 'Documents' : 'Emails'}</span>${x.sure ? '' : ' <span class="pill warn">Not sure</span>'}
              <span class="meta" style="display:block">${esc([x.from, x.docDate ? ukDate(x.docDate) : ''].filter(Boolean).join(' · '))}${x.from || x.docDate ? ' · ' : ''}${esc(x.why)}</span></span>
            <span class="nowrap">→ <input name="f${i}" value="${esc(x.folder)}" list="sortFolders" style="width:220px" aria-label="Folder for ${esc(x.title)}"></span>
            <button type="button" class="btn small" data-action="dupOpen" data-lib="${esc(x.id)}">Open</button></label>`).join('')}</div>
          <datalist id="sortFolders">${folders.map(f => `<option value="${esc(f)}">`).join('')}</datalist>`
        : '<div class="card empty">Nothing to sort: everything is in a folder, or there\'s nothing it recognises yet. Things still being read are sorted once they\'ve been read.</div>'}
      </div><div class="df">${list.length ? `<button class="btn primary" type="submit">${icon('folder')}<span>Move the ticked ones (<span id="sortN">${sure}</span>)</span></button>` : ''}<button class="btn" type="button" data-action="close">Close</button></div></form>`);
    const f = $('#sortForm');
    const count = () => { const n = f.querySelectorAll('input[name=pick]:checked').length; if ($('#sortN')) $('#sortN').textContent = n; };
    f.addEventListener('click', (ev) => {
      if (!ev.target.closest('[data-action=sortBySender]')) return;
      ev.preventDefault(); ev.stopPropagation();
      state.sortList.forEach((x, i) => { const inp = f.elements['f' + i]; if (inp && !inp.value.trim() && x.sender && x.sender !== 'Unknown sender' && x.sender !== 'Me') { inp.value = x.sender; const c = f.querySelector(`input[name=pick][value="${i}"]`); if (c) c.checked = true; } });
      count();
    }, true);
    f.addEventListener('change', async (ev) => {
      if (ev.target.id === 'sortAuto' || ev.target.id === 'sortYear') {
        const r = await run(() => keep.libAutoSort({ on: $('#sortAuto').checked, byYear: $('#sortYear').checked }));
        if (r) { state.snap.data.settings.autoSort = r; toast(ev.target.id === 'sortAuto' ? (r.on ? '✓ New documents and files will be sorted automatically' : 'Automatic sorting is off') : (r.byYear ? '✓ A folder for each year' : 'No year folders'), 3000); }
        if (ev.target.id === 'sortYear') sortDialog();
        return;
      }
      count();
    });
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      const picks = [...f.querySelectorAll('input[name=pick]:checked')].map(c => Number(c.value)).flatMap(i => (state.sortList[i].ids || [state.sortList[i].id]).map(id => ({ id, folder: f.elements['f' + i].value.trim(), why: state.sortList[i].why }))).filter(x => x.folder);
      if (!picks.length) { toast('Tick at least one'); return; }
      const n = await run(() => keep.libSortApply(picks));
      if (n !== undefined) { closeModal(); toast(`✓ ${n} put in folders`, 3500); await refresh(); }
    };
  }
  // Find duplicates (any of its buttons) looks through everything: items, Documents and Emails, places, folders and cases.
  // Files are compared by what's in them (the exact bytes, and the words read from them), not by their names.
  async function dupesDialog(scope) {
    scope = 'all';
    if (!$('#dupDlg2')) openModal(`<div class="dialog narrow" id="dupBusy"><div class="dh"><h2>${icon('duplicate')}Finding duplicates</h2></div><div class="db"><p style="margin:0">Looking through all your items, documents, emails, places, folders and cases, and comparing what's inside every file. The first time can take a minute with a lot of files.</p></div></div>`);
    const [lib, names, items, cross] = await Promise.all([run(() => keep.findLibDuplicates()), run(() => keep.findNameDuplicates()), run(() => keep.findDuplicates()), run(() => keep.findCrossDuplicates())]);
    if (lib === undefined || names === undefined || items === undefined || cross === undefined) { closeModal(); return; }
    const ng = names;
    state.dupes = { scope, lib, names: ng, items, cross };
    if (!lib.length && !ng.length && !items.length && !cross.length) { closeModal(); toast('✓ No duplicates found in items, documents, emails, places, folders or cases', 4000); return; }
    const best = (g) => g.entries.slice().sort((a, b) => (b.files.length - a.files.length) || ((b.folder || b.caseName ? 1 : 0) - (a.folder || a.caseName ? 1 : 0)) || a.createdAt.localeCompare(b.createdAt))[0].id;
    // written differently: the neatest spelling ("Living room" over "living-room"); otherwise the one with more in it
    const neat = (p) => { const l = p.split(' / ').pop(); return (/^[A-Z0-9]/.test(l) ? 2 : 0) + (/[-_]/.test(l) ? 0 : 1); };
    const bestName = (g) => g.paths.slice().sort((a, b) => (g.reason.startsWith('Same name, written') ? neat(b.path) - neat(a.path) : 0) || (b.count - a.count) || (b.path.split(' / ').length - a.path.split(' / ').length))[0].path;
    const size = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
    const libHtml = lib.map((g, gi) => `<div class="card dupg" data-g="l${gi}"><h3>${icon('duplicate')}${esc(g.reason)}</h3>
        ${g.entries.map(e => `<label class="duprow"><input type="radio" name="dk-l${gi}" value="${esc(e.id)}" ${e.id === best(g) ? 'checked' : ''}>
          <span style="flex:1;min-width:0"><b>${esc(e.title)}</b> <span class="pill">${e.kind === 'document' ? 'Documents' : 'Emails'}${e.folder ? ' › ' + esc(e.folder) : ''}</span>${e.caseName ? ` <span class="pill case">${esc(e.caseName)}</span>` : ''}${e.inVault ? ` <span class="pill vault">${icon('lock')}Vault</span>` : ''}
            <span class="meta" style="display:block">${esc([e.from, e.docDate ? ukDate(e.docDate) : '', 'added ' + ukDate(e.createdAt.slice(0, 10))].filter(Boolean).join(' · '))} · ${e.files.length ? e.files.map(f => esc(f.name) + ' (' + size(f.size) + ')').join(', ') : 'no files'}</span></span>
          <button type="button" class="btn small" data-action="dupOpen" data-lib="${esc(e.id)}">Open</button></label>`).join('')}
        <div class="acts"><button class="btn small primary" data-action="dupLibMerge" data-g="${gi}">Keep the ticked one, merge the rest into it</button><button class="btn small" data-action="dupNot" data-key="${esc(g.key)}">Not duplicates</button></div></div>`).join('');
    const nameHtml = ng.map((g, gi) => `<div class="card dupg" data-g="n${gi}"><h3>${icon(g.kind === 'place' ? 'pin' : g.kind === 'case' ? 'letter' : 'folder')}${esc(g.label)}: ${esc(g.reason.toLowerCase())}</h3>
        ${g.paths.map(p => `<label class="duprow"><input type="radio" name="dk-n${gi}" value="${esc(p.path)}" ${p.path === bestName(g) ? 'checked' : ''}><span style="flex:1"><b>${esc(p.path)}</b></span><span class="meta">${p.count} ${g.kind === 'place' ? 'item' : 'entr'}${p.count === 1 ? (g.kind === 'place' ? '' : 'y') : (g.kind === 'place' ? 's' : 'ies')}</span></label>`).join('')}
        <div class="acts"><button class="btn small primary" data-action="dupNameMerge" data-g="${gi}">Put everything into the ticked one</button><button class="btn small" data-action="dupNot" data-key="${esc(g.key)}">Not the same</button></div></div>`).join('');
    const itemHtml = items.map((g, gi) => `<div class="card dupg" data-group="${gi}"><h3>${icon('box')}${esc(g.reason)}</h3>
        ${g.ids.map((id) => { const x = asset(id); return x ? `<label class="duprow"><input type="radio" name="keep${gi}" value="${id}" ${id === richest(g.ids) ? 'checked' : ''}> <span style="flex:1;min-width:0"><b>${esc(x.name)}</b> <span class="meta" style="display:block">${esc([x.brand, x.model, x.serial && 'S/N ' + x.serial, x.location, x.purchasePrice !== null ? money(x.purchasePrice) : '', x.purchaseDate && ukDate(x.purchaseDate), `${x.photos.length} photo${x.photos.length === 1 ? '' : 's'}, ${x.documents.length} file${x.documents.length === 1 ? '' : 's'}`].filter(Boolean).join(' · '))}</span></span><button type="button" class="btn small" data-action="dupItemOpen" data-id="${esc(id)}">Open</button></label>` : ''; }).join('')}
        <div class="acts"><button class="btn small primary" data-action="dupMerge" data-gi="${gi}" data-ids="${g.ids.join(',')}">Merge into the ticked one</button><button class="btn small" data-action="dupIgnore" data-ids="${g.ids.join(',')}">Not duplicates</button></div></div>`).join('');
    const crossHtml = cross.map(c => `<div class="card dupg"><h3>${icon('copy')}The same file with an item and in ${c.lib.some(x => x.kind === 'document') ? 'Documents' : 'Emails'}</h3>
        <div class="duprow"><span style="flex:1;min-width:0"><b>${esc(c.item.name)}</b> <span class="pill">Item</span><span class="meta" style="display:block">${esc(c.item.file)}</span></span><button type="button" class="btn small" data-action="dupItemOpen" data-id="${esc(c.item.id)}">Open</button></div>
        ${c.lib.map(x => `<div class="duprow"><span style="flex:1;min-width:0"><b>${esc(x.title)}</b> <span class="pill">${x.kind === 'document' ? 'Documents' : 'Emails'}</span><span class="meta" style="display:block">${esc(x.name)}</span></span><button type="button" class="btn small" data-action="dupOpen" data-lib="${esc(x.id)}">Open</button></div>`).join('')}
        <div class="acts"><button class="btn small" data-action="dupNot" data-key="${esc(c.key)}">That's fine, don't show again</button></div></div>`).join('');
    const total = lib.length + ng.length + items.length + cross.length;
    openModal(`<div class="dialog wide" id="dupDlg2"><div class="dh"><h2>Possible duplicates (${total})</h2></div>
      <div class="db" style="display:block">
        <p class="muted small" style="margin-top:0">Everything was checked: items, documents, emails, places, folders and cases. Files are compared by what's in them, not their names: the exact same file, or different files with the same words inside (a letter scanned twice, an email saved as .eml and .msg). Photos are only matched when they're the exact same file. Check each one really is the same before merging.</p>
        ${items.length ? `<div class="fsec">Items entered more than once</div><p class="muted small" style="margin-top:0">Merging moves photos, documents, the service log and value history to the ticked item, fills in any details it's missing, joins the notes, and sends the others to Deleted items (you can restore them for 30 days).</p>${itemHtml}` : ''}
        ${lib.length ? `<div class="fsec">Documents and emails kept more than once</div><p class="muted small" style="margin-top:0">Merging keeps the ticked one, copies in any file it doesn't have, fills in missing details (sender, date, folder, case), keeps links to items and tags, and sends the others to Deleted (you can restore them for 30 days).</p>${libHtml}` : ''}
        ${ng.length ? `<div class="fsec">Places, folders and cases with the same name</div><p class="muted small" style="margin-top:0">Putting places together moves the items, the places inside, and the photos and videos into the ticked place; folders and cases move everything into the ticked one. "Same name in different places" can be right (a garage at home and one at your mum's): use <b>Not the same</b> for those.</p>${nameHtml}` : ''}
        ${cross.length ? `<div class="fsec">Kept with an item and in Paperwork</div><p class="muted small" style="margin-top:0">The same file is attached to an item and kept in Documents or Emails. That can be on purpose; open them to decide. To keep just one, delete the copy you don't need there.</p>${crossHtml}` : ''}
      </div><div class="df"><button class="btn" data-action="close">Close</button></div></div>`);
  }
  async function spendingCard() {
    const el = $('#spendCard'); if (!el) return;
    const rows = await keep.spending();
    if (!rows.length) { el.innerHTML = '<h2>Spending by year</h2><div class="muted">Add prices and dates bought to see what you spent each year.</div>'; return; }
    const max = Math.max(1, ...rows.map(r => r.total));
    el.innerHTML = `<h2>Spending by year</h2><p class="muted" style="margin-top:0">What you paid for the things in OpenSafe, by the year you bought them (borrowed items left out).</p>
      <div class="bars">${rows.map(r => `<div class="barrow" title="${esc(r.top.map(t => `${t.category}: ${money(t.total)}`).join(', '))}"><span class="lab">${esc(r.year === 'Unknown' ? 'Date not known' : r.year)} <span class="faint">(${r.count})</span></span><span class="track"><span class="fill" style="width:${(r.total / max * 100).toFixed(1)}%;display:block"></span></span><span class="v">${money0(r.total)}</span></div>
        <div class="meta" style="margin:-4px 0 8px 2px">${esc(r.top.map(t => `${t.category} ${money0(t.total)}`).join(' · '))}</div>`).join('')}</div>`;
  }

  // ---------- packing lists ----------
  function viewTrips() {
    const trips = (state.snap.data.trips || []).slice().sort((x, y) => (y.startDate || y.createdAt).localeCompare(x.startDate || x.createdAt));
    const cur = trips.find(t => t.id === state.tripId) || trips[0];
    if (!cur) return `<div class="head"><h1>Packing lists</h1><span class="spacer"></span><button class="btn primary" data-action="tripNew">${icon('plus')}New packing list</button></div>
      <div class="card empty">Make a list for a trip (a bike tour, a camping weekend, a sailing trip) from the things in OpenSafe, plus anything else to take. Tick things off as you pack and again when you get home, here or on your phone, so nothing gets left behind.</div>`;
    state.tripId = cur.id;
    const rows = [...cur.items.map(i => ({ key: i.assetId, a: asset(i.assetId), packed: i.packed, back: i.back })).filter(r => r.a).sort((x, y) => (x.a.location || '').localeCompare(y.a.location || '') || x.a.name.localeCompare(y.a.name)), ...cur.extras.map(x => ({ key: x.id, text: x.text, packed: x.packed, back: x.back, extra: true }))];
    const packed = rows.filter(r => r.packed).length, back = rows.filter(r => r.back).length;
    const value = cur.items.reduce((t, i) => { const a = asset(i.assetId); return t + (a ? valueOf(a) : 0); }, 0);
    return `<div class="head"><h1>Packing lists</h1><select id="tripSel" style="margin-left:12px;width:auto;max-width:360px">${trips.map(t => opt(t.id, t.name + (t.startDate ? ` · ${ukDate(t.startDate)}` : ''), cur.id)).join('')}</select><span class="spacer"></span><button class="btn" data-action="tripNew">${icon('plus')}New packing list</button></div>
      <div class="card"><h2 style="display:flex;align-items:center;gap:8px">${esc(cur.name)}<span class="meta" style="font-weight:400">${cur.startDate ? ukDate(cur.startDate) : ''}${cur.endDate ? ' – ' + ukDate(cur.endDate) : ''}</span><span class="spacer"></span>
        <button class="btn small" data-action="tripPick">Choose items…</button><button class="btn small" data-action="tripEdit">Rename / dates…</button><button class="btn small" data-action="tripReset">Untick all</button><button class="btn small danger" data-action="tripDel">Delete</button></h2>
        <p class="muted" style="margin-top:0">${rows.length} thing${rows.length === 1 ? '' : 's'} · <b>${packed}</b> packed · <b>${back}</b> back home${value ? ` · items worth ${money0(value)}` : ''}. On the phone, load a new inventory file to take this list with you; ticks made on the phone stay on the phone.</p>
        ${rows.length ? `<table class="list"><thead><tr><th>Thing</th><th>Where it's kept</th><th class="c">Packed</th><th class="c">Back home</th><th></th></tr></thead><tbody>
        ${rows.map(r => `<tr><td>${r.extra ? esc(r.text) : `<a href="#" data-open="${r.a.id}"><b>${esc(r.a.name)}</b></a>${r.a.status !== 'Owned' && r.a.status !== 'Borrowed' ? ` <span class="pill warn">${esc(r.a.status)}</span>` : ''}`}</td><td class="meta">${r.extra ? '<span class="faint">not in OpenSafe</span>' : esc(r.a.location)}</td>
          <td class="c"><input type="checkbox" class="tick" data-key="${r.key}" data-which="packed" ${r.packed ? 'checked' : ''}></td><td class="c"><input type="checkbox" class="tick" data-key="${r.key}" data-which="back" ${r.back ? 'checked' : ''}></td>
          <td class="r">${r.extra ? `<button class="btn small" data-action="tripExtraRm" data-xid="${r.key}">Remove</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="muted">Nothing on the list yet. Use <b>Choose items…</b>, or add other things below.</div>'}
        <form id="extraForm" style="display:flex;gap:8px;margin-top:12px"><input name="text" placeholder="Something else to take, e.g. sun cream, passport, chargers (one per line works too)" style="flex:1"><button class="btn">Add</button></form></div>`;
  }
  const valueOf = (a) => a.status === 'Borrowed' ? 0 : value(a);
  function tripForm(t) {
    const others = (state.snap.data.trips || []).filter(x => !t || x.id !== t.id);
    openModal(`<form class="dialog narrow" id="tripForm"><div class="dh"><h2>${t ? 'Packing list' : 'New packing list'}</h2></div>
      <div class="db"><label class="f s3">Name<input name="name" maxlength="120" value="${esc(t ? t.name : '')}" placeholder="e.g. Ardennes tour"></label>
        <label class="f">From<input name="startDate" type="date" value="${esc(t ? t.startDate : '')}"></label><label class="f">To<input name="endDate" type="date" value="${esc(t ? t.endDate : '')}"></label>
        ${!t && others.length ? `<label class="f s3">Start from<select name="copyFrom">${opt('', 'An empty list', '')}${others.map(x => opt(x.id, 'A copy of ' + x.name, '')).join('')}</select></label>` : ''}
        <div class="err" id="tripErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    $('#tripForm').onsubmit = async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.target).entries());
      if (t) v.id = t.id;
      busy(e.target, true, 'Saving…');
      try { const r = await keep.saveTrip(v); state.tripId = r.id; closeModal(); await refresh(); go('trips'); }
      catch (ex) { $('#tripErr').textContent = ex.message; busy(e.target, false); }
    };
  }
  function tripPicker(t) {
    const chosen = new Set(t.items.map(i => i.assetId));
    const list = state.snap.data.assets.filter(a => !INACTIVE.includes(a.status) && !a.inVault).sort((x, y) => (x.category || '').localeCompare(y.category || '') || x.name.localeCompare(y.name, 'en-GB'));
    openModal(`<form class="dialog" id="tripPickForm"><div class="dh"><h2>Things to take: ${esc(t.name)}</h2></div>
      <div class="db"><input type="search" id="tpQ" class="s3" placeholder="Search…">
        <div class="s3 partlist">${list.map(a => `<label class="partrow" data-name="${esc((a.name + ' ' + a.category + ' ' + a.location + ' ' + a.brand).toLowerCase())}"><input type="checkbox" value="${a.id}" ${chosen.has(a.id) ? 'checked' : ''}> <span style="flex:1"><b>${esc(a.name)}</b> <span class="meta">${esc([a.category, a.location].filter(Boolean).join(' · '))}</span></span></label>`).join('')}</div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
    $('#tpQ').oninput = (e) => { const q = e.target.value.trim().toLowerCase(); for (const r of document.querySelectorAll('#tripPickForm .partrow')) r.style.display = !q || r.dataset.name.includes(q) ? '' : 'none'; };
    $('#tripPickForm').onsubmit = async (e) => { e.preventDefault(); await run(() => keep.setTripItems(t.id, [...e.target.querySelectorAll('input[type=checkbox]:checked')].map(i => i.value)), 'Saved'); closeModal(); await refresh(); };
  }
  // ---------- selling an item ----------
  async function sellForm(a) {
    const l = await run(() => keep.listing(a.id));
    if (!l) return;
    openModal(`<div class="dialog"><div class="dh"><h2>Sell ${esc(a.name)}</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">A starting point for an advert on eBay, Facebook Marketplace or Gumtree, made from what OpenSafe knows. Edit it before you use it. Your notes, serial number and price paid aren't included.</p>
        <label class="f s3">Title <span class="faint" id="ttlLen"></span><input id="lsTitle" maxlength="200" value="${esc(l.title)}"></label>
        <label class="f s3">Description<textarea id="lsText" rows="14">${esc(l.text)}</textarea></label>
        <div class="s3" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn" data-action="lsCopyTitle">Copy title</button><button class="btn" data-action="lsCopyText">Copy description</button>${a.photos.some(p => !p.vault) ? `<button class="btn" data-action="lsPhotos">Save ${a.photos.filter(p => !p.vault).length} photo${a.photos.filter(p => !p.vault).length === 1 ? '' : 's'} to a folder…</button>` : ''}</div>
        <p class="s3 faint" style="margin:0">When it's sold, edit the item and set its status to <b>Sold</b> (with the date, price and buyer) to keep a record.</p></div>
      <div class="df"><button class="btn" data-action="close">Close</button></div></div>`);
    const len = () => { const n = $('#lsTitle').value.length; $('#ttlLen').textContent = `${n} characters${n > 80 ? ' (eBay allows 80)' : ''}`; };
    $('#lsTitle').oninput = len; len();
  }

  function viewBin() {
    const b = state.snap.data.bin || [];
    return `<div class="head"><button class="btn" data-nav="items">← Items</button><h1 style="margin-left:8px">Deleted items</h1><span class="sub">Kept for 30 days, then deleted for good</span><span class="spacer"></span>${b.length ? '<button class="btn danger" data-action="binEmpty">Empty Deleted items</button>' : ''}</div>
      ${b.length ? `<table class="list"><thead><tr><th>Item</th><th>Category</th><th>Location</th><th>Deleted</th><th>Deleted for good in</th><th></th></tr></thead><tbody>
      ${b.map(x => `<tr><td><b>${esc(x.name)}</b> ${x.inVault ? `<span class="pill vault">${icon('lock')}Vault</span>` : ''}<div class="meta">${x.photos} photo${x.photos === 1 ? '' : 's'}, ${x.documents} document${x.documents === 1 ? '' : 's'}</div></td><td>${esc(x.category)}</td><td>${esc(x.location)}</td>
        <td class="nowrap">${ukDate(x.deletedAt.slice(0, 10))}</td><td class="nowrap">${x.daysLeft ? `${x.daysLeft} day${x.daysLeft === 1 ? '' : 's'}` : 'Today'}</td>
        <td class="r nowrap"><button class="btn small primary" data-action="binRestore" data-id="${x.id}">Restore</button> <button class="btn small danger" data-action="binPurge" data-id="${x.id}">Delete for good</button></td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">Nothing here. Deleted items stay here for 30 days so you can restore them.</div>'}
      ${state.snap.security.vault.exists && !state.snap.security.vault.unlocked ? '<p class="faint" style="margin-top:12px">Items deleted from the vault are only shown while the vault is unlocked.</p>' : ''}`;
  }

  function viewReminders() {
    const r = state.snap.reminders;
    const over = r.filter(x => x.daysLeft < 0), soon = r.filter(x => x.daysLeft >= 0);
    const block = (title, list, cls) => `<div class="card" style="margin-bottom:16px"><h2>${title}</h2>${list.length ? `<div class="rows">${list.map(x => `
      <div class="rowi" ${x.appointmentId ? `data-action="apptEdit" data-id="${esc(x.appointmentId)}"` : x.awardId ? `data-action="bTab" data-t="awards"` : x.statement ? `data-action="bStatementRem"` : x.projectId ? `data-action="projOpen" data-id="${esc(x.projectId)}"` : x.casePlan ? `data-action="planCaseOpen" data-case="${esc(x.caseName)}"` : x.regularId ? 'data-action="bOpenRegular" data-id="' + esc(x.regularId) + '"' : x.complaintId ? `data-action="libCaseOpen" data-case="${esc(x.caseName || '')}"` : x.libraryId ? `data-action="libOpen" data-lib="${esc(x.libraryId)}"` : x.policyId ? 'data-nav="policies"' : `data-open="${x.assetId}" data-opentab="${x.source === 'item' ? 'overview' : 'service'}"`}><span class="pill ${cls}">${esc(x.kind)}</span><span style="flex:1"><b>${esc(x.assetName)}</b></span>
      <span class="meta">${ukDate(x.date)}</span><span class="nowrap" style="width:130px;text-align:right">${dueText(x.daysLeft)}</span></div>`).join('')}</div>` : '<div class="muted">None.</div>'}</div>`;
    return `<div class="head"><h1>Reminders</h1><span class="sub">Warranties, service and MOT dates, things lent or borrowed, insurance renewals and letters to reply to, looking ${state.snap.data.settings.reminderDays} days ahead</span><span class="spacer"></span><button class="btn" data-action="remIcs" title="A calendar file for Outlook, Google Calendar or your phone">${icon('calendar')}Add to my calendar…</button></div>
      ${block('Overdue', over, 'bad')}${block('Coming up', soon, 'warn')}`;
  }

  function viewPhone() {
    return `<div class="head"><h1>Phone app</h1></div>
    <p class="lead">OpenSafe Capture runs on your phone or tablet, with no internet needed. Use it to add items with photos, update things by scanning their QR labels, and carry a copy of your inventory.</p>
    <div class="tiles">
      <div class="card tile"><h2>${icon('phone')}Install OpenSafe Capture</h2>
        <div style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap">
          <div class="qr qr-sm" id="capQr"><div class="muted">Loading…</div></div>
          <ol class="steps" style="flex:1;min-width:180px">
            <li>Scan the code with your phone's camera and open it in <b>Chrome</b>.</li>
            <li>Tap <b>Install</b> (or ⋮ → <b>Add to Home screen</b>).</li>
            <li>Do the same on each phone or tablet you use.</li>
          </ol>
        </div></div>
      <div class="card tile"><h2>${icon('download')}Bring in items from the phone</h2>
        <ol class="steps">
          <li>In Capture, go to <b>Send</b> and tap <b>Send to PC</b>. It makes one <b>.opensafe</b> file, photos included.</li>
          <li>Send it to this PC: Quick Share, email, OneDrive or a USB cable.</li>
          <li>Click below, double-click the file, or drag it into this window.</li>
        </ol>
        <div class="acts"><button class="btn primary" data-action="importPick">${icon('download')}Import from phone…</button></div>
        <p class="faint" style="margin:10px 0 0">Importing the same file twice is safe: nothing is added twice.</p></div>
      <div class="card tile" style="grid-column:1/-1"><h2>${icon('upload')}Send your inventory to the phone</h2>
        <p class="muted">A read-only, encrypted copy of your items with small photos, packing lists and the grab list, to search on the phone or open by scanning a QR label. You'll enter the passphrase once on the phone.</p>
        ${(() => { const n = (state.snap.data.library || []).filter(e => e.onPhone).length; return `<p class="muted" style="margin-top:0">${icon('letter')}${n ? `<b>${n} document${n === 1 ? '' : 's'}</b> from Documents and Emails go${n === 1 ? 'es' : ''} too, as page pictures you can read offline.` : 'No documents go with it yet.'} To add one, right-click it in Documents or Emails → <b>Keep a copy on my phone</b>.</p>`; })()}
        <div style="display:flex;gap:10px;align-items:end;flex-wrap:wrap">
          <label class="f" style="min-width:260px">Passphrase (at least 6 characters)<input id="pvPass" type="password" autocomplete="new-password"></label>
          ${state.snap.security.vault.unlocked ? '<label class="switch" style="font-weight:500"><input type="checkbox" id="pvVault"> Include vault items</label>' : ''}
          <label class="switch" style="font-weight:500" title="Every photo at up to 1600 pixels, so you can zoom in on serial numbers or damage. Makes the file much bigger: about 200 KB a photo."><input type="checkbox" id="pvBig"> Include bigger photos</label>
          <label class="switch" style="font-weight:500" title="Items' manuals (files with the type Manual), as pages the phone can show without the internet"><input type="checkbox" id="pvMan"> Include manuals</label>
          <button class="btn primary" data-action="phoneView">${icon('upload')}Save inventory for phone…</button></div>
        <p class="faint" style="margin:10px 0 0"><b>Include bigger photos</b> puts every photo in at a size you can zoom into on the phone (serial numbers, damage). It makes the file much bigger, about 200 KB a photo, up to ${150} MB of photos.</p>
        <p class="faint" style="margin:10px 0 0">Send the file to your phone the same way as above, then open it in Capture under <b>Items → Load inventory file</b>. Save a new one whenever you want the phone up to date.</p></div>
    </div>
    <details class="card" id="wifiDetails" style="margin-top:16px"${state.wifiOpen ? ' open' : ''}>
      <summary style="cursor:pointer"><b>Wi-Fi link (advanced)</b> <span class="muted">: add items straight to this PC over your home Wi-Fi</span></summary>
      <div class="grid g2" style="margin-top:14px">
        <div><label class="switch"><input type="checkbox" id="phoneOn"> Allow my phone to add items over Wi-Fi</label>
          <div id="phoneBody" style="margin-top:16px" class="muted">Loading…</div></div>
        <div><ol class="steps">
          <li>Switch the link on and make sure your phone is on the <b>same Wi-Fi</b> as this PC.</li>
          <li>Scan the QR code on the left and open the link.</li>
          <li>Take photos, fill in the details and tap <b>Save to PC</b>.</li>
        </ol>
        <p class="note">This PC must be on, with OpenSafe open. Some routers and phone browsers block this kind of connection. If it won't connect, use OpenSafe Capture instead.</p></div>
      </div>
    </details>`;
  }

  function loadCapture() {
    keep.captureInfo().then(c => {
      const el = $('#capQr'); if (!el) return;
      el.innerHTML = `<img src="${c.qr}" alt="QR code for OpenSafe Capture"><div class="u">${esc(c.url)}</div>`;
    }).catch(() => {});
  }

  let phoneTimer = null;
  async function loadPhone() {
    clearTimeout(phoneTimer);
    phoneTimer = setTimeout(() => { if (state.view === 'phone' && $('#modal').classList.contains('hidden')) loadPhone(); }, 3000);
    let s;
    try { s = await keep.phoneStatus(); } catch (e) { $('#phoneBody').textContent = e.message; return; }
    if (state.view !== 'phone') return;
    $('#phoneOn').checked = s.enabled;
    const body = $('#phoneBody');
    if (!s.enabled) { body.innerHTML = '<p>The link is off. Nothing on your network can reach OpenSafe.</p>'; return; }
    if (!s.running) { body.innerHTML = '<p style="color:var(--bad)">The link could not start. Another program may be using the port. Switch it off and on to try again.</p>'; return; }
    if (!s.urls.length) { body.innerHTML = '<p style="color:var(--bad)">This PC doesn\'t seem to be connected to a home network (no local network address found). Connect to Wi-Fi or Ethernet, then switch the link off and on.</p>'; return; }
    const main = s.urls.filter(u => !u.virtual);
    const shown = main.length ? main : s.urls;
    body.innerHTML = `<p>Scan with your phone's camera:</p>
      <div class="qrs">${shown.map(u => `<div class="qr"><img src="${u.qr}" alt="QR code to pair your phone"><div><b>${esc(u.name)}</b></div><div class="u">${esc(u.url.replace(/#.*/, ''))}</div></div>`).join('')}</div>
      ${shown.length > 1 ? '<p class="muted">More than one network was found. Use the code for the network your phone is on (usually Wi-Fi).</p>' : ''}
      <p class="muted">Running on port ${s.port}. ${s.lastSeen ? 'Phone last connected ' + new Date(s.lastSeen).toLocaleString('en-GB') + '.' : 'No phone has connected since OpenSafe started.'}</p>
      <div style="margin:4px 0 14px"><b>Connection log</b> <span class="faint">(updates by itself)</span>
        ${s.attempts && s.attempts.length ? `<div class="rows">${s.attempts.map(a => `<div class="gap"><span><span class="pill ${a.kind === 'https' ? 'bad' : 'good'}">${esc(a.ip)}</span> ${esc(a.text)}</span><span class="meta nowrap">${new Date(a.time).toLocaleTimeString('en-GB')}</span></div>`).join('')}</div>`
          : '<div class="muted">Nothing has tried to connect yet. If your phone shows an error but nothing appears here, the phone\'s request never reached this PC: check the phone is on the same Wi-Fi, and that the router isn\'t keeping devices apart.</div>'}</div>
      <button class="btn" data-action="phoneReset">New pairing code</button>
      ${state.snap.platform === 'win32' ? `<div class="card" style="margin-top:16px;box-shadow:none;background:var(--surface2)">
        <h2>Phone can't connect?</h2>
        <p class="muted">Windows Firewall can block your phone, even when OpenSafe looks allowed. This button removes any firewall rules blocking OpenSafe and adds one rule that lets your phone in on your home Wi-Fi (private networks only). Windows will ask for permission: click <b>Yes</b>.</p>
        <p id="fwState" class="muted"></p>
        <button class="btn primary" data-action="fixFirewall">Fix Windows Firewall</button></div>` : ''}`;
    const fwText = (ok) => ok ? '✓ OpenSafe\'s firewall rule is in place.' : 'OpenSafe\'s own firewall rule isn\'t set up yet.';
    if (state.snap.platform === 'win32') {
      if (state.fw && Date.now() - state.fw.at < 60000) { const el = $('#fwState'); if (el) el.innerHTML = fwText(state.fw.ok); }
      else keep.firewallRule().then(ok => { state.fw = { ok, at: Date.now() }; const el = $('#fwState'); if (el) el.innerHTML = fwText(ok); }).catch(() => {});
    }
  }

  function viewReports() {
    const grab = state.snap.data.assets.filter(x => x.grab && !INACTIVE.includes(x.status)).length;
    return `<div class="head"><h1>Reports &amp; printing</h1></div>
    <p class="lead">Everything OpenSafe can print or save as a PDF.${state.snap.security.vault.exists ? ` Vault items are only included while the vault is open (it's ${state.snap.security.vault.unlocked ? 'open' : 'locked'} now).` : ''} PDFs are saved unencrypted, so keep them somewhere safe.</p>
    <div class="tiles">
      <div class="card tile" style="grid-column:1/-1"><h2>${icon('file')}Inventory report</h2>
        <p class="muted">Everything you own, with photos, serial numbers, prices, values and whether you have a receipt. For your insurer, a claim or a removal company.</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">
          <label class="f" style="flex:1;min-width:150px">Group by<select id="rGroup">${opt('category', 'Category', 'category')}${opt('location', 'Room / location', 'category')}</select></label>
          ${(state.snap.data.people || []).length ? `<label class="f" style="flex:1;min-width:150px">Owner<select id="rOwner">${opt('', 'Everyone', '')}${state.snap.data.people.map(p => opt(p, p, '')).join('')}</select></label>` : ''}
          <label class="f" style="flex:2;min-width:200px">Only this place<select id="rPlace">${opt('', 'Everywhere', '')}${locPaths().map(c => opt(c, locLabel(c), '')).join('')}</select></label>
          <button class="btn primary" data-action="report">${icon('download')}Save PDF…</button></div>
        <div style="display:flex;gap:22px;margin-top:12px;flex-wrap:wrap"><label class="switch" style="font-weight:500"><input type="checkbox" id="rPhotos" checked> A photo of each item</label>
          <label class="switch" style="font-weight:500"><input type="checkbox" id="rInactive"> Include sold, given away and lost items</label></div></div>
      <div class="card tile"><h2>${icon('fire')}Grab list</h2>
        <p class="muted">One page of the things to save first in a fire or flood, by room, with photos. ${grab ? `<b>${grab}</b> item${grab === 1 ? ' is' : 's are'} on it.` : 'Nothing is on it yet: tick <b>On the grab list</b> when editing an item.'}</p>
        <div class="acts">${grab ? `<button class="btn primary" data-action="grabPdf">${icon('download')}Save PDF…</button><button class="btn" data-action="gap" data-gap="grab">Show the items</button>` : ''}</div></div>
      <div class="card tile"><h2>${icon('qr')}QR labels for items</h2>
        <p class="muted">A4 sheets of 21 labels (Avery L7160). Scanning one in OpenSafe Capture opens that item. Tick items in <b>Items</b> and choose <b>QR labels…</b>, or use the item's <b>More</b> menu.</p>
        <div class="acts"><button class="btn" data-nav="items">Go to Items</button></div></div>
      <div class="card tile"><h2>${icon('pin')}Labels for boxes, shelves and rooms</h2>
        <p class="muted">Scanning one on the phone shows what's in that place, and lets you put items in it or check it.</p>
        <div class="acts"><button class="btn" data-action="placeLabelsMany">${icon('printer')}Print place labels…</button></div></div>
      <div class="card tile"><h2>${icon('clipboard')}Insurance claim pack</h2>
        <p class="muted">A PDF for your insurer with photos, serial numbers, receipts and values. Open an item and choose <b>More → Claim pack</b>, or tick several items in <b>Items</b>.</p>
        <div class="acts"><button class="btn" data-nav="items">Go to Items</button></div></div>
      <div class="card" id="spendCard" style="grid-column:1/-1"><h2>${icon('chart')}Spending by year</h2><div class="muted">Working it out…</div></div>
    </div>`;
  }

  // ---------- Import & backup ----------
  function viewData() {
    return `<div class="head"><h1>Import &amp; backup</h1></div>
    <div class="section-title">Bring items in</div>
    <div class="tiles">
      <div class="card tile"><h2>${icon('sheet')}From a spreadsheet</h2>
        <p class="muted">A list you keep in Excel, Google Sheets or Numbers. Save it as CSV first (Excel: <b>File → Save As → CSV UTF-8</b>). You choose which column is which before anything is added.</p>
        <div class="acts"><button class="btn primary" data-action="csvPick">${icon('upload')}Choose CSV file…</button></div></div>
      <div class="card tile"><h2>${icon('mail')}Emails from Gmail or Thunderbird</h2>
        <p class="muted">A mailbox file (<b>.mbox</b>). For Gmail, download one from <b>takeout.google.com</b> (choose only Mail; it can take a while to be ready), unzip it, and choose the .mbox file. You pick which emails to keep. From Outlook, drag emails onto the Emails page instead.</p>
        <div class="acts"><button class="btn" data-action="mboxImport" data-kind="data">${icon('download')}Choose a mailbox file…</button></div></div>
      <div class="card tile"><h2>${icon('phone')}From your phone</h2>
        <p class="muted">Items exported from OpenSafe Capture (an <b>.opensafe</b> file).</p>
        <div class="acts"><button class="btn primary" data-action="importPick">${icon('download')}Import from phone…</button><button class="btn" data-nav="phone">Phone app help</button></div></div>
    </div>
    <div class="section-title">Take a copy out</div>
    <div class="tiles">
      <div class="card tile"><h2>${icon('sheet')}Spreadsheet (CSV)</h2>
        <p class="muted">Every item and its details, for Excel or Google Sheets. It can be imported back into OpenSafe.</p>
        <div class="acts"><button class="btn" data-action="csv">${icon('download')}Export CSV…</button></div></div>
    </div>
    <div class="section-title">Backups</div>
    <div class="tiles">
      <div class="card tile"><h2>${icon('database')}Full backup</h2>
        <p class="muted">Everything, with photos and documents, copied to a folder: ideally a USB stick or your OneDrive. OpenSafe also keeps a copy of your list each day for 30 days in its data folder.</p>
        <div class="acts"><button class="btn primary" data-action="backup">Back up to a folder…</button><button class="btn" data-action="restore">Restore from a backup…</button></div>
        <p class="faint" style="margin:12px 0 0">Data folder: <span class="mono">${esc(state.snap.dataDir)}</span> <button class="btn small ghost" data-action="openData">Open</button></p></div>
      ${autoBackupCard()}
      ${syncCard()}
      ${watchCard()}
      <div class="card tile"><h2>${icon('database')}Space used</h2>
        <p class="muted">What takes up the most room: big scans, videos and photos, each with what it belongs to, so you can open it and decide. Files kept twice are found by <b>Paperwork → Folders → More → Find duplicates</b>.</p>
        <div class="acts"><button class="btn" data-action="storageDlg">${icon('chart')}What takes up space…</button></div></div>
    </div>
    <div class="section-title">For your family</div>
    <div class="tiles">${kinCard()}</div>`;
  }

  // ---------- Places ----------
  // ---------- Outlook-style folders: a tree on the left, what's inside on the right ----------
  /** Opened folders in the tree, kept on this PC. */
  function fOpen() { if (!state.fOpenSet) state.fOpenSet = new Set(lsGet('fOpen', [])); return state.fOpenSet; }
  function fSaveOpen() { lsSet('fOpen', [...fOpen()].slice(-400)); }
  /** Build a tree from "A / B / C" paths. */
  function pathTree(paths, keyOf) {
    const nodes = new Map(), roots = [];
    for (const p of [...new Set(paths)].sort((a, b) => a.localeCompare(b, 'en-GB'))) {
      const parts = p.split(' / ');
      parts.forEach((part, i) => {
        const path = parts.slice(0, i + 1).join(' / ');
        if (nodes.has(path)) return;
        const n = { path, k: keyOf(path), label: part, kids: [] };
        nodes.set(path, n);
        if (i === 0) roots.push(n); else nodes.get(parts.slice(0, i).join(' / ')).kids.push(n);
      });
    }
    return { roots, nodes };
  }
  /** Tree rows: an arrow to open and close, the name, how many things are in it. */
  /** Is folder k one of the folders that cur is inside? ('' is All places; 'd:' is the Documents root) */
  function fAncestor(k, cur) {
    if (!cur || cur === k) return false;
    if (k === '') return cur !== '\u0000none';
    if (/^[dac]:$/.test(k)) return cur.startsWith(k);
    return cur.startsWith(k + ' / ');
  }
  /** Open in the tree: opened by you, holding the folder you're in, or a top folder you haven't closed. */
  function fIsOpen(n, cur) { const o = fOpen(); return o.has(n.k) || fAncestor(n.k, cur) || ((!!n.root || n.k === cur) && !o.has('-' + n.k)); }
  function treeHtml(nodes, cur, act, depth = 0) {
    return nodes.map(n => {
      const has = n.kids && n.kids.length, isOpen = has && fIsOpen(n, cur);
      return `<div class="frow ${n.k === cur ? 'on' : ''} ${n.count ? '' : 'none'}" role="treeitem" aria-expanded="${has ? !!isOpen : ''}" aria-selected="${n.k === cur}" tabindex="0"
          data-action="${act}" data-k="${esc(n.k)}" ${n.drop ? `data-fdrop='${esc(JSON.stringify(n.drop))}'` : ''} style="padding-left:${6 + depth * 16}px">
        ${has ? `<span class="ftog" data-action="fTog" data-k="${esc(n.k)}" aria-label="${isOpen ? 'Close' : 'Open'} ${esc(n.label)}">${icon('chevron')}</span>` : '<span class="ftog none"></span>'}
        ${icon(n.icon || 'folder')}<span class="fn">${esc(n.label)}</span>${n.media ? `<span class="fmedia" title="Has photos or videos">${icon('video')}</span>` : ''}${n.count ? `<span class="fc">${n.count}</span>` : ''}</div>
        ${isOpen ? treeHtml(n.kids, cur, act, depth + 1) : ''}`;
    }).join('');
  }
  /** Folders inside the open one, as big tiles: click to go in, drop things on them to move them there. */
  function folderTiles(list, act) {
    if (!list.length) return '';
    return `<div class="ftiles">${list.map(n => `<button type="button" class="ftile" data-action="${act}" data-k="${esc(n.k)}" ${n.drop ? `data-fdrop='${esc(JSON.stringify(n.drop))}'` : ''} title="Open ${esc(n.label)}">
        <span class="fti">${icon(n.icon || 'folder')}</span><span class="ftn"><b>${esc(n.label)}</b><span class="meta">${n.sub || (n.count ? `${n.count} inside` : 'Empty')}</span></span></button>`).join('')}</div>`;
  }
  function crumbs(trail, act) {
    if (trail.length < 2) return '';
    return `<div class="fcrumbs" role="navigation" aria-label="Where you are">${trail.map(([k, l], i) => i === trail.length - 1 ? `<b aria-current="location">${esc(l)}</b>` : `<a href="#" data-action="${act}" data-k="${esc(k)}">${esc(l)}</a><span class="sep">›</span>`).join('')}</div>`;
  }

  // Things → Places
  function viewPlaces() {
    const by = state.snap.summary.byLocation || {};
    const live = state.snap.data.assets.filter(a => !INACTIVE.includes(a.status));
    const noLoc = live.filter(a => !a.location);
    const paths = locPaths();
    const NOLOC = '\u0000none';
    const { roots, nodes } = pathTree(paths, p => p);
    const dress = (n) => { const d = by[n.path] || {}; n.count = d.count || 0; n.value = d.value || 0; n.icon = n.path.includes(' / ') ? 'box' : 'pin'; n.drop = { loc: n.path }; n.media = !!(((state.snap.data.places || {})[n.path] || {}).files || []).length; n.sub = `${n.count} item${n.count === 1 ? '' : 's'}${n.value ? ' · ' + money0(n.value) : ''}`; n.kids.forEach(dress); };
    roots.forEach(dress);
    const cur = state.place === NOLOC ? NOLOC : nodes.has(state.place) ? state.place : '';
    state.place = cur;
    const node = nodes.get(cur);
    const top = { k: '', label: 'All places', icon: 'home', count: live.length, kids: roots, root: true };
    const tree = treeHtml([top], cur, 'placeSel') + (noLoc.length ? treeHtml([{ k: NOLOC, label: 'No location set', icon: 'search', count: noLoc.length, kids: [] }], cur, 'placeSel') : '');
    const kids = cur === NOLOC ? [] : cur ? node.kids : roots;
    const deep = !!state.pDeep;
    const here = (cur === NOLOC ? noLoc : cur ? live.filter(a => deep ? inLoc(a.location, cur) : a.location === cur) : []).sort((x, y) => (x.location || '').localeCompare(y.location || '') || x.name.localeCompare(y.name, 'en-GB'));
    const trail = [['', 'All places'], ...(cur === NOLOC ? [[NOLOC, 'No location set']] : cur ? cur.split(' / ').map((p, i, a) => [a.slice(0, i + 1).join(' / '), p]) : [])];
    const name = cur === NOLOC ? 'No location set' : cur ? cur.split(' / ').pop() : 'All places';
    const d = cur && cur !== NOLOC ? by[cur] || { count: 0, value: 0 } : { count: live.length, value: state.snap.summary.currentTotal };
    const inside = kids.length ? live.filter(a => cur ? inLoc(a.location, cur) && a.location !== cur : !!a.location).length : 0;
    return `<div class="head"><h1>Places</h1><span class="sub">${paths.length} place${paths.length === 1 ? '' : 's'}</span><span class="spacer"></span>
        ${dd('More', [{ label: 'Print place labels…', action: 'placeLabelsMany', icon: 'printer' }, { label: 'Find duplicates…', action: 'findDupes2', data: { scope: 'places' }, icon: 'duplicate' }])}
        <button class="btn primary" data-action="placeNew" data-place="${esc(cur === NOLOC ? '' : cur)}">${icon('plus')}New place${cur && cur !== NOLOC ? ' here' : ''}…</button></div>
      <div class="fbrowser">
        <div class="card ftree" role="tree" aria-label="Places">${tree}</div>
        <div class="fmain">
          <div class="card fhead">
            ${crumbs(trail, 'placeSel')}
            <div class="fhrow">
              ${cur ? `<button class="btn icon" data-action="placeSel" data-k="${esc(cur === NOLOC || !cur.includes(' / ') ? '' : cur.split(' / ').slice(0, -1).join(' / '))}" title="Up one level" aria-label="Up one level">${icon('back')}</button>` : ''}
              <div style="flex:1;min-width:0"><h2 class="fname">${icon(cur === NOLOC ? 'search' : cur ? (cur.includes(' / ') ? 'box' : 'pin') : 'home')}${esc(name)}</h2>
                <div class="muted">${d.count} item${d.count === 1 ? '' : 's'}${cur && cur !== NOLOC ? ', including anything inside it' : ''} · worth ${money0(d.value)}</div></div>
              ${cur && cur !== NOLOC ? `<button class="btn" data-action="filterLoc" data-loc="${esc(cur)}">${icon('box')}Show in Items</button>
                <button class="btn" data-action="placeRename" data-place="${esc(cur)}">${icon('edit')}Rename…</button>
                <button class="btn" data-action="placeLabelOne" data-place="${esc(cur)}">${icon('qr')}Label</button>` : ''}
            </div></div>
          ${kids.length ? `<div class="fsec">${kids.length} place${kids.length === 1 ? '' : 's'} in here</div>${folderTiles(kids, 'placeSel')}` : ''}
          ${cur ? `<div class="fsec">${cur === NOLOC ? 'Items with no location' : deep ? 'Everything in here, including inside the places above' : 'Items kept right here'}
              ${cur !== NOLOC && inside ? `<span class="spacer"></span><label class="switch small"><input type="checkbox" data-action="pDeep" ${deep ? 'checked' : ''}> Include what's inside the places above (${inside})</label>` : ''}</div>
            ${here.length ? `<div class="card" style="padding:0"><table class="list"><thead><tr><th style="width:52px"></th><th>Item</th><th>Category</th>${deep || cur === NOLOC ? '<th>Where</th>' : ''}<th class="r">Value</th></tr></thead><tbody>
              ${here.slice(0, 500).map(a => `<tr data-open="${a.id}" draggable="true" title="Drag onto a place to move it"><td>${thumb(a)}</td><td><b>${esc(a.name)}</b>${a.status !== 'Owned' ? ` <span class="pill">${esc(a.status)}</span>` : ''}${a.brand ? `<div class="meta">${esc([a.brand, a.model].filter(Boolean).join(' '))}</div>` : ''}</td>
                <td class="meta">${esc(a.category || '')}</td>${deep || cur === NOLOC ? `<td class="meta">${esc(cur === NOLOC ? '' : a.location === cur ? 'Here' : a.location.slice(cur.length + 3))}</td>` : ''}<td class="r">${money0(value(a))}</td></tr>`).join('')}</tbody></table></div>`
              : `<div class="card empty fempty">${kids.length ? 'Nothing is kept right here: open a place above.' : 'Nothing here yet. Drag items onto this place in the list on the left, or give an item this location.'}</div>`}
            ${cur !== NOLOC ? placeCard(cur) : ''}`
          : `<p class="faint small">Click a place to go into it. Drag items onto a place, here or on the left, to move them. Use <b>New place</b> to add rooms, cupboards, shelves and boxes.</p>`}
        </div>
      </div>`;
  }
  function placeNewForm(parent) {
    openModal(`<form class="dialog narrow" id="pnForm"><div class="dh"><h2>${parent ? `New place in ${esc(parent.split(' / ').pop())}` : 'New place'}</h2></div><div class="db">
      <label class="f s3">Name<input name="name" maxlength="120" required placeholder="${parent ? 'e.g. Top shelf, Blue box' : 'e.g. Home, Garage, Storage unit'}"></label>
      ${parent ? `<p class="s3 muted small" style="margin:0">It goes inside <b>${esc(parent)}</b>.</p>` : ''}</div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('plus')}Make it</button></div></form>`);
    $('#pnForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const nm = ev.target.name.value.split('/').map(x => x.trim()).filter(Boolean).join(' / ');
      if (!nm) return;
      const loc = parent ? parent + ' / ' + nm : nm, locs = state.snap.data.locations;
      if (!locs.includes(loc)) await run(() => keep.setLists(state.snap.data.categories, [...locs, loc]));
      closeModal(); if (parent) fOpen().add(parent), fSaveOpen(); state.place = loc; await refresh(); toast(`✓ ${nm} made`, 2500);
    };
  }
  function placeRenameForm(p) {
    const parts = p.split(' / ');
    openModal(`<form class="dialog narrow" id="prForm"><div class="dh"><h2>Rename ${esc(parts[parts.length - 1])}</h2></div><div class="db">
      <label class="f s3">New name<input name="name" maxlength="120" required value="${esc(parts[parts.length - 1])}"></label>
      <p class="s3 muted small" style="margin:0">Everything in it, the places inside it, and its photos and videos go with it.</p></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Rename</button></div></form>`);
    $('#prForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const nm = ev.target.name.value.replace(/\//g, '-').trim(); if (!nm) return;
      const to = [...parts.slice(0, -1), nm].join(' / ');
      const n = await run(() => keep.placeRename(p, to));
      if (n === undefined) return;
      closeModal(); state.place = to; await refresh(); toast(`✓ Renamed${n ? `, ${n} item${n === 1 ? '' : 's'} updated` : ''}`, 3000);
    };
  }

  // Paperwork → Folders: Documents, cases and Data as folders
  function viewFolders() {
    const docs = libEntries('document'), data = libEntries('data');
    const extra = state.snap.data.libFolderList || [];
    const cases = state.snap.data.libCases || [];
    const KIND = { d: 'document', a: 'data' };
    const mk = (pre, kind, list) => {
      const t = pathTree([...list.map(e => e.folder).filter(Boolean), ...extra.filter(f => f.kind === kind).map(f => f.path)], p => pre + ':' + p);
      const dress = (n) => { n.count = list.filter(e => e.folder === n.path || (e.folder || '').startsWith(n.path + ' / ')).length; n.drop = { kind, folder: n.path }; n.kind = kind; n.kids.forEach(dress); };
      t.roots.forEach(dress); return t;
    };
    const D = mk('d', 'document', docs), A = mk('a', 'data', data);
    const caseNodes = cases.map(c => ({ k: 'c:' + c.name, label: c.name, icon: 'letter', count: c.count, kids: [], drop: { kind: 'document', caseName: c.name }, sub: `${c.count} letter${c.count === 1 ? '' : 's'}${c.last ? ' · last ' + ukDate(c.last) : ''}` }));
    const roots = [
      { k: 'd:', label: 'Documents', icon: 'letter', count: docs.length, kids: D.roots, drop: { kind: 'document', folder: '' }, root: true },
      ...(cases.length ? [{ k: 'c:', label: 'Cases', icon: 'users', count: cases.length, kids: caseNodes, root: true }] : []),
      { k: 'a:', label: 'Emails', icon: 'at', count: data.length, kids: A.roots, drop: { kind: 'data', folder: '' }, root: true }];
    let cur = state.fKey || 'd:';
    const pre = cur.slice(0, 1), path = cur.slice(2);
    const ok = (pre === 'd' && (!path || D.nodes.has(path))) || (pre === 'a' && (!path || A.nodes.has(path))) || (pre === 'c' && (!path || cases.some(c => c.name === path)));
    if (!ok) cur = 'd:';
    state.fKey = cur;
    const P = cur.slice(0, 1), F = cur.slice(2), root = roots.find(r => r.k === P + ':');
    const node = P === 'd' ? D.nodes.get(F) : P === 'a' ? A.nodes.get(F) : null;
    const kids = P === 'c' ? (F ? [] : caseNodes) : F ? node.kids : root.kids;
    const kind = KIND[P];
    const list = P === 'c' ? (F ? docs.filter(e => e.caseName === F).sort((x, y) => (onDate(x) + x.createdAt).localeCompare(onDate(y) + y.createdAt)) : [])
      : (P === 'd' ? docs : data).filter(e => (e.folder || '') === F).sort((x, y) => (onDate(y) + y.createdAt).localeCompare(onDate(x) + x.createdAt));
    const trail = [[P + ':', root.label], ...(F ? (P === 'c' ? [[cur, F]] : F.split(' / ').map((p, i, a) => [P + ':' + a.slice(0, i + 1).join(' / '), p])) : [])];
    const name = F ? F.split(' / ').pop() : root.label;
    const vaultLocked = state.snap.security.vault.exists && !state.snap.security.vault.unlocked;
    const upKey = F ? P + ':' + (P === 'c' || !F.includes(' / ') ? '' : F.split(' / ').slice(0, -1).join(' / ')) : '';
    return `<div class="head"><h1>Folders</h1><span class="sub">${docs.length} document${docs.length === 1 ? '' : 's'} · ${data.length} in Emails</span><span class="spacer"></span>
        <button class="btn askbtn" data-action="libAsk" title="Ask anything about your papers, items and projects">${icon('users')}Ask the secretary…</button>
        ${dd('More', [{ label: 'Sort into folders…', action: 'sortDlg', icon: 'folder' }, { label: 'Find duplicates…', action: 'findDupes2', data: { scope: 'paper' }, icon: 'duplicate' }, kind && '-', kind && { label: 'Add a folder from the PC…', action: 'libAddFolder', data: { kind }, icon: 'folder' }])}
        ${kind ? `<button class="btn primary" data-action="fNew" data-k="${esc(cur)}">${icon('plus')}New folder${F ? ' here' : ''}…</button>` : ''}</div>
      <div class="fbrowser">
        <div class="card ftree" role="tree" aria-label="Folders">${treeHtml(roots, cur, 'fSel')}</div>
        <div class="fmain">
          <div class="card fhead">${crumbs(trail, 'fSel')}
            <div class="fhrow">
              ${F ? `<button class="btn icon" data-action="fSel" data-k="${esc(upKey)}" title="Up one level" aria-label="Up one level">${icon('back')}</button>` : ''}
              <div style="flex:1;min-width:0"><h2 class="fname">${icon(P === 'c' ? 'letter' : P === 'd' && !F ? 'letter' : 'folder')}${esc(name)}</h2>
                <div class="muted">${P === 'c' && !F ? `${cases.length} case${cases.length === 1 ? '' : 's'}: letters about one matter, kept together` : `${list.length} here${kids.length ? ` · ${kids.length} folder${kids.length === 1 ? '' : 's'}` : ''}`}</div></div>
              ${P === 'c' && F ? `<button class="btn" data-action="libCaseOpen" data-case="${esc(F)}">${icon('calendar')}Timeline</button>` : ''}
              ${(P === 'd' || P === 'a') && F ? `<button class="btn" data-action="fRename" data-k="${esc(cur)}">${icon('edit')}Rename…</button>${!list.length && !kids.length ? `<button class="btn danger" data-action="fRemove" data-k="${esc(cur)}">${icon('trash')}Remove</button>` : ''}` : ''}
              ${kind && !F ? `<button class="btn" data-nav="${P === 'd' ? 'docs' : 'files'}">${icon('search')}Search and filter</button>` : ''}
            </div></div>
          ${kids.length ? `<div class="fsec">${P === 'c' && !F ? 'Cases' : 'Folders'}</div>${folderTiles(kids, 'fSel')}` : ''}
          ${P === 'c' && !F ? '' : `<div class="fsec">${P === 'c' ? 'Letters in this case, oldest first' : F ? 'In this folder' : `Not in a folder`}</div>
            ${list.length ? `<div class="card" style="padding:0"><table class="list libtable"><thead><tr><th style="width:64px"></th><th>Title</th><th>From / to</th><th>Date</th><th class="r">Files</th></tr></thead><tbody>
              ${list.slice(0, 500).map(e => `<tr data-action="libOpen" data-lib="${esc(e.id)}" draggable="true" title="Drag onto a folder to move it"><td>${libThumb(e)}</td>
                <td><b>${esc(e.title)}</b> ${e.inVault ? `<span class="pill vault">${icon('lock')}Vault</span>` : ''}${replyPill(e)}${e.kind === 'document' && e.docType ? `<div class="meta">${esc(e.docType)}${e.ref ? ' · Ref ' + esc(e.ref) : ''}</div>` : ''}</td>
                <td class="meta">${e.sent ? '<span class="faint">To</span> ' : ''}${esc(e.from || '')}</td>
                <td class="meta nowrap">${dateHtml(e)}</td>
                <td class="r meta nowrap">${e.files.length}${e.files.length ? ` <span class="dragout" draggable="true" data-dragout="${esc(e.id)}" title="Drag to your desktop or an email to copy">${icon('download')}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`
              : `<div class="card empty fempty">${kids.length ? 'Nothing loose here: open a folder above.' : 'Empty. Drag documents or files onto this folder (here or on the left) to move them in.'}</div>`}`}
          ${vaultLocked ? `<p class="faint small">${icon('lock')}Anything in the vault is hidden. <a href="#" data-nav="vault">Unlock the vault</a> to see it.</p>` : ''}
        </div>
      </div>`;
  }
  function fNewForm(key) {
    const P = key.slice(0, 1), F = key.slice(2), kind = P === 'a' ? 'data' : 'document';
    openModal(`<form class="dialog narrow" id="fnForm"><div class="dh"><h2>New folder${F ? ` in ${esc(F.split(' / ').pop())}` : ` in ${P === 'a' ? 'Emails' : 'Documents'}`}</h2></div><div class="db">
      <label class="f s3">Name<input name="name" maxlength="80" required placeholder="e.g. Tax, Car, Pension"></label></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">${icon('plus')}Make it</button></div></form>`);
    $('#fnForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const nm = ev.target.name.value.replace(/\//g, '-').trim(); if (!nm) return;
      const p = await run(() => keep.libFolderAdd(kind, F ? F + ' / ' + nm : nm));
      if (p === undefined) return;
      closeModal(); if (F) { fOpen().add(key); fSaveOpen(); } state.fKey = P + ':' + p; await refresh(); toast(`✓ Folder ${nm} made`, 2500);
    };
  }
  function fRenameForm(key) {
    const P = key.slice(0, 1), F = key.slice(2), kind = P === 'a' ? 'data' : 'document', parts = F.split(' / ');
    openModal(`<form class="dialog narrow" id="frForm"><div class="dh"><h2>Rename ${esc(parts[parts.length - 1])}</h2></div><div class="db">
      <label class="f s3">New name<input name="name" maxlength="80" required value="${esc(parts[parts.length - 1])}"></label>
      <p class="s3 muted small" style="margin:0">Everything in it, and the folders inside it, go with it.</p></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Rename</button></div></form>`);
    $('#frForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const nm = ev.target.name.value.replace(/\//g, '-').trim(); if (!nm) return;
      const to = [...parts.slice(0, -1), nm].join(' / ');
      const n = await run(() => keep.libFolderRename(kind, F, to));
      if (n === undefined) return;
      closeModal(); state.fKey = P + ':' + to; await refresh(); toast('✓ Renamed', 2500);
    };
  }
  function linkedDocsCard(a) {
    const docs = (state.snap.data.library || []).filter(e => e.assetIds.includes(a.id));
    return `<div class="card"><div class="dsec-h" style="display:flex;align-items:center">Linked documents and files<span class="spacer"></span><button class="btn small ghost" data-action="ctxLinkDoc" data-id="${esc(a.id)}" title="Link a document or file">${icon('plus')}</button></div>
      ${docs.length ? `<div class="rows">${docs.map(e => `<div class="rowi" data-action="libOpen" data-lib="${esc(e.id)}">${icon(e.kind === 'document' ? 'letter' : 'folder')}<span style="flex:1;min-width:0"><b class="ell" style="display:block">${esc(e.title)}</b><span class="meta">${esc(e.kind === 'document' ? e.docType : 'Emails' + (e.folder ? ' › ' + e.folder : ''))}</span></span><button class="btn small ghost" data-action="libUnlink" data-lib="${esc(e.id)}" data-asset="${esc(a.id)}" title="Unlink (the document isn't deleted)">${icon('plus', 'xrot')}</button></div>`).join('')}</div>`
        : `<p class="muted small" style="margin:6px 0 0">Link letters, manuals or emails from Documents and Emails, so they show here.</p>`}</div>`;
  }
  function linkDocToItem(assetId) {
    const rows = (state.snap.data.library || []).filter(e => !e.assetIds.includes(assetId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(e => ({ id: e.id, title: e.title, sub: [e.kind === 'document' ? e.docType : 'Emails' + (e.folder ? ' › ' + e.folder : ''), e.from].filter(Boolean).join(' · '), thumb: `<span class="pkic">${icon(e.kind === 'document' ? 'letter' : 'folder')}</span>` }));
    pickerModal('Link a document or file', rows, async (id) => { const n = await run(() => keep.libLink([id], assetId, true)); if (n !== undefined) { toast('✓ Linked', 2500); await refresh(); } }, { hint: 'Choose from Documents and Emails. It stays where it is and also shows on this item’s page.', empty: 'Nothing in Documents or Emails yet.' });
  }
  function newPlaceForm(onDone) {
    openModal(`<form class="dialog narrow" id="npForm"><div class="dh"><h2>New place</h2></div><div class="db">
      <label class="f s3">Place<input name="place" list="npLocs" maxlength="200" required placeholder="e.g. Home / Garage / Shelf 2"><datalist id="npLocs">${locPaths().map(p => `<option value="${esc(p)} / ">`).join('')}</datalist></label>
      <p class="s3 muted small" style="margin:0">Use <b>/</b> for places inside places. It's added to your list of locations.</p></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Move here</button></div></form>`);
    $('#npForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const loc = ev.target.place.value.split('/').map(x => x.trim()).filter(Boolean).join(' / ');
      if (!loc) return;
      const locs = state.snap.data.locations;
      if (!locs.includes(loc)) await run(() => keep.setLists(state.snap.data.categories, [...locs, loc]));
      closeModal(); await onDone(loc);
    };
  }
  function placeLabelsForm(pre) {
    openModal(`<form class="dialog narrow" id="plForm"><div class="dh"><h2>Labels for places</h2></div>
      <div class="db"><p class="s3 muted" style="margin:0">Tick the boxes, shelves and rooms to print a QR label for. Same A4 sheets as item labels (Avery L7160).</p>
        <div class="s3 partlist" style="max-height:300px">${locPaths().map(p => `<label class="partrow"><input type="checkbox" class="plab" value="${esc(p)}" ${pre && pre.includes(p) ? 'checked' : ''}> <span>${esc(locLabel(p))}</span></label>`).join('')}</div>
        <label class="f">Labels for each place<select id="plCopies">${[1, 2, 3, 4].map(n => opt(String(n), String(n), '1')).join('')}</select></label>
        <label class="f">Labels already used on the sheet<input id="plSkip" type="number" min="0" max="20" value="0"></label></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="button" data-action="placeLabels">Save labels PDF…</button></div></form>`);
  }

  function viewSettings() {
    const d = state.snap.data;
    return settingsTabs(`<div class="head"><h1>Settings</h1></div>
    <div class="section-title">Security</div>
    <div class="grid g2">${securityCard()}
      <div class="card"><h2>${icon('bell')}Reminders</h2>
        <label class="f" style="max-width:260px">Remind me this many days ahead<input type="number" id="remDays" min="1" max="365" value="${d.settings.reminderDays}"></label>
        <p class="faint small" style="margin:4px 0 0">Saved as soon as you change it.</p>
        <div id="bgCard" style="border-top:1px solid var(--line2);padding-top:14px;margin-top:6px"><b>Reminders when OpenSafe is closed</b>
          <p class="muted" style="margin:6px 0 10px">OpenSafe starts quietly with Windows and waits by the clock. Once a day (8am to 9pm) it shows a notification if anything is due in the next 7 days. Closing the window still locks OpenSafe.</p>
          ${state.snap.security.encrypted ? '<p class="note" style="margin:0 0 10px">With password protection on, the notification only says how many things are due, and only the due dates (no item names) are kept in OpenSafe\'s settings file.</p>' : ''}
          <label class="switch" style="font-weight:500"><input type="checkbox" id="bgOn" ${state.bg && state.bg.enabled ? 'checked' : ''}> Keep reminders running</label></div>
        <div style="border-top:1px solid var(--line2);padding-top:14px;margin-top:14px"><b>Monday summary</b>
          <p class="muted" style="margin:6px 0 10px">On Monday morning, one notification about the week ahead: what's due, what's overdue, and letters still waiting for a reply and for how long. It comes when OpenSafe is open or running in the background on a Monday.</p>
          <label class="switch" style="font-weight:500"><input type="checkbox" id="weeklyOn" ${!state.bg || state.bg.weekly !== false ? 'checked' : ''}> Monday summary</label>
          <button class="btn small" data-action="summaryShow" style="margin-left:10px">Show it now</button></div></div>
    </div>
    <div class="section-title">Your lists</div>
    <div class="grid g2">
      <div class="card"><h2>Categories</h2><p class="muted">One per line. Existing items keep their category.</p>
        <textarea id="catsTa" rows="10">${esc(d.categories.join('\n'))}</textarea></div>
      <div class="card"><h2>Locations</h2><p class="muted">One per line. Use <b>/</b> for places inside places, e.g. <i>Home / Garage / Shelf 2</i>.</p>
        <textarea id="locsTa" rows="10">${esc(d.locations.join('\n'))}</textarea>
        <p style="margin-bottom:0"><button class="btn primary" data-action="saveLists">Save categories and locations</button></p></div>
      <div class="card" style="grid-column:1/-1"><h2>${icon('chart')}Value drop per year</h2><p class="muted">Optional. For items with no "value now", OpenSafe estimates it from the price paid and the date bought, losing this percentage each year. Used on the dashboard and item pages, not in claim packs or reports.</p>
        <div class="deplist" style="grid-template-columns:repeat(3,1fr)">${[...new Set([...d.categories, ...d.assets.map(x => x.category).filter(Boolean)])].map(c => `<label class="deprow"><span>${esc(c)}</span><input data-dep="${esc(c)}" inputmode="decimal" value="${esc((d.settings.depreciation || {})[c] ?? '')}" placeholder="—"><span class="faint">%</span></label>`).join('')}</div>
        <p style="margin-bottom:0"><button class="btn primary" data-action="saveDep">Save</button></p></div>
    </div>
    <div class="section-title">This app</div>
    <div class="grid g2">
      <div class="card"><h2>${icon('sun')}Appearance</h2>
        <p class="muted">Light or dark colours. "Match Windows" follows your Windows setting.</p>
        <span class="seg">${['system', 'light', 'dark'].map(t => `<button data-action="theme" data-theme="${t}" class="${(state.snap.theme || 'system') === t ? 'on' : ''}">${{ system: 'Match Windows', light: 'Light', dark: 'Dark' }[t]}</button>`).join('')}</span>
        <div style="border-top:1px solid var(--line2);padding-top:12px;margin-top:14px"><b>Colour</b><p class="muted" style="margin:6px 0 8px">Colourful gives each section and page its own colour, in the sidebar, the page headings and the cards. Calm is plainer.</p>
        <span class="seg">${[['colourful', 'Colourful'], ['calm', 'Calm']].map(([k, l]) => `<button data-action="colour" data-v="${k}" class="${lsGet('colour', 'colourful') === k ? 'on' : ''}">${l}</button>`).join('')}</span></div></div>
      <div class="card"><h2>${icon('search')}Text size and movement</h2>
        <p class="muted">Make everything bigger or smaller. Ctrl and + or − does the same, and Ctrl and 0 goes back to normal.</p>
        <span class="seg">${[[0.9, 'Small'], [1, 'Normal'], [1.15, 'Large'], [1.3, 'Extra large']].map(([f, l]) => `<button data-action="zoom" data-f="${f}" class="${Math.abs((state.snap.zoom || 1) - f) < 0.03 ? 'on' : ''}">${l}</button>`).join('')}</span>
        <div style="border-top:1px solid var(--line2);padding-top:12px;margin-top:14px"><b>Animations</b><p class="muted" style="margin:6px 0 8px">Pages, menus and lists move in gently. Turn them off for a calmer screen; "Match Windows" follows Windows' own "Animation effects" setting.</p>
        <span class="seg">${[['system', 'Match Windows'], ['on', 'On'], ['off', 'Off']].map(([k, l]) => `<button data-action="motion" data-m="${k}" class="${(lsGet('motion', 'system')) === k ? 'on' : ''}">${l}</button>`).join('')}</span></div>
        <div style="border-top:1px solid var(--line2);padding-top:12px;margin-top:14px"><label class="switch" style="font-weight:500"><input type="checkbox" id="simpleOn" ${lsGet('simple', false) ? 'checked' : ''}> Simple mode: hide the advanced options</label><p class="muted small" style="margin:4px 0 0">Tucks away Plan and Net worth in Bills &amp; budget, splitting payments, carry-over, Two PCs and Watch a folder. Nothing is deleted; turn it off to see them again.</p></div>
        <div style="border-top:1px solid var(--line2);padding-top:12px;margin-top:14px"><label class="switch" style="font-weight:500"><input type="checkbox" id="resumeOn" ${lsGet('resume', true) ? 'checked' : ''}> When OpenSafe opens, go back to the page I was on</label></div></div>
      ${sidebarCard()}
      <div class="card"><h2>${icon('download')}Updates</h2>
        <p style="margin-top:0">You're running version <b>${esc(state.snap.version)}</b>.</p>
        <p class="muted" id="updMsg">${esc(updText())}</p>
        <p>${state.upd && state.upd.canUpdate ? '<button class="btn" data-action="updCheck">Check now</button> ' : ''}${state.upd && state.upd.state === 'ready' ? '<button class="btn primary" data-action="updInstall">Restart and update</button>' : ''}</p>
        <p class="faint" style="margin-bottom:0">OpenSafe checks for new versions when it starts and every 4 hours. Your items, photos and settings are kept when it updates.</p></div>
    </div>
    <div class="section-title">Secretary</div>
    <div><div class="card" id="aiCard"><h2>${icon('users')}Secretary (AI on this PC)</h2><div id="aiBody"><p class="muted shimmer">Checking…</p></div></div></div>
`);
  }
  /** Settings in three tabs (every part stays on the page, only the open tab shows). */
  function settingsTabs(html) {
    const parts = html.split('<div class="section-title">');
    const names = { 'Security': ['sec', 'Security & reminders', 'lock', 1], 'Your lists': ['lists', 'Your lists', 'tag', 2], 'This app': ['app', 'Look & layout', 'sun', 3], 'Secretary': ['ai', 'Secretary', 'users', 5] };
    const tabs = parts.slice(1).map(p => { const t = p.slice(0, p.indexOf('</div>')); return [names[t] || [t.toLowerCase(), t, 'gear', 4], p.slice(p.indexOf('</div>') + 6)]; });
    const cur = tabs.some(x => x[0][0] === state.stab) ? state.stab : tabs[0][0][0];
    return `<div class="hubbar settingsbar"><div class="hubname">${icon('gear')}Settings</div><div class="tabs hubtabs">${tabs.map(([[k, l, ic, c]]) => `<button type="button" data-action="sTab" data-t="${k}" style="--tab:var(--c${c});--tab-soft:var(--c${c}s)" class="${k === cur ? 'on' : ''}">${icon(ic)}${esc(l)}</button>`).join('')}</div></div>` + parts[0] + tabs.map(([[k], body]) => `<section class="stab" data-stab="${k}" ${k === cur ? '' : 'hidden'}>${body}</section>`).join('');
  }

  function updText() {
    const u = state.upd;
    if (!u) return 'Checking update status…';
    if (u.state === 'idle') return 'Will check for updates shortly.';
    return u.message;
  }
  function renderUpdate() {
    const u = state.upd, bar = $('#updBar');
    const show = u && u.state === 'ready' && !state.updHidden;
    bar.classList.toggle('hidden', !show);
    if (show) bar.innerHTML = `<span style="flex:1">⬆ OpenSafe ${esc(u.version)} is ready to install.</span><button class="btn small" data-action="updInstall">Restart now</button><button class="btn small ghost" data-action="updLater">Later</button>`;
    const m = $('#updMsg'); if (m) m.textContent = updText();
  }

  // ---------- modals ----------
  function wireVaultForm() {
    const f = $('#vaultForm');
    if (!f) return;
    f.pin.focus();
    f.onsubmit = async (e) => {
      e.preventDefault();
      busy(f, true, 'Unlocking…');
      try { await keep.vaultUnlock(f.pin.value); await refresh(); }
      catch (ex) { $('#vaultErr').textContent = ex.message; busy(f, false); f.pin.select(); }
    };
  }

  function openModal(html) {
    const m = $('#modal');
    if (m.classList.contains('hidden')) state.modalFrom = document.activeElement;
    m.innerHTML = html; m.classList.remove('hidden');
    const h = $('h2', m);
    if (h) { h.id = h.id || 'dlgTitle'; m.setAttribute('aria-labelledby', h.id); } else m.removeAttribute('aria-labelledby');
    a11y(m);
    const first = $('input:not([type=hidden]),select,textarea', m) || $('.df .btn.primary, .df button, button', m); first && first.focus();
  }
  function closeModal() {
    const m = $('#modal'); m.classList.add('hidden'); m.innerHTML = '';
    const back = state.modalFrom; state.modalFrom = null;
    if (back && back.isConnected && back.focus) back.focus();
  }
  // Tab stays inside an open form or message
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const m = $('#modal'); if (m.classList.contains('hidden')) return;
    const f = $$('button:not(:disabled), input:not(:disabled):not([type=hidden]), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex="0"]', m).filter(x => x.offsetParent !== null);
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && (i === f.length - 1 || i < 0)) { e.preventDefault(); f[0].focus(); }
  });

  const DETAIL_UI = {
    vehicle: [['reg', 'Registration'], ['vin', 'VIN / frame number'], ['engineNo', 'Engine number'], ['mileage', 'Mileage'], ['fuel', 'Fuel'], ['colour', 'Colour'], ['motDue', 'MOT due', 'date'], ['taxDue', 'Road tax due', 'date'], ['serviceDue', 'Next service due', 'date']],
    boat: [['boatName', 'Boat name'], ['hin', 'Hull ID (HIN / CIN)'], ['sso', 'Registration (SSR / Part 1)'], ['mmsi', 'MMSI'], ['callSign', 'Call sign'], ['lengthM', 'Length (m)'], ['engine', 'Engine'], ['engineHours', 'Engine hours'], ['mooring', 'Mooring / marina'], ['serviceDue', 'Next service due', 'date']],
    pet: [['species', 'Animal (dog, cat…)'], ['breed', 'Breed'], ['born', 'Born', 'date'], ['microchip', 'Microchip number'], ['vet', 'Vet'], ['vetPhone', 'Vet\'s phone'], ['food', 'Food and how much']],
    meter: [['meterType', 'Gas, electricity or water'], ['supplier', 'Supplier'], ['meterNo', 'Meter number (MPAN / MPRN)'], ['unit', 'Unit (kWh, m³…)'], ['account', 'Account number']]
  };
  // ready-made jobs that come round again, by kind of item
  const JOB_PRESETS = {
    vehicle: [['Service', 12, 'month', 10000], ['Check tyre pressures', 1, 'month', null], ['Check oil and coolant', 1, 'month', null], ['Chain clean and lube (motorbike)', null, 'month', 500]],
    boat: [['Engine service', 12, 'month', null], ['Antifouling', 12, 'month', null], ['Service lifejackets', 12, 'month', null], ['Gas check', 12, 'month', null]],
    pet: [['Booster vaccination', 12, 'month', null], ['Flea treatment', 1, 'month', null], ['Worming', 3, 'month', null], ['Vet check-up', 12, 'month', null]],
    meter: [['Read the meter', 1, 'month', null]],
    '': [['Service', 12, 'month', null], ['Clean or descale', 3, 'month', null], ['Test it', 1, 'month', null]]
  };
  const guessKind = (cat) => /vehicle|car|van|motorbike|motorcycle|bike/i.test(cat || '') && !/gear|clothing/i.test(cat || '') ? 'vehicle' : (/marine|boat|yacht/i.test(cat || '') ? 'boat' : /\bpets?\b|\bdogs?\b|\bcats?\b/i.test(cat || '') ? 'pet' : /\bmeters?\b/i.test(cat || '') ? 'meter' : '');

  function itemForm(a) {
    const d = state.snap.data, L = state.snap.lists;
    a = a || { status: 'Owned', tags: [], details: { kind: '' } };
    const det = a.details || { kind: '' };
    const inp = (name, label, extra = '', cls = '') => `<label class="f ${cls}">${label}<input name="${name}" value="${esc(a[name] ?? '')}" ${extra}></label>`;
    const detInp = ([k, label, type]) => `<label class="f">${label}<input name="det_${k}" value="${esc(det[k] || '')}" ${type === 'date' ? 'type="date"' : ''}></label>`;
    const policies = d.policies || [];
    openModal(`<form class="dialog" id="itemForm" novalidate>
      <div class="dh"><h2>${a.id ? 'Edit item' : 'Add item'}</h2></div>
      <div class="db">
        ${inp('name', 'Name *', 'required maxlength="200" placeholder="e.g. Makita cordless drill"', 's2')}
        <label class="f">Status<select name="status" id="fStatus">${L.statuses.map(s => opt(s, s, a.status)).join('')}</select></label>
        <label class="f">Category<input name="category" id="fCat" list="dlCats" value="${esc(a.category || '')}"></label>
        <label class="f">Location<input name="location" list="dlLocs" value="${esc(a.location || '')}" placeholder="e.g. Home / Garage / Shelf 2"></label>
        <label class="f">Condition<select name="condition">${opt('', '—', a.condition || '')}${L.conditions.map(s => opt(s, s, a.condition)).join('')}</select></label>
        ${inp('brand', 'Brand')}${inp('model', 'Model')}${inp('serial', 'Serial number')}
        <label class="f">Owner (who it belongs to)<input name="owner" list="dlPeople" value="${esc(a.owner || '')}" placeholder="Leave blank if it's yours"></label>
        <datalist id="dlPeople">${(state.snap.data.people || []).map(p => `<option value="${esc(p)}">`).join('')}</datalist>
        <div id="borrowBox" class="s3 subgrid ${a.status === 'Borrowed' ? '' : 'hidden'}"><h3>Borrowed from someone else</h3>
          ${inp('borrowedFrom', 'Belongs to')}${inp('borrowedContact', 'Their phone or email')}${inp('returnBy', 'Give back by (reminder)', 'type="date"')}</div>
        <div id="lendBox" class="s3 subgrid ${a.status === 'Lent out' ? '' : 'hidden'}"><h3>Lent out</h3>
          ${inp('lentTo', 'Lent to')}${inp('lentContact', 'Phone or email')}${inp('lentDate', 'Lent on', 'type="date"')}${inp('dueBack', 'Due back (reminder)', 'type="date"')}</div>
        <div id="soldBox" class="s3 subgrid ${a.status === 'Sold' ? '' : 'hidden'}"><h3>Sold</h3>
          ${inp('soldDate', 'Sold on', 'type="date"')}${inp('soldPrice', 'Sold for (£)', 'inputmode="decimal"')}${inp('soldTo', 'Sold to / where')}</div>
        <h3>Purchase and value</h3>
        ${inp('purchaseDate', 'Bought on', 'type="date"')}${inp('purchasePrice', 'Price paid (£)', 'inputmode="decimal"')}${inp('supplier', 'Bought from')}
        <div class="s3 fxrow"><label class="f">Bought abroad? Paid in<select name="foreignCurrency" id="fxCur">${opt('', 'Pounds (£)', a.foreignCurrency || '')}${FX_CURRENCIES.map(([c, n]) => opt(c, `${c} · ${n}`, a.foreignCurrency || '')).join('')}</select></label>
          <label class="f">Price in that currency<input name="foreignPrice" id="fxAmt" inputmode="decimal" value="${esc(a.foreignPrice ?? '')}"></label>
          <button type="button" class="btn" id="fxBtn" style="align-self:end">Work out £</button>
          <input type="hidden" name="fxRate" id="fxRate" value="${esc(a.fxRate ?? '')}"><input type="hidden" name="fxDate" id="fxDate" value="${esc(a.fxDate || '')}">
          <div class="faint" id="fxInfo" style="grid-column:1/-1">${a.foreignCurrency && a.fxRate ? fxText(a) : 'Uses the reference rate on the date bought. Your card or bank may have charged a different rate: if you have the £ amount from your statement, type that in Price paid instead.'}</div></div>
        ${inp('currentValue', 'Value now (£)', 'inputmode="decimal"')}${inp('warrantyExpiry', 'Warranty until', 'type="date"')}${inp('returnUntil', 'Can take it back until', 'type="date" title="The last day you can send or take it back: for most things bought online you can cancel within 14 days of delivery, or use the shop\'s own returns time"')}${inp('barcode', 'Barcode', 'inputmode="numeric"')}${inp('webLink', 'Web page (link)', 'type="url" placeholder="https://… product page, manual or shop"', 's2')}
        <label class="switch s3" style="font-weight:500"><input type="checkbox" name="grab" ${a.grab ? 'checked' : ''}> On the grab list: one of the first things to save in a fire or flood</label>
        <h3>Vehicle, boat, pet or meter</h3>
        <label class="f">Extra details for<select name="det_kind" id="fKind">${opt('', 'Nothing (general item)', det.kind)}${opt('vehicle', 'A vehicle (car, van, motorbike)', det.kind)}${opt('boat', 'A boat', det.kind)}${opt('pet', 'A pet', det.kind)}${opt('meter', 'A meter (gas, electricity, water)', det.kind)}</select></label>
        <div class="s2 muted" style="align-self:end;font-size:12.5px" id="kindHint">${det.kind ? '' : 'Choose this for cars, motorbikes and boats to record registration, VIN, MOT and more.'}</div>
        <div id="detBox" class="s3 subgrid">${det.kind ? DETAIL_UI[det.kind].map(detInp).join('') : ''}</div>
        <h3>Insurance</h3>
        <label class="f s2">Policy<select name="policyId">${opt('', policies.length ? '— Not linked to a policy —' : '— No policies yet (add them under Insurance) —', a.policyId || '')}${policies.map(p => opt(p.id, `${p.insurer}${p.type ? ' · ' + p.type : ''}${p.policyNumber ? ' · ' + p.policyNumber : ''}`, a.policyId || '')).join('')}</select></label>
        ${inp('insuredValue', 'Insured value (£)', 'inputmode="decimal"')}
        ${inp('insurer', 'Insurer (if no policy above)')}${inp('policyNumber', 'Policy number (if no policy above)')}<div></div>
        <h3>Other</h3>
        <label class="f s3">Tags (comma separated)<input name="tags" value="${esc((a.tags || []).join(', '))}"></label>
        <label class="f s3">Notes<textarea name="notes" rows="4">${esc(a.notes || '')}</textarea></label>
        <div class="err" id="formErr"></div>
      </div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button type="submit" class="btn primary">${a.id ? 'Save changes' : 'Add item'}</button></div>
      <datalist id="dlCats">${d.categories.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <datalist id="dlLocs">${d.locations.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
    </form>`);
    const f = $('#itemForm');
    $('#fStatus').onchange = (e) => { $('#lendBox').classList.toggle('hidden', e.target.value !== 'Lent out'); $('#soldBox').classList.toggle('hidden', e.target.value !== 'Sold'); $('#borrowBox').classList.toggle('hidden', e.target.value !== 'Borrowed'); };
    const showKind = (k) => {
      const cur = {}; for (const el of $$('#detBox input')) cur[el.name.slice(4)] = el.value;
      $('#detBox').innerHTML = k ? DETAIL_UI[k].map(([key, label, type]) => detInp([key, label, type])).join('') : '';
      for (const el of $$('#detBox input')) if (cur[el.name.slice(4)]) el.value = cur[el.name.slice(4)];
      $('#kindHint').textContent = k ? '' : 'Choose this for cars, motorbikes and boats to record registration, VIN, MOT and more.';
    };
    $('#fKind').onchange = (e) => showKind(e.target.value);
    $('#fCat').onchange = (e) => { if (!$('#fKind').value) { const k = guessKind(e.target.value); if (k) { $('#fKind').value = k; showKind(k); } } };
    if ($('#fxBtn')) $('#fxBtn').onclick = async () => {
      const b = $('#fxBtn'); b.disabled = true; b.textContent = 'Looking up…';
      try {
        const r = await keep.fxConvert($('#fxCur').value, $('#fxAmt').value, f.purchaseDate.value);
        f.purchasePrice.value = r.gbp.toFixed(2); $('#fxRate').value = r.rate; $('#fxDate').value = r.date;
        $('#fxInfo').textContent = fxText({ foreignCurrency: r.currency, foreignPrice: r.amount, fxRate: r.rate, fxDate: r.date }) + (f.purchaseDate.value ? '' : ' (today\'s rate, as no date bought is entered)');
      } catch (ex) { $('#fxInfo').textContent = '⚠ ' + ex.message; }
      b.disabled = false; b.textContent = 'Work out £';
    };
    if ($('#fxCur')) $('#fxCur').onchange = () => { $('#fxRate').value = ''; $('#fxDate').value = ''; };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const raw = Object.fromEntries(new FormData(e.target).entries());
      const data = {}; const details = {};
      for (const [k, v] of Object.entries(raw)) { if (k.startsWith('det_')) details[k.slice(4)] = v; else data[k] = v; }
      data.details = details;
      data.grab = !!e.target.grab.checked;
      if (!data.name.trim()) { $('#formErr').textContent = 'Give the item a name.'; return; }
      for (const k of ['purchasePrice', 'currentValue', 'insuredValue', 'soldPrice', 'foreignPrice']) {
        if (data[k] && !Number.isFinite(Number(String(data[k]).replace(/[£,\s]/g, '')))) { $('#formErr').textContent = 'Money amounts must be numbers, e.g. 249.99'; return; }
      }
      if (a.id) data.id = a.id;
      const saved = await run(() => keep.saveAsset(data), a.id ? 'Saved' : 'Item added');
      closeModal();
      await refresh();
      go('item', { itemId: saved.id, tab: a.id ? state.tab : 'overview' });
    };
  }

  // ---------- upkeep: jobs that come round again, spares, fill-ups, meter readings ----------
  const everyText = (j) => [j.every ? `every ${j.every === 1 ? '' : j.every + ' '}${j.unit}${j.every === 1 ? '' : 's'}` : '', j.miles ? `every ${j.miles.toLocaleString('en-GB')} miles` : ''].filter(Boolean).join(' or ');
  function upkeepHtml(a) {
    const kind = (a.details || {}).kind || '', jobs = (a.jobs || []).slice().sort((x, y) => (x.next || '9').localeCompare(y.next || '9'));
    const have = new Set(jobs.map(j => j.name.toLowerCase()));
    const presets = (JOB_PRESETS[kind] || JOB_PRESETS['']).filter(p => !have.has(p[0].toLowerCase()));
    const odo = Number(String((a.details || {}).mileage || '').replace(/[^\d.]/g, '')) || 0;
    return `<div class="toolbar"><button class="btn primary" data-action="jobNew">${icon('plus')}Add a job that comes round again</button>
        ${presets.length ? `<span class="muted">Quick add:</span>${presets.map(p => `<button class="btn small" data-action="jobNew" data-preset="${esc(JSON.stringify({ name: p[0], every: p[1], unit: p[2], miles: p[3] }))}">${esc(p[0])}</button>`).join('')}` : ''}</div>
      ${jobs.length ? `<table class="list"><thead><tr><th>Job</th><th>How often</th><th>Last done</th><th>Next due</th><th></th></tr></thead><tbody>${jobs.map(j => `<tr data-action="jobEdit" data-id="${esc(j.id)}" style="cursor:pointer">
          <td><b>${esc(j.name)}</b>${j.notes ? `<div class="meta">${esc(j.notes)}</div>` : ''}</td><td>${esc(everyText(j))}</td><td class="nowrap">${j.lastDone ? ukDate(j.lastDone) : '—'}</td>
          <td class="nowrap">${j.next ? ukDate(j.next) + dueSoon(j.next) : ''}${j.nextMiles ? `${j.next ? '<br>' : ''}at ${j.nextMiles.toLocaleString('en-GB')} miles${odo ? ` <span class="faint">(now ${odo.toLocaleString('en-GB')})</span>` : ''}` : ''}${!j.next && !j.nextMiles ? '—' : ''}</td>
          <td class="r nowrap"><button class="btn small primary" data-action="jobDone" data-id="${esc(j.id)}">${icon('check')}Done…</button> <button class="btn small danger" data-action="upDel" data-list="jobs" data-id="${esc(j.id)}">Delete</button></td></tr>`).join('')}</tbody></table>`
        : `<div class="empty">Jobs that come round again: a service every year or 10,000 miles, flea treatment every month, a boiler service, a smoke alarm test. You get a reminder when each is due; <b>Done…</b> notes it in the ${kind === 'pet' ? 'vet and care log' : 'service log'} and works out the next one.</div>`}
      <h3 style="margin-top:22px">Spares and parts</h3>
      <div class="toolbar"><button class="btn" data-action="upNew" data-list="spares">${icon('plus')}Add a spare or part</button><span class="muted">Bulbs, filters, fuses, brake pads, a spare key: what you have, its part number and where it's kept.</span></div>
      ${(a.spares || []).length ? `<table class="list"><thead><tr><th>Part</th><th>Part number</th><th class="r">How many</th><th>Kept</th><th></th></tr></thead><tbody>${a.spares.map(p => `<tr data-action="upEdit" data-list="spares" data-id="${esc(p.id)}" style="cursor:pointer"><td><b>${esc(p.name)}</b>${p.notes ? `<div class="meta">${esc(p.notes)}</div>` : ''}</td><td class="mono">${esc(p.partNo)}</td><td class="r">${p.qty ?? ''}</td><td>${esc(p.where)}</td><td class="r"><button class="btn small danger" data-action="upDel" data-list="spares" data-id="${esc(p.id)}">Delete</button></td></tr>`).join('')}</tbody></table>` : ''}`;
  }
  function fuelHtml(a) {
    const st = a.fuelStats || {}, list = (a.fuel || []).slice().reverse();
    const pm = (n) => n === null || n === undefined ? '—' : (n * 100).toFixed(1) + 'p';
    return `<div class="toolbar"><button class="btn primary" data-action="upNew" data-list="fuel">${icon('plus')}Add a fill-up</button><span class="muted">Tick <b>Filled to the top</b> when you fill right up: miles per gallon is worked out between two full fill-ups.</span></div>
      ${list.length ? `<div class="kpis" style="display:flex;gap:28px;margin:4px 0 14px;flex-wrap:wrap"><div><div class="meta">Miles per gallon</div><b style="font-size:20px">${st.mpg ?? '—'}</b></div><div><div class="meta">Cost per mile</div><b style="font-size:20px">${pm(st.costPerMile)}</b></div><div><div class="meta">Spent in the last year</div><b style="font-size:20px">${money(st.lastYear || 0)}</b></div><div><div class="meta">Fill-ups</div><b style="font-size:20px">${st.count || 0}</b></div></div>
        <table class="list"><thead><tr><th>Date</th><th class="r">Litres</th><th class="r">Cost</th><th class="r">Mileage</th><th>Full?</th><th>Where</th><th></th></tr></thead><tbody>${list.map(f => `<tr data-action="upEdit" data-list="fuel" data-id="${esc(f.id)}" style="cursor:pointer"><td class="nowrap">${ukDate(f.date)}</td><td class="r">${f.litres ?? ''}</td><td class="r">${f.cost !== null ? money(f.cost) : ''}</td><td class="r">${f.mileage ? f.mileage.toLocaleString('en-GB') : ''}</td><td>${f.full ? 'Yes' : 'Top-up'}</td><td>${esc(f.where)}</td><td class="r"><button class="btn small danger" data-action="upDel" data-list="fuel" data-id="${esc(f.id)}">Delete</button></td></tr>`).join('')}</tbody></table>
        <p class="faint small">UK gallons (4.546 litres). A fill-up's mileage also updates the vehicle's mileage.</p>` : '<div class="empty">No fill-ups yet. Add each one with the litres, the cost and the mileage to see miles per gallon and what it costs to run.</div>'}`;
  }
  function readingsHtml(a) {
    const st = a.readingStats || {}, unit = esc((a.details || {}).unit || ''), list = (a.readings || []).slice().reverse();
    return `<div class="toolbar"><button class="btn primary" data-action="upNew" data-list="readings">${icon('plus')}Add a reading</button><span class="muted">Read it on the same day each month, and send it to your supplier so your bills aren't estimated.</span></div>
      ${list.length ? `<div style="display:flex;gap:28px;margin:4px 0 14px;flex-wrap:wrap"><div><div class="meta">Last reading</div><b style="font-size:20px">${st.last ? st.last.value.toLocaleString('en-GB') + ' ' + unit : '—'}</b>${st.last ? `<div class="meta">${ukDate(st.last.date)}</div>` : ''}</div><div><div class="meta">Average use</div><b style="font-size:20px">${st.perDay !== null && st.perDay !== undefined ? st.perDay + ' ' + unit + ' a day' : '—'}</b></div></div>
        <table class="list"><thead><tr><th>Date</th><th class="r">Reading</th><th class="r">Used since the one before</th><th>Note</th><th></th></tr></thead><tbody>${list.map(r => { const g = (st.gaps || []).find(x => x.to === r.date); return `<tr data-action="upEdit" data-list="readings" data-id="${esc(r.id)}" style="cursor:pointer"><td class="nowrap">${ukDate(r.date)}</td><td class="r mono">${r.value.toLocaleString('en-GB')}</td><td class="r">${g ? (g.odd ? '<span class="pill warn">lower than before: check it</span>' : `${g.used.toLocaleString('en-GB')} ${unit} in ${g.days} days (${g.perDay} a day)`) : ''}</td><td>${esc(r.note)}</td><td class="r"><button class="btn small danger" data-action="upDel" data-list="readings" data-id="${esc(r.id)}">Delete</button></td></tr>`; }).join('')}</tbody></table>` : '<div class="empty">No readings yet. Add one with today\'s date and the numbers on the meter.</div>'}`;
  }
  function upkeepForm(a, list, x) {
    const isNew = !x || !x.id; x = x || {};
    const tb = (n, l, v, extra = '', cls = '') => `<label class="f ${cls}">${l}<input name="${n}" value="${esc(v ?? '')}" ${extra}></label>`;
    const today = new Date().toISOString().slice(0, 10);
    const forms = {
      jobs: ['A job that comes round again', `${tb('name', 'Job', x.name, 'maxlength="80" placeholder="e.g. Service, Flea treatment, Boiler service"', 's2')}
        ${tb('every', 'Every', x.every, 'inputmode="numeric" placeholder="e.g. 12"')}<label class="f">Days, weeks, months or years<select name="unit">${['day', 'week', 'month', 'year'].map(u => opt(u, u[0].toUpperCase() + u.slice(1) + 's', x.unit || 'month')).join('')}</select></label>
        ${tb('miles', 'or every … miles (or hours, for a boat)', x.miles, 'inputmode="numeric" placeholder="e.g. 10000"')}
        ${tb('next', 'Next due', x.next || (isNew ? today : ''), 'type="date"')}${tb('nextMiles', 'Next due at … miles', x.nextMiles, 'inputmode="numeric"')}
        ${tb('notes', 'Notes', x.notes, 'maxlength="1000" placeholder="e.g. oil 10W-40, 3.5 litres"', 's2')}`],
      spares: ['A spare or part', `${tb('name', 'Part', x.name, 'maxlength="120" placeholder="e.g. Oil filter, H4 bulb, spare key"', 's2')}${tb('partNo', 'Part number', x.partNo, 'maxlength="80"')}${tb('qty', 'How many', x.qty ?? 1, 'inputmode="numeric"')}${tb('where', 'Kept', x.where, 'maxlength="120" placeholder="e.g. Garage, red box"', 's2')}${tb('notes', 'Notes', x.notes, 'maxlength="500"', 's2')}`],
      fuel: ['A fill-up', `${tb('date', 'Date', x.date || today, 'type="date"')}${tb('litres', 'Litres', x.litres, 'inputmode="decimal"')}${tb('cost', 'Cost (£)', x.cost, 'inputmode="decimal"')}${tb('mileage', 'Mileage', x.mileage || (a.details || {}).mileage, 'inputmode="numeric"')}
        <label class="f" style="align-self:end"><span class="switch"><input type="checkbox" name="full" ${x.full === false ? '' : 'checked'}> Filled to the top</span></label>${tb('where', 'Where', x.where, 'maxlength="80"')}`],
      readings: ['A meter reading', `${tb('date', 'Date', x.date || today, 'type="date"')}${tb('value', `Reading${(a.details || {}).unit ? ' (' + esc(a.details.unit) + ')' : ''}`, x.value, 'inputmode="decimal"')}${tb('note', 'Note', x.note, 'maxlength="200" placeholder="e.g. sent to the supplier"', 's2')}`]
    };
    const [title, html] = forms[list];
    openModal(`<form class="dialog narrow" id="upForm"><div class="dh"><h2>${isNew ? title : 'Change: ' + title.replace(/^An? /, '').toLowerCase()}</h2></div><div class="db">${html}<div class="err s2" id="upErr"></div></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button type="submit" class="btn primary">Save</button></div></form>`);
    $('#upForm').onsubmit = async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.target), v = Object.fromEntries(fd.entries()); if (x.id) v.id = x.id;
      if (list === 'fuel') v.full = fd.get('full') === 'on';
      try { await keep.saveUpkeep(a.id, list, v); closeModal(); toast('✓ Saved'); await refresh(); } catch (er) { $('#upErr').textContent = er.message; }
    };
  }
  function jobDoneForm(a, j) {
    if (!j) return;
    const today = new Date().toISOString().slice(0, 10), det = a.details || {};
    openModal(`<form class="dialog narrow" id="jdForm"><div class="dh"><h2>Done: ${esc(j.name)}</h2></div><div class="db">
      <label class="f">Done on<input type="date" name="date" value="${today}"></label>
      ${j.miles || det.kind === 'vehicle' || det.kind === 'boat' ? `<label class="f">${det.kind === 'boat' ? 'Engine hours' : 'Mileage'}<input name="mileage" inputmode="numeric" value="${esc(det.mileage || det.engineHours || '')}"></label>` : '<div></div>'}
      <label class="f">Cost (£)<input name="cost" inputmode="decimal"></label><label class="f">Done by<input name="by" maxlength="120" placeholder="e.g. me, the garage, the vet"></label>
      <label class="f s2">Notes<input name="notes" maxlength="2000"></label>
      <p class="faint small s2" style="margin:0">It goes in the ${det.kind === 'pet' ? 'vet and care log' : 'service log'}, and the next one is set ${everyText(j)} from then.</p></div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button type="submit" class="btn primary">${icon('check')}Done</button></div></form>`);
    $('#jdForm').onsubmit = async (ev) => { ev.preventDefault(); const v = Object.fromEntries(new FormData(ev.target).entries()); const r = await run(() => keep.jobDone(a.id, j.id, v)); if (r) { closeModal(); toast(`✓ Done. Next ${r.next ? ukDate(r.next) : ''}${r.next && r.nextMiles ? ' or ' : ''}${r.nextMiles ? 'at ' + r.nextMiles.toLocaleString('en-GB') + ' miles' : ''}`, 4000); await refresh(); } };
  }
  /** A letter to the shop about something faulty, under the Consumer Rights Act 2015, worded for how long you've had it. */
  async function faultyLetter(a) {
    const d = await run(() => keep.letterDraft('')); if (!d) return;
    const bought = a.purchaseDate || '', days = bought ? Math.floor((Date.now() - Date.parse(bought)) / 864e5) : null;
    const what = [a.brand, a.model].filter(Boolean).join(' ');
    const item = `${a.name}${what && !a.name.toLowerCase().includes(what.toLowerCase()) ? ` (${what})` : ''}${a.serial ? `, serial number ${a.serial}` : ''}`;
    const price = a.purchasePrice !== null && a.purchasePrice !== undefined ? ` for ${money(a.purchasePrice)}` : '';
    const open = `${bought ? `On ${ukDate(bought)} I` : 'I'} bought from you: ${item}${price}. It has developed a fault: [say what is wrong and when it started].`;
    let ask;
    if (days !== null && days <= 30) ask = `I am within 30 days of taking ownership, so under the Consumer Rights Act 2015 I am exercising my short-term right to reject the goods (sections 20 and 22) because they are not of satisfactory quality (section 9). Please refund the full price within 14 days of agreeing that I am entitled to it (section 20(15)), and tell me how you would like me to return the item.`;
    else if (days !== null && days <= 183) ask = `Under the Consumer Rights Act 2015 the goods are not of satisfactory quality (section 9). Because the fault has appeared within six months of delivery, it is taken to have been there when the goods were delivered unless you can show otherwise (section 19(14)). I am asking you to repair or replace it, at no cost to me and within a reasonable time (section 23). If a repair or replacement is not possible or does not work, I will be entitled to a price reduction or to reject the goods for a refund (section 24).`;
    else ask = `Under the Consumer Rights Act 2015 goods must be of satisfactory quality, which includes being durable (section 9). I believe this fault is not what a reasonable person would expect from goods of this kind and price after this length of time. I am asking you to repair or replace it, at no cost to me and within a reasonable time (section 23). If a repair or replacement is not possible or does not work, I will be entitled to a price reduction or to reject the goods (section 24).`;
    d.letter.toName = a.supplier || '';
    d.letter.toAddress = (d.addresses || {})[(a.supplier || '').toLowerCase()] || '';
    d.letter.subject = `Faulty goods: ${a.name}`;
    d.letter.body = `${open}\n\n${ask}\n\nI enclose a copy of my receipt${a.photos.length ? ' and photos of the fault' : ''}. Please reply within 14 days.`;
    letterForm(d, null);
    toast(bought ? `Worded for ${days} day${days === 1 ? '' : 's'} since you bought it. Fill in what's wrong, and check it before sending.` : 'No date bought on the item, so it asks for a repair or replacement. Add the date bought for the right wording.', 6000);
  }
  function serviceForm(a, s) {
    s = s || { date: new Date().toISOString().slice(0, 10) };
    const inp = (name, label, extra = '', cls = '') => `<label class="f ${cls}">${label}<input name="${name}" value="${esc(s[name] ?? '')}" ${extra}></label>`;
    openModal(`<form class="dialog narrow" id="svcForm">
      <div class="dh"><h2>${s.id ? 'Edit' : 'Add'} service entry · ${esc(a.name)}</h2></div>
      <div class="db">
        ${inp('date', 'Date', 'type="date" required')}
        <label class="f">Type<input name="type" list="svcTypes" value="${esc(s.type || '')}" placeholder="Service, MOT, Repair…"></label>
        <label class="f s3">Details<textarea name="description" rows="3">${esc(s.description || '')}</textarea></label>
        ${inp('by', 'Done by')}${inp('cost', 'Cost (£)', 'inputmode="decimal"')}
        ${inp('mileage', 'Mileage / hours')}${inp('nextDueDate', 'Next due', 'type="date"')}
      </div>
      <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div>
      <datalist id="svcTypes">${['Service', 'MOT', 'Repair', 'Inspection', 'Tyres', 'Battery', 'Clean', 'Upgrade', 'Calibration', 'Insurance renewal'].map(x => `<option value="${x}">`).join('')}</datalist>
    </form>`);
    $('#svcForm').onsubmit = async (e) => {
      e.preventDefault();
      const data = Object.fromEntries(new FormData(e.target).entries());
      if (s.id) data.id = s.id;
      await run(() => keep.saveService(a.id, data), 'Saved');
      closeModal();
      await refresh();
    };
  }

  // ---------- drag & drop ----------
  function wireDrop() {
    const z = $('#drop');
    if (!z) return;
    const kind = state.tab === 'photos' ? 'photo' : 'document';
    z.ondragover = (e) => { e.preventDefault(); z.classList.add('over'); };
    z.ondragleave = () => z.classList.remove('over');
    z.ondrop = async (e) => {
      e.preventDefault(); z.classList.remove('over');
      const docType = $('#docType') ? $('#docType').value : 'Other';
      const r = await run(() => keep.addFiles(state.itemId, kind, docType, e.dataTransfer.files));
      reportAdd(r);
      await refresh();
    };
  }
  function reportAdd(r) {
    if (!r) return;
    if (r.errors.length) toast(`Added ${r.added}. Not added: ${r.errors.join('; ')}`, 7000);
    else if (r.added) toast(`Added ${r.added} file${r.added === 1 ? '' : 's'}`);
  }

  // ---------- events ----------
  const libDropTarget = () => {
    if (state.view === 'docs' || state.view === 'files') return { kind: LIB[state.view].kind, entryId: '' };
    if (state.view === 'libitem') { const en = libEntry(state.libId); return en ? { kind: en.kind, entryId: en.id } : null; }
    return null;
  };
  let dragDepth = 0;
  document.addEventListener('dragenter', (e) => { if (libDropTarget() && !vstate.id && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { dragDepth++; $('#view').classList.add('dropping'); } });
  document.addEventListener('dragleave', () => { if (dragDepth > 0 && --dragDepth === 0) $('#view').classList.remove('dropping'); });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0; $('#view').classList.remove('dropping');
    if (e.target.closest && e.target.closest('#drop')) return; // item photo/document drop zone handles its own files
    if (e.dataTransfer && [...e.dataTransfer.types].includes('application/x-opensafe')) return; // moving things inside OpenSafe
    const lt = !vstate.id && libDropTarget();
    if (lt) { // Documents, Data or a document's page: drop anywhere on the page
      const list = e.dataTransfer ? e.dataTransfer.files : [];
      if (!list.length) { toast('Nothing was added: that didn\'t contain any files. Drag files from File Explorer, or save the email as a file first.', 6500); return; }
      const files = [...list], where = keep.filePaths(files), paths = [], blobs = [], skipped = [];
      for (let i = 0; i < files.length; i++) {
        if (where[i]) paths.push(where[i]);
        else if (files[i].size > 500 * 1024 * 1024) skipped.push(`${files[i].name}: over 500 MB`);
        else if (files[i].size) blobs.push({ name: files[i].name || 'file', data: new Uint8Array(await files[i].arrayBuffer()) });
      }
      const r = await run(() => keep.libAddDropped(lt.kind, paths, blobs, lt.entryId));
      if (r) r.errors.push(...skipped);
      if (r && !r.added && !r.errors.length) { toast('Nothing was added. Drag files from File Explorer, or use Add files…', 6000); return; }
      await libAfterAdd(r, lt.kind, lt.entryId);
      return;
    }
    const files = [...(e.dataTransfer ? e.dataTransfer.files : [])].filter(f => /\.(opensafe|txt|json)$/i.test(f.name));
    if (!files.length) return;
    try { await keep.importFiles(files); } catch (err) { toast('⚠ ' + err.message, 5000); }
    await refresh();
  });

  document.addEventListener('dblclick', (e) => {
    const row = e.target.closest('[data-libsel]');
    if (!row || e.target.closest('[data-action], .menuwrap') || !state.libId) return;
    libViewOpen(state.libId, row.dataset.libsel);
  });
  document.addEventListener('click', async (e) => {
    if (e.target.closest('.menu') || !e.target.closest('.menuwrap')) closeMenus();
    const selRow = e.target.closest('[data-libsel]');
    if (selRow && !e.target.closest('[data-action], .menuwrap') && state.libId) {
      state.libSel = state.libSel || {};
      if (state.libSel[state.libId] !== selRow.dataset.libsel) { state.libSel[state.libId] = selRow.dataset.libsel; const sc = $('#view').scrollTop; render(); $('#view').scrollTop = sc; }
      return;
    }
    const zoom = e.target.closest('[data-zoom]');
    if (zoom) { const lb = $('#lightbox'); lb.innerHTML = `<img src="${esc(zoom.dataset.zoom)}" alt="">`; lb.classList.remove('hidden'); return; }
    if (e.target.closest('#lightbox')) { $('#lightbox').classList.add('hidden'); return; }
    if (e.target.id === 'modal') { if (!state.rk) closeModal(); return; } // never lose an unsaved recovery key

    if (e.target.classList && e.target.classList.contains('selbox')) { const id = e.target.dataset.id; if (e.target.checked) state.sel.add(id); else state.sel.delete(id); render(); return; }
    if (e.target.classList && e.target.classList.contains('selall')) { const on = e.target.checked; for (const a of filtered()) { if (on) state.sel.add(a.id); else state.sel.delete(a.id); } render(); return; }
    const hubBtn = e.target.closest('[data-hub]');
    if (hubBtn) { if (hubBtn.dataset.page) openPage(hubBtn.dataset.page); else openHub(hubBtn.dataset.hub); return; }
    const nav = e.target.closest('[data-nav]');
    if (nav) { if (nav.dataset.nav === 'items') state.f.gap = ''; go(nav.dataset.nav); return; }
    const tab = e.target.closest('[data-tab]');
    if (tab) { state.tab = tab.dataset.tab; render(); return; }
    const lay = e.target.closest('[data-layout]');
    if (lay) { state.f.layout = lay.dataset.layout; render(); return; }

    if (e.target.dataset && e.target.dataset.bpick) { const id = e.target.dataset.bpick; state.bPick = state.bPick || new Set(); if (e.target.checked) state.bPick.add(id); else state.bPick.delete(id); const sc = $('#view').scrollTop; render(); $('#view').scrollTop = sc; return; }
    const act = e.target.closest('[data-action]');
    if (act && (act.dataset.action === 'libSelBox' || act.dataset.action === 'libSelAll')) { // checkboxes: read the tick now, before anything else
      state.libPick = state.libPick || new Set();
      if (act.dataset.action === 'libSelBox') { if (act.checked) state.libPick.add(act.dataset.lib); else state.libPick.delete(act.dataset.lib); }
      else { const list = libFiltered(LIB[state.view].kind); if (act.checked) list.forEach(x => state.libPick.add(x.id)); else state.libPick.clear(); }
      refreshLibList(); return;
    }
    if (act && act.dataset.action === 'checkTick') { // read the tick now too
      const d = lsGet('checks', {}); if (act.checked) d[act.dataset.id] = true; else delete d[act.dataset.id]; lsSet('checks', d);
      const sc = $('#view').scrollTop; render(); $('#view').scrollTop = sc; return;
    }
    if (act && /^(proj|plan)[A-Z]/.test(act.dataset.action)) { e.preventDefault(); await projAction(act); return; }
    if (act && act.dataset.action.startsWith('lib')) { e.preventDefault(); if (!(await viewerAction(act))) await libAction(act); return; }
    if (act) {
      const a = state.itemId && asset(state.itemId);
      switch (act.dataset.action) {
        case 'new': itemForm(); break;
        case 'close': closeModal(); break;
        case 'storageDlg': await storageDialog(); break;
        case 'aiExplain': { const en = libEntry(act.dataset.id); await aiWindow('Explain: ' + (en ? en.title : ''), 'explain', { id: act.dataset.id }); break; }
        case 'aiReply': await aiReplyForm(act.dataset.id); break;
        case 'aiCase': await aiWindow((act.dataset.mode === 'caseNext' ? 'What next: ' : 'Briefing: ') + act.dataset.case, act.dataset.mode, { caseName: act.dataset.case }); break;
        case 'aiSetup': closeModal(); state.stab = 'ai'; go('settings'); setTimeout(() => { const c = $('#aiCard'); if (c) c.scrollIntoView({ block: 'start' }); }, 80); break;
        case 'aiPullBtn': await aiPull(act.dataset.model); break;
        case 'meaningPull': { const job = 'pull-' + Date.now(); state.aiJob = job; if ($('#mPullBar')) $('#mPullBar').classList.remove('hidden'); const r = await run(() => keep.aiPull('nomic-embed-text', job)); state.aiJob = null; if (r) toast('✓ Downloaded. Tick "Ask by meaning" to turn it on.', 5000); aiCardFill(); break; }
        case 'aiStop': if (state.aiJob) keep.aiCancel(state.aiJob); break;
        case 'aiGetOllama': keep.openOllama(); break;
        case 'aiRecheck': aiCardFill(); break;
        case 'aiCopy': { const t = state.aiLast || ''; try { await navigator.clipboard.writeText(t); toast('✓ Copied'); } catch (_) { toast("Couldn't copy"); } break; }
        case 'aiSaveNote': { const id = act.dataset.id, en = libEntry(id); if (!en || !state.aiLast) break; const note = `Secretary (${new Date().toLocaleDateString('en-GB')}):\n${state.aiLast}`; await run(() => keep.libSave(Object.assign({}, en, { notes: ((en.notes || '') + (en.notes ? '\n\n' : '') + note).slice(0, 20000) })), '✓ Saved in its notes'); await refresh(); break; }
        case 'kpHide': await run(() => keep.pointHide(act.dataset.lib, act.dataset.key, true), 'Hidden. Show it again on the letter\'s page.'); state.caseSums = {}; await refresh(); break;
        case 'kpMode': { const r = await run(() => keep.pointsMode(act.dataset.lib, act.dataset.v)); if (r) toast(act.dataset.v === 'off' ? 'OpenSafe won\'t read key points from this one. (More → Read key points from this, to change it back.)' : (r.points || []).length ? `✓ ${r.points.length} key point${r.points.length === 1 ? '' : 's'} found` : 'No key points found in its words.', 5000); state.caseSums = {}; await refresh(); break; }
        case 'kpShow': await run(() => keep.pointHide(act.dataset.lib, act.dataset.key, false)); state.caseSums = {}; await refresh(); break;
        case 'mboxImport': await mboxDialog(act.dataset.kind || 'data'); break;
        case 'mailPick': {
          const k = act.dataset.k; state.mailPicked = state.mailPicked || new Set();
          if (e.ctrlKey || e.metaKey) { if (!state.mailPicked.size && state.mailSel) state.mailPicked.add(state.mailSel); if (state.mailPicked.has(k)) state.mailPicked.delete(k); else state.mailPicked.add(k); mailChrome(); break; }
          if (e.shiftKey && state.mailSel) { const rows = $$('#mailList .mrow').map(r => r.dataset.k), a = rows.indexOf(state.mailSel), z = rows.indexOf(k); if (a >= 0 && z >= 0) { state.mailPicked = new Set(rows.slice(Math.min(a, z), Math.max(a, z) + 1)); mailChrome(); } break; }
          state.mailPicked.clear(); mailShow(k); break; }
        case 'mailTick': { e.stopPropagation(); state.mailPicked = state.mailPicked || new Set(); const k = act.dataset.k; if (!state.mailPicked.size && state.mailSel && state.mailSel !== k) state.mailPicked.add(state.mailSel); if (state.mailPicked.has(k)) state.mailPicked.delete(k); else state.mailPicked.add(k); mailChrome(); break; }
        case 'mailPrep': { if (!(await aiReady())) break; await run(() => keep.mailPrep(act.dataset.id), 'The secretary will read it in a moment'); await refresh(); break; }
        case 'mailCaseTo': { const ids = JSON.parse(act.dataset.ids); await run(() => Promise.all(ids.map(id => keep.libSave({ id, caseName: act.dataset.case }))), `✓ Put in ${act.dataset.case}`); await refresh(); break; }
        case 'mailRules': mailRulesDialog(); break;
        case 'mailRuleNew': { closeMenus(); const en = libEntry(act.dataset.id); mailRuleForm(null, en ? { from: (en.email && en.email.addr) || en.from || '' } : {}); break; }
        case 'mailRulesRun': { closeMenus(); const n = await run(() => keep.mailRulesRun(null, '')); if (n !== undefined) { toast(n ? `✓ The rules changed ${n} email${n === 1 ? '' : 's'}` : 'The rules didn\'t change anything', 3000); await refresh(); } break; }
        case 'attF': { closeMenus(); state.attF[act.dataset.k] = act.dataset.v; render(); break; }
        case 'attRefresh': state.mailAtts = null; render(); break;
        case 'attEmail': { e.preventDefault(); const en = libEntry(act.dataset.lib); if (!en) break; state.mailBox = 'all'; state.mailSel = mailThreadKey((en.email && en.email.subject) || en.title); render(); mailMarkRead(state.mailSel); break; }
        case 'attBulk': { const pick = [...(state.attPick || [])].map(k => (state.mailAtts || []).find(a => a.id + '|' + a.index === k)).filter(Boolean); if (!pick.length) break;
          if (act.dataset.how === 'save') { const n = await run(() => keep.mailAttSaveMany(pick.map(a => ({ id: a.id, fileId: a.fileId, index: a.index })))); if (n) toast(`✓ ${n} saved`, 3000); break; }
          let n = 0; for (const a of pick.filter(a => !a.kept)) { const r = await run(() => keep.libMailAttachment(a.id, a.fileId, a.index, 'doc')); if (r && r.added) n++; }
          toast(n ? `✓ ${n} added to Documents, each with its email's sender and date` : 'They were already kept', 4000); state.attPick.clear(); state.mailAtts = null; await refresh(); break; }
        case 'scanPc': closeMenus(); scanPcDialog(); break;
        case 'caseStory': { const name = act.dataset.case; if (!(await aiReady())) break; state.storyBusy = name.toLowerCase(); state.storyProg = null; render();
          // it carries on in the background: the bar on the case shows how far it's got
          try { await keep.caseStory(name); await refresh(); toast('✓ The story is written. Check it against the letters it links to.', 4000); } catch (ex) { toast('⚠ ' + ex.message, 6000); }
          state.storyBusy = ''; render(); break; }
        case 'storyStep': { const name = act.dataset.case, m = caseMetaOf(name), t = m && m.story && m.story.todo[Number(act.dataset.i)]; if (!t) break;
          const target = { caseName: name }, plan = JSON.parse(JSON.stringify(planOf(target)));
          if (plan.tasks.some(x => x.text.toLowerCase() === t.what.toLowerCase())) { toast('It\'s already a step in the Plan'); break; }
          plan.tasks.push({ id: pid(), text: t.what.slice(0, 300), due: t.by || '', cost: 0, who: t.who === 'them' ? 'Them' : 'Me', done: false, doneAt: '', node: '' });
          const ok = await run(() => keep.planSave(target, plan), `✓ Added to the Plan${t.by ? ', with a reminder for ' + ukDate(t.by) : ''}`); if (ok) await refresh(); break; }
        case 'casesFind': closeMenus(); await run(() => keep.casesFindWindow()); break;
        case 'mailSoloBack': state.mailSolo = false; state.mailSel = ''; render(); break;
        case 'mailSeen': { closeMenus(); await mailSetSeen(JSON.parse(act.dataset.ids), !!act.dataset.v); toast(act.dataset.v ? 'Marked as read' : 'Marked as unread', 1800); break; }
        case 'mailReply': await run(() => keep.openLink(act.dataset.href)); break;
        case 'mailLayout': { closeMenus(); const k = act.dataset.k, v = act.dataset.v;
          if (k === 'reset') lsSet('mailLayout', {}); else mailLayoutSet({ [k]: k === 'pane' ? v : !!v });
          if (k === 'pane') state.mailSolo = false;
          render(); break; }
        case 'mailQuick': { e.stopPropagation(); const t = mailThreads().find(x => x.key === act.dataset.k); if (t) await mailRun(act.dataset.cmd, [t]); break; }
        case 'mailCmd': { closeMenus(); const ts = mailTargets(); if (act.dataset.cmd === 'unpick') { state.mailPicked && state.mailPicked.clear(); mailChrome(); break; } if (!ts.length && act.dataset.cmd !== 'newfolder') { toast('Pick a conversation first'); break; } await mailRun(act.dataset.cmd, ts, act.dataset); break; }
        case 'mailBox': e.preventDefault(); state.mailBox = act.dataset.v || 'all'; state.mailSel = ''; state.mailTab = 'mail'; render(); break;
        case 'mailSenders': state.mailAllSenders = !state.mailAllSenders; render(); break;
        case 'mailClear': ['when', 'att', 'caseName', 'from'].forEach(k => delete state.lf[k]); render(); break;
        case 'mailSort': sortDialog(true); break;
        case 'mailFlag': { const ids = JSON.parse(act.dataset.ids), v = act.dataset.v || ''; closeMenus();
          // flag: the newest email of a conversation carries it; done or clear: every email in it
          const list = v === 'flag' ? ids.slice(-1) : ids.filter(id => (libEntry(id) || {}).flag || v === 'done');
          const ok = await run(() => Promise.all((list.length ? list : ids.slice(-1)).map(id => keep.libSave(Object.assign({ id, flag: v }, v === 'done' && (libEntry(id) || {}).actBy ? { actDone: true } : {})))));
          if (ok) { toast(v === 'flag' ? '✓ Flagged' : v === 'done' ? '✓ Marked done' : 'Flag removed', 2000); await refresh(); } break; }
        case 'mailFlagDate': { const en = libEntry(act.dataset.id); if (!en) break; closeMenus();
          openModal(`<form class="dialog narrow" id="mfForm"><div class="dh"><h2>${icon('bell')}Flag with a reply-by date</h2></div><div class="db"><label class="f s3">Reply or act by<input type="date" name="d" required value="${esc(en.actBy || '')}"></label><p class="faint small s3" style="margin:0">It shows in Reminders and the Calendar until you mark it done.</p></div>
            <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Flag it</button></div></form>`);
          $('#mfForm').onsubmit = async (ev) => { ev.preventDefault(); const d = ev.target.d.value; const ok = await run(() => keep.libSave({ id: en.id, flag: 'flag', actBy: d, actDone: false }), '✓ Flagged, reply by ' + ukDate(d)); if (ok) { closeModal(); await refresh(); } };
          break; }
        case 'mailMove': { const ids = JSON.parse(act.dataset.ids), folder = act.dataset.folder || ''; closeMenus(); await libMoveIds(ids, { kind: 'data', folder }, folder ? 'the folder ' + folder : 'Not in a folder'); break; }
        case 'mailNewFolder': openModal(`<form class="dialog narrow" id="mnfForm"><div class="dh"><h2>${icon('folder')}New email folder</h2></div><div class="db">
            <label class="f s3">Folder name<input name="folder" maxlength="120" required placeholder="e.g. CMS, Bank, Orders, Car"></label><p class="faint small s3" style="margin:0">Use "/" for a folder inside another: Bank / Nationwide. Drag conversations onto a folder on the left to move them.</p></div>
            <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Make the folder</button></div></form>`);
          $('#mnfForm').onsubmit = async (ev) => { ev.preventDefault(); const name = ev.target.folder.value.trim(); if (!name) return; const ok = await run(() => keep.libFolderAdd('data', name), '✓ Folder made'); if (ok !== undefined) { closeModal(); await refresh(); } };
          break;
        case 'mailToggle': { state.mailOpen = state.mailOpen || new Set(); const id = act.dataset.id; if (state.mailOpen.has(id)) state.mailOpen.delete(id); else state.mailOpen.add(id); const rd = $('#mailRead'), y = rd ? rd.scrollTop : 0; mailShow(state.mailSel); if (rd) rd.scrollTop = y; break; }
        case 'mailAll': { state.mailOpen = state.mailOpen || new Set(); const t = mailThreads().find(x => x.key === state.mailSel); if (t) { const all = t.msgs.every(e => state.mailOpen.has(e.id)); t.msgs.forEach(e => all ? state.mailOpen.delete(e.id) : state.mailOpen.add(e.id)); } mailShow(state.mailSel); break; }
        case 'mailTab': state.mailTab = act.dataset.v === 'other' ? 'other' : 'mail'; state.lf = { sort: 'added' }; state.libHits = null; render(); break;
        case 'mailHow': mailHowDialog(); break;
        case 'mailFileOpen': await run(() => keep.libOpen(act.dataset.lib, act.dataset.file)); break;
        case 'mailAtt': { const how = act.dataset.how, r = await run(() => keep.libMailAttachment(act.dataset.lib, act.dataset.file, Number(act.dataset.i), how));
          if (how === 'save' && r) toast('✓ Attachment saved');
          else if (how === 'doc' && r) { if (r.added && state.mailBox === 'atts') state.mailAtts = null; if (r.added) { toast('✓ Added to Documents, with the email\'s sender and date', 4000); await refresh(); } else if (r.errors && r.errors.length) toast(r.errors.join('; '), 6000); }
          break; }
        case 'storageOpen': { const o = JSON.parse(act.dataset.o || '{}'); closeModal(); if (o.item) go('item', { itemId: o.item }); else if (o.lib) go('libitem', { libId: o.lib }); else if (o.place !== undefined) { state.place = o.place; go('places'); } break; }
        case 'navBack': navBack(); break;
        case 'openPinned': { const x = pinnedList()[Number(act.dataset.i)]; if (x) x.open(); break; }
        case 'pinToggle': { const on = isPinned(act.dataset.type, act.dataset.id); const r = await run(() => keep.pinToggle(act.dataset.type, act.dataset.id), on ? 'Unpinned from Home' : '✓ Pinned to Home'); if (r) await refresh(); break; }
        case 'openRecent': { const r = recentOpen().slice(0, 6)[Number(act.dataset.i)]; if (r) openRecent(r); break; }
        case 'navFwd': navFwd(); break;
        case 'gsHide': lsSet('gsHidden', true); render(); toast('Getting started hidden. Ctrl+K can still take you anywhere.', 3500); break;
        case 'pageHelp': pageHelp(state.view); break;
        case 'shortcuts': shortcutsHelp(); break;
        case 'back': go('items'); break;
        case 'edit': itemForm(a); break;
        case 'dup': { const c = await run(() => keep.duplicateAsset(a.id), 'Copy made – photos and documents are not copied'); await refresh(); go('item', { itemId: c.id, tab: 'overview' }); break; }
        case 'del': { const ok = await run(() => keep.deleteAsset(a.id)); if (ok) { toast('Moved to Deleted items. You can restore it for 30 days.', 4500); await refresh(); go('items'); } break; }
        case 'pick': { const r = await run(() => keep.pickFiles(a.id, act.dataset.kind, $('#docType') ? $('#docType').value : 'Other')); reportAdd(r); await refresh(); break; }
        case 'rmAtt': if (confirm('Delete this file from OpenSafe?')) { await run(() => keep.removeAttachment(a.id, act.dataset.att), 'Deleted'); await refresh(); } break;
        case 'cover': await run(() => keep.setCover(a.id, act.dataset.att)); await refresh(); break;
        case 'openDoc': await run(() => keep.openAttachment(a.id, act.dataset.file, act.dataset.name)); break;
        case 'newService': serviceForm(a); break;
        case 'jobNew': upkeepForm(a, 'jobs', act.dataset.preset ? JSON.parse(act.dataset.preset) : null); break;
        case 'jobEdit': if (!e.target.closest('button')) upkeepForm(a, 'jobs', (a.jobs || []).find(x => x.id === act.dataset.id)); break;
        case 'jobDone': e.stopPropagation(); jobDoneForm(a, (a.jobs || []).find(x => x.id === act.dataset.id)); break;
        case 'upNew': upkeepForm(a, act.dataset.list, null); break;
        case 'upEdit': if (!e.target.closest('button')) upkeepForm(a, act.dataset.list, (a[act.dataset.list] || []).find(x => x.id === act.dataset.id)); break;
        case 'upDel': e.stopPropagation(); if (confirm('Delete this?')) { await run(() => keep.deleteUpkeep(a.id, act.dataset.list, act.dataset.id), 'Deleted'); await refresh(); } break;
        case 'faultyLetter': await faultyLetter(a); break;
        case 'editService': if (!e.target.closest('button')) serviceForm(a, a.service.find(s => s.id === act.dataset.sid)); break;
        case 'rmService': e.stopPropagation(); { await run(() => keep.deleteService(a.id, act.dataset.sid), 'Deleted'); await refresh(); } break;
        case 'binRestore': { const r = await run(() => keep.restoreItem(act.dataset.id)); toast(`✓ ${r.name} restored`); await refresh(); break; }
        case 'binPurge': { const ok = await run(() => keep.purgeItem(act.dataset.id)); if (ok) { toast('Deleted for good'); await refresh(); } break; }
        case 'binEmpty': { const n = await run(() => keep.emptyBin()); if (n) { toast(`${n} item${n === 1 ? '' : 's'} deleted for good`); await refresh(); } break; }
        case 'filterLoc': state.f = Object.assign(state.f, { location: act.dataset.loc, category: '', status: 'active', gap: '', q: '' }); go('items'); break;
        case 'filterCat': state.f = Object.assign(state.f, { category: act.dataset.cat === 'Uncategorised' ? '' : act.dataset.cat, status: 'active', gap: '', q: '' }); go('items'); break;
        case 'gap': state.f = Object.assign(state.f, { gap: act.dataset.gap, status: 'active', category: '', location: '', q: '' }); go('items'); break;
        case 'clearGap': state.f.gap = ''; render(); break;
        case 'fixFirewall': {
          act.disabled = true; act.textContent = 'Waiting for Windows…';
          state.fw = null;
          try { await run(() => keep.fixFirewall(), '✓ Firewall fixed. Try your phone again.'); } catch (_) {}
          loadPhone(); break;
        }
        case 'lockApp': await keep.lock(); break;
        case 'lockForgot': showLock('recover'); break;
        case 'lockBack': showLock('unlock'); break;
        case 'vaultLock': await keep.vaultLock(); toast('Vault locked'); break;
        case 'vaultIn':
          if (!state.snap.security.vault.unlocked) { toast('Unlock the vault first'); go('vault'); break; }
          await run(() => keep.vaultMoveItem(a.id, true), '🔒 Moved to the vault'); await refresh(); break;
        case 'vaultOut': await run(() => keep.vaultMoveItem(a.id, false), 'Moved out of the vault'); await refresh(); break;
        case 'fileVaultIn':
          if (!state.snap.security.vault.unlocked) { toast('Unlock the vault first'); go('vault'); break; }
          await run(() => keep.vaultMoveFile(a.id, act.dataset.att, true), '🔒 File moved to the vault'); await refresh(); break;
        case 'fileVaultOut': await run(() => keep.vaultMoveFile(a.id, act.dataset.att, false), 'File moved out of the vault'); await refresh(); break;
        case 'secEnable':
          secModal('Turn on password protection', `<p class="s3 muted" style="margin:0">Choose a password you'll remember: at least 8 characters. A short sentence works well.</p>${pwField('pw', 'Password')}${pwField('pw2', 'Password again')}
            <p class="s3 muted" style="margin:0">OpenSafe will encrypt everything now. With lots of photos this can take a minute.</p>`, 'Turn on', async (f) => {
            if (f.pw.value !== f.pw2.value) throw new Error('The two passwords don\'t match.');
            const rk = await keep.enableProtection(f.pw.value);
            showRecoveryKey(rk, 'Password protection is on.');
          });
          break;
        case 'rkCopy': await keep.copyText(state.rk); toast('Copied. It\'s cleared from the clipboard after a minute.'); break;
        case 'rkSave': { const p = await run(() => keep.saveRecoveryKey(state.rk)); if (p) toast('Saved. Move that file off this PC, e.g. to a USB stick.', 5000); break; }
        case 'rkDone': state.rk = null; closeModal(); await refresh(); break;
        case 'secChangePw':
          secModal('Change password', pwField('cur', 'Current password', 'current-password') + pwField('pw', 'New password') + pwField('pw2', 'New password again'), 'Change password', async (f) => {
            if (f.pw.value !== f.pw2.value) throw new Error('The two new passwords don\'t match.');
            await keep.changePassword(f.cur.value, f.pw.value); closeModal(); toast('Password changed');
          });
          break;
        case 'secNewRk':
          secModal('Make a new recovery key', '<p class="s3 muted" style="margin:0">Your old recovery key will stop working.</p>' + pwField('cur', 'Your password', 'current-password'), 'Make new key', async (f) => {
            const rk = await keep.newRecoveryKey(f.cur.value); showRecoveryKey(rk, 'This is your new recovery key. The old one no longer works.');
          });
          break;
        case 'secDisable':
          secModal('Turn off password protection', '<p class="s3" style="margin:0">Your files will be decrypted and stored unprotected on this PC.</p>' + pwField('cur', 'Your password', 'current-password'), 'Turn off', async (f) => {
            await keep.disableProtection(f.cur.value); closeModal(); toast('Password protection is off'); await refresh();
          });
          break;
        case 'vaultSetup':
          secModal('Set up the vault', '<p class="s3 muted" style="margin:0">Choose a PIN of 4 to 8 digits. It\'s separate from your password. Your recovery key can reset it if you forget it.</p>' + pinField('pin', 'PIN') + pinField('pin2', 'PIN again'), 'Set up vault', async (f) => {
            if (f.pin.value !== f.pin2.value) throw new Error('The two PINs don\'t match.');
            await keep.vaultSetup(f.pin.value); closeModal(); toast('🔒 Vault ready. It\'s open now.'); await refresh(); go('vault');
          });
          break;
        case 'vaultChangePin':
          if (!state.snap.security.vault.unlocked) { toast('Unlock the vault first'); go('vault'); break; }
          secModal('Change vault PIN', pinField('cur', 'Current PIN') + '<div></div>' + pinField('pin', 'New PIN') + pinField('pin2', 'New PIN again'), 'Change PIN', async (f) => {
            if (f.pin.value !== f.pin2.value) throw new Error('The two new PINs don\'t match.');
            await keep.vaultChangePin(f.cur.value, f.pin.value); closeModal(); toast('PIN changed');
          });
          break;
        case 'vaultForgot':
          secModal('Forgotten your vault PIN?', '<p class="s3 muted" style="margin:0">Enter your recovery key and choose a new PIN.</p><label class="f s3">Recovery key<input name="rk" class="mono" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"></label>' + pinField('pin', 'New PIN') + pinField('pin2', 'New PIN again'), 'Reset PIN', async (f) => {
            if (f.pin.value !== f.pin2.value) throw new Error('The two PINs don\'t match.');
            await keep.vaultRecoverPin(f.rk.value, f.pin.value); closeModal(); toast('New PIN set. The vault is open.'); await refresh();
          });
          break;
        case 'vaultRemove':
          if (!state.snap.security.vault.unlocked) { toast('Unlock the vault first'); go('vault'); break; }
          if (confirm('Remove the vault? It must be empty. You can set it up again later.')) { await run(() => keep.vaultRemove(), 'Vault removed'); await refresh(); }
          break;
        case 'polNew': policyForm(null); break;
        case 'polEdit': policyForm((state.snap.data.policies || []).find(p => p.id === act.dataset.pid)); break;
        case 'polRenew': renewForm(state.snap.data.policies.find(x => x.id === act.dataset.pid)); break;
        case 'polAddYear': e.preventDefault(); renewForm(state.snap.data.policies.find(x => x.id === act.dataset.pid), true); break;
        case 'polHistRm': { await run(() => keep.removePolicyHistory(act.dataset.pid, act.dataset.hid), 'Deleted'); await refresh(); } break;
        case 'polItems': policyItemsForm((state.snap.data.policies || []).find(p => p.id === act.dataset.pid)); break;
        case 'polDel': { const ok = await run(() => keep.deletePolicy(act.dataset.pid)); if (ok) { toast('Policy deleted'); await refresh(); } break; }
        case 'abFolder': { const f = await run(() => keep.chooseBackupFolder()); if (f) { $('#abFolder').value = f; } break; }
        case 'abSave':
          await run(() => keep.setAutoBackup({ enabled: $('#abOn').checked, folder: $('#abFolder').value, every: $('#abEvery').value, keep: $('#abKeep').value }), 'Backup settings saved');
          await refresh(); break;
        case 'abNow': {
          if ($('#abFolder').value !== (state.snap.data.settings.autoBackup.folder || '')) await run(() => keep.setAutoBackup({ folder: $('#abFolder').value }));
          act.disabled = true; act.textContent = 'Backing up…';
          try { await run(() => keep.backupNow(), '✓ Backup made'); } catch (_) {}
          await refresh(); break;
        }
        case 'theme': await keep.setTheme(act.dataset.theme); await refresh(); break;
        case 'zoom': await keep.setZoom(Number(act.dataset.f)); await refresh(); break;
        case 'motion': lsSet('motion', act.dataset.m); applyMotion(); render(); break;
        case 'colour': lsSet('colour', act.dataset.v); applyColour(); render(); break;
        case 'claimSel': claimForm([...state.sel]); break;
        case 'labelsSel': labelsForm([...state.sel]); break;
        case 'bulkSel': bulkForm([...state.sel]); break;
        case 'labelOne': labelsForm([a.id]); break;
        case 'pickParts': partsForm(a); break;
        case 'addValuation': valuationForm(a); break;
        case 'rmValuation': { await run(() => keep.removeValuation(a.id, act.dataset.vid), 'Deleted'); await refresh(); } break;
        case 'bcLookup': barcodeLookup(a); break;
        case 'bTab': e.preventDefault(); openPage('budget:' + act.dataset.t); break;
        case 'sTab': state.stab = act.dataset.t; { const sc = 0; render(); $('#view').scrollTop = sc; } break;
        case 'bMonth': state.bm = shiftMonth(state.bm || nowKey(), Number(act.dataset.n)); state.bPick = new Set(); render(); break;
        case 'bImport': await bankImportForm(); break;
        case 'bImportGo': go('budget'); await bankImportForm(); break;
        case 'bCats': budgetCatsForm(); break;
        case 'bRules': budgetRulesForm(); break;
        case 'bImports': budgetImportsForm(); break;
        case 'bCatTx': e.preventDefault(); state.btab = 'tx'; state.bchip = ''; state.bc = act.dataset.cat; state.bAll = false; render(); break;
        case 'bAskYes': { const q = state.bAsk; state.bAsk = null; const n = await run(() => keep.budgetTxCategory([q.id], q.cat, q.text)); await refresh(); toast(`✓ Rule saved${n > 1 ? `: ${n} transactions now in ${(bcat(q.cat) || {}).name}` : ''}`, 4000); break; }
        case 'bAskNo': state.bAsk = null; render(); break;
        case 'bOpenRegular': state.btab = 'regular'; go('budget'); { const r = bdata().regular.find(x => x.id === act.dataset.id); if (r) regularForm(r); } break;
        case 'navHide': setNavHidden(act.dataset.key, true); toast(`"${act.dataset.label}" hidden. Settings → Sections and pages to show it again.`, 4000); break;
        case 'navHow': toast('Hold the mouse button down on a section for a moment, then drag it up or down.', 4500); break;
        case 'navReset': resetNavLayout(); render(); toast('✓ Sidebar back to the standard order, everything showing', 3000); break;
        case 'bGoalNew': goalForm(null); break;
        case 'bSettings': e.preventDefault(); budgetSettingsForm(); break;
        case 'bReview': { const a = act.dataset.a; if (a === 'cancel' && !confirm('Have you cancelled it with the company? This takes it out of your plan from today and counts the saving.')) break; await run(() => keep.budgetReview(act.dataset.id, a), a === 'cancel' ? '✓ Taken out of your plan, saving counted' : '✓ Kept'); await refresh(); break; }
        case 'bDismiss': await run(() => keep.budgetDismiss(act.dataset.key)); await refresh(); break;
        case 'bMadeNew': e.preventDefault(); madeForm(); break;
        case 'bMadeDel': await run(() => keep.budgetSavingMadeRemove(act.dataset.id)); await refresh(); break;
        case 'bLeftGoal': e.preventDefault(); goalForm({ name: 'Rainy day fund', target: Number(act.dataset.amt) * 6, notes: 'Started from the money left over each month.' }); break;
        case 'bCutGoal': goalForm({ name: 'Saved from ' + act.dataset.name, target: Number(act.dataset.amt), by: new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10), notes: `Half as often at ${act.dataset.name}.` }); break;
        case 'bSetLimit': { const cats = bdata().categories.map(c => Object.assign({}, c, c.id === act.dataset.cat ? { limit: Number(act.dataset.amt) } : {})); await run(() => keep.budgetCategories(cats), '✓ Limit set'); await refresh(); break; }
        case 'bCatTable': e.preventDefault(); state.bCatTable = !state.bCatTable; render(); break;
        case 'bOtherNew': otherForm(null); break;
        case 'bOtherEdit': otherForm(bdata().other.find(o => o.id === act.dataset.id)); break;
        case 'bDebtNew': debtForm(null); break;
        case 'bDebtEdit': debtForm(bdata().debts.find(d => d.id === act.dataset.id)); break;
        case 'bBelongings': e.preventDefault(); await run(() => keep.budgetSettings({ belongings: (bdata().settings || {}).belongings === false })); await refresh(); break;
        case 'bSplit': splitForm(bdata().transactions.find(t => t.id === act.dataset.id)); break;
        case 'acctColour': { const m = lsGet('acctColours', {}), k = act.dataset.acct, others = Object.entries(m).filter(([x]) => x !== k).map(([, v]) => v);
          let n = m[k] === undefined ? 0 : m[k]; for (let i = 0; i < ACCT_COLOURS.length; i++) { n = (n + 1) % ACCT_COLOURS.length; if (!others.includes(n)) break; } // the next colour no other account has
          m[k] = n; lsSet('acctColours', m); render(); break; }
        case 'bAcctTx': e.preventDefault(); state.bacct = act.dataset.acct || ''; state.bchip = ''; state.bc = ''; state.bq = ''; state.bPick = new Set(); openPage('budget:tx'); break;
        case 'bStatementRem': state.btab = 'today'; if (state.view !== 'budget') go('budget'); fire('bImport'); break;
        case 'bTxEdit': e.preventDefault(); txEditForm(bdata().transactions.find(x => x.id === act.dataset.id)); break;
        case 'bTxDelOne': if (confirm('Delete this transaction? (Ctrl+Z undoes it for a minute.)')) { closeModal(); await run(() => keep.budgetTxDelete([act.dataset.id]), 'Deleted'); await refresh(); } break;
        case 'bTidyNames': { const l = await run(() => keep.budgetTidyNames(true)); if (l) { toast(`✓ ${l.length} name${l.length === 1 ? '' : 's'} tidied`); await refresh(); } break; }
        case 'bExport': { const ids = budgetTxList().map(t => t.id); if (!ids.length) { toast('There are no transactions in the list.'); break; } const r = await run(() => keep.budgetExport(ids, act.dataset.f)); if (r) toast(`✓ ${r.count} transaction${r.count === 1 ? '' : 's'} exported`); break; }
        case 'bIe': ieForm(); break;
        case 'bPendingNo': e.preventDefault(); await run(() => keep.budgetPendingDismiss()); await refresh(); toast('They\'re still in Documents if you want them later.'); break;
        case 'bSearchTx': e.preventDefault(); state.bq = state.gq || ''; state.bAll = true; state.bchip = ''; state.bc = ''; state.bacct = ''; openPage('budget:tx'); break;
        case 'calMove': { const c = state.cal, n = +act.dataset.n; if (!n) { c.day = calToday(); c.month = c.day.slice(0, 7); } else if (c.mode === 'week') { const d = new Date(c.day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 7 * n); c.day = isoD(d); c.month = c.day.slice(0, 7); } else { const d = new Date(c.month + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n); c.month = isoD(d).slice(0, 7); c.day = c.month + '-01'; } c.events = null; c.key = ''; render(); break; }
        case 'calMode': { const c = state.cal; c.mode = act.dataset.m; lsSet('calMode', c.mode); c.month = c.day.slice(0, 7); c.events = null; c.key = ''; render(); break; }
        case 'calSlot': { { const ch = e.target.closest('.calchip'); if (ch) { if (ch.dataset.open) go('item', { itemId: ch.dataset.open, tab: 'overview' }); break; } } const r = act.getBoundingClientRect(), m = HOUR0 * 60 + Math.floor((e.clientY - r.top) / HPX * 2) * 30, hh = (x) => String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
          apptForm({ date: act.dataset.d, time: hh(m), endTime: hh(Math.min(23 * 60 + 30, m + 60)), remind: true }); break; }
        case 'calDay': { const ch = e.target.closest('.calchip'); if (ch) { if (ch.dataset.open) go('item', { itemId: ch.dataset.open, tab: 'overview' }); break; } } state.cal.day = act.dataset.d; render(); break;
        case 'calKind': { const c = state.cal, k = act.dataset.k; c.hide = act.checked ? c.hide.filter(x => x !== k) : [...c.hide, k]; lsSet('calHide', c.hide); render(); break; }
        case 'calIcs': calIcsForm(); break;
        case 'calPrint': { const c = state.cal; await run(() => keep.calendarPdf({ mode: c.mode, day: c.mode === 'week' ? c.day : c.month + '-01', kinds: Object.keys(CAL_KINDS).filter(k => !c.hide.includes(k)) })); break; }
        case 'apptNew': apptForm(null, act.dataset.d); break;
        case 'cmpPick': cmpPick(act.dataset.id); break;
        case 'pcFind': closeMenus(); await pcFind(); break;
        case 'weekPlan': await aiWindow('Your week', 'week', {}); break;
        case 'envForm': closeMenus(); envForm({ entryId: act.dataset.id }); break;
        case 'pcfPlace': { const p = await keep.scanPickPlace(); if (!p) break; const f = state.pcf; const fm = $('#pcfForm');
          if (fm) { f.places.forEach((x, i) => { x.on = fm.querySelector(`input[name=pl][value="${i}"]`).checked; }); f.types.forEach(t => { t.on = fm.querySelector(`input[name=ty][value="${t.k}"]`).checked; }); }
          if (!f.places.some(x => x.path === p)) f.places.push({ label: p.split(/[\\/]/).filter(Boolean).pop() || p, path: p, on: true, note: '' }); pcFindStart(); break; }
        case 'pcfStop': await keep.scanStop(); break;
        case 'pcfBack': pcFindStart(); break;
        case 'pcfHide': state.pcf.hideHave = act.checked; pcFindResults(); break;
        case 'pcfOpen': { const o = state.pcf.open; if (o.has(act.dataset.f)) o.delete(act.dataset.f); else o.add(act.dataset.f); pcFindResults(); break; }
        case 'pcfTick': { const t = state.pcf.tick; if (act.checked) t.add(act.dataset.p); else t.delete(act.dataset.p); pcFindResults(); break; }
        case 'pcfTickFolder': { const f = state.pcf; for (const x of f.res.files.filter(x => x.folder === act.dataset.f && !(f.hideHave && x.have))) { if (act.checked) f.tick.add(x.path); else f.tick.delete(x.path); } pcFindResults(); break; }
        case 'pcfAll': { const f = state.pcf; for (const x of f.res.files.filter(x => !(f.hideHave && x.have))) { if (act.dataset.on) f.tick.add(x.path); else f.tick.delete(x.path); } pcFindResults(); break; }
        case 'pcfAdd': { const f = state.pcf, paths = f.res.files.filter(x => f.tick.has(x.path) && !(f.hideHave && x.have)).map(x => x.path); if (!paths.length) break;
          openModal(`<div class="dialog narrow"><div class="dh"><h2>${icon('plus')}Adding…</h2></div><div class="db"><p id="pcfProg" class="shimmer">Adding ${paths.length} files…</p><p class="faint small">OpenSafe reads the words in each one afterwards, in the background.</p></div></div>`);
          let r; try { r = await keep.scanAdd(paths); } catch (err) { closeModal(); toast('⚠ ' + String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); break; }
          closeModal(); await refresh(); go('folders');
          toast(`✓ Added ${r.added} file${r.added === 1 ? '' : 's'}${r.errors.length ? `; ${r.errors.length} couldn't be added` : ''}`, 6000);
          if (r.errors.length) openModal(`<div class="dialog"><div class="dh"><h2>Some files weren't added</h2></div><div class="db"><ul>${r.errors.slice(0, 40).map(x => `<li>${esc(x)}</li>`).join('')}</ul></div><div class="df"><button class="btn primary" data-action="close">OK</button></div></div>`);
          break; }
        case 'readLetter': { closeMenus(); const r = await run(() => keep.libReadText(act.dataset.id)); if (!r) break;
          if (!r.text.trim()) { toast('OpenSafe hasn\'t read any words in this one yet.'); break; }
          await readAloud(r.title, `${r.title}${r.from ? '. From ' + r.from : ''}.\n${r.text}`); break; }
        case 'readPause': { const st = window.ReadAloud.state(); if (st.paused) window.ReadAloud.resume(); else window.ReadAloud.pause(); break; }
        case 'readStop': window.ReadAloud.stop(); break;
        case 'ctTimeline': state.ctCase = ''; state.ctTl = null; go('contact', { ctName: act.dataset.name }); break;
        case 'ctCase': state.ctCase = act.dataset.case; render(); break;
        case 'cmpOpen': closeModal(); await cmpLoad(act.dataset.a, act.dataset.b); break;
        case 'cmpSwap': if (state.cmp && state.cmp.data) cmpPick(state.cmp.data.b.id); break;
        case 'cmpSame': state.cmp.same = act.checked; render(); break;
        case 'cmpAi': { const d = state.cmp && state.cmp.data; if (d) await aiWindow(`What changed: ${d.a.title} → ${d.b.title}`, 'compare', { a: d.a.id, b: d.b.id }); break; }
        case 'apptSuggest': {
          // keep what's typed in the form first
          const f = $('#apForm'); if (f) { const el = f.elements; try { await keep.apptSave({ id: act.dataset.id, libraryId: ((state.snap.data.appointments || []).find(x => x.id === act.dataset.id) || {}).libraryId, title: el.title.value, date: el.date.value, time: el.time.value, endTime: el.endTime.value, where: el.where.value, caseName: el.caseName.value, notes: el.notes.value, questions: el.questions.value, bring: el.bring.value, remind: el.remind.checked }); } catch (err) { $('#apErr').textContent = String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); break; } await refresh(); }
          apptSuggestForm(act.dataset.id); break;
        }
        case 'apptPack': { const a = (state.snap.data.appointments || []).find(x => x.id === act.dataset.id); if (a) packForm(a); break; }
        case 'apptFromLetter': apptForm({ date: act.dataset.d, title: act.dataset.t, libraryId: act.dataset.lib, caseName: (libEntry(act.dataset.lib) || {}).caseName || '', remind: true }); break;
        case 'apptEdit': e.preventDefault(); { const a = (state.snap.data.appointments || []).find(x => x.id === act.dataset.id); if (a) apptForm(a); } break;
        case 'apptDelete': if (confirm('Delete this appointment?')) { closeModal(); await run(() => keep.apptDelete(act.dataset.id), 'Appointment deleted'); await refresh(); } break;
        case 'awNew': awardForm(null); break;
        case 'awEdit': e.preventDefault(); awardForm((state.snap.data.awards || []).find(x => x.id === act.dataset.id)); break;
        case 'awDelete': if (confirm('Delete this award? (Its payments stay in Transactions.)')) { closeModal(); await run(() => keep.awardDelete(act.dataset.id), 'Award deleted'); await refresh(); } break;
        case 'awFromRegular': { const r = bdata().regular.find(x => x.id === act.dataset.id); if (r) awardForm(null, { name: r.name, amount: r.amount, every: ['week', '2weeks', '4weeks', 'month', 'quarter', 'year'].includes(r.every) ? r.every : 'month', match: r.match, firstPay: r.next, regularId: r.id, payer: /dwp|pip|universal credit|esa|carer/i.test(r.name) ? 'DWP' : /veterans|afcs|gip|afps|spva/i.test(r.name) ? 'Veterans UK' : '', type: /pension|afps|edp/i.test(r.name) ? 'Pension' : /afcs|gip/i.test(r.name) ? 'Compensation' : 'Benefit' }); break; }
        case 'awTx': e.preventDefault(); state.bq = act.dataset.q; state.bAll = true; state.bchip = ''; state.bc = ''; state.bacct = ''; openPage('budget:tx'); break;
        case 'apUndo': { const ids = String(act.dataset.ids || '').split(',').filter(Boolean); const n = await run(() => keep.autopilotUndo(ids)); if (n) toast(`✓ Undone${n > 1 ? ` (${n} things)` : ''}`); await refresh(); if ($('#apAllBody')) apAllDialog(); break; }
        case 'apSeen': lsSet('apSeenAt', act.dataset.at || new Date().toISOString()); render(); break;
        case 'apAll': apAllDialog(); break;
        case 'apSettings': closeModal(); state.stab = 'ai'; go('settings'); setTimeout(() => { const c = $('#apStep'); if (c) c.scrollIntoView({ block: 'center' }); }, 300); break;
        case 'ibDone': await run(() => keep.inboxDone([act.dataset.id]), '✓ Done: it stays in Documents'); await refresh(); break;
        case 'ibAllDone': if (confirm(`Mark all ${inboxList().length} letters done? They stay in Documents.`)) { await run(() => keep.inboxDone(inboxList().map(x => x.id)), '✓ Inbox cleared'); await refresh(); } break;
        case 'ibAppt': { const e = libEntry(act.dataset.id), a = e && e.prep && e.prep.appointment; if (!a) break;
          apptForm({ title: a.what || e.title, date: a.date, time: a.time, endTime: a.endTime, where: a.where, caseName: e.caseName || e.prep.caseName || '', libraryId: e.id, remind: true }); break; }
        case 'ibRemind': await run(() => keep.libSave({ id: act.dataset.id, actBy: act.dataset.d }), '✓ Reminder set'); await refresh(); break;
        case 'ibCase': await run(() => keep.libSave({ id: act.dataset.id, caseName: act.dataset.case }), `✓ Put in ${act.dataset.case}`); await refresh(); break;
        case 'ibReread': e.preventDefault(); await run(() => keep.inboxReread(act.dataset.id), 'The secretary will read it again'); await refresh(); break;
        case 'ibReply': { const d = await run(() => keep.letterDraft(act.dataset.id)); if (d) letterForm(d, null); break; }
        case 'ibDraft': { const en = libEntry(act.dataset.id); if (!en || !en.prep || !en.prep.draft) break; const d = await run(() => keep.letterDraft(en.id)); if (!d) break; d.letter.body = String(en.prep.draft).replace(/^\s*dear [^\n]*\n+/i, '').replace(/\n+\s*yours (sincerely|faithfully)[\s\S]*$/i, '').trim(); letterForm(d, null); toast('The draft is in the letter. Check every fact and fill in anything in [square brackets] before sending.', 7000); break; }
        case 'bAiCats': aiCatsDialog(); break;
        case 'callPrep': callPrepDialog({ caseName: act.dataset.case || '', who: act.dataset.who || '' }); break;
        case 'cpOpen': e.preventDefault(); closeModal(); go('libitem', { libId: act.dataset.lib }); toast(state.callSheet && state.callSheet.caseName ? 'To see the call sheet again: the case\'s Secretary menu → Show the last call sheet' : 'To see the call sheet again: their contact page → Show the last call sheet', 4000); break;
        case 'cpShow': callSheetShow(); break;
        case 'cpCopy': try { await navigator.clipboard.writeText(callSheetText(state.callSheet)); toast('✓ Copied'); } catch (_) { toast('Couldn\'t copy'); } break;
        case 'cpLog': { const r = state.callSheet; if (!r) break; closeModal(); libForm({ kind: 'document', docType: 'Phone call', title: '', from: r.who, caseName: r.caseName || '', docDate: new Date().toISOString().slice(0, 10), ref: (r.references[0] || {}).value || '', actBy: '', tags: [], notes: callSheetText(r), call: { direction: 'out', time: '' } }, true); break; }
        case 'acStop': if (state.aiCatsJob) keep.aiCancel(state.aiCatsJob); state.aiCatsJob = null; closeModal(); break;
        case 'txfClearAll': state.bq = ''; state.bc = ''; state.bchip = ''; state.bacct = ''; state.txf = {}; lsSet('txFilters', {}); render(); break;
        case 'txAllMonths': state.bAll = true; render(); break;
        case 'txLatest': state.bm = act.dataset.m; render(); break;
        case 'txSort': lsSet('txSort', act.dataset.by); { const sc = $('#view').scrollTop; render(); $('#view').scrollTop = sc; } break;
        case 'txfToggle': state.txfOpen = !state.txfOpen; { const sc = $('#view').scrollTop; render(); $('#view').scrollTop = sc; } break;
        case 'txfClear': state.txf = {}; lsSet('txFilters', {}); { const sc = $('#view').scrollTop; render(); $('#view').scrollTop = sc; } toast('Filters cleared'); break;
        case 'bChip': state.bchip = act.dataset.v || ''; if (state.bchip === 'none') state.bc = ''; state.bPick = new Set(); openPage('budget:tx'); break;
        case 'bLimitsFromUsual': { const H = bCalc().habits, u = Object.fromEntries(((H && H.categories) || []).map(r => [r.id, r.usual])); const cats = bdata().categories.map(c => Object.assign({}, c, c.kind === 'spend' && !c.limit && (u[c.id] || 0) >= 2000 ? { limit: Math.ceil(u[c.id] / 500) * 500 } : {})); await run(() => keep.budgetCategories(cats), '✓ Limits set: change any of them here'); await refresh(); break; }
        case 'bTipHide': await run(() => keep.budgetTipHide(act.dataset.key), 'Hidden for three months'); await refresh(); break;
        case 'bAiMoney': aiWindow('Ideas for saving more', 'money', {}); break;
        case 'bAiMoneyAsk': { const q = await promptText('Ask about my spending', 'Your question', '', []); if (q && q.trim()) aiWindow('Spending: ' + q.trim(), 'money', { q: q.trim() }); break; }
        case 'bFoundIgnore': await run(() => keep.budgetIgnoreFound(act.dataset.key)); await refresh(); break;
        case 'bFoundAdd': { const f = bCalc().found || []; const pick = [...document.querySelectorAll('[data-found]')].filter(x => x.checked).map(x => f[Number(x.dataset.found)]).filter(Boolean);
          if (!pick.length) break;
          const n = await run(() => keep.budgetAddFound(pick.map(x => ({ kind: x.kind, name: x.name, amount: x.amount, every: x.every, next: x.next, match: x.match, categoryId: (document.querySelector(`[data-foundcat="${f.indexOf(x)}"]`) || {}).value ?? x.categoryId }))));
          await refresh(); toast(`✓ Added ${n}`); break; }
        case 'bGoalEdit': goalForm(bdata().goals.find(g => g.id === act.dataset.id)); break;
        case 'bGoalMoney': goalMoneyForm(bdata().goals.find(g => g.id === act.dataset.id)); break;
        case 'bGoalMoneyDel': { const gid = act.dataset.id; await run(() => keep.budgetGoalMoneyRemove(gid, act.dataset.mid)); await refresh(); goalForm(bdata().goals.find(g => g.id === gid)); break; }
        case 'bSelGoal': goalPickForm([...state.bPick]); break;
        case 'bGoMonth': e.preventDefault(); state.bm = act.dataset.m; state.btab = 'overview'; render(); break;
        case 'bRegNew': regularForm(null, act.dataset.kind); break;
        case 'bRegEdit': regularForm(bdata().regular.find(r => r.id === act.dataset.id)); break;
        case 'bSelNone': state.bPick = new Set(); render(); break;
        case 'bSelDel': { const ids = [...state.bPick]; { await run(() => keep.budgetTxDelete(ids), 'Deleted'); state.bPick = new Set(); await refresh(); } break; }
        case 'bSelProject': {
          const ids = [...state.bPick], ps = state.snap.data.projects || [];
          openModal(`<form class="dialog narrow" id="txProjForm"><div class="dh"><h2>${icon('flag')}Add to a project</h2></div><div class="db"><p class="muted" style="margin-top:0">${ids.length} payment${ids.length === 1 ? '' : 's'}. They'll count as Spent on the project's Budget &amp; notes.</p>
            <label class="f s3">Project<select name="p">${ps.filter(x => x.status !== 'Done').concat(ps.filter(x => x.status === 'Done')).map(x => opt(x.id, x.name + (x.status === 'Done' ? ' (done)' : ''), '')).join('')}<option value="">None: take them off a project</option></select></label></div>
            <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
          $('#txProjForm').onsubmit = async (ev) => { ev.preventDefault(); const id = ev.target.elements.p.value; closeModal(); const n = await run(() => keep.budgetTxProject(ids, id), id ? `✓ Added to ${(projOf(id) || {}).name}` : 'Taken off the project'); if (n !== undefined) { state.bPick = new Set(); await refresh(); } };
          break;
        }
        case 'bSelCase': { const ids = [...state.bPick]; const name = await promptText('Add to a case', 'Case name (leave blank to take them off a case)', '', (state.snap.data.libCases || []).map(c => c.name)); if (name === null || name === undefined) break; await run(() => keep.budgetTxCase(ids, name.trim()), name.trim() ? `✓ Added to ${name.trim()}` : 'Taken off the case'); state.bPick = new Set(); await refresh(); break; }
        case 'bRuleDel': await run(() => keep.budgetRuleDelete(act.dataset.text)); await refresh(); budgetRulesForm(); break;
        case 'bShiftYears': { const id = act.dataset.id, sp = (() => { const ds = bdata().transactions.filter(t => t.importId === id).map(t => t.date).sort(); return ds.length ? [ds[0], ds[ds.length - 1], ds.length] : null; })(); if (!sp) break;
          const y0 = +sp[0].slice(0, 4), now = new Date().getFullYear();
          openModal(`<form class="dialog narrow" id="shyForm"><div class="dh"><h2>Change the year</h2></div><div class="db">
            <p class="s3" style="margin:0">These ${sp[2]} transactions are dated <b>${ukDate(sp[0])}</b> to <b>${ukDate(sp[1])}</b>. Choose the year the first one should be in; every date moves by the same number of years. Categories, notes and splits stay.</p>
            <label class="f">The first one is in<select name="y">${Array.from({ length: 12 }, (_, k) => now + 1 - k).map(y => `<option value="${y}" ${y === y0 ? 'selected' : ''}>${y}</option>`).join('')}</select></label><div class="err s3" id="shyErr"></div></div>
            <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Move them</button></div></form>`);
          $('#shyForm').onsubmit = async (ev) => { ev.preventDefault(); const d = +ev.target.elements.y.value - y0; if (!d) { closeModal(); budgetImportsForm(); return; }
            try { const n = await keep.budgetShiftYears(id, d); await refresh(); budgetImportsForm(); toast(`✓ Moved ${n} transaction${n === 1 ? '' : 's'} ${Math.abs(d)} year${Math.abs(d) === 1 ? '' : 's'} ${d > 0 ? 'later' : 'earlier'}`); } catch (e) { $('#shyErr').textContent = e.message; } };
          break; }
        case 'bUndo': { const n = await run(() => keep.budgetUndo(act.dataset.id)); await refresh(); budgetImportsForm(); toast(`Removed ${n} transaction${n === 1 ? '' : 's'}`); break; }
        case 'kinOpen': { const d = await run(() => keep.kinInfo()); if (d) kinForm(d); break; }
        case 'watchChoose': { const st = await run(() => keep.watchChoose(act.dataset.kind)); if (st) toast(`✓ Watching that folder for ${st.kind === 'data' ? 'Emails' : 'Documents'}`, 4000); await refresh(); break; }
        case 'watchStop': await run(() => keep.watchStop(), 'Stopped watching the folder'); await refresh(); break;
        case 'summaryShow': { const t = await run(() => keep.summaryText()); if (t !== undefined) { await keep.summaryShow().catch(() => {}); toast('This week: ' + t.replace(/\n/g, ' · '), 7000); } break; }
        case 'remIcs': { const res = await run(() => keep.remindersIcs()); if (res) icsDone(res); break; }
        case 'newsOpen': lsSet('seenVersion', state.snap.version); go('help'); break;
        case 'newsHide': lsSet('seenVersion', state.snap.version); render(); break;
        case 'helpGuide': await run(() => keep.openGuide()); break;
        case 'checksReset': if (confirm('Clear all the ticks and notes?')) { lsSet('checks', {}); lsSet('checkNotes', {}); render(); } break;
        case 'checksCopy': {
          const d = lsGet('checks', {}), notes = lsGet('checkNotes', {});
          const text = [`OpenSafe ${state.snap.version} — checks on my own devices`, ...CHECKS.map(([id, , title]) => `${d[id] ? '[x]' : '[ ]'} ${title}${notes[id] ? ' — ' + notes[id] : ''}`)].join('\n');
          await run(() => keep.copyPlain(text), '✓ Copied. Paste it into a message.'); break;
        }
        case 'syncChoose': { const st = await run(() => keep.syncChoose()); if (st) toast(st.lastError ? st.lastError : '✓ Keeping in step through that folder', 4500); await refresh(); break; }
        case 'syncNow': { act.disabled = true; const st = await run(() => keep.syncNow()); if (st && !st.lastError) toast('✓ ' + (st.dirty ? 'Copying…' : 'In step')); await refresh(); break; }
        case 'syncResolve': await run(() => keep.syncResolve()); await refresh(); break;
        case 'syncStop': if (confirm('Stop keeping this PC in step with the shared folder?\n\nNothing is deleted: this PC keeps its inventory, and the copy in the folder stays there.')) { await run(() => keep.syncStop(), 'Stopped. This PC no longer uses the shared folder.'); await refresh(); } break;
        case 'phoneView': {
          const pass = $('#pvPass').value;
          if (pass.length < 6) { toast('Use a passphrase of at least 6 characters'); break; }
          act.disabled = true; act.textContent = 'Preparing…';
          try { const r = await run(() => keep.phoneView(pass, $('#pvVault') && $('#pvVault').checked, $('#pvBig') && $('#pvBig').checked, $('#pvMan') && $('#pvMan').checked)); if (r) toast(`✓ Saved ${r.count} items${r.docs ? ` and ${r.docs} document${r.docs === 1 ? '' : 's'} (${r.pages} pages)` : ''} (${r.kb >= 2048 ? (r.kb / 1024).toFixed(1) + ' MB' : r.kb + ' KB'}). Send that file to your phone.`, 6000); } catch (_) {}
          act.disabled = false; act.textContent = 'Save inventory for phone…'; $('#pvPass').value = ''; break;
        }
        case 'claimOne': claimForm([a.id]); break;
        case 'selClear': state.sel.clear(); render(); break;
        case 'ocr': readReceipt(a, act.dataset.file); break;
        case 'moreMenu': toggleMenu(act); break;
        case 'sell': sellForm(a); break;
        case 'lsCopyTitle': await run(() => keep.copyPlain($('#lsTitle').value), 'Title copied'); break;
        case 'lsCopyText': await run(() => keep.copyPlain($('#lsText').value), 'Description copied'); break;
        case 'lsPhotos': { const n = await run(() => keep.listingPhotos(a.id)); if (n) toast(`✓ ${n} photo${n === 1 ? '' : 's'} saved`); break; }
        case 'tripNew': tripForm(null); break;
        case 'setLF': { e.stopPropagation(); closeMenus(); state.lf[act.dataset.f] = act.dataset.v; state.lfSaved = ''; render(); break; }
        case 'ssOpen': { const x = (state.snap.data.savedSearches || []).find(y => y.id === act.dataset.id); if (!x) break;
          state.lf = Object.assign({ sort: 'added' }, x.f, { q: x.q || '' }); state.lfSaved = x.id; state.libHits = null;
          if (x.q) { const r = await keep.libSearch(x.kind, x.q).catch(() => []); state.libHits = new Map(r.map(h => [h.id, h.snippet])); }
          render(); break; }
        case 'ssClear': state.lf = { sort: state.lf.sort || 'added' }; state.lfSaved = ''; state.libHits = null; render(); break;
        case 'ssDel': { const x = (state.snap.data.savedSearches || []).find(y => y.id === act.dataset.id); if (!x || !confirm(`Delete the saved search "${x.name}"? Nothing else is deleted.`)) break;
          await run(() => keep.searchDelete(x.id), 'Saved search deleted'); if (state.lfSaved === x.id) state.lfSaved = ''; await refresh(); break; }
        case 'ssSave': { const kind = (LIB[state.view] || {}).kind || 'document', f = state.lf;
          const guess = [f.q && `"${f.q}"`, f.from, f.caseName === '(none)' ? 'not in a case' : f.caseName, f.type, f.tag, { '30d': 'last 30 days', '90d': 'last 3 months', year: 'this year', lastyear: 'last year', '12m': 'last 12 months' }[f.when], f.sent === 'waiting' ? 'waiting for a reply' : f.sent === 'sent' ? 'sent' : ''].filter(Boolean).join(', ');
          openModal(`<form class="dialog narrow" id="ssForm"><div class="dh"><h2>Save this search</h2></div><div class="db"><label class="f s3">Name<input name="name" maxlength="80" required value="${esc(guess.slice(0, 80))}"></label><p class="s3 faint small" style="margin:0">It's run again each time you open it, so it always shows what matches now.</p><div class="err s3" id="ssErr"></div></div><div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
          $('#ssForm').onsubmit = async (ev) => { ev.preventDefault(); try { const x = await keep.searchSave({ name: ev.target.elements.name.value, kind, q: f.q || '', f: Object.assign({}, f, { q: undefined }) }); closeModal(); state.lfSaved = x.id; toast('✓ Saved: ' + x.name); await refresh(); } catch (err) { $('#ssErr').textContent = String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''); } };
          break; }
        case 'setF': { e.stopPropagation(); closeMenus(); state.f[act.dataset.f] = act.dataset.v; render(); break; }
        case 'goBin': go('bin'); break;
        case 'srchItems': state.f.q = state.gq; state.f.status = 'all'; go('items'); break;
        case 'srchLib': { const pg = act.dataset.page; state.lfPage = pg; state.lf = { sort: 'added', q: state.gq }; state.libHits = new Map((state.gres ? state.gres.library : []).map(x => [x.id, x.snippet])); go(pg); break; }
        case 'ctxOpen': go('item', { itemId: act.dataset.id, tab: 'overview' }); break;
        case 'ctxEdit': itemForm(asset(act.dataset.id)); break;
        case 'ctxMove': { const ids = JSON.parse(act.dataset.ids); placePicker(ids.length === 1 ? `Move ${(asset(ids[0]) || {}).name}` : `Move ${ids.length} items`, (loc) => moveItemsTo(ids, loc)); break; }
        case 'ctxDup': { const c = await run(() => keep.duplicateAsset(act.dataset.id), 'Copy made – photos and documents are not copied'); if (c) { await refresh(); go('item', { itemId: c.id, tab: 'overview' }); } break; }
        case 'ctxLabel': { const p = await run(() => keep.labels([act.dataset.id], { copies: 1, skip: 0 })); if (p) toast('✓ Label saved. Print at 100% (no "fit to page").', 5000); break; }
        case 'ctxDel': { const x = asset(act.dataset.id); if (x) { const ok = await run(() => keep.deleteAsset(x.id)); if (ok) { toast('Moved to Deleted items. You can restore it for 30 days.', 4500); await refresh(); if (state.itemId === x.id) go('items'); } } break; }
        case 'ctxLinkDoc': linkDocToItem(act.dataset.id); break;
        case 'goReports': go('reports'); break;
        case 'labelsShown': { const ids = filtered().map(x => x.id); if (!ids.length) { toast('No items shown'); break; } state.sel = new Set(ids); render(); setTimeout(() => { const b = $('[data-action=labelsSel]'); if (b) b.click(); }, 50); break; }
        case 'moveSel': { const ids = [...state.sel], loc = act.dataset.loc; const n = await run(() => keep.bulkUpdate(ids, { location: loc })); if (n !== undefined) { toast(`✓ ${ids.length} item${ids.length === 1 ? '' : 's'} moved to ${loc}`, 3500); state.sel.clear(); await refresh(); } break; }
        case 'moveSelNew': newPlaceForm((loc) => { const ids = [...state.sel]; return run(() => keep.bulkUpdate(ids, { location: loc })).then(async (n) => { if (n !== undefined) { toast(`✓ ${ids.length} item${ids.length === 1 ? '' : 's'} moved to ${loc}`, 3500); state.sel.clear(); await refresh(); } }); }); break;
        case 'tripNewGo': go('trips'); tripForm(null); break;
        case 'polNewGo': go('policies'); policyForm(null); break;
        case 'tripEdit': tripForm(state.snap.data.trips.find(t => t.id === state.tripId)); break;
        case 'tripPick': tripPicker(state.snap.data.trips.find(t => t.id === state.tripId)); break;
        case 'tripReset': if (confirm('Untick everything on this list?')) { await run(() => keep.resetTrip(state.tripId)); await refresh(); } break;
        case 'tripDel': { await run(() => keep.deleteTrip(state.tripId), 'Deleted'); state.tripId = null; await refresh(); } break;
        case 'tripExtraRm': await run(() => keep.removeTripExtra(state.tripId, act.dataset.xid)); await refresh(); break;
        case 'useDateHint': await run(() => keep.saveAsset({ id: a.id, purchaseDate: act.dataset.date }), 'Date bought set'); await refresh(); break;
        case 'dismissDateHint': await run(() => keep.dismissDateHint(a.id)); await refresh(); break;
        case 'ocrLabel': readLabel(a, act.dataset.file); break;
        case 'csvPick': { try { const r = await keep.csvPick(); if (r) csvForm(r); } catch (ex) { toast('⚠ ' + ex.message, 8000); } break; }
        case 'importPick': { await run(() => keep.importPick()); await refresh(); break; }
        case 'phoneReset': await run(() => keep.phoneReset()); loadPhone(); break;
        case 'report': { const p = await run(() => keep.exportReport({ includePhotos: $('#rPhotos').checked, includeInactive: $('#rInactive').checked, groupBy: $('#rGroup').value, place: $('#rPlace').value, owner: $('#rOwner') ? $('#rOwner').value : '' })); if (p) toast('Report saved'); break; }
        case 'openLink': e.preventDefault(); await run(() => keep.openItemLink(a.id)); break;
        case 'placeAdd': { const r = await run(() => keep.placePick(act.dataset.place)); if (r && r.added) toast(`✓ ${r.added} file${r.added === 1 ? '' : 's'} added`); if (r && r.errors.length) toast('⚠ ' + r.errors.join(' · '), 7000); await refresh(); break; }
        case 'placeOpen': { const e = state.snap.data.places[act.dataset.place]; if (e) await run(() => keep.openAttachment(e.id, act.dataset.file, act.dataset.name)); break; }
        case 'placeRm': if (confirm('Delete this file from OpenSafe?')) { await run(() => keep.placeRemove(act.dataset.place, act.dataset.fid), 'Deleted'); await refresh(); } break;
        case 'placeLabels': { const places = [...document.querySelectorAll('.plab:checked')].map(i => i.value); if (!places.length) { toast('Tick at least one place'); break; } const p = await run(() => keep.placeLabels(places, { copies: Number($('#plCopies').value), skip: Number($('#plSkip').value) || 0 })); if (p) { closeModal(); toast('✓ Labels saved. Print at 100% (no "fit to page").', 5000); } break; }
        case 'goPlace': e.preventDefault(); state.place = act.dataset.place; { const pp = (state.place || '').split(' / '); for (let i = 1; i < pp.length; i++) fOpen().add(pp.slice(0, i).join(' / ')); fOpen().delete('-' + state.place); fSaveOpen(); } go('places'); break;
        case 'placeSel': state.place = act.dataset.k !== undefined ? act.dataset.k : act.dataset.place; fOpen().delete('-' + state.place); if (state.place) { const pp = state.place.split(' / '); for (let i = 1; i < pp.length; i++) fOpen().add(pp.slice(0, i).join(' / ')); fSaveOpen(); } if (state.view !== 'places') go('places'); else { render(); $('#view').scrollTop = 0; } break;
        case 'fTog': e.stopPropagation(); {
          const k = act.dataset.k, o = fOpen(), cur = state.view === 'places' ? state.place : state.fKey, row = act.closest('.frow');
          if (row && row.getAttribute('aria-expanded') === 'true') { // close it; if you were inside it, you're now on it
            o.delete(k); o.add('-' + k);
            if (fAncestor(k, cur)) { if (state.view === 'places') state.place = k; else state.fKey = k; }
          } else { o.add(k); o.delete('-' + k); }
          fSaveOpen(); render();
        } break;
        case 'fSel': state.fKey = act.dataset.k; fOpen().delete('-' + state.fKey); { const k = state.fKey, F = k.slice(2), pp = F.split(' / '); fOpen().add(k.slice(0, 2)); for (let i = 1; i < pp.length; i++) fOpen().add(k.slice(0, 2) + pp.slice(0, i).join(' / ')); fSaveOpen(); } if (state.view !== 'folders') go('folders'); else { render(); $('#view').scrollTop = 0; } break;
        case 'fNew': fNewForm(act.dataset.k); break;
        case 'fRename': fRenameForm(act.dataset.k); break;
        case 'fRemove': { const k = act.dataset.k; const ok = await run(() => keep.libFolderRemove(k.slice(0, 1) === 'a' ? 'data' : 'document', k.slice(2))); if (ok) { const F = k.slice(2); state.fKey = k.slice(0, 2) + (F.includes(' / ') ? F.split(' / ').slice(0, -1).join(' / ') : ''); await refresh(); toast('✓ Folder removed', 2500); } } break;
        case 'placeNew': placeNewForm(act.dataset.place || ''); break;
        case 'placeRename': placeRenameForm(act.dataset.place); break;
        case 'pDeep': state.pDeep = act.checked; render(); break;
        case 'placeLabelOne': { const p = await run(() => keep.placeLabels([act.dataset.place], { copies: 1, skip: 0 })); if (p) toast('✓ Label saved. Print at 100% (no "fit to page").', 5000); break; }
        case 'placeLabelsMany': placeLabelsForm(state.view === 'places' && state.place ? [state.place] : []); break;
        case 'deleteSel': { const n = await run(() => keep.deleteMany([...state.sel])); if (n) { state.sel.clear(); toast(`${n} item${n === 1 ? '' : 's'} moved to Deleted items`, 4000); await refresh(); } break; }
        case 'findDupes': duplicatesView(); break;
        case 'findDupes2': dupesDialog(act.dataset.scope); break;
        case 'sortDlg': sortDialog(); break;
        case 'caseTab': await planFlush(); state.caseTab = act.dataset.v; render(); if (state.caseTab === 'proof') proofWire(); break;
        case 'proofEdit': { const name = act.dataset.case, list = proofOf(name), p = list.find(x => x.id === act.dataset.id); if (!p) break;
          openModal(`<form class="dialog" id="pfEd"><div class="dh"><h2>Edit the point</h2></div><div class="db"><label class="f s3">The point<input name="text" maxlength="500" required value="${esc(p.text)}"></label><label class="f s3">Notes (why it matters, what's still needed)<textarea name="notes" rows="3" maxlength="2000">${esc(p.notes || '')}</textarea></label></div><div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
          $('#pfEd').onsubmit = async (ev) => { ev.preventDefault(); p.text = ev.target.elements.text.value; p.notes = ev.target.elements.notes.value; closeModal(); await proofPut(name, list, 'Saved'); };
          break; }
        case 'proofMove': { const name = act.dataset.case, list = proofOf(name), i = list.findIndex(x => x.id === act.dataset.id), j = i + Number(act.dataset.n); if (i < 0 || j < 0 || j >= list.length) break; [list[i], list[j]] = [list[j], list[i]]; await proofPut(name, list); break; }
        case 'proofDel': { const name = act.dataset.case, list = proofOf(name); if (!confirm('Delete this point? The letters stay in the case.')) break; await proofPut(name, list.filter(x => x.id !== act.dataset.id), 'Point deleted'); break; }
        case 'proofUnlink': { const name = act.dataset.case, list = proofOf(name), p = list.find(x => x.id === act.dataset.id); if (!p) break; p.links = p.links.filter(l => l.id !== act.dataset.lib); await proofPut(name, list); break; }
        case 'proofUse': { const name = act.dataset.case, list = proofOf(name), p = list.find(x => x.id === act.dataset.id); if (!p) break; p.links.push({ id: act.dataset.lib, quote: act.dataset.q }); await proofPut(name, list, '✓ Linked'); proofWire(); break; }
        case 'proofFind': { const name = act.dataset.case, p = proofOf(name).find(x => x.id === act.dataset.id); if (!p) break;
          state.proofFinds = state.proofFinds || {}; state.proofFinds[p.id] = { loading: true, hits: [] }; render(); proofWire();
          let hits = []; try { hits = await keep.proofFind(name, p.text + (p.notes ? ' ' + p.notes : '')); } catch (_) {}
          state.proofFinds[p.id] = { hits }; render(); proofWire(); break; }
        case 'proofCheck': proofCheckForm(act.dataset.case); break;
        case 'proofFindClose': if (state.proofFinds) delete state.proofFinds[act.dataset.id]; render(); break;
        case 'proofLink': { const name = act.dataset.case, list = proofOf(name), p = list.find(x => x.id === act.dataset.id); if (!p) break;
          const docs = (state.snap.data.library || []).filter(e => (e.caseName || '').toLowerCase() === name.toLowerCase()).sort((a, b) => onDate(b).localeCompare(onDate(a)));
          openModal(`<form class="dialog" id="pfLk"><div class="dh"><h2>Letters that show: ${esc(p.text)}</h2></div><div class="db">
            ${docs.length ? `<div class="rows s3" style="max-height:44vh;overflow:auto">${docs.map(e => `<label class="rowi"><input type="checkbox" name="d" value="${esc(e.id)}" ${p.links.some(l => l.id === e.id) ? 'checked' : ''}><span style="flex:1;min-width:0"><b>${esc(e.title)}</b> <span class="meta">${esc([e.sent ? 'You sent' : e.from, ukDate(onDate(e))].filter(Boolean).join(' · '))}</span></span></label>`).join('')}</div>` : '<p class="s3 meta">Nothing in this case yet.</p>'}
            <label class="f s3">The words that show it (optional, copied from the letter)<textarea name="quote" rows="3" maxlength="700" placeholder="e.g. Your Armed Forces pension of £… a month starts on…"></textarea></label>
            <p class="s3 faint small" style="margin:0">The words go with any letter you tick now that isn't already linked.</p></div>
            <div class="df"><button type="button" class="btn" data-action="close">Cancel</button><button class="btn primary" type="submit">Save</button></div></form>`);
          $('#pfLk').onsubmit = async (ev) => { ev.preventDefault(); const f = ev.target, on = new Set([...f.querySelectorAll('input[name=d]:checked')].map(x => x.value)), q = f.elements.quote.value.trim();
            p.links = p.links.filter(l => on.has(l.id)); for (const id of on) if (!p.links.some(l => l.id === id)) p.links.push({ id, quote: q });
            closeModal(); await proofPut(name, list, 'Saved'); proofWire(); };
          break; }
        case 'caseSumToggle': state.sumOpen = state.sumOpen === false; render(); break;
        case 'ctNew': contactForm({}); break;
        case 'ctEdit': contactForm(state.cv.contacts[Number(act.dataset.i)]); break;
        case 'ctAdd': { const x = state.cv.suggested.filter(c => !(state.cq || '') || c.name.toLowerCase().includes((state.cq || '').toLowerCase()))[Number(act.dataset.i)]; if (x) contactForm({ name: x.name, phone: x.phone, phone2: x.phones[1] ? x.phones[1].number : '', email: x.email, website: x.website, address: x.address, stats: x.stats }); break; }
        case 'ctFill': { const c = state.cv.contacts[Number(act.dataset.i)]; if (!c || !c.fill) break; const v = Object.assign({}, c); for (const [k, val] of Object.entries(c.fill)) if (val && !v[k]) v[k] = val; delete v.fill; delete v.stats; const ok = await run(() => keep.contactSave(v), '✓ Added to the contact'); if (ok) { state.cv = null; await refresh(); } break; }
        case 'ctDelete': if (state.ctEditing && state.ctEditing.id && confirm(`Delete the contact ${state.ctEditing.name}? Their letters stay in Paperwork.`)) { const ok = await run(() => keep.contactDelete(state.ctEditing.id), 'Contact deleted'); if (ok) { closeModal(); state.cv = null; await refresh(); } } break;
        case 'ctLetter': { const d = await run(() => keep.letterDraft('')); if (d) { const k = act.dataset.name.toLowerCase(); d.letter.toName = act.dataset.name; d.letter.toAddress = (d.addresses || {})[k] || ''; d.letter.yourRef = (d.refs || {})[k] || ''; letterForm(d, null); } break; }
        case 'dupOpen': e.preventDefault(); closeModal(); go('libitem', { libId: act.dataset.lib }); break;
        case 'dupLibMerge': {
          const g = state.dupes.lib[Number(act.dataset.g)], k = ($(`input[name="dk-l${act.dataset.g}"]:checked`) || {}).value;
          if (!g || !k) break;
          const r = await run(() => keep.mergeLibEntries(k, g.ids.filter(id => id !== k)));
          if (r) { await refresh(); toast(`✓ Merged${r.filesCopied ? `, ${r.filesCopied} file${r.filesCopied === 1 ? '' : 's'} copied in` : ''}. The others are in Deleted.`, 4000); dupesDialog(state.dupes.scope); }
        } break;
        case 'dupNameMerge': {
          const g = state.dupes.names[Number(act.dataset.g)], into = ($(`input[name="dk-n${act.dataset.g}"]:checked`) || {}).value;
          if (!g || !into) break;
          const n = await run(() => keep.mergeNames(g.kind, into, g.paths.map(p => p.path).filter(p => p !== into)));
          if (n !== undefined) { if (g.kind === 'place') state.place = into; await refresh(); toast(`✓ Put together in ${into}`, 3500); dupesDialog(state.dupes.scope); }
        } break;
        case 'dupNot': { const ok = await run(() => keep.notDuplicate(act.dataset.key)); if (ok) { toast('Won\'t be shown again', 2500); dupesDialog(state.dupes.scope); } } break;
        case 'dupIgnore': { const ok = await run(() => keep.ignoreDuplicates(act.dataset.ids.split(','))); if (ok !== undefined) { toast('Won\'t be shown again', 2500); dupesDialog('all'); } break; }
        case 'dupMerge': { const gi = act.dataset.gi; const keepId = (document.querySelector(`#dupDlg2 input[name=keep${gi}]:checked`) || {}).value; const others = act.dataset.ids.split(',').filter(id => id !== keepId); if (!keepId || !confirm(`Merge ${others.length} item${others.length === 1 ? '' : 's'} into "${asset(keepId).name}"?`)) break; const ok = await run(() => keep.mergeItems(keepId, others), 'Merged'); if (ok !== undefined) { await refresh(); dupesDialog('all'); } break; }
        case 'dupItemOpen': closeModal(); go('item', { itemId: act.dataset.id }); break;
        case 'checkRecalls': { state.recallBusy = '…'; render(); try { const r = await keep.checkRecalls(); toast(r.matches.length ? `⚠ ${r.matches.length} possible recall match${r.matches.length === 1 ? '' : 'es'}` : `✓ No recalls found for ${r.checked} item${r.checked === 1 ? '' : 's'}`, 5000); } catch (ex) { toast('⚠ ' + ex.message, 6000); } state.recallBusy = null; await refresh(); break; }
        case 'openRecall': await run(() => keep.openRecall(act.dataset.link)); break;
        case 'dismissRecall': await run(() => keep.dismissRecall(act.dataset.aid, act.dataset.link)); await refresh(); break;
        case 'showRecalls': openModal(`<div class="dialog"><div class="dh"><h2>Possible product recall</h2></div><div class="db" style="display:block"><p class="muted" style="margin-top:0">Check the exact model, batch or serial range on the GOV.UK page before acting.</p>${recallRows(recallsFor(a.id))}</div><div class="df"><button class="btn" data-action="close">Close</button></div></div>`); break;
        case 'filterOwner': state.f = Object.assign(state.f, { owner: act.dataset.owner, location: '', category: '', status: 'active', gap: '', q: '' }); go('items'); break;
        case 'grabPdf': { const p = await run(() => keep.exportGrab()); if (p) toast('Grab list saved'); break; }
        case 'csv': { const p = await run(() => keep.exportCsv()); if (p) toast('CSV saved'); break; }
        case 'saveDep': { const dep = {}; for (const i of document.querySelectorAll('[data-dep]')) if (i.value.trim()) dep[i.dataset.dep] = i.value.trim(); try { await run(() => keep.updateSettings({ depreciation: dep }), 'Saved'); await refresh(); } catch (_) {} break; }
        case 'saveRem': await run(() => keep.updateSettings({ reminderDays: $('#remDays').value }), 'Saved'); await refresh(); break;
        case 'saveLists': await run(() => keep.setLists($('#catsTa').value.split('\n'), $('#locsTa').value.split('\n')), 'Saved'); await refresh(); break;
        case 'backup': { const p = await run(() => keep.backup()); if (p) toast('Backup saved'); break; }
        case 'restore': { const p = await run(() => keep.restore()); if (p) { toast('Backup restored'); await refresh(); } break; }
        case 'openData': keep.openDataFolder(); break;
        case 'updCheck': state.upd = await keep.checkForUpdates(); renderUpdate(); break;
        case 'updInstall': if ($('#modal').classList.contains('hidden') || confirm('Close your open form and restart now?')) await keep.installUpdate(); break;
        case 'updLater': state.updHidden = true; renderUpdate(); toast('It will install when you close OpenSafe'); break;
      }
      return;
    }
    const open = e.target.closest('[data-open]');
    if (open) { go('item', { itemId: open.dataset.open, tab: open.dataset.opentab || 'overview' }); }
  });

  document.addEventListener('change', async (e) => {
    if (e.target.dataset && e.target.dataset.blimit !== undefined) { // a monthly limit typed on Budgets & goals
      const id = e.target.dataset.blimit, v = Math.round(parseFloat(String(e.target.value).replace(/[£,\s]/g, '')) * 100);
      const cats = bdata().categories.map(c => Object.assign({}, c, c.id === id ? { limit: Number.isFinite(v) && v > 0 ? v : 0 } : {}));
      const ok = await run(() => keep.budgetCategories(cats), Number.isFinite(v) && v > 0 ? '✓ Limit saved' : 'Limit taken off'); if (ok !== undefined) await refresh(); return;
    }
    if (e.target.dataset.f) { state.f[e.target.dataset.f] = e.target.value; render(); }
    if (e.target.id === 'phoneOn') {
      $('#phoneBody').textContent = e.target.checked ? 'Starting…' : 'Stopping…';
      try { await keep.phoneEnable(e.target.checked); } catch (err) { toast('⚠ ' + err.message, 6000); }
      loadPhone();
    }
  });

  let qTimer;
  document.addEventListener('change', async (e) => {
    if (e.target.id === 'tripSel') { state.tripId = e.target.value; render(); return; }
    if (e.target.classList && e.target.classList.contains('tick')) { try { await keep.tickTrip(state.tripId, e.target.dataset.key, e.target.dataset.which, e.target.checked); await refresh(); } catch (ex) { toast('⚠ ' + ex.message); } return; }
    if (e.target.id !== 'bgOn') return;
    try { const on = await keep.bgSet(e.target.checked); state.bg = Object.assign(state.bg || {}, { enabled: on }); toast(on ? '✓ Reminders will keep running when OpenSafe is closed' : 'Reminders now only show when OpenSafe is open'); }
    catch (ex) { e.target.checked = !e.target.checked; toast('⚠ ' + ex.message, 5000); }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'ctQ') { state.cq = e.target.value; const pos = e.target.selectionStart; render(); const b = document.getElementById('ctQ'); if (b) { b.focus(); b.setSelectionRange(pos, pos); } return; }
    if (e.target.dataset && e.target.dataset.check) { const n = lsGet('checkNotes', {}); n[e.target.dataset.check] = e.target.value.slice(0, 500); lsSet('checkNotes', n); return; }
    if (e.target.id === 'q') {
      state.f.q = e.target.value;
      clearTimeout(qTimer);
      qTimer = setTimeout(() => { const pos = e.target.selectionStart; render(); const q = $('#q'); q.focus(); q.setSelectionRange(pos, pos); }, 150);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (vstate.id && e.key === 'Escape' && $('#modal').classList.contains('hidden')) { e.preventDefault(); libViewClose(); return; }
    if (e.key === 'Escape') { $('#lightbox').classList.add('hidden'); if (!state.rk) closeModal(); }
    if ((e.ctrlKey || e.metaKey) && ['=', '+', '-', '_', '0'].includes(e.key)) {
      e.preventDefault();
      const steps = [0.8, 0.9, 1, 1.15, 1.3, 1.45, 1.6], cur = state.snap.zoom || 1;
      const next = e.key === '0' ? 1 : e.key === '-' || e.key === '_' ? [...steps].reverse().find(x => x < cur - 0.01) || 0.8 : steps.find(x => x > cur + 0.01) || 1.6;
      keep.setZoom(next).then(z => { state.snap.zoom = z; toast(`Text size ${Math.round(z * 100)}%`, 1200); if (state.view === 'settings') render(); });
      return;
    }
    const typing = e.target.closest && e.target.closest('input, textarea, select, [contenteditable]');
    const noModal = $('#modal').classList.contains('hidden');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (state.snap && !state.snap.locked) { closeMenus(); if (noModal) palette(); } return; }
    if (e.key === '?' && !typing && !e.ctrlKey && !e.altKey && state.snap && !state.snap.locked && !$('#palette')) { e.preventDefault(); shortcutsHelp(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !noModal) { // save the open form
      const form = $('#modal form'); if (form) { e.preventDefault(); if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true })); }
      return;
    }
    if (e.altKey && !e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !typing && noModal && state.snap && !state.snap.locked && !vstate.id) { e.preventDefault(); if (e.key === 'ArrowLeft') navBack(); else navFwd(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && /^[1-5]$/.test(e.key) && noModal && state.snap && !state.snap.locked) { e.preventDefault(); const h = HUBS[Number(e.key) - 1]; if (h) openHub(h.id); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i' && noModal && state.snap && !state.snap.locked) { e.preventDefault(); go('budget'); fire('bImport'); return; }
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.target.closest && e.target.closest('#nav > button')) { e.preventDefault(); navKeyMove(e.target.closest('#nav > button'), e.key === 'ArrowUp' ? -1 : 1); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && $('#modal').classList.contains('hidden')) { e.preventDefault(); itemForm(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); if (state.view !== 'items') go('items'); setTimeout(() => $('#q') && $('#q').focus(), 0); }
  });

  // the mouse's side buttons: back and forward
  window.addEventListener('mouseup', (e) => {
    if (e.button !== 3 && e.button !== 4) return;
    if (!state.snap || state.snap.locked || !$('#modal').classList.contains('hidden') || vstate.id) return;
    e.preventDefault(); if (e.button === 3) navBack(); else navFwd();
  });
  window.addEventListener('resize', () => { if (vstate.model && (vstate.model.kind === 'pdf' || vstate.model.kind === 'image')) libViewLayout(); });
  // Documents and Data changed in the background (for example words read from a new file).
  let libTimer = null;
  keep.onAiToken(({ job, t }) => {
    if (state.aiTyping !== job) return;
    const o = $('#aiOut'); if (!o) return;
    if (!o.dataset.live) { o.dataset.live = '1'; o.innerHTML = '<pre class="ailive"></pre>'; }
    state.aiLast = (state.aiLast || '') + t; o.querySelector('.ailive').textContent = state.aiLast;
  });
  keep.onAiProgress((p) => {
    const bar = [$('#mPullBar'), $('#aiPullBar')].find(b => b && !b.classList.contains('hidden')); if (!bar) return;
    const f = bar.querySelector('.aibar span'), tx = bar.querySelector('.faint');
    const pc = p.total ? Math.floor(p.completed / p.total * 100) : 0, gb = p.total > 1073741824;
    const n = (x) => gb ? (x / 1073741824).toFixed(2) : Math.round(x / 1048576);
    f.style.width = pc + '%'; tx.textContent = p.total ? `Downloading: ${n(p.completed)} of ${n(p.total)} ${gb ? 'GB' : 'MB'}` : (p.status || '');
  });
  keep.onLibrary(() => {
    clearTimeout(libTimer);
    libTimer = setTimeout(async () => {
      if (!state.snap || state.snap.locked) return;
      const shows = ['docs', 'files', 'libitem', 'reminders', 'dashboard', 'cases', 'case', 'folders'].includes(state.view);
      const snap = await keep.getData().catch(() => null);
      if (!snap || snap.locked) return;
      state.snap = snap; // kept up to date even on other pages, so Home and Documents are right when you go back
      if (!shows) return;
      if ($$('.menu:not(.hidden)').length) return; // don't close a menu you're using; the page catches up next time
      if (!$('#modal').classList.contains('hidden')) return;
      if (document.activeElement && document.activeElement.id === 'libQ') refreshLibList();
      else { const sc = $('#view').scrollTop; render(); $('#view').scrollTop = sc; }
    }, 700);
  });
  if (keep.onToast) keep.onToast((m) => toast(m, 4000));
  keep.onChanged(async () => {
    if (!state.snap || state.snap.locked) return;
    const before = state.snap.data.assets.length;
    // don't re-render under an open form
    const modalOpen = !$('#modal').classList.contains('hidden');
    state.snap = await keep.getData();
    if (state.snap.locked) { showLock(); return; }
    const rem = state.snap.reminders.filter(r => r.daysLeft <= 7).length;
    $('#remBadge').textContent = rem; $('#remBadge').classList.toggle('hidden', !rem);
    if (!modalOpen) render();
    const after = state.snap.data.assets.length;
    if (after > before) toast(`📱 New item from your phone: ${state.snap.data.assets[after - 1].name}`, 4000);
  });
  keep.onNav((w) => go(w));
  keep.onUndo((u) => { state.undo = { id: u.id, label: u.label, at: Date.now() }; setTimeout(() => { if (state.undo && state.undo.id === u.id && $('#toast').classList.contains('hidden')) toast(u.label); }, 300); });
  // Ctrl+Z undoes the last change (when not typing)
  document.addEventListener('keydown', async (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || e.shiftKey) return;
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    try { const label = await keep.undo(); state.undo = null; await refresh(); toast(`↶ Undone: ${label}`); } catch (ex) { toast('⚠ ' + ex.message, 3500); }
  });
  keep.onSecurity(() => refresh());
  keep.onRecallProgress((p) => { if (state.recallBusy) { state.recallBusy = `${p.n} of ${p.total}`; if (state.view === 'dashboard') render(); } });
  keep.onUpdate((u) => { const was = state.upd && state.upd.state; state.upd = u; renderUpdate(); if (state.view === 'settings' && was !== u.state) render(); });
  keep.updateStatus().then((u) => { state.upd = u; renderUpdate(); });

  // Icons in the menu, and the search box at the top of it (searches items as you type).
  $$('[data-icon]').forEach(el => { el.outerHTML = icon(el.dataset.icon); });
  // ---------- the sidebar: your own order (hold and drag), and sections you hide ----------
  // Saved on this PC. Keys are the buttons' data-nav and the headings' data-navh.
  const navKids = () => [...$('#nav').children].filter(c => !c.classList.contains('subnav'));
  const navKey = (el) => el.dataset.hub ? 'u:' + el.dataset.hub : el.dataset.nav ? 'n:' + el.dataset.nav : 'h:' + el.dataset.navh;
  const STANDARD_NAV = navKids().map(navKey);
  function applyNavLayout() {
    const nav = $('#nav'), L = lsGet('navLayout', null);
    const els = Object.fromEntries(navKids().map(el => [navKey(el), el]));
    if (L && Array.isArray(L.order)) {
      const seen = new Set();
      for (const k of L.order.concat(STANDARD_NAV)) if (els[k] && !seen.has(k)) { seen.add(k); nav.appendChild(els[k]); }
    }
    const hidden = new Set((L && L.hidden) || []);
    for (const [k, el] of Object.entries(els)) { const h = el.dataset.hub && HUBS.find(x => x.id === el.dataset.hub); el.classList.toggle('navhidden', hidden.has(k) || (!!h && !hubPages(h).length)); }
    // a heading with nothing showing under it is hidden too
    let head = null, any = false;
    const settle = () => { if (head) head.classList.toggle('navempty', !any); };
    for (const el of navKids()) { if (el.dataset.navh) { settle(); head = el; any = false; } else if (!el.classList.contains('navhidden')) any = true; }
    settle();
    if (state.snap && !state.snap.locked) placeSubnav();
  }
  function saveNavLayout(extra) {
    const L = Object.assign({ order: [], hidden: [] }, lsGet('navLayout', {}), extra || {});
    L.order = navKids().map(navKey);
    lsSet('navLayout', L); applyNavLayout();
  }
  function setNavHidden(key, hide) {
    const L = Object.assign({ order: navKids().map(navKey), hidden: [] }, lsGet('navLayout', {}));
    const h = new Set(L.hidden || []); if (hide) h.add(key); else h.delete(key);
    if (key === 'n:settings' || key === 'n:dashboard' || key === 'u:home') h.delete(key); // always reachable
    L.hidden = [...h]; lsSet('navLayout', L); applyNavLayout();
    if (state.snap && !state.snap.locked) render();
  }
  /** Alt+Up or Alt+Down on a sidebar section moves it (the keyboard way to reorder). */
  function navKeyMove(btn, dir) {
    const nav = $('#nav'), vis = navKids().filter(el => !el.classList.contains('navhidden') && !el.classList.contains('navempty'));
    const i = vis.indexOf(btn), j = i + dir;
    if (i < 0 || j < 0 || j >= vis.length) return;
    if (dir < 0) nav.insertBefore(btn, vis[j]); else nav.insertBefore(btn, vis[j].nextSibling);
    saveNavLayout(); btn.focus();
    const label = (btn.textContent || '').trim(), near = (vis[j].textContent || '').trim();
    toast(`${label} moved ${dir < 0 ? 'above' : 'below'} ${near}`, 1800);
  }
  function resetNavLayout() { try { localStorage.removeItem('navLayout'); } catch (_) {} const nav = $('#nav'), els = Object.fromEntries(navKids().map(el => [navKey(el), el])); for (const k of STANDARD_NAV) nav.appendChild(els[k]); applyNavLayout(); }
  // hold for a moment, then drag up or down; let go to drop. A quick click still opens the page.
  (() => {
    const nav = $('#nav');
    let hold = null, drag = null, justDragged = false;
    nav.addEventListener('pointerdown', (e) => {
      const el = e.target.closest('#nav > button, #nav > .navh');
      if (!el || e.button !== 0) return;
      const sx = e.clientX, sy = e.clientY;
      hold = { el, sx, sy, t: setTimeout(() => start(el, e.pointerId, sy), 380) };
    });
    const start = (el, pid, y) => {
      hold = null;
      // the pages listed under a section go with it: take them away only from the section being moved
      const sub = el.nextElementSibling; if (sub && sub.classList.contains('subnav')) sub.remove();
      const r = el.getBoundingClientRect();
      const ph = document.createElement('div'); ph.className = 'navph'; ph.style.height = r.height + 'px';
      el.after(ph);
      el.classList.add('navlift'); el.style.width = r.width + 'px'; el.style.top = r.top + 'px'; el.style.left = r.left + 'px';
      // it stays in the sidebar (so it keeps its look), lifted above the others
      drag = { el, ph, dy: y - r.top };
      try { el.setPointerCapture(pid); } catch (_) {}
      document.body.classList.add('navdragging');
    };
    window.addEventListener('pointermove', (e) => {
      if (hold && Math.hypot(e.clientX - hold.sx, e.clientY - hold.sy) > 6) { clearTimeout(hold.t); hold = null; }
      if (!drag) return;
      e.preventDefault();
      drag.el.style.top = (e.clientY - drag.dy) + 'px';
      const sibs = navKids().filter(c => c !== drag.ph && c !== drag.el && !c.classList.contains('navhidden') && !c.classList.contains('navempty'));
      const after = sibs.find(c => { const b = c.getBoundingClientRect(); return e.clientY < b.top + b.height / 2; });
      if (after) nav.insertBefore(drag.ph, after); else nav.appendChild(drag.ph);
      // scroll the sidebar when dragging near its edges
      const nb = nav.getBoundingClientRect(); if (e.clientY < nb.top + 24) nav.scrollTop -= 8; else if (e.clientY > nb.bottom - 24) nav.scrollTop += 8;
    }, { passive: false });
    const finish = () => {
      if (hold) { clearTimeout(hold.t); hold = null; }
      if (!drag) return;
      const { el, ph } = drag; drag = null;
      el.classList.remove('navlift'); el.style.width = el.style.top = el.style.left = '';
      ph.replaceWith(el);
      el.classList.add('navdropped'); setTimeout(() => el.classList.remove('navdropped'), 400);
      document.body.classList.remove('navdragging');
      justDragged = true; setTimeout(() => { justDragged = false; }, 50);
      saveNavLayout(); placeSubnav();
      toast('✓ Order saved. Right-click a section to hide it; Settings → Sections and pages to put it back.', 3500);
    };
    window.addEventListener('pointerup', finish); window.addEventListener('pointercancel', finish);
    nav.addEventListener('click', (e) => { if (justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);
    nav.addEventListener('contextmenu', (e) => {
      const el = e.target.closest('#nav > button, #nav > .navh'); if (!el) return;
      e.preventDefault(); e.stopPropagation();
      const key = navKey(el), label = el.textContent.trim();
      contextMenu(e.clientX, e.clientY, [
        key !== 'u:home' && (el.dataset.nav || el.dataset.hub) && { label: `Hide "${label}" from the sidebar`, icon: 'more', action: 'navHide', data: { key, label } },
        { label: 'Change the order: hold a section, then drag it', icon: 'chevron', action: 'navHow' },
        { label: 'Back to the standard order', icon: 'back', action: 'navReset' }]);
    });
  })();
  /** Settings card: show or hide each section and each page inside it; standard order. */
  function sidebarCard() {
    const hidden = new Set((lsGet('navLayout', {}) || {}).hidden || []);
    const box = (k, label, dis) => `<label class="switch"><input type="checkbox" data-navshow="${esc(k)}" ${hidden.has(k) ? '' : 'checked'} ${dis ? 'disabled' : ''}> ${esc(label)}</label>`;
    return `<div class="card tile" id="sidebarCard"><h2>${icon('more')}Sections and pages</h2>
      <p class="muted">Untick what you don't use. To change the order of the sections, hold one in the sidebar for a moment, then drag it (or Alt+↑ and Alt+↓).</p>
      <div class="secgrid">${HUBS.map(h => `<div class="secbox"><div class="sechead">${box('u:' + h.id, h.label, h.id === 'home')}</div>${h.pages.map(p => box(pageKeyOf(p[0]), p[1], p[0] === 'dashboard')).join('')}</div>`).join('')}</div>
      <label class="switch" style="margin-top:10px"><input type="checkbox" id="subnavOn" ${lsGet('subnav', true) === false ? '' : 'checked'}> List the pages of the section you're in under it in the sidebar (instead of tabs along the top of the page)</label>
      <div class="acts" style="margin-top:10px"><button class="btn" data-action="navReset">${icon('back')}Standard order, show everything</button></div></div>`;
  }

  applyNavLayout();
  document.body.classList.toggle('simple', !!lsGet('simple', false));

  $$('[data-icon]').forEach(el => { el.outerHTML = icon(el.dataset.icon); });
  // The search box at the top of the menu searches everything: items (and the words in their receipts and
  // manuals), Documents and Data, as you type.
  const gs = $('#gSearch');
  let gsTimer = null;
  const runGlobal = () => {
    const q = gs.value.trim();
    state.gq = q;
    if (q.length < 2) { if (state.view === 'search') render(); return; }
    keep.searchAll(q).then(r => { if (state.gq !== q) return; state.gres = r; if (state.view !== 'search') go('search'); else render(); setTimeout(() => gs.focus(), 0); }).catch(() => {});
  };
  $('#gSearchForm').onsubmit = (e) => { e.preventDefault(); clearTimeout(gsTimer); runGlobal(); };
  gs.oninput = () => { clearTimeout(gsTimer); gsTimer = setTimeout(runGlobal, 180); };

  refresh();
})();
