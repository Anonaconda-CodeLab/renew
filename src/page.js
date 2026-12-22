/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew: is a found page outline usable? ----------
   Flatbed's page finder (scan.js, shared and unchanged) can return an outline with two corners at nearly the same
   point when the paper runs off the edge of the photo (seen on the owner's insurance photo, 21 Dec 2026). Flattening
   such an outline gives an empty or smeared page. Renew checks every outline here first and, when it fails, uses the
   whole photo instead (the person can still place the corners by hand). Plain code on plain numbers, so it is tested
   on its own (tests/page.test.mjs). */
const RenewPage = (() => {
  'use strict';
  // the whole photo, corners clockwise from the top left (the order scan.js uses)
  const whole = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  function area(q) {
    let s = 0;
    for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; }
    return Math.abs(s) / 2;
  }
  // usable: four finite corners inside (or just outside) the photo; every side at least 6% of the photo's shorter
  // side; a convex shape (no crossed or folded sides); and at least 5% of the photo's area
  function usable(q, w, h) {
    if (!Array.isArray(q) || q.length !== 4 || !(w > 0) || !(h > 0)) return false;
    if (!q.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) return false;
    const m = 0.02 * Math.max(w, h);
    if (!q.every(([x, y]) => x >= -m && y >= -m && x <= w + m && y <= h + m)) return false;
    const minSide = 0.06 * Math.min(w, h);
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < minSide) return false;
    }
    const turns = [0, 1, 2, 3].map(i => Math.sign(cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4])));
    if (turns.some(t => t === 0) || !turns.every(t => t === turns[0])) return false;
    return area(q) >= 0.05 * w * h;
  }
  // (0.1.4) how readable a recognition result is: the number of words of 3+ letters or digits read with at least 60%
  // certainty. Text the right way up scores well; turned or upside-down text scores near nothing (the owner's photos
  // of the specimens: 10-35 right way up, 0-6 turned). Used to find which way a photo is turned.
  function textScore(out) {
    return ((out && out.words) || []).filter(w => (+w.conf || 0) >= 60 && /[A-Za-z0-9\u0E00-\u0E7F]{3,}/.test(w.text || '')).length;
  }
  // the turn to use: the best-scoring one, if it is clearly better than the current one (at least 6 such words, and
  // twice the current score); else the current one. scores: [turn 0, 1, 2, 3]
  function bestTurn(scores, current) {
    let best = current;
    scores.forEach((v, t) => { if (v > scores[best]) best = t; });
    return best !== current && scores[best] >= 6 && scores[best] >= 2 * scores[current] ? best : current;
  }
  return { whole, usable, area, textScore, bestTurn };
})();
if (typeof globalThis !== 'undefined') globalThis.RenewPage = RenewPage;
