# Security and privacy

## Design
- **No network access.** The built page carries a Content Security Policy (`default-src 'none'; connect-src 'none'`,
  checked by the tests) that blocks every connection the page could make: fetching, loading outside scripts, images,
  frames or fonts, and submitting forms. Workers may start only from `blob:` addresses the page makes from its own
  code, and WebAssembly runs only for the text-recognition engine; neither can reach the network. The Android app has no
  internet permission at all. The typefaces are embedded; there are no external scripts, analytics or trackers.
- **Untrusted input.** Every photo is treated as hostile. Its size is read from the file header first (Flatbed's
  check), and a picture that is too large or has a damaged header is refused before anything decodes it. Photos are
  decoded by the browser in a worker; what Renew keeps is drawn afresh from pixels, so none of the photo file's hidden
  data comes along.
- **Translation.** Your cards, names, numbers and notes are marked `translate="no"`, so a browser's translate feature,
  which sends page text to an online service, leaves them out.

## Stored data and the passphrase (`src/store.js`, `src/crypto.js`)
- **Where:** the web view's database (IndexedDB) inside the Android app's private storage (Renew is Android-only;
  Android's app backup is off). Nothing is sent anywhere.
- **Always readable on the device:** each card's name, person, kind, dates and reminder settings, so the timeline and
  the reminders work while Renew is locked.
- **With a passphrase (optional):** document numbers, notes and photos are encrypted, each as its own piece, with
  AES-256-GCM under a random 256-bit data key, a fresh random 96-bit nonce per piece, and the piece's place (card and
  field) as associated data, so a piece moved to another card or field fails to open. The passphrase (Unicode NFC)
  only locks the data key: PBKDF2-HMAC-SHA256, 600,000 rounds by default, random 128-bit salt, the data key wrapped with
  AES-256-GCM. Changing the passphrase re-wraps the data key only. A wrong passphrase fails the GCM check; nothing
  stored helps a guesser more than the wrapped key itself. Locks record their method and round count; counts outside
  100,000–10,000,000 are refused. The data key is a non-extractable Web Crypto key, kept in memory only while unlocked.
  All primitives are the browser's own Web Crypto; the tests check them against RFC 7914's PBKDF2-SHA256 vectors and
  the GCM specification's test cases.
- **Without a passphrase:** photos rely on the device's own protection (Android's app sandbox and disk encryption, or
  the browser's profile). Renew says so where the passphrase is offered.
- **Traces of what came before a passphrase (0.3.3, review finding 2):** setting a passphrase rewrites everything
  encrypted in one transaction, but the database under Android's WebView (LevelDB) doesn't overwrite old records at
  once: earlier unencrypted copies of photos, numbers and notes can remain in its files until it compacts them and the
  space is reused. Only someone who can read Renew's private files (a rooted or forensically examined phone) could find
  them. The passphrase screen says so when cards already exist, and the first start offers the passphrase before any
  card is added.
