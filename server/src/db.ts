import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { env } from './env.js';

fs.mkdirSync(env.DATA_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(env.DATA_DIR, 'flimmer.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, created INTEGER);
CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT, expires INTEGER);
CREATE TABLE IF NOT EXISTS mvw_entries (id TEXT PRIMARY KEY, json TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS progress (
  key TEXT PRIMARY KEY, position REAL, duration REAL, updated INTEGER, meta TEXT
);
CREATE TABLE IF NOT EXISTS downloads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title_key TEXT, mvw_id TEXT, kind TEXT, label TEXT, url TEXT, quality TEXT,
  target TEXT, status TEXT, bytes INTEGER DEFAULT 0, total INTEGER DEFAULT 0,
  error TEXT, meta TEXT, created INTEGER, updated INTEGER
);
CREATE TABLE IF NOT EXISTS imports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source TEXT, source_path TEXT UNIQUE, kind TEXT, guess_title TEXT, guess_year TEXT,
  files TEXT, size INTEGER, mtime INTEGER, stable_count INTEGER DEFAULT 0,
  status TEXT, tmdb_id INTEGER, tmdb_type TEXT, match TEXT, suggestions TEXT,
  season INTEGER, episode_start INTEGER, target TEXT, error TEXT,
  created INTEGER, updated INTEGER
);
CREATE TABLE IF NOT EXISTS watchlist (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT, year TEXT, tmdb_id INTEGER, tmdb_type TEXT, poster TEXT,
  note TEXT, status TEXT DEFAULT 'offen', created INTEGER
);
CREATE TABLE IF NOT EXISTS arm_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, message TEXT, type TEXT, created INTEGER
);
`);

export const now = () => Date.now();

export function cacheGet<T>(key: string): T | undefined {
  const row = db.prepare('SELECT value, expires FROM cache WHERE key = ?').get(key) as
    | { value: string; expires: number }
    | undefined;
  if (!row) return undefined;
  if (row.expires < now()) return undefined;
  return JSON.parse(row.value) as T;
}

/** Returns cached value even if expired (for stale-while-revalidate). */
export function cacheGetStale<T>(key: string): { value: T; fresh: boolean } | undefined {
  const row = db.prepare('SELECT value, expires FROM cache WHERE key = ?').get(key) as
    | { value: string; expires: number }
    | undefined;
  if (!row) return undefined;
  return { value: JSON.parse(row.value) as T, fresh: row.expires >= now() };
}

export function cacheSet(key: string, value: unknown, ttlMs: number) {
  db.prepare('INSERT OR REPLACE INTO cache (key, value, expires) VALUES (?, ?, ?)').run(
    key,
    JSON.stringify(value),
    now() + ttlMs,
  );
}

export function cachePrune() {
  // keep expired entries 7 days for stale fallback, then drop
  db.prepare('DELETE FROM cache WHERE expires < ?').run(now() - 7 * 86400_000);
  db.prepare('DELETE FROM mvw_entries WHERE ts < ?').run(now() - 30 * 86400_000);
  db.prepare('DELETE FROM sessions WHERE created < ?').run(now() - 90 * 86400_000);
}
