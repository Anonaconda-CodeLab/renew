# Changelog

## 1.0.1
- **Exact time left** (the owner, 24 Dec 2026: a car insurance expiring on 21 April 2027 said "3 months" on its page
  and "4 months" in the list). Both now count calendar months and days the same way, never rounded up: "Expires in 3
  months and 28 days" on the card, "3 mo 28 d" in the list; from a year on "1 year, 3 months and 28 days" / "1 yr 3
  mo"; from two years on without days ("4 years and 3 months" / "4 yr 3 mo").
- **Thai insurance stickers:** "สิ้นสุด" (and "วันสิ้นสุดความคุ้มครอง"), "คุ้มครองถึง" and "ถึงวันที่" are read as the end of
  cover; "วันเริ่ม", "เริ่มต้น" and "เริ่มคุ้มครอง" as its start, never the expiry. Before, a lone date after "สิ้นสุด" wasn't
  suggested, and "ความคุ้มครอง" made the end of cover look like the whole period.
- **Years printed apart** (the owner: on Thai stickers the year is far larger than the day and month): a day and month
  with no year ("24 ม.ค.") are put together with a year standing apart, later on the same line or alone on the line
  next to it, and Renew always asks before using it ("The year is printed apart from the day and month…").
- **Small pictures are enlarged before reading** (twice, up to 3000 px), as a small photo or a tight crop was read at
  its own size, with text too small for the reader.
- **A second reading at half size** when the first finds no date (operations, 24 Dec 2026): it catches large print,
  such as the big year on a Thai sticker, which the reader misses at full size. "Trying again…" shows meanwhile, and
  "Type it myself" stays available. Both readings are in the Reading details.
- **"Check for updates"** in Settings and help opens Renew's page on the studio's website
  (anonacondacodelab.com/renew/); the release notes' install guide points there too (it named a web address that
  doesn't exist).
- **Texts:** "Reading details" no longer says "(for testing)"; the manual and Settings and help no longer ask for "a
  screenshot of the app" (Renew blocks screenshots): describe it in words, and copy the Reading details if a date
  wasn't read; a sentence about writing the passphrase down no longer appears twice in the manual.
- From CodeRabbit's review of PR #2: "วันเริ่มคุ้มครอง" is read whole as the start of cover (so an expiry before it is
  asked about); a split date is joined even beside a whole date on the same line, and finds its label across the big
  year's own line; a split date is never filled into "Issued" unasked; "Use this date" takes everything from the
  reading on screen, and a photo still being read shows its newest reading; a failed second reading keeps the first.
- From CodeRabbit's second review: the Reading details show labels as fixed tags ("[expiry]", "[issue]"…) instead of
  the words as read, so no recognised word can carry other text out; the second reading gives up after 20 seconds (the
  first reading stands; the photo's preparation still waits for a half-size picture already being drawn, which
  takes seconds); a photo whose re-reading failed is no longer left
  "busy"; a split date never borrows the label of a line with a whole date; tighter tests and screen checks.

