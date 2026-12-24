// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// The date finder (src/dates.js). Machine-readable lines use ICAO Doc 9303's published specimens ("Anna Maria
// Eriksson" of Utopia, UTO): their check digits are known answers. Everything else is made-up text, never a real
// document.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
vm.runInThisContext(readFileSync(new URL('../src/dates.js', import.meta.url), 'utf8'));
const D = globalThis.RenewDates;
const TODAY = '2026-12-21';
const find = (x, o) => D.find(x, Object.assign({ today: TODAY }, o));
const exp = (x, o) => { const e = find(x, o).expiry; return e && e.date; };

// ICAO Doc 9303 specimens
const TD3 = ['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L898902C36UTO7408122F1204159ZE184226B<<<<<10'];
const TD2 = ['I<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<', 'D231458907UTO7408122F1204159<<<<<<<6'];
const TD1 = ['I<UTOD231458907<<<<<<<<<<<<<<<', '7408122F1204159UTO<<<<<<<<<<<6', 'ERIKSSON<<ANNA<MARIA<<<<<<<<<<'];
const MRVA = ['V<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', 'L8988901C4XXX4009078F96121096ZE184226B<<<<<<'];
const MRVB = ['V<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<', 'L8988901C4XXX4009078F9612109<<<<<<<<'];

test('check digits (7-3-1) match ICAO\'s specimens', () => {
  assert.equal(D.checkDigit('L898902C3'), 6);
  assert.equal(D.checkDigit('740812'), 2);
  assert.equal(D.checkDigit('120415'), 9);
  assert.equal(D.checkDigit('ZE184226B<<<<<'), 1);
  assert.equal(D.checkDigit('L898902C36' + '7408122' + '1204159ZE184226B<<<<<1'), 0, 'TD3 composite');
  assert.equal(D.checkDigit('D23145890'), 7);
  assert.equal(D.checkDigit('400907'), 8);
  assert.equal(D.checkDigit('961210'), 9);
});

test('machine-readable lines: every ICAO layout gives the expiry and the kind of document', () => {
  for (const [lines, date, kind] of [[TD3, '2012-04-15', 'passport'], [TD2, '2012-04-15', 'id'], [TD1, '2012-04-15', 'id'],
    [MRVA, '1996-12-10', 'visa'], [MRVB, '1996-12-10', 'visa']]) {
    const e = find(lines.join('\n')).expiry;
    assert.equal(e.date, date, lines[0]); assert.equal(e.kind, kind, lines[0]); assert.equal(e.source, 'mrz');
    assert.equal(e.ambiguous, false);
  }
});

test('machine-readable lines: nothing personal comes out (no name, number or birth date)', () => {
  const r = JSON.stringify(find(TD3.join('\n')));
  for (const s of ['ERIKSSON', 'ANNA', 'L898902C3', '740812', '1974', 'ZE184226B']) assert.ok(!r.includes(s), s);
});

test('machine-readable lines: recognition slips are repaired only where the check digits then agree', () => {
  const future = ['P<UTOSPECIMEN<<TEST<<<<<<<<<<<<<<<<<<<<<<<<<', 'X0000000<1UTO8001014F3104150<<<<<<<<<<<<<<02'];
  assert.equal(D.checkDigit('X0000000<'), 1); assert.equal(D.checkDigit('800101'), 4); assert.equal(D.checkDigit('310415'), 0);
  assert.equal(exp(future.join('\n')), '2031-04-15');
  // O for 0, S for 5, « for <, K for the < in the sex field, spaces and lowercase from the engine
  assert.equal(exp(['P«UTOSPECIMEN««TEST', 'X0000000<1UTO8OO1014F31O4l50«« «««««'].join('\n')), '2031-04-15');
  assert.equal(exp('x0000000<1uto 800101 4 k 310415 0 <<<<<<<<'), '2031-04-15');
  // a digit misread as another digit breaks a check digit: no date at all rather than a wrong one
  assert.equal(exp(['P<UTOSPECIMEN<<TEST<<<<<', 'X0000000<1UTO8001014F3104160<<<<<<<<<<<<<<02'].join('\n')), null);
  assert.equal(exp('X0000000<1UTO8001014F3194150<<<<<<<<<<<<<<02'), null, '9 for 0 in the month');
  // ordinary text with a long number doesn't count as a machine-readable line
  assert.equal(exp('Invoice 8001014031041570000 total 120,00'), null);
});

