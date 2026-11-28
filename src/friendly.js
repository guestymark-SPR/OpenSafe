'use strict';
/** Turns system error messages into plain words, keeping the original for "Copy details". */
const CODES = {
  ENOENT: 'OpenSafe couldn\'t find that file or folder. It may have been moved, renamed or deleted.',
  EACCES: 'Windows didn\'t let OpenSafe open that file or folder. It may be read-only, or need permission.',
  EPERM: 'Windows didn\'t let OpenSafe change that file. It may be read-only, or open in another app.',
  EBUSY: 'That file is open in another app. Close it there and try again.',
  ENOSPC: 'The drive is full. Free some space and try again.',
  EROFS: 'That drive is read-only, so OpenSafe can\'t save to it.',
  EEXIST: 'A file with that name is already there.',
  EMFILE: 'Too many files are open at once. Try again in a moment.',
  ENOTDIR: 'That isn\'t a folder.',
  EISDIR: 'That\'s a folder, not a file.',
  ETIMEDOUT: 'It took too long to answer. Check the connection and try again.',
  ECONNREFUSED: 'Nothing answered at that address. Check it\'s switched on and on the same Wi-Fi.',
  ENOTFOUND: 'That address couldn\'t be found. Check the internet connection.'
};
const CODE_RE = /\b(E[A-Z]{3,12})\b/;
function friendly(err) {
  const msg = String((err && err.message) || err || 'Something went wrong');
  const code = (err && err.code) || (msg.match(CODE_RE) || [])[1];
  // only system errors ("EBUSY: resource busy…"), never OpenSafe's own messages
  if (code && CODES[code] && ((err && err.syscall) || /^(Error:\s*)?E[A-Z]+[:,]/.test(msg))) return { message: CODES[code], details: msg, code };
  return { message: msg, details: null, code: code || null };
}
module.exports = { friendly, CODES };
