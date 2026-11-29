'use strict';
// Sorts Documents and Data into folders by what's in them, offline: the words OpenSafe has read from the files,
// the title and the sender. It never sends anything anywhere. It's word-matching, not understanding, so:
//  - your own folders count first: a folder called "Harley" gets things that mention Harley;
//  - a sender you've filed before goes where you put it last time (learned when you move things);
//  - otherwise it scores a set of everyday topics, and only files something when one topic clearly wins.

// [folder, words that suggest it (regex sources, matched as whole words, any case), names a folder of yours might
//  already have for it]. Weight: 3 for a word in the title or sender, 1 in the text (each word counted once).
const TOPICS = [
  ['Military & Veterans UK', ['veterans uk', 'armed forces compensation', 'afcs', 'armed forces pension', 'spva', 'service personnel and veterans', 'ministry of defence', 'war pension', 'service leaver', 'medical discharge', 'regiment', 'royal (?:engineers|logistic corps|signals|artillery)', 'army', 'british army', 'mod', 'jpa', 'f med ?\\d+', 'veterans? card', 'op herrick'],
    ['military', 'veterans', 'army', 'afcs', 'mod', 'forces', 'service']],
  ['Child maintenance', ['child maintenance', 'cms', 'maintenance calculation', 'paying parent', 'receiving parent', 'collect and pay', 'direct pay', 'maintenance arrears'], ['child maintenance', 'cms', 'children', 'kids']],
  ['Benefits', ['dwp', 'department for work and pensions', 'universal credit', 'personal independence payment', 'pip', 'employment and support allowance', 'esa', 'jobseeker', 'mandatory reconsideration', 'benefit', 'benefits', 'jobcentre', 'sscs', 'carer.?s allowance', 'attendance allowance'], ['benefits', 'dwp', 'pip', 'universal credit']],
  ['Tax', ['hmrc', 'hm revenue', 'self assessment', 'tax code', 'p60', 'p45', 'p11d', 'tax return', 'utr', 'unique taxpayer', 'national insurance', 'tax year', 'income tax', 'tax refund', 'paye'], ['tax', 'hmrc']],
  ['Bank & money', ['bank statement', 'statement', 'sort code', 'account number', 'starling', 'nationwide', 'natwest', 'barclays', 'hsbc', 'lloyds', 'santander', 'halifax', 'monzo', 'revolut', 'balance brought forward', 'opening balance', 'closing balance', 'overdraft', 'credit card', 'credit limit', 'loan', 'isa', 'savings', 'interest rate', 'direct debit', 'standing order'], ['bank', 'banking', 'money', 'finance', 'finances', 'statements', 'savings']],
  ['Pensions', ['pension', 'pensions', 'annuity', 'state pension', 'pension statement', 'lump sum', 'retirement'], ['pension', 'pensions', 'retirement']],
  ['Health', ['nhs', 'gp', 'surgery', 'hospital', 'appointment', 'prescription', 'clinic', 'consultant', 'diagnosis', 'referral', 'dental', 'dentist', 'optician', 'physiotherapy', 'outpatient', 'discharge summary', 'medication', 'pharmacy', 'mental health', 'therapy'], ['health', 'medical', 'nhs', 'doctor', 'gp', 'hospital']],
  ['Home', ['council tax', 'tenancy', 'landlord', 'rent', 'mortgage', 'energy', 'electricity', 'gas', 'octopus', 'british gas', 'edf', 'e\\.on', 'ovo', 'water', 'severn trent', 'thames water', 'broadband', 'bt', 'virgin media', 'sky', 'tv licen[cs]e', 'tv licensing', 'meter reading', 'kwh', 'home insurance', 'boiler', 'deposit protection'], ['home', 'house', 'household', 'bills', 'utilities', 'energy', 'flat']],
  ['Vehicles', ['dvla', 'dvsa', 'v5c', 'logbook', 'mot', 'vehicle', 'registration', 'mileage', 'harley', 'harley-davidson', 'mercedes', 'mercedes-benz', 'motorcycle', 'motorbike', 'car', 'garage', 'tyres?', 'service history', 'parking', 'pcn', 'penalty charge', 'notice of intended prosecution', 'speed camera', 'speeding', 'driving licence', 'vehicle tax', 'road tax', 'breakdown', 'rac', 'aa'], ['vehicles', 'vehicle', 'car', 'cars', 'bike', 'motorbike', 'harley', 'mercedes', 'motoring']],
  ['Insurance', ['insurance', 'insurer', 'policy number', 'policy schedule', 'policy document', 'certificate of insurance', 'premium', 'renewal', 'excess', 'no claims', 'claim number', 'aviva', 'admiral', 'direct line', 'bennetts', 'lv=?', 'axa', 'churchill', 'hastings'], ['insurance', 'policies', 'insurances']],
  ['Legal & complaints', ['solicitors?', 'court', 'tribunal', 'claim form', 'ombudsman', 'complaint', 'complaints', 'subject access', 'data protection', 'house of commons', 'member of parliament', 'mp', 'legal', 'without prejudice', 'judgment', 'hearing', 'appeal'], ['legal', 'complaints', 'complaint', 'solicitor', 'court', 'mp']],
  ['Work', ['payslip', 'pay slip', 'employer', 'contract of employment', 'salary', 'job offer', 'interview', 'p60', 'hr', 'human resources', 'notice period', 'redundancy', 'cv'], ['work', 'job', 'jobs', 'employment', 'career']],
  ['Receipts & orders', ['receipt', 'order confirmation', 'order number', 'your order', 'invoice', 'dispatched', 'despatched', 'delivery', 'delivered', 'amazon', 'ebay', 'refund', 'warranty', 'guarantee', 'thank you for your order', 'thanks for your order', 'vat no', 'subtotal', 'total paid'], ['receipts', 'orders', 'purchases', 'shopping', 'invoices']],
  ['Travel', ['booking', 'booking confirmation', 'reservation', 'hotel', 'flight', 'ferry', 'eurotunnel', 'check-in', 'check in', 'itinerary', 'booking\\.com', 'airbnb', 'boarding pass', 'campsite', 'holiday'], ['travel', 'trips', 'holidays', 'holiday', 'bookings']],
  ['Identity', ['passport', 'birth certificate', 'marriage certificate', 'deed poll', 'national insurance number', 'proof of identity', 'driving licence', 'photocard'], ['identity', 'id', 'personal', 'certificates']],
  ['Pets', ['vet', 'vets', 'veterinary', 'microchip', 'pet insurance', 'worming', 'flea', 'kennel', 'dog', 'puppy'], ['pets', 'pet', 'dogs', 'dog', 'vet']],
  ['Boat', ['marina', 'mooring', 'berth', 'rya', 'yacht', 'boat', 'hull', 'cardiff bay', 'sailing', 'antifouling', 'mmsi'], ['boat', 'yacht', 'sailing', 'marina']]
];
const COMPILED = TOPICS.map(([folder, words, aliases]) => ({ folder, aliases, words: words.map(w => ({ w, re: new RegExp(`(?<![\\w])${w}(?![\\w])`, 'i') })) }));
// words that need exact case to count, as they're also ordinary words ("MOD", "MP", "PIP", "BT", "AA", "RAC", "GP", "CMS", "HR", "CV", "ESA")
const CASE = new Set(['mod', 'mp', 'pip', 'bt', 'aa', 'rac', 'gp', 'cms', 'hr', 'cv', 'esa', 'utr', 'mot', 'jpa', 'isa', 'rya', 'pcn', 'vet']);
for (const t of COMPILED) for (const x of t.words) if (CASE.has(x.w)) x.re = new RegExp(`(?<![\\w])${x.w.toUpperCase()}(?![\\w])`);

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const yearOf = (e) => (e.docDate || e.textDate || e.createdAt || '').slice(0, 4);

