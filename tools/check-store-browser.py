#!/usr/bin/env python3
# Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
"""Checks Renew's storage on a real browser database (IndexedDB) in Chrome: a card with a photo, a passphrase set,
the page reloaded (what a closed and reopened app looks like), locked reading, unlocking, a backup restored into a
second, empty database; and times the passphrase step (PBKDF2, 600,000 rounds) in the browser. Needs Playwright and
Chrome; run after `node build.mjs`:   python3 tools/check-store-browser.py"""
import http.server, os, socketserver, threading, sys
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'dist')
class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), Quiet); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{port}/index.html'

STEP1 = """async () => {
  const s = await RenewStore.open(RenewStore.indexedDB('renew-check'));
  const { card } = await s.save({ name: 'Passport (specimen)', kind: 'document', type: 'passport', expires: '2031-04-15', number: 'X0000000', note: 'drawer' });
  const pid = await s.addPhoto(card.id, new Uint8Array([255, 216, 255, 224, 9, 9, 9]));
  const t0 = performance.now();
  await s.setPassphrase('five plain words to remember');
  const ms = Math.round(performance.now() - t0);
  return { id: card.id, pid, ms };
}"""
STEP2 = """async ({ id, pid }) => {
  const s = await RenewStore.open(RenewStore.indexedDB('renew-check'));
  const out = { locked: await s.locked(), list: (await s.cards()).map(c => c.name + ' ' + c.expires + (c.sealed ? ' sealed' : '')) };
  try { await s.card(id); out.readWhileLocked = true; } catch (e) { out.readWhileLocked = e.name; }
  const t0 = performance.now(); await s.unlock('five plain words to remember'); out.unlockMs = Math.round(performance.now() - t0);
  const c = await s.card(id); out.number = c.number; out.note = c.note;
  out.photo = Array.from(await s.photo(id, pid)).join(',');
  const file = await s.backup();
  const t = await RenewStore.open(RenewStore.indexedDB('renew-check-2'));
  out.restored = await t.restore(file, 'five plain words to remember');
  out.restoredNumber = (await t.card(id)).number;
  // the raw database holds nothing readable
  const raw = await new Promise(ok => { const r = indexedDB.open('renew-check'); r.onsuccess = () => { const tx = r.result.transaction(['cards', 'pieces'], 'readonly'); const a = tx.objectStore('cards').getAll(), b = tx.objectStore('pieces').getAll(); tx.oncomplete = () => ok(JSON.stringify(a.result) + Array.from(b.result).map(x => String.fromCharCode(...x)).join('')); }; });
  out.rawHasSecrets = ['X0000000', 'drawer'].some(x => raw.includes(x));
  return out;
}"""
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome')
    ctx = b.new_context(); pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(url); r1 = pg.evaluate(STEP1)
    pg.reload(); r2 = pg.evaluate(STEP2, {'id': r1['id'], 'pid': r1['pid']})
    print('set passphrase (600,000 rounds):', r1['ms'], 'ms'); print(r2); print('page errors:', errs)
    ok = (r2['locked'] and r2['readWhileLocked'] == 'Locked' and r2['number'] == 'X0000000' and r2['note'] == 'drawer'
          and r2['photo'] == '255,216,255,224,9,9,9' and r2['restoredNumber'] == 'X0000000' and not r2['rawHasSecrets'] and not errs)
    print('OK' if ok else 'FAILED'); b.close(); srv.shutdown(); sys.exit(0 if ok else 1)
