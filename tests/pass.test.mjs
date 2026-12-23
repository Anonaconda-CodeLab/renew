// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// Suggested passphrases and the strength warning (src/pass.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
vm.runInThisContext(readFileSync(new URL('../src/pass.js', import.meta.url), 'utf8'));
const P = globalThis.RenewPass;
P.init(readFileSync(new URL('../src/vendor/eff_large_wordlist.txt', import.meta.url), 'utf8'));

test('the word list is EFF\'s, 7,776 different words', () => {
  assert.equal(P.size(), 7776);
});

test('a suggestion is five random list words, picked without bias', () => {
  const s = P.suggest(5, b => webcrypto.getRandomValues(b));
  assert.equal(s.split(' ').length, 5);
  assert.equal(P.strength(s).bits, Math.round(new Set(s.split(' ')).size * Math.log2(7776)), 'words used twice count once');
  // a fixed source of numbers: the same words; numbers at or over the unbiased limit are thrown away
  let calls = 0;
  const fixed = b => { b[0] = calls++ === 0 ? 0xFFFFFFFF : 7775; };
  assert.equal(P.suggest(1, fixed), 'zoom'); assert.equal(calls, 2, 'the biased number was redrawn');
  assert.equal(P.suggest(1, b => { b[0] = 0; }), 'abacus');
  const seen = new Set(Array.from({ length: 200 }, () => P.suggest(1)));
  assert.ok(seen.size > 190, 'different words each time');
});

test('the strength estimate is cautious', () => {
  for (const weak of ['password', 'Passw0rd!', '12345678', 'aaaaaaaaaaaaaaaa', 'abacus zoom', 'mypassport'])
    assert.equal(P.strength(weak).level, 'weak', weak);
  assert.equal(P.strength('abacus zoom ablaze').level, 'fair');
  assert.equal(P.strength('Correct-Horse-Battery-Staple-9').level, 'strong');
  assert.equal(P.strength('').bits, 0);
  // (0.4.3, CodeRabbit S8, S9) repeated words; the list's hyphenated words
  assert.equal(P.strength('zoom zoom zoom zoom zoom').level, 'weak');
  assert.equal(P.strength('abacus zoom ablaze abacus zoom').level, 'fair');
  assert.equal(P.strength('t-shirt zoom').level, 'weak');
  assert.equal(P.strength('t-shirt yo-yo felt-tip drop-down zoom').bits, 65);
  assert.equal(P.strength('abacus-zoom').level, 'weak');
});
