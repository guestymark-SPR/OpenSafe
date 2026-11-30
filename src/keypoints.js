'use strict';
// Key points in a letter, found by its wording (offline, no AI): what they decided, money, levels and percentages,
// things happening on a date, what they want from you, and your right to challenge it. Each point keeps the
// sentence it came from, so you can check it. It matches wording rather than understanding it.
const { findDeadline } = require('./letterinfo');

const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const DATE = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS})\\.?,?\\s+(\\d{4})\\b|\\b(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4})\\b`, 'i');
const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function dateIn(s) {
  const m = String(s).match(DATE); if (!m) return '';
  const [d, mo, y] = m[1] ? [Number(m[1]), MON[m[2].slice(0, 3).toLowerCase()], Number(m[3])] : [Number(m[4]), Number(m[5]), Number(m[6])];
  if (!mo || d < 1 || d > 31 || mo > 12 || y < 1990 || y > 2100) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Each kind: what it's called, and wording that marks it. Checked in this order; a sentence gives one point.
const KINDS = [
  ['decision', 'Decision', [
    /\b(?:we|the (?:secretary of state|decision maker|tribunal|panel|board|department|council|service|scheme))\s+(?:have|has)\s+(?:now\s+)?(?:decided|made a decision|reached a decision|considered (?:your|the) (?:claim|application|request|appeal|complaint) and)\b/i,
    /\b(?:your|the)\s+(?:claim|application|appeal|request|complaint|reconsideration|review)\s+(?:has|have)\s+(?:been\s+)?(?:accepted|refused|rejected|declined|upheld|partly upheld|not upheld|allowed|disallowed|successful|unsuccessful|approved|turned down|dismissed|granted)\b/i,
    /\b(?:we|i)\s+(?:have\s+)?(?:upheld|not upheld|partially upheld|partly upheld|accept(?:ed)?|refuse[ds]?|reject(?:ed)?|cannot accept|are unable to accept|are not able to accept)\s+(?:your|the)\s+(?:claim|application|appeal|complaint|request)\b/i,
    /\b(?:we|i)\s+(?:have\s+)?(?:decided|concluded)\s+(?:that|to|not to)\b/i,
    /\bthe (?:outcome|result) of (?:your|the) (?:claim|review|reconsideration|appeal|complaint|assessment) is\b/i,
    /\b(?:you are|you're) (?:not )?entitled to\b/i,
    /\b(?:we have|we've) (?:awarded|made an award|increased|reduced|stopped|suspended|ended|changed|recalculated|revised)\b/i
  ]],
  ['money', 'Money', [/£\s?\d[\d,]*(?:\.\d{2})?/]],
  ['level', 'Level or percentage', [/\btariff (?:level )?\d{1,2}\b/i, /\blevel \d{1,2}\b/i, /\b\d{1,3}(?:\.\d+)?\s?%/, /\b\d{1,3}(?:\.\d+)? per ?cent\b/i, /\bband [a-h]\b/i, /\b(?:standard|enhanced) rate\b/i]],
  ['wants', 'What they want from you', [
    /\b(?:please|you must|you need to|you should|we need you to|we need|we require|we would like you to|can you|could you)\s+(?:send|provide|return|complete|fill in|tell|let us know|contact|call|phone|sign|attend|confirm|give|supply|submit|forward|ask)\b/i,
    /\b(?:we need|we require|we are waiting for|we have not received|we haven't received)\s+(?:more |further |some |the |your |a |an )?(?:information|evidence|details|documents?|forms?|reply|response|payment)\b/i
  ]],
  ['rights', 'Your right to challenge it', [
    /\b(?:mandatory reconsideration|ask (?:us )?(?:for|to) (?:a )?(?:reconsideration|review|look at (?:it|this|the decision) again)|right (?:of|to) appeal|you (?:can|may) appeal|appeal to (?:a|the) (?:tribunal|first-tier tribunal)|if you disagree|if you are not happy|if you're not happy|independent (?:review|adjudicator|case examiner)|ombudsman)\b/i
  ]],
  ['event', 'Happening on a date', [
    /\b(?:assessment|appointment|hearing|interview|medical|examination|consultation|meeting|visit|review|payment|payments|award|it|this)\b[^.]{0,60}\b(?:on|from|starting|start(?:s|ing)? on|will be (?:on|held on)|is (?:on|booked for|due on)|takes place on|backdated to|with effect from|effective from)\s+(?:the\s+)?(?:\w+day,?\s+)?\d/i
  ]]
];

function sentencesOf(text) {
  const t = String(text || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ');
  return t.split(/(?<=[.!?])\s+|\n\s*\n/).map(x => x.replace(/\s*\n\s*/g, ' ').trim()).filter(x => x.length > 14 && x.length < 500 && /[a-z]/i.test(x));
}

/**
 * Key points from a letter's words. base = the letter's date (for "within 28 days"). Returns up to `max` points:
 * { kind, label, text (the sentence), date?, amount? }, in the order they appear, deadline first.
 */
function keyPoints(text, base = '', { max = 12 } = {}) {
  const sents = sentencesOf(text), out = [], seen = new Set();
  // boilerplate: footers, data protection, opening hours, our address
  const SKIP = /\b(data protection|privacy notice|personal information|calls? (?:may be|are) recorded|opening hours|textphone|relay uk|lines are open|www\.|https?:|registered (?:office|in england)|company number|vat reg|printed on|page \d+ of)\b/i;
  for (let i = 0; i < sents.length; i++) {
    const s = sents[i];
    if (SKIP.test(s)) continue;
    // "…you can ask us to look at it again. You must do this within one month…": the time limit for challenging it
    const last = out[out.length - 1];
    if (last && last.kind === 'rights' && !last.date && /\bwithin\b/i.test(s) && sents[i - 1] === last.text) {
      const dl = findDeadline(last.text + ' ' + s, base);
      if (dl) { last.date = dl.date; last.text = last.text + ' ' + s; seen.add(s.slice(0, 120).toLowerCase()); continue; }
    }
    for (const [kind, label, res] of KINDS) {
      if (!res.some(re => re.test(s))) continue;
      if (kind === 'money' && !/\b(award|pay|paid|payment|owe|owed|arrears|lump sum|compensation|refund|amount|calculat|maintenance|pension|week|month|year|annum|each|per)\b/i.test(s)) continue;
      if (kind === 'level' && /\binterest\b.*\bapr\b|\bapr\b/i.test(s)) continue;
      const key = s.slice(0, 120).toLowerCase(); if (seen.has(key)) break; seen.add(key);
      const p = { kind, label, text: s };
      const d = dateIn(s); if (d) p.date = d;
      const m = s.match(/£\s?\d[\d,]*(?:\.\d{2})?/); if (m) p.amount = m[0].replace(/\s/g, '');
      out.push(p);
      break;
    }
    if (out.length >= max) break;
  }
  // the reply-by date, worked out the same way as for reminders
  const dl = findDeadline(text, base);
  if (dl && out.some(p => p.text.includes(dl.why) && p.kind === 'rights')) { /* it's the time limit to challenge, already there */ }
  else if (dl && !out.some(p => p.text === dl.why)) out.unshift({ kind: 'deadline', label: 'Reply or act by', text: dl.why, date: dl.date });
  else if (dl) { const p = out.find(x => x.text === dl.why); p.kind = 'deadline'; p.label = 'Reply or act by'; p.date = dl.date; }
  return out.slice(0, max);
}

module.exports = { keyPoints, sentencesOf };
