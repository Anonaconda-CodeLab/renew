# Renew

**One private place for the documents and dates you mustn't miss.**
Passport, visa or permit, driving licence, ID card, insurance, car tax, card and domain renewals: each one is a card
with its dates, a note and optional photos, and the phone reminds you well ahead. Take a photo and Renew reads the
expiry date for you, on the device. No account, no server, no upload, no internet permission.

**Web app: [renew.anonacondacodelab.com](https://renew.anonacondacodelab.com)** (not launched yet). See
`docs/MANUAL.md` for how it works.

> **Being built.** This repository is private while Renew is made and tested. Version 0.0.x is the frame of the app only.

## How it works
The whole web app is one file, `dist/index.html`, built by `node build.mjs` from `src/`. Its Content Security Policy
blocks every connection (`connect-src 'none'`); workers start only from code inside the page, and WebAssembly only for
the text-recognition engine. The typefaces, the engine and its language files are embedded.

- From [Flatbed](https://github.com/Anonaconda-CodeLab/flatbed), unchanged: `src/scan.js` (finding the page in a
  photo, flattening it, and reading a picture's size from its header before decoding), `src/work.js` (the page worker),
  `src/ocr.js` and `src/ocr-engine.js` (text recognition, Tesseract compiled to WebAssembly, English and Thai).
- From [Unmarked](https://github.com/Anonaconda-CodeLab/unmarked), unchanged: `src/clean.js`, the hidden-data cleaner.
- `tests/origins.test.mjs` checks every copied and third-party file against `tests/origins.json` (and `NOTICE.md`);
  changes to shared code are made in the app it comes from first, then copied here.
- Adapted from Flatbed: `build.mjs`, `src/native.js` (the Android app's camera, file picker, saving, sharing and
  Share → Renew), `src/style.css` and the Android project. (Renew is Android-only, so it has no LINE banner.)
- `src/dates.js`: the date finder. Reads the expiry date from the recognised text of a photo: machine-readable
  lines (every ICAO layout, check digits verified; only the expiry and the kind of document come out) and labelled
  dates in English, Thai and passport French (Buddhist-era years, Thai digits, periods, card dates). A date that could
  be read either way is returned with both readings. Tested on made-up specimens drawn by
  `tools/make-test-pictures.py` (`tests/dates.test.mjs`, `tests/dates-ocr.test.mjs`). Printable specimens for camera
  tests: `tools/make-print-specimens.py`; the owner's photos of them run through the app's photo path with
  `node tools/check-photos.mjs` (needs ImageMagick).
- `src/crypto.js`: the optional passphrase (PBKDF2-SHA256, 600,000 rounds, locking a random data key; AES-256-GCM
  for numbers, notes and photos, each tied to its card and field), on the browser's own Web Crypto.
- `src/cards.js`: what a card is, checked before it is kept, and its dates: reminder days, Overdue / Due soon /
  Later, renewing, repeats.
- `src/store.js`: keeping cards on the device (IndexedDB), readable names and dates, sealed private parts, backup and
  restore in one file. `python3 tools/check-store-browser.py` checks it on a real browser database in Chrome.
- `src/quick.js`: unlocking with the fingerprint or the phone's PIN (Android), every path that turns it on or off
  (`tests/quick.test.mjs`, `python3 tools/check-quick.py`); the Keystore side is `RenewKeystore.java`.
- `src/app.js`, `src/body.html`: the page.
- `mobile/`: the Android app ([Capacitor](https://capacitorjs.com)): no internet permission and no camera permission;
  only Notifications and run at start-up, for the reminders, and the two that Android's fingerprint prompt needs
  (photos are taken by the phone's own camera app). See `mobile/README.md`.

## Develop
```
node build.mjs     # -> dist/
npm test           # builds, then runs the tests (Node 20.12 or later; no packages to install)
```

## Test builds
While the repository is private, every push to `test` builds a test APK, **"Renew (test)"**
(`com.anonacondacodelab.renew.test`), signed with a public test key kept in this repository
(`mobile/android/test.keystore`). It installs beside the official app and can never update it. The workflow
(`android-debug.yml`) and the key are removed at launch, as for Remark. Until then the studio-key workflow
(`android.yml`) never runs: it has no push trigger, and a run started by hand skips every job while the repository is
private, so nothing ever asks for the studio's signing key.

## Hosting
Cloudflare Pages, from this repository: build command `node build.mjs`, output `dist`, variable `NODE_VERSION=22`.
`dist/_headers` adds the HTTP headers (a second block on connections, no framing, `*.pages.dev` kept out of search
engines).

## Licence
GPL-3.0-or-later. © 2026 Anonaconda Code Lab. The code is written with Claude (every commit says so); the owner
designs and tests the app. Third-party components and their licences: `NOTICE.md`.
