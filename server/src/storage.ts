import fs from 'node:fs';
import path from 'node:path';
import { db } from './db.js';
import { env } from './env.js';
import { getSettings } from './settings.js';

/**
 * Storage locations ("Speicherorte"), e.g. SD card and USB disk.
 * Each storage has Filme/ and Serien/ below its path. Jellyfin must see the same folder,
 * by default under the same path (mount it identically in both containers), or under jellyfinPath.
 */
export interface Storage {
  id: string;
  name: string;
  path: string;
  jellyfinPath?: string;
}

db.exec('CREATE TABLE IF NOT EXISTS series_storage (title_key TEXT PRIMARY KEY, storage_id TEXT)');

export function storages(): Storage[] {
  const list = getSettings().storages;
  return list.length ? list : [{ id: 'default', name: 'Standard', path: env.MEDIA_DIR }];
}

export function getStorage(id?: string | null): Storage {
  const all = storages();
  return all.find((s) => s.id === id) ?? all.find((s) => s.id === getSettings().defaultStorage) ?? all[0];
}

export const moviesDir = (id?: string | null) => path.join(getStorage(id).path, 'Filme');
export const seriesDir = (id?: string | null) => path.join(getStorage(id).path, 'Serien');

export function ensureStorageDirs() {
  for (const s of storages()) {
    try {
      fs.mkdirSync(path.join(s.path, 'Filme'), { recursive: true });
      fs.mkdirSync(path.join(s.path, 'Serien'), { recursive: true });
    } catch (err) {
      console.warn('[storage]', s.name, (err as Error).message);
    }
  }
}

/** The storage a file lives on (longest matching root). */
export function storageOf(absPath: string): Storage | undefined {
  return storages()
    .filter((s) => absPath === s.path || absPath.startsWith(s.path.replace(/\/+$/, '') + '/'))
    .sort((a, b) => b.path.length - a.path.length)[0];
}

export function seriesStorageId(titleKey: string): string | undefined {
  const r = db.prepare('SELECT storage_id FROM series_storage WHERE title_key = ?').get(titleKey) as { storage_id: string } | undefined;
  return r?.storage_id;
}

export function setSeriesStorage(titleKey: string, storageId: string) {
  db.prepare('INSERT OR REPLACE INTO series_storage (title_key, storage_id) VALUES (?, ?)').run(titleKey, storageId);
}

/** If a series folder already exists on some storage, keep using that one. */
export function findExistingSeriesStorage(folderName: string): string | undefined {
  for (const s of storages()) if (fs.existsSync(path.join(s.path, 'Serien', folderName))) return s.id;
  return undefined;
}

export function storageInfo() {
  return storages().map((s) => {
    let total = 0;
    let free = 0;
    let ok = false;
    try {
      const st = fs.statfsSync(s.path);
      total = st.blocks * st.bsize;
      free = st.bavail * st.bsize;
      fs.accessSync(s.path, fs.constants.W_OK);
      ok = true;
    } catch {
      /* not mounted / not writable */
    }
    return { ...s, total, free, ok, isDefault: s.id === getStorage().id };
  });
}
