'use strict';
// Scanning from a scanner plugged into (or shared with) this Windows PC, through Windows Image Acquisition (WIA),
// the same service Windows Fax and Scan uses. Windows only. PowerShell talks to WIA's scripting objects; nothing
// is installed. Pages come back as JPEG pictures, and the pages of one document become one PDF.

const { execFile } = require('child_process');
const { PDFDocument } = require('pdf-lib');

const JPEG = '{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}'; // WIA's format ID for JPEG
// WIA property IDs: picture kind (colour, greyscale, text), resolution across and down, and on the scanner itself
// which tray to use (feeder or flatbed) and how many pages to take each time
const P = { INTENT: 6146, XRES: 6147, YRES: 6148, HANDLING: 3088, PAGES: 3096 };
const INTENTS = { colour: 1, grey: 2, text: 4 };

const psq = (s) => "'" + String(s).replace(/'/g, "''") + "'";

/** The PowerShell to list the scanners: [{ id, name }] as JSON. */
function listScript() {
  return `$ErrorActionPreference='Stop'; $m = New-Object -ComObject WIA.DeviceManager; $out = @();
foreach ($d in $m.DeviceInfos) { if ($d.Type -eq 1) { $out += @{ id = $d.DeviceID; name = [string]$d.Properties.Item('Name').Value } } }
ConvertTo-Json -Compress -InputObject @($out)`;
}

/** The PowerShell to scan into a folder: one JPEG per page (page-1.jpg, page-2.jpg…), then { pages, error } as JSON.
 *  opts: { id, dir, source: 'flatbed' | 'feeder', mode: 'colour' | 'grey' | 'text', dpi } */
function scanScript(opts) {
  const dpi = [150, 200, 300, 600].includes(Number(opts.dpi)) ? Number(opts.dpi) : 300;
  const intent = INTENTS[opts.mode] || INTENTS.grey;
  const feeder = opts.source === 'feeder';
  return `$ErrorActionPreference='Stop'; $m = New-Object -ComObject WIA.DeviceManager; $info = $null;
foreach ($d in $m.DeviceInfos) { if ($d.DeviceID -eq ${psq(opts.id)}) { $info = $d } }
if (-not $info) { ConvertTo-Json -Compress -InputObject @{ pages = 0; error = 'notfound' }; exit }
$dev = $info.Connect();
function SetProp($props, $id, $v) { foreach ($p in $props) { if ($p.PropertyID -eq $id) { try { $p.Value = $v } catch {} } } }
${feeder ? `SetProp $dev.Properties ${P.HANDLING} 1; SetProp $dev.Properties ${P.PAGES} 1;` : `SetProp $dev.Properties ${P.HANDLING} 2;`}
$item = $dev.Items.Item(1);
SetProp $item.Properties ${P.INTENT} ${intent}; SetProp $item.Properties ${P.XRES} ${dpi}; SetProp $item.Properties ${P.YRES} ${dpi};
$n = 0; $err = '';
while ($true) {
  try { $img = $item.Transfer(${psq(JPEG)}) } catch { if ($n -eq 0) { $err = $_.Exception.Message }; break }
  $n++; $img.SaveFile((Join-Path ${psq(opts.dir)} ('page-' + $n + '.jpg')));
  if (-not ${feeder ? '$true' : '$false'}) { break }
  if ($n -ge 200) { break }
}
ConvertTo-Json -Compress -InputObject @{ pages = $n; error = $err }`;
}

/** Run PowerShell and read the JSON it prints. runner can be swapped in tests. */
function runPs(script, { timeout = 10 * 60000, runner } = {}) {
  if (runner) return Promise.resolve(runner(script)).then(out => JSON.parse(String(out || '').trim() || 'null'));
  if (process.platform !== 'win32') return Promise.reject(new Error('Scanning from a scanner works on Windows.'));
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { timeout, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const out = String(stdout || '').trim();
      if (out) { try { return resolve(JSON.parse(out.split(/\r?\n/).pop())); } catch (_) { /* fall through */ } }
      reject(new Error(friendly(String(stderr || (err && err.message) || 'The scanner didn\'t answer.'))));
    });
  });
}

/** Plain words for what WIA says when something goes wrong. */
function friendly(msg) {
  const m = String(msg || '');
  if (/0x80210003|paper empty|no documents/i.test(m)) return 'There\'s no paper in the feeder. Put the pages in, or choose the glass (flatbed).';
  if (/0x80210006|busy/i.test(m)) return 'The scanner is busy. Wait a moment and try again.';
  if (/0x80210005|offline|not connected|0x80210015/i.test(m)) return 'The scanner isn\'t answering. Check it\'s switched on and connected, then try again.';
  if (/0x80210002|paper jam/i.test(m)) return 'The paper is jammed. Clear it and try again.';
  if (/0x80210001|cover/i.test(m)) return 'The scanner\'s lid or cover is open.';
  if (/0x80210064|cancel/i.test(m)) return 'The scan was cancelled.';
  if (/notfound/.test(m)) return 'That scanner can\'t be found any more. Check it\'s switched on, then choose it again.';
  return m.split(/\r?\n/).find(l => l.trim()) || 'The scanner didn\'t answer.';
}

/** JPEG (or PNG) pages → one A4-width PDF, a page the shape of each picture. */
async function imagesToPdf(images) {
  if (!images.length) throw new Error('There are no pages to save.');
  const doc = await PDFDocument.create();
  for (const buf of images) {
    const png = buf[0] === 0x89 && buf[1] === 0x50;
    const img = png ? await doc.embedPng(buf) : await doc.embedJpg(buf);
    const W = 595.28, H = W * img.height / img.width; // A4 width, the picture's own shape
    const page = doc.addPage([W, H]);
    page.drawImage(img, { x: 0, y: 0, width: W, height: H });
  }
  doc.setProducer('OpenSafe'); doc.setCreator('OpenSafe (scanned)');
  return Buffer.from(await doc.save());
}

module.exports = { listScript, scanScript, runPs, friendly, imagesToPdf, JPEG, P };
