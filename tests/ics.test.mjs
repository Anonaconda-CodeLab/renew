// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// "Add to calendar" (src/ics.js): an RFC 5545 calendar with the names and dates only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
for (const f of ['cards.js', 'ics.js']) vm.runInThisContext(readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'));
const K = globalThis.RenewCards, I = globalThis.RenewIcs;
const NOW = new Date('2026-12-22T09:30:00Z');
const mk = x => { const r = K.make(x, NOW); assert.deepEqual(r.problems, []); return r.card; };

test('one all-day event a card, alarms at 9:00 on its reminder days, no numbers or notes', () => {
  const p = mk({ kind: 'document', type: 'passport', name: 'Passport, mine', expires: '2031-04-15', number: 'X0000000', note: 'in the safe',
    reminders: [{ n: 30, unit: 'days' }, { n: 1, unit: 'days' }] });
  const s = I.calendar([p, mk({ name: 'Senior card', lifelong: true }), mk({ name: 'No date' })], NOW);
  const L = s.split('\r\n');
  assert.equal(L[0], 'BEGIN:VCALENDAR'); assert.equal(L.at(-2), 'END:VCALENDAR'); assert.equal(L.at(-1), '');
  assert.equal(L.filter(l => l === 'BEGIN:VEVENT').length, 1, 'only cards with an expiry date');
  for (const want of [`UID:${p.id}@renew.anonacondacodelab.com`, 'DTSTART;VALUE=DATE:20310415', 'DTEND;VALUE=DATE:20310416',
    'SUMMARY:Passport\\, mine expires', 'TRIGGER;RELATED=START:-P29DT15H', 'TRIGGER;RELATED=START:-P0DT15H', 'DTSTAMP:20261222T093000Z'])
    assert.ok(L.includes(want), want);
  for (const secret of ['X0000000', 'safe']) assert.ok(!s.includes(secret), secret);
  assert.ok(L.every(l => new TextEncoder().encode(l).length <= 75), 'no line over 75 bytes');
  assert.equal(I.calendar([mk({ name: 'Senior card', lifelong: true })], NOW), null);
});

test('a 90-day report "is due"; long Thai names are folded without splitting a character; file names', () => {
  const r = mk({ kind: 'document', type: 'report90', name: '90-day report', expires: '2027-01-10', reminders: [{ n: 15, unit: 'days' }] });
  assert.ok(I.calendar([r], NOW).includes('SUMMARY:90-day report is due'));
  const long = mk({ name: 'ใบอนุญาตขับรถจักรยานยนต์ส่วนบุคคลชนิดตลอดชีพของสมชาย', expires: '2028-03-12', reminders: [] });
  const s = I.calendar([long], NOW);
  const unfolded = s.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('SUMMARY:ใบอนุญาตขับรถจักรยานยนต์ส่วนบุคคลชนิดตลอดชีพของสมชาย expires'));
  assert.ok(s.split('\r\n').every(l => new TextEncoder().encode(l).length <= 75));
  assert.equal(I.fileName([mk({ name: 'Car insurance', expires: '2027-03-31' })], '2026-12-22'), 'renew-car-insurance.ics');
  assert.equal(I.fileName([long, r], '2026-12-22'), 'renew-dates-2026-12-22.ics');
  assert.equal(I.fileName([long], '2026-12-22'), 'renew-card.ics');
});
