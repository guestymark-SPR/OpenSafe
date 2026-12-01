'use strict';
// Envelopes and address labels for letters you write (2.67).
// DL (220 × 110 mm) and C5 (229 × 162 mm) envelopes, printed landscape on the envelope itself, with the address
// window area in the lower middle and your address small at the top left (or left off). Or one label on an A4 sheet
// of 3 × 7 labels, 63.5 × 38.1 mm (the same sheet layout as the QR labels: Avery L7160 and similar), at the
// position you choose so a part-used sheet can be used up.

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SIZES = { DL: [220, 110], C5: [229, 162] };
const lines = (name, address) => [name, ...String(address || '').split(/\r?\n|,\s*(?=[A-Z0-9])/)].map(s => String(s || '').trim()).filter(Boolean).slice(0, 8);

/** size: 'DL' | 'C5' | 'label'; to/from: { name, address }; returnAddress: true|false; position: 1–21 for a label. */
function html({ size = 'DL', to = {}, from = {}, returnAddress = true, position = 1 } = {}) {
  const T = lines(to.name, to.address), F = lines(from.name, from.address);
  if (!T.length) throw new Error('There\'s no address to print.');
  const head = '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>Envelope</title>';
  if (size === 'label') {
    const pos = Math.max(1, Math.min(21, Math.round(Number(position) || 1)));
    const cells = Array.from({ length: 21 }, (_, i) => i + 1 === pos ? `<div class="lab"><div>${T.map(esc).join('<br>')}</div></div>` : '<div></div>').join('');
    return `${head}<style>@page{size:A4 portrait;margin:0}body{margin:0;font:11pt/1.3 Arial,'Segoe UI',sans-serif;color:#000}
      .sheet{width:210mm;padding:15.15mm 7.25mm 0;box-sizing:border-box;display:grid;grid-template-columns:repeat(3,63.5mm);grid-auto-rows:38.1mm;column-gap:2.5mm}
      .lab{display:flex;align-items:center;padding:3mm 5mm;box-sizing:border-box;overflow:hidden}</style></head><body><div class="sheet">${cells}</div></body></html>`;
  }
  const [w, h] = SIZES[size] || SIZES.DL;
  const big = size === 'C5';
  return `${head}<style>@page{size:${w}mm ${h}mm;margin:0}html,body{margin:0;width:${w}mm;height:${h}mm;font-family:Arial,'Segoe UI',sans-serif;color:#000}
    .page{position:relative;width:${w}mm;height:${h}mm;overflow:hidden}
    .from{position:absolute;left:10mm;top:8mm;font-size:8pt;line-height:1.25;max-width:80mm}
    .from b{font-weight:normal;color:#444;font-size:7pt;display:block;margin-bottom:1mm}
    .to{position:absolute;left:${big ? 95 : 85}mm;top:${big ? 70 : 45}mm;font-size:${big ? 13 : 12}pt;line-height:1.35;max-width:${w - (big ? 105 : 95)}mm}</style></head>
    <body><div class="page">${returnAddress && F.length ? `<div class="from"><b>If undelivered, please return to:</b>${F.map(esc).join('<br>')}</div>` : ''}<div class="to">${T.map(esc).join('<br>')}</div></div></body></html>`;
}
module.exports = { html, SIZES, lines };
