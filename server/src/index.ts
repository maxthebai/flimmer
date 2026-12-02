import Fastify, { FastifyReply, FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import fastifyCookie from '@fastify/cookie';
import fastifyMultipart from '@fastify/multipart';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { db, now, cachePrune } from './db.js';
import { env } from './env.js';
import { getSettings, publicSettings, updateSettings, Settings } from './settings.js';
import {
  browse,
  continueWatching,
  getRow,
  keyFor,
  movieDetail,
  parseKey,
  ROWS,
  searchMediathek,
  seriesDetail,
  settingsChangedInvalidate,
  warmRows,
} from './catalog.js';
import { getEntry, ttmlToVtt } from './sources/mvw.js';
import { tmdbSearch, tmdbTest, tmdbEnabled } from './sources/tmdb.js';
import { fetchWithTimeout } from './http.js';
import {
  jfEnabled,
  jfFindByPath,
  jfItem,
  jfItems,
  jfLatest,
  jfPlayInfo,
  jfRaw,
  jfReportProgress,
  jfTest,
  jfCreateLibrariesIfMissing,
  resetJfCache,
  jfRefreshLibrary,
} from './jellyfin.js';
import { cancelDownload, enqueueEntry, listDownloads, recoverDownloads, removeDownload, retryDownload } from './downloads.js';
import { armEvents, armStatus, addArmEvent } from './arm.js';
import { deleteUploadSource, ignoreImport, listImports, matchImport, registerUpload, rematch, runImport, scanArm, UPLOAD_DIR } from './importer.js';
import { opacSearch, opacSearchUrl } from './opac.js';
import { ensureMediaDirs } from './media.js';
import { notify } from './notify.js';
import { setSeriesStorage, seriesStorageId, storageInfo, storages, ensureStorageDirs } from './storage.js';
import { checkAllSubscriptions, checkSubscription, getSubscription, listSubscriptions, subscribe, unsubscribe } from './subscriptions.js';
import { safeName } from './http.js';

const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'warn' }, bodyLimit: 2 * 1024 * 1024 });
await app.register(fastifyCookie);
await app.register(fastifyMultipart, { limits: { fileSize: 200 * 1024 ** 3, files: 1 } });

// ---------------- auth ----------------
const COOKIE = 'flimmer_session';
const PUBLIC_PREFIXES = ['/api/auth/', '/api/health', '/api/arm/webhook/'];

function loggedIn(req: FastifyRequest) {
  if (!env.APP_PASSWORD) return true;
  const t = req.cookies[COOKIE];
  if (!t) return false;
  return Boolean(db.prepare('SELECT 1 FROM sessions WHERE token = ?').get(t));
}

app.addHook('onRequest', async (req, reply) => {
  if (!req.url.startsWith('/api/')) return;
  if (PUBLIC_PREFIXES.some((p) => req.url.startsWith(p))) return;
  if (!loggedIn(req)) return reply.code(401).send({ error: 'Nicht angemeldet' });
});

app.get('/api/health', async () => ({ ok: true }));
app.get('/api/auth/status', async (req) => ({ required: Boolean(env.APP_PASSWORD), loggedIn: loggedIn(req) }));
app.post<{ Body: { password: string } }>('/api/auth/login', async (req, reply) => {
  const pw = req.body?.password ?? '';
  const a = Buffer.from(pw);
  const b = Buffer.from(env.APP_PASSWORD);
  if (!env.APP_PASSWORD || (a.length === b.length && crypto.timingSafeEqual(a, b))) {
    const token = crypto.randomBytes(24).toString('hex');
    db.prepare('INSERT INTO sessions (token, created) VALUES (?, ?)').run(token, now());
    reply.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 90 * 86400, secure: req.protocol === 'https' });
    return { ok: true };
  }
  await new Promise((r) => setTimeout(r, 800));
  return reply.code(401).send({ error: 'Falsches Passwort' });
});
app.post('/api/auth/logout', async (req, reply) => {
  const t = req.cookies[COOKIE];
  if (t) db.prepare('DELETE FROM sessions WHERE token = ?').run(t);
  reply.clearCookie(COOKIE, { path: '/' });
  return { ok: true };
});

