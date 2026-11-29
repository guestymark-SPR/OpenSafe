'use strict';
// Suggests a letter's sender, date and reference from its words (read offline). These are only suggestions:
// OpenSafe shows them for you to accept or ignore, and never changes details you've typed.
const MONTHS = { jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12 };
const pad = (n) => String(n).padStart(2, '0');
function iso(y, m, d) {
  y = Number(y); if (y < 100) y += 2000;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== Number(d) || y < 1950 || y > 2100) return '';
  return `${y}-${pad(m)}-${pad(d)}`;
}
const DATE_WORDS = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?,?\s+(\d{4})\b/i;
const DATE_NUM = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/;
function dateIn(line) {
  let m = line.match(DATE_WORDS);
  if (m) return iso(m[3], MONTHS[m[2].toLowerCase()], m[1]);
  m = line.match(DATE_NUM);
  if (m) return iso(m[3], Number(m[2]), Number(m[1])); // UK order: day/month/year
  return '';
}
// The letter's own date: a line labelled "Date", else the first date near the top that isn't a deadline.
function findDate(lines) {
  for (const l of lines.slice(0, 60)) if (/^\s*(date|letter date|date of (this )?letter|issued|dated)\b\s*[:.]?/i.test(l)) { const d = dateIn(l); if (d) return d; }
  for (const l of lines.slice(0, 30)) {
    if (/\b(by|before|until|due|deadline|from|starting|start|effective|between|until|within|payment date|last payment|next payment|date of birth|dob|born)\b/i.test(l)) continue;
    const d = dateIn(l); if (d) return d;
  }
  return '';
}
// A reference: "Our ref", "Reference", "Case number", "Account number", "Policy number"…
const REF = /\b(our\s+ref(?:erence)?|reference(?:\s+number)?|ref(?:\.|erence)?(?:\s*no\.?)?|case\s+(?:number|ref(?:erence)?|no\.?)|claim\s+(?:number|ref(?:erence)?|no\.?)|account\s+(?:number|no\.?)|customer\s+(?:number|ref(?:erence)?|no\.?)|policy\s+(?:number|no\.?)|membership\s+(?:number|no\.?)|application\s+(?:number|ref(?:erence)?)|scheme\s+ref(?:erence)?|service\s+number|your\s+ref(?:erence)?)\s*(?:is)?\s*[:#.]?\s*([A-Z0-9][A-Z0-9/\-. ]{2,28}[A-Z0-9])/i;
function findRef(lines) {
  let yours = '';
  for (const l of lines.slice(0, 80)) {
    const m = l.match(REF);
    if (!m) continue;
    let v = m[2].replace(/\s{2,}.*$/, '').replace(/\s+(date|page|tel|telephone|phone|email|dear)\b.*$/i, '').trim();
    if (!/\d/.test(v) || v.length < 4) continue; // references have numbers in them
    if (/^your/i.test(m[1])) { if (!yours) yours = v; continue; } // prefer their reference to yours
    return v;
  }
  return yours;
}
// Who it's from: a well-known sender named in the letter, else an organisation-looking line at the top.
const KNOWN = [
  [/child maintenance service/i, 'Child Maintenance Service'], [/veterans uk/i, 'Veterans UK'], [/armed forces compensation scheme|\bafcs\b/i, 'Veterans UK'],
  [/hm revenue (?:&|and) customs|\bhmrc\b/i, 'HMRC'], [/department for work (?:&|and) pensions|\bdwp\b/i, 'DWP'], [/\bdvla\b|driver and vehicle licensing/i, 'DVLA'],
  [/\bdvsa\b/i, 'DVSA'], [/ministry of defence|\bmod\b/i, 'Ministry of Defence'], [/\bnhs\b|national health service/i, 'NHS'], [/hm courts (?:&|and) tribunals|\bhmcts\b/i, 'HM Courts & Tribunals'],
  [/house of commons/i, 'House of Commons'], [/tv licensing/i, 'TV Licensing'], [/universal credit/i, 'Universal Credit (DWP)'], [/personal independence payment/i, 'DWP'],
  [/student loans company/i, 'Student Loans Company'], [/hm land registry/i, 'HM Land Registry'], [/\bhm passport office\b/i, 'HM Passport Office']
];
const ORGISH = /\b(ltd|limited|plc|llp|council|service|services|bank|building society|insurance|insurers|agency|department|office|trust|group|society|surgery|hospital|clinic|solicitors|university|college|school|association|authority|company|energy|water|telecom|mobile|garage|motors|dental|pharmacy)\b/i;
function findFrom(lines, text) {
  const top = lines.slice(0, 15).join('\n');
  for (const [re, name] of KNOWN) if (re.test(top)) return name;
  for (const l of lines.slice(0, 10)) {
    const t = l.trim();
    if (t.length < 3 || t.length > 70 || /\d{3,}|@|www\.|https?:/i.test(t) || /^(dear|re:|date|page)\b/i.test(t)) continue;
    if (ORGISH.test(t)) return t.replace(/\s{2,}/g, ' ');
  }
  for (const [re, name] of KNOWN) if (re.test(text)) return name;
  return '';
}
/** { from, docDate, ref } — any of them may be ''. */
function suggest(text) {
  const t = String(text || '').replace(/\r/g, '');
  if (t.replace(/\s/g, '').length < 20) return { from: '', docDate: '', ref: '' };
  const lines = t.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  return { from: findFrom(lines, t), docDate: findDate(lines), ref: findRef(lines) };
}

// ---------- deadlines: "please reply within 28 days of the date of this letter", "return the form by 12 December 2026" ----------
const NUMS = { one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, twenty: 20, 'twenty-one': 21, 'twenty one': 21, 'twenty-eight': 28, 'twenty eight': 28, thirty: 30, 'thirty-one': 31, sixty: 60, ninety: 90 };
// what you're asked to do (so "payments are due by…" or "valid until…" aren't taken as something you must do)
const ACT = /\b(reply|replies|respond|response|return|send|sent|contact|call|phone|tell|let us know|appeal|ask for|asking for|request|complete|fill in|provide|sign|challenge|apply|claim|object|dispute|mandatory reconsideration|reconsider|look again|look at (?:it|this|that|the decision|your \w+) again|disagree|ask us|get in touch|write to|submit|confirm|evidence|information|deadline|no later than)\b/i;
const NUMW = '(\\d{1,3}|one|a|an|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|twenty(?:[- ]one|[- ]eight)?|thirty(?:-one)?|sixty|ninety)';
const WITHIN = new RegExp('\\bwithin\\s+' + NUMW + '\\s+(calendar\\s+|working\\s+|clear\\s+)?(days?|weeks?|months?)\\b', 'i');
const BYDATE = /\b(?:by|before|no later than|on or before|not later than|deadline(?: is| of)?:?)\s+(?:the\s+)?((?:\d{1,2}(?:st|nd|rd|th)?\s+[a-z]{3,9}\.?,?\s+\d{4})|(?:\d{1,2}[/.-]\d{1,2}[/.-]\d{4}))/i;
const addDays = (isoDate, n) => { const d = new Date(isoDate + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const addMonths = (isoDate, n) => { const [y, m, d] = isoDate.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1)); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(d, last)); return t.toISOString().slice(0, 10); };
function addWorkingDays(isoDate, n) { // Monday to Friday; bank holidays aren't counted out
  const d = new Date(isoDate + 'T00:00:00Z'); let left = n;
  while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) left--; }
  return d.toISOString().slice(0, 10);
}
/**
 * The date you're asked to reply or act by, read from a letter's words. base = the letter's own date (needed
 * for "within 28 days"). Returns { date, why, working } or null. why = the sentence it came from, so you can
 * check it. Only the first such sentence counts, and only one that asks you to do something.
 */
