#!/usr/bin/env python3
# Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
"""Draws the made-up specimen documents used by tests/dates-ocr.test.mjs and saves them as greyscale PGM, gzipped
(tests/fixtures/*.pgm.gz), the format the text-recognition engine takes. Every document is invented and marked
SPECIMEN; the machine-readable lines use ICAO Doc 9303's test country UTO (Utopia). Never use a real document.

Needs Pillow, fontTools and brotli (pip install pillow fonttools brotli). Fonts: the app's own IBM Plex Sans Thai and
Instrument Sans (unpacked from src/fonts), and DejaVu Sans Mono for the machine-readable lines (a system font; it is
only drawn into these test pictures, never shipped with the app).
    python3 tools/make-test-pictures.py
"""
import gzip, io, os, re
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'tests', 'fixtures')
MONO = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'


def unpack(woff2):
    f = TTFont(os.path.join(ROOT, 'src', 'fonts', woff2))
    f.flavor = None
    b = io.BytesIO(); f.save(b); b.seek(0)
    return b


LATIN, THAI = unpack('InstrumentSans-latin-variable.woff2'), unpack('IBMPlexSansThai-thai-600.woff2')


def font(kind, size):
    src = {'latin': LATIN, 'thai': THAI}.get(kind)
    if src is None:
        return ImageFont.truetype(MONO, size)
    src.seek(0)
    return ImageFont.truetype(io.BytesIO(src.read()), size)


def text(draw, xy, s, size, mono=False):
    """Draws a line, switching to the Thai font for runs of Thai letters (the Thai font has no Latin letters)."""
    x, y = xy
    if mono:
        draw.text((x, y), s, font=font('mono', size), fill=20)
        return
    base = y + size   # every run sits on the same baseline (the two fonts' own metrics differ)
    for run in re.findall(r'[\u0E00-\u0E7F]+|[^\u0E00-\u0E7F]+', s):
        f = font('thai' if '\u0E00' <= run[0] <= '\u0E7F' else 'latin', size)
        draw.text((x, base), run, font=f, fill=25, anchor='ls')
        x += draw.textlength(run, font=f)


def check(s):
    v = lambda c: 0 if c == '<' else int(c) if c.isdigit() else ord(c) - 55
    return str(sum(v(c) * (7, 3, 1)[i % 3] for i, c in enumerate(s)) % 10)


def td3(kind, country, surname, given, number, nationality, birth, sex, expiry):
    l1 = (kind + '<' + country + surname + '<<' + given).ljust(44, '<')[:44]
    doc = number.ljust(9, '<')
    personal = '<' * 14
    l2 = doc + check(doc) + nationality + birth + check(birth) + sex + expiry + check(expiry) + personal + check(personal)
    l2 += check(l2[0:10] + l2[13:20] + l2[21:43])
    return l1, l2


def save(name, img):
    # (the test makes its own rough, photo-like copy: grain doesn't compress, so it isn't stored)
    w, h = img.size
    data = b'P5\n%d %d\n255\n' % (w, h) + img.tobytes()
    with open(os.path.join(OUT, name), 'wb') as f:
        f.write(gzip.compress(data, mtime=0))   # no time stamp: the same picture gives the same file
    print(name, w, h)


def passport(mrz=True):
    img = Image.new('L', (1500, 900 if mrz else 640), 246)
    d = ImageDraw.Draw(img)
    text(d, (60, 40), 'UTOPIA   PASSPORT / PASSEPORT', 44)
    text(d, (1060, 40), 'SPECIMEN', 44)
    rows = [('Surname / Nom', 'SPECIMEN'), ('Given names / Prénoms', 'TEST'), ('Nationality / Nationalité', 'UTOPIAN')]
    y = 140
    for label, value in rows:
        text(d, (60, y), label, 24); text(d, (60, y + 32), value, 34); y += 95
    text(d, (60, y), 'Date of issue / Date de délivrance', 24)
    text(d, (760, y), "Date of expiry / Date d'expiration", 24)
    text(d, (60, y + 32), '15 APR /AVR 2021', 34)
    text(d, (760, y + 32), '15 APR /AVR 2031', 34)
    if mrz:
        l1, l2 = td3('P', 'UTO', 'SPECIMEN', 'TEST', 'X0000000', 'UTO', '800101', 'F', '310415')
        text(d, (60, 700), l1, 46, mono=True)
        text(d, (60, 775), l2, 46, mono=True)
    return img


def visa():
    img = Image.new('L', (1500, 640), 247)
    d = ImageDraw.Draw(img)
    text(d, (60, 40), 'UTOPIA   VISA   SPECIMEN', 44)
    text(d, (60, 130), "Valid from / Du", 24); text(d, (620, 130), "Until / Jusqu'au", 24)
    text(d, (60, 162), '01 JUL /JUIL 2026', 34); text(d, (620, 162), '30 JUN /JUIN 2027', 34)
    text(d, (60, 260), 'Surname, given names / Nom, prénoms', 24); text(d, (60, 292), 'SPECIMEN, TEST', 34)
    l1 = 'V<UTOSPECIMEN<<TEST'.ljust(44, '<')
    doc, birth, exp = 'V0000000<', '800101', '270630'
    l2 = (doc + check(doc) + 'UTO' + birth + check(birth) + 'F' + exp + check(exp)).ljust(44, '<')
    text(d, (60, 450), l1, 46, mono=True); text(d, (60, 525), l2, 46, mono=True)
    return img


def thai_id():
    img = Image.new('L', (1400, 760), 248)
    d = ImageDraw.Draw(img)
    text(d, (60, 40), 'บัตรตัวอย่าง  SPECIMEN CARD', 42)
    lines = ['เกิดวันที่ 12 ส.ค. 2517', 'Date of Birth 12 Aug. 1974', 'วันออกบัตร 6 ส.ค. 2561', 'Date of Issue 6 Aug. 2018',
             'วันบัตรหมดอายุ 6 ส.ค. 2570', 'Date of Expiry 6 Aug. 2027']
    y = 140
    for s in lines:
        text(d, (60, y), s, 38); y += 95
    return img


def insurance():
    img = Image.new('L', (1500, 520), 250)
    d = ImageDraw.Draw(img)
    text(d, (60, 50), 'Certificate of motor insurance (SPECIMEN)', 44)
    text(d, (60, 150), 'Policy number: TEST-0001-SPECIMEN', 34)
    text(d, (60, 230), 'Insured: A. Specimen', 34)
    text(d, (60, 310), 'Period of insurance: 01/04/2026 to 31/03/2027', 34)
    text(d, (60, 390), 'Issued 20/03/2026', 34)
    return img


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    save('passport-specimen.pgm.gz', passport())
    save('passport-specimen-no-mrz.pgm.gz', passport(mrz=False))
    save('thai-id-specimen.pgm.gz', thai_id())
    save('visa-specimen.pgm.gz', visa())
    save('insurance-specimen.pgm.gz', insurance())
