// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// From photo to date: the made-up specimen documents in tests/fixtures (drawn by tools/make-test-pictures.py, all marked
// SPECIMEN, machine-readable lines for ICAO's test country Utopia) go through the bundled text-recognition engine
// (Flatbed's, offline) and then the date finder. Never a real document.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// the engine looks for Node's require() when it runs in Node (in the app it runs in a browser worker); as Flatbed's test
globalThis.require = createRequire(import.meta.url);
globalThis.__dirname = fileURLToPath(new URL('.', import.meta.url));
const file = f => readFileSync(new URL(f, import.meta.url));
vm.runInThisContext(file('../src/vendor/tesseract-core-simd-lstm.js').toString('utf8'), { filename: 'tesseract-core-simd-lstm.js' });
vm.runInThisContext(file('../src/dates.js').toString('utf8'), { filename: 'dates.js' });
await import('../src/ocr-engine.js');
const D = globalThis.RenewDates;
const gz = f => new Uint8Array(gunzipSync(file(f)));
const eng = globalThis.FlatbedOcrEngine.createEngine(globalThis.TesseractCore);
await eng.init(gz('../src/vendor/tesseract-core-simd-lstm.wasm.gz'));
for (const l of ['eng', 'tha']) eng.addLang(l, gz(`../src/lang/${l}.traineddata.gz`));
const read = (pgm, langs) => D.find(eng.recognize(pgm, langs || ['eng', 'tha']), { today: '2026-12-21' });
const picture = name => gz(`./fixtures/${name}.pgm.gz`);

// a rougher, photo-like copy: soft focus (3x3 box blur), light falling off to one side, and grain (fixed seed)
function rough(pgm) {
  const head = /^P5\n(\d+) (\d+)\n255\n/.exec(new TextDecoder().decode(pgm.subarray(0, 24)));
  const w = +head[1], h = +head[2], px = pgm.subarray(head[0].length), out = new Uint8Array(pgm.length);
  out.set(pgm.subarray(0, head[0].length));
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 16) % 25 - 12; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < h && xx >= 0 && xx < w) { s += px[yy * w + xx]; n++; }
    }
    out[head[0].length + y * w + x] = Math.max(0, Math.min(255, Math.round(s / n * (0.78 + 0.22 * x / w)) + noise()));
  }
  return out;
}

test('passport (specimen): the machine-readable lines give the expiry, with their place on the photo', () => {
  const e = read(picture('passport-specimen'), ['eng']).expiry;
  assert.equal(e.date, '2031-04-15'); assert.equal(e.source, 'mrz'); assert.equal(e.kind, 'passport');
  // 0.1.2: marked where the date is printed, which matches; the machine-readable line's place is kept too
  assert.equal(e.printed, true);
  assert.ok(e.mrzBox && e.mrzBox.y > 700 && e.mrzBox.w > 600, JSON.stringify(e.mrzBox));
  assert.ok(e.box && e.box.y < e.mrzBox.y && e.box.w < e.mrzBox.w, JSON.stringify(e.box));
});

test('passport (specimen), photographed roughly: still read', () => {
  const r = read(rough(picture('passport-specimen')), ['eng']);
  assert.equal(r.expiry && r.expiry.date, '2031-04-15');
});

test('passport page without its machine-readable lines: the printed "Date of expiry", not the issue date beside it', () => {
  const e = read(picture('passport-specimen-no-mrz'), ['eng']).expiry;
  assert.equal(e.date, '2031-04-15'); assert.equal(e.source, 'label');
  assert.ok(e.box.x > 700, 'the date under "Date of expiry", on the right: ' + JSON.stringify(e.box));
});

test('Thai ID-style card (specimen): read in Thai and English, expiry found, birth and issue dates passed over', () => {
  const r = read(picture('thai-id-specimen'));
  assert.equal(r.expiry.date, '2027-08-06');
  assert.ok(r.candidates.some(c => c.label === 'issue'));
  assert.ok(!JSON.stringify(r).includes('1974'), 'the birth date is never returned');
});

test('Thai ID-style card (specimen), Thai lines only: the Buddhist-era date is enough', () => {
  const all = eng.recognize(picture('thai-id-specimen'), ['eng', 'tha']);
  const thai = { text: '', words: all.words.filter(w => /[\u0E00-\u0E7F]/.test(all.words.filter(x => x.line === w.line).map(x => x.text).join(''))) };
  assert.equal(D.find(thai, { today: '2026-12-21' }).expiry.date, '2027-08-06');
});

test('visa (specimen): read in two passes, English first, so the Thai model can\'t spoil the machine-readable lines', async () => {
  let calls = 0;
  const recognize = async (img, langs) => { calls++; return eng.recognize(img, langs); };
  const r = await D.fromPhoto(recognize, picture('visa-specimen'), { today: '2026-12-21' });
  assert.equal(r.expiry.date, '2027-06-30'); assert.equal(r.expiry.source, 'mrz'); assert.equal(r.expiry.kind, 'visa');
  assert.equal(calls, 1, 'one pass is enough when machine-readable lines are found');
});

test('two passes: a document without machine-readable lines gets the English and Thai pass', async () => {
  const langs = [];
  const recognize = async (img, l) => { langs.push(l.join('+')); return eng.recognize(img, l); };
  const r = await D.fromPhoto(recognize, picture('thai-id-specimen'), { today: '2026-12-21' });
  assert.equal(r.expiry.date, '2027-08-06');
  assert.deepEqual(langs, ['eng', 'eng+tha']);
});

test('insurance certificate (specimen): the end of the period of insurance', () => {
  const e = read(picture('insurance-specimen'), ['eng']).expiry;
  assert.equal(e.date, '2027-03-31'); assert.equal(e.source, 'range');
});
