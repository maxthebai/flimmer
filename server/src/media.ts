import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { env } from './env.js';
import { fetchWithTimeout, safeName } from './http.js';

import { ensureStorageDirs, moviesDir, seriesDir } from './storage.js';

export const MOVIES_DIR = (storageId?: string | null) => moviesDir(storageId);
export const SERIES_DIR = (storageId?: string | null) => seriesDir(storageId);

export function ensureMediaDirs() {
  fs.mkdirSync(env.MEDIA_DIR, { recursive: true });
  ensureStorageDirs();
}

const xml = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function movieFolderName(title: string, year?: number | string, tmdbId?: number) {
  return safeName(`${title}${year ? ` (${year})` : ''}${tmdbId ? ` [tmdbid-${tmdbId}]` : ''}`);
}
export function movieFileBase(title: string, year?: number | string) {
  return safeName(`${title}${year ? ` (${year})` : ''}`);
}

export function seriesFolderName(title: string, year?: number | string, tmdbId?: number) {
  return movieFolderName(title, year, tmdbId);
}

export function episodeFileBase(series: string, season: number, episode: number, title?: string) {
  const se = `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
  return safeName(`${series} ${se}${title ? ` - ${title}` : ''}`);
}

export async function writeMovieNfo(file: string, m: { title: string; year?: number | string; plot?: string; tmdbId?: number; imdbId?: string; studio?: string; aired?: string }) {
  const body = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<movie>
  <title>${xml(m.title)}</title>
  ${m.year ? `<year>${xml(m.year)}</year>` : ''}
  ${m.plot ? `<plot>${xml(m.plot)}</plot>` : ''}
  ${m.studio ? `<studio>${xml(m.studio)}</studio>` : ''}
  ${m.aired ? `<premiered>${xml(m.aired)}</premiered>` : ''}
  ${m.tmdbId ? `<uniqueid type="tmdb" default="true">${m.tmdbId}</uniqueid><tmdbid>${m.tmdbId}</tmdbid>` : ''}
  ${m.imdbId ? `<uniqueid type="imdb">${xml(m.imdbId)}</uniqueid>` : ''}
</movie>
`;
  await fsp.writeFile(file, body);
}

export async function writeShowNfo(file: string, s: { title: string; plot?: string; tmdbId?: number; studio?: string }) {
  if (fs.existsSync(file)) return;
  await fsp.writeFile(
    file,
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<tvshow>
  <title>${xml(s.title)}</title>
  ${s.plot ? `<plot>${xml(s.plot)}</plot>` : ''}
  ${s.studio ? `<studio>${xml(s.studio)}</studio>` : ''}
  ${s.tmdbId ? `<uniqueid type="tmdb" default="true">${s.tmdbId}</uniqueid>` : ''}
</tvshow>
`,
  );
}

export async function writeEpisodeNfo(file: string, e: { title: string; season: number; episode: number; plot?: string; aired?: string }) {
  await fsp.writeFile(
    file,
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<episodedetails>
  <title>${xml(e.title)}</title>
  <season>${e.season}</season>
  <episode>${e.episode}</episode>
  ${e.plot ? `<plot>${xml(e.plot)}</plot>` : ''}
  ${e.aired ? `<aired>${xml(e.aired)}</aired>` : ''}
</episodedetails>
`,
  );
}

/** Download an image (poster/fanart) if not already present. Failures are ignored. */
export async function saveImage(url: string | undefined, file: string) {
  if (!url || fs.existsSync(file)) return;
  try {
    const res = await fetchWithTimeout(url, {}, 20000);
    if (!res.ok || !res.body) return;
    await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(file));
  } catch {
    /* ignore */
  }
}

/** Move a file, falling back to copy+delete across devices. */
export async function moveFile(src: string, dst: string, keepSource = false) {
  await fsp.mkdir(path.dirname(dst), { recursive: true });
  if (keepSource) {
    await fsp.copyFile(src, dst);
    return;
  }
  try {
    await fsp.rename(src, dst);
  } catch (err: any) {
    if (err.code !== 'EXDEV') throw err;
    await fsp.copyFile(src, dst);
    await fsp.unlink(src);
  }
}

export const VIDEO_EXT = new Set(['.mkv', '.mp4', '.m4v', '.avi', '.mov', '.ts', '.m2ts', '.webm', '.mpg', '.mpeg', '.iso']);

export function isVideo(file: string) {
  return VIDEO_EXT.has(path.extname(file).toLowerCase());
}

/** Recursively list files below a directory. */
export async function walk(dir: string): Promise<{ file: string; size: number; mtime: number }[]> {
  const out: { file: string; size: number; mtime: number }[] = [];
  let entries: fs.Dirent[] = [];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.isFile()) {
      const st = await fsp.stat(p);
      out.push({ file: p, size: st.size, mtime: st.mtimeMs });
    }
  }
  return out;
}

/** Guess title and year from a filename or folder name. */
export function guessFromName(name: string): { title: string; year?: number; season?: number; episode?: number } {
  let s = path.basename(name).replace(/\.[a-z0-9]{2,4}$/i, '');
  s = s.replace(/\[[^\]]*\]/g, ' ');
  const se = s.match(/\bS(\d{1,2})E(\d{1,3})\b/i);
  const ym = s.match(/(?:^|[\s._(\-])((?:19|20)\d{2})(?:[\s._)\-]|$)/);
  let title = s;
  const cutAt = [ym?.index, se?.index, s.search(/\b(1080p|720p|2160p|480p|576p|bluray|blu-ray|dvdrip|web-?dl|x264|x265|h\.?264|hevc|remux|german|dl)\b/i)]
    .filter((i): i is number => typeof i === 'number' && i > 0)
    .sort((a, b) => a - b)[0];
  if (cutAt) title = s.slice(0, cutAt);
  title = title.replace(/[._]+/g, ' ').replace(/\(\s*\)/g, '').replace(/\s+-\s*$/, '').replace(/\s+/g, ' ').trim();
  return {
    title: title || s,
    year: ym ? Number(ym[1]) : undefined,
    season: se ? Number(se[1]) : undefined,
    episode: se ? Number(se[2]) : undefined,
  };
}
