'use strict';
// 2.74: scanning from a scanner on the PC (Windows Image Acquisition through PowerShell).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { PDFDocument } = require('pdf-lib');
const scan = require('../src/scan');
const FX = path.join(__dirname, 'fixtures');

test('the scripts ask Windows for scanners and pages, with the choices made', () => {
  assert.match(scan.listScript(), /WIA\.DeviceManager[\s\S]*Type -eq 1[\s\S]*ConvertTo-Json/);
  const flat = scan.scanScript({ id: "{6BDD1FC6}\\0001 O'Brien", dir: 'C:\\Temp\\x', source: 'flatbed', mode: 'colour', dpi: 300 });
  assert.ok(flat.includes("'{6BDD1FC6}\\0001 O''Brien'"), 'quotes in the scanner id are safe');
  assert.match(flat, /SetProp \$dev\.Properties 3088 2;/);
  assert.match(flat, /SetProp \$item\.Properties 6146 1; SetProp \$item\.Properties 6147 300; SetProp \$item\.Properties 6148 300;/);
  assert.ok(flat.includes(scan.JPEG));
  assert.match(flat, /if \(-not \$false\) \{ break \}/, 'the glass: one page');
  const feed = scan.scanScript({ id: 'x', dir: 'd', source: 'feeder', mode: 'text', dpi: 9999 });
  assert.match(feed, /SetProp \$dev\.Properties 3088 1; SetProp \$dev\.Properties 3096 1;/);
  assert.match(feed, /6146 4;[\s\S]*6147 300;/, 'black and white; an odd resolution becomes 300');
  assert.match(feed, /if \(-not \$true\) \{ break \}/, 'the feeder: until it runs out');
});

test('runPs reads the JSON answer; Windows messages are put plainly', async () => {
  assert.deepStrictEqual(await scan.runPs('x', { runner: () => '[{"id":"a","name":"HP"}]\n' }), [{ id: 'a', name: 'HP' }]);
  if (process.platform !== 'win32') await assert.rejects(scan.runPs('x'), /works on Windows/);
  assert.match(scan.friendly('Exception from HRESULT: 0x80210003'), /no paper in the feeder/);
  assert.match(scan.friendly('0x80210005'), /isn't answering/);
  assert.match(scan.friendly('notfound'), /can't be found/);
});

test('pages become one PDF, each the shape of its picture', async () => {
  const jpg = fs.readFileSync(path.join(FX, 'receipt.jpg')), png = fs.readFileSync(path.join(FX, 'label.png'));
  const pdf = await PDFDocument.load(await scan.imagesToPdf([jpg, png, jpg]));
  assert.strictEqual(pdf.getPageCount(), 3);
  assert.strictEqual(Math.round(pdf.getPage(0).getWidth()), 595);
  await assert.rejects(scan.imagesToPdf([]), /no pages/);
});
