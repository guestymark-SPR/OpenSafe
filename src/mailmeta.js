'use strict';
// The details of a saved email (.eml or .msg) that the Emails page lists: who it's from and to, when
// (to the minute), its attachments and the first few lines. Read once when the email is added.
const doctext = require('./doctext');

const isEmailName = (name) => /\.(eml|msg)$/i.test(String(name || ''));
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const addrOf = (s) => { const m = String(s || '').match(/<([^<>\s]+@[^<>\s]+)>/) || String(s || '').match(/([^\s<>"',;]+@[^\s<>"',;]+)/); return m ? m[1].toLowerCase() : ''; };
const isoAt = (d) => { const t = d ? new Date(d) : null; return t && !isNaN(t) ? t.toISOString() : ''; };
/** The words of the email after its header lines (the text read for search starts with Subject:, From: …). */
const bodyOf = (text) => { const s = String(text || ''); const i = s.indexOf('\n\n'); return i < 0 ? s : s.slice(i + 2); };

/** { title, from, docDate, folder, email: { addr, to, at, atts, names, snippet, msgId, inReplyTo } } or null. */
function read(name, buf) {
  if (!isEmailName(name)) return null;
  if (/\.eml$/i.test(name)) {
    const i = doctext.emailInfo(buf);
    const { headers } = doctext.mime.splitPart(buf.toString('latin1'));
    const dec = (h) => doctext.mime.decodeWords(headers[h] || '');
    const names = (i.attachments || []).map(String).filter(Boolean);
    return { title: i.subject || '', from: i.from, docDate: i.date, folder: 'Emails',
      email: { subject: clip(i.subject, 200), addr: addrOf(headers.from), to: clip(dec('to'), 300), at: isoAt(headers.date), atts: names.length, names: names.slice(0, 20).map(n => clip(n, 120)),
        snippet: clip(bodyOf(i.text), 240), msgId: clip(headers['message-id'], 200), inReplyTo: clip(headers['in-reply-to'], 200) } };
  }
  const m = doctext.msgParse(buf);
  const at = isoAt(m.date);
  const atts = (m.attachments || []).filter(a => !a.hidden && !a.cid);
  const body = clip(m.text, 400) || clip(String(m.html || '').replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' '), 400);
  return { title: m.subject || '', from: m.fromName || m.from, docDate: at.slice(0, 10), folder: 'Emails',
    email: { subject: clip(m.subject, 200), addr: addrOf(m.from), to: clip(m.to, 300), at, atts: atts.length, names: atts.slice(0, 20).map(a => clip(a.name, 120)),
      snippet: clip(doctext.decodeEntities ? doctext.decodeEntities(body) : body, 240), msgId: '', inReplyTo: '' } };
}

/** The subject without Re:, Fwd: and the like, for putting replies with the email they answer. */
function threadKey(subject) {
  let s = String(subject || '').trim(), was;
  do { was = s; s = s.replace(/^\s*((re|fw|fwd|aw|wg|sv|vs|antw|rif|tr)\s*(\[\d+\])?\s*:|\[[^\]]{1,30}\]\s*)/i, '').trim(); } while (s !== was);
  return s.toLowerCase().replace(/\s+/g, ' ');
}

module.exports = { read, threadKey, isEmailName, addrOf };
