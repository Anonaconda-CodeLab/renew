#!/usr/bin/env python3
# Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
"""Goes through Renew's screens in Chrome at phone size, as a person would: adding cards from the owner's photos of
the printed specimens (passport, visa, the insurance photo whose page outline is refused, the lifelong card), typing
cards in, placing the corners by hand, Renewed, deleting, the Back button, reloading the page. Checks that nothing
tries to reach the network and that the page logs no errors. Saves screenshots in /tmp/renew-screens for looking at.
Needs Playwright and Chrome; run after `node build.mjs`:   python3 tools/check-screens.py"""
import http.server, os, socketserver, threading, sys, datetime
from playwright.sync_api import sync_playwright

R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT, FIX, OUT = os.path.join(R, 'dist'), os.path.join(R, 'tests', 'fixtures'), '/tmp/renew-screens'
os.makedirs(OUT, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(self, *a): pass
srv = socketserver.TCPServer(('127.0.0.1', 0), Quiet); port = srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{port}/index.html'
fails, errors, outside = [], [], []
def check(ok, what):
    print(('OK    ' if ok else 'FAIL  ') + what)
    if not ok: fails.append(what)
TODAY = datetime.date.today().isoformat()

with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={'width': 393, 'height': 851}, device_scale_factor=2, is_mobile=True, has_touch=True, locale='en-GB')
    page = ctx.new_page()
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('request', lambda r: outside.append(r.url) if not r.url.startswith((f'http://127.0.0.1:{port}/', 'blob:', 'data:')) else None)
    shot = lambda n: page.screenshot(path=f'{OUT}/{n}.png', full_page=True)
    page.goto(url); page.wait_for_selector('#scrHome:not([hidden])')
    check(page.is_visible('#intro'), 'first start: the introduction shows')
    shot('01-home-empty')

    def add(kind_text):
        page.click('#btnAdd'); page.click(f'.kind-btn:has-text("{kind_text}")'); page.wait_for_selector('#scrEdit:not([hidden])')
    def read_photo(name, timeout=180000):
        page.set_input_files('#fileChoose', os.path.join(FIX, f'photo-{name}.jpg'))
        page.wait_for_selector('#scrRead:not([hidden])')
        page.wait_for_function("() => document.getElementById('readBusy').hidden && !document.getElementById('readTitle').textContent.startsWith('Reading')", timeout=timeout)
        return page.text_content('#readTitle')

    # 1. passport from its machine-readable lines
    add('Passport')
    check(page.input_value('#fName') == 'Passport', 'the name is filled in from the kind')
    t = read_photo('passport')
    shot('02-read-passport')
    check(t == 'Expiry date found', f'passport: {t}')
    check(page.is_visible('#readBox'), 'passport: the date is marked on the photo')
    check(page.text_content('#readDate') == 'Expires 15 Apr 2031', 'passport: the date shown large above the buttons')
    ub = page.locator('#btnReadUse').bounding_box()
    check(ub['y'] + ub['height'] <= 851, f'passport: "Use this date" fits on the first screen (bottom at {ub["y"] + ub["height"]:.0f} px)')
    rep = page.text_content('#readReport')
    check('Pass eng' in rep and 'Result: expiry from mrz, future' in rep, 'passport: reading details are there')
    check(not any(x in rep for x in ['X0000000', '2031', 'SPECIMEN', 'UTOSPECIMEN', '15 APR']), 'passport: reading details hold no names, numbers or dates')
    page.click('#btnReadUse')
    check(page.input_value('#fExpires') == '2031-04-15', 'passport: 2031-04-15 put in the form')
    page.fill('#fPerson', 'Me'); shot('03-form-passport')
    page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')
    check('15 Apr 2031' in page.text_content('#dFacts'), 'passport: the card shows 15 Apr 2031')
    check(page.locator('#dPhotos img').count() == 1, 'passport: the photo was kept')
    shot('04-card-passport')
    # the kept photo is a redrawn JPEG with no camera data
    jpeg = page.evaluate("""async () => { const s = await RenewStore.open(RenewStore.indexedDB('renew')); const c = (await s.cards())[0];
      const b = await s.photo(c.id, c.photos[0]); return { n: b.length, head: Array.from(b.slice(0, 4)), exif: (await UnmarkedClean.inspect(b)).findings.length }; }""")
    check(jpeg['head'][:2] == [255, 216] and jpeg['exif'] == 0, f'the kept photo is a clean JPEG ({jpeg})')

    # 2. the insurance photo: the found outline is refused (src/page.js), the whole photo is read
    page.click('#btnHome'); add('Insurance')
    t = read_photo('insurance-shadow'); shot('05-read-insurance')
    opts = page.eval_on_selector_all('#readOptions input', 'xs => xs.map(x => x.value)')
    check(t == 'Expiry date found' or '2027-03-31' in opts, f'insurance: {t} {opts}')
    # placing the corners by hand, then the whole photo again
    page.click('#btnReadCorners'); page.wait_for_selector('#scrCorners:not([hidden])'); page.wait_for_timeout(300)
    shot('06-corners')
    box = page.locator('#cornerStage .handle').nth(1).bounding_box()
    page.mouse.move(box['x'] + 15, box['y'] + 15); page.mouse.down(); page.mouse.move(box['x'] - 60, box['y'] + 40, steps=5); page.mouse.up()
    moved = page.locator('#cornerStage .handle').nth(1).bounding_box()
    check(abs(moved['x'] - box['x']) > 30, 'corners: a corner can be dragged')
    page.click('#btnCornersWhole')
    page.wait_for_selector('#scrRead:not([hidden])')
    page.wait_for_function("() => document.getElementById('readBusy').hidden && !document.getElementById('readTitle').textContent.startsWith('Reading')", timeout=180000)
    t = page.text_content('#readTitle'); opts = page.eval_on_selector_all('#readOptions input', 'xs => xs.map(x => x.value)')
    check(t == 'Expiry date found' or '2027-03-31' in opts, f'insurance read again from the whole photo: {t}')
    if not page.is_visible('#btnReadUse'): page.check('#readOptions input[value="2027-03-31"]')
    page.click('#btnReadUse')
    check(page.input_value('#fExpires') == '2027-03-31', 'insurance: 2027-03-31')
    page.fill('#fName', 'Car insurance'); page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')

    # 3. a visa, and a lifelong card
    page.click('#btnHome'); add('Visa')
    t = read_photo('visa'); shot('07-read-visa')
    check(t == 'Expiry date found' and page.is_visible('#btnReadUse'), f'visa: {t}')
    page.click('#btnReadUse'); check(page.input_value('#fExpires') == '2027-06-30', 'visa: 2027-06-30')
    page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')
    page.click('#btnHome'); add('Something else')
    t = read_photo('lifelong-card'); shot('08-read-lifelong')
    check(page.is_visible('#btnReadLifelong'), f'lifelong card: "Never expires" offered ({t})')
    page.click('#btnReadLifelong'); check(page.is_checked('#fLifelong'), 'lifelong: ticked')
    page.click('#btnSave')
    check(page.text_content('#eName') == 'Give the card a name.', 'a card needs a name')
    page.fill('#fName', 'Senior card'); page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')

    # a photo taken upside down: Renew finds which way round it is (0.1.4)
    import subprocess
    turned = os.path.join(OUT, 'library-card-upside-down.jpg')
    subprocess.run(['convert', os.path.join(FIX, 'photo-library-card.jpg'), '-rotate', '180', turned], check=True)
    page.click('#btnHome'); add('Something else')
    page.set_input_files('#fileChoose', turned)
    page.wait_for_selector('#scrRead:not([hidden])')
    page.wait_for_function("() => document.getElementById('readBusy').hidden && !document.getElementById('readTitle').textContent.startsWith('Reading')", timeout=300000)
    shot('08b-read-upside-down')
    rep2 = page.text_content('#readReport')
    check(page.is_visible('#btnReadUse') and page.text_content('#readDate') == 'Expires 31 Aug 2029' and 'turned 180° to read it' in rep2, f'upside-down photo: turned round and read ({page.text_content("#readTitle")})')
    check(page.is_visible('#btnReadTurn'), '"Turn" on the reading screen')
    page.click('#btnReadSkip'); page.click('#btnEditCancel')
    if page.is_visible('#ask'): page.click('#askYes')

    # a page with no dates: "No expiry date found"
    nodate = os.path.join(OUT, 'no-dates.jpg')
    subprocess.run(['convert', '-size', '1600x1000', 'xc:#f4efe6', '-fill', '#222', '-pointsize', '60', '-annotate', '+120+300', 'MEMBERSHIP CARD', '-annotate', '+120+500', 'Republic of Utopia', nodate], check=True)
    page.click('#btnHome'); add('Something else')
    page.set_input_files('#fileChoose', nodate)
    page.wait_for_selector('#scrRead:not([hidden])')
    page.wait_for_function("() => document.getElementById('readBusy').hidden && !document.getElementById('readTitle').textContent.startsWith('Reading')", timeout=300000)
    rep3 = page.text_content('#readReport')
    check(page.text_content('#readTitle') == 'No expiry date found' and 'plain' not in rep3, 'no dates: nothing found (no second reading)')
    page.click('#btnReadSkip'); page.click('#btnEditCancel')
    if page.is_visible('#ask'): page.click('#askYes')

    # a made-up Thai driving licence whose issue and expiry line can't be read: the year is asked (0.1.5)
    lic = os.path.join(OUT, 'thai-licence-made-up.jpg')
    subprocess.run(['convert', '-size', '1700x1080', 'xc:#f6eef2', '-font', 'Loma', '-fill', '#222', '-pointsize', '58',
      '-annotate', '+80+140', 'ใบอนุญาตขับรถยนต์ส่วนบุคคล', '-font', 'DejaVu-Sans', '-pointsize', '44', '-annotate', '+80+220', 'Private Car Driving Licence',
      '-fill', '#e9d8e2', '-annotate', '+80+420', 'Issue Date 9 February 2023  Expiry Date 12 March 2028',
      '-fill', '#222', '-pointsize', '48', '-annotate', '+80+640', 'Birth Date 12 March 1980', '-annotate', '+80+760', 'SPECIMEN NOT REAL', lic], check=True)
    page.click('#btnHome'); add('Driving licence')
    page.set_input_files('#fileChoose', lic)
    page.wait_for_selector('#scrRead:not([hidden])')
    page.wait_for_function("() => document.getElementById('readBusy').hidden && !document.getElementById('readTitle').textContent.startsWith('Reading')", timeout=300000)
    shot('08c-read-thai-licence')
    opts = page.eval_on_selector_all('#readOptions input', 'xs => xs.map(x => x.value)')
    t = page.text_content('#readTitle')
    check(t in ('Which year does it expire?', 'Is this the expiry date?', 'Expiry date found') and '2028-03-12' in (opts or [page.text_content('#readDate')]) or page.text_content('#readDate') == 'Expires 12 Mar 2028', f'Thai licence: {t} {opts[:3]}')
    check('1980' not in page.text_content('#scrRead'), 'Thai licence: the birth date is not shown')
    page.click('#btnReadSkip'); page.click('#btnEditCancel')
    if page.is_visible('#ask'): page.click('#askYes')

    # 4. typed in: a yearly renewal due soon, and an expired licence
    soon = (datetime.date.today() + datetime.timedelta(days=20)).isoformat()
    page.click('#btnHome'); add('Renewal')
    page.fill('#fName', 'Gym'); page.fill('#fExpires', soon)
    page.click('#more summary'); page.select_option('#fRepeat', '1:years'); shot('09-form-renewal')
    page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')
    check(page.text_content('#dCount') == 'Expires in 20 days', 'renewal: "Expires in 20 days"')
    page.click('#btnRenewed'); page.wait_for_selector('#scrRenew:not([hidden])')
    nxt = page.input_value('#rExpires')
    check(nxt == (datetime.date.today() + datetime.timedelta(days=20)).replace(year=datetime.date.today().year + 1).isoformat() or nxt[:4] > soon[:4], f'renewed: the next year suggested ({nxt})')
    page.click('#btnRenewSave'); page.wait_for_selector('#scrCard:not([hidden])')
    check('Earlier expiry dates' in page.text_content('#dFacts'), 'renewed: the old date kept')
    page.click('#btnHome'); add('Driving licence')
    page.fill('#fExpires', '2026-11-01'); page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')

    # typed first, then "From a photo" beside the date: the photo is read even though there is a date
    page.click('#btnHome'); add('Something else')
    page.fill('#fName', 'Library card'); page.fill('#fExpires', '2030-01-01')
    check(page.is_visible('#btnFromPhoto'), '"From a photo" beside the date')
    page.set_input_files('#fileRead', os.path.join(FIX, 'photo-library-card.jpg'))
    page.wait_for_selector('#scrRead:not([hidden])')
    page.wait_for_function("() => document.getElementById('readBusy').hidden && !document.getElementById('readTitle').textContent.startsWith('Reading')", timeout=180000)
    shot('09b-read-library')
    if page.is_visible('#btnReadUse'): page.click('#btnReadUse')
    check(page.input_value('#fExpires') == '2029-08-31', f'library card: the date read replaces the typed one ({page.input_value("#fExpires")})')
    check(page.locator('#editPhotos img').count() == 1, 'library card: the photo is on the card')
    page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')

    # a 90-day report: repeats every 90 days, "Due", Renewed suggests 90 days later
    due = (datetime.date.today() + datetime.timedelta(days=10)).isoformat()
    page.click('#btnHome'); add('90-day report')
    check(page.text_content('#fExpiresLbl') == 'Due' and page.input_value('#fName') == '90-day report', '90-day report: "Due"')
    page.fill('#fExpires', due); page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')
    check(page.text_content('#dCount') == 'Due in 10 days' and 'Every 90 days' in page.text_content('#dFacts'), f'90-day report: {page.text_content("#dCount")}')
    page.click('#btnRenewed'); page.wait_for_selector('#scrRenew:not([hidden])')
    check(page.input_value('#rExpires') == (datetime.date.today() + datetime.timedelta(days=100)).isoformat(), '90-day report: the next one 90 days later')
    page.click('#btnRenewSave'); page.wait_for_selector('#scrCard:not([hidden])')

    # 5. the timeline, after reloading (what a closed and reopened app looks like)
    page.reload(); page.wait_for_selector('#timeline .row-card')
    groups = page.eval_on_selector_all('#timeline h2', 'xs => xs.map(x => x.textContent)')
    names = page.eval_on_selector_all('#timeline .rc-main b', 'xs => xs.map(x => x.textContent)')
    check(groups == ['Expired', 'Later', 'Never expires'] or groups[0] == 'Expired', f'timeline groups {groups}')
    check(names[0] == 'Driving licence' and len(names) == 8, f'timeline order {names}')
    check(not page.is_visible('#intro'), 'the introduction is hidden once there are cards')
    shot('10-home')
    page.emulate_media(color_scheme='dark'); shot('11-home-dark'); page.emulate_media(color_scheme='light')

    # a kept photo can be read again from the photo viewer (0.1.4)
    page.click('.row-card:has-text("Passport")'); page.click('#btnEdit')
    page.wait_for_function("() => document.querySelectorAll('#editPhotos img').length === 1", timeout=10000)
    page.click('#editPhotos .photo-thumb'); page.wait_for_selector('#scrPhoto:not([hidden])')
    check(page.is_visible('#btnPhotoRead') and page.is_visible('#btnPhotoDelete'), 'photo viewer on the form: read and remove')
    page.click('#btnPhotoRead'); page.wait_for_selector('#scrRead:not([hidden])')
    page.wait_for_function("() => document.getElementById('readBusy').hidden && !document.getElementById('readTitle').textContent.startsWith('Reading')", timeout=300000)
    check(page.text_content('#readDate') == 'Expires 15 Apr 2031', f'kept passport photo read again: {page.text_content("#readDate")}')
    page.click('#btnReadUse')
    # turning the kept photo (0.1.6): wider than tall after a quarter turn, kept so after saving
    page.click('#editPhotos .photo-thumb'); page.wait_for_selector('#scrPhoto:not([hidden])')
    before = page.evaluate("() => [document.getElementById('photoImg').naturalWidth, document.getElementById('photoImg').naturalHeight]")
    page.click('#btnPhotoTurn')
    page.wait_for_function(f"() => document.getElementById('photoImg').naturalWidth === {before[1]}", timeout=10000)
    page.click('#btnPhotoBack'); page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')
    page.wait_for_function("() => document.querySelectorAll('#dPhotos img').length === 1 && document.querySelector('#dPhotos img').naturalWidth > 0", timeout=10000)
    after = page.evaluate("() => [document.querySelector('#dPhotos img').naturalWidth, document.querySelector('#dPhotos img').naturalHeight]")
    check(after == [before[1], before[0]], f'kept photo turned and saved ({before} -> {after})')
    page.click('#btnHome')

    # 6. editing without saving asks first; Back goes back; deleting asks first
    page.click('.row-card:has-text("Gym")'); page.click('#btnEdit'); page.fill('#fNote', 'locker 12')
    check(page.evaluate('renewBack()') is True, 'Back inside the app')
    page.wait_for_selector('#ask:not([hidden])'); shot('12-ask-leave')
    page.click('#askNo'); check(page.is_visible('#scrEdit'), 'Cancel keeps the form')
    page.click('#btnSave'); page.wait_for_selector('#scrCard:not([hidden])')
    check('locker 12' in page.text_content('#dPrivFacts'), 'the note is kept')
    # a backup before deleting, restored afterwards
    page.click('#btnAbout'); page.click('#btnSettings')
    check(page.is_visible('#backupPlain'), 'backup: the "not encrypted yet" warning shows')
    with page.expect_download() as dl: page.click('#btnBackup')
    bpath = dl.value.path(); bname = dl.value.suggested_filename
    check(bname == f'renew-backup-{TODAY}.renew' and open(bpath, 'rb').read(15) == b'RENEW-BACKUP 1\n', f'backup saved ({bname})')
    page.wait_for_selector('#lastBackup:not([hidden])')
    page.click('#btnSettingsBack'); page.click('#btnAboutBack')   # back on Gym's card
    page.wait_for_selector('#scrCard:not([hidden])')
    page.click('#btnDelete'); page.wait_for_selector('#ask:not([hidden])'); page.click('#askYes')
    page.wait_for_selector('#scrHome:not([hidden])')
    check(page.locator('#timeline .row-card').count() == 7, 'deleted')
    page.click('#btnAbout'); page.click('#btnSettings')
    page.set_input_files('#fileRestore', bpath)
    page.wait_for_selector('#ask:not([hidden])'); asked = page.text_content('#askText')
    check('Restore 8 cards' in asked and 'replaces the 7 cards' in asked, f'restore asks first: {asked}')
    page.click('#askYes'); page.wait_for_selector('#scrHome:not([hidden])')
    page.wait_for_function("() => document.querySelectorAll('#timeline .row-card').length === 8", timeout=10000)
    check(page.locator('#timeline .row-card').count() == 8, 'restored: the deleted card is back')
    page.click('.row-card:has-text("Gym")')
    check('locker 12' in page.text_content('#dPrivFacts') and page.locator('#dPhotos li').count() == 0, 'restored: the note is back')
    page.click('#btnHome'); page.click('.row-card:has-text("Passport")')
    page.wait_for_function("() => document.querySelectorAll('#dPhotos img').length === 1", timeout=10000)
    check(True, 'restored: the passport photo is back')
    page.click('#btnHome')
    page.click('#btnAbout'); page.click('#btnSettings')
    page.set_input_files('#fileRestore', os.path.join(FIX, 'photo-passport.jpg'))
    page.wait_for_selector('#toast:not([hidden])')
    check("isn't a Renew backup" in page.text_content('#toast'), 'a file that isn\'t a backup is refused')
    page.click('#btnSettingsBack'); page.click('#btnAboutBack')
    page.click('.row-card:has-text("Gym")'); page.click('#btnDelete'); page.wait_for_selector('#ask:not([hidden])'); page.click('#askYes')
    page.wait_for_selector('#scrHome:not([hidden])')
    check(page.evaluate('renewBack()') is False, 'Back on the home screen is left to Android')
    page.click('#btnAbout'); page.click('#btnSettings')
    with page.expect_download() as dl: page.click('#btnCsv')
    d = dl.value; path = d.path(); text = open(path, encoding='utf-8-sig').read()
    check(d.suggested_filename == f'renew-dates-{TODAY}.csv' and text.count('\n') == 8 and 'Passport,Me,Document,Passport' in text, f'CSV export ({d.suggested_filename}, {text.count(chr(10))} lines)')
    check('locker 12' not in text and 'X0000000' not in text, 'CSV export: no notes or numbers')
    page.check('input[value="mdy"]'); page.click('#btnSettingsBack'); page.click('#btnAboutBack')
    page.wait_for_function("() => document.getElementById('timeline').textContent.includes('Nov 1, 2026')", timeout=5000)
    check('Nov 1, 2026' in page.text_content('#timeline'), 'month-first dates after the setting')
    b.close()

check(not errors, 'no errors in the page' + (': ' + '; '.join(errors[:5]) if errors else ''))
check(not outside, 'nothing tried to reach the network' + (': ' + ', '.join(outside[:5]) if outside else ''))
print(f'Screenshots in {OUT}')
sys.exit(1 if fails else 0)
