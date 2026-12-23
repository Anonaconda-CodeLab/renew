#!/usr/bin/env python3
# Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
"""Fingerprint / phone-PIN unlock (0.4.0) on the screens, in Chrome at phone size, with a stand-in for the Android side
(the page thinks it is in the app; the stand-in keeps the "wrapped" key the way RenewKeystore.java does and can be told
to answer as Android's prompt can). Goes through every way it is turned on and off: Settings, the unlock screen's
prompt, "Use passphrase instead", Android throwing the key away, changing the passphrase, restoring a backup, removing
the passphrase and "Delete everything". The real Keystore and prompt are checked on a phone.
Needs Playwright and Chrome; run after `node build.mjs`:   python3 tools/check-quick.py"""
import http.server, os, socketserver, threading, sys
from playwright.sync_api import sync_playwright

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT, OUT = os.path.join(R, 'dist'), '/tmp/renew-screens'
os.makedirs(OUT, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), Quiet); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{port}/index.html'
fails, errors = [], []
def check(ok, what):
    print(('OK    ' if ok else 'FAIL  ') + what)
    if not ok: fails.append(what)

FAKE = r"""
(() => {
  const ks = window.__ks = { available: true, mode: 'both', wrapped: null, next: null, calls: [], saved: '', shared: null, listeners: {} };
  const answer = async (method, o) => {
    ks.calls.push(method);
    switch (method) {
      case 'unlockStatus': return { available: ks.available, mode: ks.mode, enabled: !!ks.wrapped, fingerprint: ks.fingerprint !== false };
      case 'unlockEnable': { const say = ks.next; ks.next = null; if (say) return say; ks.wrapped = o.key; return { ok: true }; }
      case 'unlockOpen': {
        if (!ks.wrapped) return { off: true };
        const say = ks.next; ks.next = null;
        if (say) { if (say.invalidated) ks.wrapped = null; return say; }
        return { key: ks.wrapped };
      }
      case 'unlockDisable': ks.wrapped = null; return {};
      case 'notifyStatus': case 'requestNotify': return { allowed: true, asked: true };
      case 'pauseStatus': return { paused: false };
      case 'getShared': { const f = ks.shared; ks.shared = null; return { files: f ? [{ id: 9, name: 'shared.jpg', mime: 'image/jpeg', size: f.length }] : [] }; }
      case 'pickSaveLocation': return { uri: 'content://fake/backup' };
      case 'writeChunk': ks.saved = (o.first ? '' : ks.saved) + atob(o.data); return {};
      case 'pickFiles': return { files: [{ id: 1, name: 'backup.renew', size: ks.saved.length }] };
      case 'readShared': {
        const src = o.id === 9 ? ks.sharedBytes : ks.saved;
        const part = src.slice(o.offset, o.offset + o.length);
        return { data: btoa(part), eof: o.offset + o.length >= src.length };
      }
      default: return {};
    }
  };
  window.Capacitor = {
    isNativePlatform: () => true,
    nativePromise: (plugin, method, o) => answer(method, o || {}),
    addListener: (plugin, ev, cb) => { ks.listeners[ev] = cb; return { remove() {} }; }
  };
})();
"""