// ---------------- catalog ----------------
app.get('/api/discover', async () => {
  let library: any[] = [];
  if (jfEnabled()) library = await jfLatest().catch(() => []);
  return {
    rows: ROWS.map((r) => ({ id: r.id, title: r.title })),
    continue: continueWatching(),
    library,
    tmdb: tmdbEnabled(),
    jellyfin: jfEnabled(),
  };
});

app.get<{ Params: { id: string }; Querystring: { page?: string } }>('/api/rows/:id', async (req) => getRow(req.params.id, Number(req.query.page ?? 0)));

app.get<{ Params: { kind: 'movies' | 'series' }; Querystring: { page?: string; sort?: string } }>('/api/browse/:kind', async (req) =>
  browse(req.params.kind === 'series' ? 'series' : 'movies', Number(req.query.page ?? 0), req.query.sort === 'popular' ? 'popular' : 'new'),
);

app.get<{ Querystring: { q: string } }>('/api/search', async (req) => {
  const q = (req.query.q ?? '').trim();
  if (q.length < 2) return { mediathek: [], library: [] };
  const [mediathek, library] = await Promise.all([
    searchMediathek(q).catch((e) => {
      req.log.warn(e);
      return [];
    }),
    jfEnabled() ? jfItems({ search: q, limit: 24 }).then((r) => r.items).catch(() => []) : Promise.resolve([]),
  ]);
  return { mediathek, library, opacUrl: opacSearchUrl(q) };
});

app.get<{ Params: { key: string } }>('/api/title/:key', async (req, reply) => {
  const k = parseKey(req.params.key);
  if (k.type === 'm') {
    const d = await movieDetail(k.id);
    if (!d) return reply.code(404).send({ error: 'Diese Sendung ist nicht mehr im Cache. Bitte erneut suchen.' });
    return { ...d, opacUrl: opacSearchUrl(d.tmdb?.title ?? d.title) };
  }
  if (k.type === 's') {
    const d = await seriesDetail(k.channel!, k.topic!);
    return { ...d, opacUrl: opacSearchUrl(d.tmdb?.title ?? d.title) };
  }
  const d = await jfItem(k.id);
  return { ...d, opacUrl: opacSearchUrl(d.title) };
});

// ---------------- playback ----------------
app.get<{ Params: { id: string }; Querystring: { quality?: string } }>('/api/play/mvw/:id', async (req, reply) => {
  const e = getEntry(req.params.id);
  if (!e) return reply.code(404).send({ error: 'Sendung nicht gefunden' });
  const q = req.query.quality ?? getSettings().downloadQuality;
  const url = q === 'low' ? e.urls.low : q === 'sd' ? e.urls.sd : e.urls.hd || e.urls.sd;
  const key = keyFor.movie(e.id);
  const prog = db.prepare('SELECT position FROM progress WHERE key = ?').get(key) as { position: number } | undefined;
  // If we downloaded it and Jellyfin knows it, offer local playback (works after depublication)
  let localJfId: string | undefined;
  const dl = db.prepare("SELECT id, target, kind, meta FROM downloads WHERE mvw_id = ? AND status = 'done'").get(e.id) as any;
  if (dl && jfEnabled()) {
    const meta = JSON.parse(dl.meta || '{}');
    localJfId = await jfFindByPath(dl.target, dl.kind === 'movie' ? meta.title : meta.episodeTitle, dl.kind === 'movie' ? 'Movie' : 'Episode').catch(() => undefined);
  }
  return {
    title: e.season !== undefined ? `${e.topic} – ${e.title}` : e.title,
    url,
    qualities: { hd: e.urls.hd, sd: e.urls.sd, low: e.urls.low },
    type: /\.m3u8(\?|$)/i.test(url) ? 'hls' : 'mp4',
    subtitles: e.subtitle ? [{ label: 'Deutsch', lang: 'de', url: `/api/subtitle/${encodeURIComponent(e.id)}` }] : [],
    startAt: prog?.position ?? 0,
    duration: e.duration,
    progressKey: key,
    localJfId,
  };
});

app.get<{ Params: { id: string } }>('/api/play/jf/:id', async (req) => {
  const info = await jfPlayInfo(req.params.id);
  const key = keyFor.library(req.params.id);
  const prog = db.prepare('SELECT position FROM progress WHERE key = ?').get(key) as { position: number } | undefined;
  return { ...info, startAt: prog?.position ?? info.startAt, progressKey: key, jfId: req.params.id };
});

