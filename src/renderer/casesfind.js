'use strict';
// The Find my cases window: a bar fills to 100% while OpenSafe and the secretary look; then you tick what's right.
(() => {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ukDate = (d) => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
  const KIND = { call: 'Call', email: 'Email', sent: 'Sent', letter: 'Letter' };
  let busy = false, shown = 0, all = [];
  function setBar(pct, text) {
    const p = Math.max(shown, Math.min(100, Math.round((pct || 0) * 100))); shown = p; // never goes backwards
    $('pfill').style.width = p + '%'; $('ppct').textContent = p + '%';
    document.querySelector('.pbar').setAttribute('aria-valuenow', String(p));
    if (text) $('ptext').textContent = text;
    $('prog').classList.toggle('done', p >= 100);
    document.title = (p < 100 ? p + '% · ' : '') + 'Find my cases · OpenSafe secretary';
  }
  window.cf.onProgress((d) => setBar(d.pct, d.text));
  function reset(text) { shown = 0; setBar(0, text); $('prog').classList.remove('hidden', 'done'); }
  async function start() {
    busy = true; $('stop').classList.remove('hidden'); $('make').classList.add('hidden'); $('storyWrap').classList.add('hidden'); $('out').innerHTML = '';
    reset('Starting…');
    const r = await window.cf.start();
    busy = false; $('stop').classList.add('hidden');
    if (!r) return;
    if (r.error) { setBar(1, 'Stopped.'); $('out').innerHTML = `<div class="empty">${esc(r.error)}</div>`; return; }
    setBar(1, 'Done: tick what\'s right, then make the cases.');
    all = [...r.newCases.map((c, i) => Object.assign({ key: 'n' + i, isNew: true }, c)), ...r.addTo.map((c, i) => Object.assign({ key: 'a' + i, isNew: false, name: c.caseName }, c))];
    $('out').innerHTML = `${r.aiNote ? `<div class="warn">${esc(r.aiNote)}</div>` : ''}
      <p class="lead">Looked at ${r.looked} letters, emails and calls not in a case${r.matched ? `: ${r.matched} clearly go with a case you have` : ''}. Each one says why it's suggested. Untick anything that doesn't belong and change a name if you like. Nothing moves until you press <b>Make the cases</b>. Click a title to open it in OpenSafe.</p>
      ${all.length ? all.map(c => `<div class="case"><div class="ch"><input type="checkbox" data-on="${c.key}" checked aria-label="Use this">
          ${c.isNew ? `<span class="pill new">New case</span><input type="text" data-name="${c.key}" value="${esc(c.name)}" maxlength="80" aria-label="Case name">` : `<span class="pill">Add to</span><b>${esc(c.name)}</b>`}</div>
          ${c.why && !/papers don.t say/i.test(c.why) ? `<div class="why">${esc(c.why)}</div>` : ''}
          <div class="items">${c.items.map(x => `<label class="it"><input type="checkbox" data-it="${c.key}" value="${esc(x.id)}" checked><span class="t"><span class="k">${KIND[x.kind] || 'Letter'}</span><a href="#" data-open="${esc(x.id)}">${esc(x.title)}</a>
            <span class="m"> · ${esc([x.from, x.date && ukDate(x.date)].filter(Boolean).join(' · '))}</span>${x.why ? `<span class="r">${esc(x.why)}</span>` : ''}</span></label>`).join('')}</div></div>`).join('')
        : '<div class="empty">Nothing clearly belongs together. Try again after adding more letters and emails, or put them in cases yourself.</div>'}`;
    if (all.length) { $('make').classList.remove('hidden'); $('storyWrap').classList.remove('hidden'); }
  }
  async function make() {
    const plan = [];
    for (const c of all) {
      if (!document.querySelector(`[data-on="${c.key}"]`).checked) continue;
      const name = c.isNew ? document.querySelector(`[data-name="${c.key}"]`).value.trim() : c.name; if (!name) continue;
      const ids = [...document.querySelectorAll(`[data-it="${c.key}"]:checked`)].map(x => x.value); if (!ids.length) continue;
      plan.push({ name, isNew: c.isNew, ids });
    }
    if (!plan.length) { alert('Nothing is ticked.'); return; }
    const story = $('story').checked;
    busy = true; $('make').classList.add('hidden'); $('storyWrap').classList.add('hidden'); $('stop').classList.toggle('hidden', !story);
    reset(story ? 'Making the cases, then writing their stories…' : 'Making the cases…');
    $('out').innerHTML = '';
    const r = await window.cf.make(plan, story);
    busy = false; $('stop').classList.add('hidden');
    setBar(1, 'Done.');
    if (!r) return;
    $('out').innerHTML = `${r.errors.length ? `<div class="warn">${r.errors.map(esc).join('<br>')}</div>` : ''}
      <p class="lead">Made ${r.done.length} case${r.done.length === 1 ? '' : 's'}${story ? ', with their stories' : ''}. Open one in OpenSafe:</p>
      ${r.done.map(d => `<div class="donecase"><span><b>${esc(d.name)}</b> · ${d.n} added${d.story ? ' · story written' : ''}</span><button class="btn" data-case="${esc(d.name)}">Open the case</button></div>`).join('')}
      <p class="lead"><button class="btn" id="again">Look again</button></p>`;
  }
  document.addEventListener('click', (e) => {
    const o = e.target.closest('[data-open]'); if (o) { e.preventDefault(); window.cf.open(o.dataset.open); return; }
    const c = e.target.closest('[data-case]'); if (c) { window.cf.openCase(c.dataset.case); return; }
    if (e.target.id === 'again') start();
  });
  $('make').onclick = make;
  $('stop').onclick = () => { window.cf.stop(); $('ptext').textContent = 'Stopping…'; };
  $('close').onclick = () => { if (!busy || confirm('Stop and close?')) window.close(); };
  start();
})();
