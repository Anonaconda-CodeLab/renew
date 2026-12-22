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
