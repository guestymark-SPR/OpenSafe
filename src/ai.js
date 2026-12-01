'use strict';
// The secretary: an AI model running on this PC through Ollama (https://ollama.com), at http://127.0.0.1:11434.
// Nothing is sent over the internet: only this computer's own address is used, and Ollama's cloud models are refused.
// The prompts ask for plain UK English, only from the papers given, with [1], [2] pointing to where each thing came from.

const BASE = 'http://127.0.0.1:11434';
// Ones that fit an 8 GB graphics card. Sizes and context from ollama.com/library (checked 30 Nov 2026).
const MODELS = [
  { name: 'llama3.1:8b', label: 'Llama 3.1 8B (recommended)', size: '4.9 GB', ctx: 16384 },
  { name: 'qwen3:8b', label: 'Qwen3 8B', size: '5.2 GB', ctx: 16384, noThink: true },
  { name: 'qwen3:4b', label: 'Qwen3 4B (smaller and quicker, less careful)', size: '2.5 GB', ctx: 16384, noThink: true }
];
const isCloud = (m) => /cloud/i.test(String(m || ''));
const info = (m) => MODELS.find(x => x.name === m) || { name: m, ctx: 8192, noThink: /qwen3/i.test(m) };

async function get(p, ms = 2500) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(BASE + p, { signal: ac.signal }); if (!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); } finally { clearTimeout(t); }
}
/** Is Ollama running, which version, and which models it has on this PC (cloud ones left out). */
async function status() {
  try {
    const v = await get('/api/version');
    const t = await get('/api/tags');
    const models = (t.models || []).filter(m => !isCloud(m.name)).map(m => ({ name: m.name, size: m.size || 0 }));
    return { running: true, version: v.version || '', models };
  } catch (_) { return { running: false, version: '', models: [] }; }
}
/** Read a stream of JSON lines (Ollama's streamed replies). */
async function lines(res, each) {
  const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l) each(JSON.parse(l)); }
  }
  if (buf.trim()) each(JSON.parse(buf));
}
/** Download a model into Ollama on this PC. onProgress({ status, total, completed }). */
async function pull(model, onProgress, signal) {
  if (isCloud(model)) throw new Error("That's one of Ollama's cloud models, which would send your papers over the internet. Choose one that runs on this PC.");
  const res = await fetch(BASE + '/api/pull', { method: 'POST', body: JSON.stringify({ model, stream: true }), signal });
  if (!res.ok) throw new Error(`Ollama couldn't download ${model} (${res.status}).`);
  let last = null;
  await lines(res, (j) => { if (j.error) throw new Error(j.error); last = j; if (onProgress) onProgress({ status: j.status || '', total: j.total || 0, completed: j.completed || 0 }); });
  if (!last || last.status !== 'success') throw new Error('The download stopped before it finished. Try again.');
  return true;
}
/** Numbers for each text from an embedding model (POST /api/embed; input can be a list; one embedding back for each). */
async function embed(model, inputs, signal) {
  if (isCloud(model)) throw new Error('That model would send your papers over the internet.');
  const res = await fetch(BASE + '/api/embed', { method: 'POST', body: JSON.stringify({ model, input: inputs, truncate: true, keep_alive: '5m' }), signal });
  if (!res.ok) { let m = ''; try { m = (await res.json()).error || ''; } catch (_) {} throw new Error(`Ollama couldn't work out the meaning (${res.status}${m ? ': ' + m : ''}).`); }
  const j = await res.json();
  if (!Array.isArray(j.embeddings) || j.embeddings.length !== inputs.length) throw new Error('Ollama sent back the wrong number of results.');
  return j.embeddings;
}
/** Ask the model. onToken(text) for each piece as it's written. Returns the whole answer.
 *  maxTokens: the most it may write. With format 'json', small models sometimes keep writing blank lines (or the same
 *  thing over and over) and never finish: that's noticed and stopped, and what was written is mended into JSON.
 *  stallMs: no word at all for this long → stop with a message (the model has hung). */