test('machine-readable lines win over a printed date elsewhere on the page', () => {
  assert.equal(exp(['Date of expiry 01 JAN 2040', ...TD3].join('\n')), '2012-04-15');
});

test('labelled dates in English, the passport French, and Thai; same line or the line below', () => {
  assert.equal(exp('Date of expiry: 15/04/2031'), '2031-04-15');
  assert.equal(exp('EXPIRES 2031-04-15'), '2031-04-15');
  assert.equal(exp('Valid until 15 April 2031'), '2031-04-15');
  assert.equal(exp('Expiry date April 15, 2031'), '2031-04-15');
  assert.equal(exp('Date of expiry / Date d\'expiration\n15 APR /AVR 2031'), '2031-04-15');
  assert.equal(exp('Date d\'expiration 15 AOÛT 2031'.replace('Û', 'U')), '2031-08-15');
  assert.equal(exp('Valid from / Du        Until / Jusqu\'au\n01 JUL /JUIL 2026        30 JUN /JUIN 2027'), '2027-06-30', 'a visa\'s "Until" column');
  assert.equal(exp('วันหมดอายุ 15 เมษายน 2574'), '2031-04-15');
  assert.equal(exp('ใช้ได้ถึง 15 เม.ย. 2574'), '2031-04-15');
  assert.equal(exp('ใช้ได้ถึง 15 เมย 2574'), '2031-04-15', 'Thai month without its dots, as the engine may give it');
  assert.equal(exp('วันสิ้นอายุ ๑๕ เม.ย. ๒๕๗๔'), '2031-04-15', 'Thai digits');
  assert.equal(exp('หมดอายุ 15/04/2574'), '2031-04-15', 'Buddhist-era year in numbers');
  assert.equal(exp('หมดอายุ 6 ส.ค. 70'), '2027-08-06', 'two-digit Buddhist-era year with a Thai month');
});

test('passport layout: issue and expiry side by side, their dates on the line below, paired in order', () => {
  const page = 'Date of issue / Date de délivrance        Date of expiry / Date d\'expiration\n15 APR /AVR 2021        15 APR /AVR 2031';
  assert.equal(exp(page), '2031-04-15');
  assert.equal(exp('Date of expiry      Date of issue\n15 APR 2031      15 APR 2021'), '2031-04-15');
});

test('a Thai ID card (made-up): the Thai and English expiry are the same date; birth and issue dates are ignored', () => {
  const card = ['เกิดวันที่ 12 ส.ค. 2517', 'Date of Birth 12 Aug. 1974', 'วันออกบัตร 6 ส.ค. 2561', 'Date of Issue 6 Aug. 2018',
    'วันบัตรหมดอายุ 6 ส.ค. 2570', 'Date of Expiry 6 Aug. 2027'].join('\n');
  const r = find(card);
  assert.equal(r.expiry.date, '2027-08-06');
  assert.equal(r.expiry.ambiguous, false);
  assert.equal(r.lifelong, false);
});

test('lifelong cards: no expiry, said so', () => {
  const r = find('วันบัตรหมดอายุ ตลอดชีพ\nDate of Expiry LIFELONG');
  assert.equal(r.expiry, null); assert.equal(r.lifelong, true);
});

test('day or month first: an ambiguous date carries both readings, the phone\'s order first', () => {
  const r = find('Expiry 03/04/2027').expiry;
  assert.equal(r.ambiguous, true); assert.deepEqual(r.options, ['2027-04-03', '2027-03-04']);
  assert.deepEqual(find('Expiry 03/04/2027', { order: 'mdy' }).expiry.options, ['2027-03-04', '2027-04-03']);
  assert.equal(find('Expiry 13/04/2027').expiry.ambiguous, false, 'day 13 can only be a day');
  assert.equal(find('Expiry 04/13/2027').expiry.date, '2027-04-13');
  assert.equal(find('Expiry 05/05/2027').expiry.ambiguous, false, 'both readings are the same day');
});