app.get<{ Params: { id: string } }>('/api/subtitle/:id', async (req, reply) => {
  const e = getEntry(req.params.id);
  if (!e?.subtitle) return reply.code(404).send('');
  const res = await fetchWithTimeout(e.subtitle, {}, 15000);
  if (!res.ok) return reply.code(502).send('');
  const txt = await res.text();
  const vtt = txt.trimStart().startsWith('WEBVTT') ? txt : ttmlToVtt(txt);
  reply.header('Content-Type', 'text/vtt; charset=utf-8').header('Cache-Control', 'max-age=86400');
  return vtt;
});

app.post<{ Body: { key: string; position: number; duration: number; meta?: any; jfId?: string; stopped?: boolean } }>('/api/progress', async (req) => {
  const { key, position, duration, meta, jfId, stopped } = req.body;
  db.prepare('INSERT OR REPLACE INTO progress (key, position, duration, updated, meta) VALUES (?,?,?,?,?)').run(
    key,
    position,
    duration,
    now(),
    JSON.stringify(meta ?? {}),
  );
  if (jfId && jfEnabled()) void jfReportProgress(jfId, position, stopped).catch(() => {});
  return { ok: true };
});

app.delete<{ Params: { key: string } }>('/api/progress/:key', async (req) => {
  db.prepare('DELETE FROM progress WHERE key = ?').run(req.params.key);
  return { ok: true };
});

// ---------------- downloads ----------------
app.get('/api/downloads', async () => listDownloads());
app.post<{ Body: { mvwId: string; seriesKey?: string; quality?: string; storage?: string } }>('/api/downloads', async (req) => {
  const id = await enqueueEntry(req.body.mvwId, { seriesKey: req.body.seriesKey, quality: req.body.quality, storage: req.body.storage });
  return { id };
});
app.post<{ Body: { key: string; season?: number; quality?: string; storage?: string } }>('/api/downloads/series', async (req) => {
  const k = parseKey(req.body.key);
  if (req.body.storage) setSeriesStorage(req.body.key, req.body.storage);
  if (k.type !== 's') throw new Error('Keine Serie');
  const d = await seriesDetail(k.channel!, k.topic!);
  const eps = d.episodes.filter((e) => req.body.season === undefined || e.season === req.body.season);
  const ids: number[] = [];
  for (const e of eps) ids.push(await enqueueEntry(e.id, { seriesKey: req.body.key, quality: req.body.quality }));
  return { count: ids.length };
});
app.post<{ Params: { id: string } }>('/api/downloads/:id/cancel', async (req) => {
  cancelDownload(Number(req.params.id));
  return { ok: true };
});
app.post<{ Params: { id: string } }>('/api/downloads/:id/retry', async (req) => {
  retryDownload(Number(req.params.id));
  return { ok: true };
});
app.delete<{ Params: { id: string }; Querystring: { deleteFile?: string } }>('/api/downloads/:id', async (req) => {
  await removeDownload(Number(req.params.id), req.query.deleteFile === '1');
  return { ok: true };
});

// ---------------- library (Jellyfin) ----------------
app.get<{ Querystring: { type?: string; search?: string; start?: string; sort?: string } }>('/api/library', async (req) => {
  if (!jfEnabled()) return { items: [], total: 0, configured: false };
  const types = req.query.type === 'movies' ? 'Movie' : req.query.type === 'series' ? 'Series' : 'Movie,Series';
  const r = await jfItems({ types, search: req.query.search, start: Number(req.query.start ?? 0), limit: 60, sort: req.query.sort });
  return { ...r, configured: true };
});

app.post('/api/library/refresh', async () => {
  await jfRefreshLibrary();
  return { ok: true };
});

// Proxy to Jellyfin (images, HLS playlists/segments, subtitles). The API key never reaches the browser.
app.get('/api/jf/*', async (req, reply) => {
  if (!jfEnabled()) return reply.code(503).send('Jellyfin nicht konfiguriert');
  const upstreamPath = req.url.slice('/api/jf'.length);
  if (!/^\/(Items|Videos|Audio)\//.test(upstreamPath)) return reply.code(403).send('');
  const headers: Record<string, string> = {};
  if (req.headers.range) headers.Range = String(req.headers.range);
  const res = await jfRaw(upstreamPath, headers);
  reply.code(res.status);
  for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control', 'etag', 'last-modified']) {
    const v = res.headers.get(h);
    if (v) reply.header(h, v);
  }
  const ct = res.headers.get('content-type') ?? '';
  if (/mpegurl/i.test(ct) || upstreamPath.includes('.m3u8')) {
    const text = (await res.text()).replace(/([?&])(api_key|ApiKey)=[^&\s]*&?/gi, '$1').replace(/[?&](\s|$)/g, '$1');
    reply.removeHeader('content-length');
    return reply.send(text);
  }
  if (!res.body) return reply.send();
  return reply.send(Readable.fromWeb(res.body as any));
});

