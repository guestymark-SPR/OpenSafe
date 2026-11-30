'use strict';
// 2.36: phone calls in cases, proof of posting, and Contacts (with details read from letters).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Store } = require('../src/store');
const statement = require('../src/statement');
const bundle = require('../src/bundle');
const ci = require('../src/contactinfo');
const pv = require('../src/phoneview');

function tmpStore() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'opensafe-')); const s = new Store(dir); s.load(); return s; }
const iso = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const withText = (s, input, text) => { const e = s.saveLibraryEntry(input); s.addLibraryFile(e.id, 'scan.txt', Buffer.from(text)); s.setLibraryText(e.id, s.getLibraryEntry(e.id).files[0].id, text); return s.getLibraryEntry(e.id); };

test('a phone call: kept like a letter, with its own details, a promise reminder, and it is not a reply', () => {
  const s = tmpStore();
  const sent = s.saveLibraryEntry({ kind: 'document', title: 'MR request', from: 'CMS', sent: true, docDate: iso(-20), expectBy: iso(-1), caseName: 'CMS recalc' });
  const call = s.saveLibraryEntry({ kind: 'document', docType: 'Phone call', title: 'Call to CMS', from: 'CMS', docDate: iso(-5), ref: 'CR-1', caseName: 'CMS recalc', actBy: iso(-2), notes: 'Asked about my pension',
    call: { direction: 'out', time: '10:15', person: 'Sarah', minutes: '25', promise: 'a call back', phone: '0800 171 2345' } });
  assert.deepStrictEqual(call.call, { direction: 'out', time: '10:15', person: 'Sarah', minutes: 25, promise: 'a call back', phone: '0800 171 2345' });
  // bad values are dropped
  const odd = s.saveLibraryEntry({ kind: 'document', docType: 'Phone call', title: 'x', call: { direction: 'sideways', time: '25:99', minutes: 'lots' } });
  assert.deepStrictEqual([odd.call.direction, odd.call.time, odd.call.minutes], ['out', '', null]);
  // changing the type away from Phone call drops the call details
  assert.strictEqual(s.saveLibraryEntry(Object.assign({}, odd, { docType: 'Letter' })).call, undefined);
  // the call after the letter isn't its reply: the letter still has no reply
  const rs = s.replyStatus();
  assert.strictEqual(rs[sent.id].replied, false);
  assert.strictEqual(rs[sent.id].overdue, true);
  const rem = s.reminders(new Date(), 30).filter(r => r.libraryId === call.id);
  assert.deepStrictEqual(rem.map(r => r.kind), ['Promised on a call, not done']);
});

test('proof of posting: how it was sent, tracking and delivery, cleaned; only for things you sent', () => {
  const s = tmpStore();
  const e = s.saveLibraryEntry({ kind: 'document', title: 'MR', from: 'CMS', sent: true, docDate: iso(-10), posting: { method: 'Royal Mail Signed For', tracking: 'ab 1234 5678 9gb', postedOn: iso(-10), deliveredOn: iso(-9), signedBy: 'SMITH' } });
  assert.deepStrictEqual(e.posting, { method: 'Royal Mail Signed For', tracking: 'AB123456789GB', postedOn: iso(-10), deliveredOn: iso(-9), signedBy: 'SMITH' });
  assert.strictEqual(s.saveLibraryEntry({ kind: 'document', title: 'x', sent: true, posting: { method: 'Pigeon' } }).posting, undefined);
  assert.strictEqual(s.saveLibraryEntry({ kind: 'document', title: 'y', sent: false, posting: { method: 'Email' } }).posting, undefined);
});

test('statements and bundles include calls and how letters were sent', () => {
  const entries = [
    { id: 'a', title: 'Letter', from: 'CMS', docDate: '2026-03-02', createdAt: '1', files: [] },
    { id: 'b', title: 'Call to CMS', from: 'Child Maintenance Service', docType: 'Phone call', docDate: '2026-03-10', ref: 'CR-991', notes: 'Asked why my pension was not used.', actBy: '2026-03-17', createdAt: '2',
      call: { direction: 'out', time: '10:15', person: 'Sarah', minutes: 25, promise: 'a call back within 5 working days', phone: '0800 171 2345' } },
    { id: 'c', title: 'MR', from: 'CMS', sent: true, docDate: '2026-03-20', createdAt: '3', posting: { method: 'Royal Mail Signed For', tracking: 'AB123456789GB', postedOn: '2026-03-20', deliveredOn: '2026-03-21', signedBy: 'SMITH' } }
  ];
  const text = statement.draft('CMS', entries, {}, { name: 'Mark' }, { today: '2026-04-01' });
  assert.match(text, /On 10 March 2026 at 10:15, I phoned Child Maintenance Service on 0800 171 2345 and spoke to Sarah\. The call lasted 25 minutes\. The call reference is CR-991 \(document 2\)\./);
  assert.match(text, /This was to be done by 17 March 2026\. As of 1 April 2026, it has not been\./);
  assert.match(text, /I sent it by Royal Mail Signed For \(tracking number AB123456789GB\) on 20 March 2026\. It was delivered on 21 March 2026 and signed for by SMITH\./);
  assert.doesNotMatch(text, /such as phone calls/);
  const callPage = bundle.callOrPostingHtml(entries[1]);
  assert.match(callPage, /Note of a phone call/); assert.match(callPage, /Sarah/); assert.match(callPage, /CR-991/);
  assert.match(bundle.callOrPostingHtml(entries[2]), /How this was sent[\s\S]*AB123456789GB[\s\S]*SMITH/);
  assert.strictEqual(bundle.callOrPostingHtml(entries[0]), '');
});