async function chat({ model, messages, onToken, signal, format, maxTokens, stallMs = 240000 }) {
  if (isCloud(model)) throw new Error('Cloud models are not used: OpenSafe only uses a model on this PC.');
  const m = info(model);
  const body = { model, messages, stream: true, options: { num_ctx: m.ctx, temperature: 0.2 } };
  if (maxTokens) body.options.num_predict = maxTokens;
  if (m.noThink) body.think = false;
  if (format) body.format = format; // 'json': Ollama keeps the answer to valid JSON
  const ac = new AbortController(); let why = '';
  const stop = (w) => { if (!why) { why = w; ac.abort(); } };
  if (signal) { if (signal.aborted) ac.abort(); else signal.addEventListener('abort', () => ac.abort(), { once: true }); }
  let timer = null; const alive = () => { clearTimeout(timer); timer = setTimeout(() => stop('stall'), stallMs); };
  let res;
  alive();
  try { res = await fetch(BASE + '/api/chat', { method: 'POST', body: JSON.stringify(body), signal: ac.signal }); } catch (e) {
    clearTimeout(timer);
    if (signal && signal.aborted) throw e;
    if (why === 'stall') throw new Error('The secretary stopped answering (Ollama may be busy or out of memory). Try again, or close other big programs.');
    if (e.name === 'AbortError') throw e;
    throw new Error("Ollama isn't running. Open Ollama (it starts with Windows once installed), then try again.");
  }
  if (res.status === 404) { clearTimeout(timer); throw new Error(`The model ${model} isn't on this PC yet. Settings → Secretary → Download.`); }
  if (!res.ok) { clearTimeout(timer); throw new Error(`Ollama said no (${res.status}).`); }
  let out = '', checked = 0;
  try {
    await lines(res, (j) => {
      if (j.error) throw new Error(j.error);
      const t = (j.message && j.message.content) || '';
      if (!t) return;
      out += t; alive();
      if (onToken) onToken(t);
      if (format === 'json' && out.length - checked >= 150) { checked = out.length; if (runaway(out)) stop('loop'); } // looked at every 150 characters or so
    });
  } catch (e) {
    if (signal && signal.aborted) { clearTimeout(timer); throw e; }
    if (why === 'stall' && !out.trim()) { clearTimeout(timer); throw new Error('The secretary stopped answering (Ollama may be busy or out of memory). Try again, or close other big programs.'); }
    if (!why) { clearTimeout(timer); throw e; }
  }
  clearTimeout(timer);
  out = out.replace(/<think>[\s\S]*?<\/think>\s*/g, '').trim();
  if (format === 'json') { const fixed = mendJson(out); if (fixed !== null) return fixed; if (why) throw new Error('The secretary got stuck and its answer couldn\'t be used. Try again.'); }
  return out;
}
/** Has a JSON answer gone round in circles? (a long run of blank space, or the same piece written again and again) */
function runaway(out) {
  if (/\s{400,}$/.test(out)) return true;
  if (out.length > 2000) for (let p = 6; p <= 400; p++) { // the same piece, three times in a row, at the very end
    const a = out.slice(-p); if (a.trim().length < 5) continue;
    if (out.slice(-2 * p, -p) === a && out.slice(-3 * p, -2 * p) === a) return true;
  }
  return out.length > 60000;
}
/** JSON that was cut short: closed off at the last point where it made sense. null if nothing usable. */
function mendJson(text) {
  const t = String(text || '').trim();
  try { JSON.parse(t); return t; } catch (_) { /* mend it */ }
  const start = t.indexOf('{'); if (start < 0) return null;
  const stack = [], cuts = []; let inStr = false, esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') { inStr = false; cuts.push([i + 1, stack.slice()]); } continue; }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') { stack.pop(); cuts.push([i + 1, stack.slice()]); if (!stack.length) break; }
    else if (/[0-9el]/.test(c) && /[\s,}\]]/.test(t[i + 1] || ' ')) cuts.push([i + 1, stack.slice()]); // the end of a number, true, false or null
  }
  for (let k = cuts.length - 1; k >= 0 && k > cuts.length - 400; k--) {
    const [at, st] = cuts[k];
    const tryIt = t.slice(start, at).replace(/,\s*$/, '') + st.slice().reverse().join('');
    try { JSON.parse(tryIt); return tryIt; } catch (_) { /* an earlier point */ }
  }
  return null;
}

