#!/usr/bin/env python3
# Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
"""Printable made-up specimen documents for testing Renew's date reading with a real camera (A4, 300 dpi, true size:
print at 100 % / "actual size"). Every document is invented, issued by "Utopia" (UTO, the test country of ICAO Doc
9303), copies no real country's design, and is marked SPECIMEN. Never photograph a real document for testing.
    python3 tools/make-print-specimens.py OUT.pdf
Also writes OUT-key.json (each document's box on the sheets and the date Renew should find) for checking."""
import io, json, os, re, sys
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MONO = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf'
MM = 300 / 25.4                       # pixels per millimetre at 300 dpi
A4 = (round(210 * MM), round(297 * MM))
INK, FAINT = 25, 205


def unpack(woff2):
    f = TTFont(os.path.join(ROOT, 'src', 'fonts', woff2)); f.flavor = None
    b = io.BytesIO(); f.save(b); return b.getvalue()


FONTS = {'latin': unpack('InstrumentSans-latin-variable.woff2'), 'thai': unpack('IBMPlexSansThai-thai-600.woff2')}


def font(kind, px):
    return ImageFont.truetype(MONO, px) if kind == 'mono' else ImageFont.truetype(io.BytesIO(FONTS[kind]), px)


def write(d, x, y, s, size_mm, mono=False, fill=INK):
    px = round(size_mm * MM)
    if mono:
        d.text((x, y), s, font=font('mono', px), fill=fill); return
    base = y + px
    for run in re.findall(r'[\u0E00-\u0E7F]+|[^\u0E00-\u0E7F]+', s):
        f = font('thai' if '\u0E00' <= run[0] <= '\u0E7F' else 'latin', px)
        d.text((x, base), run, font=f, fill=fill, anchor='ls'); x += d.textlength(run, font=f)


def check(s):
    v = lambda c: 0 if c == '<' else int(c) if c.isdigit() else ord(c) - 55
    return str(sum(v(c) * (7, 3, 1)[i % 3] for i, c in enumerate(s)) % 10)


def doc(w_mm, h_mm, title):
    """A blank document with a border, its title and the SPECIMEN marks."""
    img = Image.new('L', (round(w_mm * MM), round(h_mm * MM)), 250)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([2, 2, img.width - 3, img.height - 3], radius=round(3 * MM), outline=120, width=3)
    # a large faint diagonal SPECIMEN behind everything
    mark = Image.new('L', img.size, 0); md = ImageDraw.Draw(mark)
    f = font('latin', round(min(w_mm, h_mm) * 0.32 * MM))
    md.text((img.width / 2, img.height / 2), 'SPECIMEN', font=f, fill=255, anchor='mm')
    mark = mark.rotate(18, resample=Image.BICUBIC)
    img.paste(Image.new('L', img.size, 232), (0, 0), mark)
    d = ImageDraw.Draw(img)
    write(d, 4 * MM, 3 * MM, title, 3.2)
    if w_mm > 100: write(d, img.width - 46 * MM, 3.4 * MM, 'SPECIMEN · NOT REAL', 2.6, fill=90)
    else: write(d, 4 * MM, 7.4 * MM, 'SPECIMEN · NOT A REAL DOCUMENT', 1.9, fill=90)
    return img, d


def field(d, x_mm, y_mm, label, value, label_mm=1.9, value_mm=3.0):
    write(d, x_mm * MM, y_mm * MM, label, label_mm, fill=80)
    write(d, x_mm * MM, (y_mm + label_mm + 1.2) * MM, value, value_mm)


def passport():
    img, d = doc(125, 88, 'REPUBLIC OF UTOPIA   PASSPORT / PASSEPORT')
    d.rectangle([5 * MM, 12 * MM, 33 * MM, 48 * MM], outline=150, width=3)
    write(d, 9 * MM, 28 * MM, 'PHOTO', 3, fill=150)
    field(d, 38, 12, 'Type / Type      Code / Code      Passport No. / No. du passeport', 'P            UTO          X0000000')
    field(d, 38, 21, 'Surname / Nom', 'SPECIMEN')
    field(d, 38, 29, 'Given names / Prénoms', 'TEST')
    field(d, 38, 37, 'Date of birth / Date de naissance', '01 JAN /JAN 1980')
    field(d, 38, 45, 'Date of issue / Date de délivrance', '15 APR /AVR 2021')
    field(d, 82, 45, "Date of expiry / Date d'expiration", '15 APR /AVR 2031')
    l1 = 'P<UTOSPECIMEN<<TEST'.ljust(44, '<')
    doc_no, birth, exp, pers = 'X0000000<', '800101', '310415', '<' * 14
    l2 = doc_no + check(doc_no) + 'UTO' + birth + check(birth) + 'F' + exp + check(exp) + pers + check(pers)
    l2 += check(l2[0:10] + l2[13:20] + l2[21:43])
    write(d, 4.5 * MM, 69 * MM, l1, 3.9, mono=True); write(d, 4.5 * MM, 77 * MM, l2, 3.9, mono=True)
    return img, '2031-04-15', 'Machine-readable lines (passport). Printed date too: 15 APR 2031.'


