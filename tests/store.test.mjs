// Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
// Keeping cards (src/store.js) on the in-memory backend: saving, photos, the passphrase (set, lock, unlock, change,
// remove), what is readable while locked, and backups (plain and sealed), including damaged and edited files.
// The IndexedDB backend is checked in a real browser by tools/check-store-browser.py.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
for (const f of ['crypto.js', 'cards.js', 'store.js']) vm.runInThisContext(readFileSync(new URL('../src/' + f, import.meta.url), 'utf8'));
const S = globalThis.RenewStore, C = globalThis.RenewCrypto;
const FAST = { iterations: 100000 };
const NOW = new Date('2026-12-21T10:00:00');
const JPEG = new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const fresh = async () => { const be = S.memory(); return { be, s: await S.open(be) }; };
const passport = { name: 'Passport', kind: 'document', type: 'passport', expires: '2031-04-15', number: 'X0000000', note: 'Kept in the drawer' };
const dump = be => JSON.stringify([...be._db.cards.values()]) + JSON.stringify([...be._db.pieces.entries()].map(([k, v]) => [k, Buffer.from(v).toString('latin1')]));

test('saving and reading a card without a passphrase', async () => {
  const { s } = await fresh();
  const { card, problems } = await s.save(passport, NOW);
  assert.deepEqual(problems, []);
  const back = await s.card(card.id);
  assert.equal(back.number, 'X0000000'); assert.equal(back.note, 'Kept in the drawer'); assert.equal(back.expires, '2031-04-15');
  assert.equal((await s.cards()).length, 1);
  const { problems: p2 } = await s.save({ name: '', expires: '2031-02-30' }, NOW);
  assert.deepEqual(p2, ['name', 'expires']);
  assert.equal((await s.cards()).length, 1, 'nothing kept while there are problems');
});

test('editing keeps the card\'s photos and creation date; removing takes its photos too', async () => {
  const { s, be } = await fresh();
  const { card } = await s.save(passport, NOW);
  const pid = await s.addPhoto(card.id, JPEG);
  const { card: edited } = await s.save(Object.assign({}, card, { name: 'My passport', photos: [] }), new Date('2027-01-05T10:00:00'));
  assert.deepEqual(edited.photos, [pid]); assert.equal(edited.created, '2026-12-21'); assert.equal(edited.updated, '2027-01-05');
  assert.deepEqual(await s.photo(card.id, pid), JPEG);
  await s.remove(card.id);
  assert.equal(be._db.pieces.size, 0); assert.equal(be._db.cards.size, 0);
});

test('setting a passphrase seals numbers, notes and photos; names and dates stay readable while locked', async () => {
  const { s, be } = await fresh();
  const { card } = await s.save(passport, NOW);
  const pid = await s.addPhoto(card.id, JPEG);
  await s.setPassphrase('five plain words to remember', FAST);
  const stored = dump(be);
  for (const secret of ['X0000000', 'Kept in the drawer', 'JFIF']) assert.ok(!stored.includes(secret), secret + ' is not stored readable');
  s.lock();
  assert.equal(await s.locked(), true);
  const list = await s.cards();
  assert.equal(list[0].name, 'Passport'); assert.equal(list[0].expires, '2031-04-15'); assert.equal(list[0].sealed, true);
  assert.ok(!('number' in list[0]) && !('note' in list[0]));
  await assert.rejects(s.card(card.id), S.Locked);
  await assert.rejects(s.photo(card.id, pid), S.Locked);
  await assert.rejects(s.save(passport, NOW), S.Locked, 'no new private data while locked');
  await assert.rejects(s.unlock('wrong words'), C.WrongPassphrase);
  await s.unlock('five plain words to remember');
  const full = await s.card(card.id);
  assert.equal(full.number, 'X0000000'); assert.equal(full.note, 'Kept in the drawer'); assert.equal(full.sealed, undefined);
  assert.deepEqual(await s.photo(card.id, pid), JPEG);
});

test('cards saved after the passphrase are sealed too; settings survive', async () => {
  const { s, be } = await fresh();
  await s.setSetting('time', '09:00');
  await s.setPassphrase('sealed from the start', FAST);
  const { card } = await s.save(Object.assign({}, passport, { number: 'NEW-123' }), NOW);
  assert.ok(!dump(be).includes('NEW-123'));
  assert.equal((await s.card(card.id)).number, 'NEW-123');
  assert.equal(await s.setting('time'), '09:00');
  await assert.rejects(s.setPassphrase('again', FAST), /already/);
});

