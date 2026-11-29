'use strict';
// Reads an organisation's contact details from the words of its letters (offline): phone numbers, email
// addresses, website and postal address. These are suggestions for the Contacts page; nothing is saved until
// you choose to. Your own details (from Settings → your details for letters, and any address that appears in
// letters from several different senders, which is usually yours) are left out.

const POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/;
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const normPhone = (s) => String(s || '').replace(/[^\d+]/g, '').replace(/^\+44/, '0');
const postcodeOf = (line) => { const m = String(line || '').toUpperCase().match(POSTCODE); return m ? `${m[1]} ${m[2]}` : ''; };

/** UK phone numbers, with what the line says about them ("Helpline", "Textphone"…). */
function phones(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const re = /(?:\+44\s?\(?0?\)?\s?|\b0)(\d[\d ]{8,12}\d)\b/g;
    let m;
    while ((m = re.exec(line))) {
      const raw = m[0].trim(), digits = normPhone(raw);
      if (digits.length !== 11 || !/^0[1-37-9]/.test(digits)) continue; // UK numbers are 11 digits; 04/05/06 aren't used for these
      if (/sort code|account|ref|reference|number:?\s*$/i.test(line.slice(0, m.index)) && !/tel|phone|call|helpline|contact/i.test(line)) continue;
      const label = (line.slice(0, m.index).match(/(helpline|textphone|relay uk|telephone|tel|phone|call us|call|contact|enquiries|fax|freephone|mobile)[^:]*:?\s*$/i) || [])[1] || '';
      if (/fax/i.test(label)) continue;
      const pretty = digits.startsWith('07') || digits.startsWith('08') || digits.startsWith('03') ? `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}` : digits.startsWith('02') ? `${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7)}` : `${digits.slice(0, 5)} ${digits.slice(5)}`;
      out.push({ number: pretty, digits, label: label.replace(/^tel$/i, 'Phone').replace(/^\w/, c => c.toUpperCase()), weight: /tel|phone|call|helpline|contact|enquir/i.test(line) ? 2 : 1 });
    }
  }
  return out;
}
function emails(text) { return (String(text || '').match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || []).map(e => e.toLowerCase().replace(/[.,;]+$/, '')); }
function websites(text) {
  return (String(text || '').match(/\b(?:https?:\/\/)?(?:www\.)[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s)]*)?|\bhttps?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s)]*)?/gi) || [])
    .map(w => w.replace(/[.,;)]+$/, '').toLowerCase()).filter(w => !/royalmail|google|microsoft|facebook|twitter|linkedin|youtube/.test(w));
}
/** Address blocks: up to 5 lines ending with a postcode line. */
function addresses(text) {
  const lines = String(text || '').split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim());
  const out = [];
  lines.forEach((l, i) => {
    const pc = postcodeOf(l);
    if (!pc || l.length > 90) return;
    const block = [];
    for (let j = i; j >= Math.max(0, i - 5); j--) {
      const t = lines[j];
      if (!t || (j < i && (postcodeOf(t) || /\b(dear|date|ref|reference|tel|phone|email|www\.)\b/i.test(t) || t.length > 70 || /^\d{1,2}[ /.-]\w+[ /.-]\d{2,4}$/.test(t)))) break;
      block.unshift(t.replace(/,\s*$/, ''));
    }
    if (block.length >= 2) out.push({ postcode: pc, lines: block });
  });
  return out;
}

/**
 * Contact details for each sender, from their letters.
 * entries: library entries with { from, sent, text: {fileId: words} }; me: { address, phone, email }
 * Returns { [sender lower-case]: { name, phones: [{number,label}], emails: [], website, address, count } }
 */
function fromLetters(entries, me = {}) {
  const mine = { postcodes: new Set(), phones: new Set(), emails: new Set() };
  const myPc = postcodeOf(String(me.address || '').toUpperCase()); if (myPc) mine.postcodes.add(myPc);
  if (me.phone) mine.phones.add(normPhone(me.phone));
  if (me.email) mine.emails.add(norm(me.email));
  // a postcode in letters from several different senders is almost always your own address
  const seenBy = new Map();
  const per = new Map();
  for (const e of entries) {
    if (!e || e.sent || !e.from || e.call) continue;
    const text = Object.values(e.text || {}).join('\n');
    if (!text.trim()) continue;
    const k = norm(e.from);
    if (!per.has(k)) per.set(k, { name: e.from, texts: [] });
    per.get(k).texts.push(text);
    for (const a of addresses(text)) { if (!seenBy.has(a.postcode)) seenBy.set(a.postcode, new Set()); seenBy.get(a.postcode).add(k); }
  }
  for (const [pc, who] of seenBy) if (who.size >= 3) mine.postcodes.add(pc);
  const out = {};
  for (const [k, { name, texts }] of per) {
    const count = (arr, keyf) => { const m = new Map(); for (const x of arr) { const key = keyf(x); const c = m.get(key) || { x, n: 0 }; c.n += (x.weight || 1); m.set(key, c); } return [...m.values()].sort((a, b) => b.n - a.n).map(c => c.x); };
    const all = texts.join('\n');
    const ph = count(phones(all).filter(p => !mine.phones.has(p.digits)), p => p.digits).slice(0, 3).map(p => ({ number: p.number, label: p.label }));
    const em = count(emails(all).filter(x => !mine.emails.has(x)).map(x => ({ x })), o => o.x).map(o => o.x).slice(0, 3);
    const ws = count(websites(all).map(x => ({ x })), o => o.x.replace(/^https?:\/\//, '')).map(o => o.x)[0] || '';
    const ad = count(addresses(all).filter(a => !mine.postcodes.has(a.postcode)), a => a.postcode)[0];
    if (!ph.length && !em.length && !ws && !ad) continue;
    out[k] = { name, phones: ph, emails: em, website: ws, address: ad ? ad.lines.join('\n') : '', letters: texts.length };
  }
  return out;
}

module.exports = { fromLetters, phones, emails, websites, addresses, postcodeOf, norm };
