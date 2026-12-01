'use strict';
// The secretary's window: shows the answer as it's written, then the papers it read.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ukDate = (d) => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
  let text = '', live = null;
  function html(t, sources) {
    const link = (h) => h.replace(/\[(\d{1,2})\]/g, (m, n) => { const x = (sources || []).find(y => y.n === Number(n)); return x ? `<a href="#" data-open="${esc(x.id)}" title="${esc(x.title)}">[${n}]</a>` : m; });
    const inline = (l) => link(esc(l).replace(/^#{1,4}\s*/, '')).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    return String(t).split(/\n{2,}/).map(par => {
      const ls = par.split('\n').filter(l => l.trim()); if (!ls.length) return '';
      if (ls.every(l => /^\s*([-*•]|\d+[.)])\s+/.test(l))) { const ol = /^\s*\d/.test(ls[0]); return `<${ol ? 'ol' : 'ul'}>${ls.map(l => `<li>${inline(l.replace(/^\s*([-*•]|\d+[.)])\s+/, ''))}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`; }
      return `<p>${ls.map(inline).join('<br>')}</p>`;
    }).join('');
  }
  window.sec.onInit((d) => {
    $('title').textContent = d.title || 'Secretary';
    document.title = (d.title || 'Secretary') + ' · OpenSafe secretary'; // the name on the taskbar button
    $('save').classList.toggle('hidden', !d.canSave);
    $('letter').classList.toggle('hidden', !d.reply);
  });
  window.sec.onToken((t) => {
    if (!live) { live = document.createElement('pre'); $('out').innerHTML = ''; $('out').append(live); }
    text += t; live.textContent = text;
  });
  window.sec.onDone((res) => {
    text = res.text;
    $('status').classList.add('hidden');
    $('out').innerHTML = html(res.text, res.sources);
    $('src').innerHTML = res.sources.length ? `<h2>Read from</h2>${res.sources.map(x => `<a href="#" class="srcrow" data-open="${esc(x.id)}"><b>[${x.n}]</b> ${esc(x.title)} <span>· ${esc([x.from, ukDate(x.date), x.where].filter(Boolean).join(' · '))}</span></a>`).join('')}` : '';
    $('stop').classList.add('hidden');
    for (const b of ['copy', 'save', 'letter', 'read']) $(b).disabled = false;
    document.title = '✓ ' + document.title;
  });
  window.sec.onError((m) => {
    $('status').classList.add('hidden'); $('stop').classList.add('hidden');
    $('out').innerHTML = `<p class="${m === 'Stopped.' ? '' : 'err'}">${esc(m)}</p>`;
  });
  document.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-open]'); if (a) { e.preventDefault(); window.sec.open(a.dataset.open); return; }
  });
  $('stop').onclick = () => window.sec.stop();
  // read the answer aloud (the [numbers] are left out); press again to stop
  if (window.ReadAloud) window.ReadAloud.onState((st) => { $('read').textContent = st.speaking ? 'Stop reading' : 'Read aloud'; });
  $('read').onclick = async () => {
    if (window.ReadAloud.state().speaking) { window.ReadAloud.stop(); return; }
    const r = await window.ReadAloud.speak(text);
    if (!r.ok) { $('read').textContent = r.why === 'novoice' ? 'No Windows voice' : 'Read aloud'; $('read').title = r.why === 'novoice' ? 'Add a voice in Windows Settings → Time & language → Speech → Manage voices → Add voices, then reopen OpenSafe.' : $('read').title; }
  };
  $('copy').onclick = async () => { await window.sec.copy(text); $('copy').textContent = '✓ Copied'; setTimeout(() => { $('copy').textContent = 'Copy'; }, 1500); };
  $('save').onclick = async () => { if (await window.sec.save()) { $('save').textContent = '✓ Saved in its notes'; $('save').disabled = true; } };
  $('letter').onclick = () => window.sec.toLetter();
  $('close').onclick = () => window.close();
})();
