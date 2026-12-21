#!/usr/bin/env node
// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// The owner's phone photos of the printed made-up specimens (tests/fixtures/photo-*.jpg) through the app's photo path:
// Flatbed's page finding (detect at 480 px, refine at 1600 px), flattening and clean-up (up to 3000 px), then the text
// recognition and the date finder (two passes), and also the whole photo without page finding. Needs ImageMagick
// (convert, identify) to decode the photos, so it isn't part of npm test.   node tools/check-photos.mjs
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const R = fileURLToPath(new URL('..', import.meta.url));
globalThis.require = createRequire(R + 'tests/x.mjs'); globalThis.__dirname = R + 'tests/';
const file = f => readFileSync(R + f);
vm.runInThisContext(file('src/vendor/tesseract-core-simd-lstm.js').toString(), { filename: 'tc.js' });
vm.runInThisContext(file('src/scan.js').toString(), { filename: 'scan.js' });
vm.runInThisContext(file('src/dates.js').toString());
vm.runInThisContext(file('src/page.js').toString());
await import(R + 'src/ocr-engine.js');
const S = globalThis.FlatbedScan, D = globalThis.RenewDates;
const gz = f => new Uint8Array(gunzipSync(file(f)));
const eng = globalThis.FlatbedOcrEngine.createEngine(globalThis.TesseractCore);
await eng.init(gz('src/vendor/tesseract-core-simd-lstm.wasm.gz'));
for (const l of ['eng', 'tha']) eng.addLang(l, gz(`src/lang/${l}.traineddata.gz`));
const size = f => execFileSync('identify', ['-format', '%w %h', f]).toString().split(' ').map(Number);
function pixels(f, k, sx = 0, sy = 0, sw, sh) {
  const [W, H] = size(f); sw = sw || W; sh = sh || H;
  const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
  const data = execFileSync('convert', [f, '-auto-orient', '-crop', `${sw}x${sh}+${sx}+${sy}`, '+repage', '-resize', `${w}x${h}!`, '-depth', '8', 'rgba:-'], { maxBuffer: 1 << 30 });
  return { w, h, data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length) };
}
const longEdge = q => Math.max(...[[0, 1], [3, 2], [0, 3], [1, 2]].map(([a, b]) => Math.hypot(q[b][0] - q[a][0], q[b][1] - q[a][1])));
export async function photoToPgm(f) {
  const [W, H] = size(f);
  const k = Math.min(1, 480 / Math.max(W, H)), r = S.detectPage(pixels(f, k));
  let q = S.defaultQuad(W, H);
  if (r) {
    const k2 = Math.min(1, 1600 / Math.max(W, H)), fk = k2 / k;
    const fine = S.refineQuad(pixels(f, k2), r.raw.map(([x, y]) => [x * fk, y * fk]), r.tol * fk);
    q = fine ? fine.map(([x, y]) => [x / k2, y / k2]) : r.quad.map(([x, y]) => [x / k, y / k]);
    if (!globalThis.RenewPage.usable(q, W, H)) q = S.defaultQuad(W, H);   // as the app (src/page.js, 0.1.0)
  }
  const sz = S.outputSize(q, 3000);
  const bx = Math.max(0, Math.floor(Math.min(...q.map(p => p[0])))), by = Math.max(0, Math.floor(Math.min(...q.map(p => p[1]))));
  const bw = Math.min(W, Math.ceil(Math.max(...q.map(p => p[0])))) - bx, bh = Math.min(H, Math.ceil(Math.max(...q.map(p => p[1])))) - by;
  const kk = Math.min(1, 1.25 * Math.max(sz.w, sz.h) / longEdge(q));
  const src = pixels(f, kk, bx, by, Math.max(1, bw), Math.max(1, bh));
  const warped = S.warp(src, q.map(([x, y]) => [(x - bx) * kk, (y - by) * kk]), sz.w, sz.h);
  const out = S.finishPage(warped, { skew: 'auto', turns: 0, mode: 'enhanced', strength: 0, out: 'pgm' });
  const head = new TextEncoder().encode(`P5\n${out.w} ${out.h}\n255\n`);
  const pgm = new Uint8Array(head.length + out.grey.length); pgm.set(head); pgm.set(out.grey, head.length);
  return { pgm, found: !!r, w: out.w, h: out.h };
}
export async function readDate(pgm) {
  const texts = [];
  const r = await D.fromPhoto(async (img, l) => { const o = eng.recognize(img, l); texts.push(l.join('+') + ':\n' + o.text); return o; }, pgm, { today: '2026-12-21' });
  return { r, texts };
}
const CASES = [['visa', '2027-06-30'], ['passport', '2031-04-15'], ['resident-card-front', '2029-09-30'], ['library-card', '2029-08-31'],
  ['lifelong-card', 'lifelong'], ['resident-card-back', '2029-09-30'], ['insurance-shadow', '2027-03-31']];
let wrong = 0;
for (const [n, want] of CASES) {
  const f = R + `tests/fixtures/photo-${n}.jpg`;
  for (const how of ['app path', 'whole photo']) {
    const pgm = how === 'app path' ? (await photoToPgm(f)).pgm : new Uint8Array(execFileSync('convert', [f, '-depth', '8', 'pgm:-'], { maxBuffer: 1 << 28 }));
    const { r } = await readDate(pgm);
    const got = r.lifelong ? 'lifelong' : r.expiry ? r.expiry.options.join(' or ') : 'nothing';
    const verdict = got.startsWith(want) ? 'OK     ' : got === 'nothing' ? 'NOTHING' : 'WRONG  ';
    if (verdict.startsWith('WRONG')) wrong++;
    console.log(verdict, n.padEnd(20), how.padEnd(12), got);
  }
}
// "nothing" is a safe failure (the person types the date); a wrong first suggestion is not
process.exit(wrong ? 1 : 0);
