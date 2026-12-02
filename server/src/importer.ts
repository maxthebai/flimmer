import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { db, now } from './db.js';
import { env } from './env.js';
import { getSettings } from './settings.js';
import { tmdbDetails, tmdbEnabled, tmdbSuggestions, TmdbMatch } from './sources/tmdb.js';
import {
  MOVIES_DIR,
  SERIES_DIR,
  episodeFileBase,
  guessFromName,
  isVideo,
  movieFileBase,
  movieFolderName,
  moveFile,
  saveImage,
  seriesFolderName,
  walk,
  writeEpisodeNfo,
  writeMovieNfo,
  writeShowNfo,
} from './media.js';
import { jfRefreshLibrary } from './jellyfin.js';
import { addArmEvent } from './arm.js';
import { notify } from './notify.js';
import { findExistingSeriesStorage } from './storage.js';

export const UPLOAD_DIR = () => path.join(env.MEDIA_DIR, '.flimmer-uploads');

export interface ImportRow {
  id: number;
  source: 'arm' | 'upload';
  source_path: string;
  kind: 'movie' | 'tv';
  guess_title: string;
  guess_year: string | null;
  files: string;
  size: number;
  mtime: number;
  stable_count: number;
  status: 'waiting' | 'matching' | 'review' | 'importing' | 'done' | 'error' | 'ignored';
  tmdb_id: number | null;
  tmdb_type: string | null;
  match: string | null;
  suggestions: string | null;
  season: number | null;
  episode_start: number | null;
  target: string | null;
  error: string | null;
  created: number;
  updated: number;
}

const STABLE_MS = 90_000;

export function listImports() {
  return (db.prepare("SELECT * FROM imports WHERE status != 'ignored' ORDER BY id DESC LIMIT 200").all() as unknown as ImportRow[]).map(view);
}

function view(r: ImportRow) {
  return {
    ...r,
    files: JSON.parse(r.files || '[]') as { file: string; size: number }[],
    match: r.match ? (JSON.parse(r.match) as TmdbMatch) : null,
    suggestions: r.suggestions ? (JSON.parse(r.suggestions) as TmdbMatch[]) : [],
  };
}

function getImport(id: number) {
  return db.prepare('SELECT * FROM imports WHERE id = ?').get(id) as unknown as ImportRow | undefined;
}

// ---------------- ARM folder scanner ----------------

let scanning = false;

/** Scan ARM's completed folder for finished rips. */
export async function scanArm() {
  const dir = env.ARM_COMPLETED_DIR;
  if (!dir || scanning || !fs.existsSync(dir)) return;
  scanning = true;
  try {
    const files = (await walk(dir)).filter((f) => isVideo(f.file) && !f.file.endsWith('.part'));
    const groups = new Map<string, { files: typeof files; kind: 'movie' | 'tv' }>();
    for (const f of files) {
      const parts = path.relative(dir, f.file).split(path.sep);
      const typeDir = parts[0].toLowerCase();
      if (typeDir === 'music') continue;
      let root: string;
      let kind: 'movie' | 'tv' = 'movie';
      if (['movies', 'movie', 'tv', 'series', 'unidentified', 'filme', 'serien'].includes(typeDir) && parts.length > 2) {
        root = path.join(dir, parts[0], parts[1]);
        kind = ['tv', 'series', 'serien'].includes(typeDir) ? 'tv' : 'movie';
      } else if (parts.length > 1) {
        root = path.join(dir, parts[0]);
      } else {
        root = f.file;
      }
      const g = groups.get(root) ?? { files: [], kind };
      g.files.push(f);
      groups.set(root, g);
    }
    for (const [root, g] of groups) await trackCandidate('arm', root, g.kind, g.files);
  } finally {
    scanning = false;
  }
}

