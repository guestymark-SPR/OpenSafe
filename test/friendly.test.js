'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const { friendly } = require('../src/friendly');

test('system errors become plain words, with the original kept', () => {
  let err; try { fs.readFileSync('/no/such/folder/file.pdf'); } catch (e) { err = e; }
  const f = friendly(err);
  assert.match(f.message, /couldn't find that file/);
  assert.match(f.details, /^ENOENT/);
  assert.strictEqual(f.code, 'ENOENT');
  for (const [code, word] of [['EBUSY', 'open in another app'], ['ENOSPC', 'drive is full'], ['EACCES', 'permission'], ['EPERM', 'read-only']]) {
    const e = new Error(`${code}: something, open 'C:\\x'`); e.code = code; e.syscall = 'open';
    assert.match(friendly(e).message, new RegExp(word), code);
  }
});

test("OpenSafe's own messages are left alone", () => {
  assert.deepStrictEqual(friendly(new Error('Choose a bank first')), { message: 'Choose a bank first', details: null, code: null });
  const e = new Error('That password is wrong'); e.code = 'EBADPW';
  assert.strictEqual(friendly(e).message, 'That password is wrong');
  // a code we know, but on our own sentence (no system call): not replaced
  const o = new Error('The backup folder is missing'); o.code = 'ENOENT';
  assert.strictEqual(friendly(o).message, 'The backup folder is missing');
});