test('changing the passphrase: the old one stops working, everything opens with the new one', async () => {
  const { s } = await fresh();
  const { card } = await s.save(passport, NOW);
  await s.setPassphrase('old words here', FAST);
  await assert.rejects(s.changePassphrase('not it', 'new words now', FAST), C.WrongPassphrase);
  await s.changePassphrase('old words here', 'new words now', FAST);
  s.lock();
  await assert.rejects(s.unlock('old words here'), C.WrongPassphrase);
  await s.unlock('new words now');
  assert.equal((await s.card(card.id)).number, 'X0000000');
});

test('removing the passphrase: everything back as before, readable without unlocking', async () => {
  const { s, be } = await fresh();
  const { card } = await s.save(passport, NOW);
  const pid = await s.addPhoto(card.id, JPEG);
  await s.setPassphrase('going away', FAST);
  await assert.rejects(s.removePassphrase('wrong'), C.WrongPassphrase);
  assert.equal(await s.hasPassphrase(), true, 'a wrong passphrase changes nothing');
  await s.removePassphrase('going away');
  assert.equal(await s.hasPassphrase(), false);
  const full = await s.card(card.id);
  assert.equal(full.number, 'X0000000'); assert.equal(full.note, 'Kept in the drawer');
  assert.deepEqual(await s.photo(card.id, pid), JPEG);
  assert.ok(!dump(be).includes('"sealed"'));
});

test('a plain backup restores everything on a new device (and says it is not sealed)', async () => {
  const { s } = await fresh();
  const { card } = await s.save(passport, NOW);
  const pid = await s.addPhoto(card.id, JPEG);
  await s.setSetting('time', '08:30');
  const file = await s.backup(NOW);
  assert.ok(new TextDecoder().decode(file.subarray(0, 15)) === 'RENEW-BACKUP 1\n');
  assert.deepEqual(await S.describe(file), { sealed: false, made: '2026-12-21', cards: 1 });
  const other = await S.open(S.memory());
  assert.deepEqual(await other.restore(file), { cards: 1, sealed: false });
  assert.equal((await other.card(card.id)).number, 'X0000000');
  assert.deepEqual(await other.photo(card.id, pid), JPEG);
  assert.equal(await other.setting('time'), '08:30');
});

test('a sealed backup: nothing readable in the file, not even names; restores only with the passphrase', async () => {
  const { s } = await fresh();
  const { card } = await s.save(passport, NOW);
  const pid = await s.addPhoto(card.id, JPEG);
  await s.setPassphrase('backup words five here', FAST);
  const file = await s.backup(NOW);
  const text = new TextDecoder().decode(file);
  for (const secret of ['Passport', 'X0000000', 'drawer', '2031', card.id]) assert.ok(!text.includes(secret), secret);
  assert.deepEqual(await S.describe(file), { sealed: true, made: '2026-12-21', cards: null });
  const other = await S.open(S.memory());
  await assert.rejects(other.restore(file), S.Locked);
  await assert.rejects(other.restore(file, 'wrong words'), C.WrongPassphrase);
  assert.equal((await other.cards()).length, 0, 'a failed restore changes nothing');
  assert.deepEqual(await other.restore(file, 'backup words five here'), { cards: 1, sealed: true });
  assert.equal(await other.hasPassphrase(), true); assert.equal(await other.locked(), false);
  assert.equal((await other.card(card.id)).number, 'X0000000');
  assert.deepEqual(await other.photo(card.id, pid), JPEG);
  other.lock();
  await other.unlock('backup words five here');
  s.lock();
  await assert.rejects(s.backup(NOW), S.Locked, 'a sealed backup needs Renew unlocked');
});

test('restoring replaces what is on the device, all at once', async () => {
  const { s: a } = await fresh();
  await a.save(passport, NOW);
  const file = await a.backup(NOW);
  const { s: b } = await fresh();
  await b.save({ name: 'Something else', expires: '2027-01-01' }, NOW);
  await b.restore(file);
  assert.deepEqual((await b.cards()).map(c => c.name), ['Passport']);
});

