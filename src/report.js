/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew: "Reading details", a summary with no personal data ----------
   For finding out why a photo of a real document wasn't read, without anyone seeing the document (0.1.1, after the
   owner's tests with his own papers, 21 Dec 2026). It shows the shape of what the text recognition read, line by line:
   every Latin letter becomes A or a, every Thai letter ก, every digit 9; only the words Renew looks for (labels such as
   "Date of Expiry", "หมดอายุ", and month names) stay as read. So names, numbers and dates never appear; the person can
   copy the summary and send it. Plus: the photo's and the page's size, how sure the engine was per line, which
   machine-readable checks passed, and what was suggested (as "future" or "past", not the date).
   Plain code on plain data (tests/report.test.mjs). */
const RenewReport = (() => {
  'use strict';
  const D = () => globalThis.RenewDates;
  const MONTH_WORDS = new Set(('january jan february feb march mar april apr may june jun july jul august aug september sept sep ' +
    'october oct november nov december dec janv fev fév févr avr mai juin juil aout août déc ' +
    'มกราคม กุมภาพันธ์ มีนาคม เมษายน พฤษภาคม มิถุนายน กรกฎาคม สิงหาคม กันยายน ตุลาคม พฤศจิกายน ธันวาคม').split(' '));
  // the shape of a piece of text; kept: punctuation, spaces and '<'
  const shape = t => t.replace(/[A-Z]/g, 'A').replace(/[a-z\u00C0-\u024F]/g, c => c === c.toUpperCase() ? 'A' : 'a')
    .replace(/[\u0E01-\u0E2E]/g, 'ก').replace(/[\u0E2F-\u0E4F\u0E5A\u0E5B]/g, '').replace(/[0-9\u0E50-\u0E59]/g, '9');
  // a line with the labels Renew looks for as fixed tags ("[expiry]", "[issue]"…), month names inside dates kept as
  // read, everything else as its shape. (1.0.1, CodeRabbit B1) No label text is copied: what can leave the phone no
  // longer depends on which words the date finder recognises.
  function mask(line) {
    const keep = [];
    for (const l of D().labelsIn(line)) keep.push([l.start, l.end, `[${l.kind}]`]);
    // (0.4.3, CodeRabbit S4) a month name only next to a number (part of a date): "April May" in a name is masked
    const nextToNumber = (a, b) => /[0-9\u0E50-\u0E59][\s.,\-\/]*$/.test(line.slice(0, a)) || /^[\s.,\-\/]*[0-9\u0E50-\u0E59]/.test(line.slice(b));
    for (const m of line.matchAll(/[A-Za-zÀ-ÿ\u0E00-\u0E7F]+/g)) if (MONTH_WORDS.has(m[0].toLowerCase().replace(/\.$/, '')) && nextToNumber(m.index, m.index + m[0].length)) keep.push([m.index, m.index + m[0].length]);
    keep.sort((a, b) => a[0] - b[0]);
    let out = '', at = 0;
    for (const [a, b, tag] of keep) { if (a < at) continue; out += shape(line.slice(at, a)) + (tag || line.slice(a, b)); at = b; }
    return out + shape(line.slice(at));
  }
  // OCR output -> lines in reading order with their words' average certainty
  function lines(out) {
    const by = new Map();
    for (const w of (out && out.words) || []) { if (!by.has(w.line)) by.set(w.line, []); by.get(w.line).push(w); }
    return [...by.values()].map(ws => {
      ws.sort((a, b) => a.x - b.x);
      return { text: ws.map(w => w.text).join(' '), conf: Math.round(ws.reduce((s, w) => s + (+w.conf || 0), 0) / ws.length), top: Math.min(...ws.map(w => w.y)), h: Math.round(ws.reduce((s, w) => s + w.h, 0) / ws.length) };
    }).sort((a, b) => a.top - b.top);
  }
  const when = (d, today) => !d ? '' : d >= today ? 'future' : d >= `${+today.slice(0, 4) - 15}${today.slice(4)}` ? 'past' : 'over 15 years ago';

  // info: { version, photo: { w, h }, found, page: { w, h }, skew, passes: [{ langs, out }], result, today }
  function make(info) {
    const i = info || {}, today = i.today || new Date().toISOString().slice(0, 10), r = [];
    r.push(`Renew ${i.version || ''} reading details (no names, numbers or dates: letters are A/a/ก, digits 9, labels as [tags])`);
    if (i.photo) r.push(`Photo ${i.photo.w}×${i.photo.h}; page edge ${i.found ? 'found' : 'not found (whole photo used)'}; page read at ${i.page ? i.page.w + '×' + i.page.h : '?'}` + (i.turns ? `, turned ${i.turns * 90}° to read it` : '') + (i.skew ? `, straightened ${(+i.skew).toFixed(1)}°` : ''));
    for (const p of i.passes || []) {
      const ls = lines(p.out);
      r.push('', `Pass ${(p.langs || []).join('+')}${p.half ? ' (again, at half size)' : ''}: ${ls.length} lines`);
      for (const l of ls.slice(0, 60)) {
        const m = D().mrzCheck(l.text, today);
        const mrz = m ? `  [machine-readable? ${m.chars} chars, ${m.fillers} <; checks: ${m.both ? 'both pass' : m.expiryOnly ? 'expiry only' : 'none pass'}]` : '';
        const dates = D().datesIn(l.text.replace(/[\u0E50-\u0E59]/g, c => String(c.charCodeAt(0) - 0x0E50)), 'dmy');
        const dl = dates.length ? `  [dates: ${dates.map(d => when(d.options[0], today)).join(', ')}]` : '';
        r.push(`${String(l.conf).padStart(3)}% h${String(l.h).padStart(3)} | ${mask(l.text)}${mrz}${dl}`);
      }
      if (ls.length > 60) r.push(`… ${ls.length - 60} more lines`);
    }
    const res = i.result;
    r.push('');
    if (!res) r.push('Result: not read');
    else if (res.expiry) r.push(`Result: expiry from ${res.expiry.source}, ${when(res.expiry.date, today)}; ${res.expiry.options.length} reading(s)` + (res.expiry.doubts ? `; doubts: ${res.expiry.doubts.join(', ')}` : '') + (res.expiry.kind ? `; ${res.expiry.kind}` : '') + (res.expiry.printed ? '; matches the printed date' : ''));
    else r.push(`Result: no expiry; ${res.lifelong ? 'lifelong; ' : ''}${res.candidates.length} other date(s) on the page` + (res.candidates.length ? ` (${res.candidates.map(c => (c.label || 'no label') + ' ' + when(c.date, today)).join(', ')})` : ''));
    return r.join('\n');
  }
  return { make, mask, shape, lines };
})();
if (typeof globalThis !== 'undefined') globalThis.RenewReport = RenewReport;
