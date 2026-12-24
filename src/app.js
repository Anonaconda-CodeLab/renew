/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew app: the screens ----------
   Home (the timeline), adding a card (what kind, then the card's form with its photos), reading the expiry date from
   a photo (with the found date marked, and a question whenever the reading isn't certain), placing a page's corners
   by hand, a card's details, "Renewed", a photo viewer, Settings, About, the manual and Licences.
   The cards are kept by src/store.js in this device's own database. Photos are flattened and redrawn by Flatbed's
   page worker (so they keep none of the camera's hidden data), then passed through Unmarked's cleaner as well; the
   date is read on the device by Flatbed's text recognition and src/dates.js. Nothing leaves the device.
   Everything the person typed is put on the page as text (textContent), never as HTML.
   Parts adapted from Flatbed's app.js (1.0.4): dragging a page's corners, the Licences list, the donation card. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const K = RenewCards, D = RenewDates;
  const MAX_BYTES = 60 * 1024 * 1024;   // same limit as native.js
  const READ_SIDE = 3000, KEEP_SIDE = 2000;   // longest side in pixels: for reading the text, and the photo kept
  const ocrOk = FlatbedOcr.supported();
  const APP_NAME_TXT = '{{APP_NAME}}';
  let store = null, order = 'dmy', seq = 0;
  // the lock (0.3.0; see "the passphrase and locking" below): leaving the app on purpose (camera, pickers, share,
  // Android's settings) doesn't lock it
  let hasPass = false, unlockMs = 0, hiddenAt = 0, awayUntil = 0;
  const AWAY_MS = 60000;
  const goingAway = () => { awayUntil = Date.now() + 10 * 60000; };

  // ---------- small helpers ----------
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const today = () => K.today();
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function fmt(iso) {   // "3 Apr 2027", or "Apr 3, 2027" with month-first dates
    if (!K.isDay(iso)) return '';
    const [y, m, d] = iso.split('-').map(Number);
    return order === 'mdy' ? `${MONTHS[m - 1]} ${d}, ${y}` : `${d} ${MONTHS[m - 1]} ${y}`;
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  // (0.4.4, the owner: be exact) "in 45 days", "in 3 months and 28 days", "in 1 year, 3 months and 28 days",
  // "in 4 years and 3 months" (days left out from two years on), "expired 12 days ago"
  const andList = parts => parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0];
  function spanText(days, expires) {
    const s = K.span(today(), expires);
    if (!s) return plural(days, 'day');
    const parts = [];
    if (s.years) parts.push(plural(s.years, 'year'));
    if (s.months) parts.push(plural(s.months, 'month'));
    if (s.days && s.years < 2) parts.push(plural(s.days, 'day'));
    return andList(parts.length ? parts : [plural(days, 'day')]);
  }
  function until(days, expires, due) {   // due: a 90-day report ("Due in 12 days")
    if (days == null) return '';
    const V = due ? 'Due' : 'Expires';
    if (days === 0) return `${V} today`;
    if (days === 1) return `${V} tomorrow`;
    if (days < 0) return due ? `Overdue by ${plural(-days, 'day')}` : `Expired ${-days === 1 ? 'yesterday' : plural(-days, 'day') + ' ago'}`;
    if (days <= 60) return `${V} in ${plural(days, 'day')}`;
    return `${V} in ${spanText(days, expires)}`;
  }
  const KIND_NAMES = { document: 'Document', insurance: 'Insurance', vehicle: 'Vehicle', renewal: 'Renewal', other: 'Other' };
  const TYPE_NAMES = { passport: 'Passport', visa: 'Visa', id: 'ID card', licence: 'Driving licence', permit: 'Work permit', report90: '90-day report' };
  const kindName = c => c.kind === 'document' && TYPE_NAMES[c.type] ? TYPE_NAMES[c.type] : KIND_NAMES[c.kind] || 'Other';
  const remText = r => r.unit === 'months' ? plural(r.n, 'month') : plural(r.n, 'day');
  const remDays = r => r.unit === 'months' ? r.n * 30.5 : r.n;
  let toastTimer = 0;
  function toast(msg, ms) {
    const t = $('toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms || 4500);
  }
  // a question that needs an answer; resolves true or false
  let askDone = null;
  function ask(text, yes) {
    $('askText').textContent = text; $('askYes').textContent = yes || 'OK'; $('ask').hidden = false; $('askYes').focus();
    return new Promise(ok => { askDone = v => { $('ask').hidden = true; askDone = null; ok(v); }; });
  }
  $('askYes').onclick = () => askDone && askDone(true);
  $('askNo').onclick = () => askDone && askDone(false);
  // the passphrase of a locked backup; resolves the text, or null
  let passDone = null;
  function askPassphrase(text) {
    $('askPassText').textContent = text; $('askPassIn').value = ''; $('askPassErr').textContent = '';
    $('askPassShow').checked = false; $('askPassIn').type = 'password';   // (0.4.1) unticked every time
    $('askPass').hidden = false; $('askPassIn').focus();
    return new Promise(ok => { passDone = v => { $('askPass').hidden = true; passDone = null; ok(v); }; });
  }
  $('askPassForm').addEventListener('submit', e => { e.preventDefault(); if (passDone) passDone($('askPassIn').value); });
  $('askPassNo').onclick = () => passDone && passDone(null);
  $('askPassShow').onchange = () => { $('askPassIn').type = $('askPassShow').checked ? 'text' : 'password'; };
  // (0.3.2) a "please wait" over the whole screen, for the slow steps of backups (the owner: a significant pause after
  // choosing a file, with no sign); null hides it. Paints before the slow step starts.
  async function busy(text) {
    $('busyScreen').hidden = !text;
    if (text) { $('busyText').textContent = text; await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30))); }
  }
  const failed = (what, e) => { console.error(e); toast(`${what}: ${e && e.message || e}`, 7000); };

  // ---------- screens and the Back button ----------
  // a small stack: Back goes to the screen this one was opened from
  const nav = [];
  const leave = { scrEdit: () => closeEdit(), scrRead: () => readBack(), scrCorners: () => true };   // false: stay
  function paint(id) {
    for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== id;
    document.body.dataset.screen = id;
    window.scrollTo(0, 0);
  }
  function go(id) { nav.push(id); paint(id); }
  function swap(id) { nav.pop(); go(id); }
  function home() { if (store && lockedNow()) { showUnlock(); return; } nav.length = 0; go('scrHome'); renderHome(); }
  async function back() {
    const cur = nav[nav.length - 1];
    if (leave[cur] && !(await leave[cur]())) return;
    pop();
  }
  function pop() {
    if (store && lockedNow()) { showUnlock(); return; }   // (0.4.3, CodeRabbit S3) never paint a screen while locked
    nav.pop();
    const to = nav[nav.length - 1] || 'scrHome';
    if (!nav.length) nav.push(to);
    paint(to);
    if (to === 'scrHome') renderHome();
    if (to === 'scrCard' && shown) openCard(shown, true);
  }
  window.renewBack = () => {   // Android Back button: back inside the app; on the home screen, let Android handle it
    if (askDone) { askDone(false); return true; }
    if (passDone) { passDone(null); return true; }
    if (nav[nav.length - 1] === 'scrUnlock') return false;
    if ((nav[nav.length - 1] || 'scrHome') === 'scrHome') return false;
    back();
    return true;
  };
  $('btnHome').onclick = async () => {
    if (store && lockedNow()) return;
    if (ed && !(await closeEdit())) return;
    home();
  };
  $('btnAbout').onclick = () => { if (store && lockedNow()) return; if (nav[nav.length - 1] !== 'scrAbout') go('scrAbout'); };
  // (0.4.3, CodeRabbit T2) the lower "User manual" button too
  for (const [b, s] of [['btnHelp', 'scrHelp'], ['btnHelp2', 'scrHelp'], ['btnLicences', 'scrLicences'], ['btnSettings', 'scrSettings']]) if ($(b)) $(b).onclick = () => go(s);
  for (const b of ['btnAboutBack', 'btnHelpBack', 'btnLicencesBack', 'btnSettingsBack', 'btnCardBack', 'btnAddBack', 'btnPhotoBack', 'btnRenewCancel']) $(b).onclick = back;
  // the list at the top jumps to a licence's text, and each text back to the list (no change to the address); as Flatbed
  $('scrLicences').addEventListener('click', e => {
    const a = e.target.closest('a[data-lic]');
    if (!a) return;
    e.preventDefault();
    const t = $(a.dataset.lic);
    if (!t) return;
    t.scrollIntoView({ block: 'start' });   // straight there: the texts are long, so a smooth scroll takes seconds
    t.focus({ preventScroll: true });       // keyboard and screen-reader users go on from the text (tabindex="-1")
  });

  // ---------- home: the timeline ----------
  const GROUPS = [['overdue', 'Expired'], ['soon', 'Due soon'], ['later', 'Later'], ['nodate', 'No date yet'], ['lifelong', 'Never expires'], ['done', 'No longer needed']];
  const CHIP = { overdue: 'high', soon: 'medium', later: 'ok', nodate: '', lifelong: 'ok', done: '' };
  async function renderHome() {
    if (store && lockedNow()) return;   // (0.4.3, S3)
    if (!store) return;
    const all = await store.cards(), day = today(), q = $('q').value;
    $('intro').hidden = all.length > 0;
    $('searchRow').hidden = all.length < 6 && !q;
    const list = K.timeline(all.filter(c => K.matches(c, q)), day);
    $('noMatch').hidden = !(all.length && !list.length);
    const box = $('timeline'); box.textContent = '';
    for (const [g, title] of GROUPS) {
      const cards = list.filter(c => K.group(c, day) === g);
      if (!cards.length) continue;
      const sec = el('section', 'group g-' + g);
      sec.append(el('h2', '', title));
      const ul = el('ul', 'rows');
      for (const c of cards) {
        const li = el('li'), b = el('button', 'row-card');
        b.type = 'button'; b.dataset.id = c.id;
        const main = el('span', 'rc-main'), name = el('b', '', c.name);
        name.setAttribute('translate', 'no');
        main.append(name, el('small', '', [kindName(c), c.person].filter(Boolean).join(' · ')));
        if (c.person) main.lastChild.setAttribute('translate', 'no');
        const side = el('span', 'rc-side');
        if (g === 'lifelong') side.append(el('small', '', 'No expiry'));
        else if (g === 'done') side.append(el('small', '', 'Not renewing'));
        else if (g === 'nodate') side.append(el('small', '', 'Add a date'));
        else {
          const left = K.daysLeft(c, day);
          side.append(el('span', 'rc-date', fmt(c.expires)));
          const chip = el('span', 'chip ' + CHIP[g]); chip.append(el('i'), el('span', '', short(left, c.expires)));
          side.append(chip);
        }
        b.append(main, side);
        b.onclick = () => openCard(c.id);
        li.append(b); ul.append(li);
      }
      sec.append(ul); box.append(sec);
    }
  }
  // the chip on a row: "12 days ago", "today", "45 days", "3 mo 28 d", "1 yr 3 mo", "4 yr" (1.0.1: the same calendar
  // count as the card page, never rounded up: 118 days was "4 months")
  function short(left, expires) {
    if (left < 0) return -left === 1 ? '1 day ago' : `${-left} days ago`;
    if (left === 0) return 'today';
    if (left <= 60) return plural(left, 'day');
    const s = K.span(today(), expires);
    if (!s) return plural(left, 'day');
    if (!s.years) return `${s.months} mo` + (s.days ? ` ${s.days} d` : '');
    return `${s.years} yr` + (s.months && s.years < 10 ? ` ${s.months} mo` : '');
  }
  $('q').addEventListener('input', () => renderHome());

  // ---------- adding: what kind ----------
  let pending = [];   // photos shared to the app before the kind is chosen
  $('btnAdd').onclick = () => { pending = []; $('addPhotosNote').hidden = true; go('scrAdd'); };
  $('kinds').addEventListener('click', e => {
    const b = e.target.closest('.kind-btn');
    if (!b) return;
    const kind = b.dataset.kind, type = b.dataset.type || '';
    const name = type ? TYPE_NAMES[type] : kind === 'other' ? '' : KIND_NAMES[kind];
    // a 90-day report is due again every 90 days (Renewed then suggests the next date)
    const repeat = type === 'report90' ? { every: 90, unit: 'days' } : null;
    startEdit({ kind, type, name, repeat, reminders: K.defaultReminders(kind === 'document' ? type : '') }, true);
    swap('scrEdit');
    const files = pending; pending = [];
    if (files.length) addPhotos(files); else $('fName').focus();
  });

  // ---------- the card's form ----------
  // ed: the card being edited: its saved form (null for a new one), the photos (kept ones and new ones), the reminders
  let ed = null;
  function startEdit(card, isNew) {
    ed = { id: isNew ? null : card.id, base: isNew ? null : card, photos: [], removed: [], reminders: (card.reminders || []).slice(),
      remTouched: !isNew, history: card.history || [], dirty: false };
    $('editTitle').textContent = isNew ? 'New card' : 'Edit card';
    $('fKind').value = card.kind || 'other';
    $('fType').value = card.type || '';
    $('fName').value = card.name || '';
    $('fPerson').value = card.person || '';
    $('fExpires').value = card.expires || '';
    $('fLifelong').checked = !!card.lifelong;
    $('fIssued').value = card.issued || '';
    $('fRepeat').value = card.repeat ? `${card.repeat.every}:${card.repeat.unit}` : '';
    if (!$('fRepeat').value && card.repeat) $('fRepeat').value = '';
    $('fNumber').value = card.number || '';
    $('fNote').value = card.note || '';
    $('more').open = !isNew && !!(card.issued || card.repeat || card.number || card.note);
    for (const e of ['eName', 'eExpires', 'eIssued']) $(e).textContent = '';
    for (const pid of card.photos || []) ed.photos.push({ pid, url: '', busy: false, turns: 0 });   // (0.4.3, CodeRabbit T3)
    syncForm(); renderReminders(); renderEditPhotos();
    if (!isNew) for (const p of ed.photos) loadKept(p);
  }
  async function loadKept(p) {
    // (0.1.4) the kept copy can be read again ("Read the date from this photo"); reading it doesn't change what is kept
    const mine = ed;   // (0.4.3, CodeRabbit D6) a late result for a form that was left is dropped
    try { const b = await store.photo(mine.id, p.pid); if (ed !== mine) return; if (b) { p.blob = new Blob([b], { type: 'image/jpeg' }); p.key = 'k' + (++seq); p.url = URL.createObjectURL(p.blob); renderEditPhotos(); } }
    catch (e) { if (ed === mine) failed('Could not open a photo', e); }
  }
  function syncForm() {
    const doc = $('fKind').value === 'document', life = $('fLifelong').checked;
    $('fExpiresLbl').textContent = doc && $('fType').value === 'report90' ? 'Due' : 'Expires';
    $('fTypeRow').hidden = !doc;
    $('fExpires').disabled = life;
    $('fRemRow').hidden = life;
    $('fRepeatRow').hidden = life;
    $('btnFromPhoto').hidden = life;
  }
  for (const f of ['fKind', 'fType', 'fLifelong']) $(f).addEventListener('change', () => {
    if (!ed.remTouched) ed.reminders = K.defaultReminders($('fKind').value === 'document' ? $('fType').value : '');
    syncForm(); renderReminders();
  });
  $('editForm').addEventListener('input', () => { if (ed) ed.dirty = true; });
  function renderReminders() {
    const ul = $('fReminders'); ul.textContent = '';
    ed.reminders.sort((a, b) => remDays(b) - remDays(a));
    if (!ed.reminders.length) ul.append(el('li', 'dev-meta', 'No reminders'));
    ed.reminders.forEach((r, i) => {
      const li = el('li', 'chip rem'), x = el('button', 'rem-x', '×');
      x.type = 'button'; x.setAttribute('aria-label', `Remove the reminder ${remText(r)} before`);
      x.onclick = () => { ed.reminders.splice(i, 1); ed.remTouched = ed.dirty = true; renderReminders(); };
      li.append(el('span', '', remText(r)), x); ul.append(li);
    });
  }
  $('btnRemAdd').onclick = () => {
    const n = Math.round(+$('fRemN').value), unit = $('fRemUnit').value;
    if (!(n >= 1 && n <= (unit === 'days' ? 730 : 24))) { toast(unit === 'days' ? 'Between 1 and 730 days.' : 'Between 1 and 24 months.'); return; }
    if (ed.reminders.length >= K.LIMITS.reminders) { toast(`${K.LIMITS.reminders} reminders at most.`); return; }
    if (!ed.reminders.some(r => r.n === n && r.unit === unit)) ed.reminders.push({ n, unit });
    ed.remTouched = ed.dirty = true; renderReminders();
  };
  $('btnRemReset').onclick = () => { ed.reminders = K.defaultReminders($('fKind').value === 'document' ? $('fType').value : ''); ed.remTouched = ed.dirty = true; renderReminders(); };

  // the photos on the form
  function renderEditPhotos() {
    const ul = $('editPhotos'); ul.textContent = '';
    ed.photos.forEach(p => {
      const li = el('li', 'photo'), b = el('button', 'photo-thumb');
      b.type = 'button'; b.setAttribute('aria-label', p.busy ? 'Photo, being prepared' : 'Open the photo');
      if (p.url) { const img = el('img'); img.src = p.url; img.alt = ''; b.append(img); }
      if (p.busy) { const v = el('div', 'busy-veil'); v.append(el('i')); b.append(v); }
      b.onclick = () => { if (!p.busy) openPhoto(p); };
      li.append(b); ul.append(li);
    });
    const n = ed.photos.length;
    $('photoCount').textContent = n ? `${n} of ${K.LIMITS.photos}` : '';
  }
  // web: the file inputs; Android: the phone's own camera app and file picker (native.js)
  const fromInput = input => { const files = Array.from(input.files || []); input.value = ''; if (files.length) addPhotos(files); };
  for (const id of ['fileTake', 'fileChoose', 'fileRead', 'fileRestore']) $(id).addEventListener('click', goingAway);
  $('fileTake').onchange = e => fromInput(e.target);
  $('fileChoose').onchange = e => fromInput(e.target);
  const nativeFiles = list => list.map(f => f.bytes ? new Blob([f.bytes], { type: f.mime || 'image/jpeg' }) : Object.assign(new Blob([]), { tooLarge: f.size }));
  if (NATIVE) {
    for (const b of ['btnTake', 'btnChoose']) $(b).addEventListener('click', goingAway, true);
    $('btnTake').onclick = async () => { try { addPhotos(nativeFiles(await RenewNative.takePhoto())); } catch (e) { failed('Could not take the photo', e); } };
    $('btnChoose').onclick = async () => { try { addPhotos(nativeFiles(await RenewNative.pickFiles('photos'))); } catch (e) { failed('Could not open the photos', e); } };
  }

  // A photo: its page found (or the whole photo when the outline found isn't usable: src/page.js), flattened and read,
  // then redrawn at KEEP_SIDE and cleaned. The photo as taken stays in memory only while the form is open (for placing
  // the corners again) and is never kept or sent.
  // read: read the date even when the form already has one ("From a photo")
  async function addPhotos(blobs, read) {
    const room = K.LIMITS.photos - ed.photos.length;
    if (blobs.length > room) toast(room ? `A card can have ${K.LIMITS.photos} photos: only the first ${room} were added.` : `A card can have ${K.LIMITS.photos} photos at most.`);
    const added = [];
    for (const blob of blobs.slice(0, Math.max(0, room))) {
      if (blob.tooLarge || blob.size > MAX_BYTES) { toast('That photo is too large (over 60 MB).'); continue; }
      const p = { pid: null, key: 'p' + (++seq), blob, url: '', busy: true, turns: 0 };
      ed.photos.push(p); added.push(p);
    }
    if (!added.length) return;
    ed.dirty = true; renderEditPhotos();
    // read the date straight away when the card has none yet
    const reading = !!read || (!$('fExpires').value && !$('fLifelong').checked);
    if (reading) openRead(added[0], true);
    const mine = ed;   // (0.4.3, CodeRabbit D6) the form these photos belong to
    for (const p of added) {
      try {
        await findPage(p);
        await develop(p, reading);
      } catch (e) {
        if (ed !== mine) return;
        const at = ed.photos.indexOf(p);
        if (at >= 0) ed.photos.splice(at, 1);
        if (reading && rd && rd.p === p) { readFailed(e); }
        else failed('Could not use the photo', e);
      }
      if (ed !== mine) return;
      renderEditPhotos();
    }
    if (reading && rd && added.length > 1 && !(rd.p.read && rd.p.read.expiry)) {
      // several photos at once (both sides of a card): show the one where a date was found
      const better = added.find(p => p.read && (p.read.expiry || p.read.lifelong));
      if (better && better !== rd.p) showRead(better);
    }
  }
  // the page in the photo (src/page.js refuses outlines that make no sense: then the whole photo)
  async function findPage(p) {
    const d = await FlatbedWork.detect(p.key, p.blob);
    Object.assign(p, { w: d.w, h: d.h, found: !!d.quad && RenewPage.usable(d.quad, d.w, d.h) });
    p.quad = p.found ? d.quad : RenewPage.whole(d.w, d.h);
  }
  // read a photo's date: shown at once if it was read already, else read now (a kept photo: its page found first)
  function readPhoto(p) {
    if (p.read && !p.busy) { openRead(p, false); return; }   // (1.0.1, A2) still reading: wait for the newest reading
    if (p.busy) { openRead(p, true); return; }
    openRead(p, true);
    (p.quad ? Promise.resolve() : findPage(p)).then(() => develop(p, true)).catch(readFailed);
  }
  // flatten, read (with withText), redraw and clean. (1.0.1, CodeRabbit B3) A failure anywhere leaves the photo no
  // longer busy, so reopening it shows its reading (or reads again) instead of waiting for work that has stopped.
  async function develop(p, withText) {
    try { return await developNow(p, withText); }
    catch (e) { p.busy = false; if (ed) renderEditPhotos(); throw e; }
  }
  async function developNow(p, withText) {
    p.busy = true; if (ed) renderEditPhotos();
    if (rd && rd.p === p) readBusy(true);
    const look = { quad: p.quad, turns: p.turns, mode: 'enhanced', strength: 0, flip: false };
    let skew = 'auto';
    p.read = null;
    if (withText && ocrOk) {
      let g = await FlatbedWork.render(p.key, p.blob, Object.assign({}, look, { skew, maxSide: READ_SIDE, out: 'pgm' }));
      skew = g.skew;
      // (1.0.1) a small picture (a small photo, or a tight crop) is enlarged before it is read
      const big = RenewPage.enlarge(g.pgm);
      if (big) g = Object.assign({}, g, big);
      if (rd && rd.p === p) $('readMsg').textContent = 'Reading the text on this device. The first time takes longest.';
      // each pass's output is kept for "Reading details" (src/report.js) while the form is open
      const passes = [];
      // (0.1.6: the 0.1.5 second reading "without brightening" is gone: the page worker makes the same greyscale picture
      // for reading whatever the look, so it read the very same picture again)
      const readAt = async (gg, keep) => { if (!keep) passes.length = 0; return D.fromPhoto(async (img, langs) => { const o = await FlatbedOcr.recognize(img, langs); passes.push({ langs, out: o, half: !!keep }); return o; }, gg.pgm, { order, today: today(), rule: thaiLicence() ? 'th-licence' : '' }); };
      p.read = await readAt(g);
      // (0.1.4) nothing found: the photo may be turned (a card photographed sideways the other way, or upside down: the
      // owner's licence, 22 Dec 2026). Each of the four ways round is read once, smaller and in English only, and the
      // one with clearly the most readable words is read properly. Once per photo; "Turn" on the reading screen after.
      if (!p.read.expiry && !p.read.lifelong && !p.probed) {
        p.probed = true;
        if (rd && rd.p === p) $('readMsg').textContent = 'No date yet: checking whether the photo is turned.';
        const scores = [];
        for (let t = 0; t < 4; t++) {
          const s = await FlatbedWork.render(p.key, p.blob, Object.assign({}, look, { turns: t, skew: 'auto', maxSide: 1600, out: 'pgm' }));
          scores.push(RenewPage.textScore(await FlatbedOcr.recognize(s.pgm, ['eng'])));
        }
        const t = RenewPage.bestTurn(scores, p.turns);
        if (t !== p.turns) {
          p.turns = t; look.turns = t;
          if (rd && rd.p === p) $('readMsg').textContent = 'The photo was turned: reading it the right way up.';
          g = await FlatbedWork.render(p.key, p.blob, Object.assign({}, look, { skew: 'auto', maxSide: READ_SIDE, out: 'pgm' }));
          skew = g.skew;
          const big2 = RenewPage.enlarge(g.pgm);
          if (big2) g = Object.assign({}, g, big2);
          p.read = await readAt(g);
        }
      }
      // (1.0.1, operations) still nothing: read once more at half size, which catches large print (the year on a Thai
      // insurance sticker is printed far larger than the day and month, and is missed at full size). Only after a
      // failed reading; "Type it myself" stays available meanwhile. Its details are added to the first reading's.
      if (!p.read.expiry && !p.read.lifelong) {
        if (rd && rd.p === p) $('readMsg').textContent = 'Trying again…';
        // (1.0.1, CodeRabbit U1, B2) optional: if it fails or takes over 20 seconds, the first reading stands
        let h = null;
        const r2 = await RenewPage.retry(p.read, async () => {
          const half = Math.max(600, Math.round(Math.max(g.w, g.h) / 2));
          h = await FlatbedWork.render(p.key, p.blob, Object.assign({}, look, { skew, maxSide: half, out: 'pgm' }));
          return Math.max(h.w, h.h) < Math.max(g.w, g.h) ? readAt(h, true) : null;
        }, 20000);
        p.read = r2.read;
        if (r2.used) g = h;
      }
      p.readW = g.w; p.readH = g.h;
      p.report = RenewReport.make({ version: '{{VERSION}}', photo: { w: p.w, h: p.h }, found: p.found, page: { w: g.w, h: g.h }, skew: g.skew, turns: p.turns, passes, result: p.read, today: today() });
      ocrIdle();
    }
    const j = await FlatbedWork.render(p.key, p.blob, Object.assign({}, look, { skew, maxSide: KEEP_SIDE, out: 'jpeg', quality: 0.85 }));
    // a new photo gets the watermark before it is kept (a kept one already has it, and isn't kept again)
    const clean = await UnmarkedClean.clean(p.pid ? new Uint8Array(await j.blob.arrayBuffer()) : await watermark(j.blob));
    p.bytes = clean.bytes; p.jw = j.w; p.jh = j.h;
    if (p.url) URL.revokeObjectURL(p.url);
    p.url = URL.createObjectURL(new Blob([p.bytes], { type: 'image/jpeg' }));
    p.busy = false;
    if (ed) renderEditPhotos();
    if (rd && rd.p === p) showRead(p);
  }
  // the card being edited is a driving licence: Thai ones expire on the holder's birthday (dates.js, 0.1.5)
  const thaiLicence = () => !!ed && $('fKind').value === 'document' && $('fType').value === 'licence';
  // (0.1.5, owner's decision 22 Dec 2026) every kept photo carries "RENEW · NOT A VALID COPY" in light diagonal rows
  // across the whole picture, so a copy that gets out (from a backup, or the phone) can't be passed off as the document.
  // Drawn after the date is read, so the reading isn't affected. Readable on screen; shows on any print or copy.
  const MARK = 'RENEW · NOT A VALID COPY · ';
  async function watermark(blob) {
    const bmp = await createImageBitmap(blob), c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d'), W = c.width, H = c.height, size = Math.max(14, Math.round(Math.max(W, H) / 26));
    g.drawImage(bmp, 0, 0); bmp.close && bmp.close();
    g.save(); g.translate(W / 2, H / 2); g.rotate(-Math.PI / 7);
    g.font = `700 ${size}px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`;
    g.textBaseline = 'middle'; g.lineJoin = 'round';
    // light, with no outline: the text under it stays dark enough to read (and to be read again by Renew)
    const tw = g.measureText(MARK).width, half = Math.hypot(W, H) / 2 + tw, step = size * 4.5;
    g.fillStyle = 'rgba(150,20,50,.22)';
    for (let k = 0, y = -half; y <= half; y += step, k++) {
      for (let x = -half - (k % 2) * tw / 2; x <= half; x += tw) g.fillText(MARK, x, y);
    }
    g.restore();
    const out = await new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('The photo could not be saved.')), 'image/jpeg', 0.85));
    c.width = c.height = 0;
    return new Uint8Array(await out.arrayBuffer());
  }
  // the text recognition engine takes a lot of memory: stopped a minute after the last reading
  let ocrTimer = 0;
  const ocrIdle = () => { clearTimeout(ocrTimer); ocrTimer = setTimeout(() => FlatbedOcr.stop(), 60000); };

  // saving the form
  $('editForm').addEventListener('submit', async e => {
    e.preventDefault();
    if (ed.photos.some(p => p.busy)) { toast('Wait a moment: a photo is still being prepared.'); return; }
    const rep = $('fRepeat').value.split(':');
    const input = {
      id: ed.id || undefined, kind: $('fKind').value, type: $('fType').value, name: $('fName').value, person: $('fPerson').value,
      expires: $('fExpires').value || null, issued: $('fIssued').value || null, lifelong: $('fLifelong').checked,
      repeat: rep[0] ? { every: +rep[0], unit: rep[1] } : null, reminders: ed.reminders, history: ed.history,
      number: $('fNumber').value, note: $('fNote').value
    };
    const errs = { eName: '', eExpires: '', eIssued: '' };
    try {
      const { card, problems } = await store.save(input);
      if (problems.length) {
        if (problems.includes('name')) errs.eName = 'Give the card a name.';
        if (problems.includes('expires')) errs.eExpires = 'That date isn\'t valid.';
        if (problems.includes('expires-before-issued')) errs.eExpires = 'The expiry date has to come after the issue date.';
        if (problems.includes('issued')) errs.eIssued = 'That date isn\'t valid.';
        for (const [k, v] of Object.entries(errs)) $(k).textContent = v;
        if (errs.eIssued || (problems.includes('expires-before-issued'))) $('more').open = errs.eIssued ? true : $('more').open;
        (errs.eName ? $('fName') : errs.eExpires ? $('fExpires') : $('fIssued')).focus();
        return;
      }
      // (0.4.3, CodeRabbit D5) the card exists now: a retry after a failed photo saves this card again, not a new one
      if (ed.isNew === undefined) ed.isNew = !ed.id;
      ed.id = card.id;
      for (const pid of ed.removed) await store.removePhoto(card.id, pid);
      ed.removed = [];
      for (const p of ed.photos) if (!p.pid && p.bytes) p.pid = await store.addPhoto(card.id, p.bytes);
      const isNew = ed.isNew;
      dropEdit();
      syncReminders(); askNotifyOnce(card);
      if (isNew) countUse();
      toast(isNew ? 'Card added.' : 'Saved.');
      nav.length = 0; nav.push('scrHome');
      openCard(card.id);
    } catch (err) { failed('Could not save the card', err); }
  });
  $('btnEditCancel').onclick = back;
  // leaving the form: ask first when something was changed; force: leave without asking (true when left)
  async function closeEdit(force) {
    if (!ed) return true;
    if (!force && ed.dirty && !(await ask('Leave without saving? The changes are lost.', 'Leave'))) return false;
    dropEdit();
    return true;
  }
  function dropEdit() {
    if (!ed) return;
    for (const p of ed.photos) { if (p.url) URL.revokeObjectURL(p.url); if (p.key) FlatbedWork.forget(p.key); }
    if (cn) { URL.revokeObjectURL(cn.url); cn = null; }
    ed = null; rd = null;
  }

  // ---------- reading the date ----------
  // rd: the photo being read, and what was chosen
  let rd = null;
  function openRead(p, busy) {
    rd = { p, choice: null };
    go('scrRead');
    $('readTitle').textContent = 'Reading the date…';
    $('readMsg').textContent = ocrOk ? 'Finding the page in the photo.' : '';
    $('readImg').removeAttribute('src');
    for (const b of ['btnReadUse', 'btnReadLifelong', 'btnReadCorners', 'btnReadTurn']) $(b).hidden = true;
    $('readChoices').hidden = true; $('readBox').hidden = true; $('readDetails').hidden = true; $('readDate').hidden = true;
    readBusy(!!busy);
    if (!busy) showRead(p);
  }
  const readBusy = on => { $('readBusy').hidden = !on; $('btnReadSkip').disabled = false; };
  function readFailed(e) {
    readBusy(false);
    $('readTitle').textContent = 'This photo can\'t be used';
    $('readMsg').textContent = e && e.message || String(e);
  }
  function showRead(p) {
    rd.p = p; rd.choice = null;
    rd.read = p.read;   // (1.0.1, CodeRabbit A2) what "Use this date" takes everything from
    readBusy(false);
    $('readImg').classList.remove('turning');
    $('readImg').src = p.url;
    const r = p.read, opts = $('readOptions'); opts.textContent = '';
    const box = $('readBox'); box.hidden = true;
    $('btnReadCorners').hidden = false;
    $('btnReadTurn').hidden = !p.blob;
    $('btnReadLifelong').hidden = true;
    let title, msg = '', legend = '', choices = [];
    if (!ocrOk) { title = 'Reading needs a newer browser'; msg = 'This browser can\'t run the text recognition. Type the date yourself.'; }
    else if (r && r.expiry) {
      const x = r.expiry, doubts = x.doubts || [];
      choices = x.options.map(o => ({ date: o }));
      if (x.box && p.readW) {   // mark where the date is on the page
        const k = 100 / p.readW, kh = 100 / p.readH;
        Object.assign(box.style, { left: x.box.x * k + '%', top: x.box.y * kh + '%', width: x.box.w * k + '%', height: x.box.h * kh + '%' });
        box.hidden = false;
      }
      const where = x.source !== 'mrz' ? 'next to its label' : x.printed
        ? 'as printed on the page (marked); the machine-readable lines at the bottom say the same'
        : 'in the machine-readable lines at the bottom (marked), which carry their own check digits';
      if (x.source === 'birthday') {
        // (0.1.5) worked out from the birth date on a Thai driving licence: always a question
        title = doubts.includes('year-unknown') ? 'Which year does it expire?' : 'Is this the expiry date?';
        msg = doubts.includes('year-unknown')
          ? 'The expiry date couldn\'t be read. Thai driving licences expire on the holder\'s birthday: pick the year printed on the card. The hologram often covers the year: tilt the card in the light to read it.'
          : 'The expiry date couldn\'t be read, so Renew worked it out: Thai driving licences expire on the holder\'s birthday, five years after they\'re issued (two for a temporary licence). Pick the one printed on the card. The hologram often covers the year: tilt the card in the light to read it.';
        legend = doubts.includes('year-unknown') ? 'The card expires on' : 'The expiry date is';
      } else if (doubts.includes('birthday')) {
        title = 'Which date is it?';
        msg = 'Thai driving licences expire on the holder\'s birthday, and the date read doesn\'t fall on it, so part of it was probably misread. Pick the one that matches the card.';
        legend = 'The expiry date is';
      } else if (choices.length === 1 && doubts.length) {
        // one reading, but not a certain one (0.1.1): the person confirms it with a tap
        title = 'Is this the expiry date?';
        msg = (doubts.includes('mrz-check') ? 'Part of the machine-readable lines was misread, so check this date against the paper. ' : '') +
          (doubts.includes('split') ? 'The year is printed apart from the day and month (larger, or on its own line), so check that they belong together. ' : '') +
          (doubts.includes('past') ? `${fmt(x.date)} has already passed. If the document has expired, choose it; if not, it was probably misread (a birth or issue date), so type the date yourself.` : '');
        legend = 'The expiry date is';
      } else if (choices.length === 1) {
        title = 'Expiry date found';
        msg = `${fmt(x.date)}, ${where}.` + (x.birthday ? ' It falls on the holder\'s birthday, as on every Thai driving licence.' : '') + (x.monthOnly ? ' Only the month is printed, so the last day of the month is used.' : '') + ' Check it against the paper.';
      } else {
        title = 'Which date is it?';
        msg = doubts.includes('year') || doubts.includes('twins-differ')
          ? 'The dates printed on this card don\'t agree with each other (one of them was probably misread). Pick the one that matches the paper.'
          : doubts.includes('before-issue') ? 'The date read comes before the issue date, so a digit was probably misread. Pick the one that matches the paper.'
          : doubts.includes('past') ? 'This date can be read two ways, and it has already passed. Pick the one that matches the paper, or type it yourself.'
          : 'This date can be read with the day first or the month first. Pick the one that matches the paper.';
        legend = 'The expiry date is';
      }
      if (choices.length === 1 && !doubts.length) rd.choice = choices[0].date;
    } else if (r && r.lifelong) {
      title = 'It never expires?'; msg = 'The page seems to say it is valid for life. If so, choose "Never expires".';
      $('btnReadLifelong').hidden = false;
    } else {
      title = 'No expiry date found';
      choices = r ? r.candidates.filter((c, i, a) => a.findIndex(o => o.date === c.date) === i).slice(0, 6).map(c => ({ date: c.date, label: c.label })) : [];
      msg = choices.length ? 'These dates are on the page. If one is the expiry date, pick it; or type it yourself.' : 'Try a sharper photo with the paper filling most of it, adjust the page, or type the date yourself.';
      legend = 'Dates on the page';
    }
    // (0.1.3) the paper's edges weren't found and the reading isn't certain: cropping to the paper helps a lot (owner's
    // licence, 22 Dec 2026: unreadable on the whole photo, read after placing the corners)
    const cropHint = ocrOk && !p.found && !rd.choice;
    if (cropHint) msg += ' Renew couldn\'t find the edges of the paper, so it read the whole photo. Tap "Adjust the page" and drag the corners onto the paper: it reads much better. Next time, hold the phone sideways for a card so it fills the photo, on a plain surface of a different colour from the paper (dark for a light card).';
    $('btnReadCorners').classList.toggle('primary', cropHint);
    $('readTitle').textContent = title;
    $('readMsg').textContent = msg;
    $('readDetails').hidden = !p.report; $('readReport').textContent = p.report || '';
    $('readLegend').textContent = legend;
    $('readChoices').hidden = !(choices.length > 1 || (choices.length && !rd.choice));
    for (const c of choices) {
      const l = el('label', 'check'), i = el('input'), s = el('span');
      i.type = 'radio'; i.name = 'readPick'; i.value = c.date;
      i.onchange = () => { rd.choice = c.date; $('btnReadUse').hidden = false; $('readDate').hidden = false; $('readDate').textContent = `Expires ${fmt(c.date)}`; };
      s.append(el('b', '', fmt(c.date)));
      if (c.label) s.append(el('small', '', { issue: 'Issue date', expiry: 'Expiry', period: 'Period', 'range-end': 'End of a period' }[c.label] || ''));
      l.append(i, s); opts.append(l);
    }
    $('btnReadUse').hidden = !rd.choice;
    // (0.1.2) the date itself, large, just above the buttons: on a tall photo the sentence at the top had scrolled
    // out of sight by the time the person reached "Use this date" (owner's passport, 22 Dec 2026)
    $('readDate').hidden = !rd.choice;
    $('readDate').textContent = rd.choice ? `Expires ${fmt(rd.choice)}` : '';
  }
  $('btnReadUse').onclick = () => {
    if (!rd || !rd.choice) return;
    $('fExpires').value = rd.choice; $('fLifelong').checked = false; $('eExpires').textContent = '';
    // an issue date read from the same page, when the form has none
    // (1.0.1, CodeRabbit A1, A2) never a date put together from apart, and always from the reading on screen
    const shown = rd.read;
    const iss = shown && shown.candidates.filter(c => c.label === 'issue' && c.options.length === 1 && !c.split && c.date < rd.choice).pop();
    if (iss && !$('fIssued').value) $('fIssued').value = iss.date;
    // a passport's or visa's kind from its machine-readable lines, when the form doesn't say
    const x = shown && shown.expiry;
    if (x && x.kind && TYPE_NAMES[x.kind] && $('fKind').value === 'document' && !$('fType').value) $('fType').value = x.kind;
    ed.dirty = true; syncForm(); rd = null; pop();
    toast(`Expiry date set: ${fmt($('fExpires').value)}.`);
  };
  $('btnReadLifelong').onclick = () => { $('fLifelong').checked = true; ed.dirty = true; syncForm(); renderReminders(); rd = null; pop(); };
  $('btnReadSkip').onclick = () => { rd = null; pop(); $('fExpires').focus(); };
  $('btnReadCorners').onclick = () => openCorners(rd.p);
  // turn the photo a quarter to the right and read it again (the corners turn with it)
  // (0.2.0) the picture turns on screen at once; the new reading follows behind it
  $('btnReadTurn').onclick = () => {
    if (!rd || !rd.p.blob) return;
    rd.p.turns = (rd.p.turns + 1) % 4; rd.p.probed = true;
    $('readImg').classList.add('turning');
    openReadAgain(rd.p);
  };
  $('btnCopyReport').onclick = async () => {
    const t = $('readReport').textContent;
    try { await navigator.clipboard.writeText(t); toast('Copied. Paste it into your message.'); }
    catch (e) { const sel = getSelection(), rg = document.createRange(); rg.selectNodeContents($('readReport')); sel.removeAllRanges(); sel.addRange(rg); toast('Select-all done: copy it with your phone\'s Copy.'); }
  };
  // "From a photo" beside the date: a photo added in this visit to the form is read (kept photos are only the redrawn
  // copy, so they aren't read again); without one, a photo is taken (Android: the phone's camera app) or chosen (in a
  // browser, phones offer the camera there too), added to the card and read
  $('btnFromPhoto').onclick = async () => {
    const added = ed.photos.filter(x => !x.pid);   // photos added in this visit; kept ones are read from the viewer
    const p = added.find(x => x.read && x.read.expiry) || added.find(x => x.read) || added.find(x => x.blob && !x.busy);
    if (p) { readPhoto(p); return; }
    goingAway();
    if (!NATIVE) { $('fileRead').click(); return; }
    try { const got = nativeFiles(await RenewNative.takePhoto()); if (got.length) addPhotos(got, true); } catch (e) { failed('Could not take the photo', e); }
  };
  $('fileRead').onchange = e => { const files = Array.from(e.target.files || []); e.target.value = ''; if (files.length) addPhotos(files, true); };
  async function readBack() { rd = null; return true; }

  // ---------- placing the corners ----------
  // over the photo as taken; a finger near a corner moves the nearest one (the photo itself ignores touches)
  let cn = null;
  const handles = Array.from(document.querySelectorAll('#cornerStage .handle'));
  function openCorners(p) {
    if (!p.blob) return;
    cn = { p, quad: p.quad.map(q => q.slice()), url: URL.createObjectURL(p.blob), drag: -1 };
    $('cornerImg').onload = placeHandles;
    $('cornerImg').src = cn.url;
    go('scrCorners');
  }
  function frame() {
    const img = $('cornerImg'), st = $('cornerStage').getBoundingClientRect(), r = img.getBoundingClientRect();
    return { x: r.left - st.left, y: r.top - st.top, k: r.width / cn.p.w };
  }
  function placeHandles() {
    if (!cn) return;
    const f = frame(), pts = cn.quad.map(([x, y]) => [f.x + x * f.k, f.y + y * f.k]);
    handles.forEach((h, i) => { h.style.left = pts[i][0] + 'px'; h.style.top = pts[i][1] + 'px'; });
    $('cropPoly').setAttribute('points', pts.map(p => p.join(',')).join(' '));
  }
  window.addEventListener('resize', () => { if (cn) placeHandles(); });
  // the whole screen listens, so a corner on the photo's edge can be caught by a finger just outside the photo
  const stage = $('cornerStage'), grab = $('scrCorners');
  grab.addEventListener('pointerdown', e => {
    if (!cn || e.target.closest('.acts-row')) return;
    const st = stage.getBoundingClientRect(), f = frame(), x = e.clientX - st.left, y = e.clientY - st.top;
    let best = -1, bd = 60;
    cn.quad.forEach(([qx, qy], i) => { const d = Math.hypot(f.x + qx * f.k - x, f.y + qy * f.k - y); if (d < bd) { bd = d; best = i; } });
    if (best < 0) return;
    cn.drag = best; cn.off = [f.x + cn.quad[best][0] * f.k - x, f.y + cn.quad[best][1] * f.k - y];
    grab.setPointerCapture(e.pointerId); e.preventDefault();
  });
  grab.addEventListener('pointermove', e => {
    if (!cn || cn.drag < 0) return;
    const st = stage.getBoundingClientRect(), f = frame();
    const x = (e.clientX - st.left + cn.off[0] - f.x) / f.k, y = (e.clientY - st.top + cn.off[1] - f.y) / f.k;
    cn.quad[cn.drag] = [Math.max(0, Math.min(cn.p.w, x)), Math.max(0, Math.min(cn.p.h, y))];
    placeHandles();
  });
  const endDrag = () => { if (cn) cn.drag = -1; };
  grab.addEventListener('pointerup', endDrag); grab.addEventListener('pointercancel', endDrag);
  handles.forEach((h, i) => h.addEventListener('keydown', e => {   // keyboard: arrow keys move the corner
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d || !cn) return;
    e.preventDefault();
    const step = (e.shiftKey ? 40 : 8) / frame().k;
    cn.quad[i] = [Math.max(0, Math.min(cn.p.w, cn.quad[i][0] + d[0] * step)), Math.max(0, Math.min(cn.p.h, cn.quad[i][1] + d[1] * step))];
    placeHandles();
  }));
  function cornersDone(quad) {
    const p = cn.p;
    if (!RenewPage.usable(quad, p.w, p.h)) { toast('Those corners don\'t make a page. Drag each one onto a corner of the paper.'); return; }
    URL.revokeObjectURL(cn.url); cn = null;
    p.quad = quad;
    pop();   // back to the reading
    openReadAgain(p);
  }
  function openReadAgain(p) {
    $('readTitle').textContent = 'Reading the date…'; $('readMsg').textContent = ''; $('readChoices').hidden = true; $('readBox').hidden = true; $('readDate').hidden = true;
    for (const b of ['btnReadUse', 'btnReadLifelong', 'btnReadCorners', 'btnReadTurn']) $(b).hidden = true;
    readBusy(true);
    develop(p, true).catch(readFailed);
  }
  $('btnCornersDone').onclick = () => { if (cn) cornersDone(cn.quad); };
  $('btnCornersWhole').onclick = () => { if (cn) cornersDone(RenewPage.whole(cn.p.w, cn.p.h)); };
  leave.scrCorners = async () => { if (cn) { URL.revokeObjectURL(cn.url); cn = null; } return true; };

  // ---------- a card ----------
  let shown = null, shownUrls = [], cardReq = 0;
  async function openCard(id, again) {
    const req = ++cardReq;
    let c;
    try { c = await store.card(id); } catch (e) { if (req === cardReq && !lockedNow()) failed('Could not open the card', e); return; }
    // (0.4.3, CodeRabbit S2) locked meanwhile, or another card asked for: the result is dropped
    if (req !== cardReq || lockedNow()) return;
    if (!c) { home(); return; }
    shown = id;
    if (!again) go('scrCard');
    const day = today(), g = K.group(c, day), left = K.daysLeft(c, day);
    $('dName').textContent = c.name;
    $('dKind').textContent = [kindName(c), c.person].filter(Boolean).join(' · ');
    const chip = $('dChip'); chip.className = 'chip ' + CHIP[g]; chip.lastChild.textContent = GROUPS.find(x => x[0] === g)[1];
    $('dCount').textContent = g === 'done' ? `Not renewing${c.expires ? ` (${c.expires < day ? 'expired' : 'expires'} ${fmt(c.expires)})` : ''}` : g === 'lifelong' ? 'Never expires' : g === 'nodate' ? 'No expiry date yet: use Edit to add it.' : until(left, c.expires, c.type === 'report90');
    $('dCount').className = 'countdown ' + g;
    const facts = [];
    if (c.expires) facts.push([c.type === 'report90' ? 'Due' : 'Expires', fmt(c.expires)]);
    if (c.issued) facts.push(['Issued', fmt(c.issued)]);
    if (c.repeat) facts.push(['Repeats', `Every ${c.repeat.every === 1 ? c.repeat.unit.slice(0, -1) : plural(c.repeat.every, c.repeat.unit.slice(0, -1))}`]);
    if (c.type === 'report90') facts.push(['Note', 'You can report from 15 days before the due date to 7 days after. Your receipt shows the next date.']);
    const next = K.nextReminder(c, day);
    if (c.expires && !c.lifelong) facts.push(['Reminders', c.reminders.length ? c.reminders.map(remText).join(', ') + ' before' + (next ? ` (next: ${fmt(next)})` : '') : 'None']);
    if (c.history.length) facts.push(['Earlier expiry dates', c.history.slice().reverse().map(h => fmt(h.expires)).join(', ')]);
    fill($('dFacts'), facts);
    const priv = [];
    if (c.number) priv.push(['Number', c.number, true]);
    if (c.note) priv.push(['Note', c.note, true]);
    fill($('dPrivFacts'), priv); $('dPrivate').hidden = !priv.length;
    $('btnRenewed').hidden = c.lifelong;
    $('btnDone').hidden = g !== 'overdue';
    $('btnUndone').hidden = g !== 'done';
    // photos
    for (const u of shownUrls) URL.revokeObjectURL(u);
    shownUrls = [];
    const ul = $('dPhotos'); ul.textContent = '';
    for (const pid of c.photos) {
      const li = el('li', 'photo'), b = el('button', 'photo-thumb');
      b.type = 'button'; b.setAttribute('aria-label', 'Open the photo');
      li.append(b); ul.append(li);
      store.photo(id, pid).then(bytes => {
        if (!bytes) return;
        const u = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })); shownUrls.push(u);
        const img = el('img'); img.src = u; img.alt = ''; b.append(img);
        b.onclick = () => openPhoto({ url: u });
      }).catch(e => failed('Could not open a photo', e));
    }
  }
  function fill(dl, rows) {
    dl.textContent = '';
    for (const [k, v, mine] of rows) { const dd = el('dd', mine ? 'mine' : '', v); if (mine) dd.setAttribute('translate', 'no'); dl.append(el('dt', '', k), dd); }
  }
  $('btnEdit').onclick = async () => {
    const req = ++cardReq;
    try {
      const c = await store.card(shown);
      if (req !== cardReq || lockedNow() || !c) return;   // (0.4.3, S2)
      startEdit(c, false); go('scrEdit');
    } catch (e) { if (req === cardReq && !lockedNow()) failed('Could not open the card', e); }
  };
  $('btnDelete').onclick = async () => {
    const c = (await store.cards()).find(x => x.id === shown);
    if (!c || !(await ask(`Delete "${c.name}" and its photos from this device? This can't be undone.`, 'Delete'))) return;
    try { await store.remove(shown); shown = null; toast('Card deleted.'); syncReminders(); home(); } catch (e) { failed('Could not delete the card', e); }
  };

  // ---------- "Not renewing" (0.3.0): no more reminders; the card moves to "No longer needed" ----------
  async function setDone(v) {
    try {
      const c = await store.card(shown);
      const { problems } = await store.save(Object.assign({}, c, { done: v }));
      if (problems.length) throw new Error(problems.join(', '));
      syncReminders();
      toast(v ? 'No more reminders for this card. It\'s under "No longer needed".' : 'Reminders are back on for this card.');
      openCard(shown, true);
    } catch (e) { failed('Could not save', e); }
  }
  $('btnDone').onclick = async () => { if (await ask('Not renewing this? Renew stops reminding you about it and keeps it under "No longer needed".', 'Not renewing')) setDone(true); };
  $('btnUndone').onclick = () => setDone(false);

  // ---------- renewed ----------
  $('btnRenewed').onclick = async () => {
    const c = (await store.cards()).find(x => x.id === shown);
    if (!c) return;
    $('rExpires').value = K.nextByRepeat(c, today()) || '';
    $('rExpires').min = c.expires ? K.addDays(c.expires, 1) : '1900-01-01';
    $('eRenew').textContent = '';
    $('rLbl').textContent = c.type === 'report90' ? 'Next report due' : 'New expiry date';
    $('renewMsg').textContent = c.type === 'report90'
      ? `This report was due on ${fmt(c.expires)}. When is the next one due? Your receipt shows the date; ${APP_NAME_TXT} suggests 90 days later.`
      : c.expires ? `It expired, or expires, on ${fmt(c.expires)}. When does the new one expire?` : 'When does the new one expire?';
    go('scrRenew');
    $('rExpires').focus();
  };
  $('btnRenewSave').onclick = async () => {
    try {
      const c = await store.card(shown), v = $('rExpires').value;
      if (!K.isDay(v)) { $('eRenew').textContent = 'Enter the new date.'; return; }
      let r;
      try { r = K.renew(c, v, today()); } catch (e) { $('eRenew').textContent = e.message === 'expires' ? 'That date isn\'t valid.' : e.message; return; }
      const { problems } = await store.save(r);
      if (problems.length) { $('eRenew').textContent = 'That date isn\'t valid.'; return; }
      countUse(); syncReminders();
      toast(`Renewed: now ${c.type === 'report90' ? 'due' : 'expires'} ${fmt(v)}. If you added it to a calendar, add it again to update it there.`, 7000);
      pop();
    } catch (e) { failed('Could not save', e); }
  };

  // ---------- photo viewer ----------
  let viewing = null;
  function openPhoto(p) {
    viewing = p;
    $('photoImg').src = p.url;
    const editing = !!ed && ed.photos.includes(p);
    $('btnPhotoDelete').hidden = !editing;
    $('btnPhotoRead').hidden = !editing || !p.blob || !ocrOk || $('fLifelong').checked;
    go('scrPhoto');
  }
  $('btnPhotoRead').onclick = () => { const p = viewing; if (!p) return; viewing = null; pop(); readPhoto(p); };
  $('btnPhotoDelete').onclick = async () => {
    if (!ed || !viewing || !(await ask('Remove this photo from the card? (It is removed when you save.)', 'Remove'))) return;
    const p = viewing, i = ed.photos.indexOf(p);
    if (i >= 0) ed.photos.splice(i, 1);
    if (p.pid) ed.removed.push(p.pid);
    if (p.key) FlatbedWork.forget(p.key);
    ed.dirty = true; viewing = null; renderEditPhotos(); pop();
  };

  // ---------- settings ----------
  for (const r of document.querySelectorAll('input[name="order"]')) r.addEventListener('change', async () => {
    order = r.value;
    try { await store.setSetting('order', order); } catch (e) { failed('Could not save the setting', e); }
  });

  const defaultOrder = () => /^en-US\b/i.test(navigator.language || '') ? 'mdy' : 'dmy';
  // ---------- the passphrase and locking (0.3.0, step 6; src/crypto.js, src/store.js, src/pass.js) ----------
  // With a passphrase, numbers, notes, photos and backups are encrypted; names and dates stay readable on the device so
  // the reminders work while Renew is locked. Renew opens locked and locks itself a minute after it was left, except
  // while the camera, a file picker, the share menu or Android's settings are open for it (awayUntil).
  RenewPass.init(RENEW_WORDLIST);
  const lockedNow = () => hasPass && !store.unlocked();
  async function refreshPass() { hasPass = !!store && await store.hasPassphrase(); }
  function showUnlock() {
    dropEdit(); nav.length = 0; go('scrUnlock');
    $('uPass').value = ''; $('eUnlock').textContent = ''; $('forgot').open = false;
    $('uShow').checked = false; $('uPass').type = 'password';
    quickOffer();
  }
  // (0.4.2, fingerprint review finding B) an open question or passphrase box closes as cancelled, and the passphrase
  // box is emptied and hidden again, so nothing typed stays on top of the lock screen and no step carries on
  function closeSheets() {
    $('askPassIn').value = ''; $('askPassShow').checked = false; $('askPassIn').type = 'password'; $('askPassErr').textContent = '';
    if (passDone) passDone(null);
    if (askDone) askDone(false);
    $('askPass').hidden = true; $('ask').hidden = true;
  }
  function lockApp() {
    if (!hasPass || !store) return;
    cardReq++;
    closeSheets();
    store.lock();
    for (const u of shownUrls) URL.revokeObjectURL(u);
    shownUrls = []; shown = null;
    showUnlock();
  }
  // (0.3.3, security review finding 3) locking doesn't wait for Renew to come back: the data key is dropped a minute
  // after Renew goes to the background (or when the camera, picker or settings time runs out), and on the screen
  // after 5 minutes without a touch. The check on coming back stays, since Android can delay background timers.
  const IDLE_MS = 5 * 60000;
  let bgTimer = 0, idleTimer = 0, lockedAway = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      clearTimeout(bgTimer);
      bgTimer = setTimeout(() => {
        if (hasPass && store && store.unlocked()) { closeSheets(); store.lock(); lockedAway = true; }
      }, Math.max(AWAY_MS, awayUntil - Date.now()));
      return;
    }
    clearTimeout(bgTimer);
    const purpose = Date.now() < awayUntil;
    awayUntil = 0;
    if (lockedAway || (!purpose && hasPass && store && store.unlocked() && Date.now() - hiddenAt > AWAY_MS)) { lockedAway = false; lockApp(); }
    else idleSoon();
  });
  function idleSoon() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!hasPass || !store || !store.unlocked() || document.hidden) return;
      if (!$('busyScreen').hidden) { idleSoon(); return; }   // never in the middle of a restore or a backup
      lockApp();
    }, IDLE_MS);
  }
  for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchmove', 'input']) document.addEventListener(ev, idleSoon, { capture: true, passive: true });
  $('uShow').onchange = () => { $('uPass').type = $('uShow').checked ? 'text' : 'password'; };
  $('unlockForm').addEventListener('submit', async e => {
    e.preventDefault();
    const p = $('uPass').value;
    if (!p) { $('eUnlock').textContent = 'Enter your passphrase.'; return; }
    $('btnUnlock').disabled = true; $('btnUnlock').textContent = 'Unlocking…';
    try {
      const t0 = performance.now();
      await store.unlock(p);
      unlockMs = Math.round(performance.now() - t0);
      $('uPass').value = ''; idleSoon();
      const again = quickLost;
      home(); flushShared();
      if (again) quickAgain('Turn on unlocking with your fingerprint or phone PIN again?', p);
    } catch (err) {
      $('eUnlock').textContent = err && err.name === 'WrongPassphrase' ? 'That passphrase isn\'t right.' : (err && err.message) || String(err);
    } finally { $('btnUnlock').disabled = false; $('btnUnlock').textContent = 'Unlock'; }
  });
  $('btnWipe').onclick = async () => {
    if (!(await ask('Delete every card, photo and setting on this phone? This can\'t be undone.', 'Delete everything'))) return;
    if (!(await ask('Really delete everything? Without the passphrase, nothing can be brought back.', 'Yes, delete it all'))) return;
    try {
      await store.wipe();
      await quick().afterWipe();   // (0.4.0) the Keystore key and its copy go too
      try { localStorage.removeItem(SUP_KEY); } catch (e) {}
      await refreshPass(); syncReminders(); showPassState();
      if (await store.hasPassphrase() || (await store.cards()).length) throw new Error('Something was left behind.');
      toast('Everything was deleted.'); home();
    } catch (e) { failed('Could not delete', e); }
  };

  // set, change or remove
  let passMode = 'set';
  function openPass(mode) {
    passMode = mode;
    const T = { set: ['Set a passphrase', 'Your numbers, notes, photos and backups will be encrypted with it. Names and dates stay readable on this phone, so reminders work while Renew is locked.', 'Set passphrase'],
      change: ['Change the passphrase', 'Enter the one you use now, then the new one.', 'Change passphrase'],
      remove: ['Remove the passphrase', 'Your numbers, notes and photos will no longer be encrypted, and backups won\'t be either.', 'Remove passphrase'] }[mode];
    $('passTitle').textContent = T[0]; $('passIntro').textContent = T[1]; $('btnPassSave').textContent = T[2];
    $('pOldRow').hidden = mode === 'set';
    for (const id of ['pNewRow', 'pAgainRow', 'pWarn', 'pSavedRow']) $(id).hidden = mode === 'remove';
    for (const id of ['pOld', 'pNew', 'pAgain']) $(id).value = '';
    $('pSaved').checked = false; $('pShow').checked = false; showPassText(); $('ePass').textContent = ''; $('pStrength').textContent = '';
    // (0.3.3, review finding 2) what was kept before the passphrase may leave traces in Renew's private storage
    $('pTraces').hidden = true;
    if (mode === 'set') store.cards().then(cs => { $('pTraces').hidden = !cs.length; }).catch(() => {});
    go('scrPass');
    (mode === 'set' ? $('pNew') : $('pOld')).focus();
  }
  function showPassText() { for (const id of ['pOld', 'pNew', 'pAgain']) $(id).type = $('pShow').checked ? 'text' : 'password'; }
  $('pShow').onchange = showPassText;
  function showStrength() {
    const v = $('pNew').value;
    if (!v) { $('pStrength').textContent = ''; return; }
    const st = RenewPass.strength(v);
    $('pStrength').textContent = { weak: 'Weak: easy to guess. A few random words are much stronger.', fair: 'Fair. Five random words (Suggest one) are stronger.', strong: 'Strong.' }[st.level];
    $('pStrength').className = 'strength-' + st.level;
  }
  $('pNew').addEventListener('input', showStrength);
  $('btnSuggest').onclick = () => {
    const s = RenewPass.suggest(5);
    $('pNew').value = s; $('pAgain').value = s; $('pShow').checked = true; showPassText(); showStrength();
  };
  // (0.3.1) for pasting into a password manager (Android fields for passwords offer no Copy)
  $('btnCopyPass').onclick = async () => {
    const v = $('pNew').value;
    if (!v) { toast('Type or suggest a passphrase first.'); return; }
    // (0.3.1) what copying does and doesn't do, said before every copy (the owner, 23 Dec 2026: make it all clear)
    if (!(await ask('Copy the passphrase? While it is on the clipboard, the app in front of you and your keyboard can '
      + 'read it. Renew marks it as sensitive, so Android 13 and later don\'t show it, and empties the clipboard after a '
      + 'minute. Some keyboards keep their own clipboard history, which Renew can\'t empty: if yours does, delete it '
      + 'there afterwards. Paste it into your password manager straight away.', 'Copy'))) return;
    try {
      goingAway();
      await RenewNative.copySecret(v);
      toast('Copied. Paste it into your password manager now: the clipboard is emptied in a minute.', 7000);
    } catch (e) { failed('Could not copy', e); }
  };
  $('btnPassCancel').onclick = back;
  $('passForm').addEventListener('submit', async e => {
    e.preventDefault();
    const old = $('pOld').value, nw = $('pNew').value, again = $('pAgain').value, err = t => { $('ePass').textContent = t; };
    if (passMode !== 'set' && !old) return err('Enter the passphrase you use now.');
    if (passMode !== 'remove') {
      if ([...nw.normalize('NFC')].length < 8) return err('Use at least 8 characters. Five random words are best (Suggest one).');
      if (nw !== again) return err('The two new passphrases aren\'t the same.');
      if (!$('pSaved').checked) return err('Write the passphrase down first, then tick the box.');
      if (RenewPass.strength(nw).level === 'weak' && !(await ask('This passphrase is weak: someone with your phone or a backup could guess it. Use it anyway?', 'Use it anyway'))) return;
    } else if (!(await ask('Remove the passphrase? Numbers, notes, photos and backups will no longer be encrypted.', 'Remove it'))) return;
    const btn = $('btnPassSave'), label = btn.textContent;
    btn.disabled = true; btn.textContent = passMode === 'remove' ? 'Decrypting…' : 'Encrypting…';
    // (0.4.3, CodeRabbit D3) "Please wait" over everything while the cards are converted, so nothing else can change them
    await busy(passMode === 'remove' ? 'Decrypting your cards… Please wait.' : passMode === 'set' ? 'Encrypting your cards… Please wait.' : 'Changing the passphrase… Please wait.');
    try {
      if (passMode === 'set') await store.setPassphrase(nw);
      else if (passMode === 'change') { await store.changePassphrase(old, nw); await quick().afterChangePassphrase(); }
      else { await store.removePassphrase(old); await quick().afterRemovePassphrase(); }
      await refreshPass();
      for (const id of ['pOld', 'pNew', 'pAgain']) $(id).value = '';
      toast({ set: 'Passphrase set. Numbers, notes, photos and backups are now encrypted.', change: 'Passphrase changed.', remove: 'Passphrase removed.' }[passMode], 6000);
      back(); showPassState();
    } catch (x) {
      err(x && x.name === 'WrongPassphrase' ? 'The current passphrase isn\'t right.' : (x && x.message) || String(x));
    } finally { busy(null); btn.disabled = false; btn.textContent = label; }
  });
  function showPassState() {
    $('passState').textContent = hasPass
      ? 'On: numbers, notes, photos and backups are encrypted. Renew locks itself a minute after you leave it.' + (unlockMs ? ` Unlocking took ${(unlockMs / 1000).toFixed(1)} s on this phone.` : '')
      : 'Off: anyone who can open Renew on this phone can see everything in it. A passphrase encrypts numbers, notes, photos and backups.';
    $('btnPassSet').hidden = hasPass;
    for (const id of ['btnPassChange', 'btnPassRemove', 'btnLockNow']) $(id).hidden = !hasPass;
    $('backupPlain').hidden = hasPass;
    $('introPass').hidden = hasPass;
    showQuickState();
  }
  $('btnPassSet').onclick = () => openPass('set');
  $('btnIntroPass').onclick = () => openPass('set');
  $('btnPassChange').onclick = () => openPass('change');
  $('btnPassRemove').onclick = () => openPass('remove');
  $('btnLockNow').onclick = () => lockApp();

  // ---------- fingerprint / phone-PIN unlock (0.4.0; src/quick.js, RenewKeystore.java) ----------
  // Off by default; offered only with a passphrase, which stays the master. Turned off by Renew after a restore,
  // "Delete everything" and removing the passphrase; kept when the passphrase is changed.
  const NO_QUICK = { status: async () => ({ available: false, enabled: false }), enable: async () => 'unavailable', open: async () => 'off',
    off: async () => {}, afterRestore: async () => {}, afterWipe: async () => {}, afterRemovePassphrase: async () => {}, afterChangePassphrase: async () => {} };
  const quick = () => (NATIVE && store ? RenewQuick.make(RenewNative, store) : NO_QUICK);
  let quickLost = false, quickBusy = false;
  const quickName = st => st.mode === 'fingerprint' ? 'fingerprint' : 'fingerprint or phone PIN';
  async function showQuickState() {
    const st = await quick().status();
    $('quickBox').hidden = !hasPass || !(st.available || st.enabled);
    $('quickOn').checked = !!st.enabled;
    $('quickNoFinger').hidden = !(st.mode === 'both' && st.fingerprint === false);
    $('quickTitle').textContent = 'Unlock with ' + quickName(st);
    $('btnQuick').textContent = st.mode === 'fingerprint' ? 'Use fingerprint' : 'Use fingerprint or PIN';
  }
  // the unlock screen asks Android's prompt straight away (once per showing); the passphrase field stays below it
  async function quickOffer() {
    $('quickGone').hidden = !quickLost;
    const st = await quick().status();
    $('btnQuick').hidden = !st.enabled;
    $('forgotQuick').hidden = !st.enabled;   // (0.4.3, CodeRabbit S7)
    if (st.enabled && !document.hidden) quickOpen();
  }
  async function quickOpen() {
    if (quickBusy || !lockedNow()) return;
    quickBusy = true;
    try {
      goingAway();   // Android 11+ may show its own PIN screen, which puts Renew in the background for a moment
      const t0 = performance.now();
      const r = await quick().open();
      awayUntil = 0;
      if (r === 'open') { unlockMs = Math.round(performance.now() - t0); quickLost = false; idleSoon(); home(); flushShared(); return; }
      if (r === 'invalidated') { quickLost = true; $('quickGone').hidden = false; $('btnQuick').hidden = true; }
      else if (r === 'lockout') $('eUnlock').textContent = 'Too many tries. Use your passphrase, or wait and try again.';
      else if (r === 'error') $('eUnlock').textContent = 'Your fingerprint or PIN couldn\'t be used just now. Use your passphrase.';
      // 'passphrase', 'cancelled' (on Android 11+ the way back to the passphrase), 'off': the passphrase field
      $('uPass').focus();
    } finally { quickBusy = false; }
  }
  $('btnQuick').onclick = () => quickOpen();
  // turning it on: the passphrase (unless it was just typed), then Android's prompt
  async function quickEnable(pass) {
    for (;;) {
      if (pass == null) {
        pass = await askPassphrase('Enter your passphrase to turn this on. It still opens Renew, and backups still need it.');
        if (pass == null) return false;
      }
      try {
        goingAway();
        const r = await quick().enable(pass);
        awayUntil = 0;
        if (r === 'on') { quickLost = false; toast('Done. Renew now opens with your ' + quickName(await quick().status()) + '.', 6000); return true; }
        if (r === 'unavailable') toast('This phone has no screen lock or fingerprint Renew can use. Set one up in Android\'s settings first.', 7000);
        else if (r === 'error') toast('That didn\'t work, so it stays off. Your passphrase works as before.', 6000);
        return false;
      } catch (e) {
        if (e && e.name === 'WrongPassphrase') { toast('That passphrase isn\'t right.'); pass = null; continue; }
        failed('Could not turn it on', e); return false;
      }
    }
  }
  async function quickAgain(question, pass) {
    const st = await quick().status();
    if (!hasPass || st.enabled || !st.available) return;
    if (await ask(question, 'Turn it on')) await quickEnable(pass);
    showQuickState();
  }
  $('quickOn').onchange = async () => {
    const want = $('quickOn').checked;
    $('quickOn').disabled = true;
    try {
      if (want) await quickEnable(null);
      else { await quick().off(); toast('Turned off. Renew opens with your passphrase only.'); }
    } finally { $('quickOn').disabled = false; showQuickState(); }
  };

  // ---------- reminders (Android: RenewReminders.java) ----------
  // After every change to the cards (and at start), the schedule goes to the Android side: the days on which reminders
  // fall, with card numbers only (RenewCards.schedule). The daily check there shows "Renew: 1 reminder".
  let remTime = 9 * 60;
  async function syncReminders() {
    if (!NATIVE || !store) return;
    try { await RenewNative.setReminders(K.schedule(await store.cards(), today()), remTime); }
    catch (e) { console.error(e); }
  }
  // the first time a card with reminders is saved, Android 13 and later ask whether Renew may show notifications
  async function askNotifyOnce(card) {
    if (!NATIVE || !card || card.lifelong || !card.expires || !card.reminders.length) return;
    try { const st = await RenewNative.notifyStatus(); if (!st.asked) await RenewNative.requestNotify(); } catch (e) { console.error(e); }
  }
  async function showNotifyState() {
    if (!NATIVE) return;
    try { const st = await RenewNative.notifyStatus(); $('notifyOff').hidden = !!st.allowed; } catch (e) { console.error(e); }
    // (0.2.1) Android's "Pause app activity if unused" would stop the reminders of an app opened only now and then
    try { const ps = await RenewNative.pauseStatus(); $('pauseOn').hidden = !ps.paused; } catch (e) { console.error(e); }
  }
  // back from Android's settings: show what changed
  document.addEventListener('visibilitychange', () => { if (!document.hidden && nav[nav.length - 1] === 'scrSettings') showNotifyState(); });
  const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  $('remTime').addEventListener('change', async () => {
    const [h, m] = ($('remTime').value || '09:00').split(':').map(Number);
    if (!(h >= 0 && h < 24 && m >= 0 && m < 60)) return;
    remTime = h * 60 + m;
    try { await store.setSetting('remTime', remTime); } catch (e) { failed('Could not save the setting', e); }
    syncReminders();
    toast(`The daily check is now at ${hhmm(remTime)}.`);
  });
  $('btnAllowNotify').onclick = async () => {
    try {
      const st = await RenewNative.requestNotify();
      if (!st.allowed) toast('Android didn\'t allow it. Turn on notifications for Renew in the phone\'s Settings → Apps → Renew → Notifications.', 9000);
      showNotifyState();
    } catch (e) { failed('Could not ask', e); }
  };
  $('btnPauseOff').onclick = () => { goingAway(); RenewNative.openPauseSettings().catch(e => failed('Could not open the settings', e)); };
  $('btnTestReminder').onclick = async () => {
    try {
      const st = await RenewNative.testReminder();
      toast(st.allowed ? 'Sent: look in your notifications.' : 'Notifications are off for Renew, so nothing could be shown.', 6000);
      showNotifyState();
    } catch (e) { failed('Could not send it', e); }
  };

  // ---------- add to calendar (src/ics.js) ----------
  // Android's share sheet (Proton Calendar and other calendar apps are offered there) or, in a browser, a download
  async function shareIcs(cards) {
    const text = RenewIcs.calendar(cards, new Date());
    if (!text) { toast('There is no expiry date to add.'); return; }
    const name = RenewIcs.fileName(cards, today()), bytes = new TextEncoder().encode(text);
    try {
      goingAway();
      if (NATIVE) await RenewNative.share([{ name, bytes, mime: 'text/calendar' }]);
      else await saveBytes(name, bytes, 'text/calendar');
    } catch (e) { failed('Could not make the calendar file', e); }
  }
  $('btnIcs').onclick = async () => { const c = await store.card(shown).catch(() => null); if (c) shareIcs([c]); };
  $('btnIcsAll').onclick = async () => shareIcs(await store.cards());

  // ---------- backup and restore (src/store.js) ----------
  // A backup is "RENEW-BACKUP 1" + JSON with every card, photo, number, note and setting; with a passphrase (step 6)
  // it is encrypted as a whole. Restoring reads and checks the whole file first and only then replaces everything at
  // once, so a damaged or wrong file changes nothing. The Android app reads files up to 60 MB (native.js).
  const BACKUP_MAX_APP = 60 * 1024 * 1024;
  async function saveBytes(name, bytes, mime) {   // Android's "save as" screen, or the browser's download
    goingAway();
    if (NATIVE) return (await RenewNative.saveFile(name, bytes, mime)).saved;
    const url = URL.createObjectURL(new Blob([bytes], { type: mime })), a = el('a');
    a.href = url; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return true;
  }
  async function showLastBackup() {
    const d = await store.setting('lastBackup').catch(() => null);
    $('lastBackup').hidden = !K.isDay(d); if (K.isDay(d)) $('lastBackup').textContent = `Last backup saved: ${fmt(d)}.`;
  }
  $('btnSettings').addEventListener('click', () => { showLastBackup(); showNotifyState(); showPassState(); });
  $('btnBackup').onclick = async () => {
    try {
      if (!(await store.cards()).length) { toast('There are no cards to back up yet.'); return; }
      await busy(hasPass ? 'Making the backup and encrypting it…' : 'Making the backup…');
      let bytes;
      try { bytes = await store.backup(new Date()); } finally { busy(null); }
      if (!(await saveBytes(`renew-backup-${today()}.renew`, bytes, 'application/octet-stream'))) return;
      await store.setSetting('lastBackup', today()); showLastBackup();
      toast(bytes.length > BACKUP_MAX_APP ? 'Saved, but it is over 60 MB, and Renew can\'t restore a file that large. Remove some photos, then save a new backup.' : (hasPass ? 'Backup saved, encrypted with your passphrase.' : 'Backup saved. Keep it somewhere safe: it isn\'t encrypted (set a passphrase to encrypt backups).'), 7000);
    } catch (e) { failed('Could not save the backup', e); }
  };
  $('btnRestore').onclick = async () => {
    goingAway();
    if (!NATIVE) { $('fileRestore').click(); return; }
    try {
      // shown behind Android's file picker, so it is there the moment a file is chosen (reading it takes a while)
      await busy('Opening the backup…');
      const got = await RenewNative.pickFiles('any');
      if (!got.length) { busy(null); return; }
      if (!got[0].bytes) { busy(null); toast('That file is too large for the app to open (over 60 MB).'); return; }
      restoreFrom(got[0].bytes);
    } catch (e) { busy(null); failed('Could not open the file', e); }
  };
  $('fileRestore').onchange = async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    // (0.4.3, CodeRabbit D9) a file too large to be a backup isn't read at all
    if (f && f.size > 400 * 1024 * 1024) { toast('That file is too large to be a Renew backup.'); return; }
    if (f) { await busy('Opening the backup…'); restoreFrom(new Uint8Array(await f.arrayBuffer())); }
  };
  async function restoreFrom(bytes) {
    await busy('Checking the backup…');
    const d = await RenewStore.describe(bytes);
    busy(null);
    if (!d) { toast('That isn\'t a Renew backup.', 6000); return; }
    let pass;
    if (d.sealed) {
      for (;;) {
        pass = await askPassphrase('This backup is encrypted. Enter the passphrase it was made with.');
        if (pass == null) return;
        await busy('Unlocking the backup…');
        try { await RenewStore.readBackup(bytes, pass); busy(null); break; }
        catch (e) { busy(null); if (e && e.name === 'WrongPassphrase') { toast('That passphrase doesn\'t open this backup.'); continue; } failed('Nothing was changed. The backup could not be read', e); return; }
      }
    }
    const have = (await store.cards()).length;
    const what = d.sealed ? 'the encrypted backup' + (d.made ? ` made on ${fmt(d.made)}` : '') : `${plural(d.cards || 0, 'card')}` + (d.made ? ` from the backup made on ${fmt(d.made)}` : '');
    // (0.3.3, security review finding 1) what it does to the passphrase is said before anything happens
    // (0.4.1, the owner: say which passphrase) every case names the passphrase it means
    if (d.sealed && hasPass) await busy('Checking the passphrases…');
    const effect = await store.restoreEffect(bytes, pass);
    busy(null);
    const passLine = {
      keep: ' This backup isn\'t encrypted. The passphrase you use on this phone now stays, and the restored cards are encrypted with it.',
      same: ' The backup was made with the same passphrase you use on this phone now, so that stays.',
      replace: ' The backup was made with a different passphrase from the one you use on this phone now. Afterwards Renew opens only with the backup\'s passphrase (the one you just typed); the one you use now will no longer work.',
      take: ' Afterwards Renew opens only with the backup\'s passphrase (the one you just typed).',
      none: ''
    }[effect] || '';
    if (!(await ask(`Restore ${what}? ` + (have ? `This replaces the ${plural(have, 'card')} on this phone.` : '') + passLine, 'Restore'))) return;
    try {
      await busy('Restoring your cards… Please wait.');
      const wasQuick = (await quick().status()).enabled;
      const r = await store.restore(bytes, pass);
      await quick().afterRestore();   // (0.4.0) always off after a restore: the data key may have changed
      await refreshPass();
      // (0.4.3, CodeRabbit R4) the backup's settings, or the defaults when it has none; a time out of range is ignored
      const saved = await store.setting('order').catch(() => null);
      order = saved === 'dmy' || saved === 'mdy' ? saved : defaultOrder();
      for (const x of document.querySelectorAll('input[name="order"]')) x.checked = x.value === order;
      const rt = await store.setting('remTime').catch(() => null);
      remTime = Number.isInteger(rt) && rt >= 0 && rt < 1440 ? rt : 9 * 60;
      $('remTime').value = hhmm(remTime);
      syncReminders();
      busy(null);
      toast(`Restored ${plural(r.cards, 'card')}.`);
      home(); showPassState();
      if (wasQuick && hasPass) quickAgain('Restoring turned off unlocking with your fingerprint or phone PIN. Turn it on again?', r.kept ? null : pass);
    } catch (e) { busy(null); failed('Nothing was changed. The backup could not be restored', e); }
  }

  // the dates as a spreadsheet (src/export.js): Android's "save as" screen, or the browser's download
  $('btnCsv').onclick = async () => {
    try {
      const cards = await store.cards();
      if (!cards.length) { toast('There are no cards to export yet.'); return; }
      const name = RenewExport.fileName(today()), bytes = new TextEncoder().encode(RenewExport.csv(cards, today()));
      if (await saveBytes(name, bytes, 'text/csv') && NATIVE) toast('Saved.');
    } catch (e) { failed('Could not save the file', e); }
  };

  // ---------- gentle donation request (same as the studio's other apps) ----------
  // Each card added or renewed counts as one use. At 5, 15 and 40 uses a card appears on the home screen; "Not now"
  // hides it until the next milestone, and after Ko-fi is tapped it never appears again.
  const SUP_KEY = 'renew.support', DONATE_AT = [5, 15, 40];
  const getSup = () => { try { return JSON.parse(localStorage.getItem(SUP_KEY) || '{}') || {}; } catch (e) { return {}; } };
  const putSup = p => { try { localStorage.setItem(SUP_KEY, JSON.stringify(Object.assign(getSup(), p))); } catch (e) {} };
  function donateShown() {
    const c = $('donateCard'); if (!c) return;
    const s = getSup(), n = +s.uses || 0, m = DONATE_AT.filter(x => n >= x).pop() || 0;
    c.hidden = !!s.donateDone || !m || (+s.donateSeen || 0) >= m;
    c.dataset.m = m;
  }
  function countUse() { putSup({ uses: (+getSup().uses || 0) + 1 }); donateShown(); }
  if ($('donateCard')) {
    $('btnDonate').addEventListener('click', () => { putSup({ donateDone: true }); $('donateCard').hidden = true; });
    $('btnDonateLater').onclick = () => { putSup({ donateSeen: +$('donateCard').dataset.m }); $('donateCard').hidden = true; };
  }

  // ---------- photos shared to the Android app ("Share → Renew") ----------
  // (0.4.3, CodeRabbit S3) photos shared to Renew before it has started or while it's locked wait here
  let ready = false, sharedWaiting = null, showShared = () => {};
  function flushShared() {
    if (!sharedWaiting || !ready || lockedNow()) return;
    const got = sharedWaiting; sharedWaiting = null;
    showShared(got);
  }
  if (NATIVE) {
    let taking = false;
    const take = async () => {
      if (taking) return; taking = true;
      try {
        const got = nativeFiles(await RenewNative.takeShared());
        if (!got.length) return;
        // (0.4.3, CodeRabbit S3) shared photos wait until Renew has started and, with a passphrase, is unlocked
        if (!ready || lockedNow()) { sharedWaiting = (sharedWaiting || []).concat(got); return; }
        showShared(got);
      } catch (e) { failed('Could not open the shared photos', e); }
      finally { taking = false; }
    };
    showShared = async got => {
      try {
        if (ed && nav[nav.length - 1] === 'scrEdit') { addPhotos(got); return; }
        if (ed && !(await closeEdit())) return;
        nav.length = 0; nav.push('scrHome');
        pending = got;
        $('addPhotosNote').textContent = got.length === 1 ? 'One photo was shared to Renew. Choose what it shows.' : `${got.length} photos were shared to Renew. Choose what they show.`;
        $('addPhotosNote').hidden = false;
        go('scrAdd');
      } catch (e) { failed('Could not open the shared photos', e); }
    };
    RenewNative.onShared(take);
    take();
  }

  // ---------- start ----------
  (async () => {
    try { store = await RenewStore.open(RenewStore.indexedDB('renew')); await store.cards(); }
    catch (e) {
      console.error(e);
      store = await RenewStore.open(RenewStore.memory());
      toast('This browser won\'t let Renew keep data (private window?). Cards added now are lost when the page closes.', 9000);
    }
    await refreshPass();
    // (0.4.0) never left on without a passphrase (as after an interrupted removal)
    if (!hasPass && (await quick().status()).enabled) await quick().off();
    showPassState();
    const saved = await store.setting('order').catch(() => null);
    order = saved === 'mdy' || saved === 'dmy' ? saved : defaultOrder();
    for (const r of document.querySelectorAll('input[name="order"]')) r.checked = r.value === order;
    const rt = await store.setting('remTime').catch(() => null);
    if (Number.isInteger(rt) && rt >= 0 && rt < 1440) remTime = rt;
    $('remTime').value = hhmm(remTime);
    syncReminders();
    donateShown();
    ready = true;
    home();
    flushShared();
  })();
  paint('scrHome');
})();