test('damaged or edited backups are refused before anything changes', async () => {
  const { s } = await fresh();
  const { card } = await s.save(passport, NOW);
  await s.addPhoto(card.id, JPEG);
  const good = new TextDecoder().decode(await s.backup(NOW));
  const target = await S.open(S.memory());
  await target.save({ name: 'Keep me', expires: '2027-01-01' }, NOW);
  const enc = x => new TextEncoder().encode(x);
  const body = JSON.parse(good.slice(S.HEADER.length));
  const variants = {
    'not a backup': enc('hello'),
    'cut off': enc(good.slice(0, good.length - 40)),
    'other version': enc(S.HEADER + JSON.stringify(Object.assign({}, body, { v: 2 }))),
    'piece for a card that isn\'t there': enc(S.HEADER + JSON.stringify(Object.assign({}, body, { pieces: [['card:' + 'f'.repeat(24) + ':photo:' + 'a'.repeat(24), 'AAAA']] }))),
    'odd place': enc(S.HEADER + JSON.stringify(Object.assign({}, body, { pieces: [['../../etc', 'AAAA']] }))),
    'same card twice': enc(S.HEADER + JSON.stringify(Object.assign({}, body, { cards: [body.cards[0], body.cards[0]] }))),
    'not utf-8': new Uint8Array([0xff, 0xfe, 0x00])
  };
  for (const [name, file] of Object.entries(variants)) await assert.rejects(target.restore(file), S.BadBackup, name);
  assert.deepEqual((await target.cards()).map(c => c.name), ['Keep me']);
  // unknown fields in a card are dropped on the way in
  const extra = enc(S.HEADER + JSON.stringify(Object.assign({}, body, { cards: [Object.assign({}, body.cards[0], { script: '<x>' })] })));
  await target.restore(extra);
  assert.ok(!('script' in (await target.card(card.id))));
});

test('a sealed backup that was tampered with is refused, even in a photo nobody has opened yet', async () => {
  const { s } = await fresh();
  const { card } = await s.save(passport, NOW);
  await s.addPhoto(card.id, JPEG);
  await s.setPassphrase('tamper check words', FAST);
  const body = JSON.parse(new TextDecoder().decode(await s.backup(NOW)).slice(S.HEADER.length));
  const sealed = C.unb64(body.sealed); sealed[sealed.length - 5] ^= 1;
  const file = new TextEncoder().encode(S.HEADER + JSON.stringify(Object.assign({}, body, { sealed: C.b64(sealed) })));
  await assert.rejects((await S.open(S.memory())).restore(file, 'tamper check words'), S.BadBackup);
  const weak = new TextEncoder().encode(S.HEADER + JSON.stringify(Object.assign({}, body, { lock: Object.assign({}, body.lock, { iterations: 1 }) })));
  await assert.rejects((await S.open(S.memory())).restore(weak, 'tamper check words'), C.Damaged, 'a lock edited to fewer rounds');
});

test('a sealed backup whose photos were swapped between cards inside the seal is refused', async () => {
  const { s } = await fresh();
  const { card: a } = await s.save(passport, NOW);
  const { card: b } = await s.save({ name: 'Visa', expires: '2027-06-30' }, NOW);
  const pa = await s.addPhoto(a.id, JPEG), pb = await s.addPhoto(b.id, new Uint8Array([1, 2, 3]));
  await s.setPassphrase('swap test words', FAST);
  const body = JSON.parse(new TextDecoder().decode(await s.backup(NOW)).slice(S.HEADER.length));
  // someone with the passphrase (or a faulty older version) re-seals the backup with the two photos' places swapped
  const key = await C.unlock(body.lock, 'swap test words');
  const content = JSON.parse(new TextDecoder().decode(await C.decrypt(key, C.unb64(body.sealed), 'backup')));
  const ia = content.pieces.findIndex(x => x[0].endsWith(pa)), ib = content.pieces.findIndex(x => x[0].endsWith(pb));
  [content.pieces[ia][1], content.pieces[ib][1]] = [content.pieces[ib][1], content.pieces[ia][1]];
  const resealed = C.b64(await C.encrypt(key, new TextEncoder().encode(JSON.stringify(content)), 'backup'));
  const file = new TextEncoder().encode(S.HEADER + JSON.stringify(Object.assign({}, body, { sealed: resealed })));
  await assert.rejects((await S.open(S.memory())).restore(file, 'swap test words'), S.BadBackup);
});

test('limits: photos per card and photo size', async () => {
  const { s } = await fresh();
  const { card } = await s.save(passport, NOW);
  for (let i = 0; i < 12; i++) await s.addPhoto(card.id, JPEG);
  await assert.rejects(s.addPhoto(card.id, JPEG), RangeError);
  const { card: c2 } = await s.save({ name: 'Big', expires: '2027-01-01' }, NOW);
  await assert.rejects(s.addPhoto(c2.id, new Uint8Array(25 * 1024 * 1024 + 1)), RangeError);
});

