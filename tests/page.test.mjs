// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// The page-outline check (src/page.js): outlines Flatbed's page finder returns are used only when they make sense.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
vm.runInThisContext(readFileSync(new URL('../src/page.js', import.meta.url), 'utf8'));
const P = globalThis.RenewPage;

test('a normal page outline is usable', () => {
  assert.ok(P.usable([[120, 200], [1500, 260], [1450, 2000], [90, 1950]], 1659, 2212));
  assert.ok(P.usable(P.whole(1000, 700), 1000, 700), 'the whole photo');
  assert.ok(P.usable([[2000, 0], [3000, 1500], [1000, 3000], [0, 1500]], 3000, 3000), 'a page turned 45 degrees');
});

test('the outline found on the owner\'s insurance photo (21 Dec 2026) is refused', () => {
  // two corners 9 px apart: flattening it gave an empty page
  assert.equal(P.usable([[101, 223], [1634, 234], [182, 2187], [173, 2187]], 1659, 2212), false);
});

test('degenerate, crossed, tiny and broken outlines are refused', () => {
  const W = 1000, H = 800;
  assert.equal(P.usable([[100, 100], [900, 100], [900, 700], [100, 700]].reverse(), W, H), true, 'either direction');
  assert.equal(P.usable([[100, 100], [900, 700], [900, 100], [100, 700]], W, H), false, 'crossed sides');
  assert.equal(P.usable([[100, 100], [500, 400], [900, 100], [500, 700]], W, H), false, 'folded (not convex)');
  assert.equal(P.usable([[100, 100], [300, 100], [300, 250], [100, 250]], W, H), false, 'too small');
  assert.equal(P.usable([[100, 100], [900, 100], [900, 100], [100, 700]], W, H), false, 'two corners the same');
  assert.equal(P.usable([[100, 100], [500, 100], [900, 100], [100, 700]], W, H), false, 'three corners in a line');
  assert.equal(P.usable([[-300, 100], [900, 100], [900, 700], [100, 700]], W, H), false, 'far outside the photo');
  assert.equal(P.usable([[0, 0], [NaN, 0], [9, 9], [0, 9]], W, H), false);
  assert.equal(P.usable(null, W, H), false);
  assert.equal(P.usable([[0, 0], [1, 0], [1, 1]], W, H), false);
  assert.equal(P.usable(P.whole(W, H), 0, H), false);
});

test('0.1.4: which way a photo is turned, from how readable the text is', () => {
  const w = (text, conf) => ({ text, conf });
  assert.equal(P.textScore({ words: [w('Expiry', 91), w('Date', 88), w('30', 95), w('Sep', 70), w('2029', 59), w('ab', 99), w('~~~', 99), w('วันหมดอายุ', 80)] }), 4);
  assert.equal(P.textScore(null), 0);
  // the specimens: right way up 14, turned 0, upside down 6, turned back 1
  assert.equal(P.bestTurn([14, 0, 6, 1], 0), 0, 'already right');
  assert.equal(P.bestTurn([1, 0, 14, 6], 0), 2, 'upside down: turned round');
  assert.equal(P.bestTurn([3, 5, 4, 2], 0), 0, 'nothing clearly better: left alone');
  assert.equal(P.bestTurn([4, 7, 0, 0], 0), 0, 'not twice as good: left alone');
  assert.equal(P.bestTurn([0, 0, 0, 9], 1), 3);
});

test('1.0.1: small pictures are enlarged before reading (twice, at most 3000 px); large ones are left alone', () => {
  const P = globalThis.RenewPage;
  const pgm = (w, h, f) => { const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`); const o = new Uint8Array(head.length + w * h); o.set(head); for (let i = 0; i < w * h; i++) o[head.length + i] = f(i % w, Math.floor(i / w)); return o; };
  const small = P.enlarge(pgm(4, 2, x => x * 60));
  assert.equal(small.w, 8); assert.equal(small.h, 4);
  const head = new TextDecoder().decode(small.pgm.subarray(0, 12));
  assert.match(head, /^P5\n8 4\n255\n/);
  const px = small.pgm.subarray(small.pgm.length - 8);
  assert.ok(px[0] === 0 && px[7] === 180 && px.every((v, i) => i === 0 || v >= px[i - 1]), 'a smooth ramp, same ends');
  assert.equal(P.enlarge(pgm(2000, 10, () => 0)), null);
  const mid = P.enlarge(pgm(1600, 900, () => 9));
  assert.equal(mid.w, 3000); assert.equal(mid.h, 1688);
  assert.equal(P.enlarge(new Uint8Array([1, 2, 3])), null);
});

test('1.0.1 (CodeRabbit B5): the second reading: used if it found the date, merged if not, and the first stands if it fails or hangs', async () => {
  const P = globalThis.RenewPage;
  const first = { expiry: null, candidates: [{ date: '2027-01-24' }] };
  const found = { expiry: { date: '2027-04-05' }, candidates: [] };
  assert.deepEqual(await P.retry(first, async () => found, 1000), { read: found, used: true });
  const merged = await P.retry(first, async () => ({ expiry: null, candidates: [{ date: '2027-01-24' }, { date: '2030-01-01' }] }), 1000);
  assert.equal(merged.used, false); assert.deepEqual(merged.read.candidates.map(c => c.date), ['2027-01-24', '2030-01-01']);
  assert.deepEqual(await P.retry(first, async () => { throw new Error('worker'); }, 1000), { read: first, used: false }, 'a failure keeps the first reading');
  const t0 = Date.now();
  assert.deepEqual(await P.retry(first, () => new Promise(() => {}), 50), { read: first, used: false }, 'a reading that never ends keeps the first');
  assert.ok(Date.now() - t0 < 1000);
  assert.deepEqual(await P.retry(first, async () => null, 1000), { read: first, used: false });
});
