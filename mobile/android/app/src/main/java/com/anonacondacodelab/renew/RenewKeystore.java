// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// Renew's own (0.4.0): unlocking with the fingerprint or the phone's PIN, as agreed with operations
// (claude/renew-question-fingerprint-unlock.md, 23 Dec 2026).
package com.anonacondacodelab.renew;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.security.keystore.StrongBoxUnavailableException;
import android.util.Base64;
import androidx.annotation.RequiresApi;
import androidx.biometric.BiometricManager;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** A second wrap of Renew's data key. The passphrase stays the master (and the only key for backups); when the
    person turns this on, an AES-256-GCM key is made in the Android Keystore that never leaves it and can be used only
    once per check of the fingerprint (or face, where Android counts it as strong) or the phone's PIN, pattern or
    password. The data key, encrypted with it, is kept in Renew's private settings; nothing here is ever logged.

    - Android 11 and later: fingerprint or the phone's PIN (setUserAuthenticationParameters(0, strong | credential)).
    - Android 7 to 10: a strong fingerprint only, per use; with no strong fingerprint it isn't offered (no key that
      stays usable for a while after the phone's PIN, which those versions would need).
    - setInvalidatedByBiometricEnrollment is set, but Android applies it only to keys usable with a biometric alone: on
      Android 11+, where the phone's PIN also works, adding a fingerprint does not throw the key away (the owner's test,
      23 Dec 2026; adding one needs the PIN, which opens Renew anyway). On Android 7-10 it does. Removing the screen
      lock always does; it can't be used while the phone is locked (Android 9 and later). It
      lives in StrongBox where the phone has one, otherwise in the phone's usual secure hardware (TEE).
    Turned off (key and wrapped copy deleted): by the person, and by the page after a restore, "Delete everything" or
    removing the passphrase. */
final class RenewKeystore {
    static final String ALIAS = "renew-unlock";
    private static final String PREFS = "renew-unlock", WRAPPED = "wrapped", IV = "iv";
    private static final int TAG_BITS = 128;

    private RenewKeystore() {}

    /** Which ways of checking it's you a key may use on this Android version. */
    static int authenticators() {
        return Build.VERSION.SDK_INT >= 30
            ? BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.DEVICE_CREDENTIAL
            : BiometricManager.Authenticators.BIOMETRIC_STRONG;
    }

    /** Whether the phone can do it now: on Android 11+ a screen lock (PIN, pattern, password) or a strong fingerprint;
        on Android 7-10 a strong fingerprint that is set up. */
    static boolean available(Context ctx) {
        try { return BiometricManager.from(ctx).canAuthenticate(authenticators()) == BiometricManager.BIOMETRIC_SUCCESS; }
        catch (Exception e) { return false; }
    }

    /** Whether a strong fingerprint (or face) can be used by apps right now. */
    static boolean strongFingerprint(Context ctx) {
        try { return BiometricManager.from(ctx).canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS; }
        catch (Exception e) { return false; }
    }

