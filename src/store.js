/* Copyright (C) 2026 Anonaconda Code Lab · SPDX-License-Identifier: GPL-3.0-or-later
   ---------- Renew: keeping cards on the device ----------
   Everything stays on the device: in the browser's own database (IndexedDB) for the web version, in the Android
   app's private storage for the APK (the same database inside its WebView; Android's app backup is off). Nothing is
   sent anywhere.

   What is kept:
     cards   one record per card: name, person, kind, dates, reminders (always readable, so the timeline and the
             reminders work while Renew is locked), and its number and note when there is no passphrase
     pieces  the private parts as separate items: 'card:<id>:number', 'card:<id>:note', 'card:<id>:photo:<photo id>';
             with a passphrase each is encrypted (src/crypto.js) and tied to its place
     meta    the lock (when a passphrase is set) and small settings
   With a passphrase, a card record has sealed: true and no number or note; they live in their encrypted pieces.

   A backup is one file: a first line "RENEW-BACKUP 1", then JSON. Without a passphrase the JSON holds the cards and
   pieces as they are (the app warns that anyone with the file can read it). With one, the JSON holds only the lock
   and the whole backup encrypted with the data key, so nothing in it can be read, not even a card's name, without the
   passphrase. Restoring reads and checks the whole file first and only then replaces what is on the device.

   The storage itself is a small "backend" (get, put, del, all, replace), so the same code runs on IndexedDB in the
   app and on memory in the tests. */
