'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');

// load the renderer's read-aloud script with a stand-in for the browser's speech
function load(voices) {
  const spoken = [];
  const S = { getVoices: () => voices, speak: (u) => { spoken.push(u); setTimeout(() => u.onend && u.onend(), 0); }, cancel() {}, pause() { this.paused = true; }, resume() { this.paused = false; }, paused: false, addEventListener() {}, removeEventListener() {} };
  const store = {};
  const win = { speechSynthesis: S, addEventListener() {}, localStorage: { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } } };
  const ctx = { window: win, localStorage: win.localStorage, SpeechSynthesisUtterance: function (t) { this.text = t; }, setTimeout, clearTimeout, Promise };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../src/renderer/speak.js'), 'utf8'), ctx);
  return { R: win.ReadAloud, spoken };
}

test('read aloud: only voices on this PC, English (UK) first; text in sentence-sized pieces without [numbers]', async () => {
  const { R, spoken } = load([{ name: 'Online Voice', lang: 'en-GB', localService: false, voiceURI: 'o' }, { name: 'Microsoft David', lang: 'en-US', localService: true, voiceURI: 'd' }, { name: 'Microsoft Hazel', lang: 'en-GB', localService: true, voiceURI: 'h' }]);
  assert.deepEqual(R.voices().map(v => v.name), ['Microsoft Hazel', 'Microsoft David']);
  const long = 'Your payment went down [1]. ' + 'This sentence is here to make the text long enough to need splitting, and it goes on. '.repeat(6);
  const p = R.pieces(long);
  assert.ok(p.every(x => x.length <= 241), 'pieces up to ~240'); assert.ok(!p.join(' ').includes('[1]'));
  const r = await R.speak('One. Two.');
  assert.equal(r.ok, true); assert.equal(r.voice, 'Microsoft Hazel');
  await new Promise(res => setTimeout(res, 10));
  assert.equal(spoken[0].voice.name, 'Microsoft Hazel'); assert.equal(spoken[0].rate, 1);
  R.voice('d'); R.rate(1.4); await R.speak('Again.'); assert.equal(spoken.at(-1).voice.name, 'Microsoft David'); assert.equal(spoken.at(-1).rate, 1.4);
});

test('read aloud: no voice on this PC says so; empty text says so', async () => {
  const { R } = load([{ name: 'Online', lang: 'en-GB', localService: false, voiceURI: 'o' }]);
  assert.deepEqual(await R.speak('Hello'), { ok: false, why: 'novoice' });
  const { R: R2 } = load([{ name: 'Hazel', lang: 'en-GB', localService: true, voiceURI: 'h' }]);
  assert.deepEqual(await R2.speak('  [2] '), { ok: false, why: 'empty' });
});
