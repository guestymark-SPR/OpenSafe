'use strict';
// Mailbox files (.mbox): Gmail's download (Google Takeout), Thunderbird and Apple Mail exports. Each message starts
// with a line beginning "From " (lines in a message that begin that way are written ">From "). Read on this PC only.
const fs = require('fs');

/** Where each message starts and ends, read in pieces so a big mailbox doesn't fill the memory. */
function scan(file) {
  const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, CH = 4 * 1024 * 1024;
  const starts = [];
  try {
    const first = Buffer.alloc(5); fs.readSync(fd, first, 0, 5, 0);
    if (first.toString('latin1') !== 'From ') throw new Error("This doesn't look like a mailbox (.mbox) file: it should start with a line beginning \"From \".");
    starts.push(0);
    const buf = Buffer.alloc(CH + 6);
    for (let pos = 0; pos < size; pos += CH) {
      const n = fs.readSync(fd, buf, 0, Math.min(CH + 6, size - pos), pos);
      let i = 0;
      while ((i = buf.indexOf('\nFrom ', i, 'latin1')) !== -1 && i < n) { if (i < CH || pos + CH >= size) { const at = pos + i + 1; if (at !== starts[starts.length - 1] && at < size) starts.push(at); } i++; }
    }
    return { size, messages: starts.map((s, k) => ({ start: s, end: k + 1 < starts.length ? starts[k + 1] : size })) };
  } finally { fs.closeSync(fd); }
}

/** One message as an .eml (the "From " line taken off, ">From " put back to "From "). */
function message(file, m) {
  const fd = fs.openSync(file, 'r');
  try {
    const len = Math.min(m.end - m.start, 200 * 1024 * 1024), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, m.start);
    const nl = buf.indexOf('\n'); let body = buf.subarray(nl + 1);
    if (body.indexOf('\n>From ', 0, 'latin1') !== -1 || body.indexOf('>From ', 0, 'latin1') === 0) body = Buffer.from(body.toString('latin1').replace(/^>(>*From )/gm, '$1'), 'latin1');
    return body;
  } finally { fs.closeSync(fd); }
}

/** Subject, sender and date from the first part of a message. */
function head(file, m, mime) {
  const fd = fs.openSync(file, 'r');
  try {
    const len = Math.min(m.end - m.start, 64 * 1024), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, m.start);
    const raw = buf.toString('latin1'), nl = raw.indexOf('\n');
    const end = raw.search(/\r?\n\r?\n/);
    const { headers } = mime.splitPart(raw.slice(nl + 1, end > 0 ? end + 2 : undefined) + '\r\n\r\n');
    const from = mime.decodeWords(headers.from || '').replace(/\s*<[^>]+>\s*$/, '').replace(/^"|"$/g, '').trim();
    const t = Date.parse(String(headers.date || '').replace(/\s*\([^)]*\)\s*$/, ''));
    return { subject: mime.decodeWords(headers.subject || '').trim(), from, date: Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '', labels: mime.decodeWords(headers['x-gmail-labels'] || '').trim(), bytes: m.end - m.start };
  } finally { fs.closeSync(fd); }
}

module.exports = { scan, message, head };