test('0.3.1: wipe removes every card, photo, setting and the passphrase, at once', async () => {
  const { be, s } = await fresh();
  const { card } = await s.save(passport, NOW);
  await s.addPhoto(card.id, JPEG);
  await s.setSetting('order', 'mdy');
  await s.setPassphrase('correct horse battery', FAST);
  await s.wipe();
  assert.deepEqual(await s.cards(), []);
  assert.equal(await s.hasPassphrase(), false);
  assert.equal(await s.setting('order'), undefined);
  assert.equal(s.unlocked(), false);
  assert.equal(dump(be).length < 40, true, 'nothing stored: ' + dump(be).length);
});

test('0.3.3 (review finding 1): a plain backup restored on a phone with a passphrase keeps the passphrase', async () => {
  // the backup: made on a phone with no passphrase
  const a = await fresh();
  const { card } = await a.s.save(passport, NOW);
  await a.s.addPhoto(card.id, JPEG);
  const plain = await a.s.backup(NOW);
  // the phone: a passphrase set, unlocked
  const { be, s } = await fresh();
  await s.save({ name: 'Old card', kind: 'other' }, NOW);
  await s.setPassphrase('phone passphrase', FAST);
  assert.equal(await s.restoreEffect(plain), 'keep');
  const r = await s.restore(plain);
  assert.equal(r.kept, true); assert.equal(r.cards, 1);
  assert.equal(await s.hasPassphrase(), true, 'the passphrase stays');
  const cs = await s.cards();
  assert.deepEqual(cs.map(c => c.name), ['Passport']); assert.equal(cs[0].sealed, true);
  for (const secret of ['X0000000', 'drawer', Buffer.from(JPEG).toString('latin1')]) assert.ok(!dump(be).includes(secret), `"${secret}" is sealed`);
  // opens with the phone's passphrase, after locking
  s.lock();
  await assert.rejects(s.card(card.id), { name: 'Locked' });
  await s.unlock('phone passphrase');
  const back = await s.card(card.id);
  assert.equal(back.number, 'X0000000'); assert.equal(back.note, 'Kept in the drawer');
  assert.deepEqual(Array.from(await s.photo(card.id, back.photos[0])), Array.from(JPEG));
  // while locked, nothing is restored at all
  s.lock();
  await assert.rejects(s.restore(plain), { name: 'Locked' });
});

test('0.3.3 (review finding 1): an encrypted backup brings its own passphrase, replacing the phone\'s', async () => {
  const a = await fresh();
  const { card } = await a.s.save(passport, NOW);
  await a.s.setPassphrase('backup passphrase', FAST);
  const sealed = await a.s.backup(NOW);
  // a phone with another passphrase
  const p = await fresh();
  await p.s.setPassphrase('phone passphrase', FAST);
  assert.equal(await p.s.restoreEffect(sealed), 'replace');
  assert.equal(await p.s.restoreEffect(sealed, 'backup passphrase'), 'replace', 'a different passphrase');
  assert.equal(await p.s.restoreEffect(await p.s.backup(NOW), 'phone passphrase'), 'same', '(0.4.1) made with the phone\'s own passphrase');
  await p.s.restore(sealed, 'backup passphrase');
  p.s.lock();
  await assert.rejects(p.s.unlock('phone passphrase'), { name: 'WrongPassphrase' });
  await p.s.unlock('backup passphrase');
  assert.equal((await p.s.card(card.id)).number, 'X0000000');
  // a phone without one takes the backup's; a plain backup on a plain phone changes nothing
  const q = await fresh();
  assert.equal(await q.s.restoreEffect(sealed), 'take');
  await q.s.restore(sealed, 'backup passphrase');
  assert.equal(await q.s.hasPassphrase(), true);
  const r = await fresh();
  assert.equal(await r.s.restoreEffect(await (await fresh()).s.backup(NOW)), 'none');
  assert.equal(await r.s.restoreEffect(new Uint8Array([1, 2, 3])), null);
});


