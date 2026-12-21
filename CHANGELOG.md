# Changelog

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