const RenewStore = (() => {
  'use strict';
  const C = () => globalThis.RenewCrypto, K = () => globalThis.RenewCards;
  const MAX_PIECE = 25 * 1024 * 1024, MAX_BACKUP = 400 * 1024 * 1024, HEADER = 'RENEW-BACKUP 1\n';
  const PLACE = /^card:[0-9a-f]{24}:(number|note|photo:[0-9a-f]{24})$/;
  const te = new TextEncoder(), td = new TextDecoder('utf-8', { fatal: true });
  class Locked extends Error { constructor() { super('Renew is locked: enter your passphrase.'); this.name = 'Locked'; } }
  class BadBackup extends Error { constructor(why) { super('This isn\'t a Renew backup Renew can read' + (why ? ` (${why})` : '') + '.'); this.name = 'BadBackup'; } }
  const KEYCHECK = new TextEncoder().encode('renew:v1:keycheck');
  const PUBLIC = ['v', 'id', 'kind', 'type', 'name', 'person', 'issued', 'expires', 'lifelong', 'done', 'repeat', 'reminders', 'created', 'updated', 'history', 'photos'];
  const pick = (o, keys) => { const r = {}; for (const k of keys) if (k in o) r[k] = o[k]; return r; };
  const randomId = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
  const bytesOf = b => b instanceof Uint8Array ? b : b instanceof ArrayBuffer ? new Uint8Array(b) : null;

  // ---------- backends ----------
  function memory() {
    const db = { cards: new Map(), pieces: new Map(), meta: new Map() };
    return {
      async get(s, k) { return db[s].get(k); },
      async put(s, k, v) { db[s].set(k, v); },
      async del(s, k) { db[s].delete(k); },
      async keys(s) { return [...db[s].keys()]; },
      async all(s) { return [...db[s].values()]; },
      async replace(data) { for (const s of Object.keys(db)) { db[s] = new Map(data[s] || []); } },
      // (0.4.3, CodeRabbit D2) several writes at once: all or none (a failing write, for tests, throws before any)
      async batch(ops) {
        if (this._failNext) { this._failNext = false; throw new Error('storage'); }
        for (const [op, s, k, v] of ops) { if (op === 'put') db[s].set(k, v); else db[s].delete(k); }
      },
      _db: db
    };
  }
  function indexedDB(name) {
    const open = () => new Promise((ok, no) => {
      const r = globalThis.indexedDB.open(name || 'renew', 1);
      r.onupgradeneeded = () => { for (const s of ['cards', 'pieces', 'meta']) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
      r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
    });
    let dbp = null;
    const db = () => dbp || (dbp = open());
    const req = (stores, mode, fn) => db().then(d => new Promise((ok, no) => {
      const t = d.transaction(stores, mode); let out;
      Promise.resolve(fn(t)).then(v => { out = v; });
      t.oncomplete = () => ok(out); t.onerror = t.onabort = () => no(t.error || new Error('storage'));
    }));
    const val = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    return {
      get: (s, k) => req([s], 'readonly', t => val(t.objectStore(s).get(k))),
      put: (s, k, v) => req([s], 'readwrite', t => { t.objectStore(s).put(v, k); }),
      del: (s, k) => req([s], 'readwrite', t => { t.objectStore(s).delete(k); }),
      keys: s => req([s], 'readonly', t => val(t.objectStore(s).getAllKeys())),
      all: s => req([s], 'readonly', t => val(t.objectStore(s).getAll())),
      // everything at once in one transaction: a restore either happens completely or not at all
      replace: data => req(['cards', 'pieces', 'meta'], 'readwrite', t => {
        for (const s of ['cards', 'pieces', 'meta']) {
          const os = t.objectStore(s); os.clear();
          for (const [k, v] of data[s] || []) os.put(v, k);
        }
      }),
      // (0.4.3, CodeRabbit D2) a card's record and its pieces in one transaction: all or none
      batch: ops => req(['cards', 'pieces', 'meta'], 'readwrite', t => {
        for (const [op, s, k, v] of ops) { if (op === 'put') t.objectStore(s).put(v, k); else t.objectStore(s).delete(k); }
      }),
      // ask the browser not to clear Renew's storage when space runs low (the web version; a no-op where unsupported)
      persist: () => (navigator.storage && navigator.storage.persist ? navigator.storage.persist() : Promise.resolve(false))
    };
  }

  // ---------- the store ----------
  async function open(backend) {
    const b = backend;
    let key = null;   // the data key while unlocked (only with a passphrase)
    // (0.4.3, CodeRabbit S1) counts locks: an operation that started before a lock never sets the key afterwards
    let generation = 0;
    const setKey = (k, started) => { if (started === generation) key = k; };
    const lockRecord = () => b.get('meta', 'lock');
    const hasPassphrase = async () => !!(await lockRecord());
    const place = (id, what) => `card:${id}:${what}`;

    // a piece as it is kept: encrypted with a passphrase (Locked while locked), as it is without
    async function sealPiece(p, bytes) {
      if (bytes.length > MAX_PIECE) throw new RangeError('That photo is too large to keep.');
      if (await hasPassphrase()) { if (!key) throw new Locked(); return C().encrypt(key, bytes, p); }
      return bytes;
    }
    async function readPiece(p) {
      const v = await b.get('pieces', p);
      if (v === undefined) return null;
      if (await hasPassphrase()) { if (!key) throw new Locked(); return C().decrypt(key, bytesOf(v), p); }
      return bytesOf(v);
    }
    const readText = async p => { const v = await readPiece(p); return v ? td.decode(v) : ''; };

    const api = {
      Locked, hasPassphrase,
      locked: async () => (await hasPassphrase()) && !key,
      // every card's readable parts (for the timeline and reminders; works while locked)
      async cards() { return (await b.all('cards')).map(r => pick(r, PUBLIC.concat(['sealed']))); },
      // one card in full: its number and note too (Locked if they are sealed and Renew is locked)
      async card(id) {
        const r = await b.get('cards', id);
        if (!r) return null;
        if (!r.sealed) return Object.assign({ number: '', note: '' }, r);
        if (!key) throw new Locked();
        return Object.assign({}, r, { sealed: undefined, number: await readText(place(id, 'number')), note: await readText(place(id, 'note')) });
      },
      // keep a card from what the person entered; returns { card, problems } (nothing is kept while there are problems)
      async save(input, now) {
        const old = input && input.id ? await b.get('cards', input.id) : null;
        // (0.4.3, CodeRabbit D1) "Not renewing" stays unless the change says otherwise (the form doesn't send it)
        const keep = old ? { created: old.created, photos: old.photos } : { photos: [] };
        if (old && input && !('done' in input)) keep.done = old.done;
        const { card, problems } = K().make(Object.assign({}, input, keep), now);
        if (problems.length) return { card, problems };
        if (await hasPassphrase()) {
          if (!key) throw new Locked();
          const num = place(card.id, 'number'), note = place(card.id, 'note');
          await b.batch([['put', 'pieces', num, await sealPiece(num, te.encode(card.number))], ['put', 'pieces', note, await sealPiece(note, te.encode(card.note))],
            ['put', 'cards', card.id, Object.assign(pick(card, PUBLIC), { sealed: true })]]);
        } else await b.batch([['put', 'cards', card.id, card]]);
        return { card, problems };
      },
      async remove(id) {
        const ops = (await b.keys('pieces')).filter(k => k.startsWith(`card:${id}:`)).map(k => ['del', 'pieces', k]);
        await b.batch(ops.concat([['del', 'cards', id]]));
      },
      // photos: bytes in (already redrawn and cleaned by the page worker and Unmarked's cleaner), an id out
      async addPhoto(id, bytes) {
        const r = await b.get('cards', id), data = bytesOf(bytes);
        if (!r || !data) throw new RangeError('card');
        if (r.photos.length >= K().LIMITS.photos) throw new RangeError(`A card can have ${K().LIMITS.photos} photos at most.`);
        const pid = randomId(), p = place(id, 'photo:' + pid);
        await b.batch([['put', 'pieces', p, await sealPiece(p, data)], ['put', 'cards', id, Object.assign({}, r, { photos: r.photos.concat([pid]) })]]);
        return pid;
      },
      photo: (id, pid) => readPiece(place(id, 'photo:' + pid)),
      async removePhoto(id, pid) {
        const r = await b.get('cards', id);
        if (!r) return;
        await b.batch([['del', 'pieces', place(id, 'photo:' + pid)], ['put', 'cards', id, Object.assign({}, r, { photos: r.photos.filter(p => p !== pid) })]]);
      },

      // ---------- the passphrase ----------
      async unlock(passphrase) { const g = generation; setKey(await C().unlock(await lockRecord(), passphrase), g); },
      // ---------- fingerprint / phone-PIN unlock (0.4.0; src/quick.js, RenewKeystore.java) ----------
      // The raw data key, once, from the passphrase (WrongPassphrase otherwise); also makes sure the key check exists
      // (a known value encrypted with the data key), so a raw key from the Keystore can be checked before it's used.
      async rawKey(passphrase) {
        const lock = await lockRecord();
        if (!lock) throw new Error('There is no passphrase.');
        const raw = await C().rawKey(lock, passphrase);
        if (!(await b.get('meta', 'keycheck'))) {
          const k = await C().keyFromRaw(raw.slice());
          await b.put('meta', 'keycheck', await C().encrypt(k, KEYCHECK, 'keycheck'));
        }
        return raw;
      },
      // unlock with raw bytes from the Keystore: used only if they open the key check (Damaged otherwise, and
      // nothing changes); the bytes are zeroed either way
      async unlockWithRaw(raw) {
        const g = generation;
        const check = await b.get('meta', 'keycheck');
        if (!check) { if (raw instanceof Uint8Array) raw.fill(0); throw new (C().Damaged)('key'); }
        const k = await C().keyFromRaw(raw);
        const got = await C().decrypt(k, bytesOf(check), 'keycheck');
        if (got.length !== KEYCHECK.length || got.some((x, i) => x !== KEYCHECK[i])) throw new (C().Damaged)('key');
        setKey(k, g);
      },
      lock() { generation++; key = null; },
      // (0.3.1) everything gone, the passphrase too, in one transaction: "Forgotten your passphrase? Delete everything"
      // (0.3.0 deleted the whole database instead, which waited for Renew's own open connection and never happened)
      async wipe() { generation++; key = null; await b.replace({ cards: [], pieces: [], meta: [] }); },
      unlocked: () => !!key,
      // first passphrase: every private part is encrypted, then the lock is kept (in that order, so a passphrase is
      // never on record for data that isn't yet encrypted with it)
      async setPassphrase(passphrase, opts) {
        const g = generation;
        if (await hasPassphrase()) throw new Error('There is already a passphrase.');
        const made = await C().create(passphrase, opts);
        const records = await b.all('cards'), pieces = [];
        for (const k of await b.keys('pieces')) pieces.push([k, await C().encrypt(made.key, bytesOf(await b.get('pieces', k)), k)]);
        for (const r of records) {
          pieces.push([place(r.id, 'number'), await C().encrypt(made.key, te.encode(r.number || ''), place(r.id, 'number'))]);
          pieces.push([place(r.id, 'note'), await C().encrypt(made.key, te.encode(r.note || ''), place(r.id, 'note'))]);
        }
        const meta = (await b.keys('meta')).filter(k => k !== 'lock' && k !== 'keycheck');
        await b.replace({
          cards: records.map(r => [r.id, Object.assign(pick(r, PUBLIC), { sealed: true })]),
          pieces, meta: (await Promise.all(meta.map(async k => [k, await b.get('meta', k)]))).concat([['lock', made.lock]])
        });
        setKey(made.key, g);
      },
      async changePassphrase(oldPassphrase, newPassphrase, opts) {
        const g = generation;
        const lock = await C().relock(await lockRecord(), oldPassphrase, newPassphrase, opts);
        await b.put('meta', 'lock', lock);
        setKey(await C().unlock(lock, newPassphrase), g);
      },
      // no passphrase any more: everything decrypted and kept as it was before, then the lock removed (all at once)
      async removePassphrase(passphrase) {
        const k = await C().unlock(await lockRecord(), passphrase);
        const records = await b.all('cards'), pieces = [], open = async p => C().decrypt(k, bytesOf(await b.get('pieces', p)), p);
        const cards = [];
        for (const r of records) {
          const full = Object.assign({}, r, { number: td.decode(await open(place(r.id, 'number'))), note: td.decode(await open(place(r.id, 'note'))) });
          delete full.sealed;
          cards.push([r.id, full]);
        }
        for (const p of await b.keys('pieces')) if (/:photo:/.test(p)) pieces.push([p, await open(p)]);
        const meta = (await b.keys('meta')).filter(x => x !== 'lock' && x !== 'keycheck');
        await b.replace({ cards, pieces, meta: await Promise.all(meta.map(async x => [x, await b.get('meta', x)])) });
        key = null;
      },
      setting: k => b.get('meta', 'setting:' + k),
      setSetting: (k, v) => b.put('meta', 'setting:' + k, v),

      // ---------- backup and restore ----------
      async backup(now) {
        const all = await b.all('cards'), ids = new Set(all.map(c => c.id));
        const content = {
          cards: all,
          // (0.4.3, CodeRabbit D2) only pieces that belong to a card that exists
          pieces: await Promise.all((await b.keys('pieces')).filter(p => { const m = /^card:([^:]+):/.exec(p); return m && ids.has(m[1]); }).map(async p => [p, C().b64(bytesOf(await b.get('pieces', p)))])),
          settings: (await Promise.all((await b.keys('meta')).filter(k => k.startsWith('setting:')).map(async k => [k, await b.get('meta', k)])))
        };
        const made = K().today(now), lock = await lockRecord();
        let body;
        if (lock) {
          if (!key) throw new Locked();
          body = { v: 1, made, lock, sealed: C().b64(await C().encrypt(key, te.encode(JSON.stringify(content)), 'backup')) };
        } else body = Object.assign({ v: 1, made }, content);
        return te.encode(HEADER + JSON.stringify(body));
      },
      // what restoring a backup does to the phone's passphrase (0.3.3, security review finding 1), for the question
      // asked first: 'keep' (a plain backup on a phone with a passphrase: the restored cards are sealed with it),
      // 'replace' (an encrypted backup on a phone with a passphrase: the backup's passphrase takes its place), 'take'
      // (an encrypted backup on a phone without one: the backup's passphrase comes with it), or 'none'
      // (0.4.1) 'same': an encrypted backup whose passphrase (given, already checked against the backup) also opens this phone, so nothing changes for the
      // person; found by trying it on the phone's lock (one more PBKDF2, under a second)
      async restoreEffect(file, passphrase) {
        const d = await describe(file), mine = await hasPassphrase();
        if (!d) return null;
        if (d.sealed && mine && typeof passphrase === 'string' && passphrase) {
          try { const k = await C().rawKey(await lockRecord(), passphrase); k.fill(0); return 'same'; }
          catch (e) { if (!(e && e.name === 'WrongPassphrase')) throw e; }
        }
        return d.sealed ? (mine ? 'replace' : 'take') : (mine ? 'keep' : 'none');
      },
      // replace everything on the device with a backup's contents (the passphrase is needed for a sealed backup)
      async restore(file, passphrase) {
        const g = generation;
        const { body, content, k } = await readBackup(file, passphrase);
        const phoneLock = await lockRecord();
        if (!body.lock && phoneLock) {
          // (0.3.3, review finding 1) a plain backup on a phone with a passphrase: the phone's passphrase stays, and
          // everything restored is sealed with its data key before anything is replaced (as setPassphrase does)
          if (!key) throw new Locked();
          const pk = key, pieces = [], cards = [];
          for (const [p, data] of content.pieces) pieces.push([p, await C().encrypt(pk, data, p)]);
          for (const c of content.cards) {
            pieces.push([place(c.id, 'number'), await C().encrypt(pk, te.encode(c.number || ''), place(c.id, 'number'))]);
            pieces.push([place(c.id, 'note'), await C().encrypt(pk, te.encode(c.note || ''), place(c.id, 'note'))]);
            cards.push([c.id, Object.assign(pick(c, PUBLIC), { sealed: true })]);
          }
          if (g !== generation) throw new Locked();   // (0.4.3, S1) locked meanwhile: nothing replaced
          // (0.4.3, CodeRabbit S5) the key check goes with every restore, so a fingerprint key Android hasn't deleted
          // yet can't open the restored cards; turning fingerprint unlock on again makes a new one
          await b.replace({ cards, pieces, meta: content.settings.concat([['lock', phoneLock]]) });
          return { cards: content.cards.length, sealed: false, kept: true };
        }
        await b.replace({ cards: content.cards.map(c => [c.id, c]), pieces: content.pieces, meta: content.settings.concat(body.lock ? [['lock', body.lock]] : []) });
        setKey(k || null, g);
        return { cards: content.cards.length, sealed: !!body.lock };
      }
    };
    return api;
  }

  // Reads and checks a whole backup without changing anything: { body, content, k }. Every card goes through
  // RenewCards.make (so nothing unexpected gets in), every piece's place and size is checked, and a sealed backup must
  // open with the passphrase and decrypt whole.
  async function readBackup(file, passphrase) {
    const bytes = bytesOf(file);
    if (!bytes || bytes.length > MAX_BACKUP) throw new BadBackup('size');
    let text;
    try { text = td.decode(bytes); } catch (e) { throw new BadBackup(); }
    if (!text.startsWith(HEADER)) throw new BadBackup();
    let body;
    try { body = JSON.parse(text.slice(HEADER.length)); } catch (e) { throw new BadBackup('damaged'); }
    if (!body || body.v !== 1) throw new BadBackup('version');
    let content = body, k = null;
    if (body.lock) {
      if (typeof passphrase !== 'string' || !passphrase) throw new Locked();
      k = await C().unlock(body.lock, passphrase);   // WrongPassphrase or Damaged pass through
      try { content = JSON.parse(td.decode(await C().decrypt(k, C().unb64(body.sealed), 'backup'))); }
      catch (e) { throw new BadBackup('damaged'); }
    }
    if (!content || !Array.isArray(content.cards) || !Array.isArray(content.pieces)) throw new BadBackup('damaged');
    const ids = new Set();
    const cards = content.cards.map(raw => {
      const { card, problems } = K().make(raw);
      if (problems.length) throw new BadBackup('damaged');   // (0.4.3, CodeRabbit D4) as save() refuses such a card
      if (raw.id !== card.id || ids.has(card.id)) throw new BadBackup('damaged');
      ids.add(card.id);
      card.created = raw.created && K().isDay(raw.created) ? raw.created : card.created;
      card.updated = raw.updated && K().isDay(raw.updated) ? raw.updated : card.updated;
      if (body.lock) { const s = pick(card, PUBLIC); s.sealed = true; return s; }
      return card;
    });
    const pieces = content.pieces.map(entry => {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || !PLACE.test(entry[0]) || !ids.has(entry[0].slice(5, 29))) throw new BadBackup('damaged');
      let data;
      try { data = C().unb64(entry[1]); } catch (e) { throw new BadBackup('damaged'); }
      if (data.length > MAX_PIECE) throw new BadBackup('size');
      return [entry[0], data];
    });
    // with a passphrase every sealed piece must open now, not months later when a photo is wanted
    if (k) for (const [p, d] of pieces) await C().decrypt(k, d, p).catch(() => { throw new BadBackup('damaged'); });
    const settings = (Array.isArray(content.settings) ? content.settings : [])
      .filter(s => Array.isArray(s) && typeof s[0] === 'string' && /^setting:[\w-]{1,40}$/.test(s[0]) && JSON.stringify(s[1] ?? null).length < 2000);
    return { body, content: { cards, pieces, settings }, k };
  }
  // what a backup is, without the passphrase: whether it is sealed, when it was made, how many cards (plain ones only)
  async function describe(file) {
    try {
      const bytes = bytesOf(file);
      if (!bytes || bytes.length > MAX_BACKUP) return null;   // (0.4.3, CodeRabbit D9) the limit before reading
      const text = td.decode(bytes);
      if (!text.startsWith(HEADER)) return null;
      const body = JSON.parse(text.slice(HEADER.length));
      return { sealed: !!body.lock, made: typeof body.made === 'string' ? body.made : null, cards: body.lock ? null : (Array.isArray(body.cards) ? body.cards.length : null) };
    } catch (e) { return null; }
  }

  return { open, memory, indexedDB, describe, readBackup, Locked, BadBackup, HEADER };
})();
if (typeof globalThis !== 'undefined') globalThis.RenewStore = RenewStore;
