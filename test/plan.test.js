'use strict';
// 2.45: projects and plans: mind map, pros and cons, steps, budget; and reading the secretary's suggestions.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const P = require('../src/plan');
const { Store } = require('../src/store');

function tmpStore() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opensafe-')); const s = new Store(dir); s.load(); return s; }

test('normPlan makes a middle node, fixes bad parents and loops, and limits sizes', () => {
  const p = P.normPlan({}, 'Boat restoration');
  assert.equal(p.map.nodes.length, 1);
  assert.equal(p.map.nodes[0].text, 'Boat restoration');
  const q = P.normPlan({ map: { nodes: [{ id: 'r', text: 'Root' }, { id: 'a', text: 'A', parent: 'b' }, { id: 'b', text: 'B', parent: 'a' }, { id: 'c', text: 'C', parent: 'nope' }] }, tasks: [{ text: '' }, { text: 'Sand hull', cost: -5, due: 'soon' }] });
  assert.equal(q.map.nodes.find(n => n.id === 'c').parent, 'r');
  // a and b point at each other: at least one is put back on the middle, so the map has no loop
  const a = q.map.nodes.find(n => n.id === 'a'), b = q.map.nodes.find(n => n.id === 'b');
  assert.ok(a.parent === 'r' || b.parent === 'r');
  assert.equal(q.tasks.length, 1);
  assert.equal(q.tasks[0].cost, 0);
  assert.equal(q.tasks[0].due, '');
});

test('ticking a step with a cost adds it to spent once, and unticking takes it off', () => {
  const p = P.normPlan({ budget: 100000, tasks: [{ id: 't1', text: 'Antifoul', cost: 25000 }, { id: 't2', text: 'New sails', cost: 120000 }] }, 'Boat');
  P.tickTask(p, 't1', true, '2026-11-30');
  P.tickTask(p, 't1', true, '2026-11-30');
  let s = P.planStats(p, '2026-11-30');
  assert.equal(s.spent, 25000);
  assert.equal(s.estimate, 145000);
  assert.equal(s.left, 75000);
  assert.equal(s.pct, 50);
  P.tickTask(p, 't1', false, '2026-11-30');
  s = P.planStats(p, '2026-11-30');
  assert.equal(s.spent, 0);
});

test('pros and cons: score adds weights, best option found', () => {
  const c = { options: [
    { id: 'x', name: 'Repair engine', points: [{ side: 'pro', w: 3 }, { side: 'con', w: 2 }] },
    { id: 'y', name: 'Replace engine', points: [{ side: 'pro', w: 3 }, { side: 'pro', w: 1 }, { side: 'con', w: 3 }] }
  ] };
  assert.equal(P.optionScore(c.options[0]), 1);
  assert.equal(P.optionScore(c.options[1]), 1);
  assert.deepEqual(P.bestOptions(c), ['x', 'y']);
  c.options[0].points.push({ side: 'pro', w: 1 });
  assert.deepEqual(P.bestOptions(c), ['x']);
});

test('adding and removing branches keeps steps, unlinked', () => {
  const p = P.normPlan({}, 'House');
  const n = P.addNode(p, p.map.nodes[0].id, 'Kitchen');
  const k = P.addNode(p, n.id, 'Worktops');
  assert.notDeepEqual([n.x, n.y], [k.x, k.y]);
  p.tasks.push({ id: 't', text: 'Measure', node: k.id });
  P.removeNode(p, n.id);
  assert.equal(p.map.nodes.length, 1);
  assert.equal(p.tasks[0].node, '');
  assert.match(P.outline(P.normPlan({ map: { nodes: [{ id: 'r', text: 'House' }, { id: 'a', text: 'Kitchen', parent: 'r', done: true }] } })), /House\n {2}- Kitchen \(done\)/);
});

test('the secretary\'s lists are read, and chat around them left out', () => {
  const t = 'Here are some ideas:\n\n- Hull and deck\n- **Engine**\n2. Electrics.\n* Engine\nThat should help!';
  assert.deepEqual(P.parseList(t), ['Hull and deck', 'Engine', 'Electrics']);
  const pc = P.parseProsCons('PRO: cheaper to run\n- CON: needs a lift out\n**CHECK:** the survey\nOther text');
  assert.deepEqual(pc, { pros: ['cheaper to run'], cons: ['needs a lift out'], checks: ['the survey'] });
});