// ---------- what to ask ----------
let WHO = 'the user'; // their name, from the letter settings
const setName = (n) => { WHO = String(n || '').trim().split(/\s+/)[0] || 'the user'; };
const rules = () => `You are a careful personal secretary helping ${WHO} with their own paperwork.
Rules:
- Use UK English and plain, short sentences. No jargon; explain any official term in brackets.
- Use only the papers given below. Never invent facts, dates, amounts, names or rules. If the papers don't say, say "The papers don't say".
- After each fact, put the number of the paper it came from in square brackets, like [2].
- Quote the exact words for decisions, amounts and deadlines.
- Dates as "12 January 2027". Money as £1,234.56.
- You are not a lawyer or adviser: where it matters, suggest checking with Citizens Advice, the Veterans Welfare Service or a welfare rights adviser.`;
const cut = (t, n) => { t = String(t || '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); return t.length > n ? t.slice(0, n) + '\n[…the rest is left out to fit]' : t; };
const longDate = (d) => d ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'date not known';
function paper(n, e, text, max) {
  const head = [`[${n}] ${e.sent ? `Letter ${WHO} sent` : e.call ? 'Phone call' : 'Letter received'}: "${e.title}"`, e.from && `${e.sent ? 'To' : 'From'}: ${e.from}`, `Date: ${longDate(e.docDate || e.textDate)}`, e.ref && `Reference: ${e.ref}`, e.caseName && `Case: ${e.caseName}`].filter(Boolean).join('\n');
  return `${head}\n---\n${cut(text, max)}\n`;
}
const today = () => longDate(new Date().toISOString().slice(0, 10));

/** Explain one letter. */
function explainPrompt(e, text) {
  return [{ role: 'system', content: rules() }, { role: 'user', content: `Today is ${today()}.\n\nThe paper:\n${paper(1, e, text, 24000)}\n\nExplain this letter to ${WHO} under these headings:\n1. What it is (one or two sentences).\n2. What they have decided or said (quote the key words).\n3. Any money: amounts, how often, from when.\n4. What they want from ${WHO}, and by when.\n5. The options, including any right to challenge it and the time limit.\n6. Anything that looks wrong or unclear and worth asking about.\nKeep it short. Leave out a heading if the letter says nothing about it.` }];
}
/** A plan for the next seven days from what's coming up (a list OpenSafe made from your calendar, Inbox and reminders). */
function weekPrompt(items, inbox) {
  return [{ role: 'system', content: rules() + `\n- Write a short, practical plan for ${WHO}, in plain words, under these headings: "First" (the one to three most urgent things, and why), then one heading per day that has something on it (e.g. "Thursday 3 December"), then "When you can this week" (things with no fixed day), then "Waiting on others". Under each, short bullet points.\n- Use only the list given. Don't invent dates, amounts or tasks. Where something has a deadline, say how many days are left. Leave out a heading that would be empty.` },
    { role: 'user', content: `Today is ${today()}.\n\nThe next seven days:\n${items || '(nothing dated)'}\n${inbox ? `\nLetters in the Inbox not dealt with yet:\n${inbox}\n` : ''}\nWrite the plan.` }];
}
/** Checking a case's evidence list: weak points, evidence that would help, points not listed, as JSON. */
function proofPrompt(caseName, aim, points, timeline, papers) {
  return [{ role: 'system', content: rules() + `\n- Answer with JSON only, with exactly these keys: "points" (a list with one object for each numbered point, {"n": its number, "strength": "strong", "some" or "weak", "why": one sentence on why, from the evidence given, "more": one sentence on what other evidence could help, or ""}) and "missing" (a list of up to 5 objects {"text": a point ${WHO} may also need to show, in the first person, "why": one sentence}).\n- Judge only from the quoted words and the papers given. Never say a point is proven or that a claim will succeed. No legal advice.` },
    { role: 'user', content: `Today is ${today()}.\n\nThe case: "${caseName}"${aim ? `\n${WHO}'s aim: ${aim}` : ''}\n\nWhat ${WHO} needs to show, with the evidence linked to each:\n${points}\n${timeline ? `\nThe case so far (newest last):\n${cut(timeline, 5000)}\n` : ''}\nThe papers:\n${papers || '(none)'}\n\nCheck each point and fill in the JSON.` }];
}
/** What changed between two letters: [1] is the older one. */
function comparePrompt(a, ta, b, tb) {
  return [{ role: 'system', content: rules() }, { role: 'user', content: `Today is ${today()}.\n\nThe older paper:\n${paper(1, a, ta, 14000)}\n\nThe newer paper:\n${paper(2, b, tb, 14000)}\n\nCompare these two papers for ${WHO} under these headings:\n1. What each one is (a sentence each).\n2. What has changed: every amount, date, decision, reason or condition that is different, quoting the words from each with [1] and [2].\n3. What has stayed the same that matters.\n4. What the changes could mean for ${WHO}, and anything that looks wrong, missing or worth asking about. Say plainly where the papers don't say.` }];
}
/** Draft the body of a reply. */
function replyPrompt(e, text, aim, points, history) {
  return [{ role: 'system', content: rules() + `\n- When writing a letter, write it as ${WHO}, in the first person, polite and firm. Write only the body: no addresses, no date, no "Dear…" and no sign-off. Don't put [1] numbers in the letter itself.` },
    { role: 'user', content: `Today is ${today()}.\n\nThe letter being replied to:\n${paper(1, e, text, 18000)}\n${history ? `\nEarlier in this case (newest last):\n${cut(history, 6000)}\n` : ''}\nWhat ${WHO} wants this reply to do: ${aim}\n${points ? `Points to make: ${points}\n` : ''}\nWrite the body of the reply. Quote their reference and the date of their letter in the first sentence. Ask for a reply within a reasonable time (say 14 days) unless their letter gives a time. Put anything you are not sure of in [square brackets] for ${WHO} to fill in.` }];
}
/** Brief on a whole case, or what to do next. */
function casePrompt(name, aim, timeline, papers, mode) {
  const ask = mode === 'next'
    ? `Say what ${WHO} should do next, in order of urgency: for each step, what to do, by when (from the papers), and why. Then list anything still waiting on the other side and how long it has been. Keep it to the steps that matter.`
    : `Brief ${WHO} on this case:\n1. Where it stands now, in two or three sentences.\n2. The key decisions and amounts so far, with dates.\n3. What is outstanding: from ${WHO}, and from them (with how overdue).\n4. Dates coming up.\n5. Anything that looks inconsistent between letters, or worth challenging.`;
  return [{ role: 'system', content: rules() }, { role: 'user', content: `Today is ${today()}.\nCase: ${name}${aim ? `\nWhat ${WHO} wants from it: ${aim}` : ''}\n\nTimeline (from OpenSafe, oldest first):\n${cut(timeline, 9000)}\n\nThe papers (newest first, some shortened):\n${papers}\n\n${ask}` }];
}
/** Answer a question from the passages found by Ask your paperwork. */
function askPrompt(question, hits, things) {
  things = things || [];
  const src = hits.map((h, i) => `[${i + 1}] "${h.title}"${h.from ? ` from ${h.from}` : ''}, ${longDate(h.date)}${h.where ? ` (${h.where})` : ''}:\n${h.passage}`).join('\n\n');
  const rec = things.map((x, i) => `[${hits.length + i + 1}] ${x.kind === 'item' ? 'Item' : 'Project'} recorded in OpenSafe: "${x.title}"\n${cut(x.text, 3000)}`).join('\n\n');
  return [{ role: 'system', content: rules() }, { role: 'user', content: `Today is ${today()}.\n\n${src ? `Passages from ${WHO}'s papers:\n${src}\n\n` : ''}${rec ? `What ${WHO} has recorded about their things and projects:\n${rec}\n\n` : ''}Question: ${question}\n\nAnswer in a few sentences using only what is above, with [numbers]. If it doesn't answer the question, say so and suggest what to look for.` }];
}

// ---------- plans: projects and the Plan tab on cases ----------
const planRules = () => `You are a practical planning assistant helping ${WHO} think through their own project or problem.
Rules:
- Use UK English and plain, short sentences.
- Work from the plan given below. You may add ideas from general knowledge, but never state prices, laws, regulations, grants or safety rules as facts: say what to check and who with (for example a surveyor, Building Control, a Gas Safe registered engineer, a qualified electrician, Citizens Advice).
- Don't invent facts about ${WHO}, their things or their papers. If something isn't in the plan, say it isn't known.
- Be specific to this project, not generic. Short items, no more than about 15 words each.`;
const PLAN_ASK = {
  planIdeas: (a) => `Suggest 5 to 8 sub-topics to add under "${a.node}" on the mind map${a.path ? ` (it sits under: ${a.path})` : ''}. Don't repeat anything already on the map.\nAnswer with ONLY a list, one per line, each line starting with "- ". No headings and no other text.`,
  planSteps: (a) => `Break this into clear steps, in the order to do them: "${a.goal}". Between 4 and 12 steps. Leave out steps already on the plan.\nAnswer with ONLY a list, one per line, each line starting with "- ". No headings and no other text.`,
  planProsCons: (a) => `The choice: "${a.q || 'which option'}". Option being weighed up: "${a.option}"${a.others ? ` (the other options are: ${a.others})` : ''}.\nList the pros and cons of this option for this project, and anything ${WHO} should check before deciding. Leave out points already written down.\nAnswer with ONLY lines in this form, one per line:\nPRO: …\nCON: …\nCHECK: …`,
  planReview: () => `Look over the whole plan and tell ${WHO}, under these headings:\n1. What looks missing or not thought through yet.\n2. Risks, and things that could cost more or take longer than expected.\n3. The order to do things in, if the steps look out of order.\n4. What to check, and who with, before spending money.\nKeep it short and specific to this plan.`,
  planNext: () => `Say what ${WHO} should do next on this plan: the 3 to 5 most useful next steps, in order, each with why. Take account of steps already done, dates and the money left.`
};
/** Ask about a plan. brief: the plan as text (store.planBrief), extra: a case's timeline when there is one. */
function planPrompt(kind, brief, args, extra) {
  return [{ role: 'system', content: planRules() }, { role: 'user', content: `Today is ${today()}.\n\nThe plan (from OpenSafe):\n${cut(brief, 14000)}${extra ? `\n\nWhat has happened in the case so far (oldest first):\n${cut(extra, 6000)}` : ''}\n\n${PLAN_ASK[kind](args || {})}` }];
}

/** Ideas for saving, from the habits OpenSafe worked out from the statements. */
function moneyPrompt(summary, question, payments) {
  return [{ role: 'system', content: `You are a careful, practical helper looking at ${WHO}'s own spending, worked out from their bank statements.
Rules:
- Use UK English and plain, short sentences. Money as £1,234.
- Use only the figures below. Never invent amounts, prices, interest rates, deals or products. Don't name or recommend banks, cards, loans, investments or other financial products.
- Be specific: each idea should name the category or place and the sum it could save, worked out from the figures given (say how).
- Be kind and realistic, not preachy. Essentials (food, energy, rent) can be trimmed, not cut.
- You are not a financial adviser. For free, impartial money guidance, mention MoneyHelper (backed by the government); for debt worries, Citizens Advice or StepChange.` },
    { role: 'user', content: `Today is ${today()}.\n\n${cut(summary, 9000)}${payments ? `\n\nPayments that match the question (from the statements; the totals were worked out by OpenSafe, so use them rather than adding up yourself):\n${cut(payments, 9000)}` : ''}\n\n${question ? `Question: ${question}\n\nAnswer it from the figures and payments above, quoting dates and amounts. If they don't answer it, say so. Then add up to two ideas for saving, if they fit.` : `Give ${WHO}:\n1. Three to five ideas for saving more, biggest saving first, each with the sum a year and how it was worked out.\n2. One habit that's already going well, if the figures show one.\n3. A realistic amount to move to savings each month, from what's left over, and when (for example on payday).`}` }];
}
/** The Inbox: what a new letter is, what it wants, by when, which case, and whether it needs a reply. Answered as JSON. */
/** Getting ready for an appointment: questions to ask and things to bring, each from the papers, as JSON. */
function apptPrompt(a, papers, timeline) {
  return [{ role: 'system', content: rules() + `\n- Answer with JSON only, with exactly these keys: "questions" (a list of up to 8 objects, each {"text": a question or point ${WHO} could raise, in the first person, "from": the number of the paper it comes from, or 0 if it's general}) and "bring" (a list of up to 8 objects, each {"text": something to take along, "from": the paper number, or 0}).\n- Put first anything the papers themselves ask ${WHO} to bring or do. Don't repeat anything already in ${WHO}'s own questions or list. No legal or medical advice.` },
    { role: 'user', content: `Today is ${today()}.\n\nThe appointment: ${a.title}, ${longDate(a.date)}${a.time ? ' at ' + a.time : ''}${a.where ? ', ' + a.where : ''}.${a.notes ? `\n${WHO}'s notes: ${a.notes}` : ''}${a.questions ? `\n${WHO}'s questions already: ${a.questions}` : ''}${a.bring ? `\nAlready on the list to bring: ${a.bring}` : ''}\n${timeline ? `\nThe case so far (newest last):\n${cut(timeline, 5000)}\n` : ''}\nThe papers:\n${papers || '(none)'}\n\nSuggest questions and things to bring, in the JSON.` }];
}
/** Getting ready for a phone call: a one-page sheet from the case's papers and earlier calls, as JSON. */
function callPrepPrompt(who, aim, papers, timeline, known) {
  return [{ role: 'system', content: rules() + `\n- Answer with JSON only, with exactly these keys: "purpose" (one sentence: what ${WHO} wants from this call, from ${WHO}'s aim if given, otherwise from what's outstanding in the papers), "opening" (one or two sentences ${WHO} can say at the start: who they are and why they're calling, with the main reference number if there is one), "references" (a list of up to 6 objects {"label": what it is, e.g. "CMS case number", "value": copied exactly from the papers or the known details, "from": the paper's number, or 0 for the known details}), "lastTime" (up to 5 objects {"text": what was said or promised last time, or what their latest letter says, "from": the paper's number}), "ask" (up to 8 objects {"text": a question to ask, in the first person, "from": the paper's number or 0}), "haveReady" (up to 6 objects {"text": something to have to hand, such as a letter, a date or a figure, "from": the paper's number or 0}).\n- Only references that appear in the papers or the known details. Never make up a number, name, date or amount.\n- Keep each item short: one line.` },
    { role: 'user', content: `Today is ${today()}.\n\n${WHO} is about to phone: ${who || '(not said)'}.${aim ? `\n${WHO}'s aim for the call: ${aim}` : ''}\n\nKnown details (from ${WHO}'s contacts):\n${known || '(none)'}\n\n${timeline ? `The timeline so far:\n${cut(timeline, 5000)}\n\n` : ''}The papers:\n${papers}\n\nFill in the JSON.` }];
}
/** Payments with no category: which of the user's categories each one goes in, as JSON. */
function catPrompt(cats, groups) {
  return [{ role: 'system', content: `You sort ${WHO}'s bank payments into their own budget categories.
Rules:
- Answer with JSON only: {"items": [{"n": the payment's number, "category": one category name copied exactly from the list, or "" if you can't tell, "why": a few words, "rule": the shop or payee's name copied exactly from the description (a word or two that would pick out the same payee next time), or ""}]}.
- One entry for every numbered payment, in order.
- Use only the categories listed. Never make one up. If a payment could be several things (a general store, a person's name, a bank transfer with no clue), give "" rather than guess.
- Money in (+) is usually income, a refund or a transfer; money out (−) is spending.
- Moves between ${WHO}'s own accounts, or to savings, go in a transfers or savings category if there is one.` },
    { role: 'user', content: `The categories (name: what kind):
${cats.map(c => `- ${c.name}: ${c.kind || 'spending'}`).join('\n')}

The payments (number. description [type] amount, how many times, dates):
${groups.map(g => `${g.n}. ${g.desc}${g.type ? ` [${g.type}]` : ''} ${g.amount}${g.count > 1 ? `, ${g.count} times` : ''}, ${g.dates}`).join('\n')}

Fill in the JSON.` }];
}
function inboxPrompt(e, text, cases, noun = 'letter') {
  const L = (str) => noun === 'letter' ? str : str.replace(/\bletter\b/g, noun).replace(/\bThe letter\b/g, 'The ' + noun).replace(/\bLetter received\b/g, 'Email received').replace(/\bLetter sent\b/g, 'Email sent');
  return [{ role: 'system', content: rules() + L(`\n- Answer with JSON only, with exactly these keys: "summary" (2 or 3 plain sentences), "action" (one of: "nothing", "reply", "send something", "pay", "phone them", "go to an appointment", "keep for records"), "whatToDo" (one short sentence, or ""), "deadline" (the date to act by as YYYY-MM-DD, only if the letter gives one or a period from its date; otherwise ""), "deadlineWords" (the letter's exact words for that deadline, or ""), "caseName" (exactly one name from the list of cases if it clearly belongs to it, otherwise ""), "needsReply" (true or false)., and "appointment" (only if the letter sets or invites ${WHO} to a specific appointment, assessment, hearing, meeting or phone call at a set date: an object {"what": a few words, e.g. "PIP assessment", "date": YYYY-MM-DD, "time": HH:MM or "", "endTime": HH:MM or "", "where": the address or "by phone" or "video call", or ""}; otherwise null). Never guess a date or time that the letter doesn't give.`) },
    { role: 'user', content: L(`Today is ${today()}.\n\nThe letter:\n${paper(1, e, text, 16000)}\n\n${WHO}'s cases: ${cases.length ? cases.map(c => `"${c}"`).join(', ') : '(none)'}\n\nRead the letter and fill in the JSON.`) }];
}
/** The story of a case so far, from everything in it (letters, emails, calls, replies), with numbered references. */
function storyPrompt(name, aim, items) {
  return [{ role: 'system', content: rules() + `
- Answer with JSON only, with exactly these keys:
  "story": the story of the case from the start to today, as 2 to 6 short paragraphs in plain words, in date order, saying who did what and when. After every fact put the number of the item it comes from in square brackets, like [3] or [3][7]. Only use numbers from the list.
  "where": where things stand today, in 2 or 3 sentences, with item numbers.
  "todo": what still needs doing, most urgent first: a list of {"what": one short sentence, "by": the date to do it by as YYYY-MM-DD only if an item gives one or a period from its date, otherwise "", "who": "me" if ${WHO} has to do it or "them" if the other side does, "refs": [item numbers]}. At most 8.
  "waiting": what ${WHO} is waiting for from the other side: a list of {"what": one short sentence, "since": YYYY-MM-DD or "", "refs": [item numbers]}. At most 6.
- Never guess a date, amount or name that the items don't give. If something isn't clear, say so in the story.` },
  { role: 'user', content: `Today is ${today()}.\nCase: "${name}"${aim ? `\n${WHO}'s aim: ${aim}` : ''}\n\nEverything in the case, oldest first:\n${items}\n\nWrite the JSON.` }];
}
/** Group papers, emails and calls that aren't in a case yet into cases (new ones, or ones that already exist). */
function findCasesPrompt(cases, items) {
  return [{ role: 'system', content: rules() + `
- ${WHO} keeps "cases": each case is one matter with one organisation or about one subject (a claim, a complaint, a dispute, an appeal, an application, a repair), with all its letters, emails and phone calls.
- Answer with JSON only, with exactly these keys:
  "addTo": items that clearly belong to one of the existing cases: a list of {"caseName": exactly one of the existing case names, "items": [item numbers], "why": one short sentence}.
  "newCases": new cases for items that clearly belong together and to none of the existing cases: a list of {"name": a short plain name, 2 to 5 words, like "PIP claim" or "Boiler repair", "items": [item numbers, at least 2], "why": one short sentence}.
- Leave out anything that isn't clearly part of a matter (adverts, newsletters, one-off receipts, things kept for records). Every item number at most once. If nothing fits, give empty lists.` },
  { role: 'user', content: `Existing cases:\n${cases || '(none yet)'}\n\nPapers, emails and calls not in a case (newest first):\n${items}\n\nWrite the JSON.` }];
}
module.exports = { callPrepPrompt, catPrompt, mendJson, runaway, storyPrompt, findCasesPrompt, weekPrompt, proofPrompt, comparePrompt, apptPrompt, inboxPrompt, moneyPrompt, planPrompt, PLAN_KINDS: Object.keys(PLAN_ASK), setName, BASE, MODELS, isCloud, status, pull, chat, explainPrompt, replyPrompt, casePrompt, askPrompt, cut, paper, embed };
