/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew: suggesting a passphrase, and saying how strong one is (0.3.0, step 6) ----------
   A suggestion is five words drawn at random from EFF's Long Wordlist (7,776 words: src/vendor/eff_large_wordlist.txt,
   CC BY 3.0 US), each picked with the browser's cryptographic random numbers and without bias: about 64 bits, which with
   PBKDF2's 600,000 rounds (src/crypto.js) is far beyond guessing. strength() is a cautious estimate, for a warning only:
   a passphrase made of list words counts 12.9 bits a word; anything else counts much less than its length suggests,
   because people's own choices are predictable. Plain code (tests/pass.test.mjs); the list is given to init(). */
const RenewPass = (() => {
  'use strict';
  let WORDS = [], SET = new Set();
  // the list file as EFF gives it: "11111<TAB>abacus" lines
  function init(listText) {
    WORDS = String(listText).split('\n').map(l => l.split('\t')[1]).filter(Boolean);
    SET = new Set(WORDS);
    return WORDS.length;
  }
  // a random index below n with no modulo bias
  function pick(n, rand) {
    const lim = Math.floor(0x100000000 / n) * n, b = new Uint32Array(1);
    for (;;) { rand(b); if (b[0] < lim) return b[0] % n; }
  }
  function suggest(count, rand) {
    if (WORDS.length !== 7776) throw new Error('The word list is missing.');
    const r = rand || (b => crypto.getRandomValues(b));
    return Array.from({ length: count || 5 }, () => WORDS[pick(WORDS.length, r)]).join(' ');
  }
  // { bits, level: 'weak' | 'fair' | 'strong' }
  function strength(p) {
    const s = String(p || '').normalize('NFC');
    // (0.4.3, CodeRabbit S9) the list's own hyphenated words (t-shirt, yo-yo…) stay whole
    const words = s.trim().toLowerCase().split(/[\s_.]+/).flatMap(t => SET.has(t) ? [t] : t.split('-')).filter(Boolean);
    let bits;
    // (0.4.3, CodeRabbit S8) a word used again adds nothing: "zoom zoom zoom zoom zoom" is one word
    if (words.length >= 2 && words.every(w => SET.has(w))) bits = new Set(words).size * Math.log2(7776);
    else {
      let pool = 0;
      if (/[a-z]/.test(s)) pool += 26;
      if (/[A-Z]/.test(s)) pool += 26;
      if (/[0-9]/.test(s)) pool += 10;
      if (/[^A-Za-z0-9]/.test(s)) pool += 33;
      const distinct = new Set([...s]).size;
      // half the naive figure, and no more than the distinct characters allow
      bits = Math.min([...s].length, distinct * 2) * Math.log2(Math.max(pool, 2)) / 2;
    }
    bits = Math.round(bits);
    return { bits, level: bits < 35 ? 'weak' : bits < 55 ? 'fair' : 'strong' };
  }
  return { init, suggest, strength, size: () => WORDS.length };
})();
if (typeof globalThis !== 'undefined') globalThis.RenewPass = RenewPass;