test('projects: save, rename, plan ops, reminders, brief, delete', () => {
  const s = tmpStore();
  assert.throws(() => s.saveProject({ name: ' ' }), /name/);
  const boat = s.saveProject({ name: 'Boat restoration', kind: 'Boat', aim: 'Ready to sail by June' });
  assert.equal(boat.status, 'Active');
  assert.equal(boat.plan.map.nodes[0].text, 'Boat restoration');
  assert.throws(() => s.saveProject({ name: 'boat restoration' }), /already/);
  const renamed = s.saveProject({ id: boat.id, name: 'Moody restoration' });
  assert.equal(renamed.plan.map.nodes[0].text, 'Moody restoration');
  assert.equal(renamed.aim, 'Ready to sail by June');
  const t = { project: boat.id };
  let plan = s.planOp(t, 'addNodes', { parent: '', texts: ['Hull', 'Engine', ''] });
  assert.equal(plan.map.nodes.length, 3);
  plan = s.planOp(t, 'addTasks', { texts: ['Book lift out'] });
  plan.tasks[0].due = '2026-12-02'; plan.tasks[0].cost = 30000; plan.budget = 500000;
  plan = s.savePlan(t, plan);
  const rem = s.reminders(new Date('2026-11-30T12:00:00Z'), 30).filter(r => r.projectId === boat.id);
  assert.equal(rem.length, 1);
  assert.match(rem[0].assetName, /Book lift out \(Moody restoration\)/);
  plan = s.planOp(t, 'tick', { task: plan.tasks[0].id, done: true });
  assert.equal(P.planStats(plan).spent, 30000);
  assert.equal(s.reminders(new Date('2026-11-30T12:00:00Z'), 30).filter(r => r.projectId).length, 0);
  plan.choices.push({ id: 'c1', q: 'Engine', options: [{ id: 'o1', name: 'Rebuild', points: [] }] });
  s.savePlan(t, plan);
  plan = s.planOp(t, 'addPoints', { choice: 'c1', option: 'o1', points: [{ side: 'con', text: 'Takes weeks' }] });
  assert.equal(plan.choices[0].options[0].points[0].side, 'con');
  const b = s.planBrief(t);
  assert.match(b.text, /Project: Moody restoration \(Boat\)/);
  assert.match(b.text, /- Hull/);
  assert.match(b.text, /\[x\] Book lift out, by 2026-12-02, about £300\.00/);
  assert.match(b.text, /Con \(weight 2\): Takes weeks/);
  // kept after reopening
  const s2 = new Store(s.dir); s2.load();
  assert.equal(s2.projects()[0].plan.tasks.length, 1);
  s2.deleteProject(boat.id);
  assert.equal(s2.projects().length, 0);
});

test('a case gets a plan, even one made only from its letters', () => {
  const s = tmpStore();
  s.saveCase({ name: 'CMS recalculation', aim: 'Use pension income' });
  let plan = s.planOp({ caseName: 'CMS recalculation' }, 'addTasks', { texts: ['Ring CMS'] });
  assert.equal(plan.map.nodes[0].text, 'CMS recalculation');
  assert.equal(s.getPlan({ caseName: 'cms recalculation' }).tasks[0].text, 'Ring CMS');
  assert.throws(() => s.savePlan({ caseName: 'No such case' }, {}), /not found/);
  assert.match(s.planBrief({ caseName: 'CMS recalculation' }).text, /What they want from it: Use pension income/);
});

test('plan prompts: asks for a plain list or PRO/CON lines, and warns off stating prices or rules as facts', () => {
  const ai = require('../src/ai');
  ai.setName('Mark Guest');
  const m = ai.planPrompt('planIdeas', 'Project: Boat', { node: 'Hull', path: 'Boat' });
  assert.match(m[0].content, /never state prices, laws, regulations, grants or safety rules as facts/);
  assert.match(m[1].content, /under "Hull"/);
  assert.match(m[1].content, /starting with "- "/);
  assert.match(ai.planPrompt('planProsCons', 'x', { q: 'Engine?', option: 'Rebuild' })[1].content, /PRO: …\nCON: …\nCHECK: …/);
  assert.match(ai.planPrompt('planReview', 'x', {}, 'Timeline here')[1].content, /What has happened in the case so far[\s\S]*Timeline here/);
  assert.ok(ai.PLAN_KINDS.includes('planNext'));
});

test('Ask the secretary also finds the items and projects a question is about', () => {
  const s = tmpStore();
  s.saveAsset({ name: 'Moody 37', category: 'Boat', location: 'Cardiff Bay', purchasePrice: 45000, notes: 'Survey due in March' });
  s.saveAsset({ name: 'Kettle', category: 'Kitchen' });
  const p = s.saveProject({ name: 'Boat restoration', aim: 'Re-rig the Moody' });
  s.planOp({ project: p.id }, 'addNodes', { texts: ['Rigging'] });
  const r = s.askThings('when is the Moody survey due?');
  assert.deepEqual(r.items.map(x => x.title), ['Moody 37']);
  assert.match(r.items[0].text, /Notes: Survey due in March/);
  assert.match(r.items[0].text, /£45,000\.00/);
  assert.deepEqual(r.projects.map(x => x.title), ['Boat restoration']);
  assert.deepEqual(s.askThings('what is the weather').items, []);
  const ai = require('../src/ai');
  const m = ai.askPrompt('when is the survey?', [], [{ kind: 'item', title: 'Moody 37', text: r.items[0].text }]);
  assert.match(m[1].content, /\[1\] Item recorded in OpenSafe: "Moody 37"/);
  assert.doesNotMatch(m[1].content, /Passages from/);
});

