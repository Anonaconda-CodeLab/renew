# Renew for Android

The Android app wraps the same web app (`../dist/index.html`) with [Capacitor](https://capacitorjs.com).
Native code is small and lives in `android/app/src/main/java/com/anonacondacodelab/renew/`:

- `RenewPlugin.java` (adapted from Flatbed's `FlatbedPlugin.java`): taking a photo with the phone's own camera app,
  picking photos (or one file, such as a backup) with Android's picker, receiving photos shared to the app
  (**Share → Renew**), saving files through Android's "save as" screen, sharing them through the share sheet, and
  opening web and email links in the phone's browser or mail app. Reminders are added in a later step.
- `MainActivity.java`: the Back button goes back inside the app.

`src/native.js` in the web app calls these. File data crosses the bridge in base64 pieces of 384 KB.

The app has **no internet permission and no camera permission** (internet is removed in the manifest, and the build
checks for it). It has four: Notifications and run at start-up for the reminders, and `USE_BIOMETRIC` and
`USE_FINGERPRINT` (added by AndroidX Biometric, 0.4.0) for Android's fingerprint prompt (`RenewKeystore.java`); every
APK build checks that exact list. A photo from the camera app is written to a private `camera/` folder in the
app's cache through a temporary grant and deleted once read (and when the app starts, if it was closed before). Shared files are written to a private `share/` folder,
emptied before each share and when the app starts, and exposed only to the app chosen in the share sheet.

## Building

While the repository is private, every push to `test` builds a test APK, "Renew (test)"
(`com.anonacondacodelab.renew.test`, `.github/workflows/android-debug.yml`), signed with the public test key
`android/test.keystore`, and attaches it to the run for 14 days; it installs beside the official app and can never
update it. After the launch, GitHub builds the signed APK on every change to `main` (`.github/workflows/android.yml`)
and publishes it as the `android-test` pre-release. To build locally you need Node 22, JDK 21 and the Android SDK:

```
node build.mjs                      # in the repository root
cd mobile && npm ci --ignore-scripts && npx cap sync android
cd android && ./gradlew assembleRelease
```

Release signing reads `LEADONE_KEYSTORE`, `LEADONE_KEYSTORE_PASSWORD`, `LEADONE_KEY_ALIAS` and `LEADONE_KEY_PASSWORD`
from the environment (the studio's shared key; the names come from the first app that used it). Without them the
release APK is unsigned, and Android will not install an unsigned APK. To sign your own build, make a key once:

```
keytool -genkeypair -v -keystore my-release.jks -alias mykey -keyalg RSA -keysize 4096 -validity 10000
export LEADONE_KEYSTORE=$PWD/my-release.jks LEADONE_KEY_ALIAS=mykey
export LEADONE_KEYSTORE_PASSWORD=... LEADONE_KEY_PASSWORD=...
cd mobile/android && ./gradlew assembleRelease     # from the repository root; app/build/outputs/apk/release/app-release.apk
```

A build signed with your own key cannot install over the official app (Android checks the signature).

## Releases

Releases are made by running the *Android APK* workflow by hand on `main` with **release** ticked (Actions → Android
APK → Run workflow, or `gh workflow run android.yml --ref main -f release=true`). Pushing a tag does nothing: the
workflow creates the `v<version>` tag itself, from `package.json`. It works in three separate jobs:

1. **Build** (read-only access): builds the web app and an *unsigned* APK. npm and Gradle never see the signing key,
   its password or a token that could write to the repository.
2. **Sign** (read-only access): signs that APK with the studio's key using `apksigner`, then checks that it has no
   internet permission and that it is signed with the published key (`certSha256` in `../build.mjs`). The key is kept
   in the protected `signing` environment, so every signed build waits for the owner's approval.
3. **Publish** (the only job that can write): publishes the GitHub release with the APK, its SHA-256 checksum and the
   changelog entry, or on an ordinary push to `main` the `android-test` pre-release. A run started by hand on another
   branch (such as `test`) publishes the `android-preview` pre-release, for trying a branch before it is merged.
