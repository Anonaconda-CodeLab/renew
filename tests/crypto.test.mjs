// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// Renew's encryption (src/crypto.js): the building blocks against published known answers, then locking, unlocking,
// changing the passphrase, and refusing anything wrong, moved or damaged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
vm.runInThisContext(readFileSync(new URL('../src/crypto.js', import.meta.url), 'utf8'));
const C = globalThis.RenewCrypto;
const hex = b => Buffer.from(b).toString('hex');
const FAST = { iterations: 100000 };   // the lowest count Renew accepts, to keep the tests quick

test('PBKDF2-HMAC-SHA256: RFC 7914 section 11 test vectors', async () => {
  const te = new TextEncoder();
  assert.equal(hex(await C._test.pbkdf2(te.encode('passwd'), te.encode('salt'), 1, 512)),
    '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc49ca9cccf179b645991664b39d77ef317c71b845b1e30bd509112041d3a19783');
  assert.equal(hex(await C._test.pbkdf2(te.encode('Password'), te.encode('NaCl'), 80000, 512)),
    '4ddcd8f60b98be21830cee5ef22701f9641a4418d04c0414aeff08876b34ab56a1d425a1225833549adb841b51c9b3176a272bdebba1d078478f62b397f33c8d');
});

test('AES-256-GCM: the GCM specification\'s test cases 13 and 14 (zero key, zero nonce)', async () => {
  const key = await C._test.aesKey(new Uint8Array(32), ['encrypt']);
  assert.equal(hex(await C._test.gcmEncrypt(key, new Uint8Array(12), new Uint8Array(0), new Uint8Array(0))), '530f8afbc74536b9a963b4f1c4cb738b');
  assert.equal(hex(await C._test.gcmEncrypt(key, new Uint8Array(12), new Uint8Array(16), new Uint8Array(0))),
    'cea7403d4d606b6e074ec5d3baf39d18' + 'd0d1c8a799996bf0265b98b5d48ab919');
});

test('a lock: the recorded method, 600,000 rounds by default, random salt and nonce, nothing readable', async () => {
  const { lock } = await C.create('five plain words to remember');
  assert.equal(lock.v, 1); assert.equal(lock.kdf, 'PBKDF2-SHA256'); assert.equal(lock.iterations, 600000);
  assert.equal(C.unb64(lock.salt).length, 16); assert.equal(C.unb64(lock.iv).length, 12); assert.equal(C.unb64(lock.key).length, 48);
  const again = await C.create('five plain words to remember', FAST);
  assert.notEqual(again.lock.salt, lock.salt); assert.notEqual(again.lock.key, lock.key);
  assert.ok(!JSON.stringify(lock).includes('five'), 'the passphrase is nowhere in the lock');
});

test('encrypt and decrypt: the right passphrase opens it, a wrong one is told apart', async () => {
  const { lock, key } = await C.create('correct horse battery staple', FAST);
  const photo = new Uint8Array([255, 216, 255, 224, 1, 2, 3, 4, 5]);
  const piece = await C.encrypt(key, photo, 'card:abc:photo:0');
  assert.equal(piece[0], 1); assert.equal(piece.length, 1 + 12 + photo.length + 16);
  const again = await C.unlock(lock, 'correct horse battery staple');
  assert.deepEqual(await C.decrypt(again, piece, 'card:abc:photo:0'), photo);
  await assert.rejects(C.unlock(lock, 'correct horse battery stapler'), C.WrongPassphrase);
  await assert.rejects(C.unlock(lock, 'Correct horse battery staple'), C.WrongPassphrase, 'capitals count');
});

test('every piece is tied to its place: moved to another card or field, it won\'t open', async () => {
  const { key } = await C.create('tied to its place', FAST);
  const piece = await C.encryptText(key, 'AB1234567', 'card:one:number');
  assert.equal(await C.decryptText(key, piece, 'card:one:number'), 'AB1234567');
  await assert.rejects(C.decrypt(key, piece, 'card:two:number'), C.Damaged);
  await assert.rejects(C.decrypt(key, piece, 'card:one:note'), C.Damaged);
});

