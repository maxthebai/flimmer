import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { db, now } from './db.js';
import { fetchWithTimeout, UA } from './http.js';
import { getSettings } from './settings.js';
import { enrich, keyFor } from './catalog.js';
import { getEntry, MvwEntry, ttmlToVtt } from './sources/mvw.js';
import { tmdbDetails } from './sources/tmdb.js';
import {
  MOVIES_DIR,
  SERIES_DIR,
  episodeFileBase,
  movieFileBase,
  movieFolderName,
  saveImage,
  seriesFolderName,
  writeEpisodeNfo,
  writeMovieNfo,
  writeShowNfo,
} from './media.js';
import { jfRefreshLibrary } from './jellyfin.js';
import { notify } from './notify.js';
import { findExistingSeriesStorage, getStorage, seriesStorageId } from './storage.js';

export interface DownloadRow {
  id: number;
  title_key: string;
  mvw_id: string;
  kind: 'movie' | 'episode';
  label: string;
  url: string;
  quality: string;
  target: string;
  status: 'queued' | 'downloading' | 'done' | 'error' | 'canceled';
  bytes: number;
  total: number;
  error: string | null;
  meta: string;
  created: number;
  updated: number;
}

const MAX_PARALLEL = 2;
const running = new Map<number, AbortController>();

function pickUrl(e: MvwEntry, q: string) {
  return q === 'low' ? e.urls.low : q === 'sd' ? e.urls.sd : e.urls.hd || e.urls.sd;
}