test('key points: letters from others, not your own guides and notes; always or never on its page', () => {
  const s = tmpStore();
  s.data.settings.letterFrom = { name: 'Mark Guest' };
  const GUIDE = 'Step 1. Ask CMS for a mandatory reconsideration within one month of the decision.\nThey decided to award £15,500. You must send the form within 28 days.';
  const LETTER = 'Dear Mr Guest\n\nWe have decided to make an award of £15,500. Please send copies of your hospital letters within 28 days of the date of this letter.\n\nYours sincerely';
  const add = (title, from, text) => { const e = s.saveLibraryEntry({ kind: 'document', title, from, docDate: '2026-11-10' }); s.addLibraryFile(e.id, 'a.txt', Buffer.from(text)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, text); return s.getLibraryEntry(e.id); };
  const guide = add('CMS Medical Discharge Guide', '', GUIDE);
  assert.ok(!(guide.points || []).length, 'own guide: no key points');
  assert.ok(!(add('My notes', 'Mark Guest', GUIDE).points || []).length, 'from me: none');
  assert.ok((add('Award', 'Veterans UK', GUIDE).points || []).length, 'from someone else: read');
  assert.ok((add('Award letter', '', LETTER).points || []).length, 'looks like a letter: read');
  assert.ok((s.setPointsMode(guide.id, 'on').points || []).length, 'always read');
  assert.ok(!(s.setPointsMode(guide.id, 'off').points || []).length);
  const back = new Store(s.dir); back.load();
  assert.equal(back.getLibraryEntry(guide.id).pointsMode, 'off');
});

test('projects: payments from Money, photos, and the PDF page', () => {
  const s = tmpStore();
  const p = s.saveProject({ name: 'Boat restoration', aim: 'Sail by June' });
  s.budget();
  s.data.budget.transactions.push({ id: 'tx1', date: '2026-11-20', amount: -4599, description: 'CHANDLERY LTD' }, { id: 'tx2', date: '2026-11-21', amount: -1000, description: 'Tesco' });
  assert.equal(s.setTransactionProject(['tx1'], p.id), 1);
  assert.throws(() => s.setTransactionProject(['tx2'], 'nope'), /not found/);
  assert.deepEqual(s.projectTransactions(p.id).map(t => t.id), ['tx1']);
  assert.match(s.planBrief({ project: p.id }).text, /spent £45\.99 \(including £45\.99 in 1 payment from the bank\)/);
  const jpg = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'icon.png'));
  const f = s.addProjectFile(p.id, 'before.png', jpg);
  assert.throws(() => s.addProjectFile(p.id, 'x.exe', jpg), /only photos/);
  let plan = s.planOp({ project: p.id }, 'addNodes', { texts: ['Hull'] });
  s.setProjectFile(p.id, f.id, { caption: 'Hull before', about: 'n:' + plan.map.nodes[1].id });
  s.setProjectFile(p.id, f.id, { about: 'bad value' });
  assert.equal(s.projects()[0].files[0].about, '');
  assert.deepEqual(s.readAttachment(p.id, f.file), jpg);
  // saving the project's details keeps its photos
  s.saveProject({ id: p.id, name: 'Boat restoration', status: 'On hold' });
  assert.equal(s.projects()[0].files.length, 1);
  plan = s.getPlan({ project: p.id });
  plan.tasks.push({ id: 't1', text: 'Book <lift>', due: '2026-11-01', cost: 30000 });
  plan.choices.push({ id: 'c', q: 'Engine?', picked: 'o1', options: [{ id: 'o1', name: 'Rebuild', points: [{ side: 'pro', text: 'Cheaper', w: 3 }] }, { id: 'o2', name: 'Replace', points: [{ side: 'con', text: 'Dear', w: 1 }] }] });
  plan.budget = 100000;
  const html = require('../src/projectpdf').html(plan, { title: 'Boat restoration', aim: 'Sail by June', tx: s.projectTransactions(p.id), photos: [{ src: 'data:image/jpeg;base64,AA', caption: 'Hull before', about: 'Hull' }] }, '2026-11-30');
  assert.match(html, /<svg class="map"/);
  assert.match(html, /Book &lt;lift&gt;/);
  assert.match(html, /class="late">1 Nov 2026/);
  assert.match(html, /Rebuild<\/b> · score \+3 · <b>chosen/);
  assert.match(html, /CHANDLERY LTD \(bank\)/);
  assert.match(html, /Spent<b>£45\.99/);
  assert.match(html, /Hull before · Hull/);
  assert.doesNotMatch(html, /<script/);
  s.removeProjectFile(p.id, f.id);
  assert.equal(s.projects()[0].files.length, 0);
  s.deleteProject(p.id); assert.ok(s.removeProjectFolder(p.id));
});