with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={'width': 393, 'height': 851}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='en-GB')
    ctx.add_init_script(FAKE)
    page = ctx.new_page()
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    shot = lambda n: page.screenshot(path=f'{OUT}/{n}.png', full_page=True)
    ks = lambda k: page.evaluate(f'window.__ks.{k}')
    def say(v): page.evaluate(f'window.__ks.next = {v}')
    page.goto(url); page.wait_for_selector('#scrHome:not([hidden])')
    def settings():
        page.evaluate("document.getElementById('btnSettings').click()"); page.wait_for_selector('#scrSettings:not([hidden])')
    def answer_ask(yes=True):
        page.wait_for_selector('#ask:not([hidden])'); page.click('#askYes' if yes else '#askNo'); page.wait_for_selector('#ask', state='hidden')
    def give_pass(p):
        page.wait_for_selector('#askPass:not([hidden])'); page.fill('#askPassIn', p); page.click('#askPassYes'); page.wait_for_selector('#askPass', state='hidden')
    def lock():
        settings(); page.click('#btnLockNow'); page.wait_for_selector('#scrUnlock:not([hidden])')
    def wait_home(): page.wait_for_selector('#scrHome:not([hidden])', timeout=30000)
    def type_unlock(p):
        page.fill('#uPass', p); page.click('#btnUnlock')
    def quick_on(): return page.is_checked('#quickOn')

    # a card, then no passphrase: no option
    page.click('#btnAdd'); page.click('.kind-btn:has-text("Passport")'); page.wait_for_selector('#scrEdit:not([hidden])')
    page.fill('#fExpires', '2031-04-15')
    page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')
    settings()
    check(page.is_hidden('#quickBox'), 'no passphrase: no fingerprint option')

    # set a passphrase
    PASS = 'apple river candle north quiet'
    page.click('#btnPassSet'); page.wait_for_selector('#scrPass:not([hidden])')
    page.fill('#pNew', PASS); page.fill('#pAgain', PASS); page.check('#pSaved'); page.click('#btnPassSave')
    page.wait_for_selector('#scrSettings:not([hidden])', timeout=60000)
    page.wait_for_function("() => !document.getElementById('quickBox').hidden")
    check(not quick_on(), 'with a passphrase: offered, and off by default')
    check(page.text_content('#quickWarn').strip() == "Anyone who knows your phone's PIN, or can use your finger, can then open Renew.", 'the agreed line about who can then open Renew')
    check(page.text_content('#quickTitle') == 'Unlock with fingerprint or phone PIN', 'Android 11+: fingerprint or phone PIN')
    shot('q01-settings-off')

    # on: passphrase asked first; a wrong one hands nothing over
    page.check('#quickOn')
    give_pass('wrong words entirely')
    page.wait_for_selector('#askPass:not([hidden])')
    check(ks('wrapped') is None and 'unlockEnable' not in ks('calls'), 'a wrong passphrase hands nothing over')
    check(not page.is_checked('#askPassShow') and page.get_attribute('#askPassIn', 'type') == 'password', '(0.4.1) the passphrase box has Show, unticked')
    page.check('#askPassShow')
    check(page.get_attribute('#askPassIn', 'type') == 'text', '(0.4.1) Show shows it')
    page.fill('#askPassIn', PASS); page.click('#askPassYes'); page.wait_for_selector('#askPass', state='hidden')
    page.wait_for_function("() => document.getElementById('quickOn').checked && !document.getElementById('quickOn').disabled", timeout=30000)
    check(ks('wrapped') is not None and len(page.evaluate("atob(window.__ks.wrapped)")) == 32, 'turned on: the 32-byte data key went to the Keystore stand-in once')
    shot('q02-settings-on')

    # cancelling the prompt while turning it on leaves it off
    page.uncheck('#quickOn'); page.wait_for_function("() => !document.getElementById('quickOn').disabled")
    check(ks('wrapped') is None, 'turned off in Settings: the Keystore copy is deleted')
    say('{ cancelled: true }'); page.check('#quickOn'); give_pass(PASS)
    page.wait_for_function("() => !document.getElementById('quickOn').disabled", timeout=30000)
    check(not quick_on() and ks('wrapped') is None, 'prompt cancelled while turning it on: stays off')
    page.check('#quickOn'); give_pass(PASS)
    page.wait_for_function("() => document.getElementById('quickOn').checked && !document.getElementById('quickOn').disabled", timeout=30000)

    # unlocking: the prompt comes straight away
    lock(); wait_home()
    check(page.is_visible('#scrHome'), 'locked: the prompt opens Renew at once')
    check(page.evaluate("RenewStore && true") and ks('calls').count('unlockOpen') == 1, 'one prompt per locking')

    # "Use passphrase instead" / cancelled: the passphrase field; the button tries again
    say('{ passphrase: true }'); lock()
    page.wait_for_function("() => window.__ks.next === null")
    check(page.is_visible('#scrUnlock') and page.is_visible('#btnQuick'), '"Use passphrase instead": stays on the passphrase, with the fingerprint button')
    shot('q03-unlock-passphrase')
    page.click('#btnQuick'); wait_home()
    check(True, 'the fingerprint button opens it')
    say('{ cancelled: true }'); lock(); page.wait_for_function("() => window.__ks.next === null")
    type_unlock(PASS); wait_home()
    check(ks('wrapped') is not None, 'cancelled, then the passphrase: still on')
    say('{ lockout: true }'); lock(); page.wait_for_function("() => window.__ks.next === null")
    check('Too many tries' in page.text_content('#eUnlock'), 'too many tries: says so, passphrase works')
    type_unlock(PASS); wait_home()

    # (0.4.3, CodeRabbit S3) a photo shared to a locked Renew waits until it is unlocked; Back shows nothing
    say('{ cancelled: true }'); lock(); page.wait_for_function("() => window.__ks.next === null")
    page.evaluate("window.__ks.sharedBytes = 'not really a photo'; window.__ks.shared = window.__ks.sharedBytes; window.__ks.listeners.shared && window.__ks.listeners.shared()")
    page.wait_for_function("() => window.__ks.calls.filter(c => c === 'getShared').length >= 2")
    page.wait_for_timeout(500)
    check(page.is_visible('#scrUnlock') and page.is_hidden('#scrAdd') and page.is_hidden('#scrHome'), '(0.4.3) shared photo while locked: still the unlock screen')
    page.evaluate("window.renewBack && window.renewBack()"); page.wait_for_timeout(300)
    check(page.is_visible('#scrUnlock') and page.is_hidden('#scrHome'), '(0.4.3) Back while locked stays on the unlock screen')
    type_unlock(PASS); page.wait_for_selector('#scrAdd:not([hidden])', timeout=30000)
    check(page.is_visible('#addPhotosNote') and 'shared to Renew' in page.text_content('#addPhotosNote'), '(0.4.3) after unlocking: the shared photo is offered')
    page.evaluate("window.renewBack && window.renewBack()"); wait_home()

    # Android threw the key away: turned off, said why, offered again after the passphrase
    say('{ invalidated: true }'); lock(); page.wait_for_selector('#quickGone:not([hidden])')
    check(page.is_hidden('#btnQuick') and ks('wrapped') is None, 'key thrown away: turned off, no fingerprint button')
    check('fingerprints or the screen lock on this phone changed' in page.text_content('#quickGone'), 'says why in plain words')
    shot('q04-unlock-invalidated')
    type_unlock(PASS); answer_ask(True)
    page.wait_for_function("() => window.__ks.wrapped !== null", timeout=30000)
    check(True, 'after the passphrase: set up again (no second passphrase needed)')

    # changing the passphrase keeps it
    NEW = 'violet harbour table seven lantern'
    settings(); page.click('#btnPassChange'); page.wait_for_selector('#scrPass:not([hidden])')
    page.fill('#pOld', PASS); page.fill('#pNew', NEW); page.fill('#pAgain', NEW); page.check('#pSaved'); page.click('#btnPassSave')
    page.wait_for_selector('#scrSettings:not([hidden])', timeout=60000)
    check(ks('wrapped') is not None and quick_on(), 'passphrase changed: still on')
    lock(); wait_home()
    check(True, 'and it still opens Renew')
    PASS = NEW

    # restoring a backup turns it off and offers it again
    settings(); page.click('#btnBackup'); page.wait_for_function("() => window.__ks.saved.length > 0", timeout=60000)
    page.wait_for_selector('#busyScreen', state='hidden', timeout=60000)
    page.click('#btnRestore'); give_pass(PASS)
    answer_ask(True)   # restore?
    page.wait_for_function("() => window.__ks.wrapped === null", timeout=60000)
    check(True, 'restored: turned off')
    page.wait_for_selector('#ask:not([hidden])', timeout=60000)
    check('Restoring turned off unlocking' in page.text_content('#askText'), 'restored: offered again')
    answer_ask(True)
    page.wait_for_function("() => window.__ks.wrapped !== null", timeout=30000)
    check(True, 'set up again after the restore with the backup\'s passphrase')

    # removing the passphrase turns it off and hides the option
    settings(); page.click('#btnPassRemove'); page.wait_for_selector('#scrPass:not([hidden])')
    page.fill('#pOld', PASS); page.click('#btnPassSave'); answer_ask(True)
    page.wait_for_selector('#scrSettings:not([hidden])', timeout=60000)
    page.wait_for_function("() => document.getElementById('quickBox').hidden")
    check(ks('wrapped') is None, 'passphrase removed: turned off, option hidden')

    # "Delete everything" turns it off
    page.click('#btnPassSet'); page.wait_for_selector('#scrPass:not([hidden])')
    page.fill('#pNew', PASS); page.fill('#pAgain', PASS); page.check('#pSaved'); page.click('#btnPassSave')
    page.wait_for_selector('#scrSettings:not([hidden])', timeout=60000)
    page.wait_for_function("() => !document.getElementById('quickBox').hidden")
    check(not quick_on(), 'a new passphrase starts with it off')
    page.check('#quickOn'); give_pass(PASS)
    page.wait_for_function("() => window.__ks.wrapped !== null", timeout=30000)
    say('{ passphrase: true }'); lock(); page.wait_for_function("() => window.__ks.next === null")
    page.click('#forgot summary'); page.click('#btnWipe')
    page.wait_for_selector('#ask:not([hidden])'); page.click('#askYes')
    page.wait_for_function("() => document.getElementById('askText').textContent.startsWith('Really')"); page.click('#askYes')
    wait_home()
    check(ks('wrapped') is None, '"Delete everything": turned off')

    # Android 7-10 wording, and a phone that can't do it
    page.evaluate("window.__ks.mode = 'fingerprint'")
    settings()
    page.click('#btnPassSet'); page.wait_for_selector('#scrPass:not([hidden])')
    page.fill('#pNew', PASS); page.fill('#pAgain', PASS); page.check('#pSaved'); page.click('#btnPassSave')
    page.wait_for_selector('#scrSettings:not([hidden])', timeout=60000)
    page.wait_for_function("() => document.getElementById('quickTitle').textContent === 'Unlock with fingerprint'")
    check(True, 'Android 7-10: "Unlock with fingerprint"')
    page.evaluate("window.__ks.mode = 'both'; window.__ks.fingerprint = false"); settings()
    page.wait_for_function("() => !document.getElementById('quickNoFinger').hidden")
    check(True, '(0.4.1) a phone not offering its fingerprint to apps: Settings says so')
    page.evaluate("window.__ks.mode = 'fingerprint'"); settings()
    page.evaluate("window.__ks.available = false"); settings()
    page.wait_for_function("() => document.getElementById('quickBox').hidden")
    check(page.is_hidden('#quickBox'), 'no screen lock or strong fingerprint: not offered')

    check(not errors, 'no errors logged' + (': ' + '; '.join(errors[:3]) if errors else ''))
    b.close()
srv.shutdown()
print(f'\n{len(fails)} failed' if fails else '\nall OK')
sys.exit(1 if fails else 0)
