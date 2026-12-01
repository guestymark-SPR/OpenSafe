'use strict';
// Read aloud (2.64): reads text with the voices installed in Windows, through the Web Speech API's speechSynthesis.
// Only voices with localService true are used: those run on this PC, so nothing is sent anywhere. Chromium on
// Windows finds the OneCore and SAPI voices that Windows has installed. Long text is read a sentence or two at a time
// (one very long utterance can stop part way in Chromium), and the bar at the bottom pauses or stops it.
(function () {
  const S = window.speechSynthesis;
  const get = (k, d) => { try { const v = localStorage.getItem('ra:' + k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } };
  const set = (k, v) => { try { localStorage.setItem('ra:' + k, JSON.stringify(v)); } catch (_) {} };
  let queue = [], current = null, onState = () => {}, gen = 0;

  /** The voices on this PC: English (UK) first, then other English, then the rest. */
  function voices() {
    if (!S) return [];
    const rank = (v) => (/^en-GB/i.test(v.lang) ? 0 : /^en/i.test(v.lang) ? 1 : 2);
    return S.getVoices().filter(v => v.localService).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }
  /** Voices can arrive a moment after start: wait for them (up to 1.5 s). */
  function ready() {
    return new Promise(res => {
      if (!S) return res([]);
      if (voices().length) return res(voices());
      const t = setTimeout(() => res(voices()), 1500);
      S.addEventListener('voiceschanged', function once() { S.removeEventListener('voiceschanged', once); clearTimeout(t); res(voices()); });
    });
  }
  /** Text → pieces of about a sentence or two (up to ~240 characters), split at sentence ends, then commas, then spaces. */
  function pieces(text) {
    const clean = String(text || '').replace(/\[(\d+)\]/g, '').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
    const out = [];
    for (const para of clean.split('\n')) {
      let rest = para.trim();
      while (rest.length > 240) {
        let cut = Math.max(rest.lastIndexOf('. ', 240), rest.lastIndexOf('? ', 240), rest.lastIndexOf('! ', 240));
        if (cut < 80) cut = rest.lastIndexOf(', ', 240);
        if (cut < 80) cut = rest.lastIndexOf(' ', 240);
        if (cut < 1) cut = 240;
        out.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1).trim();
      }
      if (rest) out.push(rest);
    }
    return out;
  }
  function state() { return { speaking: !!current || queue.length > 0, paused: !!(S && S.paused), left: queue.length }; }
  function next(my) {
    if (my !== gen) return;
    const t = queue.shift();
    if (t === undefined) { current = null; onState(state()); return; }
    const u = new SpeechSynthesisUtterance(t), vs = voices(), want = get('voice', '');
    const v = vs.find(x => x.voiceURI === want) || vs[0]; if (v) { try { u.voice = v; } catch (_) { /* only a real voice can be set */ } u.lang = v.lang; }
    u.rate = Math.max(0.6, Math.min(1.6, Number(get('rate', 1)) || 1));
    u.onend = () => next(my);
    u.onerror = (e) => { if (e.error === 'interrupted' || e.error === 'canceled') return; current = null; queue = []; onState(Object.assign(state(), { error: e.error })); };
    current = u; S.speak(u); onState(state());
  }
  /** Read text aloud. Resolves false (with a reason) if there's no voice on this PC. */
  async function speak(text) {
    if (!S) return { ok: false, why: 'none' };
    const vs = await ready(); if (!vs.length) return { ok: false, why: 'novoice' };
    gen++; current = null; S.cancel(); queue = pieces(text); if (!queue.length) { onState(state()); return { ok: false, why: "empty" }; }
    const my = ++gen; next(my); return { ok: true, voice: (vs.find(x => x.voiceURI === get('voice', '')) || vs[0]).name };
  }
  function stop() { gen++; queue = []; current = null; if (S) S.cancel(); onState(state()); }
  function pause() { if (S && current) { S.pause(); onState(state()); } }
  function resume() { if (S) { S.resume(); onState(state()); } }
  window.ReadAloud = { speak, stop, pause, resume, voices, ready, pieces, state, onState: (f) => { onState = f || (() => {}); },
    voice: (v) => (v === undefined ? get('voice', '') : set('voice', v)), rate: (r) => (r === undefined ? Number(get('rate', 1)) || 1 : set('rate', r)) };
  window.addEventListener('beforeunload', () => { if (S) S.cancel(); });
})();
