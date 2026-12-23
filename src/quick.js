/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew: unlocking with the fingerprint or the phone's PIN (0.4.0) ----------
   As agreed with operations (claude/renew-question-fingerprint-unlock.md, 23 Dec 2026). Renew's data key is wrapped
   twice: by the passphrase, as before (the master, also for backups), and, when this is turned on, by an AES-256-GCM
   key in the Android Keystore that Android releases only after the fingerprint (or face) or the phone's PIN, pattern or
   password, for one use (RenewKeystore.java). This file holds every path that turns it on or off, so they can be
   tested without a phone (tests/quick.test.mjs); `native` is RenewNative's four calls, `store` the RenewStore.

   - on: asks for the passphrase; the raw data key comes from the lock once, crosses to Android as base64, is wrapped
     there after the prompt and zeroed on both sides (a JavaScript or Java string can't be zeroed; the byte arrays are,
     and the strings are dropped at once)
   - unlocking: the prompt; the raw key comes back, is checked against the key check (store.unlockWithRaw) and zeroed
   - off, by the person; and by Renew whenever the data key changes or goes: a restored backup, "Delete everything",
     the passphrase removed. Changing the passphrase keeps it (the same data key).
   - Android has thrown the Keystore key away (fingerprints added or removed, the phone's lock removed): it is turned
     off, and Renew says why and asks for the passphrase; it can be turned on again afterwards.
   - "Use passphrase instead" always leads back to the passphrase. */
const RenewQuick = (() => {
  'use strict';
  const C = () => globalThis.RenewCrypto;
  function make(native, store) {
    const off = async () => { try { await native.unlockDisable(); } catch (e) { /* nothing to turn off */ } };
    return {
      // { available, mode: 'both' (fingerprint or phone PIN, Android 11+) | 'fingerprint' (Android 7-10), enabled, reason }
      async status() {
        try { return Object.assign({ available: false, enabled: false }, await native.unlockStatus()); }
        catch (e) { return { available: false, enabled: false }; }
      },
      // 'on' | 'cancelled' | 'unavailable' | 'error'; WrongPassphrase from the store when the passphrase is wrong
      async enable(passphrase) {
        const st = await this.status();
        if (!st.available) return 'unavailable';
        const raw = await store.rawKey(passphrase);
        let text = C().b64(raw);
        raw.fill(0);
        let r;
        try { r = await native.unlockEnable(text); } catch (e) { r = { error: true }; } finally { text = null; }
        if (r && r.ok) return 'on';
        await off();   // a half-made key is never left behind
        return r && (r.cancelled || r.passphrase) ? 'cancelled' : 'error';
      },
      // 'open' (unlocked) | 'passphrase' (use the passphrase) | 'cancelled' | 'invalidated' (turned off: Android threw
      // the key away, or what came back didn't match) | 'lockout' (too many tries: Android's own wait) | 'off' | 'error'
      async open() {
        let r;
        try { r = await native.unlockOpen(); } catch (e) { return 'error'; }
        if (r && typeof r.key === 'string') {
          let raw;
          try { raw = C().unb64(r.key); } catch (e) { raw = null; }
          r.key = null;
          try {
            if (!raw) throw new Error('key');
            await store.unlockWithRaw(raw);   // zeroes raw
            return 'open';
          } catch (e) {
            if (raw) raw.fill(0);
            // (0.4.3, CodeRabbit S6) only a key that doesn't fit turns it off; a storage error is just an error
            if (raw && !(e && e.name === 'Damaged')) return 'error';
            await off();
            return 'invalidated';
          }
        }
        if (r && r.invalidated) { await off(); return 'invalidated'; }
        if (r && r.off) return 'off';
        if (r && r.passphrase) return 'passphrase';
        if (r && r.cancelled) return 'cancelled';
        if (r && r.lockout) return 'lockout';
        return 'error';
      },
      off,
      // the data key changed or is gone: always off
      afterRestore: off,
      afterWipe: off,
      afterRemovePassphrase: off,
      // the same data key under a new passphrase: stays on
      async afterChangePassphrase() {}
    };
  }
  return { make };
})();
if (typeof globalThis !== 'undefined') globalThis.RenewQuick = RenewQuick;
