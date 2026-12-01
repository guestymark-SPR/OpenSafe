'use strict';
// Bundle PDF: chosen Documents and Data entries in one PDF, in date order, with a contents page
// and page numbers on every page (for an MP, a tribunal, a solicitor or an appeal).
// Electron-free so it can be tested: main.js passes in renderHtml(html) -> PDF bytes.

const path = require('path');
const { PDFDocument, StandardFonts, rgb, degrees } = require('pdf-lib');
const redact = require('./redact');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ukDate = (s) => s ? new Date(s + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const extOf = (f) => path.extname(f || '').toLowerCase();
const IMG_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp' };
const A4 = [595.28, 841.89];
// Nothing from the internet is loaded while pages are drawn (emails can contain web pictures).
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:">`;
const PAGE_CSS = `<style>*{box-sizing:border-box} body{font:10.5pt/1.45 "Segoe UI",Arial,sans-serif;color:#1d1d1b;margin:0}
  img{max-width:100%} table{border-collapse:collapse} td,th{vertical-align:top} pre{white-space:pre-wrap;word-break:break-word;font:9.5pt/1.4 Consolas,monospace}
  .eh{border-bottom:1px solid #bbb;padding-bottom:6pt;margin-bottom:10pt} .eh h1{font-size:14pt;margin:0 0 4pt} .eh div{font-size:9pt;color:#444}
  img:not([src^="data:"]){display:none} .note{font-size:8.5pt;color:#777;margin-bottom:8pt} .sheet{font-size:8.5pt} .sheet td{border:1px solid #ddd;padding:2pt 4pt}</style>`;
const page = (body, title) => `<!doctype html><html><head><meta charset="utf-8">${CSP}<title>${esc(title || '')}</title>${PAGE_CSS}</head><body>${body}</body></html>`;

/** A page for a phone call (what you noted) or for how a letter you sent went (proof of posting). '' if neither. */
function callOrPostingHtml(e) {
  const c = e.call, p = e.posting;
  const row = (k, v) => v ? `<tr><th style="text-align:left;padding:4pt 12pt 4pt 0;vertical-align:top;white-space:nowrap">${esc(k)}</th><td style="padding:4pt 0">${esc(v).replace(/\n/g, '<br>')}</td></tr>` : '';
  if (c) {
    return `<h1 style="font-size:16pt">Note of a phone call</h1><table style="border-collapse:collapse;font-size:11pt">
      ${row('Date', ukDate(e.docDate || e.textDate))}${row('Time', c.time)}${row(c.direction === 'in' ? 'Call from' : 'Call to', e.from)}${row('Number', c.phone)}${row('Spoke to', c.person)}
      ${row('Length', c.minutes ? `${c.minutes} minute${c.minutes === 1 ? '' : 's'}` : '')}${row('Call reference', e.ref)}${row('What was said', e.notes)}${row('What they promised', c.promise)}${row('To be done by', ukDate(e.actBy))}</table>
      <p style="font-size:9pt;color:#666;margin-top:18pt">Written by me in OpenSafe${e.createdAt ? ` on ${ukDate(String(e.createdAt).slice(0, 10))}` : ''}.</p>`;
  }
  if (e.sent && p && (p.method || p.tracking || p.deliveredOn)) {
    return `<h1 style="font-size:16pt">How this was sent</h1><table style="border-collapse:collapse;font-size:11pt">
      ${row('Letter', e.title)}${row('To', e.from)}${row('Sent by', p.method)}${row('Tracking number', p.tracking)}${row('Posted on', ukDate(p.postedOn))}${row('Delivered on', ukDate(p.deliveredOn))}${row('Signed for by', p.signedBy)}</table>
      <p style="font-size:9pt;color:#666;margin-top:18pt">Add the Post Office receipt or a screenshot of the tracking page to this letter in OpenSafe to include them as well.</p>`;
  }
  return '';
}
/** Order entries: by the date on them (no date last, then by when added). */
function orderEntries(entries, order = 'oldest') {
  const key = (e) => e.docDate || e.textDate || ''; // the date on it, typed in or read from it
  const out = entries.slice().sort((a, b) => {
    const ka = key(a), kb = key(b);
    if (ka && kb && ka !== kb) return order === 'newest' ? kb.localeCompare(ka) : ka.localeCompare(kb);
    if (!ka !== !kb) return ka ? -1 : 1;
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  });
  return out;
}

// Characters the built-in PDF font can draw (for page numbers)
function winAnsi(s) {
  return String(s || '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

/** HTML for a file that isn't a PDF or JPEG/PNG picture, or null if it can't go in a PDF. */
async function fileHtml(name, buffer, viewer) {
  const ext = extOf(name);
  if (IMG_MIME[ext]) return page(`<img style="display:block;margin:0 auto;max-height:250mm;object-fit:contain" src="data:${IMG_MIME[ext]};base64,${buffer.toString('base64')}">`, name);
  let v = await viewer.view(name, buffer);
  if (v.kind === 'email') {
    // Exchange's internal addresses (</o=ExchangeLabs/…>) mean nothing on paper: names and real addresses only
    const ad = (x) => String(x || '').replace(/<[^<>]*>/g, (m) => m.includes('@') ? m : '').replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ').trim();
    v = Object.assign({}, v, { from: ad(v.from), to: ad(v.to), cc: ad(v.cc) });
    const head = `<div class="eh"><h1>${esc(v.subject || '(no subject)')}</h1>${v.from ? `<div><b>From:</b> ${esc(v.from)}</div>` : ''}${v.to ? `<div><b>To:</b> ${esc(v.to)}</div>` : ''}${v.cc ? `<div><b>Cc:</b> ${esc(v.cc)}</div>` : ''}${v.date ? `<div><b>Date:</b> ${esc(v.date)}</div>` : ''}${v.attachments && v.attachments.length ? `<div><b>Attachments:</b> ${v.attachments.map(a => esc(a.name)).join(', ')}</div>` : ''}</div>`;
    return page(head + (v.html ? v.html : `<pre>${esc(v.text)}</pre>`), v.subject);
  }
  if (v.kind === 'html') return page(v.html, name);
  if (v.kind === 'sheet' || v.kind === 'xlsx') {
    const sheets = v.sheets || [];
    return page(sheets.map(s => `<h3>${esc(s.name)}</h3><table class="sheet">${(s.rows || []).map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`).join(''), name);
  }
  if (v.kind === 'text') return page(`<pre>${esc(v.text)}</pre>`, name);
  return null;
}

async function imagePage(out, name, buffer) {
  const img = extOf(name) === '.png' ? await out.embedPng(buffer) : await out.embedJpg(buffer);
  const landscape = img.width > img.height;
  const [W, H] = landscape ? [A4[1], A4[0]] : A4;
  const m = 28, s = Math.min((W - 2 * m) / img.width, (H - 2 * m - 14) / img.height);
  const p = out.addPage([W, H]);
  p.drawImage(img, { x: (W - img.width * s) / 2, y: (H - img.height * s) / 2 + 7, width: img.width * s, height: img.height * s });
  return 1;
}

const MARK_RGB = { yellow: [1, 0.85, 0], green: [0.3, 0.78, 0.43], pink: [1, 0.41, 0.67], blue: [0.27, 0.59, 1] };
/** A highlight (fractions of the page as shown) drawn on a PDF page, whatever its rotation. */
function drawMark(page, k) {
  const box = page.getCropBox(), r = ((page.getRotation().angle % 360) + 360) % 360, W = box.width, H = box.height;
  const map = (u, v) => r === 90 ? [v * W, u * H] : r === 180 ? [W * (1 - u), v * H] : r === 270 ? [W * (1 - v), H * (1 - u)] : [u * W, (1 - v) * H];
  const a = map(k.x0, k.y0), b = map(k.x1, k.y1);
  const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]);
  const [cr, cg, cb] = MARK_RGB[k.color] || MARK_RGB.yellow;
  page.drawRectangle({ x: box.x + x, y: box.y + y, width: Math.abs(a[0] - b[0]), height: Math.abs(a[1] - b[1]), color: rgb(cr, cg, cb), opacity: 0.38, blendMode: 'Multiply' });
}

/** Number every page at the bottom centre, the right way up whatever the page's rotation. */
async function stampNumbers(doc, label = '') {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages(), N = pages.length, size = 9;
  pages.forEach((p, i) => {
    const text = winAnsi(`${label ? label + '  ·  ' : ''}Page ${i + 1} of ${N}`);
    const tw = font.widthOfTextAtSize(text, size);
    const box = p.getCropBox(), r = ((p.getRotation().angle % 360) + 360) % 360;
    const gap = 16, padX = 5, padY = 3;
    // anchor (start of the text baseline) and direction for each rotation
    let x, y;
    if (r === 90) { x = box.x + box.width - gap; y = box.y + box.height / 2 - tw / 2; }
    else if (r === 180) { x = box.x + box.width / 2 + tw / 2; y = box.y + box.height - gap; }
    else if (r === 270) { x = box.x + gap; y = box.y + box.height / 2 + tw / 2; }
    else { x = box.x + box.width / 2 - tw / 2; y = box.y + gap; }
    const a = [0, 90, 180, 270].includes(r) ? r : 0, rad = a * Math.PI / 180;
    const map = (du, dv) => [x + du * Math.cos(rad) - dv * Math.sin(rad), y + du * Math.sin(rad) + dv * Math.cos(rad)];
    const [rx, ry] = map(-padX, -padY - 2);
    p.drawRectangle({ x: rx, y: ry, width: tw + 2 * padX, height: size + 2 * padY, color: rgb(1, 1, 1), opacity: 0.85, rotate: degrees(a) });
    p.drawText(text, { x, y, size, font, color: rgb(0.2, 0.2, 0.2), rotate: degrees(a) });
  });
}

function contentsHtml(title, rows, total, { prepared }) {
  return page(`<style>h1{font-size:18pt;margin:0 0 2pt} .muted{color:#666;font-size:9pt} table{width:100%;margin-top:14pt}
    th{text-align:left;font-size:8.5pt;color:#666;font-weight:600;padding:4pt;border-bottom:1px solid #999}
    td{padding:5pt 4pt;border-bottom:1px solid #e4e4e4;font-size:9.5pt} .n{width:24pt;color:#666} .r{text-align:right;white-space:nowrap} .d{white-space:nowrap}
    .sub{color:#666;font-size:8.5pt} .miss{color:#a33;font-size:8.5pt} .notes{font-size:8.5pt;margin-top:2pt;padding-left:6pt;border-left:2pt solid #f2c200}</style>
    <h1>${esc(title)}</h1><div class="muted">Contents · ${rows.length} document${rows.length === 1 ? '' : 's'} · ${total} pages · prepared ${esc(prepared)}</div>
    <table><thead><tr><th class="n">No.</th><th>Date</th><th>From</th><th>Title</th><th class="r">Pages</th></tr></thead><tbody>
    ${rows.map((r, i) => `<tr><td class="n">${i + 1}</td><td class="d">${esc(ukDate(r.docDate)) || '—'}</td><td>${esc(r.from || '')}</td>
      <td>${esc(r.title)}${r.ref ? `<div class="sub">Ref: ${esc(r.ref)}</div>` : ''}${(r.notes || []).length ? `<div class="notes">${r.notes.map(n => `<div>p.${n.at + (r.start - r.firstAt)}: ${esc(n.note)}</div>`).join('')}</div>` : ''}${r.missing.length ? `<div class="miss">Not included: ${r.missing.map(esc).join(', ')}</div>` : ''}</td>
      <td class="r">${r.pages ? (r.pages === 1 ? r.start : `${r.start}–${r.start + r.pages - 1}`) : '—'}</td></tr>`).join('')}
    </tbody></table>`, title);
}

/**
 * @param entries   library entries ({ id, title, from, docDate, ref, createdAt, files:[{id,name}] })
 * @param readFile  (entryId, fileId) -> { name, buffer }
 * @param renderHtml (html) -> Promise<Uint8Array> PDF (A4)
 * @param viewer    ./viewer (to turn emails, Word and Excel files into pages)
 * @returns { bytes, pages, documents, skipped: string[] }
 */
async function buildBundle({ attachments = false, entries, readFile, renderHtml, viewer, title = 'Bundle', order = 'oldest', contents = true, numbers = true, now = new Date(), marks = false, redact: hide = null, ocrWords = null, progress = () => {}, frontHtml = '' }) {
  if (!entries || !entries.length) throw new Error('Choose at least one document.');
  const list = orderEntries(entries, order);
  const body = await PDFDocument.create();
  const rows = [], skipped = [];
  for (const e of list) {
    const row = { title: e.title, from: e.from, docDate: e.docDate || e.textDate || '', ref: e.ref, start: body.getPageCount() + 1, pages: 0, missing: [], notes: [] };
    for (const f of e.files || []) {
      let name = f.name;
      try {
        const r = readFile(e.id, f.id);
        name = r.name || name;
        const ext = extOf(name);
        let added = 0;
        if (ext === '.pdf') {
          let src;
          try { src = await PDFDocument.load(r.buffer, { ignoreEncryption: true }); } catch (_) { throw new Error('the PDF couldn\'t be read'); }
          const first = body.getPageCount();
          const pages = await body.copyPages(src, src.getPageIndices());
          pages.forEach(p => body.addPage(p)); added = pages.length;
          if (marks) for (const k of (e.marks || []).filter(m => m.fileId === f.id && m.page <= pages.length).sort((a, b) => a.page - b.page || a.y0 - b.y0)) {
            drawMark(body.getPage(first + k.page - 1), k);
            if (k.note) row.notes.push({ at: first + k.page, note: k.note, text: k.text });
          }
        } else if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
          try { added = await imagePage(body, name, r.buffer); } catch (_) { added = 0; }
        }
        if (!added && ext !== '.pdf') {
          const html = await fileHtml(name, r.buffer, viewer);
          if (!html) throw new Error('this kind of file can\'t go in a PDF');
          const src = await PDFDocument.load(await renderHtml(html));
          const pages = await body.copyPages(src, src.getPageIndices());
          pages.forEach(p => body.addPage(p)); added = pages.length;
        }
        if (!added) throw new Error('nothing to show');
        row.pages += added;
        // an email's attachments, each after a small page saying what it is and which email it came with
        if (attachments && (ext === '.eml' || ext === '.msg') && viewer.emailAttachments) {
          for (const a of viewer.emailAttachments(r.buffer, name)) {
            const aext = extOf(a.name);
            try {
              const sep = await PDFDocument.load(await renderHtml(page(`<div style="margin-top:80mm;text-align:center"><div style="font-size:10pt;color:#666;text-transform:uppercase;letter-spacing:.08em">Attachment</div>
                <h1 style="font-size:18pt;margin:8pt 0">${esc(a.name)}</h1><div style="font-size:10.5pt;color:#444">Attached to the email "${esc(e.title)}"${e.from ? ` from ${esc(e.from)}` : ''}${e.docDate ? `, ${esc(ukDate(e.docDate))}` : ''}</div></div>`, a.name)));
              let pages = 0;
              const before = body.getPageCount();
              (await body.copyPages(sep, sep.getPageIndices())).forEach(p => body.addPage(p));
              if (aext === '.pdf') {
                const src = await PDFDocument.load(a.bytes, { ignoreEncryption: true });
                (await body.copyPages(src, src.getPageIndices())).forEach(p => { body.addPage(p); pages++; });
              } else if (aext === '.jpg' || aext === '.jpeg' || aext === '.png') {
                pages = await imagePage(body, a.name, a.bytes);
              } else {
                const html = await fileHtml(a.name, a.bytes, viewer);
                if (html) { const src = await PDFDocument.load(await renderHtml(html)); (await body.copyPages(src, src.getPageIndices())).forEach(p => { body.addPage(p); pages++; }); }
              }
              if (!pages) { while (body.getPageCount() > before) body.removePage(body.getPageCount() - 1); throw new Error('this kind of file can\'t go in a PDF'); }
              row.pages += pages + 1;
              (row.atts = row.atts || []).push(a.name);
            } catch (err) { row.missing.push(a.name); skipped.push(`${e.title}: the attachment ${a.name} (${err.message || 'couldn\'t be read'})`); }
          }
        }
      } catch (err) {
        row.missing.push(name);
        skipped.push(`${e.title}: ${name} (${err.code === 'VAULT_LOCKED' ? 'in the locked vault' : err.message || 'couldn\'t be read'})`);
      }
    }
    // a phone call, or proof of how a letter was sent: a page written from what you recorded
    const notePage = callOrPostingHtml(e);
    if (notePage) {
      try {
        const src = await PDFDocument.load(await renderHtml(page(notePage, e.title)));
        const pages = await body.copyPages(src, src.getPageIndices());
        pages.forEach(p => body.addPage(p)); row.pages += pages.length;
      } catch (err) { skipped.push(`${e.title}: the ${e.call ? 'call note' : 'posting details'} (${err.message || 'couldn\'t be made'})`); }
    }
    row.firstAt = row.start;
    rows.push(row);
  }
  if (!body.getPageCount()) throw new Error('None of the chosen files could be put in a PDF.\n\n' + skipped.join('\n'));
  // hide private details: every page becomes a picture with the details blacked out
  let found = null, body2 = body;
  if (redact.active(hide)) {
    progress('Hiding private details…');
    const r = await redact.redactPdf(await body.save(), hide, { ocrWords });
    found = r.found;
    body2 = await PDFDocument.load(r.bytes);
    title = redact.redactText(title, hide);
    for (const row of rows) { row.title = redact.redactText(row.title, hide); row.from = redact.redactText(row.from, hide); row.ref = redact.redactText(row.ref, hide); row.missing = row.missing.map(m => redact.redactText(m, hide)); row.notes = row.notes.map(n => Object.assign({}, n, { note: redact.redactText(n.note, hide) })); }
  }

  const out = await PDFDocument.create();
  let front = 0;
  // pages that go after the contents page and before the documents (a case's summary and chronology)
  let frontPdf = null;
  if (frontHtml) { try { frontPdf = await PDFDocument.load(await renderHtml(frontHtml)); } catch (err) { skipped.push(`The summary and chronology (${err.message || 'couldn\'t be made'})`); } }
  const extra = frontPdf ? frontPdf.getPageCount() : 0;
  if (contents) {
    const prepared = now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
    // The contents page count changes the page numbers it lists, so draw it until it settles.
    let pdf = null;
    for (let tries = 0, guess = 1; tries < 4; tries++) {
      const shifted = rows.map(r => Object.assign({}, r, { start: r.start + guess + extra }));
      pdf = await PDFDocument.load(await renderHtml(contentsHtml(title, shifted, body2.getPageCount() + guess, { prepared })));
      if (pdf.getPageCount() === guess) break;
      guess = pdf.getPageCount();
    }
    const cp = await out.copyPages(pdf, pdf.getPageIndices());
    cp.forEach(p => out.addPage(p)); front = cp.length;
  }
  if (frontPdf) { const fp = await out.copyPages(frontPdf, frontPdf.getPageIndices()); fp.forEach(p => out.addPage(p)); front += fp.length; }
  const bp = await out.copyPages(body2, body2.getPageIndices());
  bp.forEach(p => out.addPage(p));
  if (numbers) await stampNumbers(out, winAnsi(title.replace(/█+/g, '[hidden]')).slice(0, 60));
  out.setTitle(title); out.setProducer('OpenSafe'); out.setCreator('OpenSafe');
  return { bytes: await out.save(), pages: out.getPageCount(), documents: rows.length, front, found, rows: rows.map(r => Object.assign({}, r, { start: r.start + front })), skipped };
}

module.exports = { callOrPostingHtml, buildBundle, fileHtml, orderEntries, stampNumbers, winAnsi, contentsHtml };
