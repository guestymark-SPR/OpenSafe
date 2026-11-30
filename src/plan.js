'use strict';
// Plans: the tools on a project (a boat restoration, house plans…) and on the Plan tab of a case.
//   map      a mind map: { nodes: [{ id, text, parent, x, y, done }] } (the first node is the middle)
//   choices  pros and cons: [{ id, q, picked, options: [{ id, name, points: [{ id, side: 'pro'|'con', text, w: 1-3 }] }] }]
//   tasks    steps: [{ id, text, due, cost (pence), who, done, doneAt, node }]
//   budget   pence; spend: [{ id, date, text, amount (pence), task }]; notes
// Money is kept in pence, like the Money section.

const crypto = require('crypto');
const id = () => crypto.randomBytes(6).toString('hex');
const str = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const txt = (v, n) => String(v == null ? '' : v).replace(/\r\n?/g, '\n').trim().slice(0, n);
const isoDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '';
const pence = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= 0 && n < 1e12 ? n : 0; };
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : 0; };
const keepId = (v) => /^[A-Za-z0-9_-]{1,40}$/.test(String(v || '')) ? String(v) : id();

/** Tidy a plan from the screen or a file: unknown fields dropped, sizes limited, ids kept. */
function normPlan(p, title) {
  p = p && typeof p === 'object' ? p : {};
  const nodesIn = Array.isArray(p.map && p.map.nodes) ? p.map.nodes.slice(0, 300) : [];
  const nodes = nodesIn.filter(n => n && typeof n === 'object').map(n => ({ id: keepId(n.id), text: str(n.text, 200), parent: n.parent ? String(n.parent) : '', x: num(n.x, -5000, 5000), y: num(n.y, -5000, 5000), done: !!n.done }));
  if (!nodes.length) nodes.push({ id: id(), text: str(title, 200) || 'Plan', parent: '', x: 0, y: 0, done: false });
  nodes[0].parent = '';
  const ids = new Set(nodes.map(n => n.id));
  for (const n of nodes.slice(1)) if (!ids.has(n.parent) || n.parent === n.id) n.parent = nodes[0].id;
  // no loops: walk up from each node; if it never reaches the middle, hang it off the middle
  const byId = new Map(nodes.map(n => [n.id, n]));
  for (const n of nodes.slice(1)) { const seen = new Set([n.id]); let c = byId.get(n.parent); while (c && c.parent) { if (seen.has(c.id)) { n.parent = nodes[0].id; break; } seen.add(c.id); c = byId.get(c.parent); } }
  const choices = (Array.isArray(p.choices) ? p.choices : []).slice(0, 40).filter(c => c && typeof c === 'object').map(c => {
    const options = (Array.isArray(c.options) ? c.options : []).slice(0, 8).filter(o => o && typeof o === 'object').map(o => ({
      id: keepId(o.id), name: str(o.name, 120),
      points: (Array.isArray(o.points) ? o.points : []).slice(0, 60).filter(x => x && str(x.text, 300)).map(x => ({ id: keepId(x.id), side: x.side === 'con' ? 'con' : 'pro', text: str(x.text, 300), w: num(x.w, 1, 3) || 2 }))
    }));
    const picked = options.some(o => o.id === c.picked) ? String(c.picked) : '';
    return { id: keepId(c.id), q: str(c.q, 200), picked, options };
  });
  const tasks = (Array.isArray(p.tasks) ? p.tasks : []).slice(0, 500).filter(t => t && str(t.text, 300)).map(t => ({
    id: keepId(t.id), text: str(t.text, 300), due: isoDate(t.due), cost: pence(t.cost), who: str(t.who, 80), done: !!t.done, doneAt: t.done ? (isoDate(t.doneAt) || '') : '', node: ids.has(t.node) ? String(t.node) : ''
  }));
  const taskIds = new Set(tasks.map(t => t.id));
  const spend = (Array.isArray(p.spend) ? p.spend : []).slice(0, 1000).filter(s => s && pence(s.amount)).map(s => ({ id: keepId(s.id), date: isoDate(s.date), text: str(s.text, 200), amount: pence(s.amount), task: taskIds.has(s.task) ? String(s.task) : '' }));
  return { map: { nodes }, choices, tasks, budget: pence(p.budget), spend, notes: txt(p.notes, 20000) };
}

/** Ticking a step with a cost adds that cost to Spent (and unticking takes it off again), so nothing is counted twice. */
function tickTask(plan, taskId, done, today) {
  const t = plan.tasks.find(x => x.id === taskId); if (!t) return plan;
  t.done = !!done; t.doneAt = done ? today : '';
  plan.spend = plan.spend.filter(s => s.task !== t.id);
  if (done && t.cost) plan.spend.push({ id: id(), date: today, text: t.text, amount: t.cost, task: t.id });
  return plan;
}

/** Score of an option: pros add their weight, cons take it away. */
function optionScore(o) { return (o.points || []).reduce((a, x) => a + (x.side === 'con' ? -1 : 1) * (x.w || 2), 0); }
/** The option(s) with the best score, when there's more than one option and something written. */
function bestOptions(c) {
  const opts = (c.options || []).filter(o => (o.points || []).length);
  if (opts.length < 2) return [];
  const top = Math.max(...opts.map(optionScore));
  return opts.filter(o => optionScore(o) === top).map(o => o.id);
}

