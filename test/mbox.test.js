'use strict';
// 2.42: emails from a mailbox file (.mbox).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mb = require('../src/mbox');
const doctext = require('../src/doctext');

test('splits a mailbox into emails, reads who, what and when, and puts ">From" back', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'osmb-')), 'All mail.mbox');
  fs.writeFileSync(f, 'From 123@xxx Wed Jan 01 10:00:00 2026\nFrom: "Veterans UK" <vuk@mod.gov.uk>\nSubject: =?UTF-8?Q?Your_AFCS_claim?=\nDate: Tue, 3 Nov 2026 09:12:00 +0000\nX-Gmail-Labels: Inbox,AFCS\n\nHello\n>From the start.\n\n'
    + 'From 456@xxx Wed Jan 01 10:00:00 2026\nFrom: CMS <cms@dwp.gov.uk>\nSubject: Annual review\nDate: Fri, 6 Nov 2026 14:00:00 +0000\n\nBody two\n');
  const sc = mb.scan(f);
  assert.strictEqual(sc.messages.length, 2);
  const h = sc.messages.map(m => mb.head(f, m, doctext.mime));
  assert.deepStrictEqual(h.map(x => [x.subject, x.from, x.date, x.labels]), [['Your AFCS claim', 'Veterans UK', '2026-11-03', 'Inbox,AFCS'], ['Annual review', 'CMS', '2026-11-06', '']]);
  const eml = mb.message(f, sc.messages[0]).toString();
  assert.ok(!eml.startsWith('From 123'), 'the mailbox line is taken off');
  assert.match(eml, /\nFrom the start\./);
  assert.strictEqual(doctext.emailInfo(Buffer.from(eml)).subject, 'Your AFCS claim');
});

test('a file that is not a mailbox is refused', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'osmb-')), 'x.mbox');
  fs.writeFileSync(f, 'hello');
  assert.throws(() => mb.scan(f), /doesn't look like a mailbox/);
});