async function trackCandidate(source: 'arm' | 'upload', root: string, kind: 'movie' | 'tv', files: { file: string; size: number; mtime: number }[]) {
  const size = files.reduce((a, f) => a + f.size, 0);
  const mtime = Math.max(...files.map((f) => f.mtime));
  const existing = db.prepare('SELECT * FROM imports WHERE source_path = ?').get(root) as unknown as ImportRow | undefined;
  const fileList = JSON.stringify(files.map((f) => ({ file: f.file, size: f.size })).sort((a, b) => b.size - a.size));
  if (!existing) {
    const name = path.basename(root);
    const g = guessFromName(name);
    db.prepare(
      'INSERT INTO imports (source, source_path, kind, guess_title, guess_year, files, size, mtime, stable_count, status, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    ).run(source, root, g.season ? 'tv' : kind, g.title, g.year ? String(g.year) : null, fileList, size, mtime, 0, 'waiting', now(), now());
    return;
  }
  if (existing.status !== 'waiting') return;
  if (existing.size !== size || existing.mtime !== mtime) {
    db.prepare('UPDATE imports SET size = ?, mtime = ?, files = ?, stable_count = 0, updated = ? WHERE id = ?').run(size, mtime, fileList, now(), existing.id);
    return;
  }
  if (Date.now() - mtime < STABLE_MS) return;
  db.prepare('UPDATE imports SET stable_count = stable_count + 1, updated = ? WHERE id = ?').run(now(), existing.id);
  if (existing.stable_count + 1 >= 1) await matchImport(existing.id, true);
}

/** Look up TMDB suggestions; auto-import confident movie matches from ARM. */
export async function matchImport(id: number, allowAuto = false) {
  const r = getImport(id);
  if (!r) return;
  db.prepare("UPDATE imports SET status = 'matching', updated = ? WHERE id = ?").run(now(), id);
  let suggestions: TmdbMatch[] = [];
  try {
    suggestions = await tmdbSuggestions(r.kind === 'tv' ? 'tv' : 'movie', r.guess_title, r.guess_year ? Number(r.guess_year) : undefined);
  } catch (err) {
    console.warn('[import] tmdb', (err as Error).message);
  }
  const best = suggestions[0];
  db.prepare('UPDATE imports SET suggestions = ?, match = ?, tmdb_id = ?, tmdb_type = ?, status = ?, updated = ? WHERE id = ?').run(
    JSON.stringify(suggestions),
    best ? JSON.stringify(best) : null,
    best?.id ?? null,
    best?.type ?? null,
    'review',
    now(),
    id,
  );
  const s = getSettings();
  if (allowAuto && r.source === 'arm' && s.armAutoImport && r.kind === 'movie' && best && (best.score ?? 0) >= 0.85) {
    await runImport(id, { tmdbId: best.id, tmdbType: 'movie' });
  } else {
    addArmEvent('Prüfung nötig', `„${r.guess_title}“ wartet auf Zuordnung`, 'warning');
    void notify('Rip wartet auf Zuordnung', `„${r.guess_title}“ – bitte in Flimmer unter ARM & Import bestätigen.`, 'review');
  }
}

export interface ImportChoice {
  tmdbId?: number;
  tmdbType?: 'movie' | 'tv';
  title?: string;
  year?: number;
  season?: number;
  episodeStart?: number;
  kind?: 'movie' | 'tv';
  storage?: string;
}

export async function runImport(id: number, choice: ImportChoice) {
  const r = getImport(id);
  if (!r) throw new Error('Import nicht gefunden');
  if (['importing', 'done'].includes(r.status)) return;
  const kind = choice.kind ?? (choice.tmdbType === 'tv' ? 'tv' : choice.tmdbType === 'movie' ? 'movie' : r.kind);
  db.prepare("UPDATE imports SET status = 'importing', kind = ?, updated = ? WHERE id = ?").run(kind, now(), id);
  try {
    const target = kind === 'tv' ? await importSeries(r, choice) : await importMovie(r, choice);
    db.prepare("UPDATE imports SET status = 'done', target = ?, tmdb_id = ?, tmdb_type = ?, error = NULL, updated = ? WHERE id = ?").run(
      target,
      choice.tmdbId ?? null,
      choice.tmdbType ?? null,
      now(),
      id,
    );
    if (choice.tmdbId) {
      db.prepare("UPDATE watchlist SET status = 'in Bibliothek' WHERE tmdb_id = ?").run(choice.tmdbId);
    }
    addArmEvent('Importiert', path.basename(target), 'success');
    void notify('Neu in der Bibliothek', path.basename(target).replace(/\.[^.]+$/, ''), 'import');
    setTimeout(() => void jfRefreshLibrary(), 2000);
  } catch (err) {
    console.error('[import]', err);
    db.prepare("UPDATE imports SET status = 'error', error = ?, updated = ? WHERE id = ?").run((err as Error).message, now(), id);
    throw err;
  }
}

async function importMovie(r: ImportRow, c: ImportChoice) {
  const files = (JSON.parse(r.files) as { file: string; size: number }[]).filter((f) => fs.existsSync(f.file));
  if (!files.length) throw new Error('Keine Videodateien mehr vorhanden');
  const details = c.tmdbId && tmdbEnabled() ? await tmdbDetails('movie', c.tmdbId) : undefined;
  const title = details?.title ?? c.title ?? r.guess_title;
  const year = details?.year ?? c.year ?? (r.guess_year ? Number(r.guess_year) : undefined);
  const folder = path.join(MOVIES_DIR(c.storage), movieFolderName(title, year, details?.id));
  const base = movieFileBase(title, year);
  const keep = !getSettings().importDeleteSource && r.source === 'arm';
  const [main, ...extras] = files.sort((a, b) => b.size - a.size);
  const mainTarget = path.join(folder, base + path.extname(main.file).toLowerCase());
  await moveFile(main.file, mainTarget, keep);
  for (const e of extras) await moveFile(e.file, path.join(folder, 'extras', path.basename(e.file)), keep);
  await writeMovieNfo(path.join(folder, base + '.nfo'), { title, year, plot: details?.overview, tmdbId: details?.id, imdbId: details?.imdbId });
  await saveImage(details?.poster?.replace('/w500/', '/original/'), path.join(folder, 'poster.jpg'));
  await saveImage(details?.backdrop?.replace('/w1280/', '/original/'), path.join(folder, 'fanart.jpg'));
  if (!keep) await cleanupSource(r);
  return mainTarget;
}

async function importSeries(r: ImportRow, c: ImportChoice) {
  const files = (JSON.parse(r.files) as { file: string; size: number }[])
    .filter((f) => fs.existsSync(f.file))
    .sort((a, b) => a.file.localeCompare(b.file, undefined, { numeric: true }));
  if (!files.length) throw new Error('Keine Videodateien mehr vorhanden');
  const details = c.tmdbId && tmdbEnabled() ? await tmdbDetails('tv', c.tmdbId) : undefined;
  const title = details?.title ?? c.title ?? r.guess_title;
  const folderName = seriesFolderName(title, details?.year, details?.id);
  const folder = path.join(SERIES_DIR(c.storage ?? findExistingSeriesStorage(folderName)), folderName);
  const season = c.season ?? r.season ?? 1;
  let ep = c.episodeStart ?? r.episode_start ?? 1;
  const keep = !getSettings().importDeleteSource && r.source === 'arm';
  let first = '';
  for (const f of files) {
    const g = guessFromName(f.file);
    const s = g.season ?? season;
    const e = g.episode ?? ep++;
    const base = episodeFileBase(title, s, e);
    const target = path.join(folder, `Season ${String(s).padStart(2, '0')}`, base + path.extname(f.file).toLowerCase());
    await moveFile(f.file, target, keep);
    await writeEpisodeNfo(target.replace(/\.[^.]+$/, '.nfo'), { title: `Folge ${e}`, season: s, episode: e });
    first ||= target;
  }
  await writeShowNfo(path.join(folder, 'tvshow.nfo'), { title, plot: details?.overview, tmdbId: details?.id });
  await saveImage(details?.poster?.replace('/w500/', '/original/'), path.join(folder, 'poster.jpg'));
  await saveImage(details?.backdrop?.replace('/w1280/', '/original/'), path.join(folder, 'fanart.jpg'));
  if (!keep) await cleanupSource(r);
  return first;
}

async function cleanupSource(r: ImportRow) {
  try {
    const st = await fsp.stat(r.source_path).catch(() => null);
    if (!st) return;
    if (st.isFile()) return;
    const rest = (await walk(r.source_path)).filter((f) => isVideo(f.file));
    if (rest.length === 0) await fsp.rm(r.source_path, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

export function ignoreImport(id: number) {
  db.prepare("UPDATE imports SET status = 'ignored', updated = ? WHERE id = ?").run(now(), id);
}

export async function rematch(id: number, query: string, type: 'movie' | 'tv', year?: number) {
  const suggestions = await tmdbSuggestions(type, query, year);
  db.prepare("UPDATE imports SET suggestions = ?, kind = ?, status = CASE WHEN status IN ('error','review','waiting') THEN 'review' ELSE status END, updated = ? WHERE id = ?").run(
    JSON.stringify(suggestions),
    type,
    now(),
    id,
  );
  return suggestions;
}

/** Register an uploaded file (already written to disk). */
export async function registerUpload(file: string) {
  const st = await fsp.stat(file);
  const g = guessFromName(path.basename(file));
  const root = path.dirname(file);
  const r = db
    .prepare(
      'INSERT INTO imports (source, source_path, kind, guess_title, guess_year, files, size, mtime, status, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    )
    .run('upload', root, g.season ? 'tv' : 'movie', g.title, g.year ? String(g.year) : null, JSON.stringify([{ file, size: st.size }]), st.size, st.mtimeMs, 'waiting', now(), now());
  const id = Number(r.lastInsertRowid);
  if (g.season) db.prepare('UPDATE imports SET season = ?, episode_start = ? WHERE id = ?').run(g.season, g.episode ?? 1, id);
  await matchImport(id, false);
  return id;
}

export async function deleteUploadSource(id: number) {
  const r = getImport(id);
  if (r?.source === 'upload' && r.source_path.startsWith(UPLOAD_DIR())) {
    await fsp.rm(r.source_path, { recursive: true, force: true });
  }
  db.prepare('DELETE FROM imports WHERE id = ?').run(id);
}
