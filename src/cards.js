/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew: cards and their dates ----------
   What a card is, checked and tidied before it is kept, and the date work around it: when its reminders fall, how
   long is left, which group it belongs in (Overdue, Due soon, Later), renewing it, and what a repeating card's next
   date would be. Plain code on plain data; dates are calendar days written YYYY-MM-DD, never times or time zones,
   so a reminder can't move a day when the phone changes zone.

   A card (version 1):
     { v: 1, id, kind, type, name, person, issued, expires, lifelong, repeat, reminders, created, updated, history,
       number, note, photos }
     kind      'document' | 'insurance' | 'vehicle' | 'renewal' | 'other'
     type      for documents: 'passport' | 'visa' | 'id' | 'licence' | 'permit' | '' (other)
     issued, expires   'YYYY-MM-DD' or null; lifelong: true for papers that never expire (then expires is null)
     done      (0.3.0) true: "Not renewing", let go on purpose; no reminders, shown under "No longer needed"
     repeat    null, or { every: 1…120, unit: 'months' | 'years' } (a subscription or a yearly tax), or
              { every: 1…366, unit: 'days' } (0.1.3: Thailand's 90-day report)
     reminders [{ n, unit: 'days' | 'months' }…] before the expiry; default 60, 30, 14, 7, 2 and 1 day, and passports
               9 months as well (many countries want 6 months' validity left; owner's decision, 12 Dec 2026)
     history   [{ expires, renewed }…] earlier expiry dates, newest last
     number, note, photos   the private parts: encrypted when a passphrase is set (src/store.js)
   Names, people, kinds and dates stay readable, so reminders work while Renew is locked. */
const RenewCards = (() => {
  'use strict';
  const KINDS = ['document', 'insurance', 'vehicle', 'renewal', 'other'];
  // report90 (0.1.3, owner's request): the 90-day report foreigners in Thailand make to immigration; due every 90 days
  const TYPES = ['passport', 'visa', 'id', 'licence', 'permit', 'report90', ''];
  const DEFAULT_DAYS = [60, 30, 14, 7, 2, 1];
  const LIMITS = { name: 80, person: 60, number: 60, note: 2000, photos: 12, reminders: 12, history: 50 };

  // ---------- calendar days ----------
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  const parse = s => {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const [y, m, d] = s.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d && y >= 1900 && y <= 2200 ? t : null;
  };
  const isDay = s => parse(s) !== null;
  const addDays = (s, n) => { const t = parse(s); t.setUTCDate(t.getUTCDate() + n); return iso(t); };
  // months later or earlier; a day that doesn't exist in the new month becomes that month's last day (31 Mar − 1 month
  // = 28 or 29 Feb), so a monthly or yearly date never skips a month
  function addMonths(s, n) {
    const t = parse(s), y = t.getUTCFullYear(), m = t.getUTCMonth() + n, d = t.getUTCDate();
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return iso(new Date(Date.UTC(y, m, Math.min(d, last))));
  }
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  // today on this phone, as a calendar day (local, not UTC: "today" is the person's today)
  const today = (now = new Date()) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;

  // ---------- making and checking cards ----------
  const id = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
  const text = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max) : '';
  function defaultReminders(type) {
    const r = DEFAULT_DAYS.map(n => ({ n, unit: 'days' }));
    if (type === 'report90') return [15, 7, 2, 1].map(n => ({ n, unit: 'days' }));   // the window opens 15 days before
    return type === 'passport' ? [{ n: 9, unit: 'months' }].concat(r) : r;
  }
  function cleanReminders(list, type) {
    if (!Array.isArray(list)) return defaultReminders(type);
    const seen = new Set(), out = [];
    for (const r of list) {
      if (!r || !['days', 'months'].includes(r.unit) || !Number.isInteger(r.n)) continue;
      if (r.n < 0 || r.n > (r.unit === 'days' ? 730 : 24)) continue;
      const k = r.n + r.unit;
      if (!seen.has(k)) { seen.add(k); out.push({ n: r.n, unit: r.unit }); }
    }
    return out.slice(0, LIMITS.reminders);
  }
  // a card from what the person entered (or from a backup): unknown fields dropped, text trimmed and limited, dates
  // checked; returns { card, problems } where problems are the things the screen should point out
  function make(input, now) {
    const i = input && typeof input === 'object' ? input : {};
    const problems = [];
    const kind = KINDS.includes(i.kind) ? i.kind : 'other';
    const type = kind === 'document' && TYPES.includes(i.type) ? i.type : '';
    const name = text(i.name, LIMITS.name);
    if (!name) problems.push('name');
    const lifelong = i.lifelong === true;
    const expires = lifelong ? null : (isDay(i.expires) ? i.expires : null);
    if (!lifelong && i.expires != null && i.expires !== '' && !expires) problems.push('expires');
    const issued = isDay(i.issued) ? i.issued : null;
    if (i.issued != null && i.issued !== '' && !issued) problems.push('issued');
    if (issued && expires && expires <= issued) problems.push('expires-before-issued');
    let repeat = null;
    if (i.repeat && ['days', 'months', 'years'].includes(i.repeat.unit) && Number.isInteger(i.repeat.every) && i.repeat.every >= 1 && i.repeat.every <= (i.repeat.unit === 'days' ? 366 : 120)) repeat = { every: i.repeat.every, unit: i.repeat.unit };
    const stamp = today(now);
    const card = {
      v: 1, id: typeof i.id === 'string' && /^[0-9a-f]{24}$/.test(i.id) ? i.id : id(), kind, type, name,
      person: text(i.person, LIMITS.person), issued, expires, lifelong, repeat, done: i.done === true && !lifelong,
      reminders: lifelong ? [] : cleanReminders(i.reminders, type),
      created: isDay(i.created) ? i.created : stamp, updated: stamp,
      history: Array.isArray(i.history) ? i.history.filter(h => h && isDay(h.expires)).map(h => ({ expires: h.expires, renewed: isDay(h.renewed) ? h.renewed : null })).slice(-LIMITS.history) : [],
      number: text(i.number, LIMITS.number), note: text(i.note, LIMITS.note),
      photos: Array.isArray(i.photos) ? i.photos.filter(p => typeof p === 'string' && /^[0-9a-f]{24}$/.test(p)).slice(0, LIMITS.photos) : []
    };
    return { card, problems };
  }

  // ---------- dates around a card ----------
  // the days its reminders fall on, earliest first (none without an expiry)
  function reminderDays(card) {
    if (!card || card.lifelong || card.done || !isDay(card.expires)) return [];
    const out = new Set();
    for (const r of card.reminders || []) out.add(r.unit === 'months' ? addMonths(card.expires, -r.n) : addDays(card.expires, -r.n));
    return [...out].sort();
  }
  // reminders falling after `after` and up to and including `upTo`: what a daily check that last ran on `after`
  // should tell now, so a check missed while the phone was off is made up the next time it runs (only the latest
  // counts per card: one notice per card, not a pile)
  function remindersBetween(card, after, upTo) {
    const due = reminderDays(card).filter(d => d > after && d <= upTo);
    return due.length ? due[due.length - 1] : null;
  }
  const nextReminder = (card, day) => reminderDays(card).find(d => d >= day) || null;
  // (1.0.1) the time left in whole calendar years, months and days: 24 Dec 2026 → 21 Apr 2027 is 3 months and 28 days
  // (the card page said "3 months", the list's chip "4 months"; the owner asked for exact wording)
  function span(day, until) {
    if (!isDay(day) || !isDay(until) || until < day) return null;
    let months = 0;
    while (addMonths(day, months + 1) <= until) months++;
    return { years: Math.floor(months / 12), months: months % 12, days: daysBetween(addMonths(day, months), until) };
  }
  const daysLeft = (card, day) => card && isDay(card.expires) && !card.lifelong ? daysBetween(day, card.expires) : null;
  // Overdue (expired), Due soon (its earliest reminder has come, or within 60 days), Later, and cards with no date
  function group(card, day) {
    if (card.done) return 'done';
    if (card.lifelong) return 'lifelong';
    if (!isDay(card.expires)) return 'nodate';
    if (card.expires < day) return 'overdue';
    const first = reminderDays(card)[0];
    return (first && first <= day) || daysBetween(day, card.expires) <= 60 ? 'soon' : 'later';
  }
  // the timeline: overdue first (longest overdue first), then due soon and later by date, then the rest by name
  function timeline(cards, day) {
    const order = { overdue: 0, soon: 1, later: 2, nodate: 3, lifelong: 4, done: 5 };
    return cards.slice().sort((a, b) => order[group(a, day)] - order[group(b, day)] ||
      (a.expires && b.expires ? (a.expires < b.expires ? -1 : a.expires > b.expires ? 1 : 0) : 0) ||
      a.name.localeCompare(b.name));
  }
  // a repeating card's next expiry after this one (or after `day` if that is later): the suggestion on "Renewed"
  function nextByRepeat(card, day) {
    if (!card.repeat || !isDay(card.expires)) return null;
    const step = card.repeat.unit === 'years' ? 12 * card.repeat.every : card.repeat.every;
    const at = k => card.repeat.unit === 'days' ? addDays(card.expires, step * k) : addMonths(card.expires, step * k);
    let k = 1;
    // (0.4.3, CodeRabbit D7) jump straight to about the right step, then walk: never stops on a past date
    if (day && isDay(day) && day > card.expires) {
      const days = Math.round((parse(day) - parse(card.expires)) / 86400000);
      k = Math.max(1, Math.floor(days / (card.repeat.unit === 'days' ? step : step * 31)));
    }
    let next = at(k);
    while (day && next <= day) { k++; next = at(k); }
    return next;
  }
  // "Renewed": the new expiry date; the old one goes into the card's history
  function renew(card, newExpires, day) {
    if (!isDay(newExpires)) throw new RangeError('expires');
    if (card.expires && newExpires <= card.expires) throw new RangeError('The new date has to come after the old one.');
    const history = card.expires ? card.history.concat([{ expires: card.expires, renewed: day }]).slice(-LIMITS.history) : card.history;
    return Object.assign({}, card, { done: false, expires: newExpires, issued: card.issued && day && day > card.issued ? day : card.issued, history, updated: day || card.updated });
  }
  const matches = (card, q) => {
    const s = String(q || '').trim().toLocaleLowerCase();
    return !s || [card.name, card.person, card.kind, card.type].some(v => String(v || '').toLocaleLowerCase().includes(s));
  };

  // (0.2.0) what the Android app's daily check needs, with no names: the days on which reminders fall, each with the
  // cards due that day as numbers (their place in this list only; they mean nothing outside it). A card's reminder
  // days and its expiry day itself, from 60 days back (a check missed while the phone was off is made up, one notice
  // a card). (0.4.3, CodeRabbit R1) Every future reminder, however far off (it was cut at 800 days, so a passport
  // expiring in four years got none unless Renew was opened again), and overdue reminders for two years after the
  // expiry; at most 3000 days. The app sends it whenever a card changes and at every start.
  function schedule(cards, day) {
    const from = addDays(day, -60), by = new Map();
    (cards || []).forEach((c, i) => {
      if (!c || c.lifelong || c.done || !isDay(c.expires)) return;
      for (const d of reminderDays(c).concat([c.expires], afterDays(c.expires, addDays(c.expires, 730)))) {
        if (d < from) continue;
        if (!by.has(d)) by.set(d, new Set());
        by.get(d).add(i);
      }
    });
    return [...by.keys()].sort().slice(0, 3000).map(d => ({ d, c: [...by.get(d)].sort((a, b) => a - b) }));
  }
  // (0.3.0) an expired card keeps reminding until it is renewed, deleted or marked "Not renewing": 1, 3 and 7 days
  // after its expiry date, then every 7 days
  function afterDays(expires, upTo) {
    const out = [1, 3, 7].map(n => addDays(expires, n));
    for (let n = 14; out[out.length - 1] <= upTo; n += 7) out.push(addDays(expires, n));
    return out.filter(d => d <= upTo);
  }
  // what the daily check tells: the cards with a reminder after `after` and up to `upTo` (the same as the Android
  // code does, kept here for the tests)
  const dueBetween = (sched, after, upTo) => new Set(sched.filter(x => x.d > after && x.d <= upTo).flatMap(x => x.c)).size;

  return { KINDS, TYPES, DEFAULT_DAYS, LIMITS, make, defaultReminders, reminderDays, remindersBetween, nextReminder, daysLeft,
    group, timeline, nextByRepeat, renew, matches, today, addDays, addMonths, daysBetween, isDay, schedule, dueBetween, afterDays, span };
})();
if (typeof globalThis !== 'undefined') globalThis.RenewCards = RenewCards;
