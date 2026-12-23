// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// The CSV export (src/export.js): dates only, never numbers, notes or photos; safe in spreadsheets.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
for (const f of ['cards.js', 'export.js']) vm.runInThisContext(readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'));
const K = globalThis.RenewCards, E = globalThis.RenewExport;
const TODAY = '2026-12-22';
const card = x => { const r = K.make(x, new Date('2026-12-01T00:00:00Z')); assert.deepEqual(r.problems, []); return r.card; };

test('one row per card, in timeline order, with dates and no numbers, notes or photos', () => {
  const cards = [
    card({ kind: 'document', type: 'passport', name: 'Passport', person: 'Me', issued: '2021-04-15', expires: '2031-04-15', number: 'AA1234567', note: 'in the safe', reminders: K.defaultReminders('passport') }),
    card({ kind: 'renewal', name: 'Gym, yearly', expires: '2027-01-10', repeat: { every: 1, unit: 'years' }, reminders: [{ n: 7, unit: 'days' }] }),
    card({ kind: 'document', type: 'licence', name: 'ใบขับขี่', person: 'สมชาย', expires: '2026-11-01', reminders: [] }),
    card({ kind: 'other', name: 'Senior card', lifelong: true })
  ];
  const s = E.csv(cards, TODAY);
  assert.ok(s.startsWith('\uFEFFname,whose,kind,document,issued,expires,never_expires,days_left,status,repeats,reminders_before\r\n'));
  const rows = s.slice(1).trim().split('\r\n');
  assert.equal(rows.length, 5);
  assert.equal(rows[1], 'ใบขับขี่,สมชาย,Document,Driving licence,,2026-11-01,,-51,Expired,,');
  assert.equal(rows[2], '"Gym, yearly",,Renewal,,,2027-01-10,,19,Due soon,every 1 year,7 days');
  assert.equal(rows[3], 'Passport,Me,Document,Passport,2021-04-15,2031-04-15,,1575,Later,,9 months; 60 days; 30 days; 14 days; 7 days; 2 days; 1 day');
  assert.equal(rows[4], 'Senior card,,Other,,,,yes,,Never expires,,');
  for (const secret of ['AA1234567', 'in the safe']) assert.ok(!s.includes(secret), `"${secret}" is not exported`);
});

test('text a spreadsheet would run as a formula is made harmless; quotes and line breaks are quoted', () => {
  assert.equal(E.q('=HYPERLINK("http://x")'), '"\'=HYPERLINK(""http://x"")"');
  assert.equal(E.q('+1 day'), "'+1 day"); assert.equal(E.q('@cmd'), "'@cmd"); assert.equal(E.q('-x'), "'-x");
  assert.equal(E.q('-51'), '-51', 'plain numbers stay numbers');
  assert.equal(E.q('a\nb'), '"a\nb"');
  assert.equal(E.fileName(TODAY), 'renew-dates-2026-12-22.csv');
});

test('0.4.3 (CodeRabbit T5): a "Not renewing" card says so in the CSV', () => {
  const E = globalThis.RenewExport, K = globalThis.RenewCards;
  const c = K.make({ name: 'Old visa', kind: 'document', type: 'visa', expires: '2027-01-10', done: true }, new Date('2026-12-01T00:00:00Z')).card;
  const row = E.csv([c], '2026-12-23').split(/\r?\n/)[1];
  assert.match(row, /,Not renewing,/);
});