// ---------------- ARM + import ----------------
app.get('/api/arm/status', async () => armStatus());
app.get('/api/arm/events', async () => armEvents());
app.post<{ Params: { token: string }; Body: any }>('/api/arm/webhook/:token', async (req, reply) => {
  if (req.params.token !== getSettings().webhookToken) return reply.code(403).send({ error: 'forbidden' });
  const b: any = req.body ?? {};
  addArmEvent(String(b.title ?? 'ARM'), String(b.message ?? b.body ?? ''), String(b.type ?? 'info'));
  // ARM notifies at start and end of a rip; scan soon and once more later
  setTimeout(() => void scanArm(), 5000);
  setTimeout(() => void scanArm(), 120_000);
  setTimeout(() => void scanArm(), 240_000);
  return { ok: true };
});

app.get('/api/imports', async () => ({ items: listImports(), armDir: env.ARM_COMPLETED_DIR }));
app.post('/api/imports/scan', async () => {
  await scanArm();
  return { ok: true };
});
app.post<{ Params: { id: string }; Body: any }>('/api/imports/:id/import', async (req) => {
  await runImport(Number(req.params.id), req.body ?? {});
  return { ok: true };
});
app.post<{ Params: { id: string }; Body: { query: string; type: 'movie' | 'tv'; year?: number } }>('/api/imports/:id/rematch', async (req) =>
  rematch(Number(req.params.id), req.body.query, req.body.type, req.body.year),
);
app.post<{ Params: { id: string } }>('/api/imports/:id/refresh-match', async (req) => {
  await matchImport(Number(req.params.id), false);
  return { ok: true };
});
app.post<{ Params: { id: string } }>('/api/imports/:id/ignore', async (req) => {
  ignoreImport(Number(req.params.id));
  return { ok: true };
});
app.delete<{ Params: { id: string } }>('/api/imports/:id', async (req) => {
  await deleteUploadSource(Number(req.params.id));
  return { ok: true };
});