- **Forgotten passphrase:** the sealed parts can't be recovered by anyone, Renew included; names and dates remain.
  The unlock screen offers only "Delete everything and start again" (asked twice). (0.4.3) If fingerprint unlock is
  on, it still opens Renew, and the screen says so; changing the passphrase and making a backup still need the old
  one, by design (operations, 23 Dec 2026: otherwise anyone with the phone's PIN could set their own passphrase).
- **Locking (0.3.0; timers 0.3.3, review finding 3):** with a passphrase, Renew opens locked and shows nothing (not
  even names) until unlocked. It drops the data key a minute after going to the background (a timer; leaving for the
  camera, a file picker, the share menu or Android's settings doesn't count, for up to 10 minutes), and after 5 minutes
  on screen without a touch (never during a restore or backup); locking also drops any unsaved form. The check when
  Renew comes back stays as the fallback, since Android can delay background timers. "Lock now" in Settings. Setting a
  passphrase asks for it twice, warns that nothing can recover it, requires a tick that it was written down, calls
  weak ones weak (a cautious estimate, `src/pass.js`) and asks before using one. "Suggest one" gives five words drawn
  with `crypto.getRandomValues`, without modulo bias, from EFF's Long Wordlist (7,776 words, about 64.6 bits).
- **Reminders while locked:** the daily check uses only the schedule (days and card numbers), so it needs no unlock
  and knows no names.
- **Backups:** one file. With a passphrase it holds only the lock and the whole backup encrypted with the data key,
  so nothing in it (not even a card's name) can be read without the passphrase. Without one it is plain, and Renew
  warns before saving it. Restoring reads, decrypts and checks the whole file (every card through the same checks as
  typed input, every piece's place and size, every sealed piece opened) before anything on the device is replaced, and
  then replaces everything in one database transaction. **The passphrase (0.3.3, review finding 1):** a plain backup
  restored on a phone with a passphrase keeps the phone's passphrase: everything restored is sealed with its data key
  in the same transaction. An encrypted backup brings its own lock, replacing the phone's passphrase (or setting one on
  a phone without). Renew says which of these will happen in the question it asks before restoring.

- **Unlocking with the fingerprint or the phone's PIN (0.4.0, as agreed with operations in
  `claude/renew-question-fingerprint-unlock.md`):** off by default, offered only with a passphrase. The data key is then
  wrapped twice: by the passphrase (unchanged, the master, and the only key for backups) and by an AES-256-GCM key in
  the Android Keystore (`RenewKeystore.java`) that cannot be exported and is usable only for one operation after a
  check through Android's BiometricPrompt with a CryptoObject: on Android 11 and later a strong biometric or the phone's
  PIN, pattern or password (`setUserAuthenticationParameters(0, AUTH_BIOMETRIC_STRONG | AUTH_DEVICE_CREDENTIAL)`); on
  Android 7 to 10 a strong biometric only, per use, and not offered without one (never a key that stays usable for a
  while). `setInvalidatedByBiometricEnrollment(true)` is set, but Android enforces it only for keys usable with a
  biometric alone: on Android 11 and later, where the phone's PIN also unlocks the key, a newly enrolled fingerprint
  does not invalidate it (owner's test of 0.4.0, 23 Dec 2026). That adds no new way in, since enrolling a fingerprint
  needs the PIN, which already opens Renew; on Android 7 to 10 (fingerprint only) enrolment does invalidate it. The key
  is invalidated when the screen lock is removed, can't be used while the phone is locked (`setUnlockedDeviceRequired`, Android 9+),
  and lives in StrongBox where there is one, otherwise the TEE. Turning it on asks for the passphrase; the raw data key
  is taken from the lock once, crosses to Android as base64, is wrapped after the prompt, and the byte arrays are zeroed
  on both sides (a JavaScript or Java string can't be zeroed; they are dropped at once). Unlocking reverses this; the
  page checks the key against a known value encrypted with the data key (`keycheck`) before using it, so a key from
  before a restore can never be used on the restored data. Restoring a backup, "Delete everything" and removing the
  passphrase delete the Keystore key and the wrapped copy; changing the passphrase keeps them. When Android has thrown
  the key away, Renew turns it off, says why and asks for the passphrase. Nothing about it is logged, and Android's
  error texts are not passed on. **The trade-off**, said in Settings: anyone who knows the phone's PIN, or can use the
  owner's finger, can then open Renew. On Android 11 and later the prompt can't have a button of Renew's own (Android
  doesn't allow one with the PIN option), so cancelling it is the way back to the passphrase field.
- **No logging of the bridge (0.4.2, fingerprint review finding A):** `loggingBehavior` is `none`, so Capacitor never
  logs plugin calls or their answers (which carry the data key during fingerprint unlock, and a copied passphrase), in
  any build. **Closing on lock (finding B):** locking closes any open question or passphrase box as cancelled and
  empties it.

## Android app
- **Screen marked secure** (`FLAG_SECURE`): screenshots, screen recordings and casting of Renew come out black, and
  its recent-apps preview is blank.
- **Four permissions:** the two below for the reminders, and (0.4.0) "use biometric hardware" and "use fingerprint
  hardware" (`USE_BIOMETRIC`, `USE_FINGERPRINT`), which AndroidX Biometric adds so Renew can show Android's fingerprint
  prompt; they are normal permissions, granted at install, and give Renew no access to fingerprints themselves (only
  Android's yes or no). Every APK build checks the exact list.
- **The reminders' two permissions (0.2.0):** Notifications, to show the daily reminder, and run at
  start-up, to set the daily check's alarm again after a restart. The notification shows only a count ("Renew: 1
  reminder"), never a name, and the schedule the page hands to Android (`RenewCards.schedule`) holds only days and card
  numbers. The check uses an inexact alarm (no exact-alarm permission). The only exported receiver acts on system
  broadcasts that only the system can send (restart, update, time change) and only sets the alarm.
- **No internet permission and no camera permission.** Internet is removed in the manifest, and every build fails if it
  reappears. Photos are taken by the phone's own camera app, which writes one photo into a private folder of Renew's
  through a temporary grant; it is deleted once read. Photos can also come from Android's picker or another app's Share
  action, which grant access to those photos only; shared files are accepted only from other apps (`content://`, never
  Renew's own files). Saving writes only to the place just chosen in Android's "save as" screen; sharing uses a private
  folder inside the app, emptied before each share and when the app starts. Android's own app backup is off
  (`allowBackup="false"`).
- **Signing:** every APK published by the Android workflow (`android.yml`) is signed with the studio's key through the
  protected `signing` environment, each signing approved by the owner, and official releases come from `main` only;
  the workflow fails if an APK is signed with any other key.
- **Test builds while the repository is private** (`android-debug.yml`) are a separate app, "Renew (test)"
  (`com.anonacondacodelab.renew.test`), signed with a public test key kept in the repository, and are never published.
  That key can't update the official app: Android requires the same signer for the same app, and the official app is
  `com.anonacondacodelab.renew` signed with the studio's key. The workflow and key are removed at launch.

## Reporting a vulnerability
Please report security issues privately using GitHub's **Security → Report a vulnerability** on this repository rather
than opening a public issue, or email hello@anonacondacodelab.com. Include steps to reproduce and the affected version.
Please never attach photos of real documents; a made-up test document that shows the problem is best.