export async function enqueueEntry(mvwId: string, opts: { seriesKey?: string; quality?: string; storage?: string } = {}) {
  const entry = getEntry(mvwId);
  if (!entry) throw new Error('Sendung nicht mehr im Cache – bitte Seite neu laden');
  const existing = db
    .prepare("SELECT id, status FROM downloads WHERE mvw_id = ? AND status IN ('queued','downloading','done')")
    .get(mvwId) as { id: number; status: string } | undefined;
  if (existing) return existing.id;

  const quality = opts.quality ?? getSettings().downloadQuality;
  const url = pickUrl(entry, quality);
  const isEpisode = Boolean(opts.seriesKey) || entry.season !== undefined;
  const meta: Record<string, any> = { channel: entry.channel, aired: new Date(entry.timestamp * 1000).toISOString().slice(0, 10) };
  let target: string;
  let label: string;
  let titleKey: string;
  const ext = /\.m3u8(\?|$)/i.test(url) ? '.mp4' : path.extname(new URL(url).pathname) || '.mp4';

  if (isEpisode) {
    titleKey = opts.seriesKey ?? keyFor.series(entry.channel, entry.topic);
    const series = await enrich({ key: titleKey, kind: 'series', source: 'mediathek', title: entry.topic, channel: entry.channel, topic: entry.topic });
    const seriesName = series.tmdbId && series.tmdbType === 'tv' ? (await tmdbDetails('tv', series.tmdbId).catch(() => undefined))?.title ?? entry.topic : entry.topic;
    const d = new Date(entry.timestamp * 1000);
    const season = entry.season ?? d.getFullYear();
    const episode = entry.episode ?? (d.getMonth() + 1) * 100 + d.getDate();
    const folderName = seriesFolderName(seriesName, series.year, series.tmdbType === 'tv' ? series.tmdbId : undefined);
    const storageId = opts.storage ?? seriesStorageId(titleKey) ?? findExistingSeriesStorage(folderName) ?? getStorage().id;
    const folder = path.join(SERIES_DIR(storageId), folderName);
    const file = path.join(folder, `Season ${String(season).padStart(2, '0')}`, episodeFileBase(seriesName, season, episode, entry.title) + ext);
    Object.assign(meta, {
      seriesName,
      seriesFolder: folder,
      season,
      episode,
      episodeTitle: entry.title,
      plot: entry.description,
      seriesPlot: series.overview,
      tmdbId: series.tmdbType === 'tv' ? series.tmdbId : undefined,
      poster: series.poster?.replace('/w342/', '/w780/'),
      backdrop: series.backdrop,
    });
    target = file;
    label = `${seriesName} – ${entry.title}`;
  } else {
    titleKey = keyFor.movie(mvwId);
    const t = await enrich({ key: titleKey, kind: 'movie', source: 'mediathek', title: entry.title, year: entry.year, channel: entry.channel });
    const tmdb = t.tmdbId ? await tmdbDetails('movie', t.tmdbId).catch(() => undefined) : undefined;
    const title = tmdb?.title ?? entry.title;
    const year = tmdb?.year ?? entry.year;
    const folder = path.join(MOVIES_DIR(opts.storage), movieFolderName(title, year, tmdb?.id));
    target = path.join(folder, movieFileBase(title, year) + ext);
    Object.assign(meta, {
      title,
      year,
      plot: tmdb?.overview || entry.description,
      tmdbId: tmdb?.id,
      imdbId: tmdb?.imdbId,
      poster: (tmdb?.poster ?? t.poster)?.replace('/w342/', '/w780/'),
      backdrop: tmdb?.backdrop ?? t.backdrop,
    });
    label = year ? `${title} (${year})` : title;
  }
  meta.subtitle = entry.subtitle;

  // same film already downloaded (or queued) from another channel/version? -> don't download twice
  const sameTarget = db
    .prepare("SELECT id FROM downloads WHERE target = ? AND status IN ('queued','downloading','done')")
    .get(target) as { id: number } | undefined;
  if (sameTarget) return sameTarget.id;

  const r = db
    .prepare(
      'INSERT INTO downloads (title_key, mvw_id, kind, label, url, quality, target, status, meta, created, updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    )
    .run(titleKey, mvwId, isEpisode ? 'episode' : 'movie', label, url, quality, target, 'queued', JSON.stringify(meta), now(), now());
  setImmediate(pump);
  return Number(r.lastInsertRowid);
}

export function listDownloads() {
  return (db.prepare('SELECT * FROM downloads ORDER BY id DESC LIMIT 300').all() as unknown as DownloadRow[]).map((d) => ({
    ...d,
    meta: JSON.parse(d.meta || '{}'),
  }));
}

export function cancelDownload(id: number) {
  running.get(id)?.abort();
  db.prepare("UPDATE downloads SET status = 'canceled', updated = ? WHERE id = ? AND status IN ('queued','downloading')").run(now(), id);
}

export function retryDownload(id: number) {
  db.prepare("UPDATE downloads SET status = 'queued', error = NULL, bytes = 0, updated = ? WHERE id = ? AND status IN ('error','canceled')").run(now(), id);
  setImmediate(pump);
}

export async function removeDownload(id: number, deleteFile: boolean) {
  cancelDownload(id);
  const d = db.prepare('SELECT * FROM downloads WHERE id = ?').get(id) as unknown as DownloadRow | undefined;
  if (d && deleteFile && d.target) {
    await fsp.rm(d.target, { force: true });
    await fsp.rm(d.target + '.part', { force: true });
    const base = d.target.replace(/\.[^.]+$/, '');
    for (const ext of ['.nfo', '.de.srt']) await fsp.rm(base + ext, { force: true });
    if (d.kind === 'movie') {
      const dir = path.dirname(d.target);
      const rest = await fsp.readdir(dir).catch(() => []);
      if (rest.every((f) => /\.(jpg|nfo|srt)$/i.test(f))) await fsp.rm(dir, { recursive: true, force: true });
    }
    void jfRefreshLibrary();
  }
  db.prepare('DELETE FROM downloads WHERE id = ?').run(id);
}

let refreshTimer: NodeJS.Timeout | null = null;
function scheduleRefresh() {
  if (refreshTimer) clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void jfRefreshLibrary(), 5000);
}

export function pump() {
  if (running.size >= MAX_PARALLEL) return;
  const next = db.prepare("SELECT * FROM downloads WHERE status = 'queued' ORDER BY id LIMIT 1").get() as unknown as DownloadRow | undefined;
  if (!next) return;
  const ctrl = new AbortController();
  running.set(next.id, ctrl);
  db.prepare("UPDATE downloads SET status = 'downloading', updated = ? WHERE id = ?").run(now(), next.id);
  run(next, ctrl)
    .then(() => {
      db.prepare("UPDATE downloads SET status = 'done', updated = ? WHERE id = ?").run(now(), next.id);
      scheduleRefresh();
      const meta = JSON.parse(next.meta || '{}');
      void notify('Download fertig', next.label, 'download', { image: meta.backdrop ?? meta.poster });
    })
    .catch((err) => {
      if (ctrl.signal.aborted) return;
      console.error('[download]', next.label, err);
      db.prepare("UPDATE downloads SET status = 'error', error = ?, updated = ? WHERE id = ?").run(String(err.message ?? err), now(), next.id);
      void notify('Download fehlgeschlagen', `${next.label}: ${String(err.message ?? err).slice(0, 200)}`, 'error');
    })
    .finally(() => {
      running.delete(next.id);
      setImmediate(pump);
    });
  if (running.size < MAX_PARALLEL) setImmediate(pump);
}