test('periods: the later date of "from … to …" is when it ends', () => {
  assert.equal(exp('Period of insurance: 01/04/2026 to 31/03/2027'), '2027-03-31');
  assert.equal(exp('ระยะเวลาเอาประกันภัย 1 เม.ย. 2569 ถึง 31 มี.ค. 2570'), '2027-03-31');
  assert.equal(exp('Cover 01.04.2026 – 31.03.2027'), '2027-03-31');
});

test('card dates: "Valid thru 03/28" is the last day of the month, but only next to an expiry label', () => {
  const e = find('VALID THRU 03/28').expiry;
  assert.equal(e.date, '2028-03-31'); assert.equal(e.monthOnly, true);
  assert.equal(exp('EXP 02/2028'), '2028-02-29', 'leap year');
  assert.equal(exp('Room 03/28'), null);
});

test('no label, no suggestion: unlabelled and birth dates are only listed, never chosen', () => {
  const r = find('Born 12/08/1974\nPrinted 01/12/2026');
  assert.equal(r.expiry, null);
  assert.deepEqual(r.candidates.map(c => c.date), ['2026-12-01'], 'birth dates are left out entirely');
  assert.equal(exp('Date of Birth 12/08/1974'), null);
  assert.equal(exp(''), null);
});

test('cross-checks: a misread year beside its Buddhist-era twin, or before the issue date, is marked uncertain', () => {
  // as the engine read a photographed specimen card (21 Dec 2026): the Thai month garbled, "2029" read as "2009"
  const page = 'วันออกบัตร / Date of Issue\n30 ถย .2564 30 Sep. 2021\nวัแบัตรหมดอายุ # ไ 8 ๒ Of Expiry\n30 กข .2572 30 Sep 2009';
  const e = find(page).expiry;
  assert.equal(e.ambiguous, true);
  assert.deepEqual(e.options, ['2029-09-30', '2009-09-30'], 'the reading that passes both checks first');
  assert.deepEqual(e.doubts, ['year', 'before-issue']);
  // agreeing twins raise no doubt
  const ok = find('วันบัตรหมดอายุ / Date of Expiry 30 ก.ย. 2572 30 Sep. 2029').expiry;
  assert.equal(ok.ambiguous, false); assert.equal(ok.doubts, undefined);
  // an expiry before the issue date, with nothing else to offer, is still flagged
  const before = find('Date of issue 01/02/2025\nDate of expiry 01/02/2015').expiry;
  // (0.1.3: plus the year one digit away that fits, 2035, offered first)
  assert.deepEqual(before.doubts, ['before-issue', 'digit']); assert.deepEqual(before.options, ['2035-02-01', '2035-01-02', '2015-02-01', '2015-01-02'], 'both day/month readings');
});

test('Thai and English twins under one label: a garbled Thai month is not a date; twins that disagree raise a doubt', () => {
  // as read from a photographed specimen card (21 Dec 2026): "ก.ย." came out as "9.8."
  const card = 'วันออกบัตร / Date of Issue\n30 ถย .2564 30 Sep. 2021\nวันบัตรหมดอายุ / Date of Expiry\n30 9.8. 2572 30 Sep 2029';
  const e = find(card).expiry;
  assert.equal(e.date, '2029-09-30'); assert.equal(e.ambiguous, false);
  // twins that really disagree: the written-out month first, the other offered, and the app asks
  const d = find('Date of Expiry\n30/09/2029 30 Sep. 2028').expiry;
  assert.deepEqual(d.options, ['2028-09-30', '2029-09-30']); assert.deepEqual(d.doubts, ['twins-differ']);
});

test('a line of photo noise between the label and its date is passed over (one line at most)', () => {
  assert.equal(exp('Date of Expiry\neee ie\n30 Sep. 2029'), '2029-09-30');
  assert.equal(exp('Date of Expiry\neee ie\nae a\n30 Sep. 2029'), null, 'two noise lines: too far to be sure');
});

test('one-letter slips in labels: "VALID THRY" (read from a photographed card)', () => {
  assert.equal(exp('VALID THRY 08/29'), '2029-08-31');
});

test('impossible dates are not dates (31 April, 29 February outside a leap year)', () => {
  assert.equal(exp('Expiry 31/04/2031'), null);
  assert.equal(exp('Expiry 29/02/2031'), null);
  assert.equal(exp('Expiry 29/02/2028'), '2028-02-29');
});

