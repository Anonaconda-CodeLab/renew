/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew app ----------
   Scaffold (0.0.x): the screens of the studio's other apps (About, the manual, Licences) and the Android Back button.
   The cards, the timeline, reading dates from photos and the reminders are added step by step.
   Nothing leaves the device. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);

  // ---------- screens ----------
  function show(id) {
    for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== id;
    document.body.dataset.screen = id;
    window.scrollTo(0, 0);
  }
  $('btnAbout').onclick = () => show('scrAbout');
  $('btnHome').onclick = () => show('scrHome');
  $('btnAboutBack').onclick = () => show('scrHome');
  $('btnHelp').onclick = () => show('scrHelp');
  $('btnHelp2').onclick = () => show('scrHelp');
  $('btnHelpBack').onclick = () => show('scrAbout');
  $('btnLicences').onclick = () => show('scrLicences');
  $('btnLicencesBack').onclick = () => show('scrAbout');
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
  window.renewBack = () => {   // Android Back button: go back inside the app; on the home screen, let Android handle it
    const scr = document.body.dataset.screen || 'scrHome';
    if (scr === 'scrHome') return false;
    show(scr === 'scrHelp' || scr === 'scrLicences' ? 'scrAbout' : 'scrHome');
    return true;
  };
  show('scrHome');
})();
