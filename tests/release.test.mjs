// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// The release pipeline, the private-phase test APKs and the Android build settings. Adapted from Remark's
// tests/release.test.mjs (Remark 0.1.1, commit eae1d82, itself from Still Point's).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
const r = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('release workflow: three jobs; only publish can write, only sign sees the key, no tag trigger', () => {
  const w = r('.github/workflows/android.yml');
  const job = name => { const m = w.match(new RegExp(`\\n  ${name}:\\n([\\s\\S]*?)(?=\\n  [a-z]+:\\n|$)`)); assert.ok(m, name + ' job'); return m[1]; };
  const build = job('build'), sign = job('sign'), publish = job('publish');
  assert.equal((w.match(/contents: write/g) || []).length, 1, 'contents: write appears once');
  assert.match(publish, /contents: write/);
  for (const j of [build, sign]) assert.match(j, /contents: read/);
  assert.match(w.split('jobs:')[0], /permissions:\n  contents: read\n/, 'read-only by default');
  assert.ok(!/secrets\./.test(build) && !/secrets\./.test(publish), 'the signing key is used in the sign job only');
  assert.match(sign, /secrets\.LEADONE_KEYSTORE_B64/);
  assert.match(sign, /\n    environment: signing\n/, 'the sign job uses the protected signing environment');
  assert.match(sign, /signing environment/, 'the missing-key message points to the signing environment');
  for (const j of [build, publish]) assert.ok(!/environment:/.test(j), 'only the sign job uses an environment');
  assert.match(build, /&& \(!inputs\.release \|\| github\.ref == 'refs\/heads\/main'\) \}\}/, 'a release run off main stops before signing');
  assert.match(build, /persist-credentials: false/);
  assert.match(build, /run: node build\.mjs/);
  assert.match(build, /npm ci --ignore-scripts/, 'no install scripts run');
  assert.match(build, /retention-days: 30\b/, 'the unsigned APK outlives a late approval');
  assert.match(sign, /tr -d '\[:space:\]'/, 'all whitespace stripped from the stored key');
  assert.match(sign, /android\.permission\.INTERNET[\s\S]*android\.permission\.CAMERA/, 'internet and camera permissions both fail the build');
  assert.ok(!/tags:/.test(w.split('jobs:')[0]), 'no tag trigger');
  assert.match(w, /APK_NAME: Renew/);
  assert.match(sign, /if \[ "\$APKVER" != "\$VER" \]; then[\s\S]*exit 1;/, 'the APK version is checked');
  assert.match(publish, /Tag \$TAG already exists without a release[\s\S]*?HTTP\/\[0-9\.\]\+ 404/, 'an existing tag without a release is refused');
  assert.match(publish, /clear_prerelease android-test/);
  const validate = build.search(/- uses: gradle\/actions\/wrapper-validation@[0-9a-f]{40}/), gradle = build.indexOf('./gradlew --no-daemon assembleRelease');
  assert.ok(validate >= 0 && gradle > validate, 'the Gradle wrapper is validated before the build runs it');
});

