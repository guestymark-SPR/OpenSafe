'use strict';
// Comparing two letters without AI: the amounts of money and the dates in each, with the words just before them as
// a label, paired up across the two letters by those words. A pair whose figure differs is a change; a label found
// in only one letter is shown on its own side. This is pattern matching on the words, so it can pair things wrongly
// or miss them: the view always shows the words each figure came from.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const STOP = new Set(('a an the of to for and or in on at by is are was were be been your you we our this that it its from with as per will has have had which who '
  + 'paid pay payment payments amount amounts total').split(' '));
const MONEY = /£\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{2}))?/g;
const DATE = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{4})\b/gi;

const pence = (whole, dec) => Number(String(whole).replace(/,/g, '')) * 100 + Number(dec || 0);
const sentences = (t) => String(t || '').replace(/\r/g, '').split(/(?<=[.!?])\s+|\n{1,}/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
/** The words just before a figure (up to 8, within its sentence), as a readable label and as a key for pairing. */
function labelOf(before) {
  const words = before.replace(/[£\d,.:;()"'“”]+/g, ' ').trim().split(/\s+/).filter(Boolean).slice(-8);
  const label = words.join(' ');
  const key = words.map(w => w.toLowerCase()).filter(w => w.length > 2 && !STOP.has(w)).slice(-4).sort().join(' ');
  return { label, key };
}
/** Every amount of money and date in a letter: [{ type: 'money'|'date', value, shown, label, key, sentence }]. */
function figures(text) {
  const out = [];
  for (const s of sentences(text)) {
    for (const m of s.matchAll(MONEY)) { const { label, key } = labelOf(s.slice(0, m.index)); out.push({ type: 'money', value: pence(m[1], m[2]), shown: m[0].replace(/\s/g, ''), label, key, sentence: s.slice(0, 300) }); }
    for (const m of s.matchAll(DATE)) {
      const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1, d = `${m[3]}-${String(mo).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`;
      if (isNaN(Date.parse(d))) continue;
      const { label, key } = labelOf(s.slice(0, m.index)); out.push({ type: 'date', value: d, shown: m[0], label, key, sentence: s.slice(0, 300) });
    }
  }
  return out;
}
const overlap = (a, b) => { const A = new Set(a.split(' ').filter(Boolean)), B = b.split(' ').filter(Boolean); if (!A.size || !B.length) return 0; let n = 0; for (const w of B) if (A.has(w)) n++; return n / Math.max(A.size, B.length); };
/**
 * Pair up the figures of two letters. Returns rows { type, a, b, change: 'same'|'changed'|'only-a'|'only-b' }, changes first.
 * A figure in A is paired with the unused figure of the same type in B whose label shares the most words (at least half).
 */
function diff(textA, textB) {
  const A = figures(textA), B = figures(textB), used = new Set(), rows = [];
  for (const a of A) {
    let best = -1, score = 0;
    B.forEach((b, i) => { if (used.has(i) || b.type !== a.type) return; const s = a.key && b.key ? overlap(a.key, b.key) + (a.value === b.value ? 0.01 : 0) : 0; if (s > score) { score = s; best = i; } });
    if (best >= 0 && score >= 0.5) { used.add(best); const b = B[best]; rows.push({ type: a.type, a, b, change: a.value === b.value ? 'same' : 'changed' }); }
    else rows.push({ type: a.type, a, b: null, change: 'only-a' });
  }
  B.forEach((b, i) => { if (!used.has(i)) rows.push({ type: b.type, a: null, b, change: 'only-b' }); });
  // the same figure with the same words twice in one letter is shown once
  const seen = new Set(), uniq = rows.filter(r => { const k = [r.change, r.a && r.a.key + r.a.value, r.b && r.b.key + r.b.value].join('|'); if (seen.has(k)) return false; seen.add(k); return true; });
  const ORDER = { changed: 0, 'only-a': 1, 'only-b': 2, same: 3 };
  return uniq.sort((x, y) => ORDER[x.change] - ORDER[y.change] || (x.type === y.type ? 0 : x.type === 'money' ? -1 : 1));
}
module.exports = { figures, diff, labelOf };