app.post('/api/upload', async (req, reply) => {
  const part = await req.file();
  if (!part) return reply.code(400).send({ error: 'Keine Datei' });
  const dir = path.join(UPLOAD_DIR(), `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, safeName(part.filename) || 'upload.mkv');
  await pipeline(part.file, fs.createWriteStream(file));
  if (part.file.truncated) {
    fs.rmSync(dir, { recursive: true, force: true });
    return reply.code(413).send({ error: 'Datei zu groß' });
  }
  const id = await registerUpload(file);
  return { id };
});

// ---------------- Bücherei ----------------
app.get<{ Querystring: { q: string; media?: string } }>('/api/opac/search', async (req) => {
  const m = req.query.media;
  return opacSearch(req.query.q ?? '', m === 'all' || m === 'dvd' || m === 'bluray' ? m : undefined);
});
app.get('/api/watchlist', async () => db.prepare('SELECT * FROM watchlist ORDER BY id DESC').all());
app.post<{ Body: { title: string; year?: string; tmdbId?: number; tmdbType?: string; poster?: string; note?: string } }>('/api/watchlist', async (req) => {
  const b = req.body;
  if (b.tmdbId) {
    const ex = db.prepare('SELECT id FROM watchlist WHERE tmdb_id = ?').get(b.tmdbId);
    if (ex) return ex;
  }
  const r = db
    .prepare('INSERT INTO watchlist (title, year, tmdb_id, tmdb_type, poster, note, status, created) VALUES (?,?,?,?,?,?,?,?)')
    .run(b.title, b.year ?? null, b.tmdbId ?? null, b.tmdbType ?? null, b.poster ?? null, b.note ?? null, 'offen', now());
  return { id: Number(r.lastInsertRowid) };
});
app.patch<{ Params: { id: string }; Body: { status?: string; note?: string } }>('/api/watchlist/:id', async (req) => {
  const { status, note } = req.body;
  if (status) db.prepare('UPDATE watchlist SET status = ? WHERE id = ?').run(status, Number(req.params.id));
  if (note !== undefined) db.prepare('UPDATE watchlist SET note = ? WHERE id = ?').run(note, Number(req.params.id));
  return { ok: true };
});
app.delete<{ Params: { id: string } }>('/api/watchlist/:id', async (req) => {
  db.prepare('DELETE FROM watchlist WHERE id = ?').run(Number(req.params.id));
  return { ok: true };
});

// ---------------- TMDB ----------------
app.get<{ Querystring: { q: string; type?: 'movie' | 'tv'; year?: string } }>('/api/tmdb/search', async (req) => {
  if (!tmdbEnabled()) return [];
  return tmdbSearch(req.query.type ?? 'movie', req.query.q, req.query.year ? Number(req.query.year) : undefined);
});

// ---------------- settings ----------------
app.get('/api/settings', async (req) => {
  const host = `${req.protocol}://${req.headers.host}`;
  return { ...publicSettings(), webhookUrl: `${host}/api/arm/webhook/${getSettings().webhookToken}` };
});
app.put<{ Body: Partial<Settings> }>('/api/settings', async (req) => {
  const patch = { ...req.body };
  // ignore masked secrets coming back from the form
  for (const k of ['jellyfinApiKey', 'tmdbApiKey', 'notifyToken'] as const) if (typeof patch[k] === 'string' && patch[k]!.startsWith('••••')) delete patch[k];
  if (patch.storages) {
    const seen = new Set<string>();
    patch.storages = patch.storages
      .map((st, i) => ({
        id: (st.id || st.name || `disk${i + 1}`).toLowerCase().replace(/[^a-z0-9-]+/g, '-').slice(0, 30) || `disk${i + 1}`,
        name: String(st.name || `Speicher ${i + 1}`).slice(0, 40),
        path: String(st.path || '').trim().replace(/\/+$/, ''),
        jellyfinPath: st.jellyfinPath ? String(st.jellyfinPath).trim().replace(/\/+$/, '') : undefined,
      }))
      .filter((st) => st.path.startsWith('/') && !seen.has(st.id) && (seen.add(st.id), true));
    if (!patch.storages.length) delete patch.storages;
  }
  updateSettings(patch);
  if (patch.storages) ensureStorageDirs();
  resetJfCache();
  settingsChangedInvalidate();
  setTimeout(() => void warmRows(), 500);
  return publicSettings();
});
app.post<{ Params: { what: string } }>('/api/settings/test/:what', async (req) => {
  try {
    switch (req.params.what) {
      case 'jellyfin':
        return { ok: true, info: await jfTest() };
      case 'tmdb':
        await tmdbTest();
        return { ok: true };
      case 'arm': {
        const s = await armStatus();
        return s.online ? { ok: true, info: { jobs: s.jobs.length, name: (s as any).name } } : { ok: false, error: (s as any).error ?? 'Nicht erreichbar' };
      }
      case 'notify':
        await notify('Flimmer-Test', 'Benachrichtigungen funktionieren 🎬', 'test');
        return { ok: true };
      case 'opac': {
        const r = await opacSearch('Weihnachten');
        return { ok: r.status === 'ok', status: r.status, error: r.message };
      }
    }
    return { ok: false, error: 'unbekannt' };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
});
app.post('/api/jellyfin/setup-libraries', async () => ({ created: await jfCreateLibrariesIfMissing() }));

// ---------------- Abos (automatische Serien-Downloads) ----------------
app.get('/api/subscriptions', async () => listSubscriptions());
app.get<{ Params: { key: string } }>('/api/subscriptions/:key', async (req) => getSubscription(req.params.key) ?? null);
app.post<{ Body: { key: string; title?: string; poster?: string; includeExisting?: boolean; quality?: string } }>('/api/subscriptions', async (req) =>
  subscribe(req.body.key, { title: req.body.title, poster: req.body.poster, includeExisting: req.body.includeExisting, quality: req.body.quality }),
);
app.delete<{ Params: { key: string } }>('/api/subscriptions/:key', async (req) => {
  unsubscribe(req.params.key);
  return { ok: true };
});
app.post('/api/subscriptions/check', async () => ({ added: await checkAllSubscriptions() }));
app.post<{ Params: { key: string } }>('/api/subscriptions/:key/check', async (req, reply) => {
  const s = getSubscription(req.params.key);
  if (!s) return reply.code(404).send({ error: 'Kein Abo' });
  return { added: await checkSubscription(s) };
});

// ---------------- Speicherorte ----------------
app.get('/api/storages', async () => storageInfo());
app.get<{ Params: { key: string } }>('/api/series-storage/:key', async (req) => ({ storage: seriesStorageId(req.params.key) ?? null }));
app.put<{ Body: { key: string; storage: string } }>('/api/series-storage', async (req, reply) => {
  if (!storages().some((s) => s.id === req.body.storage)) return reply.code(400).send({ error: 'Unbekannter Speicherort' });
  setSeriesStorage(req.body.key, req.body.storage);
  return { ok: true };
});

// ---------------- Live-TV ----------------
app.get('/api/live', async () => getSettings().liveChannels);
app.get<{ Params: { id: string } }>('/api/play/live/:id', async (req, reply) => {
  const ch = getSettings().liveChannels.find((c) => c.id === req.params.id);
  if (!ch) return reply.code(404).send({ error: 'Sender nicht gefunden' });
  return { title: `${ch.name} – live`, url: ch.url, type: 'hls', subtitles: [], startAt: 0, progressKey: '', live: true };
});

// ---------------- System ----------------
app.get('/api/system', async () => {
  const disk = (dir: string) => {
    try {
      const st = fs.statfsSync(dir);
      return { total: st.blocks * st.bsize, free: st.bavail * st.bsize };
    } catch {
      return null;
    }
  };
  const sizes = db.prepare("SELECT kind, COUNT(*) AS n, SUM(total) AS bytes FROM downloads WHERE status = 'done' GROUP BY kind").all();
  return { media: disk(env.MEDIA_DIR), data: disk(env.DATA_DIR), storages: storageInfo(), downloads: sizes, version: process.env.FLIMMER_VERSION ?? 'dev' };
});

app.get('/api/backup', async (req, reply) => {
  const file = path.join(env.DATA_DIR, `backup-${Date.now()}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  reply.header('Content-Type', 'application/octet-stream');
  reply.header('Content-Disposition', `attachment; filename="flimmer-backup-${new Date().toISOString().slice(0, 10)}.db"`);
  const stream = fs.createReadStream(file);
  stream.on('close', () => fs.rm(file, { force: true }, () => {}));
  return reply.send(stream);
});

app.get('/api/random', async () => {
  const pool: any[] = [];
  for (const id of ['spielfilme', 'arte-kino', 'krimis', 'dokus']) {
    try {
      pool.push(...(await getRow(id)).items);
    } catch {
      /* ignore */
    }
  }
  if (jfEnabled()) pool.push(...(await jfItems({ limit: 100, sort: 'Random' }).then((r) => r.items).catch(() => [])));
  if (!pool.length) return null;
  return pool[Math.floor(Math.random() * pool.length)];
});

app.setErrorHandler((err: any, req, reply: FastifyReply) => {
  req.log.error(err);
  reply.code(err.statusCode ?? 500).send({ error: err.message ?? 'Fehler' });
});

// ---------------- static frontend ----------------
if (fs.existsSync(env.WEB_DIR)) {
  await app.register(fastifyStatic, { root: env.WEB_DIR, maxAge: '1h' });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'Not found' });
    return reply.type('text/html').sendFile('index.html', { maxAge: 0 });
  });
}

// ---------------- background jobs ----------------
ensureMediaDirs();
recoverDownloads();
setTimeout(() => void warmRows(), 2000);
setInterval(() => void warmRows(), 25 * 60_000);
setInterval(() => cachePrune(), 6 * 3600_000);
setTimeout(() => void checkAllSubscriptions(), 60_000);
setInterval(() => void checkAllSubscriptions(), Math.max(15, getSettings().subscriptionIntervalMin) * 60_000);
if (env.ARM_COMPLETED_DIR) {
  setInterval(() => void scanArm().catch((e) => app.log.warn(e)), 60_000);
  setTimeout(() => void scanArm(), 5000);
}

await app.listen({ port: env.PORT, host: env.HOST });