// ---------- 0.4.3: CodeRabbit's review of PR #1 (claude/renew-coderabbit-triage.md) ----------
test('0.4.3 D1: editing a "Not renewing" card keeps it that way', async () => {
  const { s } = await fresh();
  const { card } = await s.save(Object.assign({}, passport, { done: true }), NOW);
  const { card: edited } = await s.save({ id: card.id, name: 'Passport', kind: 'document', type: 'passport', expires: '2031-04-15', note: 'moved' }, NOW);
  assert.equal(edited.done, true);
  assert.equal((await s.cards())[0].done, true);
  const { card: back } = await s.save({ id: card.id, name: 'Passport', kind: 'document', type: 'passport', expires: '2031-04-15', done: false }, NOW);
  assert.equal(back.done, false, 'an explicit change still works');
});

test('0.4.3 D2: a card change is all or nothing; backups leave out pieces with no card', async () => {
  const { be, s } = await fresh();
  await s.setPassphrase('five plain words to remember', FAST);
  be._failNext = true;
  await assert.rejects(s.save(passport, NOW), /storage/);
  assert.equal(be._db.cards.size, 0); assert.equal(be._db.pieces.size, 0, 'no number or note piece without its card');
  const { card } = await s.save(passport, NOW);
  be._failNext = true;
  await assert.rejects(s.remove(card.id), /storage/);
  assert.equal((await s.card(card.id)).number, 'X0000000', 'nothing half-removed');
  be._failNext = true;
  await assert.rejects(s.addPhoto(card.id, JPEG), /storage/);
  assert.deepEqual((await s.cards())[0].photos, []); assert.equal([...be._db.pieces.keys()].filter(k => k.includes(':photo:')).length, 0);
  // a piece left behind by an older version: not in the backup, and the passphrase can still be removed
  be._db.pieces.set('card:gone:number', new Uint8Array(40));
  const other = await fresh();
  await other.s.restore(await s.backup(NOW), 'five plain words to remember');
  assert.ok(![...other.be._db.pieces.keys()].some(k => k.startsWith('card:gone:')));
});

test('0.4.3 S1: a lock while the passphrase is changed or a backup restored is never undone', async () => {
  const { s } = await fresh();
  await s.save(passport, NOW);
  await s.setPassphrase('five plain words to remember', FAST);
  const p = s.changePassphrase('five plain words to remember', 'another five words here', FAST);
  s.lock();
  await p;
  assert.equal(s.unlocked(), false, 'still locked after the change finished');
  await s.unlock('another five words here');
  const file = await s.backup(NOW);
  const r = s.restore(file, 'another five words here');
  s.lock();
  await r;
  assert.equal(s.unlocked(), false, 'still locked after the restore finished');
  // set while locking: the new passphrase is kept, the app stays locked
  const f2 = await fresh();
  const sp = f2.s.setPassphrase('five plain words to remember', FAST);
  f2.s.lock(); await sp;
  assert.equal(f2.s.unlocked(), false); assert.equal(await f2.s.hasPassphrase(), true);
  // a plain backup restored while locking: nothing replaced
  const plain = await (async () => { const o = await fresh(); await o.s.save({ name: 'Gym', kind: 'other' }, NOW); return o.s.backup(NOW); })();
  await s.unlock('another five words here');
  const rk = s.restore(plain);
  s.lock();
  await assert.rejects(rk, { name: 'Locked' });
  assert.deepEqual((await s.cards()).map(c => c.name), ['Passport']);
});

test('0.4.3 S5: every restore drops the fingerprint key check', async () => {
  const { be, s } = await fresh();
  await s.setPassphrase('five plain words to remember', FAST);
  (await s.rawKey('five plain words to remember')).fill(0);
  assert.ok(be._db.meta.has('keycheck'));
  const plain = await (async () => { const o = await fresh(); await o.s.save({ name: 'Gym', kind: 'other' }, NOW); return o.s.backup(NOW); })();
  await s.restore(plain);
  assert.ok(!be._db.meta.has('keycheck'), 'the "keep" restore too');
});

test('0.4.3 D4, D9: backups with an impossible date, or too large, are refused before anything changes', async () => {
  const { s } = await fresh();
  await s.save(passport, NOW);
  const good = JSON.parse(new TextDecoder().decode(await s.backup(NOW)).slice(S.HEADER.length));
  good.cards[0].expires = '2031-02-30';
  const bad = new TextEncoder().encode(S.HEADER + JSON.stringify(good));
  await assert.rejects(s.restore(bad), { name: 'BadBackup' });
  assert.equal((await s.cards())[0].expires, '2031-04-15');
  const huge = new Uint8Array(400 * 1024 * 1024 + 1);
  assert.equal(await S.describe(huge), null);
});
