// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// Cards and their dates (src/cards.js): checking what is kept, reminder days, groups, renewing and repeats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
vm.runInThisContext(readFileSync(new URL('../src/cards.js', import.meta.url), 'utf8'));
const K = globalThis.RenewCards;
const card = i => K.make(Object.assign({ name: 'Test', kind: 'document' }, i), new Date('2026-12-21T12:00:00')).card;

test('making a card: unknown fields dropped, text trimmed and limited, dates checked', () => {
  const { card: c, problems } = K.make({ name: '  Passport\u0000 ', kind: 'document', type: 'passport', expires: '2031-04-15',
    issued: '2021-04-15', person: 'Me', note: 'x'.repeat(5000), evil: '<script>', number: ' AB12 ' });
  assert.deepEqual(problems, []);
  assert.equal(c.name, 'Passport'); assert.equal(c.number, 'AB12'); assert.equal(c.note.length, 2000);
  assert.ok(!('evil' in c)); assert.match(c.id, /^[0-9a-f]{24}$/); assert.equal(c.v, 1);
  assert.deepEqual(K.make({ kind: 'spaceship', type: 'passport', name: 'x' }).card.kind, 'other');
  assert.equal(K.make({ kind: 'insurance', type: 'passport', name: 'x' }).card.type, '', 'types are for documents');
});

test('making a card: what the screen should point out', () => {
  assert.deepEqual(K.make({ name: '' }).problems, ['name']);
  assert.deepEqual(K.make({ name: 'x', expires: '2031-02-30' }).problems, ['expires']);
  assert.deepEqual(K.make({ name: 'x', issued: '2031-04-15', expires: '2021-04-15' }).problems, ['expires-before-issued']);
  assert.deepEqual(K.make({ name: 'x', lifelong: true, expires: '2031-04-15' }).card.expires, null, 'lifelong cards have no expiry');
});

test('default reminders: 60, 30, 14, 7, 2 and 1 day; passports also 9 months', () => {
  assert.deepEqual(card({ expires: '2027-06-30' }).reminders.map(r => r.n), [60, 30, 14, 7, 2, 1]);
  const p = card({ type: 'passport', expires: '2031-04-15' });
  assert.deepEqual(K.reminderDays(p), ['2030-07-15', '2031-02-14', '2031-03-16', '2031-04-01', '2031-04-08', '2031-04-13', '2031-04-14']);
});

test('reminders can be changed per card; nonsense is dropped', () => {
  const c = card({ expires: '2027-01-31', reminders: [{ n: 3, unit: 'days' }, { n: 3, unit: 'days' }, { n: -1, unit: 'days' }, { n: 1, unit: 'weeks' }, { n: 2, unit: 'months' }] });
  assert.deepEqual(c.reminders, [{ n: 3, unit: 'days' }, { n: 2, unit: 'months' }]);
  assert.deepEqual(K.reminderDays(c), ['2026-11-30', '2027-01-28'], '31 Jan minus 2 months is 30 Nov');
  assert.deepEqual(card({ expires: '2027-01-31', reminders: [] }).reminders, [], 'no reminders at all is allowed');
});