def visa():
    img, d = doc(120, 80, 'UTOPIA   VISA')
    field(d, 5, 12, 'Valid from / Du', '01 JUL /JUIL 2026')
    field(d, 45, 12, 'Until / Jusqu\'au', '30 JUN /JUIN 2027')
    field(d, 5, 22, 'Type of visa / Type de visa', 'C   Number of entries: MULT')
    field(d, 5, 32, 'Surname, given names / Nom, prénoms', 'SPECIMEN, TEST')
    l1 = 'V<UTOSPECIMEN<<TEST'.ljust(44, '<')
    doc_no, birth, exp = 'V0000000<', '800101', '270630'
    l2 = (doc_no + check(doc_no) + 'UTO' + birth + check(birth) + 'F' + exp + check(exp)).ljust(44, '<')
    write(d, 3.5 * MM, 62 * MM, l1, 3.75, mono=True); write(d, 3.5 * MM, 70 * MM, l2, 3.75, mono=True)
    return img, '2027-06-30', 'Machine-readable lines (visa).'


def id_front():
    img, d = doc(85.6, 54, 'UTOPIA RESIDENT CARD  บัตรตัวอย่าง')
    d.rectangle([4 * MM, 11 * MM, 24 * MM, 36 * MM], outline=150, width=3)
    field(d, 28, 11, 'ชื่อ / Name', 'SPECIMEN TEST', 1.8, 2.6)
    field(d, 28, 18.5, 'เกิดวันที่ / Date of Birth', '1 ม.ค. 2523   1 Jan. 1980', 1.8, 2.6)
    field(d, 28, 26, 'วันออกบัตร / Date of Issue', '30 ก.ย. 2564   30 Sep. 2021', 1.8, 2.6)
    field(d, 28, 33.5, 'วันบัตรหมดอายุ / Date of Expiry', '30 ก.ย. 2572   30 Sep. 2029', 1.8, 2.6)
    return img, '2029-09-30', 'Thai and English labels; Buddhist-era year 2572.'


def id_back():
    img, d = doc(85.6, 54, 'UTOPIA RESIDENT CARD (back)')
    doc_no, birth, exp = 'R00000000', '800101', '290930'
    l1 = ('I<UTO' + doc_no + check(doc_no)).ljust(30, '<')
    l2 = birth + check(birth) + 'F' + exp + check(exp) + 'UTO' + '<' * 11
    l2 += check(l1[5:30] + l2[0:7] + l2[8:15] + l2[18:29])
    l3 = 'SPECIMEN<<TEST'.ljust(30, '<')
    for i, l in enumerate((l1, l2, l3)):
        write(d, 3.6 * MM, (31 + i * 7) * MM, l, 3.3, mono=True)
    return img, '2029-09-30', 'Machine-readable lines (ID card, three lines).'


def licence():
    img, d = doc(85.6, 54, 'UTOPIA DRIVING LICENCE  ใบขับขี่ตัวอย่าง')
    d.rectangle([4 * MM, 11 * MM, 24 * MM, 36 * MM], outline=150, width=3)
    field(d, 28, 11, 'ชื่อ / Name', 'SPECIMEN TEST', 1.8, 2.6)
    field(d, 28, 19, 'วันอนุญาต / Issue date', '12/11/2565', 1.8, 2.8)
    field(d, 28, 28, 'ใช้ได้ถึง / Valid until', '12/11/2570', 1.8, 2.8)
    return img, '2027-11-12 or 2027-12-11', 'Buddhist-era year 2570. 12/11 reads either way: Renew asks.'


def lifelong():
    img, d = doc(85.6, 54, 'UTOPIA RESIDENT CARD  บัตรตัวอย่าง')
    field(d, 6, 14, 'ชื่อ / Name', 'SPECIMEN ELDER', 1.8, 2.6)
    field(d, 6, 24, 'วันออกบัตร / Date of Issue', '1 มี.ค. 2566   1 Mar. 2023', 1.8, 2.6)
    field(d, 6, 34, 'วันบัตรหมดอายุ / Date of Expiry', 'ตลอดชีพ   LIFELONG', 1.8, 2.8)
    return img, 'lifelong', 'No expiry: Renew should say it is lifelong.'


