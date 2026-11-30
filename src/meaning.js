'use strict';
// Ask by meaning: each passage of your papers is turned into a list of numbers (an "embedding") by a small model
// running on this PC through Ollama (nomic-embed-text), so a question finds passages that mean the same thing even
// when they use different words ("when do I get paid" → "your first payment will be made on…").
// Ollama's /api/embed takes a list of texts and returns one embedding each (docs.ollama.com / github.com/ollama/ollama
// docs/api.md, checked 30 Nov 2026). nomic-embed-text needs "search_document: " before passages and
// "search_query: " before questions (its model card on Hugging Face).
// Only the numbers are kept, never the words: the index is a separate file, encrypted like the rest when OpenSafe is.
// Papers in the vault are left out of it. Keyword search still runs; the two are combined.

const crypto = require('crypto');
const { partsOf, dateOf } = require('./casebook');

const MODEL = 'nomic-embed-text';
const SIZE = '274 MB';
const V = 1; // bump to rebuild every index
const docInput = (e, p) => `search_document: ${e.title || ''}${e.from ? ' (from ' + e.from + ')' : ''}. ${p.text}`.slice(0, 2400);
const queryInput = (q) => `search_query: ${String(q || '').slice(0, 300)}`;

/** What a paper's passages are, so its numbers are redone when its words change. */
function sig(e) {
  const h = crypto.createHash('sha1'); h.update(String(V) + MODEL + (e.title || '') + (e.from || ''));
  for (const p of partsOf(e)) h.update('\u0000' + p.text);
  return h.digest('base64').slice(0, 16);
}
/** Numbers → one byte each (after scaling to length 1), kept as base64: about 1 KB a passage. */
function pack(vec) {
  let n = 0; for (const x of vec) n += x * x; n = Math.sqrt(n) || 1;
  const b = Buffer.alloc(vec.length);
  for (let i = 0; i < vec.length; i++) b.writeInt8(Math.max(-127, Math.min(127, Math.round(vec[i] / n * 127))), i);
  return b.toString('base64');
}
function unpack(s) { const b = Buffer.from(s, 'base64'); const v = new Float32Array(b.length); let n = 0; for (let i = 0; i < b.length; i++) { v[i] = b.readInt8(i); n += v[i] * v[i]; } n = Math.sqrt(n) || 1; for (let i = 0; i < v.length; i++) v[i] /= n; return v; }
function cosine(a, b) { let s = 0; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) s += a[i] * b[i]; return s; }
function norm(vec) { let n = 0; for (const x of vec) n += x * x; n = Math.sqrt(n) || 1; return Float32Array.from(vec, x => x / n); }

/** An empty index, or the one read back if it's for this version and model. */
function fresh(ix) { return ix && ix.v === V && ix.model === MODEL && ix.docs && typeof ix.docs === 'object' ? ix : { v: V, model: MODEL, docs: {} }; }

/** Which papers still need their numbers: [{ e, parts, sig }]. Drops papers that are gone. */
function todo(ix, entries) {
  const live = new Set(entries.map(e => e.id));
  for (const id of Object.keys(ix.docs)) if (!live.has(id)) delete ix.docs[id];
  const out = [];
  for (const e of entries) { const s = sig(e), d = ix.docs[e.id]; if (d && d.sig === s) continue; const parts = partsOf(e); if (!parts.length) { ix.docs[e.id] = { sig: s, v: [] }; continue; } out.push({ e, parts, sig: s }); }
  return out;
}
/** How far along: papers and passages done. */
function progress(ix, entries) {
  let done = 0, passages = 0; for (const e of entries) { const d = ix.docs[e.id]; if (d && d.sig === sig(e)) { done++; passages += d.v.length; } }
  return { done, total: entries.length, passages };
}
/**
 * The passages nearest in meaning to the question. qvec: the question's numbers (already from the model).
 * Returns results in the same shape as casebook.ask: { id, title, from, date, caseName, fileId, where, passage, sim }.
 */
function search(ix, entries, qvec, { max = 8, min = 0.3 } = {}) {
  const q = norm(qvec), all = [];
  for (const e of entries) {
    const d = ix.docs[e.id]; if (!d || !d.v.length || d.sig !== sig(e)) continue;
    const parts = partsOf(e);
    d.v.forEach((pv, i) => { const p = parts[i]; if (!p) return; const s = cosine(q, unpack(pv)); if (s >= min) all.push({ e, p, s }); });
  }
  all.sort((a, b) => b.s - a.s);
  return all.slice(0, max).map(({ e, p, s }) => ({ id: e.id, title: e.title, from: e.from || '', date: dateOf(e), caseName: e.caseName || '', fileId: p.fileId, where: p.where, passage: p.text.slice(0, 700), hits: [], sim: Math.round(s * 1000) / 1000 }));
}
/**
 * Keyword results and meaning results put together (reciprocal rank fusion, k = 60): a passage both find comes
 * first; one only the meaning search finds still gets in. Each result says how it was found: 'words', 'meaning' or both.
 */
function fuse(byWords, byMeaning, max = 12) {
  const key = (r) => r.id + '|' + r.passage.slice(0, 80), m = new Map();
  byWords.forEach((r, i) => m.set(key(r), { r, s: 1 / (60 + i), how: ['words'] }));
  byMeaning.forEach((r, i) => { const k = key(r), x = m.get(k); if (x) { x.s += 1 / (60 + i); x.how.push('meaning'); x.r = Object.assign({}, x.r, { sim: r.sim }); } else m.set(k, { r, s: 1 / (60 + i), how: ['meaning'] }); });
  return [...m.values()].sort((a, b) => b.s - a.s).slice(0, max).map(x => Object.assign({}, x.r, { how: x.how }));
}

module.exports = { MODEL, SIZE, V, docInput, queryInput, sig, pack, unpack, cosine, fresh, todo, progress, search, fuse };
