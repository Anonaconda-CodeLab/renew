/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew: the date finder ----------
   Finds a document's expiry date in the text read from its photo (Flatbed's text recognition, words with boxes) or in
   plain text. Everything it finds is a suggestion: the app shows it on the photo and the person confirms or corrects it.

   1. Machine-readable lines (passports, visas, ID cards; ICAO Doc 9303 layouts TD1, TD2, TD3, MRV-A, MRV-B). Every
      layout holds the same 15 characters: birth date, check digit, sex, expiry date, check digit. Recognition slips
      (O for 0, S for 5, « for <) are repaired only where both check digits then agree, so a misread can't slip through.
      Only the expiry date and the kind of document come out: names, numbers and birth dates are never returned.
   2. Labelled dates: a date next to "Date of expiry", "Valid until", "หมดอายุ", "ใช้ได้ถึง" and the like, on the same line or
      the line below. Dates in numbers (15/04/2031, 2031-04-15), with month names (15 APR 2031, 15 มี.ค. 2569, April
      15, 2031), in Thai digits, with Buddhist-era years (2569 = 2026), card dates (Valid thru 03/28: the month's last
      day) and periods (01/04/2026 – 31/03/2027: the end date). "ตลอดชีพ" / "Lifelong" means no expiry.
   3. When a date like 03/04/2027 could be read either way, the result says so and carries both readings; the app asks.
   Nothing is sent anywhere; this is plain code with no access to anything but the text it is given. */
