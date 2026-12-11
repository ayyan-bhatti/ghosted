// Remembers adverts without keeping them. We store a MinHash fingerprint, which can tell that two adverts match but can't be turned back into text.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const HASHES = 48, BANDS = 12, ROWS = HASHES / BANDS, MATCH = .7, DAY = 86400000;

function fnv(str, seed) {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return h >>> 0;
}

/** Fingerprint of the advert's four-word phrases. Null if it's too short to be distinctive. */
export function fingerprint(text) {
  const words = text.toLowerCase().replace(/\b(?:re)?posted[^\n]*ago\b|\d+ applicants/g, ' ').match(/[\p{L}\p{N}]+/gu) || [];
  if (words.length < 40) return null;
  const shingles = new Set();
  for (let i = 0; i + 4 <= words.length; i++) shingles.add(fnv(words.slice(i, i + 4).join(' '), 0));
  const sig = new Uint32Array(HASHES).fill(0xffffffff);
  for (const s of shingles) for (let k = 0; k < HASHES; k++) {
    let h = Math.imul(s ^ Math.imul(k + 1, 0x9e3779b1), 0x85ebca6b) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
    h = (h ^ (h >>> 16)) >>> 0;
    if (h < sig[k]) sig[k] = h;
  }
  return sig;
}
export const similarity = (a, b) => { let n = 0; for (let i = 0; i < HASHES; i++) if (a[i] === b[i]) n++; return n / HASHES; };
const bands = (sig) => Array.from({ length: BANDS }, (_, b) => `${b}:${fnv(Array.from(sig.slice(b * ROWS, (b + 1) * ROWS)).join(','), 1)}`);

export function openStore(file) {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS adverts (id INTEGER PRIMARY KEY, sig BLOB NOT NULL, first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, times INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS bands (key TEXT NOT NULL, advert INTEGER NOT NULL REFERENCES adverts(id), PRIMARY KEY (key, advert));
    CREATE TABLE IF NOT EXISTS tally (verdict TEXT PRIMARY KEY, n INTEGER NOT NULL);
  `);
  const q = {
    get: db.prepare('SELECT * FROM adverts WHERE id = ?'),
    band: db.prepare('SELECT advert FROM bands WHERE key = ?'),
    add: db.prepare('INSERT INTO adverts (sig, first_seen, last_seen) VALUES (?, ?, ?)'),
    addBand: db.prepare('INSERT OR IGNORE INTO bands (key, advert) VALUES (?, ?)'),
    touch: db.prepare('UPDATE adverts SET last_seen = ?, times = times + 1 WHERE id = ?'),
    count: db.prepare('INSERT INTO tally (verdict, n) VALUES (?, 1) ON CONFLICT (verdict) DO UPDATE SET n = n + 1'),
    tally: db.prepare('SELECT verdict, n FROM tally'),
  };
  return {
    /** Look an advert up, remember it, and say when we first met. */
    see(text, now = Date.now()) {
      const sig = fingerprint(text);
      if (!sig) return null;
      const keys = bands(sig), ids = new Set(keys.flatMap((k) => q.band.all(k).map((x) => x.advert)));
      let best = null, score = 0;
      for (const id of ids) {
        const row = q.get.get(id), bytes = row.sig;
        const s = similarity(sig, new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)));
        if (s > score) { score = s; best = row; }
      }
      if (best && score >= MATCH) {
        q.touch.run(now, best.id);
        return { days: Math.floor((now - best.first_seen) / DAY), times: best.times };
      }
      db.exec('BEGIN');
      try {
        const id = Number(q.add.run(new Uint8Array(sig.buffer), now, now).lastInsertRowid);
        for (const k of keys) q.addBand.run(k, id);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return null;
    },
    record(verdict) { q.count.run(verdict); },
    tally() { return Object.fromEntries(q.tally.all().map((x) => [x.verdict, x.n])); },
    close() { db.close(); },
  };
}