test('several expiry labels: the one on the same line wins, then the latest', () => {
  assert.equal(exp('Renewal due 01/02/2027\nDate of expiry 15/04/2031'), '2031-04-15');
});

test('with word boxes from the text recognition, the result points to the date on the photo', () => {
  const words = [
    { text: 'Date', x: 10, y: 10, w: 40, h: 12, line: 'a' }, { text: 'of', x: 55, y: 10, w: 15, h: 12, line: 'a' },
    { text: 'expiry', x: 75, y: 10, w: 50, h: 12, line: 'a' },
    { text: '15', x: 10, y: 30, w: 20, h: 14, line: 'b' }, { text: 'APR', x: 35, y: 30, w: 30, h: 14, line: 'b' },
    { text: '2031', x: 70, y: 31, w: 40, h: 14, line: 'b' }, { text: 'Seoul', x: 200, y: 30, w: 50, h: 14, line: 'b' }
  ];
  const e = find({ text: '', words }).expiry;
  assert.equal(e.date, '2031-04-15');
  assert.deepEqual(e.box, { x: 10, y: 30, w: 100, h: 15 });
});

test('hostile input: long or odd text finishes quickly and never throws', () => {
  const t0 = Date.now();
  for (const s of ['<'.repeat(20000), '1/'.repeat(20000), 'Expiry '.repeat(5000), '\u0E00'.repeat(20000), 'a\n'.repeat(5000), '9'.repeat(50000)])
    assert.doesNotThrow(() => find(s));
  assert.ok(Date.now() - t0 < 3000, 'took ' + (Date.now() - t0) + ' ms');
  assert.doesNotThrow(() => find({ words: [{ text: null, x: 'a', line: 1 }] }));
  assert.doesNotThrow(() => find(null));
  assert.doesNotThrow(() => find({ words: 'x' }));
  assert.doesNotThrow(() => find([null, 5, { text: 'Expiry 15/04/2031' }]));
});

test('0.1.1: a birth date whose label was misread is never suggested; a date already passed is asked about', () => {
  // as on the owner's Thai driving licence (21 Dec 2026): the expiry line unreadable, the birth date's label garbled,
  // so the birth date sat under the "Date of Expiry" label. Made-up dates.
  const lic = 'วันอนุญาต / Date of Issue      วันสิ้นอายุ / Date of Expiry\n%%% ### ~~~\n12 มีนาคม 2523\n12 March 1980';
  const r = find(lic);
  assert.equal(r.expiry, null, 'no suggestion');
  assert.ok(r.candidates.some(c => c.date === '1980-03-12'), 'still listed among the dates on the page');
  // a recent past date is offered, but as a question
  const past = find('Date of Expiry 01/11/2026').expiry;
  assert.equal(past.date, '2026-11-01'); assert.deepEqual(past.doubts, ['past']);
  // a future date raises no doubt
  assert.equal(find('Date of Expiry 01/11/2027').expiry.doubts, undefined);
  // a child's passport: a birth date 4 years ago under a misread label is still asked about, never a confident answer
  assert.deepEqual(find('Date of Expiry 14 JUN 2022').expiry.doubts, ['past']);
});

test('0.1.1: machine-readable lines with stray marks, or with only the expiry check passing, are read (and asked about)', () => {
  // ICAO's specimen line with background marks at both ends, as a patterned passport page gives
  const line2 = 'L898902C36UTO7408122F1204159ZE184226B<<<<<10';
  const noisy = find(['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', `%~ ${line2} ;'`]).expiry;
  assert.equal(noisy.date, '2012-04-15'); assert.equal(noisy.source, 'mrz');
  assert.deepEqual(noisy.doubts, ['past'], 'the specimen expired in 2012: asked, but the reading itself is certain');
  // the birth date's check digit misread (2 for 2): only the expiry's check passes -> marked, the app asks
  const bad = find(['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', line2.replace('7408122F', '7408125F')]).expiry;
  assert.equal(bad.date, '2012-04-15'); assert.deepEqual(bad.doubts, ['mrz-check', 'past']);
  // both checks failing: nothing
  assert.equal(find(['P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<', line2.replace('7408122F', '7408125F').replace('1204159', '1204158')]).expiry, null);
});

