# Notices

## Third-party components
The licence texts of everything built into the app ship with it: the **Licences** screen (About → Licences) and
`licences.txt` next to the page (also inside the APK), both made by `build.mjs` from the files linked below. The
Android app's own components are listed there too, in the app only, and in `licences-android.txt`.

The built app embeds these, unmodified (the WebAssembly and language files are stored gzipped). `tests/origins.test.mjs`
checks every file against the SHA-256 listed here and in `tests/origins.json`, and the gzipped files' contents against
their releases:

| Component | File | Version | Licence | SHA-256 (as released) |
|---|---|---|---|---|
| [tesseract.js-core](https://github.com/naptha/tesseract.js-core): the [Tesseract](https://github.com/tesseract-ocr/tesseract) OCR engine and [Leptonica](http://www.leptonica.org) compiled to WebAssembly (npm `tesseract.js-core` 6.1.2) | `src/vendor/tesseract-core-simd-lstm.js` | 6.1.2 | Apache-2.0 ([src/vendor/LICENSE-tesseract.txt](src/vendor/LICENSE-tesseract.txt)); Leptonica: BSD-2-Clause ([src/vendor/LICENSE-leptonica.txt](src/vendor/LICENSE-leptonica.txt)) | `be3504705d7111d1d1f3f7f9dff326c26d334031ede36e31c4d3cf883027e982` |
| The same engine's WebAssembly code (`tesseract-core-simd-lstm.wasm`, gzipped) | `src/vendor/tesseract-core-simd-lstm.wasm.gz` | 6.1.2 | as above | `187d76742dfc0d8929f0b49a619f145bb6370730776c7bd0d3e20c6b2098808d` (unpacked) |
| EFF's Long Wordlist ([eff.org/dice](https://www.eff.org/dice)), 7,776 words, unchanged, for suggested passphrases; taken from npm `diceware-wordlist-en-eff` 1.0.1 | `src/vendor/eff_large_wordlist.txt` | 2016 | CC BY 3.0 US (`src/vendor/LICENSE-eff-wordlist.txt`) | `addd35536511597a02fa0a9ff1e5284677b8883b83e986e43f15a3db996b903e` |
| Tesseract language data, "fast" models, English ([tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) commit `8741641`, gzipped) | `src/lang/eng.traineddata.gz` | 8741641 | Apache-2.0 | `7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2` (unpacked) |
| The same, Thai | `src/lang/tha.traineddata.gz` | 8741641 | Apache-2.0 | `294227cc2d1292b0acb28d61d4115c88252b96d466ca90b417cf4cf0c67bf07c` (unpacked) |
| [Instrument Sans](https://github.com/Instrument/instrument-sans) typeface, Latin letters, variable (npm `@fontsource-variable/instrument-sans` 5.3.0, `files/instrument-sans-latin-wdth-normal.woff2`) | `src/fonts/InstrumentSans-latin-variable.woff2` | 5.3.0 | SIL Open Font License 1.1 ([src/fonts/OFL-InstrumentSans.txt](src/fonts/OFL-InstrumentSans.txt)) | `8b74e9bc6e415d564a5ffd32125c92ffd50b1635043e77543cb871e0a3cfcaf2` |
| [IBM Plex Mono](https://github.com/IBM/plex) typeface, Latin letters, weights 400 and 500 (npm `@fontsource/ibm-plex-mono` 5.3.0, `files/ibm-plex-mono-latin-400-normal.woff2` and `-500-normal.woff2`) | `src/fonts/IBMPlexMono-latin-400.woff2`, `src/fonts/IBMPlexMono-latin-500.woff2` | 5.3.0 | SIL Open Font License 1.1 ([src/fonts/OFL-IBMPlexMono.txt](src/fonts/OFL-IBMPlexMono.txt)) | `08949f728dc52d528e69b1667d15c89a5686a4ee9a296ff90983985f99c380f7` (400), `01d285447409c8a588692162439a038b8cbd7871309ee20267b0d2d91c6e8e22` (500) |
| [IBM Plex Sans Thai](https://github.com/IBM/plex) typeface, Thai letters, weight 600 (npm `@fontsource/ibm-plex-sans-thai` 5.3.0, `files/ibm-plex-sans-thai-thai-600-normal.woff2`) | `src/fonts/IBMPlexSansThai-thai-600.woff2` | 5.3.0 | SIL Open Font License 1.1 ([src/fonts/OFL-IBMPlexSansThai.txt](src/fonts/OFL-IBMPlexSansThai.txt)) | `ea935955dc3bccb684f8fb772dbd429250dd0d3dfee9483995a3ee3456471df8` |

Apache-2.0 and BSD-2-Clause components are compatible with the GPL v3 that covers Renew as a whole. The
tesseract.js-core 6.1.2 package carries no NOTICE file to pass on.

## Code from the studio's other apps
From the studio's other apps (Anonaconda Code Lab, GPL-3.0-or-later), checked by `tests/origins.test.mjs` to be
unchanged copies (a change is made in that app first, then copied here):

| File | From |
|---|---|
| `src/clean.js` | [Unmarked](https://github.com/Anonaconda-CodeLab/unmarked)'s cleaner, 0.1.4 (commit `695a6c5`, unchanged in 0.1.5), as in Flatbed, Redact and Remark |
| `src/scan.js` | [Flatbed](https://github.com/Anonaconda-CodeLab/flatbed) 1.0.4 (commit `1920e0e`): finding the page, flattening, clean-up, picture-size check |
| `src/work.js` | Flatbed 1.0.4: the page worker |
| `src/ocr.js`, `src/ocr-engine.js` | Flatbed 1.0.4: text recognition (the workers and the engine driver) |

Adapted (each file says so at the top; listed in `tests/origins.json`): `build.mjs`, `src/native.js`,
`src/style.css`, parts of `src/app.js`, the Android plugin and `MainActivity.java` from Flatbed 1.0.4; the manual's list fix from the studio
site's `tools/md.mjs`; the release, test-APK and CI workflows from Remark.

## Test pictures (not part of the app)
`tests/fixtures/*.pgm.gz` are made-up specimen documents drawn by `tools/make-test-pictures.py` with the app's own
fonts and, for the machine-readable lines, DejaVu Sans Mono (Bitstream Vera licence), a system font that is only drawn
into these test pictures and never shipped. They hold no real person's data. `tests/fixtures/photo-*.jpg` are the owner's phone photos of the printed made-up
specimens (`tools/make-print-specimens.py`), stored greyscale and without any hidden data.

## Android app only
The APK adds these (web users don't get this code). Their texts are on the Licences screen in the Android app and in
`licences-android.txt` next to the page.

| Component | Version | Licence |
|---|---|---|
| [Capacitor](https://capacitorjs.com) (`@capacitor/android`, `@capacitor/core`) | 8.5.3 | MIT ([src/vendor/LICENSE-capacitor.txt](src/vendor/LICENSE-capacitor.txt)) |
| [Apache Cordova Android](https://cordova.apache.org) framework, used by Capacitor | 14.0.1 | Apache-2.0, with its NOTICE ([src/vendor/NOTICE-cordova.txt](src/vendor/NOTICE-cordova.txt)) |
| [AndroidX](https://developer.android.com/jetpack/androidx) libraries (appcompat, core, core-splashscreen, activity, fragment, coordinatorlayout, webkit; biometric 1.1.0 since Renew 0.4.0, for the fingerprint prompt) | see `mobile/android/variables.gradle` | Apache-2.0 |
| [Kotlin](https://kotlinlang.org) standard library, used by AndroidX | | Apache-2.0 |