const RenewDates = (() => {
  'use strict';
  const pad = n => String(n).padStart(2, '0');
  const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  const realDate = (y, m, d) => Number.isInteger(y) && y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m);
  const thaiToAscii = s => s.replace(/[\u0E50-\u0E59]/g, c => String(c.charCodeAt(0) - 0x0E50));

  // ---------- 1. machine-readable lines ----------
  const MRZ_VALUE = c => c === '<' ? 0 : c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 : c.charCodeAt(0) - 55;
  function checkDigit(s) {
    const w = [7, 3, 1]; let sum = 0;
    for (let i = 0; i < s.length; i++) sum += MRZ_VALUE(s[i]) * w[i % 3];
    return sum % 10;
  }
  // letters the engine may give for a digit; used only inside the date fields, and only if the check digits agree
  const AS_DIGIT = { O: '0', Q: '0', D: '0', U: '0', I: '1', L: '1', T: '1', '|': '1', Z: '2', A: '4', S: '5', G: '6', B: '8' };
  const digits = s => { let o = ''; for (const c of s) { const d = c >= '0' && c <= '9' ? c : AS_DIGIT[c]; if (d === undefined) return null; o += d; } return o; };
  // a line that could be machine-readable: long, almost only capitals, digits and fillers
  // (0.1.1) On a real passport the engine can add stray marks from the patterned background at either end of the
  // line, so a line that fails as a whole is tried again as its longest stretch of such characters.
  function mrzClean(line) {
    const s = line.toUpperCase().replace(/[«‹＜≪]/g, '<').replace(/\s+/g, '');
    if (s.length < 25) return null;
    const looks = t => t.length >= 25 && ((t.match(/</g) || []).length >= 2 || /\d{12}/.test(t));
    const ok = (s.match(/[A-Z0-9<]/g) || []).length;
    if (ok / s.length >= 0.9 && looks(s)) return s.replace(/[^A-Z0-9<|]/g, '');
    const run = (s.match(/[A-Z0-9<|]+/g) || []).sort((a, b) => b.length - a.length)[0] || '';
    return looks(run) ? run : null;
  }
  function centuryForExpiry(yy, today) {
    const y = 2000 + yy;
    return y <= today.getUTCFullYear() + 60 ? y : 1900 + yy;
  }
  // the 15 characters every layout shares: YYMMDD c S YYMMDD c (birth, its check digit, sex, expiry, its check digit)
  // loose (0.1.1): when no line passes both checks, a window whose expiry passes its own check digit is accepted with
  // the birth date's check failing; the result is then marked uncertain and the app asks (never a confident answer)
  function mrzCore(s, today, loose) {
    for (let i = 0; i + 15 <= s.length; i++) {
      const w = s.slice(i, i + 15);
      const birth = digits(w.slice(0, 6)), bc = digits(w[6]), exp = digits(w.slice(8, 14)), ec = digits(w[14]);
      const sex = w[7] === 'K' ? '<' : w[7];   // '<' is often read as K
      if (!birth || !bc || !exp || !ec || !'MFX<'.includes(sex)) continue;
      if (checkDigit(exp) !== +ec || (!loose && checkDigit(birth) !== +bc)) continue;
      const by = +birth.slice(0, 2), y = centuryForExpiry(+exp.slice(0, 2), today), m = +exp.slice(2, 4), d = +exp.slice(4, 6);
      if (!realDate(2000 + by, +birth.slice(2, 4), +birth.slice(4, 6)) && !realDate(1900 + by, +birth.slice(2, 4), +birth.slice(4, 6))) continue;
      if (!realDate(y, m, d)) continue;
      return { at: i, expiry: iso(y, m, d), partial: checkDigit(birth) !== +bc };
    }
    return null;
  }
  const KINDS = { P: 'passport', V: 'visa', I: 'id', A: 'id', C: 'id' };
  function findMrz(lines, today) {
    const clean = lines.map(l => mrzClean(l.text));
    for (const loose of [false, true]) for (let i = 0; i < lines.length; i++) {
      if (!clean[i]) continue;
      const core = mrzCore(clean[i], today, loose);
      if (!core) continue;
      // the document's kind from the first machine-readable line of the block (the line above, or two above for TD1)
      let first = clean[i];
      for (let j = i - 1; j >= Math.max(0, i - 2) && clean[j]; j--) first = clean[j];
      const kind = KINDS[first[0]] || 'document';
      const r = { date: iso.apply(null, core.expiry.split('-').map(Number)), source: 'mrz', kind, line: i, start: 0, end: lines[i].text.length };
      if (core.partial) r.doubts = ['mrz-check'];
      return r;
    }
    return null;
  }

  // ---------- 2. dates in ordinary text ----------
  const MONTHS = [
    ['january|jan|janv|janvier', 'มกราคม|ม\\s?\\.?\\s?ค\\s?\\.?'], ['february|feb|fev|fév|févr|fevr|février', 'กุมภาพันธ์|ก\\s?\\.?\\s?พ\\s?\\.?'],
    ['march|mar|mars', 'มีนาคม|มี\\s?\\.?\\s?ค\\s?\\.?'], ['april|apr|avr|avril', 'เมษายน|เม\\s?\\.?\\s?ย\\s?\\.?'],
    ['may|mai', 'พฤษภาคม|พ\\s?\\.?\\s?ค\\s?\\.?'], ['june|jun|juin', 'มิถุนายน|มิ\\s?\\.?\\s?ย\\s?\\.?'],
    ['july|jul|juil|juillet', 'กรกฎาคม|ก\\s?\\.?\\s?ค\\s?\\.?'], ['august|aug|aout|août', 'สิงหาคม|ส\\s?\\.?\\s?ค\\s?\\.?'],
    ['september|sept|sep', 'กันยายน|ก\\s?\\.?\\s?ย\\s?\\.?'], ['october|oct|octobre', 'ตุลาคม|ต\\s?\\.?\\s?ค\\s?\\.?'],
    ['november|nov|novembre', 'พฤศจิกายน|พ\\s?\\.?\\s?ย\\s?\\.?'], ['december|dec|déc|décembre', 'ธันวาคม|ธ\\s?\\.?\\s?ค\\s?\\.?']
  ];
  const LATIN_MONTH = MONTHS.map(m => m[0]).join('|'), THAI_MONTH = MONTHS.map(m => m[1]).join('|');
  const MON = `(?:(?<![a-zà-ÿ])(?:${LATIN_MONTH})(?![a-zà-ÿ])\\.?(?:\\s*\\/\\s*(?:${LATIN_MONTH})\\.?)?|(?:${THAI_MONTH}))`;
  function monthOf(word) {
    const w = word.toLowerCase().replace(/\s*\/.*$/, '').replace(/[.\s]/g, '');
    for (let i = 0; i < 12; i++) {
      if (new RegExp(`^(?:${MONTHS[i][0]})$`).test(w)) return i + 1;
      if (new RegExp(`^(?:${MONTHS[i][1].replace(/\\s\?|\\\.\?/g, '')})$`).test(w)) return i + 1;
    }
    return 0;
  }
  // a year as written: four digits (Buddhist era from 2400: minus 543), or two digits (20xx; with a Thai month, the
  // Buddhist era's last two digits, so 70 = 2570 = 2027)
  function year(s, thai) {
    const n = +s;
    if (s.length === 4) return n >= 2400 ? n - 543 : n;
    if (s.length === 2) return thai ? 2500 + n - 543 : 2000 + n;
    return NaN;
  }
  // (not straight after a lone number: "30 9.8. 2572" is a Thai month the engine garbled, not a date)
  const NUM_DATE = /(?<![\d.\/-]|\d\s)(\d{1,4})\s?([./-])\s?(\d{1,2})\s?\2\s?(\d{2,4})(?![\d.\/])/g;
  const TEXT_DMY = new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s*[-.]?\\s*(${MON})\\s*[-.,]?\\s*(\\d{4}|\\d{2})(?!\\d)`, 'gi');
  const TEXT_MDY = new RegExp(`(${MON})\\s*(\\d{1,2})(?:st|nd|rd|th)?\\s*,?\\s*(\\d{4})(?!\\d)`, 'gi');
  const MONTH_YEAR = new RegExp(`(${MON})\\s*[-.,]?\\s*(\\d{4})(?!\\d)`, 'gi');
  const NUM_MONTH_YEAR = /(?<![\d.\/-])(\d{1,2})\s?\/\s?(\d{4}|\d{2})(?![\d\/.])/g;
  // (1.0.1) a day and month with no year after them ("5 เม.ย."), and a year standing apart: on Thai insurance stickers
  // the year is printed far larger than the day and month (the owner, 24 Dec 2026), and the engine reads it as a
  // line, or a word, of its own
  const DAY_MONTH = new RegExp(`(?<!\\d)(\\d{1,2})\\s*[-.]?\\s*(${MON})(?!\\s*[-.,]?\\s*\\d)`, 'gi');
  const LONE_YEAR = /(?<!\d)(25[5-9]\d|26[0-4]\d|20[0-9]\d)(?!\d)/g;
  // the year that goes with a day and month: later on the same line past a little noise, else alone on a line next to it
  function splitDates(lines, li) {
    const out = [], text = lines[li].text;
    DAY_MONTH.lastIndex = 0; let m;
    while ((m = DAY_MONTH.exec(text))) {
      const mo = monthOf(m[2]), d = +m[1], thai = /[\u0E00-\u0E7F]/.test(m[2]);
      if (!mo || d < 1 || d > 31) continue;
      let ys = [];
      const rest = /^[^\d\u0E00-\u0E7Fa-z]{0,8}(\d{4})(?!\d)/i.exec(text.slice(m.index + m[0].length));
      if (rest) ys = [rest[1]];
      else for (const n of [li + 1, li - 1]) {
        if (n < 0 || n >= lines.length || ys.length) continue;
        const found = [...lines[n].text.matchAll(LONE_YEAR)].map(x => x[1]);
        if (found.length === 1 && !datesIn(lines[n].text, 'dmy').length) ys = found;
      }
      if (ys.length !== 1) continue;
      const y = year(ys[0], thai || +ys[0] >= 2400);
      if (realDate(y, mo, d)) out.push({ start: m.index, end: m.index + m[0].length, options: [iso(y, mo, d)], worded: true });
    }
    return out;
  }

  // every date written in a line: { start, end, options: [iso…], monthOnly }
  function datesIn(text, order) {
    const out = [], taken = [];
    const free = (a, b) => !taken.some(([x, y]) => a < y && b > x);
    const add = (m, options, extra) => {
      const a = m.index, b = m.index + m[0].length;
      if (!options.length || !free(a, b)) return;
      taken.push([a, b]);
      out.push(Object.assign({ start: a, end: b, options }, extra));
    };
    let m;
    TEXT_DMY.lastIndex = 0;
    while ((m = TEXT_DMY.exec(text))) {
      const mo = monthOf(m[2]), thai = /[\u0E00-\u0E7F]/.test(m[2]), y = year(m[3], thai), d = +m[1];
      if (mo && realDate(y, mo, d)) add(m, [iso(y, mo, d)], { worded: true });
      // (0.4.3, CodeRabbit T4) an impossible full date ("31 April 2031") is not read as its month and year
      else if (mo) taken.push([m.index, m.index + m[0].length]);
    }
    TEXT_MDY.lastIndex = 0;
    while ((m = TEXT_MDY.exec(text))) {
      const mo = monthOf(m[1]), y = year(m[3], false), d = +m[2];
      if (mo && realDate(y, mo, d)) add(m, [iso(y, mo, d)], { worded: true });
      else if (mo && free(m.index, m.index + m[0].length)) taken.push([m.index, m.index + m[0].length]);
    }
    NUM_DATE.lastIndex = 0;
    while ((m = NUM_DATE.exec(text))) {
      const [a, b, c] = [m[1], m[3], m[4]];
      if (a.length === 4) {                       // 2031-04-15 (year first is never ambiguous)
        const y = year(a, false);
        if (realDate(y, +b, +c)) add(m, [iso(y, +b, +c)]);
        continue;
      }
      if (a.length > 2) continue;
      const y = year(c, false), dmy = realDate(y, +b, +a) ? iso(y, +b, +a) : null, mdy = realDate(y, +a, +b) ? iso(y, +a, +b) : null;
      const opts = [...new Set((order === 'mdy' ? [mdy, dmy] : [dmy, mdy]).filter(Boolean))];
      add(m, opts);
    }
    MONTH_YEAR.lastIndex = 0;
    while ((m = MONTH_YEAR.exec(text))) {
      const mo = monthOf(m[1]), thai = /[\u0E00-\u0E7F]/.test(m[1]), y = year(m[2], thai);
      if (mo && realDate(y, mo, 1)) add(m, [iso(y, mo, daysIn(y, mo))], { monthOnly: true });
    }
    NUM_MONTH_YEAR.lastIndex = 0;
    while ((m = NUM_MONTH_YEAR.exec(text))) {
      const mo = +m[1], y = year(m[2], false);
      if (realDate(y, mo, 1)) add(m, [iso(y, mo, daysIn(y, mo))], { monthOnly: true, cardStyle: true });
    }
    return out.sort((x, y) => x.start - y.start);
  }

  // ---------- labels ----------
  const LABELS = {
    expiry: /date\s*of\s*expir[a-z]*|expir[a-z]*\s*date|expir(?:y|es?|ation)|(?<![a-z])exp\.?(?![a-z])|valid\s*(?:until|till|thr[uy]|through|to)|good\s*thr[uy]|renew(?:al)?\s*(?:date|by|due)|due\s*date|due\s*(?:on|by)|date\s*d['’]\s*expiration|valable\s*jusqu|(?<![a-z])until(?![a-z])|(?<![a-z])jusqu|หมด\s*อายุ|(?:วัน\s*(?:ที่\s*)?)?สิ้น\s*สุด(?:\s*(?:การ\s*|ความ\s*)?คุ้ม\s*ครอง)?|คุ้ม\s*ครอง\s*ถึง|ถึง\s*วัน\s*ที่|ใช้\s*ได้\s*(?:จน\s*)?ถึง|สิ้น\s*อายุ|วัน\s*สิ้นสุด|ครบ\s*กำหนด|next\s*(?:date\s*(?:of|for)\s*)?(?:report|notification)|date\s*of\s*next\s*(?:report|notification)|ครั้ง\s*ต่อ\s*ไป/i,
    issue: /date\s*of\s*issue|issue\s*date|date\s*issued|issued(?:\s*on)?|date\s*de\s*d[ée]livrance|วัน\s*ออก\s*บัตร|วัน\s*ที่\s*ออก|ออก\s*ให้\s*เมื่อ|วัน\s*อนุญาต|(?:วัน\s*)?เริ่ม(?:\s*ต้น)?(?:\s*คุ้ม\s*ครอง)?/i,
    birth: /date\s*of\s*birth|birth|(?<![a-z])dob(?![a-z])|born|date\s*de\s*naissance|เกิด\s*วัน\s*ที่|วัน\s*เกิด/i,
    period: /period|cover(?:ed|age)?|insured|policy|(?<![a-z])from(?![a-z])|ระยะ\s*เวลา|คุ้ม\s*ครอง|ตั้ง\s*แต่/i,
    lifelong: /ตลอด\s*ชีพ|life\s*-?\s*long|for\s*life|no\s*expiry|does\s*not\s*expire|indefinite/i
  };
  const RANGE_JOIN = /^\s*(?:-|–|—|to|until|till|ถึง|ถึงวันที่|à|au)\s*$/i;
  function labelsIn(text) {
    const out = [];
    for (const [kind, re] of Object.entries(LABELS)) {
      const g = new RegExp(re.source, 'gi'); let m;
      while ((m = g.exec(text))) { out.push({ kind, start: m.index, end: m.index + m[0].length }); if (!m[0].length) g.lastIndex++; }
    }
    return out.sort((a, b) => a.start - b.start);
  }

  // labels of one field: overlapping ones, and the same kind in a row ("Date of expiry / Date d'expiration")
  function dedupeFields(ls) {
    const out = [];
    for (const l of ls) {
      const last = out[out.length - 1];
      // the same kind twice in a row is one field, whatever the engine read between (Thai and English halves of one
      // label, "วันบัตรหมดอายุ … Date of Expiry"); two different fields side by side always differ in kind
      if (last && last.kind === l.kind) { last.end = Math.max(last.end, l.end); continue; }
      if (last && l.start < last.end) continue;   // a shorter label inside a longer one ("exp" in "expiry")
      out.push(Object.assign({}, l));
    }
    return out;
  }

  // ---------- putting it together ----------
  // input: a plain string, an array of lines, or Flatbed's recognition result ({ text, words: [{ text, x, y, w, h, line }] })
  function toLines(input) {
    if (input == null) return [];
    if (typeof input === 'string') return input.split(/\r?\n/).map(text => ({ text }));
    if (Array.isArray(input)) return input.map(l => typeof l === 'string' ? { text: l } : l && typeof l === 'object' ? { text: String(l.text == null ? '' : l.text) } : { text: '' });
    const byLine = new Map();
    const num = v => Number.isFinite(+v) ? +v : 0;
    for (const raw of Array.isArray(input && input.words) ? input.words : []) {
      if (!raw || typeof raw !== 'object') continue;
      const w = { text: String(raw.text == null ? '' : raw.text), x: num(raw.x), y: num(raw.y), w: num(raw.w), h: num(raw.h), line: raw.line };
      if (!w.text) continue;
      if (!byLine.has(w.line)) byLine.set(w.line, []);
      byLine.get(w.line).push(w);
    }
    const lines = [];
    for (const ws of byLine.values()) {
      ws.sort((a, b) => a.x - b.x);
      let text = '';
      const parts = [];
      for (const w of ws) { if (text) text += ' '; parts.push({ start: text.length, end: text.length + w.text.length, w }); text += w.text; }
      lines.push({ text, parts, top: Math.min(...ws.map(w => w.y)) });
    }
    return lines.sort((a, b) => a.top - b.top);
  }
  // the box on the photo around characters start..end of a line (from the words they fall in)
  function boxOf(line, start, end) {
    if (!line.parts) return null;
    const ws = line.parts.filter(p => p.start < end && p.end > start).map(p => p.w);
    if (!ws.length) return null;
    const x = Math.min(...ws.map(w => w.x)), y = Math.min(...ws.map(w => w.y));
    return { x, y, w: Math.max(...ws.map(w => w.x + w.w)) - x, h: Math.max(...ws.map(w => w.y + w.h)) - y };
  }

  function find(input, opts) {
    const o = opts || {};
    const order = o.order === 'mdy' ? 'mdy' : 'dmy';
    const today = o.today ? new Date(o.today + 'T00:00:00Z') : new Date();
    const lines = toLines(input).map(l => Object.assign({}, l, { text: thaiToAscii(String(l.text || '')) }));
    const result = { expiry: null, lifelong: false, candidates: [] };

    const mrz = findMrz(lines, today);
    const todayIso = today.toISOString().slice(0, 10), longAgo = `${today.getUTCFullYear() - 15}${todayIso.slice(4)}`;
    if (mrz) {
      result.expiry = Object.assign(mrz, { options: [mrz.date], ambiguous: false, box: boxOf(lines[mrz.line], mrz.start, mrz.end) });
      if (mrz.date < todayIso) result.expiry.doubts = (mrz.doubts || []).concat(['past']);
      // (0.1.2) the same date printed on the page ("15 APR/AVR 2031"): marked there instead, where the person can
      // compare it, and said to match (the owner found the mark on the machine-readable lines confusing, 22 Dec 2026)
      for (let li = 0; li < lines.length; li++) {
        if (li === mrz.line) continue;
        const d = datesIn(lines[li].text, order).find(x => x.options.includes(mrz.date) && x.worded);
        const box = d && boxOf(lines[li], d.start, d.end);
        if (box) { Object.assign(result.expiry, { printed: true, mrzBox: result.expiry.box, box }); break; }
      }
      return result;
    }

    const found = [];
    lines.forEach((line, li) => {
      const ds = datesIn(line.text, order), ls = labelsIn(line.text);
      if (ls.some(l => l.kind === 'lifelong')) result.lifelong = true;
      ds.forEach((d, di) => {
        // the label just before the date on its line, else a label on the line above. Passports often set "Date of
        // issue" and "Date of expiry" side by side with both dates on the line below: then the labels above and the
        // dates below are paired in order (left to right).
        // (1.0.1) a label inside a longer one is part of it ("ความคุ้มครอง" in "วันสิ้นสุดความคุ้มครอง", the end of cover)
        const before = dedupeFields(ls.filter(l => l.end <= d.start && l.kind !== 'lifelong')).pop();
        let label = before ? before.kind : null, how = before ? 'same-line' : null;
        // the line above, or the one above that when the engine put a line of photo noise (no label, no date) between
        let up = li - 1;
        if (up > 0 && !labelsIn(lines[up].text).length && !datesIn(lines[up].text, order).length) up--;
        if (!label && up >= 0 && !ls.length) {
          const above = labelsIn(lines[up].text).filter(l => l.kind !== 'lifelong');
          const aboveDates = datesIn(lines[up].text, order);
          const fields = dedupeFields(above);
          if (fields.length && !aboveDates.length) {
            // one field above: every date on the line is its (Thai and English twins); several: paired in order
            const pick = fields.length === 1 ? fields[0] : fields.length === ds.length ? fields[di] : null;
            if (pick) { label = pick.kind; how = 'line-above'; }
          }
        }
        // a period "01/04/2026 – 31/03/2027": the later date is when it ends
        const prev = ds[di - 1];
        const inRange = prev && RANGE_JOIN.test(line.text.slice(prev.end, d.start));
        if (inRange && label !== 'birth') { label = label === 'issue' || label === 'period' || label === 'expiry' || !label ? 'range-end' : label; how = how || 'range'; }
        if (d.cardStyle && label !== 'expiry') return;   // "03/28" alone is too easily something else
        found.push({ line: li, start: d.start, end: d.end, options: d.options, monthOnly: !!d.monthOnly, worded: !!d.worded, label, how });
      });
    });
    // (1.0.1) dates whose year stands apart (insurance stickers): only when a line gave no whole date; always asked
    lines.forEach((line, li) => {
      for (const d of splitDates(lines, li)) {
        // (1.0.1, CodeRabbit I2) only the spans of whole dates are skipped, not the whole line ("เริ่มต้น 5 เม.ย. 2569
        // สิ้นสุด 5 เม.ย." with the year on the next line)
        if (found.some(f => f.line === li && d.start < f.end && d.end > f.start)) continue;
        const ls = labelsIn(line.text), before = dedupeFields(ls.filter(l => l.end <= d.start && l.kind !== 'lifelong')).pop();
        let label = before ? before.kind : null;
        // (CodeRabbit I3) the label on the line above, or the one above that when the line between has no label and no
        // whole date (the big year on its own line: "สิ้นสุด" / "2570" / "5 เม.ย.")
        let up = li - 1;
        if (up > 0 && !labelsIn(lines[up].text).length && !datesIn(lines[up].text, order).length) up--;
        // (CodeRabbit B4) never from a line that holds a whole date (a birth date above would take the split date away)
        if (!label && up >= 0 && !ls.length && !datesIn(lines[up].text, order).length) { const f = dedupeFields(labelsIn(lines[up].text).filter(l => l.kind !== 'lifelong')); if (f.length === 1) label = f[0].kind; }
        found.push({ line: li, start: d.start, end: d.end, options: d.options, monthOnly: false, worded: true, label, how: 'split' });
      }
    });
    // other dates the page shows, for the person to pick from; dates labelled as a birth date are left out entirely
    // (1.0.1, CodeRabbit A1) a date put together from apart is marked, so the form never fills it in unasked
    result.candidates = found.filter(f => f.label !== 'birth').map(f => Object.assign({ date: f.options[0], options: f.options, label: f.label, line: f.line }, f.how === 'split' ? { split: true } : {}));

    // the best-labelled date is suggested; when it can't be (see suggest), the next one is tried
    const score = f => f.label === 'expiry' ? (f.how === 'same-line' ? 4 : 3) : f.label === 'range-end' ? 2 : 0;
    const ranked = found.filter(f => score(f) > 0)
      .sort((a, b) => score(b) - score(a) || (b.worded - a.worded) || (b.options[0] > a.options[0] ? 1 : -1));
    for (const best of ranked) if (suggest(best)) break;
    if (o.rule === 'th-licence' && lines.some(l => /[\u0E01-\u0E2E]/.test(l.text))) birthdayRule();
    return result;

    // (0.1.5) Thai driving licences expire on the holder's birthday: the first birthday at least five years after the
    // issue date (two for a temporary licence). On the owner's licence the issue and expiry line was often unreadable
    // while the birth date was read well (22 Dec 2026). Only with o.rule 'th-licence' (the app: a driving licence) and
    // Thai text on the card. The birth date: one labelled so, else the oldest date over 15 years ago. Never returned.
    // Every result of this rule is a question in the app (doubts), never a confident answer.
    function birthdayRule() {
      const births = found.filter(f => f.label === 'birth' || (f.label !== 'issue' && f.label !== 'expiry' && f.options.every(x => x < longAgo)));
      if (!births.length) return;
      const md = births.map(f => f.options[0]).sort()[0].slice(5);
      const onBirthday = y => { const m = +md.slice(0, 2); let d = +md.slice(3); while (d > 28 && !realDate(y, m, d)) d--; return iso(y, m, d); };
      const x = result.expiry;
      if (x && x.source !== 'mrz') {
        if (x.options[0].slice(5) === md) { x.birthday = true; return; }
        // the date read isn't on the birthday: part of it was misread; the birthday in that year is offered first
        const fix = onBirthday(+x.options[0].slice(0, 4));
        x.options = [fix].concat(x.options.filter(v => v !== fix));
        Object.assign(x, { date: fix, ambiguous: true, doubts: [...new Set((x.doubts || []).concat(['birthday']))] });
        return;
      }
      if (x) return;
      const sevenAgo = `${today.getUTCFullYear() - 7}${todayIso.slice(4)}`;
      const issued = found.filter(f => f.label === 'issue').map(f => f.options[0]).filter(v => v >= sevenAgo && v <= todayIso).sort().pop();
      let options, doubt;
      if (issued) {
        const after = n => { const t = `${+issued.slice(0, 4) + n}${issued.slice(4)}`; let y = +t.slice(0, 4); if (onBirthday(y) < t) y++; return onBirthday(y); };
        options = [...new Set([after(5), after(2)])]; doubt = 'worked-out';
      } else {
        // only the birthday: which year is the person's to say (from this year's birthday on, the next seven)
        let y = today.getUTCFullYear(); if (onBirthday(y) < todayIso) y++;
        options = [0, 1, 2, 3, 4, 5, 6].map(k => onBirthday(y + k)); doubt = 'year-unknown';
      }
      result.expiry = { date: options[0], options, ambiguous: options.length > 1, source: 'birthday', doubts: [doubt], box: null, line: null };
      result.lifelong = false;
    }

    function suggest(best) {
      // the other expiry dates on the same line (Thai and English twins): they should say the same
      const twins = found.filter(f => f !== best && f.line === best.line && f.label === best.label);
      // cross-checks, because a misread digit is worse than nothing (a photo of a specimen card gave "2009" for 2029):
      // (1) a Buddhist-era year printed beside the date (the Thai twin of an English date) must agree with it;
      // (2) an expiry can't come before the document's issue date. When either fails, the date is marked uncertain,
      // the other reading is offered, and the one that passes both checks comes first; the app then asks.
      let options = best.options.slice();
      const doubts = [];
      const issued = found.filter(f => f.label === 'issue').map(f => f.options[0]).sort().pop();
      const near = lines[best.line].text.slice(Math.max(0, best.start - 40), best.end + 40);
      for (const m of near.matchAll(/(?<!\d)(2[4-7]\d\d)(?!\d)/g)) {
        const ce = String(+m[1] - 543);
        if (!options.some(o => o.startsWith(ce))) {
          const alt = ce + options[0].slice(4);
          if (realDate(+ce, +alt.slice(5, 7), +alt.slice(8, 10))) { options.push(alt); doubts.push('year'); }
        }
      }
      for (const t of twins) if (!t.options.some(o => options.includes(o))) { options.push(...t.options); doubts.push('twins-differ'); }
      if (issued && options[0] <= issued) doubts.push('before-issue');
      // (0.1.3) when every reading comes before the issue date, one digit of the year was probably misread: the years
      // one digit away that put the expiry after the issue date and at most 10 years later are offered too (owner's
      // Thai driving licence, 22 Dec 2026: 2028 read as 2018). Asked, never confident (before-issue stays).
      if (issued && options.every(o => o <= issued)) {
        const top = `${+issued.slice(0, 4) + 10}${issued.slice(4)}`;
        for (const o of options.slice()) {
          const y = o.slice(0, 4);
          for (let i = 0; i < 4; i++) for (let d = 0; d <= 9; d++) {
            const y2 = y.slice(0, i) + d + y.slice(i + 1), alt = y2 + o.slice(4);
            if (y2 !== y && alt > issued && alt <= top && realDate(+y2, +o.slice(5, 7), +o.slice(8, 10)) && !options.includes(alt)) {
              options.push(alt); doubts.push('digit');
            }
          }
        }
      }
      if (doubts.length) {
        const passes = o => (!issued || o > issued) && o >= longAgo;
        options = [...new Set(options)].sort((a, b) => passes(b) - passes(a));
      }
      // (0.1.1) a date more than 15 years ago is never suggested as the expiry: a birth date whose label was misread
      // was (owner's Thai driving licence, 21 Dec 2026); it is still listed among the page's dates
      if (options.every(o => o < longAgo)) return false;
      // a date already passed is never a confident answer: a misread birth date always is one (the app asks)
      if (options[0] < todayIso) doubts.push('past');
      if (best.how === 'split') doubts.push('split');   // (1.0.1) put together from apart: always asked
      result.expiry = {
        date: options[0], options, ambiguous: options.length > 1, monthOnly: best.monthOnly,
        source: best.label === 'range-end' ? 'range' : 'label', line: best.line, start: best.start, end: best.end,
        box: boxOf(lines[best.line], best.start, best.end)
      };
      if (doubts.length) result.expiry.doubts = [...new Set(doubts)];
      result.lifelong = false;   // a date was found, so "lifelong" was only part of other text
      return true;
    }
  }

  // Reading a photo: English only first, because the Thai model can turn letters of the machine-readable lines into
  // look-alike Thai letters (F as ห, seen on a printed specimen visa, 21 Dec 2026); then, only if no such lines were
  // found, English and Thai together for the printed labels. recognize(image, langs) is Flatbed's FlatbedOcr.recognize;
  // it takes over the image's memory, so each pass gets its own copy.
  async function fromPhoto(recognize, image, opts) {
    const first = find(await recognize(image.slice(), ['eng']), opts);
    if (first.expiry && first.expiry.source === 'mrz') return first;
    const both = find(await recognize(image.slice(), ['eng', 'tha']), opts);
    // the second pass is used unless only the first found a date (a date worked out from the birthday counts for less
    // than one read from the card)
    return (both.expiry && (both.expiry.source !== 'birthday' || !first.expiry)) || both.lifelong || !first.expiry ? both : first;
  }

  // for the app's "Reading details" (0.1.1): whether a line looks machine-readable and which checks pass; no values
  function mrzCheck(text, today) {
    const c = mrzClean(thaiToAscii(String(text || '')));
    if (!c) return null;
    const t = today ? new Date(today + 'T00:00:00Z') : new Date(), strict = mrzCore(c, t, false), loose = strict ? null : mrzCore(c, t, true);
    return { chars: c.length, fillers: (c.match(/</g) || []).length, both: !!strict, expiryOnly: !!loose };
  }

  return { find, fromPhoto, checkDigit, datesIn, labelsIn, mrzCheck };
})();
if (typeof globalThis !== 'undefined') globalThis.RenewDates = RenewDates;
