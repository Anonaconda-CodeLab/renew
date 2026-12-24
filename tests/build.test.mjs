// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// Checks the built page (run after `node build.mjs`): no network, everything inlined, settings filled in, licences.
// Adapted from Remark's and Flatbed's tests/build.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const dist = f => readFileSync(new URL('../dist/' + f, import.meta.url), 'utf8');
const file = f => readFileSync(new URL('../' + f, import.meta.url));
const pkg = JSON.parse(file('package.json'));
const html = dist('index.html');

const directives = csp => {
  const dirs = new Map();
  for (const part of csp.split(';').map(x => x.trim()).filter(Boolean)) {
    const [name, ...values] = part.split(/\s+/);
    assert.ok(!dirs.has(name), `${name} appears once`);
    dirs.set(name, values.join(' '));
  }
  return dirs;
};

test('page blocks all network access; workers only from the page itself, WebAssembly only for the text engine', () => {
  const dirs = directives(/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(html)[1]);
  // the blocking ones are exactly 'none' (nothing added after it)
  for (const d of ['default-src', 'connect-src', 'form-action', 'frame-src', 'media-src', 'object-src', 'base-uri']) assert.equal(dirs.get(d), "'none'", d);
  assert.equal(dirs.get('worker-src'), 'blob:');
  assert.equal(dirs.get('script-src'), "'unsafe-inline' 'wasm-unsafe-eval'", 'no eval, no script from anywhere');
  assert.equal(dirs.get('font-src'), 'data:');
  assert.ok(!/<script[^>]+src=/i.test(html), 'no external scripts');
  assert.ok(!/sourceMappingURL/.test(html), 'no source map reference');
  assert.ok(!/target="_blank"/.test(html), 'links open in the same tab');
});

test('headers: a second block on connections, no framing, *.pages.dev kept out of search engines', () => {
  const h = dist('_headers');
  const dirs = directives(/Content-Security-Policy: (.*)/.exec(h)[1]);
  assert.equal(dirs.get('connect-src'), "'none'"); assert.equal(dirs.get('frame-ancestors'), "'none'");
  assert.match(h, /Permissions-Policy: camera=\(self\), microphone=\(\), geolocation=\(\)/);
  assert.match(h, /https:\/\/:project\.pages\.dev\/\*\n  X-Robots-Tag: noindex/);
  for (const k of ['Referrer-Policy: no-referrer', 'X-Content-Type-Options: nosniff', 'Cross-Origin-Opener-Policy: same-origin', 'Strict-Transport-Security']) assert.ok(h.includes(k), k);
});

test('everything is inlined: typefaces (with Thai), shared code, the engine and English and Thai data', () => {
  for (const g of ['FlatbedScan', 'UnmarkedClean', 'FlatbedOcr', 'RenewDates', 'RenewCrypto', 'RenewCards', 'RenewStore', 'RenewPage', 'RenewReport', 'RenewExport', 'RenewIcs', 'RenewPass', 'RenewQuick', 'renewBack']) assert.ok(html.includes(g), g);
  for (const f of ['"Instrument Sans"', '"IBM Plex Sans Thai"', '"IBM Plex Mono"']) assert.match(html, new RegExp(`@font-face\\{font-family:${f}[^}]*src:url\\(data:font/woff2;base64,`), f);
  for (const id of ['srcWork', 'srcOcr', 'binWasm', 'binLang-eng', 'binLang-tha']) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(!html.includes('binLang-fra'), 'only English and Thai');
  assert.ok(html.includes(`Version ${pkg.version}`));
  assert.ok(!/\{\{[A-Z_]+\}\}/.test(html), 'unfilled placeholder');
});

test('licences: on the screen, in licences.txt and licences-android.txt; the Android part shown in the app only', () => {
  const txt = dist('licences.txt'), and = dist('licences-android.txt');
  for (const l of ['tesseract.js-core 6.1.2', 'Leptonica', 'tessdata_fast', 'Instrument Sans typeface', 'IBM Plex Mono typeface', 'IBM Plex Sans Thai typeface', 'Apache License', 'Copyright (C) 2001-2020 Leptonica', 'SIL OPEN FONT LICENSE'])
    assert.ok(txt.toUpperCase().includes(l.toUpperCase()), l);
  for (const l of ['Capacitor 8.5.3', 'Apache Cordova', 'AndroidX', 'biometric 1.1.0', 'Kotlin']) assert.ok(and.includes(l), l);
  assert.match(html, /<div id="licTop" class="lic-toc"/);
  assert.match(html, /<div class="native-only"><p>Added by the Android app:/);
  assert.match(html, /html:not\(\.native\) \.native-only\{display:none!important\}/, 'Android-only parts hidden on the web');
  assert.match(html, /html\.native \.web-only\{display:none!important\}/);
});

test('before the launch: no Android download page, no search-engine entries', () => {
  assert.ok(!existsSync(new URL('../dist/android.html', import.meta.url)));
  assert.ok(!existsSync(new URL('../dist/sitemap.xml', import.meta.url)));
  assert.equal(dist('robots.txt'), 'User-agent: *\nDisallow: /\n');
  assert.ok(!/android\.html/.test(html), 'no link to the Android page yet');
});

test('the studio basics: donation line, AI line, privacy line, nothing put into the page as HTML', () => {
  assert.ok(html.includes('No ads, no tracking. If you find this app useful, please consider'), 'donation line');
  assert.match(file('README.md').toString(), /The code is written with Claude \(every commit says so\); the owner\ndesigns and tests the app\./);
  assert.ok(html.includes('Nothing leaves this device.'));
  assert.ok(!/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(file('src/app.js').toString()), 'src/app.js');
});

test('every element the app looks up by id is on the page, once', () => {
  const app = readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const ids = new Set([...app.matchAll(/\$\('([A-Za-z][\w-]*)'\)/g)].map(m => m[1]));
  assert.ok(ids.size > 50);
  for (const id of ids) {
    if (id === 'donateCard' || id === 'btnDonate' || id === 'btnDonateLater') { assert.ok(html.includes(`id="${id}"`), id); continue; }
    assert.equal(html.split(`id="${id}"`).length - 1, 1, id);
  }
});

test('1.0.1 (operations): "Check for updates" opens Renew\'s page; no screenshot requests; no "for testing" label', () => {
  assert.ok(html.includes('<a class="btn" href="https://anonacondacodelab.com/renew/" rel="noopener noreferrer">Check for updates</a>'));
  assert.ok(!/renew\.anonacondacodelab\.com\/android/.test(html));
  assert.ok(!/screenshot of the app|for testing\)/i.test(html));
  assert.ok(!/screenshot of the app/i.test(readFileSync(new URL('../docs/MANUAL.md', import.meta.url), 'utf8')));
  assert.match(readFileSync(new URL('../.github/workflows/android.yml', import.meta.url), 'utf8'), /Install guide: https:\/\/anonacondacodelab\.com\/renew\//);
});