function findDeadline(text, base) {
  const t = String(text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  // sentences: split on full stops and blank lines, keeping each to a sensible length
  const sents = t.split(/(?<=[.!?])\s+|\n\s*\n/).map(x => x.replace(/\s*\n\s*/g, ' ').trim()).filter(x => x.length > 8 && x.length < 400);
  for (let i = 0; i < sents.length; i++) {
    const s = sents[i];
    // the ask can be in the sentence before: "…ask us to look at it again. You must do this within one month…"
    const own = ACT.test(s);
    if (!own && !(/\b(you must|you need to|you have to|you should|you can)\b/i.test(s) && i && ACT.test(sents[i - 1]))) continue;
    const why = own ? s : sents[i - 1] + ' ' + s;
    let m = s.match(BYDATE);
    if (m) { const d = dateIn(m[1]); if (d) return { date: d, why }; }
    if (!WITHIN.test(s) && !BYDATE.test(s)) continue;
    m = s.match(WITHIN);
    if (m && base) {
      const n = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMS[m[1].toLowerCase().replace(/\s+/g, ' ')];
      if (!n || n > 400) continue;
      const kind = (m[2] || '').trim().toLowerCase(), unit = m[3].toLowerCase();
      // "within 28 days of receiving this letter": the date it reached you isn't known, so it's counted from the letter's date
      const date = unit.startsWith('month') ? addMonths(base, n) : unit.startsWith('week') ? addDays(base, n * 7) : kind === 'working' ? addWorkingDays(base, n) : addDays(base, n);
      return { date, why, working: kind === 'working' };
    }
  }
  return null;
}
// ---------- the date something runs out: passports, licences, MOT certificates, cards, policies ----------
const EXPIRY = /\b(date of expiry|expiry date|expiry|expires(?: on)?|expiration date|valid until|valid to|valid till|valid thru|good until|cover ends|insurance ends|period of insurance ends|end date|renewal date|date of renewal|mot (?:runs out|expires)|expiry of (?:this|the) (?:certificate|licence|card|passport))\b/i;
// UK passports print "12 MAR /MARS 30": English and French month, two-figure year
const bilingual = (l) => String(l).replace(/\b(\d{1,2})\s+([A-Z]{3,4})\s*\/\s*[A-ZÉÛ]{3,}\.?\s+(\d{2}|\d{4})\b/i, (m, d, mo, y) => `${d} ${mo} ${y.length === 2 ? '20' + y : y}`);
function findExpiry(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(EXPIRY); if (!m) continue;
    // the date after the words on the same line, else on the next line (passports and licences print the label above the value)
    const after = lines[i].slice(m.index + m[0].length);
    let d = dateIn(after) || dateIn(bilingual(after));
    if (!d && lines[i + 1]) d = dateIn(lines[i + 1]) || dateIn(bilingual(lines[i + 1]));
    if (d) return { date: d, why: (lines[i] + (dateIn(after) ? '' : ' ' + (lines[i + 1] || ''))).slice(0, 200) };
  }
  return null;
}
module.exports = { suggest, findDeadline, findExpiry };