test('private phase: the studio-key workflow never runs (no push trigger; every job skipped while private)', () => {
  const w = r('.github/workflows/android.yml');
  const on = w.slice(w.indexOf('\non:'), w.indexOf('\npermissions:'));
  assert.ok(!/^\s*push:/m.test(on), 'no push trigger while private');
  assert.match(on, /\n  workflow_dispatch:/);
  assert.match(w, /\n  build:\n(?:    #.*\n)*    if: \$\{\{ !github\.event\.repository\.private && /, 'build is skipped while private');
  assert.match(w, /\n  sign:\n[\s\S]*?needs: build/, 'sign needs build');
  assert.match(w, /\n  publish:\n[\s\S]*?needs: \[build, sign\]/, 'publish needs sign');
  assert.ok(!/always\(\)/.test(w), 'no job runs after a skipped one');
});

test('Android: the screen is marked secure (no screenshots, blank recent-apps preview)', () => {
  assert.match(r('mobile/android/app/src/main/java/com/anonacondacodelab/renew/MainActivity.java'),
    /getWindow\(\)\.setFlags\(WindowManager\.LayoutParams\.FLAG_SECURE, WindowManager\.LayoutParams\.FLAG_SECURE\);/);
});

test('Android: Renew covers itself when it loses focus (live recent-apps previews), and uncovers on return', () => {
  const m = r('mobile/android/app/src/main/java/com/anonacondacodelab/renew/MainActivity.java');
  const f = m.slice(m.indexOf('public void onWindowFocusChanged'), m.indexOf('\n    }\n', m.indexOf('public void onWindowFocusChanged')));
  assert.match(f, /if \(!hasFocus\) \{[\s\S]*root\.addView\(cover/);
  assert.match(f, /else if \(cover != null && cover\.getParent\(\) != null\) \{\s*root\.removeView\(cover\);/);
});

test('workflows: every action is pinned to a full commit (a moved tag cannot change what runs)', () => {
  for (const f of readdirSync(new URL('../.github/workflows/', import.meta.url))) {
    const uses = [...r('.github/workflows/' + f).matchAll(/uses:\s*(\S+)/g)].map(m => m[1]);
    assert.ok(uses.length > 0, f);
    for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.-]+(\/[\w.-]+)*@[0-9a-f]{40}$/, `${f}: ${u}`);
  }
});

test('Android: no internet; only the reminders\' two permissions; nothing exported but the launcher and the restart receiver; no app backup', () => {
  const m = r('mobile/android/app/src/main/AndroidManifest.xml');
  assert.match(m, /android\.permission\.INTERNET" tools:node="remove"/);
  assert.match(m, /android\.permission\.ACCESS_NETWORK_STATE" tools:node="remove"/);
  // (0.2.0) the reminders: showing the notification, and setting the daily check again after a restart. Nothing else.
  assert.deepEqual([...m.matchAll(/<uses-permission android:name="([^"]+)"(?![^>]*tools:node="remove")/g)].map(x => x[1]),
    ['android.permission.POST_NOTIFICATIONS', 'android.permission.RECEIVE_BOOT_COMPLETED']);
  assert.ok(!/SCHEDULE_EXACT_ALARM|USE_EXACT_ALARM|WAKE_LOCK|FOREGROUND_SERVICE/.test(m), 'inexact alarms only');
  assert.ok(!/android\.permission\.CAMERA/.test(m), 'no camera permission: the camera app takes the photo');
  assert.match(m, /<intent><action android:name="android\.media\.action\.IMAGE_CAPTURE" \/><\/intent>/, 'can find the camera app');
  assert.equal((m.match(/android:exported="true"/g) || []).length, 2, 'the launcher and the restart receiver');
  const boot = /<receiver android:name="\.RenewBootReceiver" android:exported="true">([\s\S]*?)<\/receiver>/.exec(m);
  assert.ok(boot, 'the restart receiver');
  assert.deepEqual([...boot[1].matchAll(/<action android:name="([^"]+)"/g)].map(x => x[1]),
    ['android.intent.action.BOOT_COMPLETED', 'android.intent.action.MY_PACKAGE_REPLACED', 'android.intent.action.TIME_SET', 'android.intent.action.TIMEZONE_CHANGED'],
    'only broadcasts that only the system can send');
  assert.match(m, /<receiver android:name="\.RenewCheckReceiver" android:exported="false" \/>/);
  assert.match(m, /android:allowBackup="false"/);
  const paths = r('mobile/android/app/src/main/res/xml/file_paths.xml');
  assert.deepEqual([...paths.matchAll(/<(\w+-path) [^>]*path="([^"]*)"/g)].map(x => x[1] + ' ' + x[2]), ['cache-path share/', 'cache-path camera/']);
  const c = JSON.parse(r('mobile/capacitor.config.json'));
  assert.equal(c.appId, 'com.anonacondacodelab.renew');
  assert.equal(c.android.webContentsDebuggingEnabled, false);
  assert.equal(c.android.allowMixedContent, false);
  // (0.4.2, fingerprint review finding A) Capacitor never logs plugin calls and answers (the data key, a copied
  // passphrase), whatever the build type; nothing overrides it for Android
  assert.equal(c.loggingBehavior, 'none');
  assert.ok(!('loggingBehavior' in c.android), 'no Android override');
});

test('Android: writeChunk writes only to the place the save screen returned; shared files must come from other apps', () => {
  const j = r('mobile/android/app/src/main/java/com/anonacondacodelab/renew/RenewPlugin.java');
  const wc = j.slice(j.indexOf('public void writeChunk'), j.indexOf('\n    }\n', j.indexOf('public void writeChunk')));
  assert.match(wc, /saveTarget/, 'writeChunk checks the address against the one from the save screen');
  assert.match(j, /SCHEME_CONTENT\.equals\(u\.getScheme\(\)\)\s*&& !\(getContext\(\)\.getPackageName\(\) \+ "\.fileprovider"\)\.equals\(u\.getAuthority\(\)\)/);
  assert.match(j, /deleteTree\(cameraDir\(\)\);   \/\/ a photo taken for a card is not kept here/, 'camera photos are deleted once read');
  assert.match(j, /u\.startsWith\("https:\/\/"\) \|\| u\.startsWith\("mailto:"\)/, 'links: https and mailto only');
  assert.match(j, /@CapacitorPlugin\(name = "Renew", permissions = \{\s*@Permission\(strings = \{ Manifest\.permission\.POST_NOTIFICATIONS \}, alias = "notifications"\)\s*\}\)/);
  assert.match(r('src/native.js'), /nativeCall\('Renew', 'takePhoto'\)/);
  assert.ok(!/flatbed/i.test(j.replace(/Adapted from Flatbed's FlatbedPlugin\.java/, '')), 'no Flatbed names left');
});

test('versions agree: package.json, mobile/package.json, build.gradle, CHANGELOG', () => {
  const v = JSON.parse(r('package.json')).version;
  assert.equal(JSON.parse(r('mobile/package.json')).version, v);
  const g = r('mobile/android/app/build.gradle');
  assert.match(g, new RegExp(`versionName "${v.replace(/\./g, '\\.')}"`));
  const [a, b, c] = v.split('.').map(Number);
  assert.match(g, new RegExp(`versionCode ${a * 10000 + b * 100 + c}\\b`));
  assert.match(g, /applicationId "com\.anonacondacodelab\.renew"/);
  assert.match(r('CHANGELOG.md'), new RegExp(`^## ${v.replace(/\./g, '\\.')}$`, 'm'));
  assert.match(r('mobile/android/gradle/wrapper/gradle-wrapper.properties'), /^distributionSha256Sum=ed1a8d686605fd7c23bdf62c7fc7add1c5b23b2bbc3721e661934ef4a4911d7c$/m);
  assert.equal(JSON.parse(r('mobile/package-lock.json')).name, 'renew-android');
});

test('debug test APK workflow (private phase): no secrets, read-only, never publishes', () => {
  const w = r('.github/workflows/android-debug.yml');
  assert.ok(!/secrets\.|environment:|contents: write|gh release/.test(w));
  assert.match(w, /persist-credentials: false/);
  assert.match(w, /npm ci --ignore-scripts/);
  assert.match(w, /android\.permission\.INTERNET/, 'checks the APK has no internet permission');
  assert.match(w, /android\.permission\.CAMERA/, 'and no camera permission');
  assert.match(w, /branches: \[test\]/);
  assert.ok(w.indexOf('wrapper-validation@') < w.indexOf('./gradlew'), 'the Gradle wrapper is validated first');
});

test('test builds: a separate app with the public test key; release builds never use it', () => {
  const g = r('mobile/android/app/build.gradle');
  const debug = /\n        debug \{([\s\S]*?)\n        \}/.exec(g)[1], release = /\n        release \{\n            if \(ks\) signingConfig([\s\S]*?)\n        \}/.exec(g)[0];
  assert.match(debug, /applicationIdSuffix '\.test'/); assert.match(debug, /signingConfig signingConfigs\.test/);
  assert.ok(!/signingConfigs\.test/.test(release), 'release is never signed with the test key');
  assert.match(g, /keyAlias 'renewtest'/);
  assert.match(r('mobile/android/app/src/debug/res/values/strings.xml'), /<string name="app_name">Renew \(test\)<\/string>/);
  assert.match(r('.github/workflows/android-debug.yml'), /com\.anonacondacodelab\.renew\.test/);
  assert.match(r('.gitignore'), /^\*\.keystore$[\s\S]*^!mobile\/android\/test\.keystore$/m, 'only the test key is an exception');
  assert.ok(existsSync(new URL('../mobile/android/test.keystore', import.meta.url)));
});

test('0.2.0: the reminder notification shows no names, and the daily check is inexact', () => {
  const R = r('mobile/android/app/src/main/java/com/anonacondacodelab/renew/RenewReminders.java');
  assert.match(R, /setContentTitle\(c\.getString\(R\.string\.app_name\) \+ ": " \+ n \+ \(n == 1 \? " reminder" : " reminders"\)\)/);
  assert.match(R, /setContentText\("Open Renew to see what's due\."\)/);
  assert.ok(!/setStyle|BigText|addLine|InboxStyle/.test(R), 'nothing more than the count');
  assert.match(R, /setAndAllowWhileIdle\(AlarmManager\.RTC_WAKEUP/);
  assert.match(R, /if \(!prefs\(c\)\.contains\("last"\)\) e\.putString\("last", yesterday\(\)\);/, 'a reminder on the day Renew is set up still comes (0.2.1)');
  assert.ok(!/setExact/.test(R), 'no exact alarm');
  const B = r('mobile/android/app/src/main/java/com/anonacondacodelab/renew/RenewBootReceiver.java');
  assert.match(B, /RenewReminders\.schedule\(context\)/); assert.ok(!/check\(/.test(B), 'a restart only sets the alarm');
});

test('0.3.1: a copied passphrase is marked sensitive and emptied after a minute', () => {
  const j = r('mobile/android/app/src/main/java/com/anonacondacodelab/renew/RenewPlugin.java');
  assert.match(j, /ClipDescription\.EXTRA_IS_SENSITIVE : "android\.content\.extra\.IS_SENSITIVE", true/);
  assert.match(j, /cm\.clearPrimaryClip\(\)/); assert.match(j, /clipMain\.postDelayed\(clipClear, 60_000L\);/);
  assert.match(j, /if \(clipClear != null\) clipMain\.removeCallbacks\(clipClear\);/, '(0.4.3, C1) copying again restarts the minute');
});

test('fingerprint unlock (0.4.0): the Keystore key as agreed with operations; nothing logged; exact APK permissions', () => {
  const dir = 'mobile/android/app/src/main/java/com/anonacondacodelab/renew/';
  const k = r(dir + 'RenewKeystore.java'), j = r(dir + 'RenewPlugin.java');
  // the key: AES-256-GCM in the Android Keystore, per use, thrown away when fingerprints change, unusable while locked
  assert.match(k, /KeyGenerator\.getInstance\(KeyProperties\.KEY_ALGORITHM_AES, "AndroidKeyStore"\)/);
  assert.match(k, /setBlockModes\(KeyProperties\.BLOCK_MODE_GCM\)/);
  assert.match(k, /setKeySize\(256\)/);
  assert.match(k, /setUserAuthenticationRequired\(true\)/);
  assert.match(k, /setInvalidatedByBiometricEnrollment\(true\)/);
  assert.match(k, /if \(Build\.VERSION\.SDK_INT >= 30\) b\.setUserAuthenticationParameters\(0, KeyProperties\.AUTH_BIOMETRIC_STRONG \| KeyProperties\.AUTH_DEVICE_CREDENTIAL\)/);
  assert.ok(!/setUserAuthenticationValidityDurationSeconds/.test(k), 'no key that stays usable for a while (Android 7-10)');
  assert.match(k, /setUnlockedDeviceRequired\(true\)/);
  assert.match(k, /setIsStrongBoxBacked\(true\)/);
  assert.match(k, /catch \(StrongBoxUnavailableException e\) \{ return make\(false\); \}/, 'falls back to the TEE');
  assert.match(k, /\? BiometricManager\.Authenticators\.BIOMETRIC_STRONG \| BiometricManager\.Authenticators\.DEVICE_CREDENTIAL\s*: BiometricManager\.Authenticators\.BIOMETRIC_STRONG;/, 'Android 7-10: strong fingerprint only');
  assert.ok(!/BIOMETRIC_WEAK/.test(k + j), 'never a weak biometric');
  // the prompt uses the key through a CryptoObject; Android 7-10 have the "Use passphrase instead" button
  assert.match(j, /bp\.authenticate\(info\.build\(\), new BiometricPrompt\.CryptoObject\(c\)\)/);
  assert.match(j, /if \(Build\.VERSION\.SDK_INT < 30\) info\.setNegativeButtonText\(negative\)/);
  assert.match(j, /"Use passphrase instead"/);
  assert.match(j, /case BiometricPrompt\.ERROR_NEGATIVE_BUTTON: answer\(call, "passphrase"\)/);
  // zeroing; turning off on failure and when Android threw the key away
  assert.equal((k.match(/Arrays\.fill\(raw, \(byte\) 0\)/g) || []).length, 2, 'the raw key is zeroed when wrapping and when unwrapping');
  assert.match(k, /catch \(KeyPermanentlyInvalidatedException e\) \{ throw new Invalidated\(\); \}/);
  assert.match(j, /catch \(RenewKeystore\.Invalidated e\) \{ RenewKeystore\.disable\(getContext\(\)\); answer\(call, "invalidated"\)/);
  assert.match(k, /static void disable\(Context ctx\) \{\s*prefs\(ctx\)\.edit\(\)\.remove\(WRAPPED\)\.remove\(IV\)\.commit\(\);\s*try \{ store\(\)\.deleteEntry\(ALIAS\); \}/);
  // nothing logged; Android's error text never reaches the page; no stack traces
  for (const f of [k, j]) {
    assert.ok(!/\bLog\.|printStackTrace|System\.(out|err)/.test(f), 'nothing logged');
    assert.ok(!/getMessage\(\)|e\.toString\(\)/.test(f.slice(f.indexOf('fingerprint / phone-PIN'))), 'no error text passed on');
  }
  assert.ok(!/call\.reject\([^)]*e\b/.test(j.slice(j.indexOf('fingerprint / phone-PIN'))));
  // the dependency and the permissions it brings; the APK checks list them exactly
  assert.match(r('mobile/android/app/build.gradle'), /implementation "androidx\.biometric:biometric:\$androidxBiometricVersion"/);
  assert.match(r('mobile/android/variables.gradle'), /androidxBiometricVersion = '1\.1\.0'/);
  for (const w of ['.github/workflows/android.yml', '.github/workflows/android-debug.yml'])
    assert.match(r(w), /PWANT="android\.permission\.POST_NOTIFICATIONS android\.permission\.RECEIVE_BOOT_COMPLETED android\.permission\.USE_BIOMETRIC android\.permission\.USE_FINGERPRINT "/, w);
  // the page's side
  const n = r('src/native.js');
  for (const m of ['unlockStatus', 'unlockEnable', 'unlockOpen', 'unlockDisable']) assert.match(n, new RegExp(`nativeCall\\('Renew', '${m}'`));
  assert.match(j, /fingerprint \/ phone-PIN unlock[\s\S]*public void unlockStatus[\s\S]*public void unlockDisable[\s\S]*public void unlockEnable[\s\S]*public void unlockOpen/);
});

test('fingerprint review finding B (0.4.2): locking closes and empties the question and passphrase boxes', () => {
  const a = r('src/app.js');
  const close = a.slice(a.indexOf('function closeSheets()'), a.indexOf('function lockApp()'));
  for (const x of [/\$\('askPassIn'\)\.value = ''/, /\$\('askPassShow'\)\.checked = false/, /\$\('askPassIn'\)\.type = 'password'/, /if \(passDone\) passDone\(null\)/, /if \(askDone\) askDone\(false\)/])
    assert.match(close, x);
  assert.match(a, /function lockApp\(\) \{\s*if \(!hasPass \|\| !store\) return;\s*cardReq\+\+;\s*closeSheets\(\);/);
  assert.match(a, /closeSheets\(\); store\.lock\(\); lockedAway = true;/, 'the background lock too');
});

test('0.4.3 (CodeRabbit L2): the exact permission check counts uses-permission-sdk-23 lines too', () => {
  for (const w of ['.github/workflows/android.yml', '.github/workflows/android-debug.yml'])
    assert.ok(r(w).includes(`GOT=$(sed -n "s/^uses-permission\\(-sdk-23\\)\\{0,1\\}: name='\\([^']*\\)'.*/\\2/p" perms.txt`), w);
});

test('0.4.3 (CodeRabbit S10, R2, R3): own folder per share; blocked reminders stay due; a silenced channel counts', () => {
  const dir = 'mobile/android/app/src/main/java/com/anonacondacodelab/renew/';
  const j = r(dir + 'RenewPlugin.java'), m = r(dir + 'RenewReminders.java');
  assert.match(j, /shareRun = java\.util\.UUID\.randomUUID\(\)\.toString\(\);/);
  for (const x of ['shareChunk', 'shareSend']) assert.ok(!new RegExp(`public void ${x}[\\s\\S]*?new File\\(shareDir\\(\\), String`).test(j.slice(j.indexOf('public void ' + x), j.indexOf('public void ' + x) + 1500)), x);
  assert.match(m, /if \(!due\.isEmpty\(\) && !notify\(c, due\.size\(\)\)\) return 0;\s*p\.edit\(\)\.putString\("last", today\)\.apply\(\);/);
  assert.match(m, /ch\.getImportance\(\) == NotificationManager\.IMPORTANCE_NONE\) return false;/);
});