test('damage is refused: any changed byte, a cut-off piece, a foreign format', async () => {
  const { key } = await C.create('damage is refused', FAST);
  const piece = await C.encryptText(key, 'a note', 'card:x:note');
  for (const i of [0, 1, 12, 13, piece.length - 1]) {
    const bad = piece.slice(); bad[i] ^= 1;
    await assert.rejects(C.decrypt(key, bad, 'card:x:note'), C.Damaged, 'byte ' + i);
  }
  await assert.rejects(C.decrypt(key, piece.subarray(0, 20), 'card:x:note'), C.Damaged);
  await assert.rejects(C.decrypt(key, 'text', 'card:x:note'), C.Damaged);
});

test('same piece twice: different every time (fresh nonce), both open', async () => {
  const { key } = await C.create('fresh nonce', FAST);
  const a = await C.encryptText(key, 'same', 'card:x:note'), b = await C.encryptText(key, 'same', 'card:x:note');
  assert.notEqual(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'));
  assert.equal(await C.decryptText(key, b, 'card:x:note'), 'same');
});

test('changing the passphrase re-locks the same data key: old pieces open with the new one only', async () => {
  const { lock, key } = await C.create('old words here', FAST);
  const piece = await C.encryptText(key, 'kept', 'card:k:note');
  const lock2 = await C.relock(lock, 'old words here', 'new words now', FAST);
  assert.equal(await C.decryptText(await C.unlock(lock2, 'new words now'), piece, 'card:k:note'), 'kept');
  await assert.rejects(C.unlock(lock2, 'old words here'), C.WrongPassphrase);
  await assert.rejects(C.relock(lock, 'not the old one', 'x y z'), C.WrongPassphrase);
});

test('a lock made with fewer rounds is noticed and raised when the passphrase changes', async () => {
  const { lock } = await C.create('few rounds', FAST);
  assert.equal(C.weakerThanNow(lock), true);
  const lock2 = await C.relock(lock, 'few rounds', 'more rounds');
  assert.equal(lock2.iterations, 600000); assert.equal(C.weakerThanNow(lock2), false);
});

test('the passphrase is compared in Unicode NFC: a Thai tone mark and vowel typed in either order unlock alike', async () => {
  // กุ่ม: ก, then the vowel ุ (U+0E38) and the tone mark ่ (U+0E48); keyboards may send the two marks in either order
  const a = 'บ้าน กุ่ม', b = 'บ้าน ก\u0E48\u0E38ม';
  assert.notEqual(a, b, 'two different sequences of characters');
  const { lock } = await C.create(a, FAST);
  await C.unlock(lock, b);
  // and a Latin accent written as one character or as e + combining accent
  const l = await C.create('Café au lait', FAST);
  await C.unlock(l.lock, 'Cafe\u0301 au lait');
});

test('locks that were edited are refused before any work: odd round counts, sizes, versions', async () => {
  const { lock } = await C.create('a real lock', FAST);
  for (const bad of [{ iterations: 1 }, { iterations: 99999 }, { iterations: 1e9 }, { iterations: 1.5 }, { v: 2 }, { kdf: 'MD5' },
    { salt: 'AAAA' }, { iv: C.b64(new Uint8Array(16)) }, { key: '!!not base64!!' }]) {
    await assert.rejects(C.unlock(Object.assign({}, lock, bad), 'a real lock'), C.Damaged, JSON.stringify(bad));
  }
  await assert.rejects(C.unlock(null, 'x'), C.Damaged);
  await assert.rejects(C.create(''), RangeError, 'an empty passphrase is no passphrase');
  await assert.rejects(C.create('x', { iterations: 1000 }), RangeError);
});

test('the data key can\'t be taken out of memory, and places must be plain', async () => {
  const { key } = await C.create('kept inside', FAST);
  assert.equal(key.extractable, false);
  await assert.rejects(globalThis.crypto.subtle.exportKey('raw', key));
  await assert.rejects(C.encryptText(key, 'x', 'card:<script>'), TypeError);
});

test('0.4.3 (CodeRabbit D8): relock refuses a round count create would refuse', async () => {
  const C = globalThis.RenewCrypto;
  const { lock } = await C.create('old words', { iterations: 100000 });
  for (const iterations of [99999, 10000001, 1.5]) await assert.rejects(C.relock(lock, 'old words', 'new words', { iterations }), RangeError);
  const ok = await C.relock(lock, 'old words', 'new words', { iterations: 100000 });
  await C.unlock(ok, 'new words');
});
