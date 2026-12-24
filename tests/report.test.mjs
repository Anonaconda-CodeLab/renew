// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// "Reading details" (src/report.js): what the recognition read, with no names, numbers or dates left in it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
for (const f of ['dates.js', 'report.js']) vm.runInThisContext(readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'));
const R = globalThis.RenewReport;
const words = lines => ({ words: lines.flatMap((t, li) => t.split(' ').map((w, k) => ({ text: w, x: k * 100, y: li * 50, w: 90, h: 30, conf: 80, line: li }))) });

test('labels and month names stay; letters, Thai letters and digits are masked', () => {
  assert.equal(R.mask('Date of Expiry 15 APR 2031'), '[expiry] 99 APR 9999', '(1.0.1, B1) labels as fixed tags');
  assert.equal(R.mask('Name Somchai Jaidee 1234567890123'), 'Aaaa Aaaaaaa Aaaaaa 9999999999999');
  assert.equal(R.mask('วันสิ้นอายุ ๑๒ มีนาคม ๒๕๗๐'), 'กก[expiry] 99 มีนาคม 9999', 'the label as a tag');
  assert.equal(R.mask('ชื่อ สมชาย'), 'กก กกกก', 'Thai vowels and tone marks dropped, letters masked');
  assert.equal(R.mask('P<THAJAIDEE<<SOMCHAI<<<<<'), 'A<AAAAAAAAA<<AAAAAAA<<<<<');
  // (0.4.3, CodeRabbit S4) month names only as part of a date
  assert.equal(R.mask('Name April May'), 'Aaaa Aaaaa Aaa');
  assert.equal(R.mask('Valid until May 2031'), '[expiry] May 9999');
  // (1.0.1, CodeRabbit B1) no label word is copied, whatever the finder recognises
  assert.equal(R.mask('สมชาย เริ่ม ดี'), 'กกกก [issue] ก');
  assert.equal(R.mask('Valid from 1 Jan 2020'), 'Aaaaa [period] 9 Jan 9999');
});

test('the summary holds nothing personal and says what was read', () => {
  const secrets = ['Somchai', 'JAIDEE', 'AA1234567', '120380', '1980', '2570', '๒๕๗๐', '2027', '12 March'];
  const out = { words: words(['Name Somchai JAIDEE', 'Date of Birth 12 March 1980', 'Date of Expiry 12 March 2027', 'วันสิ้นอายุ ๑๒ มีนาคม ๒๕๗๐',
    'P<THAJAIDEE<<SOMCHAI<<<<<<<<<<<<<<<<<<<<<<<', 'AA12345670THA8003128M2703121<<<<<<<<<<<<<<00']).words };
  const vm2 = globalThis.RenewDates;
  const result = vm2.find(out, { today: '2026-12-21' });
  const s = R.make({ version: '0.1.1', photo: { w: 4000, h: 3000 }, found: true, page: { w: 3000, h: 2100 }, skew: 0.4,
    passes: [{ langs: ['eng'], out }], result, today: '2026-12-21' });
  for (const x of secrets) assert.ok(!s.includes(x), `"${x}" is not in the summary`);
  assert.match(s, /Photo 4000×3000; page edge found; page read at 3000×2100, straightened 0\.4°/);
  assert.match(s, /\[expiry\] 99 March 9999 {2}\[dates: future\]/);
  assert.match(s, /\[birth\] 99 March 9999 {2}\[dates: over 15 years ago\]/);
  // (0.4.3, CodeRabbit L3) the exact results for this input
  assert.match(s, /กก\[expiry\] 99 มีนาคม 9999 {2}\[dates: future\]/);
  assert.match(s, /\[machine-readable\? 44 chars, 14 <; checks: expiry only\]/);
  assert.match(s, /\[machine-readable\? 43 chars, 26 <; checks: none pass\]/);
  assert.match(s, /Result: expiry from mrz, future; 1 reading\(s\); doubts: mrz-check; passport; matches the printed date/);
});

test('1.0.1: the half-size second reading is named in the details', () => {
  const R = globalThis.RenewReport;
  const out = { words: [{ text: 'Name', x: 0, y: 0, w: 40, h: 20, conf: 80, line: 0 }] };
  const s = R.make({ version: 'x', passes: [{ langs: ['eng'], out }, { langs: ['eng'], out, half: true }], result: { expiry: null, candidates: [] }, today: '2026-12-24' });
  assert.match(s, /Pass eng: 1 lines/); assert.match(s, /Pass eng \(again, at half size\): 1 lines/);
});