test('0.1.2: a passport date read from the machine-readable lines is marked where it is printed on the page', () => {
  const at = (t, li) => t.split(' ').map((w, k) => ({ text: w, x: k * 120, y: li * 60, w: 100, h: 40, conf: 80, line: li }));
  const words = ['Date of expiry', '15 APR/AVR 2031', 'P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<',
    'L898902C36UTO7408122F3104150ZE184226B<<<<<10'].flatMap(at);
  const x = find({ words }).expiry;
  assert.equal(x.source, 'mrz'); assert.equal(x.printed, true);
  assert.equal(x.box.y, 60, 'the box is on the printed date'); assert.equal(x.mrzBox.y, 180);
  // without the printed date, the machine-readable line stays marked
  const y = find({ words: words.filter(w => w.line !== 1) }).expiry;
  assert.equal(y.printed, undefined); assert.equal(y.box.y, 180);
});

test('0.1.3: a year misread by one digit, so the expiry comes before the issue date: the repaired year is offered first', () => {
  // the owner's Thai driving licence (22 Dec 2026): 2028 read as 2018. Made-up day and month.
  const x = find('Issue Date 9 February 2023 Expiry Date 12 March 2018').expiry;
  assert.deepEqual(x.options, ['2028-03-12', '2018-03-12']);
  assert.ok(x.doubts.includes('before-issue') && x.doubts.includes('digit')); assert.ok(!x.doubts.includes('past'));
  // only repairs within 10 years of the issue date: 2013 -> 2023 (after 9 Feb 2023), not 2033
  assert.deepEqual(find('Issue Date 9 February 2023 Expiry Date 12 March 2013').expiry.options, ['2023-03-12', '2013-03-12']);
  // a right expiry is left alone
  assert.equal(find('Issue Date 9 February 2023 Expiry Date 12 March 2028').expiry.doubts, undefined);
});

test('0.1.3: the next date on a 90-day report receipt', () => {
  assert.equal(find('Date of entry 01/10/2026\nNext date of notification 18/03/2027').expiry.date, '2027-03-18');
  assert.equal(find('กำหนดวันมารายงานตัวครั้งต่อไป 18/03/2570').expiry.date, '2027-03-18');
});

test('0.1.5: Thai driving licences expire on the birthday; used only for a Thai licence, always as a question', () => {
  const lic = 'ใบอนุญาตขับรถ Private Car Driving Licence';
  const o = { rule: 'th-licence' };
  // the expiry line unreadable, issue and birth dates read: worked out (5-year licence first, then a 2-year one)
  const w = find(`${lic}\nIssue Date 9 February 2023\n%% ~~ ##\nBirth Date 12 March 1980`, o).expiry;
  assert.equal(w.source, 'birthday'); assert.deepEqual(w.options, ['2028-03-12', '2025-03-12']); assert.deepEqual(w.doubts, ['worked-out']);
  // issued just after the birthday: the first birthday five years on is nearly six years later
  assert.equal(find(`${lic}\nIssue Date 20 March 2023\nBirth Date 12 March 1980`, o).expiry.options[0], '2029-03-12');
  // only the birth date (its label unreadable, so the oldest date): the year is asked, from the next birthday on
  const y = find(`${lic}\nAaa Aaaa 12 March 1980`, o).expiry;
  assert.equal(y.source, 'birthday'); assert.deepEqual(y.doubts, ['year-unknown']);
  assert.deepEqual(y.options, ['2027-03-12', '2028-03-12', '2029-03-12', '2030-03-12', '2031-03-12', '2032-03-12', '2033-03-12']);
  // an expiry read that isn't on the birthday: the birthday that year comes first, asked
  const m = find(`${lic}\nIssue Date 9 February 2023 Expiry Date 12 May 2028\nBirth Date 12 March 1980`, o).expiry;
  assert.deepEqual(m.options.slice(0, 2), ['2028-03-12', '2028-05-12']); assert.ok(m.doubts.includes('birthday'));
  // one that is: left alone, marked
  const ok = find(`${lic}\nIssue Date 9 February 2023 Expiry Date 12 March 2028\nBirth Date 12 March 1980`, o).expiry;
  assert.equal(ok.date, '2028-03-12'); assert.equal(ok.doubts, undefined); assert.equal(ok.birthday, true);
  // 29 February: the 28th in other years
  assert.equal(find(`${lic}\nIssue Date 9 February 2023\nBirth Date 29 February 1980`, o).expiry.options[0], '2028-02-29');
  assert.equal(find(`${lic}\nIssue Date 9 March 2023\nBirth Date 29 February 1980`, o).expiry.options[0], '2029-02-28');
  // not without the rule, nor without Thai text on the card
  assert.equal(find('ใบอนุญาต\nBirth Date 12 March 1980').expiry, null);
  assert.equal(find('Driving Licence\nIssue Date 9 February 2023\nBirth Date 12 March 1980', o).expiry, null);
});