test('contact details are read from letters, leaving out your own', () => {
  const me = { address: '1 Test Road\nBirmingham\nB26 3AA', phone: '07700 900123' };
  const cms = 'Child Maintenance Service\nPO Box 249\nMitcheldean\nGL14 9AJ\n\nMr M Smith\n1 Test Road\nBirmingham\nB26 3AA\nPhone: 0800 171 2345\nTextphone: 0800 232 1975\nCall me back on 07700 900123\nwww.gov.uk/child-maintenance-service';
  const out = ci.fromLetters([{ from: 'Child Maintenance Service', text: { a: cms } }, { from: 'Me', sent: true, text: { a: 'x' } }], me);
  const c = out['child maintenance service'];
  assert.deepStrictEqual(c.phones.map(p => p.number), ['0800 171 2345', '0800 232 1975']);
  assert.strictEqual(c.address, 'Child Maintenance Service\nPO Box 249\nMitcheldean\nGL14 9AJ');
  assert.strictEqual(c.website, 'www.gov.uk/child-maintenance-service');
  // an address in letters from 3+ different senders is yours, even if it isn't in Settings
  const mine = 'Mr M Smith\n5 Other Street\nBirmingham\nB26 9ZZ\n';
  const r = ci.fromLetters(['A Ltd', 'B Ltd', 'C Ltd'].map(n => ({ from: n, text: { a: mine + 'Tel: 0121 496 0000' } })), {});
  assert.ok(Object.values(r).every(x => !x.address));
});

test('Contacts: saved, found in paperwork, used by the letter writer, sent to the phone; calls from the phone import once', () => {
  const s = tmpStore();
  withText(s, { kind: 'document', title: 'Decision', from: 'Child Maintenance Service', ref: '12345678', caseName: 'CMS recalc', docDate: '2026-03-02' }, 'Child Maintenance Service\nPO Box 249\nMitcheldean\nGL14 9AJ\nPhone: 0800 171 2345');
  let v = s.contactsView();
  assert.deepStrictEqual(v.suggested.map(x => [x.name, x.phone, x.stats.letters, x.stats.refs[0]]), [['Child Maintenance Service', '0800 171 2345', 1, '12345678']]);
  const c = s.saveContact({ name: 'Child Maintenance Service', aliases: 'CMS, child maintenance', myRef: '12345678' });
  assert.deepStrictEqual(c.aliases, ['CMS', 'child maintenance']);
  assert.throws(() => s.saveContact({ name: 'cms' }), /already a contact/);
  v = s.contactsView();
  assert.strictEqual(v.suggested.length, 0);
  assert.strictEqual(v.contacts[0].fill.phone, '0800 171 2345');
  assert.match(v.contacts[0].fill.address, /GL14 9AJ/);
  s.saveContact(Object.assign({}, c, { address: v.contacts[0].fill.address, phone: v.contacts[0].fill.phone }));
  const book = s.letterBook();
  assert.match(book.addresses['cms'], /Mitcheldean/);
  assert.strictEqual(book.refs['child maintenance service'], '12345678');
  // a call logged as "CMS" counts for the contact
  s.saveLibraryEntry({ kind: 'document', docType: 'Phone call', title: 'Call', from: 'CMS', call: {} });
  assert.strictEqual(s.contactsView().contacts[0].stats.calls, 1);
  // to the phone
  const view = pv.buildView(s, {});
  assert.deepStrictEqual([view.contacts[0].name, view.contacts[0].phone, view.cases], ['Child Maintenance Service', '0800 171 2345', ['CMS recalc']]);
  // a call logged on the phone
  const calls = [{ id: '00000001-dddd-4ddd-8ddd-dddddddddddd', from: 'Child Maintenance Service', caseName: 'CMS recalc', direction: 'in', date: '2026-04-02', time: '14:05', person: 'Dave', ref: 'CR-2', minutes: 12, notes: 'They rang about the review', promise: 'a letter', promiseBy: '2026-04-16' }];
  const r = s.importPhoneCalls(calls);
  assert.strictEqual(r.added, 1);
  const e = s.data.library.find(x => x.phoneId === calls[0].id);
  assert.deepStrictEqual([e.docType, e.title, e.caseName, e.actBy, e.call.direction, e.call.minutes, e.source], ['Phone call', 'Call from Child Maintenance Service', 'CMS recalc', '2026-04-16', 'in', 12, 'phone']);
  assert.strictEqual(s.importPhoneCalls(calls).skipped, 1);
  assert.throws(() => s.importCapture({ format: 'opensafe-export', version: 10, items: [] }), /newer version/);
  assert.doesNotThrow(() => s.importCapture({ format: 'opensafe-export', version: 7, items: [] }));
  s.deleteContact(c.id);
  assert.strictEqual(s.contactsView().contacts.length, 0);
});
