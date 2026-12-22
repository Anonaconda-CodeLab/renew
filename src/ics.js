/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew: "Add to calendar" (an iCalendar .ics file, RFC 5545) ----------
   One all-day event on each card's expiry date ("Passport expires"), with an alarm for each of its reminder days, for
   Proton Calendar or any other calendar app (owner's decision, 22 Dec 2026). Only the name and the dates, never the
   number, the note or the photos. Each card keeps one event address (UID), so exporting a renewed card again replaces
   its old event in calendars that support it (SEQUENCE goes up with the time it was made). The calendar's copy
   doesn't change by itself; the app's own notifications stay the reminders.
   Plain code on plain data (tests/ics.test.mjs). */
const RenewIcs = (() => {
  'use strict';
  const K = () => globalThis.RenewCards;
  const esc = t => String(t == null ? '' : t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  // lines longer than 75 bytes are folded (CRLF and a space), never inside a UTF-8 character
  function fold(line) {
    const enc = new TextEncoder(), out = [];
    let cur = '', n = 0;
    for (const ch of line) {
      const b = enc.encode(ch).length;
      if (n + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; n = 0; }
      cur += ch; n += b;
    }
    out.push(cur);
    return out.join('\r\n ');
  }
  const day = iso => iso.replace(/-/g, '');
  const stamp = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  function event(c, now) {
    const C = K(), due = c.type === 'report90';
    const L = ['BEGIN:VEVENT', `UID:${c.id}@renew.anonacondacodelab.com`, `DTSTAMP:${stamp(now)}`,
      `SEQUENCE:${Math.floor(now.getTime() / 1000)}`,
      `DTSTART;VALUE=DATE:${day(c.expires)}`, `DTEND;VALUE=DATE:${day(C.addDays(c.expires, 1))}`,
      `SUMMARY:${esc(`${c.name} ${due ? 'is due' : 'expires'}`)}`, 'TRANSP:TRANSPARENT'];
    // an alarm at 9:00 on each reminder day (the all-day event starts at midnight: 15 hours before it is 9:00 the day before)
    for (const r of C.reminderDays(c)) {
      const before = C.daysBetween(r, c.expires);
      if (before < 1) continue;
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(`${c.name} ${due ? 'is due' : 'expires'} in ${before} day${before === 1 ? '' : 's'}`)}`,
        `TRIGGER;RELATED=START:-P${before - 1}DT15H`, 'END:VALARM');
    }
    L.push('END:VEVENT');
    return L;
  }
  // cards without a date, or that never expire, are left out; returns null when nothing is left
  function calendar(cards, now) {
    const list = (cards || []).filter(c => c && !c.lifelong && K().isDay(c.expires));
    if (!list.length) return null;
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Anonaconda Code Lab//Renew//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
    for (const c of list) L.push(...event(c, now || new Date()));
    L.push('END:VCALENDAR');
    return L.map(fold).join('\r\n') + '\r\n';
  }
  const fileName = (cards, today) => cards.length === 1
    ? `renew-${(cards[0].name || 'card').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'card'}.ics`
    : `renew-dates-${today}.ics`;
  return { calendar, fileName, fold, esc };
})();
if (typeof globalThis !== 'undefined') globalThis.RenewIcs = RenewIcs;