test('month arithmetic keeps the month: the 31st becomes the last day of a shorter month', () => {
  assert.equal(K.addMonths('2027-03-31', -1), '2027-02-28');
  assert.equal(K.addMonths('2028-03-31', -1), '2028-02-29');
  assert.equal(K.addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(K.addMonths('2027-12-15', 1), '2028-01-15');
  assert.equal(K.addMonths('2031-04-15', -9), '2030-07-15');
  assert.equal(K.addDays('2027-03-01', -1), '2027-02-28');
});

test('the daily check: reminders since the last check, one per card, missed days made up', () => {
  const c = card({ expires: '2027-01-31' });   // reminders 2 Dec, 1 Jan, 17 Jan, 24 Jan, 29 Jan, 30 Jan
  assert.equal(K.remindersBetween(c, '2026-11-30', '2026-12-01'), null);
  assert.equal(K.remindersBetween(c, '2026-12-01', '2026-12-02'), '2026-12-02');
  assert.equal(K.remindersBetween(c, '2026-12-02', '2026-12-03'), null, 'not twice');
  assert.equal(K.remindersBetween(c, '2026-12-25', '2027-01-25'), '2027-01-24', 'phone off for a month: the latest one, once');
  assert.equal(K.remindersBetween(card({ lifelong: true }), '2000-01-01', '2100-01-01'), null);
});

test('groups and the timeline: overdue, due soon, later, no date, lifelong', () => {
  const day = '2026-12-21';
  const c = {
    over: card({ name: 'Old visa', expires: '2026-12-01' }), soon: card({ name: 'Insurance', expires: '2027-01-31' }),
    passport: card({ name: 'Passport', type: 'passport', expires: '2027-08-01' }), later: card({ name: 'Licence', expires: '2029-11-12' }),
    none: card({ name: 'Club' }), life: card({ name: 'ID', lifelong: true })
  };
  assert.equal(K.group(c.over, day), 'overdue'); assert.equal(K.group(c.soon, day), 'soon');
  assert.equal(K.group(c.passport, day), 'soon', 'a passport is due soon from its 9-month reminder');
  assert.equal(K.group(c.later, day), 'later'); assert.equal(K.group(c.none, day), 'nodate'); assert.equal(K.group(c.life, day), 'lifelong');
  assert.equal(K.group(card({ expires: day }), day), 'soon', 'expiring today is not yet overdue');
  assert.deepEqual(K.timeline(Object.values(c).reverse(), day).map(x => x.name), ['Old visa', 'Insurance', 'Passport', 'Licence', 'Club', 'ID']);
  assert.equal(K.daysLeft(c.soon, day), 41); assert.equal(K.daysLeft(c.over, day), -20); assert.equal(K.daysLeft(c.life, day), null);
  assert.equal(K.nextReminder(c.soon, day), '2027-01-01');
});

test('renewing: the new date must be later; the old one goes into the history', () => {
  const c = card({ expires: '2027-01-31', issued: '2026-02-01' });
  const r = K.renew(c, '2028-01-31', '2027-01-20');
  assert.equal(r.expires, '2028-01-31'); assert.deepEqual(r.history, [{ expires: '2027-01-31', renewed: '2027-01-20' }]);
  assert.equal(r.issued, '2027-01-20');
  assert.equal(c.expires, '2027-01-31', 'the original card is left as it was');
  assert.throws(() => K.renew(c, '2026-01-31', '2027-01-20'), RangeError);
  assert.throws(() => K.renew(c, 'soon', '2027-01-20'), RangeError);
});

test('repeating cards: the next date by the rule, past dates skipped', () => {
  const tax = card({ kind: 'vehicle', expires: '2027-03-31', repeat: { every: 1, unit: 'years' } });
  assert.equal(K.nextByRepeat(tax, '2027-03-01'), '2028-03-31');
  assert.equal(K.nextByRepeat(tax, '2029-06-01'), '2030-03-31', 'renewed late: the first date after today');
  const sub = card({ kind: 'renewal', expires: '2027-01-31', repeat: { every: 1, unit: 'months' } });
  assert.equal(K.nextByRepeat(sub, '2027-01-15'), '2027-02-28');
  assert.equal(card({ repeat: { every: 0, unit: 'years' } }).repeat, null);
  assert.equal(K.nextByRepeat(card({ expires: '2027-01-31' }), '2027-01-01'), null);
});

test('search: name, person, kind and type, any case', () => {
  const c = card({ name: 'Car tax', person: 'Somchai', kind: 'vehicle' });
  for (const q of ['car', 'SOMCHAI', 'vehicle', '', '  ']) assert.equal(K.matches(c, q), true, q);
  assert.equal(K.matches(c, 'passport'), false);
});

test('today is the phone\'s own date, not UTC (a reminder must not move a day near midnight)', () => {
  const late = new Date(2026, 11, 21, 23, 30);   // 23:30 local time on 21 Dec
  assert.equal(K.today(late), '2026-12-21');
});

test('0.1.3: a 90-day report repeats every 90 days, with reminders from 15 days before', () => {
  const C = globalThis.RenewCards;
  const { card, problems } = C.make({ kind: 'document', type: 'report90', name: '90-day report', expires: '2027-01-10',
    repeat: { every: 90, unit: 'days' }, reminders: C.defaultReminders('report90') }, new Date('2026-12-22T00:00:00Z'));
  assert.deepEqual(problems, []); assert.equal(card.type, 'report90'); assert.deepEqual(card.repeat, { every: 90, unit: 'days' });
  assert.deepEqual(card.reminders.map(r => r.n), [15, 7, 2, 1]);
  assert.equal(C.nextByRepeat(card, '2026-12-22'), '2027-04-10');
  assert.equal(C.nextByRepeat(card, '2027-05-01'), '2027-07-09', 'past due dates skipped');
  assert.equal(C.make({ name: 'x', repeat: { every: 400, unit: 'days' } }, new Date()).card.repeat, null);
});

test('0.2.0: the daily check\'s schedule: reminder days with card numbers only, no names', () => {
  const C = globalThis.RenewCards, T = '2026-12-22';
  const mk = x => C.make(x, new Date('2026-12-01T00:00:00Z')).card;
  const cards = [
    mk({ name: 'Passport', kind: 'document', type: 'passport', expires: '2027-02-10', reminders: [{ n: 60, unit: 'days' }, { n: 30, unit: 'days' }, { n: 1, unit: 'days' }] }),
    mk({ name: 'Gym', kind: 'renewal', expires: '2027-01-11', reminders: [{ n: 20, unit: 'days' }, { n: 1, unit: 'days' }] }),
    mk({ name: 'Senior card', kind: 'other', lifelong: true }),
    mk({ name: 'No date', kind: 'other' })
  ];
  const s = C.schedule(cards, T);
  // (0.3.0: the days after each expiry date are in it too; up to the passport's expiry here)
  assert.deepEqual(s.filter(x => x.d <= '2027-02-10').map(x => ({ d: x.d, c: x.c.filter(i => x.d <= cards[i].expires) })).filter(x => x.c.length), [
    { d: '2026-12-12', c: [0] }, { d: '2026-12-22', c: [1] }, { d: '2027-01-10', c: [1] }, { d: '2027-01-11', c: [0, 1] },
    { d: '2027-02-09', c: [0] }, { d: '2027-02-10', c: [0] }]);
  assert.ok(!JSON.stringify(s).includes('Passport') && !JSON.stringify(s).includes('Gym'));
  // the check on the 22nd, last run on the 21st: one card; phone off from the 9th to the 22nd: two cards, one notice each
  assert.equal(C.dueBetween(s, '2026-12-21', T), 1);
  assert.equal(C.dueBetween(s, '2026-12-09', T), 2);
  assert.equal(C.dueBetween(s, '2027-01-09', '2027-01-11'), 2, 'two reminder days for one card: one notice');
  assert.equal(C.dueBetween(s, T, T), 0, 'nothing twice');
  // (0.4.3, CodeRabbit R1) far-off reminders are all handed over: a passport expiring in April 2031, saved now, gets
  // its 9-months-before reminder (15 July 2030) and the rest; older than 60 days is left out, and overdue reminders stop
  // two years after the expiry
  const far = C.schedule([mk({ name: 'Passport', kind: 'document', type: 'passport', expires: '2031-04-15' })], T).map(x => x.d);
  assert.equal(far[0], '2030-07-15');
  assert.ok(far.includes('2031-04-14') && far.includes('2031-04-15') && far.includes('2031-04-16'));
  assert.equal(far[far.length - 1] <= '2033-04-15' && far[far.length - 1] > '2033-04-01', true, 'weekly until two years after');
  assert.deepEqual(C.schedule([mk({ name: 'x', expires: '2024-06-01', reminders: [{ n: 1, unit: 'days' }] })], T), [], 'over two years overdue: nothing');
});

test('0.4.3 (CodeRabbit D7): a repeat never suggests a past date, however old the expiry', () => {
  const C = globalThis.RenewCards;
  const card = { expires: '2000-01-01', repeat: { every: 1, unit: 'days' } };
  assert.equal(C.nextByRepeat(card, '2026-12-23'), '2026-12-24');
  assert.equal(C.nextByRepeat({ expires: '2000-01-31', repeat: { every: 1, unit: 'months' } }, '2026-12-23'), '2026-12-31');
  assert.equal(C.nextByRepeat({ expires: '2000-02-29', repeat: { every: 1, unit: 'years' } }, '2026-12-23'), '2027-02-28');
});

test('0.3.0: an expired card keeps reminding (1, 3, 7 days after, then weekly) until renewed or "Not renewing"', () => {
  const C = globalThis.RenewCards, T = '2026-12-23';
  const mk = x => C.make(x, new Date('2026-12-01T00:00:00Z')).card;
  const visa = mk({ name: 'Visa', kind: 'document', type: 'visa', expires: '2026-12-20', reminders: [{ n: 1, unit: 'days' }] });
  const days = C.schedule([visa], T).map(x => x.d);
  assert.deepEqual(days.slice(0, 7), ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-23', '2026-12-27', '2027-01-03', '2027-01-10']);
  assert.equal(C.dueBetween(C.schedule([visa], T), '2026-12-22', T), 1, 'today, 3 days after');
  // "Not renewing": no reminders, its own group at the end, kept through make
  const gone = mk(Object.assign({}, visa, { done: true }));
  assert.equal(gone.done, true); assert.deepEqual(C.schedule([gone], T), []); assert.equal(C.group(gone, T), 'done');
  assert.equal(C.timeline([gone, visa], T)[0], visa);
  // renewing it again clears "Not renewing"
  assert.equal(C.renew(gone, '2027-12-20', T).done, false);
  assert.equal(mk({ name: 'x', lifelong: true, done: true }).done, false, 'a lifelong card is never "not renewing"');
});

test('1.0.1: time left in calendar years, months and days', () => {
  const C = globalThis.RenewCards;
  assert.deepEqual(C.span('2026-12-24', '2027-04-21'), { years: 0, months: 3, days: 28 });
  assert.deepEqual(C.span('2026-12-24', '2027-04-24'), { years: 0, months: 4, days: 0 });
  assert.deepEqual(C.span('2026-01-31', '2026-03-01'), { years: 0, months: 1, days: 1 }, '31 Jan + 1 month = 28 Feb');
  assert.deepEqual(C.span('2026-12-24', '2031-04-15'), { years: 4, months: 3, days: 22 });
  assert.equal(C.span('2026-12-24', '2026-12-01'), null);
});
