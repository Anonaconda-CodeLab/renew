/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew: encryption ----------
   Only with a passphrase (optional, the owner's decision of 12 Dec 2026). Uses the browser's own Web Crypto (also in
   Android's WebView and in Node), so no outside code is involved.

   - A random 256-bit data key encrypts the private parts of the cards: photos, document numbers and notes, each with
     AES-256-GCM, a fresh random 96-bit nonce, and the place it belongs to (card and field) as associated data, so a
     piece can't be moved to another card or field unnoticed.
   - The passphrase only locks the data key: PBKDF2-HMAC-SHA256 (600,000 rounds by default, OWASP's figure; owner's
     decision of 14 Dec 2026) with a random 128-bit salt makes a key that encrypts the data key (AES-256-GCM again).
     Changing the passphrase re-locks the data key alone; nothing else is rewritten. A wrong passphrase fails the
     GCM check, so it is told apart from a right one without storing anything that would help a guesser.
   - The passphrase is used in Unicode normal form NFC, so the same words typed on two keyboards (Thai especially,
     where a vowel and a tone mark can arrive in either order) unlock the same data.
   - Every lock records its method and round count, so the count can be raised or the method changed later without
     losing anything. Counts outside 100,000–10,000,000 are refused (a backup file edited to weaken or stall it).
   Formats (version 1):
     lock  { v: 1, kdf: 'PBKDF2-SHA256', iterations, salt, iv, key }   salt, iv, key in base64; key = wrapped data key
     piece Uint8Array: [1] (format), 12-byte nonce, ciphertext with its 16-byte tag
   The data key lives only in memory while Renew is unlocked (a non-extractable CryptoKey). */
const RenewCrypto = (() => {
  'use strict';
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  const ITERATIONS = 600000, MIN_ITER = 100000, MAX_ITER = 10000000, FORMAT = 1;
  const te = new TextEncoder();
  const random = n => globalThis.crypto.getRandomValues(new Uint8Array(n));
  const b64 = bytes => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = s => { const t = atob(s); const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i); return b; };

  class WrongPassphrase extends Error { constructor() { super('That passphrase doesn\'t unlock Renew.'); this.name = 'WrongPassphrase'; } }
  class Damaged extends Error { constructor(what) { super(`This ${what} can't be read: it is damaged or doesn't belong here.`); this.name = 'Damaged'; } }

  function phrase(p) {
    if (typeof p !== 'string') throw new TypeError('passphrase');
    const n = p.normalize('NFC');
    if (!n.length) throw new RangeError('The passphrase is empty.');
    return te.encode(n);
  }
  async function pbkdf2(passBytes, salt, iterations, bits) {
    const base = await subtle.importKey('raw', passBytes, 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, bits));
  }
  const aesKey = (raw, usages) => subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, usages);
  async function gcmEncrypt(key, iv, data, aad) {
    return new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, key, data));
  }
  async function gcmDecrypt(key, iv, data, aad) {
    return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: aad, tagLength: 128 }, key, data));
  }
  const LOCK_AAD = te.encode('renew:v1:data-key');
  const placeAad = place => {
    if (typeof place !== 'string' || !/^[\w:.-]{1,200}$/.test(place)) throw new TypeError('place');
    return te.encode('renew:v1:' + place);
  };

  function checkLock(lock) {
    if (!lock || lock.v !== 1 || lock.kdf !== 'PBKDF2-SHA256') throw new Damaged('lock');
    if (!Number.isInteger(lock.iterations) || lock.iterations < MIN_ITER || lock.iterations > MAX_ITER) throw new Damaged('lock');
    let salt, iv, key;
    try { salt = unb64(lock.salt); iv = unb64(lock.iv); key = unb64(lock.key); } catch (e) { throw new Damaged('lock'); }
    if (salt.length !== 16 || iv.length !== 12 || key.length !== 48) throw new Damaged('lock');
    return { salt, iv, key };
  }
  async function lockWith(raw, passphrase, iterations) {
    const salt = random(16), iv = random(12);
    const kek = await aesKey(await pbkdf2(phrase(passphrase), salt, iterations, 256), ['encrypt']);
    const key = await gcmEncrypt(kek, iv, raw, LOCK_AAD);
    return { v: 1, kdf: 'PBKDF2-SHA256', iterations, salt: b64(salt), iv: b64(iv), key: b64(key) };
  }
  async function openRaw(lock, passphrase) {
    const l = checkLock(lock);
    const kek = await aesKey(await pbkdf2(phrase(passphrase), l.salt, lock.iterations, 256), ['decrypt']);
    try { return await gcmDecrypt(kek, l.iv, l.key, LOCK_AAD); } catch (e) { throw new WrongPassphrase(); }
  }
  const useKey = raw => aesKey(raw, ['encrypt', 'decrypt']).finally(() => raw.fill(0));

  return {
    ITERATIONS, WrongPassphrase, Damaged,
    // a new data key, locked with the passphrase: { lock, key }
    async create(passphrase, opts) {
      const iterations = (opts && opts.iterations) || ITERATIONS;
      if (!Number.isInteger(iterations) || iterations < MIN_ITER || iterations > MAX_ITER) throw new RangeError('iterations');
      const raw = random(32);
      const lock = await lockWith(raw, passphrase, iterations);
      return { lock, key: await useKey(raw) };
    },
    // the data key for a lock and passphrase (WrongPassphrase if it isn't the one)
    async unlock(lock, passphrase) { return useKey(await openRaw(lock, passphrase)); },
    // (0.4.0, fingerprint unlock) the data key's raw bytes, once, for wrapping in the Android Keystore; the caller zeroes
    // them as soon as they are handed over (the data key in memory is non-extractable, so they come from the lock)
    rawKey: (lock, passphrase) => openRaw(lock, passphrase),
    // a non-extractable data key from raw bytes (the Keystore's unwrap); the bytes are zeroed
    keyFromRaw: raw => {
      if (!(raw instanceof Uint8Array) || raw.length !== 32) { if (raw instanceof Uint8Array) raw.fill(0); throw new Damaged('key'); }
      return useKey(raw);
    },
    // the same data key under a new passphrase (and, if given, a new round count)
    async relock(lock, oldPassphrase, newPassphrase, opts) {
      const iterations = (opts && opts.iterations) || Math.max(lock.iterations, ITERATIONS);
      // (0.4.3, CodeRabbit D8) the same limits as create, checked before anything is opened
      if (!Number.isInteger(iterations) || iterations < MIN_ITER || iterations > MAX_ITER) throw new RangeError('iterations');
      const raw = await openRaw(lock, oldPassphrase);
      try { return await lockWith(raw, newPassphrase, iterations); }
      finally { raw.fill(0); }
    },
    // the lock was made with fewer rounds than Renew now uses
    weakerThanNow: lock => !lock || lock.iterations < ITERATIONS,
    async encrypt(key, bytes, place) {
      const iv = random(12), ct = await gcmEncrypt(key, iv, bytes, placeAad(place));
      const out = new Uint8Array(1 + 12 + ct.length);
      out[0] = FORMAT; out.set(iv, 1); out.set(ct, 13);
      return out;
    },
    async decrypt(key, piece, place) {
      if (!(piece instanceof Uint8Array) || piece.length < 29 || piece[0] !== FORMAT) throw new Damaged('item');
      try { return await gcmDecrypt(key, piece.subarray(1, 13), piece.subarray(13), placeAad(place)); }
      catch (e) { throw new Damaged('item'); }
    },
    encryptText: async (key, text, place) => RenewCrypto.encrypt(key, te.encode(text), place),
    decryptText: async (key, piece, place) => new TextDecoder('utf-8', { fatal: true }).decode(await RenewCrypto.decrypt(key, piece, place)),
    b64, unb64,
    _test: { pbkdf2, gcmEncrypt, aesKey, phrase }
  };
})();
if (typeof globalThis !== 'undefined') globalThis.RenewCrypto = RenewCrypto;
