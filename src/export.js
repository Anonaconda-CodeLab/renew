/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew: the dates as a spreadsheet (CSV) ----------
   One row per card: name, whose, kind, document type, issue date, expiry date, never expires, days left, status,
   repeats, reminder days. Never the number, the note or the photos (owner's decision, 22 Dec 2026): a CSV file is
   plain text that anyone can open, so it holds only what is safe to email or keep in a spreadsheet; everything else is
   in the backup, which is encrypted when a passphrase is set.
   Text that a spreadsheet would run as a formula (=, +, - or @ first: a card named "=HYPERLINK(…)") gets a ' in front,
   as in Still Point's export. Starts with a byte-order mark so spreadsheets read Thai names as UTF-8.
   Plain code on plain data (tests/export.test.mjs). */
const RenewExport = (() => {
  'use strict';
  const K = () => globalThis.RenewCards;
  const COLS = ['name', 'whose', 'kind', 'document', 'issued', 'expires', 'never_expires', 'days_left', 'status', 'repeats', 'reminders_before'];
  const KINDS = { document: 'Document', insurance: 'Insurance', vehicle: 'Vehicle', renewal: 'Renewal', other: 'Other' };
  const TYPES = { passport: 'Passport', visa: 'Visa', id: 'ID card', licence: 'Driving licence', permit: 'Work permit', report90: '90-day report' };
  const STATUS = { overdue: 'Expired', soon: 'Due soon', later: 'Later', nodate: 'No date yet', lifelong: 'Never expires', done: 'Not renewing' };   // (0.4.3, CodeRabbit T5) done
  function q(v) {
    v = v == null ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(v) && !/^[+-]?\d+(\.\d+)?$/.test(v)) v = "'" + v;
    return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  const n = (k, unit) => `${k} ${unit}${k === 1 ? '' : 's'}`;
  function csv(cards, today) {
    const C = K(), rows = [COLS.join(',')];
    for (const c of C.timeline(cards, today)) {
      const g = C.group(c, today), left = C.daysLeft(c, today);
      rows.push([
        c.name, c.person, KINDS[c.kind] || 'Other', c.kind === 'document' ? (TYPES[c.type] || '') : '',
        c.issued || '', c.lifelong ? '' : (c.expires || ''), c.lifelong ? 'yes' : '', left == null ? '' : left, STATUS[g] || '',
        c.repeat ? `every ${n(c.repeat.every, c.repeat.unit.slice(0, -1))}` : '',
        c.lifelong ? '' : c.reminders.map(r => n(r.n, r.unit.slice(0, -1))).join('; ')
      ].map(q).join(','));
    }
    return '\uFEFF' + rows.join('\r\n') + '\r\n';
  }
  const fileName = today => `renew-dates-${today}.csv`;
  return { csv, fileName, COLS, q };
})();
if (typeof globalThis !== 'undefined') globalThis.RenewExport = RenewExport;