test('0.4.3 (CodeRabbit T4): an impossible full date is not read as its month and year', () => {
  const D = globalThis.RenewDates;
  assert.deepEqual(D.datesIn('Expiry 31 April 2031', 'dmy'), []);
  assert.deepEqual(D.datesIn('Expiry April 31, 2031', 'mdy'), []);
  assert.equal(D.datesIn('Expiry April 2031', 'dmy')[0].options[0], '2031-04-30', 'a real month-only date still reads');
});

test('1.0.1: Thai insurance stickers (end of cover, start of cover)', () => {
  const D = globalThis.RenewDates, at = { today: '2026-12-24' };
  for (const t of ['สิ้นสุด 5 เม.ย. 2570', 'วันสิ้นสุดความคุ้มครอง 5 เม.ย. 2570', 'คุ้มครองถึง 5 เม.ย. 2570', 'ถึงวันที่ 5 เม.ย. 2570',
    'เริ่มต้น 5 เม.ย. 2569\nสิ้นสุด 5 เม.ย. 2570', 'วันเริ่มคุ้มครอง 5 เม.ย. 2569 วันสิ้นสุดความคุ้มครอง 5 เม.ย. 2570'])
    assert.equal(D.find(t, at).expiry && D.find(t, at).expiry.date, '2027-04-05', t);
  assert.equal(D.find('เริ่มต้น 5 เม.ย. 2569', at).expiry, null, 'the start of cover is never the expiry');
});

test('1.0.1 (CodeRabbit I1-I3, A1): start of cover, split dates beside whole ones, labels across the year line', () => {
  const D = globalThis.RenewDates, at = { today: '2026-12-24' };
  // I1: the whole start-of-cover label is the start; an expiry before it is asked about
  const r1 = D.find('วันเริ่มคุ้มครอง 5 เม.ย. 2571\nสิ้นสุด 5 เม.ย. 2570', at);
  assert.equal(r1.candidates.find(c => c.date === '2028-04-05').label, 'issue');
  assert.ok(r1.expiry.doubts.includes('before-issue'));
  // I2: a whole start date on the same line doesn't stop the split expiry
  const r2 = D.find('เริ่มต้น 5 เม.ย. 2569 สิ้นสุด 5 เม.ย.\n2570', at);
  assert.equal(r2.expiry.date, '2027-04-05'); assert.ok(r2.expiry.doubts.includes('split'));
  // I3: the label above the year line
  const r3 = D.find('สิ้นสุด\n2570\n5 เม.ย.', at);
  assert.equal(r3.expiry.date, '2027-04-05'); assert.ok(r3.expiry.doubts.includes('split'));
  // A1: split dates are marked among the candidates
  const r4 = D.find('เริ่มต้น 5 เม.ย.\n2569\nสิ้นสุด 5 เม.ย. 2570', at);
  assert.ok(r4.candidates.some(c => c.label === 'issue' && c.split));
  assert.ok(r4.candidates.some(c => c.date === '2027-04-05' && !c.split));
});

test('1.0.1 (CodeRabbit B4): a split date never borrows the label of a line with a whole date', () => {
  const r = globalThis.RenewDates.find('Birth 12 August 1980\n2570\n5 เม.ย.', { today: '2026-12-24' });
  assert.ok(r.candidates.some(c => c.date === '2027-04-05' && c.label === null), 'still listed, unlabelled');
  assert.equal(r.expiry, null, '(CodeRabbit C3) and not suggested as the expiry');
});