/** Progress and money at a glance. */
function planStats(plan, today) {
  const tasks = plan.tasks || [];
  const done = tasks.filter(t => t.done).length;
  const estimate = tasks.reduce((a, t) => a + (t.cost || 0), 0);
  const spent = (plan.spend || []).reduce((a, s) => a + s.amount, 0);
  const left = plan.budget ? plan.budget - spent : null;
  const overdue = today ? tasks.filter(t => !t.done && t.due && t.due < today).length : 0;
  const next = tasks.filter(t => !t.done && t.due).sort((a, b) => a.due.localeCompare(b.due))[0] || tasks.find(t => !t.done) || null;
  return { tasks: tasks.length, done, pct: tasks.length ? Math.round(done * 100 / tasks.length) : 0, estimate, spent, budget: plan.budget || 0, left, over: !!plan.budget && spent > plan.budget, overdue, next: next ? { id: next.id, text: next.text, due: next.due } : null, branches: Math.max(0, plan.map.nodes.length - 1), choices: (plan.choices || []).length };
}

/** A new branch's place. Off the middle: right, left, then round the rest. Further out: fanned out away from the middle. */
const ROOT_ANGLES = [0, 180, -35, 215, 35, 145, -90, 90];
function placeChild(plan, parentId) {
  const nodes = plan.map.nodes, p = nodes.find(n => n.id === parentId) || nodes[0];
  const kids = nodes.filter(n => n.parent === p.id).length, rad = (d) => d * Math.PI / 180;
  if (p === nodes[0]) {
    const ring = Math.floor(kids / 8), a = rad(ROOT_ANGLES[kids % 8] + ring * 22);
    return { x: Math.round(p.x + Math.cos(a) * 300 * (1 + ring * 0.6)), y: Math.round(p.y + Math.sin(a) * 190 * (1 + ring * 0.6)) };
  }
  const gp = nodes.find(n => n.id === p.parent) || nodes[0];
  const base = Math.atan2((p.y - gp.y) / 190, (p.x - gp.x) / 300); // the way out from the parent's parent, evened out for wide bubbles
  const k = kids % 7, step = Math.ceil(k / 2) * (k % 2 ? 1 : -1), ring = Math.floor(kids / 7);
  const a = base + rad(step * 32 + ring * 16), r = 1 + ring * 0.5;
  return { x: Math.round(p.x + Math.cos(a) * 250 * r), y: Math.round(p.y + Math.sin(a) * 130 * r) };
}
function addNode(plan, parentId, text) {
  const t = str(text, 200); if (!t) return null;
  const parent = plan.map.nodes.find(n => n.id === parentId) || plan.map.nodes[0];
  const n = Object.assign({ id: id(), text: t, parent: parent.id, done: false }, placeChild(plan, parent.id));
  plan.map.nodes.push(n); return n;
}
/** Take a branch away, and everything hanging off it (steps on it are kept, unlinked). */
function removeNode(plan, nodeId) {
  const nodes = plan.map.nodes; if (!nodes.length || nodes[0].id === nodeId) return plan;
  const gone = new Set([nodeId]); let grew = true;
  while (grew) { grew = false; for (const n of nodes) if (!gone.has(n.id) && gone.has(n.parent)) { gone.add(n.id); grew = true; } }
  plan.map.nodes = nodes.filter(n => !gone.has(n.id));
  for (const t of plan.tasks) if (gone.has(t.node)) t.node = '';
  return plan;
}

/** The map as an indented outline (for printing, copying and the secretary). */
function outline(plan) {
  const nodes = plan.map.nodes, out = [];
  const walk = (n, d) => { out.push('  '.repeat(d) + (d ? '- ' : '') + n.text + (n.done ? ' (done)' : '')); for (const k of nodes.filter(x => x.parent === n.id)) walk(k, d + 1); };
  if (nodes[0]) walk(nodes[0], 0);
  return out.join('\n');
}

// ---------- reading the secretary's suggestions ----------
const clean = (l) => l.replace(/^\s*(?:[-*•–]|\d+[.)])\s*/, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
/** "- one\n- two" (or 1. 2.) → ['one', 'two']. Headings and chat around the list are left out. */
function parseList(text, max = 15) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    if (!/^\s*(?:[-*•–]|\d+[.)])\s+\S/.test(raw)) continue;
    const l = clean(raw).replace(/[:.]$/, '');
    if (l && l.length <= 300 && !out.some(x => x.toLowerCase() === l.toLowerCase())) out.push(l);
    if (out.length >= max) break;
  }
  return out;
}
/** "PRO: …", "CON: …", "CHECK: …" lines → { pros, cons, checks }. */
function parseProsCons(text) {
  const r = { pros: [], cons: [], checks: [] };
  for (const raw of String(text || '').split('\n')) {
    const m = /^\s*(?:[-*•]\s*)?\**\s*(PRO|CON|CHECK)S?\s*\**\s*[:\-–]\s*\**\s*(.+)$/i.exec(raw); if (!m) continue;
    const t = clean(m[2]); if (!t || t.length > 300) continue;
    const k = { pro: 'pros', con: 'cons', check: 'checks' }[m[1].toLowerCase()];
    if (r[k].length < 12 && !r[k].includes(t)) r[k].push(t);
  }
  return r;
}

module.exports = { normPlan, tickTask, optionScore, bestOptions, planStats, addNode, removeNode, placeChild, outline, parseList, parseProsCons, newId: id };