def ambiguous():
    img, d = doc(85.6, 54, 'UTOPIA SPORTS CLUB  MEMBER')
    field(d, 6, 14, 'Member', 'SPECIMEN TEST', 1.9, 2.8)
    field(d, 6, 24, 'Member no.', '000-000', 1.9, 2.8)
    field(d, 6, 34, 'Expiry', '03/04/2028', 1.9, 3.0)
    return img, '2028-04-03 or 2028-03-04', 'Could be 3 April or 4 March: Renew should ask.'


def thru():
    img, d = doc(85.6, 54, 'UTOPIA CITY LIBRARY  MEMBER CARD')
    field(d, 6, 16, 'Name', 'SPECIMEN TEST', 1.9, 2.8)
    write(d, 6 * MM, 32 * MM, 'VALID THRU 08/29', 3.2)
    return img, '2029-08-31', 'Month and year only: the last day of August 2029.'


def insurance():
    img, d = doc(190, 120, 'UTOPIA MUTUAL (SPECIMEN)   Certificate of motor insurance')
    lines = ['Policy number: TEST-0001-SPECIMEN', 'Policyholder: A. Specimen', 'Vehicle: SPECIMEN-123',
             'Period of insurance: 01/04/2026 to 31/03/2027', 'Issued 20/03/2026', 'This certificate is a made-up specimen for testing.']
    for i, s in enumerate(lines):
        write(d, 8 * MM, (16 + i * 13) * MM, s, 4.2)
    return img, '2027-03-31', 'The end of the period of insurance.'


def sheets(out):
    pages, key = [], []
    layout = [[(passport, 15, 15), (visa, 15, 115)],
              [(id_front, 15, 15), (id_back, 108, 15), (licence, 15, 80), (lifelong, 108, 80), (ambiguous, 15, 145), (thru, 108, 145)],
              [(insurance, 10, 15)]]
    for p, items in enumerate(layout):
        page = Image.new('L', A4, 255); pd = ImageDraw.Draw(page)
        write(pd, 10 * MM, 4 * MM, f'Renew test specimens, sheet {p + 1} of {len(layout) + 1}. Made-up documents for testing only (SPECIMEN, Republic of Utopia). Print at actual size.', 2.6, fill=90)
        for n, (make, x, y) in enumerate(items):
            img, expect, note = make()
            page.paste(img, (round(x * MM), round(y * MM)))
            label = f'{len(key) + 1}'
            write(pd, (x - 6) * MM, y * MM, label, 4, fill=60)
            key.append({'n': len(key) + 1, 'name': make.__name__, 'sheet': p + 1, 'box': [round(x * MM), round(y * MM), img.width, img.height], 'expect': expect, 'note': note})
        pages.append(page)
    # the answer key
    page = Image.new('L', A4, 255); pd = ImageDraw.Draw(page)
    write(pd, 15 * MM, 15 * MM, 'Answer key: what Renew should find', 6)
    names = {'passport': 'Passport data page', 'visa': 'Visa', 'id_front': 'Resident card, front', 'id_back': 'Resident card, back',
             'licence': 'Driving licence', 'lifelong': 'Lifelong resident card', 'ambiguous': 'Sports club card',
             'thru': 'Library card', 'insurance': 'Insurance certificate'}
    for i, k in enumerate(key):
        y = (32 + i * 22) * MM
        write(pd, 15 * MM, y, f"{k['n']}.  {names[k['name']]}  (sheet {k['sheet']})", 4.2)
        write(pd, 22 * MM, y + 7.5 * MM, f"Expected: {k['expect']}.  {k['note']}", 3.4, fill=70)
    write(pd, 15 * MM, 245 * MM, 'Tips: photograph each one flat and straight, then at an angle, then under a lamp (glare). The', 3.4, fill=70)
    write(pd, 15 * MM, 252 * MM, 'machine-readable lines (the <<< rows) are what Renew reads first on passports, visas and card backs.', 3.4, fill=70)
    pages.append(page)
    pages[0].save(out, save_all=True, append_images=pages[1:], resolution=300)
    json.dump(key, open(re.sub(r'\.pdf$', '', out) + '-key.json', 'w'), indent=1)
    return pages, key


if __name__ == '__main__':
    sheets(sys.argv[1] if len(sys.argv) > 1 else 'renew-test-specimens.pdf')