    private static SharedPreferences prefs(Context ctx) { return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    private static KeyStore store() throws Exception { KeyStore ks = KeyStore.getInstance("AndroidKeyStore"); ks.load(null); return ks; }

    /** Turned on: a wrapped copy is kept and its key is still in the Keystore. */
    static boolean enabled(Context ctx) {
        try { return prefs(ctx).contains(WRAPPED) && store().containsAlias(ALIAS); }
        catch (Exception e) { return false; }
    }

    /** Deletes the Keystore key and the wrapped copy (nothing to delete is fine). */
    static void disable(Context ctx) {
        prefs(ctx).edit().remove(WRAPPED).remove(IV).commit();
        try { store().deleteEntry(ALIAS); } catch (Exception e) { /* already gone */ }
    }

    private static SecretKey make(boolean strongBox) throws Exception {
        KeyGenParameterSpec.Builder b = new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true);
        // per use (timeout 0): every unlock is its own check, through BiometricPrompt's CryptoObject. Before Android 11
        // a key needing authentication per use takes a strong biometric only (Android's default with no timeout set).
        if (Build.VERSION.SDK_INT >= 30) b.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG | KeyProperties.AUTH_DEVICE_CREDENTIAL);
        if (Build.VERSION.SDK_INT >= 28) {
            b.setUnlockedDeviceRequired(true);
            if (strongBox) b.setIsStrongBoxBacked(true);
        }
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(b.build());
        return g.generateKey();
    }

    // (its own method so Android 7-8 never meet StrongBoxUnavailableException, which they don't have)
    @RequiresApi(28)
    private static SecretKey makePreferStrongBox() throws Exception {
        try { return make(true); }
        catch (StrongBoxUnavailableException e) { return make(false); }
    }

    /** Step 1 of turning it on: a fresh key (any old one deleted) and a Cipher ready to encrypt with it once the prompt
        says yes. */
    static Cipher startEnable(Context ctx) throws Exception {
        disable(ctx);
        SecretKey key = Build.VERSION.SDK_INT >= 28 ? makePreferStrongBox() : make(false);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, key);
        return c;
    }

    /** Step 2: after the prompt, the data key (base64 from the page) is encrypted and kept; every byte copy is zeroed. */
    static void finishEnable(Context ctx, Cipher authorised, String dataKeyB64) throws Exception {
        byte[] raw = Base64.decode(dataKeyB64, Base64.NO_WRAP);
        byte[] ct = null;
        try {
            if (raw.length != 32) throw new IllegalArgumentException("bad length");
            ct = authorised.doFinal(raw);
            boolean ok = prefs(ctx).edit()
                .putString(WRAPPED, Base64.encodeToString(ct, Base64.NO_WRAP))
                .putString(IV, Base64.encodeToString(authorised.getIV(), Base64.NO_WRAP))
                .commit();
            if (!ok) throw new IllegalStateException("not kept");
        } finally {
            Arrays.fill(raw, (byte) 0);
            if (ct != null) Arrays.fill(ct, (byte) 0);
        }
    }

    /** Thrown when Android has thrown the key away (fingerprints changed, screen lock removed) or the copy is damaged:
        the caller turns it off and asks for the passphrase. */
    static final class Invalidated extends Exception { Invalidated() { super("invalidated"); } }

    /** Step 1 of unlocking: a Cipher ready to decrypt the wrapped copy, or null when it isn't turned on. */
    static Cipher startOpen(Context ctx) throws Exception {
        SharedPreferences p = prefs(ctx);
        String iv = p.getString(IV, null);
        if (!p.contains(WRAPPED) || iv == null) return null;
        KeyStore ks = store();
        if (!ks.containsAlias(ALIAS)) throw new Invalidated();
        SecretKey key = (SecretKey) ks.getKey(ALIAS, null);
        if (key == null) throw new Invalidated();
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        try { c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(TAG_BITS, Base64.decode(iv, Base64.NO_WRAP))); }
        catch (KeyPermanentlyInvalidatedException e) { throw new Invalidated(); }
        return c;
    }

    /** Step 2: after the prompt, the data key as base64 for the page (which checks it before using it); the byte copy
        is zeroed. A Java string can't be zeroed: it is handed straight to the bridge and dropped. */
    static String finishOpen(Context ctx, Cipher authorised) throws Exception {
        String w = prefs(ctx).getString(WRAPPED, null);
        if (w == null) throw new Invalidated();
        byte[] raw;
        try { raw = authorised.doFinal(Base64.decode(w, Base64.NO_WRAP)); }
        catch (javax.crypto.AEADBadTagException e) { throw new Invalidated(); }
        try { return Base64.encodeToString(raw, Base64.NO_WRAP); }
        finally { Arrays.fill(raw, (byte) 0); }
    }
}
