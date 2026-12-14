// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// Where every piece that wasn't written for Renew comes from (tests/origins.json, NOTICE.md): third-party files are
// byte for byte the releases named, the engine and language data unpack to the upstream files, the studio's shared code
// (Flatbed's page finding and text recognition, Unmarked's cleaner) is unchanged, and each adapted file says where it
// comes from. A change to shared code is made in that app first, then copied here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
const file = f => readFileSync(new URL('../' + f, import.meta.url));
const sha = b => createHash('sha256').update(b).digest('hex');
const O = JSON.parse(file('tests/origins.json'));
const NOTICE = file('NOTICE.md').toString('utf8');

test('third-party files match their releases (gzipped ones unpack to the released file)', () => {
  for (const [f, o] of Object.entries(O.files)) {
    assert.equal(sha(file(f)), o.sha256, f);
    if (o.unpacked_sha256) assert.equal(sha(gunzipSync(file(f))), o.unpacked_sha256, f + ' unpacked');
  }
});

test('licence texts are the ones shipped by the other apps, unchanged', () => {
  for (const [f, o] of Object.entries(O.licence_texts)) assert.equal(sha(file(f)), o.sha256, f);
});

test("shared code is unchanged: Unmarked's cleaner, Flatbed's page finding, page worker and text recognition", () => {
  for (const [f, o] of Object.entries(O.copies)) assert.equal(sha(file(f)), o.sha256, f);
});

test('every adapted file names the app it comes from', () => {
  for (const [f, from] of Object.entries(O.adapted)) {
    const app = from.split(/[ ']/)[0];   // "Flatbed", "Remark"
    assert.match(file(f).toString('utf8').slice(0, 1200), new RegExp(`(Adapted from|from) ${app}'s|${app}'s [\\w./-]+ \\(`), `${f} says it comes from ${app}`);
  }
});

test('NOTICE.md names every third-party and copied file, with the release checksums', () => {
  for (const [f, o] of Object.entries(O.files)) {
    assert.ok(NOTICE.includes(f), f);
    assert.ok(NOTICE.includes(o.unpacked_sha256 || o.sha256), f + ' checksum');
  }
  for (const f of Object.keys(O.copies)) assert.ok(NOTICE.includes(f), f);
  for (const f of Object.keys(O.licence_texts)) assert.ok(NOTICE.includes(f), f + ' is linked');
});

test('no vendored, font or language file is left without a licence entry', () => {
  const listed = new Set([...Object.keys(O.files), ...Object.keys(O.licence_texts)]);
  for (const dir of ['src/vendor', 'src/fonts', 'src/lang'])
    for (const f of readdirSync(new URL('../' + dir + '/', import.meta.url))) assert.ok(listed.has(`${dir}/${f}`), `${dir}/${f} has no entry in tests/origins.json`);
});

test('the Licences screen lists every component built in (build.mjs)', () => {
  const b = file('build.mjs').toString('utf8');
  for (const t of ['tesseract.js-core 6.1.2', 'Leptonica', 'tessdata_fast', 'Instrument Sans', 'IBM Plex Mono', 'IBM Plex Sans Thai', 'Capacitor 8.5.3', 'Apache Cordova', 'AndroidX', 'Kotlin'])
    assert.ok(b.includes(t), t);
});
