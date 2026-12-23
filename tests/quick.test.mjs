// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// Fingerprint / phone-PIN unlock (src/quick.js, 0.4.0): every path that turns it on or off, with a stand-in for the
// Android Keystore (it keeps the wrapped key the way RenewKeystore.java does, and can be told to say what Android can
// say: cancelled, "use passphrase", invalidated, too many tries) and the in-memory store.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
for (const f of ['crypto.js', 'cards.js', 'store.js', 'quick.js']) vm.runInThisContext(readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'));
const S = globalThis.RenewStore, C = globalThis.RenewCrypto, Q = globalThis.RenewQuick;
const FAST = { iterations: 100000 };
const NOW = new Date('2026-12-23T10:00:00');
const PASS = 'five plain words to remember';
const passport = { name: 'Passport', kind: 'document', type: 'passport', expires: '2031-04-15', number: 'X0000000', note: 'In the drawer' };

// what RenewKeystore + RenewPlugin do, without Android
function fakeKeystore(opts) {
  const k = { available: true, mode: 'both', wrapped: null, next: null, calls: [], handed: [], ...opts };
  return Object.assign(k, {
    async unlockStatus() { k.calls.push('status'); return { available: k.available, mode: k.mode, enabled: !!k.wrapped }; },
    async unlockEnable(b64) {
      k.calls.push('enable'); k.handed.push(b64);
      const say = k.next; k.next = null;
      if (say) return say;                       // { cancelled: true } and the like: nothing kept
      k.wrapped = b64; return { ok: true };
    },
    async unlockOpen() {
      k.calls.push('open');
      if (!k.wrapped) return { off: true };
      const say = k.next; k.next = null;
      if (say === 'throw') throw new Error('bridge');
      if (say) { if (say.invalidated) k.wrapped = null; return say; }
      return { key: k.wrapped };
    },
    async unlockDisable() { k.calls.push('disable'); k.wrapped = null; return {}; }
  });
}
async function phone(ks) {
  const be = S.memory(), s = await S.open(be);
  await s.save(passport, NOW);
  await s.setPassphrase(PASS, FAST);
  const native = ks || fakeKeystore();
  return { be, s, native, q: Q.make(native, s) };
}
const readable = async s => (await s.cards()).length === 1 && (await s.card((await s.cards())[0].id)).number === 'X0000000';

test('off by default: nothing is kept until it is turned on', async () => {
  const { q, native } = await phone();
  assert.equal((await q.status()).enabled, false);
  assert.equal(native.wrapped, null);
  assert.equal(await q.open(), 'off');
});

test('turning it on needs the right passphrase; a wrong one hands nothing over', async () => {
  const { q, native, s } = await phone();
  await assert.rejects(q.enable('wrong words'), C.WrongPassphrase);
  assert.deepEqual(native.handed, []);
  assert.equal(native.wrapped, null);
  assert.equal(await q.enable(PASS), 'on');
  assert.equal((await q.status()).enabled, true);
  assert.equal(native.handed.length, 1);
  assert.equal(C.unb64(native.handed[0]).length, 32, 'the raw 32-byte data key, once');
  assert.ok(await s.setting('x') === undefined);
});

test('the raw key the page hands over is zeroed after it is turned into text', async () => {
  const { s } = await phone();
  const raw = await s.rawKey(PASS);
  assert.equal(raw.length, 32);
  const copy = raw.slice();
  await s.lock(); await s.unlockWithRaw(raw);
  assert.ok(raw.every(x => x === 0), 'unlockWithRaw zeroes what it is given');
  assert.ok(copy.some(x => x !== 0));
  assert.ok(await readable(s));
});

test('opening with the fingerprint unlocks; the store is locked before', async () => {
  const { q, s } = await phone();
  await q.enable(PASS);
  s.lock();
  assert.equal(s.unlocked(), false);
  assert.equal(await q.open(), 'open');
  assert.equal(s.unlocked(), true);
  assert.ok(await readable(s));
});

test('cancelling the prompt while turning it on leaves it off, and nothing kept', async () => {
  const native = fakeKeystore({ next: { cancelled: true } });
  const { q } = await phone(native);
  assert.equal(await q.enable(PASS), 'cancelled');
  assert.equal(native.wrapped, null);
  assert.ok(native.calls.includes('disable'), 'any half-made key is thrown away');
  assert.equal((await q.status()).enabled, false);
});

test('an error while turning it on leaves it off', async () => {
  const native = fakeKeystore({ next: { error: true } });
  const { q } = await phone(native);
  assert.equal(await q.enable(PASS), 'error');
  assert.equal(native.wrapped, null);
});

test('not offered on a phone without a strong fingerprint (Android 7-10) or a screen lock', async () => {
  const native = fakeKeystore({ available: false });
  const { q } = await phone(native);
  assert.equal(await q.enable(PASS), 'unavailable');
  assert.deepEqual(native.handed, []);
  const broken = Q.make({ unlockStatus: async () => { throw new Error('no plugin'); } }, null);
  assert.deepEqual(await broken.status(), { available: false, enabled: false });
});

test('"Use passphrase instead" and cancelling the prompt leave it on and the passphrase works', async () => {
  const native = fakeKeystore();
  const { q, s } = await phone(native);
  await q.enable(PASS); s.lock();
  native.next = { passphrase: true };
  assert.equal(await q.open(), 'passphrase');
  native.next = { cancelled: true };
  assert.equal(await q.open(), 'cancelled');
  native.next = { lockout: true };
  assert.equal(await q.open(), 'lockout');
  assert.equal(s.unlocked(), false);
  assert.equal((await q.status()).enabled, true, 'still on');
  await s.unlock(PASS);
  assert.ok(await readable(s));
});

test('the bridge failing is an error, still on, and the passphrase still works', async () => {
  const native = fakeKeystore();
  const { q, s } = await phone(native);
  await q.enable(PASS); s.lock();
  native.next = 'throw';
  assert.equal(await q.open(), 'error');
  assert.equal((await q.status()).enabled, true);
  await s.unlock(PASS);
});

test('Android threw the key away (fingerprints changed, screen lock removed): turned off, passphrase, on again', async () => {
  const native = fakeKeystore();
  const { q, s } = await phone(native);
  await q.enable(PASS); s.lock();
  native.next = { invalidated: true };
  assert.equal(await q.open(), 'invalidated');
  assert.equal((await q.status()).enabled, false);
  assert.ok(native.calls.includes('disable'));
  assert.equal(await q.open(), 'off');
  await s.unlock(PASS);
  assert.equal(await q.enable(PASS), 'on', 'and it can be set up again');
  s.lock();
  assert.equal(await q.open(), 'open');
});

test('a key that does not open the key check is never used, and turns it off', async () => {
  const native = fakeKeystore();
  const { q, s } = await phone(native);
  await q.enable(PASS); s.lock();
  native.wrapped = C.b64(new Uint8Array(32).fill(7));
  assert.equal(await q.open(), 'invalidated');
  assert.equal(s.unlocked(), false);
  assert.equal((await q.status()).enabled, false);
  native.wrapped = 'not base64 at all!';
  assert.equal(await q.open(), 'invalidated');
  native.wrapped = C.b64(new Uint8Array(16));
  assert.equal(await q.open(), 'invalidated', 'the wrong length too');
});

test('restoring a backup turns it off (plain, encrypted with another passphrase, encrypted with this one)', async () => {
  for (const kind of ['plain', 'other', 'same']) {
    const native = fakeKeystore();
    const { q, s } = await phone(native);
    let file;
    if (kind === 'plain') {
      const o = await S.open(S.memory()); await o.save(passport, NOW); file = await o.backup(NOW);
    } else if (kind === 'other') {
      const o = await S.open(S.memory()); await o.save(passport, NOW); await o.setPassphrase('other words', FAST); file = await o.backup(NOW);
    } else file = await s.backup(NOW);
    await q.enable(PASS);
    await s.restore(file, kind === 'other' ? 'other words' : kind === 'same' ? PASS : undefined);
    await q.afterRestore();
    assert.equal((await q.status()).enabled, false, kind);
    assert.equal(native.wrapped, null, kind);
    s.lock();
    assert.equal(await q.open(), 'off', kind);
    // and set up again with the passphrase the phone now has
    const now = kind === 'other' ? 'other words' : PASS;
    await s.unlock(now);
    assert.equal(await q.enable(now), 'on', kind);
    s.lock();
    assert.equal(await q.open(), 'open', kind);
    assert.ok(await readable(s), kind);
  }
});

test('a stale Keystore copy from before a restore can never open the restored data', async () => {
  // as if turning it off after the restore had failed: the old key doesn't match the new key check
  const native = fakeKeystore();
  const { q, s } = await phone(native);
  await q.enable(PASS);
  const o = await S.open(S.memory()); await o.save(passport, NOW); await o.setPassphrase('other words', FAST);
  await s.restore(await o.backup(NOW), 'other words');
  s.lock();
  assert.equal(await q.open(), 'invalidated', 'no key check for the new key yet: not used');
  await s.unlock('other words'); await q.enable('other words'); s.lock();
  native.wrapped = native.handed[0];   // the old phone's key again
  assert.equal(await q.open(), 'invalidated');
  assert.equal(s.unlocked(), false);
});

test('"Delete everything" turns it off', async () => {
  const native = fakeKeystore();
  const { q, s } = await phone(native);
  await q.enable(PASS);
  await s.wipe(); await q.afterWipe();
  assert.equal(native.wrapped, null);
  assert.equal(await q.open(), 'off');
  assert.equal(await s.setting('anything'), undefined);
});

test('removing the passphrase turns it off, and a new passphrase starts with it off', async () => {
  const native = fakeKeystore();
  const { q, s } = await phone(native);
  await q.enable(PASS);
  await s.removePassphrase(PASS); await q.afterRemovePassphrase();
  assert.equal(native.wrapped, null);
  await assert.rejects(s.rawKey(PASS), /no passphrase/);
  await s.setPassphrase('new words now', FAST);
  assert.equal((await q.status()).enabled, false);
  assert.equal(await q.enable('new words now'), 'on');
  s.lock();
  assert.equal(await q.open(), 'open');
});

test('changing the passphrase keeps it on, with the same data key', async () => {
  const native = fakeKeystore();
  const { q, s } = await phone(native);
  await q.enable(PASS);
  await s.changePassphrase(PASS, 'changed words here', FAST);
  await q.afterChangePassphrase();
  assert.equal((await q.status()).enabled, true);
  s.lock();
  assert.equal(await q.open(), 'open');
  assert.ok(await readable(s));
  s.lock();
  await assert.rejects(s.unlock(PASS), C.WrongPassphrase);
  await s.unlock('changed words here');
});

test('turned off by the person: nothing kept, the passphrase still works, on again later', async () => {
  const native = fakeKeystore();
  const { q, s } = await phone(native);
  await q.enable(PASS);
  await q.off();
  assert.equal(native.wrapped, null);
  s.lock();
  assert.equal(await q.open(), 'off');
  await s.unlock(PASS);
  assert.equal(await q.enable(PASS), 'on');
});

test('the key check is not in backups, and a backup restored elsewhere never brings it on', async () => {
  const { q, s } = await phone();
  await q.enable(PASS);
  const text = new TextDecoder().decode(await s.backup(NOW));
  assert.ok(!/keycheck/.test(text));
  const other = await S.open(S.memory());
  await other.restore(await s.backup(NOW), PASS);
  const q2 = Q.make(fakeKeystore(), other);
  assert.equal((await q2.status()).enabled, false);
});

test('0.4.3 S6: a storage error while checking the key is an error, not "Android threw the key away"', async () => {
  const native = fakeKeystore();
  const { q, s, be } = await phone(native);
  await q.enable(PASS); s.lock();
  const get = be.get;
  be.get = async (st, k) => { if (k === 'keycheck') throw new Error('storage'); return get.call(be, st, k); };
  assert.equal(await q.open(), 'error');
  assert.ok(native.wrapped !== null, 'still on');
  be.get = get;
  assert.equal(await q.open(), 'open', 'and works the next time');
});

test('0.4.3 L4: the raw key q.enable() hands over is zeroed', async () => {
  const native = fakeKeystore();
  const { q, s } = await phone(native);
  let handed = null;
  const raw = s.rawKey.bind(s);
  s.rawKey = async p => (handed = await raw(p));
  let atCall = null;
  const en = native.unlockEnable;
  native.unlockEnable = async b64 => { atCall = handed.every(x => x === 0); return en(b64); };
  assert.equal(await q.enable(PASS), 'on');
  assert.equal(atCall, true, 'already zeroed when Android receives the key');
  assert.ok(handed.every(x => x === 0));
});