const setProgress = db.prepare('UPDATE downloads SET bytes = ?, total = ?, updated = ? WHERE id = ?');

async function run(d: DownloadRow, ctrl: AbortController) {
  const meta = JSON.parse(d.meta || '{}');
  await fsp.mkdir(path.dirname(d.target), { recursive: true });
  const part = d.target + '.part';
  if (/\.m3u8(\?|$)/i.test(d.url)) await downloadHls(d, part, ctrl);
  else await downloadHttp(d, part, ctrl);
  await fsp.rename(part, d.target);

  const base = d.target.replace(/\.[^.]+$/, '');
  if (d.kind === 'movie') {
    await writeMovieNfo(base + '.nfo', { title: meta.title, year: meta.year, plot: meta.plot, tmdbId: meta.tmdbId, imdbId: meta.imdbId, studio: meta.channel, aired: meta.aired });
    await saveImage(meta.poster, path.join(path.dirname(d.target), 'poster.jpg'));
    await saveImage(meta.backdrop, path.join(path.dirname(d.target), 'fanart.jpg'));
  } else {
    await writeShowNfo(path.join(meta.seriesFolder, 'tvshow.nfo'), { title: meta.seriesName, plot: meta.seriesPlot, tmdbId: meta.tmdbId, studio: meta.channel });
    await saveImage(meta.poster, path.join(meta.seriesFolder, 'poster.jpg'));
    await saveImage(meta.backdrop, path.join(meta.seriesFolder, 'fanart.jpg'));
    await writeEpisodeNfo(base + '.nfo', { title: meta.episodeTitle, season: meta.season, episode: meta.episode, plot: meta.plot, aired: meta.aired });
  }
  if (meta.subtitle) {
    try {
      const res = await fetchWithTimeout(meta.subtitle, {}, 20000);
      if (res.ok) {
        const vtt = ttmlToVtt(await res.text());
        if (vtt.split('\n').length > 4) await fsp.writeFile(base + '.de.srt', vttToSrt(vtt));
      }
    } catch {
      /* subtitles are optional */
    }
  }
}

function vttToSrt(vtt: string) {
  return vtt
    .replace(/^WEBVTT\s*\n+/, '')
    .replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, '$1,$2');
}

async function downloadHttp(d: DownloadRow, part: string, ctrl: AbortController) {
  // Resume an interrupted download (e.g. after a restart/update) if the server supports ranges
  const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  const headers: Record<string, string> = { 'User-Agent': UA };
  if (have > 0) headers.Range = `bytes=${have}-`;
  const res = await fetch(d.url, { signal: ctrl.signal, headers });
  if (res.status === 416 && have > 0) {
    // already complete
    setProgress.run(have, have, now(), d.id);
    return;
  }
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} beim Download`);
  const resumed = res.status === 206 && have > 0;
  const total = Number(res.headers.get('content-length') ?? 0) + (resumed ? have : 0);
  const out = fs.createWriteStream(part, { flags: resumed ? 'a' : 'w' });
  let bytes = resumed ? have : 0;
  let last = 0;
  const reader = res.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()));
      if (Date.now() - last > 1000) {
        last = Date.now();
        setProgress.run(bytes, total, now(), d.id);
      }
    }
  } finally {
    await new Promise<void>((r) => out.end(r));
  }
  setProgress.run(bytes, total || bytes, now(), d.id);
}

async function downloadHls(d: DownloadRow, part: string, ctrl: AbortController) {
  const entry = getEntry(d.mvw_id);
  const duration = entry?.duration ?? 0;
  await new Promise<void>((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-progress', 'pipe:1', '-y', '-user_agent', UA, '-i', d.url, '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-f', 'mp4', part], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    ctrl.signal.addEventListener('abort', () => ff.kill('SIGTERM'));
    let err = '';
    ff.stderr.on('data', (c) => (err += c.toString()));
    ff.stdout.on('data', (c: Buffer) => {
      const m = c.toString().match(/out_time_us=(\d+)/);
      if (m && duration) setProgress.run(Math.round(Number(m[1]) / 1e6), duration, now(), d.id);
    });
    ff.on('error', (e) => reject(new Error('ffmpeg nicht gefunden: ' + e.message)));
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error('ffmpeg: ' + err.slice(-300)))));
  });
  // progress for HLS is tracked in seconds; mark complete
  setProgress.run(duration || 1, duration || 1, now(), d.id);
}

/** Reset downloads interrupted by a restart. */
export function recoverDownloads() {
  db.prepare("UPDATE downloads SET status = 'queued' WHERE status = 'downloading'").run();
  setImmediate(pump);
}