## 1.0.0
The first release (23 Dec 2026), the same app as 0.4.3, which the owner tested on his phones and operations checked.
- The "Test build" note is gone from the home screen.
- Releases: the Android workflow builds, signs (the studio's key, each signing approved by the owner) and publishes on
  changes to `main` again, as in Remark 1.0.0. The private-phase test builds are gone: the "Renew (test)" workflow
  (`android-debug.yml`) and its public test key. Uninstall "Renew (test)" from test phones; it can't update to Renew.
- The icon stays the violet one (owner's decision, 23 Dec 2026).

## 0.4.3
Fixes from CodeRabbit's review of PR #1, as agreed by operations (`claude/renew-coderabbit-triage.md`):
- **Reminders for far-off dates (R1):** Android now gets every future reminder, however far off, and overdue reminders
  for two years after the expiry. Until now only 800 days were handed over, so a passport expiring in four years got
  no reminders unless Renew was opened again before the first one.
- **"Not renewing" kept when a card is edited (D1);** it came back to life before.
- **Locking (S1–S3):** a lock while the passphrase is changed or a backup restored is never undone; a card that was
  still opening when Renew locked is not shown; photos shared to a locked Renew wait until it is unlocked, and Back
  never shows the card list while locked.
- **Fingerprint unlock (S5, S6):** every restore removes the key check, so a fingerprint key Android hasn't deleted yet
  can't open restored cards; a storage error is now just an error and no longer turns fingerprint unlock off.
- **Forgotten passphrase (S7):** the unlock screen, the manual and SECURITY.md say that fingerprint unlock, if on,
  still opens Renew (changing the passphrase or making a backup still needs the old one).
- **Reading details (S4):** month names are kept only as part of a date, so a name such as "April May" is masked.
- **Passphrase strength (S8, S9):** a word used again counts once ("zoom zoom zoom zoom zoom" is weak); the list's
  hyphenated words (t-shirt, yo-yo…) count as words.
- **Sharing (S10):** each share uses its own folder, so an app given an earlier share can't read a later one.
- **Storage (D2, D3):** a card's record and its encrypted parts are saved in one step (all or nothing), and backups
  leave out parts with no card; "Please wait" covers the screen while a passphrase is set, changed or removed.
- **Backups (D4, D9, R4):** a backup with an impossible date is refused; a file too large to be a backup isn't read;
  restoring resets the reminder time and date order to the backup's or the defaults, and ignores a time out of range.
- **Android reminders (R2, R3):** with notifications blocked, what was due stays due and comes once they're allowed;
  switching off just the "Reminders" channel now shows the warning in Settings.
- **Smaller fixes:** a retried Save after a failed photo no longer makes a second card (D5); a photo still being read
  when the form was left no longer touches the next form (D6); a repeat never suggests a past date (D7); `relock`
  checks its round count (D8); the lower "User manual" button works (T2); kept photos turn and read again correctly
  (T3); "31 April 2031" is no longer read as 30 April (T4); "Not renewing" in the CSV (T5); copying the passphrase
  twice keeps the full minute (C1).
- **Texts:** two leftover "comes in a later test build" lines replaced (T1); the manual on backups and encryption (T6),
  where Turn is (T7), and that something else copied within the minute may be emptied too on Android 10+ (C2).
- **Licences and checks:** the EFF word list's licence file now holds the full CC BY 3.0 US text (L1); the APK
  permission check counts `uses-permission-sdk-23` lines (L2); tighter tests (L3, L4) and screen check (L5).

## 0.4.2
- The ⓘ screen is now called **Settings and help** (was "About and help"; the owner's choice, 23 Dec 2026), and so is
  the ⓘ button's label for screen readers. The manual says the same.
- From operations' review of fingerprint unlock (`claude/renew-security-review-fingerprint.md`: no blocking issues):
  - **Finding A:** Capacitor's logging is off in every build (`"loggingBehavior": "none"`). Test builds logged plugin
    calls and answers to the phone's log, including the data key while fingerprint unlock was used and a copied
    passphrase. Release builds were not affected. Uninstalling "Renew (test)" at the launch clears what's there.
  - **Finding B:** locking closes any open question or passphrase box as cancelled, empties the passphrase field and
    unticks "Show it", so nothing typed stays on top of the lock screen and the step it belonged to doesn't carry on.

## 0.4.1
- Restoring a backup: the question now says which passphrase it means (the owner, 23 Dec 2026: "Your passphrase
  stays" didn't say whose). A plain backup: "This backup isn't encrypted. The passphrase you use on this phone now
  stays, and the restored cards are encrypted with it." An encrypted backup made with a different passphrase: Renew
  then opens only with the backup's passphrase (the one just typed), and the phone's current one will no longer work.
  Made with the same passphrase as the phone: it says so, and that it stays (`restoreEffect` 'same', found by trying
  the typed passphrase on the phone's lock).
- A **Show it** tick box in the passphrase box used for restoring and for turning on fingerprint unlock (the owner,
  23 Dec 2026); it starts unticked every time, as does the one on the unlock screen now.
- Fingerprint unlock: Settings says when the phone isn't offering its fingerprint to apps, so Android goes straight
  to the PIN (seen on the owner's Pixel 6 Pro). The manual and SECURITY.md no longer promise that adding a
  fingerprint turns it off on Android 11 and later: Android does that only for fingerprint-only keys, and adding one
  needs the phone's PIN, which opens Renew anyway (the owner's test of 0.4.0).

## 0.4.0
- **Unlock with your fingerprint or phone PIN** (the owner's decision: in 1.0; built as operations specified in
  `claude/renew-question-fingerprint-unlock.md`). Settings → Passphrase, Android only, off by default, offered only
  with a passphrase, which stays the master and is still needed for backups. On Android 11 and later: fingerprint or
  the phone's PIN, pattern or password; on Android 7 to 10: a strong fingerprint only. The data key is wrapped a second
  time by a key in the Android Keystore that is usable only after Android's own prompt (`RenewKeystore.java`).
  The unlock screen shows the prompt straight away; "Use passphrase instead" (or cancelling) goes to the passphrase.
- Renew turns it off after a restore (and offers it again), after "Delete everything" and when the passphrase is
  removed; changing the passphrase keeps it. When Android throws the key away (fingerprints added or removed, the
  screen lock removed), Renew says so, asks for the passphrase and offers to turn it on again.
- New library: AndroidX Biometric 1.1.0 (Apache-2.0), in NOTICE.md and on the Licences screen. It adds two
  permissions, "use biometric hardware" and "use fingerprint hardware" (`USE_BIOMETRIC`, `USE_FINGERPRINT`); every APK
  build now checks the exact list of four.
- The message after saving a backup over 60 MB no longer mentions a browser version (Renew is APK-only): it says to
  remove some photos and save a new backup.
- Tests: `tests/quick.test.mjs` (every path that turns it on or off), new release checks for the Keystore key's
  settings, and `tools/check-quick.py` (the screens, with a stand-in for Android).

## 0.3.3
From operations' private security review of 0.3.2 (`claude/renew-security-review.md`: no blocking issues):
- **Finding 1:** restoring a backup no longer changes the passphrase without saying so. A plain backup restored on a
  phone with a passphrase now keeps the phone's passphrase: everything restored is encrypted with it in the same step.
  An encrypted backup still brings its own passphrase; the question before restoring now says so ("Your passphrase
  becomes the one this backup was made with"), or that the phone's stays, or that one comes with the backup.
- **Finding 2:** the passphrase screen and SECURITY.md say that photos and numbers kept before a passphrase was set may
  leave traces in Renew's private storage for a while, and that setting it first is strongest.
- **Finding 3:** Renew no longer waits until it's opened again to lock: it drops the key a minute after going to the
  background, and locks after 5 minutes on screen without a touch (never during a restore or backup).
- **Finding 4:** the Name field says to put the number in Number, where it's protected (names stay readable and go
  into exports).
- SECURITY.md is no longer marked as a draft.

## 0.3.2
- A "Please wait" over the screen while a backup is opened, checked, unlocked, restored or made (the owner, 23 Dec
  2026: a significant pause after choosing a file to restore, with no sign). On Android it is already showing behind
  the file picker, so it is there the moment a file is chosen.

## 0.3.1
- Setting a passphrase: **Copy**, for pasting it into a password manager (Android's password fields offer no Copy; the
  owner, 23 Dec 2026). The copy is marked sensitive (no preview on Android 13 and later) and the clipboard is emptied
  after a minute unless something else was copied since.
  Before every copy Renew says what copying does and doesn't do (who can read the clipboard, the sensitive mark, the
  minute, a keyboard's own history), and the manual says the same.
- Fixed: "Forgotten your passphrase? Delete everything" deleted nothing and left Renew stuck on "Unlocking…" (it asked
  for the whole database to be deleted while Renew still had it open; the owner's test, 23 Dec 2026). It now empties
  every card, photo, setting and the passphrase in one step, and checks that nothing is left.
- Cancel and Save stay at the bottom of the screen on a card's form and the passphrase form, so Save is always in
  reach (the owner: it needed scrolling to).

## 0.3.0
Step 6, the passphrase; and expired cards.
- **Passphrase (optional), Settings → Passphrase:** set, change, remove, lock now. With one, numbers, notes, photos and
  backups are encrypted (the encryption built in 0.0.4); Renew opens locked, shows nothing until unlocked, and locks
  itself a minute after it was left (not while the camera, a picker, the share menu or Android's settings are open for
  it). Reminders keep working while locked. "Suggest one": five random words from EFF's Long Wordlist (CC BY 3.0 US,
  in NOTICE and Licences). A strength line, a warning that nothing can recover a forgotten passphrase, a box to tick
  once it is written down, and a question before a weak one is used. Settings shows how long unlocking took on the
  phone. The unlock screen's "Forgotten your passphrase?" can only delete everything (asked twice).
- Encrypted backups restore after asking for their passphrase.
- **Expired cards keep reminding**: 1, 3 and 7 days after the expiry date, then weekly, until Renewed or deleted.
- **Not renewing**, on an expired card: no more reminders; the card moves to "No longer needed" at the bottom of the
  home screen (history kept); "Needed again" undoes it. Renewed clears it too.
- The first-start screen offers the passphrase.

## 0.2.1
- Fixed: a reminder falling on the day Renew's daily check was first set up never came (the first check counted that
  day as already done; the owner's test, 22 Dec 2026). It now counts from the day before.
- Settings → Reminders warns when Android's "Pause app activity if unused" is on for Renew (Android 11 and later take
  permissions away from apps not opened for a few months and may stop them, which would stop the reminders), with a
  button to the page where it is switched off.

## 0.2.0
Step 5, the reminders. Renew is now Android-only (owner's decision, 22 Dec 2026): reminders can't work in a browser.
- A daily check, at 9:00 by default (Settings → Reminders, changeable): when a reminder day has come for any card, one
  notification, "Renew: 2 reminders", with no names, on the lock screen too; tap to open Renew. A card reminds on each
  of its reminder days and on its expiry day; a check missed while the phone was off is made up the next time (one
  notice a card). Inexact (no exact-alarm permission); set again after a restart, an update or a change of time.
  The page sends Android only the days and card numbers (`RenewCards.schedule`), never names.
- New permissions: **Notifications** (asked the first time a card with reminders is saved, on Android 13 and later)
  and **run at start-up** (to set the check again after a restart).
- Settings: the check's time, "Allow notifications" when they're off, "Send a test reminder".
- **Add to calendar** on a card's page and **Add all cards to a calendar** in Settings (`src/ics.js`): an .ics file with
  each card's expiry date and an alarm on each reminder day, through Android's share menu (Proton Calendar and other
  calendar apps). Names and dates only. "Renewed…" says to add the card again to update the calendar.
- Removed: the LINE banner (only for LINE's built-in browser); Turn in the photo viewer (Renew turns photos itself).
  Turn on the reading screen now turns the picture at once, and the new reading follows.

## 0.1.6
- Removed 0.1.5's second reading "without brightening": the page worker makes the same greyscale picture for reading
  whatever the look, so it read the very same picture again and only cost time (the owner's reading details showed
  identical results). A licence whose date can't be read now reaches the year question sooner.
- Thai driving licences: the year question says the hologram often covers the year and to tilt the card in the light
  to read it (the owner, 22 Dec 2026: a hologram runs over the last two digits of the expiry year; even a clear photo
  outdoors without glare couldn't be read there).
- Tapping a photo on a card's form also offers **Turn ↻**: a quarter turn to the right; a kept photo is replaced in
  its place when the card is saved.

## 0.1.5
- Every photo kept from now on carries "RENEW · NOT A VALID COPY" in light diagonal rows across the whole picture
  (owner's decision, 22 Dec 2026: kept photos must not be usable as copies of the documents). It goes on after the
  date is read; the card stays readable on screen and Renew can still read a kept photo again. Photos kept by earlier
  test builds are not changed. Photos still can't be saved, shared or printed from Renew.
- Thai driving licences (with "Driving licence" chosen): they expire on the holder's birthday, the first one at least
  five years after the issue date. When the expiry can't be read, Renew works it out from the birth and issue dates
  (5-year licence first, then a 2-year one), or, with only the birth date, asks which year; when the expiry read
  doesn't fall on the birthday, the birthday that year is offered first. Always as a question. The birth date itself
  is never shown or offered. (On the owner's licence the issue and expiry line was often unreadable while the birth
  date was read well.)

## 0.1.4
- Photos taken upside down or sideways: when nothing is found, Renew reads the photo all four ways round (smaller,
  English only), and reads properly the way with clearly the most readable words (the owner's licence, 22 Dec 2026:
  two good photos gave nothing, the text read as nonsense). A **Turn** button on the reading screen does it by hand.
  The photo is kept the right way up. Reading details say when a photo was turned.
- Tapping a photo on a card's form now offers **Read the date from this photo** as well as Remove (the owner: kept
  photos could only be removed). Reading a kept photo again doesn't change the photo kept.
- Photo tip: a plain surface of a different colour from the paper (dark for a light card).

## 0.1.3
After the owner's tests with his Thai driving licence (22 Dec 2026):
- When the expiry date read comes before the issue date, one digit of the year was probably misread: Renew now also
  offers the years one digit away that fit (after the issue date, at most 10 years later), first, and asks (2028 read
  as 2018).
- When the paper's edges weren't found and the reading isn't certain, the reading screen says so, makes "Adjust the
  page" the main button, and suggests holding the phone sideways for a card on a darker surface. (On a white table an
  upright photo of the licence couldn't be read; cropped, it nearly was; sideways, it was.) The manual says the same.
- New kind: **90-day report** (Thai immigration, owner's request). Repeats every 90 days; reminders 15 (when the
  window opens), 7, 2 and 1 day before; "Due" instead of "Expires"; "Renewed…" suggests 90 days later and says to go
  by the receipt. The finder reads "Next date of notification" / "ครั้งต่อไป" on the receipt. Repeats can now be
  every 90 days.
- Settings → **Backup** (brought forward from step 6, owner's choice): "Save a backup" (every card, photo, number,
  note and setting in one file, `renew-backup-YYYY-MM-DD.renew`) and "Restore from a backup" (asks first; the whole
  file is checked before anything on the phone is replaced, so a wrong or damaged file changes nothing). For moving to
  another phone. **Not encrypted until the passphrase arrives (step 6)**: Settings and the message after saving say
  so. The app opens backups up to 60 MB.

## 0.1.2
- Passports: when the expiry date read from the machine-readable lines is also printed on the page ("Date of
  expiry … 15 APR 2031"), Renew marks the printed date and says the two match, instead of marking the lines at the
  bottom (the owner, 22 Dec 2026: it looked as if the printed date was ignored).
- The reading screen shows the date found in large type just above "Use this date", and the photo is kept shorter,
  so the date can't scroll out of sight on a tall photo (it was only in the sentence at the top).
- Settings → "Save as a spreadsheet (CSV)": one row per card with its name, whose it is, kind, dates, days left,
  status, repeats and reminder days. Never numbers, notes or photos (owner's decision). Text a spreadsheet would run
  as a formula is made harmless; Thai names open correctly (UTF-8 with a byte-order mark).

## 0.1.1
After the owner's first tries with his own papers (a passport, a Thai driving licence, a Thai ID card):
- Renew no longer offers a date that has already passed as "Expiry date found": it asks you to confirm it. A date more
  than 15 years in the past is never offered as the expiry at all (a birth date under a misread label was), only
  listed among the dates on the page.
- Passports: stray marks from the patterned background at either end of the machine-readable lines no longer hide
  them; and when only the expiry part passes its check digit, Renew asks you instead of giving up.
- "Reading details (for testing)" on the reading screen, with a Copy button: what the text recognition read, with
  every letter shown as A, a or ก and every digit as 9 (only labels such as "Date of Expiry" and month names kept),
  so a failed reading can be looked into without anyone seeing the document.

## 0.1.0
- The first usable test build: the screens. Home shows every card on a timeline (Expired, Due soon, Later, No date
  yet, Never expires) with how long is left; search once there are more than a few cards. Adding a card: choose what
  it is, then type the date, or tap "From a photo" beside it; Renew finds the page, flattens it, reads the expiry date on the device and shows
  where on the page it found it. When the reading isn't certain (a date that can be read day-first or month-first,
  printed years that disagree, a date before the issue date) it asks; when it finds nothing it offers the other dates
  on the page or lets you type it. The page's corners can be placed by hand. A card's form: name, whose it is, expiry
  or "Never expires", and under "More" the issue date, repeats, reminder days, number and note. A card's page: the
  countdown, dates, reminder days and the next one, earlier expiry dates, photos; "Renewed…" (suggests the next date
  for repeating cards and keeps the old one), Edit, Delete. Settings: day-first or month-first dates.
- Photos are redrawn by the page worker and passed through Unmarked's cleaner before they are kept, so they carry
  none of the camera's hidden data.
- A page outline that makes no sense (two corners at nearly the same point, crossed sides, tiny) is no longer used:
  the whole photo is read instead (`src/page.js`). Found with the owner's insurance photo.
- `tools/check-screens.py`: goes through the screens in Chrome at phone size with the owner's specimen photos.

## 0.0.4
- Storage and encryption (not yet on a screen): cards kept in the device's own database; an optional passphrase that
  encrypts document numbers, notes and photos (AES-256-GCM, the key locked by the passphrase with PBKDF2-SHA256 at
  600,000 rounds), while names and dates stay readable so reminders work while locked; changing or removing the
  passphrase; one-file backup and restore, fully encrypted when a passphrase is set. Card dates: reminder days (60, 30,
  14, 7, 2 and 1 day before; passports also 9 months), Overdue / Due soon / Later, renewing, repeats.
- The date finder, after tests with real phone photos of printed made-up specimens: reads in two passes (English
  first, so the Thai model can't turn letters of the machine-readable lines into Thai look-alikes); cross-checks a
  date against its Buddhist-era twin and against the issue date, and asks when they disagree, instead of suggesting a
  misread year; Thai and English twin dates under one label; a garbled Thai month is no longer taken for a date;
  "Until" (visas) and small slips such as "VALID THRY"; a line of photo noise between a label and its date.
- Test pictures: a visa specimen, the owner's photos of the printed specimens (`tests/fixtures/photo-*.jpg`), the
  printable specimen sheets (`tools/make-print-specimens.py`) and a photo check (`tools/check-photos.mjs`).

## 0.0.3
- The date finder (not yet on a screen): reads an expiry date from a document photo's text. Passports, visas and ID
  cards by their machine-readable lines (check digits verified), and dates labelled "Date of expiry", "Valid until",
  "หมดอายุ" and the like, in English, Thai and passport French, with Buddhist-era years and Thai digits. Dates that could
  be day-first or month-first are flagged so the app can ask.

## 0.0.2
- Android: Renew covers itself with a plain screen whenever it loses focus, so its contents don't show in recent apps
  even on launchers that show an app's live window there (found on Evolution X). The cover lifts when you return.

## 0.0.1
- The frame of the app, not yet usable: About, the user manual and Licences; the Android shell (taking photos with the
  phone's own camera app, no internet permission); the release and test-APK workflows; the code shared with Flatbed
  (finding the page in a photo, text recognition in English and Thai) and Unmarked's cleaner.
- Android: Renew's screen is marked secure, so screenshots and screen recordings come out black and the recent-apps
  preview is blank.