/**
 * Where an entry should go. ctx: { folders: [existing folder paths of this kind], rules: [{ kind, from, folder }], byYear }
 * Returns { folder, why, score, sure } or null.
 */
function classify(e, ctx = {}) {
  const title = String(e.title || ''), from = String(e.from || (e.suggest && e.suggest.from) || '');
  const text = Object.values(e.text || {}).join('\n').slice(0, 20000);
  const head = title + '\n' + from;
  const folders = (ctx.folders || []).filter(Boolean);
  const withYear = (f) => (ctx.byYear && yearOf(e) && !/ \/ \d{4}$/.test(f) ? `${f} / ${yearOf(e)}` : f);
  // 1. a sender you've filed before
  const rule = from && (ctx.rules || []).find(r => r.kind === e.kind && r.from === norm(from));
  if (rule) return { folder: withYear(rule.folder), why: `From ${from}, like the ones you put there`, score: 99, sure: true, rule: true };
  // 2. your own folders, by their names (the last part: "Vehicles / Harley" → "Harley")
  let best = null;
  for (const f of folders) {
    const leaf = f.split(' / ').pop();
    if (leaf.length < 3 || /^\d{4}$/.test(leaf) || /^(other|misc|stuff|new|old|archive|general)$/i.test(leaf)) continue;
    const re = new RegExp(`(?<![\\w])${leaf.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\w])`, 'i');
    const s = (re.test(head) ? 6 : 0) + (re.test(text) ? 3 : 0);
    // a deeper folder that matches beats its parent ("Vehicles / Harley" over "Vehicles")
    if (s && (!best || s > best.score || (s === best.score && f.length > best.folder.length))) best = { folder: f, why: `Mentions "${leaf}", like your folder`, score: s, own: true };
  }
  // 3. everyday topics
  const scores = COMPILED.map(t => {
    let s = 0; const hits = [];
    for (const { w, re } of t.words) {
      const m = re.exec(head) || re.exec(text);
      if (!m) continue;
      s += re.test(head) ? 3 : 1;
      hits.push(m[0].replace(/\s+/g, ' '));
    }
    return { t, s, hits };
  }).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
  const top = scores[0], second = scores[1];
  if (top) {
    // use a folder of yours that's clearly for this topic, if there is one
    const mine = folders.find(f => f.toLowerCase() === top.t.folder.toLowerCase())
      || folders.find(f => f.split(' / ').some(part => top.t.aliases.includes(part.toLowerCase())));
    const label = [...new Set(top.hits.map(h => /^[A-Z0-9]{2,}$/.test(h) ? h : h.toLowerCase()))].slice(0, 3).join(', ');
    const topic = { folder: mine || top.t.folder, why: `Mentions ${label}`, score: top.s, margin: top.s - (second ? second.s : 0) };
    // an own folder named in the letter wins unless the topic is overwhelming
    if (!best || topic.score > best.score * 2) best = topic;
  }
  if (!best) return null;
  const sure = best.own ? best.score >= 3 : best.score >= 3 && best.margin >= 2;
  return { folder: withYear(best.folder), why: best.why, score: best.score, sure };
}

module.exports = { classify, TOPICS, norm };
