import { db, cacheGet, cacheGetStale, cacheSet } from './db.js';
import { b64url, norm, pMap } from './http.js';
import { getSettings } from './settings.js';
import { MvwEntry, MvwOptions, mvwSearch, getEntry, topicEntries } from './sources/mvw.js';
import { tmdbBestMatch, tmdbDetails, tmdbEnabled, TmdbDetails, tmdbPopularInMediatheken, TmdbMatch } from './sources/tmdb.js';
import { similarity } from './http.js';
import { pageThumbnail } from './sources/thumbs.js';

export type TitleKind = 'movie' | 'series' | 'library';

export interface Title {
  key: string;
  kind: TitleKind;
  source: 'mediathek' | 'library';
  title: string;
  year?: number;
  channel?: string;
  topic?: string;
  poster?: string;
  backdrop?: string;
  overview?: string;
  rating?: number;
  duration?: number;
  timestamp?: number;
  episodes?: number;
  tmdbId?: number;
  tmdbType?: 'movie' | 'tv';
  popularity?: number;
  voteCount?: number;
  inLibrary?: boolean;
  libraryType?: string;
}

export const keyFor = {
  movie: (mvwId: string) => b64url.enc('m:' + mvwId),
  series: (channel: string, topic: string) => b64url.enc('s:' + channel + '\u0001' + topic),
  library: (jfId: string) => b64url.enc('j:' + jfId),
};

export function parseKey(key: string): { type: 'm' | 's' | 'j'; id: string; channel?: string; topic?: string } {
  const raw = b64url.dec(key);
  const type = raw[0] as 'm' | 's' | 'j';
  const rest = raw.slice(2);
  if (type === 's') {
    const [channel, topic] = rest.split('\u0001');
    return { type, id: rest, channel, topic };
  }
  if (!['m', 'j'].includes(type)) throw new Error('Ungültiger Schlüssel');
  return { type, id: rest };
}

const NON_MOVIE_RE =
  /(magazin|nachrichten|tagesschau|tagesthemen|heute[- ]journal|\bheute\b|sportschau|sportstudio|\blive\b|talk|volle kanne|mittagsmagazin|morgenmagazin|wetter|börse|hart aber fair|lanz|illner|maischberger|quiz|gottesdienst|trailer|vorschau|teaser|making-of|interview|kurzfassung|hörspiel)/i;

function variantAllowed(e: MvwEntry) {
  if (e.variant === 'normal') return true;
  return false;
}

/** Group a list of entries into movie and series titles (deduplicating variants). */
export function groupEntries(entries: MvwEntry[], opts: { moviesOnly?: boolean; seriesOnly?: boolean } = {}): Title[] {
  const out: Title[] = [];
  const seenMovie = new Set<string>();
  const series = new Map<string, Title>();
  // Short programmes sharing a topic (kids' shows, doc series without S/E) are grouped as series too
  const topicCount = new Map<string, number>();
  for (const e of entries) {
    if (!variantAllowed(e) || e.duration >= 3600) continue;
    const tk = e.channel + '\u0001' + e.topic;
    topicCount.set(tk, (topicCount.get(tk) ?? 0) + 1);
  }
  const isGenericTopic = (t: string) => /^(filme?|spielfilm|dokumentation(en)?|reportage|kino|serien?)\b/i.test(t);
  for (const e of entries) {
    if (!variantAllowed(e)) continue;
    const asSeries =
      e.season !== undefined ||
      (e.duration < 3600 && !isGenericTopic(e.topic) && (topicCount.get(e.channel + '\u0001' + e.topic) ?? 0) >= 3);
    if (asSeries) {
      if (opts.moviesOnly) continue;
      const sk = e.channel + '\u0001' + e.topic;
      const existing = series.get(sk);
      if (existing) {
        existing.episodes = (existing.episodes ?? 0) + 1;
        continue;
      }
      const t: Title = {
        key: keyFor.series(e.channel, e.topic),
        kind: 'series',
        source: 'mediathek',
        title: e.topic,
        channel: e.channel,
        topic: e.topic,
        timestamp: e.timestamp,
        episodes: 1,
        overview: e.description,
      };
      series.set(sk, t);
      out.push(t);
    } else {
      if (opts.seriesOnly) continue;
      const mk = e.channel + ':' + norm(e.title);
      if (seenMovie.has(mk)) continue;
      seenMovie.add(mk);
      out.push({
        key: keyFor.movie(e.id),
        kind: 'movie',
        source: 'mediathek',
        title: e.title,
        year: e.year,
        channel: e.channel,
        topic: e.topic,
        overview: e.description,
        duration: e.duration,
        timestamp: e.timestamp,
      });
    }
  }
  return out;
}

// ---------- enrichment ----------

interface Enrichment {
  poster?: string;
  backdrop?: string;
  overview?: string;
  rating?: number;
  year?: number;
  tmdbId?: number;
  tmdbType?: 'movie' | 'tv';
  tmdbTitle?: string;
  popularity?: number;
  voteCount?: number;
}

const inflight = new Map<string, Promise<Enrichment>>();

async function computeEnrichment(t: Title): Promise<Enrichment> {
  const e: Enrichment = {};
  try {
    if (tmdbEnabled()) {
      const m =
        t.kind === 'series'
          ? await tmdbBestMatch('tv', t.title, undefined, 0.8)
          : await tmdbBestMatch('movie', t.title, t.year);
      if (m) {
        Object.assign(e, {
          poster: m.poster,
          backdrop: m.backdrop,
          overview: m.overview || undefined,
          rating: m.rating,
          year: m.year,
          tmdbId: m.id,
          tmdbType: m.type,
          tmdbTitle: m.title,
          popularity: m.popularity,
          voteCount: m.voteCount,
        });
      }
    }
  } catch (err) {
    console.warn('[tmdb]', (err as Error).message);
  }
  if (!e.backdrop && t.kind === 'movie') {
    const entry = getEntry(parseKey(t.key).id);
    if (entry) e.backdrop = await pageThumbnail(entry.website);
  }
  if (!e.backdrop && t.kind === 'series' && t.channel && t.topic) {
    // use the newest episode page as thumbnail source
    const row = db
      .prepare("SELECT json FROM mvw_entries WHERE json LIKE ? ORDER BY ts DESC LIMIT 1")
      .get(`%"topic":${JSON.stringify(t.topic)}%`) as { json: string } | undefined;
    if (row) e.backdrop = await pageThumbnail((JSON.parse(row.json) as MvwEntry).website);
  }
  return e;
}

export async function enrich(t: Title): Promise<Title> {
  if (t.source !== 'mediathek') return t;
  const ck = 'enrich2:' + t.key + (tmdbEnabled() ? ':t' : '');
  let e = cacheGet<Enrichment>(ck);
  if (!e) {
    let p = inflight.get(ck);
    if (!p) {
      p = computeEnrichment(t).finally(() => inflight.delete(ck));
      inflight.set(ck, p);
    }
    e = await p;
    cacheSet(ck, e, 7 * 86400_000);
  }
  return {
    ...t,
    poster: e.poster ?? t.poster,
    backdrop: e.backdrop ?? t.backdrop,
    overview: e.overview ?? t.overview,
    rating: e.rating,
    year: t.year ?? e.year,
    tmdbId: e.tmdbId,
    tmdbType: e.tmdbType,
    popularity: e.popularity,
    voteCount: e.voteCount,
  };
}

export async function enrichAll(titles: Title[]) {
  const enriched = await pMap(titles, enrich, 6);
  return markLibrary(dedupe(enriched));
}

/**
 * The same film is often available on several channels (ZDF, 3sat, ARD …).
 * Show it once: same TMDB id, or (without TMDB) same title and similar runtime.
 * The first occurrence wins – lists are sorted newest first.
 */
export function dedupe(titles: Title[]): Title[] {
  const out: Title[] = [];
  const byTmdb = new Map<string, Title>();
  const byTitle = new Map<string, Title[]>();
  for (const t of titles) {
    if (t.tmdbId && t.tmdbType) {
      const k = `${t.tmdbType}:${t.tmdbId}`;
      if (byTmdb.has(k)) continue;
      byTmdb.set(k, t);
    }
    const nk = `${t.kind}:${norm(t.title)}`;
    const same = byTitle.get(nk) ?? [];
    const dup = same.some(
      (o) =>
        (!o.tmdbId || !t.tmdbId || o.tmdbId === t.tmdbId) &&
        (t.kind === 'series' || !o.duration || !t.duration || Math.abs(o.duration - t.duration) < 12 * 60),
    );
    if (dup) continue;
    same.push(t);
    byTitle.set(nk, same);
    out.push(t);
  }
  return out;
}

/** Mark titles that were downloaded already. */
export function markLibrary(titles: Title[]) {
  const done = db.prepare("SELECT title_key, mvw_id, kind, meta FROM downloads WHERE status = 'done'").all() as {
    title_key: string;
    mvw_id: string;
    kind: string;
    meta: string;
  }[];
  const keys = new Set(done.map((d) => d.title_key));
  // a film counts as downloaded no matter which channel/version it came from
  const tmdbMovies = new Set<number>();
  for (const d of done) {
    if (d.kind !== 'movie') continue;
    try {
      const id = JSON.parse(d.meta || '{}').tmdbId;
      if (id) tmdbMovies.add(Number(id));
    } catch {
      /* ignore */
    }
  }
  return titles.map((t) => ({
    ...t,
    inLibrary: t.inLibrary || keys.has(t.key) || (t.kind === 'movie' && t.tmdbId !== undefined && tmdbMovies.has(t.tmdbId)),
  }));
}

// ---------- rows ----------

interface RowSpec {
  id: string;
  popular?: 'movie' | 'tv';
  title: string;
  queries: MvwOptions[];
  mode?: 'movies' | 'series' | 'mixed';
  limit?: number;
}

const q = (fields: MvwOptions['queries'][0]['fields'], query: string) => ({ fields, query });

export const ROWS: RowSpec[] = [
  { id: 'beliebt-filme', title: 'Beliebte Filme', popular: 'movie', queries: [] },
  { id: 'beliebt-serien', title: 'Beliebte Serien', popular: 'tv', queries: [] },
  {
    id: 'spielfilme',
    title: 'Neue Spielfilme',
    mode: 'movies',
    queries: [
      { queries: [q(['description'], 'spielfilm')], durationMin: 4200, size: 60 },
      { queries: [q(['topic'], 'spielfilm-highlights')], durationMin: 4200, size: 30 },
      { queries: [q(['topic'], 'filme'), q(['channel'], 'zdf')], durationMin: 4200, size: 30 },
    ],
  },
  {
    id: 'serien',
    title: 'Serien',
    mode: 'series',
    queries: [{ queries: [q(['title'], 'S01')], durationMin: 1200, durationMax: 4500, size: 150 }],
  },
  {
    id: 'krimis',
    title: 'Krimis',
    mode: 'mixed',
    queries: [{ queries: [q(['description'], 'krimi')], durationMin: 4800, size: 80 }],
  },
  {
    id: 'arte-kino',
    title: 'arte Kino',
    mode: 'movies',
    queries: [{ queries: [q(['channel'], 'arte.de'), q(['topic'], 'kino')], durationMin: 4200, size: 60 }],
  },
  {
    id: 'dokus',
    title: 'Dokumentationen',
    mode: 'mixed',
    queries: [
      { queries: [q(['description'], 'dokumentation')], durationMin: 2400, size: 80 },
      { queries: [q(['topic'], 'terra x')], durationMin: 2400, size: 30 },
    ],
  },
  {
    id: 'tatort',
    title: 'Tatort & Polizeiruf',
    mode: 'movies',
    queries: [
      { queries: [q(['topic'], 'tatort')], durationMin: 4800, size: 40 },
      { queries: [q(['topic'], 'polizeiruf 110')], durationMin: 4800, size: 20 },
    ],
  },
  {
    id: 'kinder',
    title: 'Kinder & Familie',
    mode: 'mixed',
    queries: [{ queries: [q(['channel'], 'kika')], durationMin: 600, size: 120 }],
  },
];

async function buildRow(spec: RowSpec, offsetFactor = 0): Promise<Title[]> {
  const results = await Promise.all(
    spec.queries.map((o) =>
      mvwSearch({ ...o, offset: (o.size ?? 50) * offsetFactor }).catch((err) => {
        console.warn('[mvw]', spec.id, err.message);
        return { total: 0, entries: [] as MvwEntry[] };
      }),
    ),
  );
  const entries = results
    .flatMap((r) => r.entries)
    .filter((e) => !NON_MOVIE_RE.test(e.topic + ' ' + e.rawTitle))
    .sort((a, b) => b.timestamp - a.timestamp);
  const grouped = groupEntries(entries, {
    moviesOnly: spec.mode === 'movies',
    seriesOnly: spec.mode === 'series',
  });
  const filtered = grouped.filter((t) => (spec.mode === 'series' ? (t.episodes ?? 0) >= 1 : true));
  return filtered.slice(0, spec.limit ?? 24);
}

export async function getRow(id: string, page = 0): Promise<{ id: string; title: string; items: Title[] }> {
  const spec = ROWS.find((r) => r.id === id);
  if (!spec) throw new Error('Unbekannte Reihe');
  if (spec.popular) {
    const all = await getPopular(spec.popular);
    return { id, title: spec.title, items: all.slice(page * 24, page * 24 + 24) };
  }
  const ck = `row2:${id}:${page}:${tmdbEnabled() ? 't' : ''}`;
  const hit = cacheGet<Title[]>(ck);
  if (hit) return { id, title: spec.title, items: markLibrary(hit) };
  const base = await buildRow(spec, page);
  const items = await enrichAll(base);
  cacheSet(ck, items, 20 * 60_000);
  return { id, title: spec.title, items };
}

/** Pre-warm all rows so the UI is instant. */
export async function warmRows() {
  // regular rows first – the popularity ranking builds on them
  for (const r of [...ROWS.filter((x) => !x.popular), ...ROWS.filter((x) => x.popular)]) {
    try {
      await getRow(r.id);
    } catch (err) {
      console.warn('[warm]', r.id, (err as Error).message);
    }
  }
}

// ---------- popularity ----------

const POP_STRIP_RE = /^(james bond 007|tatort|polizeiruf 110|der fernsehfilm der woche|filmmittwoch im ersten|fernsehfilm)\s*[-–:]\s*/i;

/** Find a TMDB title in the Mediatheken (via MediathekViewWeb). */
export async function findInMediathek(m: TmdbMatch): Promise<Title | undefined> {
  const ck = `popmatch:${m.type}:${m.id}`;
  const hit = cacheGet<Title | null>(ck);
  if (hit !== undefined) return hit ?? undefined;
  let found: Title | undefined;
  try {
    const names = [m.title, m.originalTitle].filter((x): x is string => Boolean(x));
    if (m.type === 'movie') {
      const { entries } = await mvwSearch({ queries: [q(['title'], m.title)], durationMin: 3600, size: 40, ttlMs: 6 * 3600_000 });
      const cand = entries
        .filter((e) => variantAllowed(e) && e.season === undefined)
        .filter((e) => !e.year || !m.year || Math.abs(e.year - m.year) <= 1)
        .filter((e) => {
          const t = e.title.replace(POP_STRIP_RE, '');
          return names.some((n) => similarity(t, n) >= 0.86 || (norm(n).length >= 6 && norm(t) === norm(n)));
        })
        .sort((a, b) => b.timestamp - a.timestamp)[0];
      if (cand)
        found = {
          key: keyFor.movie(cand.id),
          kind: 'movie',
          source: 'mediathek',
          title: cand.title,
          year: cand.year ?? m.year,
          channel: cand.channel,
          topic: cand.topic,
          duration: cand.duration,
          timestamp: cand.timestamp,
          overview: cand.description,
        };
    } else {
      const { entries } = await mvwSearch({ queries: [q(['topic'], m.title)], durationMin: 600, size: 100, ttlMs: 6 * 3600_000 });
      const counts = new Map<string, { channel: string; topic: string; n: number; ts: number }>();
      for (const e of entries) {
        if (!variantAllowed(e) || !names.some((n) => similarity(e.topic, n) >= 0.86)) continue;
        const k = e.channel + '\u0001' + e.topic;
        const c = counts.get(k) ?? { channel: e.channel, topic: e.topic, n: 0, ts: 0 };
        c.n++;
        c.ts = Math.max(c.ts, e.timestamp);
        counts.set(k, c);
      }
      const best = [...counts.values()].filter((c) => c.n >= 2).sort((a, b) => b.n - a.n)[0];
      if (best)
        found = {
          key: keyFor.series(best.channel, best.topic),
          kind: 'series',
          source: 'mediathek',
          title: best.topic,
          channel: best.channel,
          topic: best.topic,
          episodes: best.n,
          timestamp: best.ts,
        };
    }
  } catch (err) {
    console.warn('[popular]', m.title, (err as Error).message);
  }
  cacheSet(ck, found ?? null, 6 * 3600_000);
  return found;
}

const popInflight = new Map<string, Promise<Title[]>>();

/**
 * Popular titles that are currently available in the Mediatheken, sorted by TMDB popularity.
 * Combines (a) TMDB's "available on ARD/ZDF/…" list and (b) everything Flimmer already shows.
 */
export async function getPopular(type: 'movie' | 'tv'): Promise<Title[]> {
  if (!tmdbEnabled()) return [];
  const ck = `popular:${type}`;
  const hit = cacheGet<Title[]>(ck);
  if (hit) return markLibrary(hit);
  let p = popInflight.get(ck);
  if (!p) {
    p = (async () => {
      const pool: Title[] = [];
      // (a) TMDB / JustWatch: popular titles on Mediathek providers
      const discovered = await tmdbPopularInMediatheken(type, type === 'movie' ? 4 : 3).catch((err) => {
        console.warn('[popular] discover', err.message);
        return [] as TmdbMatch[];
      });
      const matched = await pMap(discovered, async (m) => {
        const t = await findInMediathek(m);
        if (!t) return undefined;
        const e = await enrich(t);
        // trust the TMDB entry we started from
        return { ...e, tmdbId: m.id, tmdbType: m.type, poster: e.poster ?? m.poster, backdrop: e.backdrop ?? m.backdrop, rating: m.rating, popularity: m.popularity, voteCount: m.voteCount, year: e.year ?? m.year } as Title;
      }, 4);
      pool.push(...matched.filter((x): x is Title => Boolean(x)));
      // (b) titles from the regular rows that have TMDB data
      for (const r of ROWS.filter((x) => !x.popular)) {
        const cached = cacheGetStale<Title[]>(`row2:${r.id}:0:t`);
        if (cached) pool.push(...cached.value);
      }
      const wantKind = type === 'movie' ? 'movie' : 'series';
      const ranked = dedupe(
        pool
          .filter((t) => t.kind === wantKind && t.tmdbId && t.popularity !== undefined && (t.voteCount ?? 0) >= 5)
          .sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0)),
      );
      cacheSet(ck, ranked, 60 * 60_000);
      return ranked;
    })().finally(() => popInflight.delete(ck));
    popInflight.set(ck, p);
  }
  return markLibrary(await p);
}

export async function browse(kind: 'movies' | 'series', page: number, sort: 'popular' | 'new' = 'new') {
  if (sort === 'popular') {
    const all = await getPopular(kind === 'movies' ? 'movie' : 'tv');
    return { items: all.slice(page * 48, page * 48 + 48), hasMore: (page + 1) * 48 < all.length };
  }
  const size = 48;
  const spec: MvwOptions =
    kind === 'movies'
      ? { queries: [q(['description'], 'spielfilm')], durationMin: 4200, size: 100, offset: page * 100 }
      : { queries: [q(['title'], 'S01')], durationMin: 1200, durationMax: 4500, size: 200, offset: page * 200 };
  const { entries, total } = await mvwSearch(spec);
  const grouped = groupEntries(
    entries.filter((e) => !NON_MOVIE_RE.test(e.topic + ' ' + e.rawTitle)),
    kind === 'movies' ? { moviesOnly: true } : { seriesOnly: true },
  ).slice(0, size);
  const items = await enrichAll(grouped);
  return { items, hasMore: (page + 1) * (spec.size ?? 100) < total };
}

export async function searchMediathek(query: string) {
  const { entries } = await mvwSearch({
    queries: [q(['title', 'topic'], query)],
    size: 120,
    durationMin: 300,
    ttlMs: 10 * 60_000,
  });
  const grouped = groupEntries(entries.filter((e) => !/trailer|vorschau|teaser/i.test(e.rawTitle))).slice(0, 36);
  return enrichAll(grouped);
}

// ---------- details ----------

export interface EpisodeInfo {
  id: string;
  title: string;
  season: number;
  episode?: number;
  duration: number;
  timestamp: number;
  description: string;
  inLibrary: boolean;
  progress?: { position: number; duration: number };
}

export function progressFor(key: string) {
  const r = db.prepare('SELECT position, duration FROM progress WHERE key = ?').get(key) as
    | { position: number; duration: number }
    | undefined;
  return r ?? undefined;
}

export async function movieDetail(mvwId: string) {
  const entry = getEntry(mvwId);
  if (!entry) return undefined;
  const key = keyFor.movie(mvwId);
  const base = await enrich({
    key,
    kind: 'movie',
    source: 'mediathek',
    title: entry.title,
    year: entry.year,
    channel: entry.channel,
    topic: entry.topic,
    overview: entry.description,
    duration: entry.duration,
    timestamp: entry.timestamp,
  });
  // variants (Originalton, Audiodeskription, ...)
  let variants: { id: string; variant: string; label: string }[] = [];
  try {
    const { entries } = await mvwSearch({ queries: [q(['title'], entry.title)], size: 30 });
    variants = entries
      .filter((e) => norm(e.title) === norm(entry.title) && Math.abs(e.duration - entry.duration) < 12 * 60 && e.season === undefined)
      // own channel first, then others; one entry per channel + version
      .sort((a, b) => Number(b.channel === entry.channel) - Number(a.channel === entry.channel) || Number(b.variant === 'normal') - Number(a.variant === 'normal') || b.timestamp - a.timestamp)
      .filter((e, i, arr) => arr.findIndex((x) => x.channel === e.channel && x.variant === e.variant) === i)
      .map((e) => ({ id: e.id, variant: e.variant, label: `${e.channel} · ${VARIANT_LABEL[e.variant]}` }));
  } catch {
    /* ignore */
  }
  if (!variants.some((v) => v.id === entry.id))
    variants.unshift({ id: entry.id, variant: entry.variant, label: `${entry.channel} · ${VARIANT_LABEL[entry.variant]}` });
  let tmdb: TmdbDetails | undefined;
  if (base.tmdbId && base.tmdbType) tmdb = await tmdbDetails(base.tmdbType, base.tmdbId).catch(() => undefined);
  const dl = db
    .prepare("SELECT id, status, bytes, total FROM downloads WHERE mvw_id = ? ORDER BY id DESC LIMIT 1")
    .get(mvwId) as any;
  return {
    ...markLibrary([base])[0],
    entry: {
      id: entry.id,
      website: entry.website,
      hasSubtitle: Boolean(entry.subtitle),
      description: entry.description,
      timestamp: entry.timestamp,
      duration: entry.duration,
      sizes: entry.size,
    },
    variants,
    tmdb,
    download: dl ?? null,
    progress: progressFor(key),
  };
}

export const VARIANT_LABEL: Record<string, string> = {
  normal: 'Standard',
  ad: 'Audiodeskription',
  ov: 'Originalton',
  ut: 'Untertitel',
  dgs: 'Gebärdensprache',
};

export async function seriesDetail(channel: string, topic: string) {
  const key = keyFor.series(channel, topic);
  const entries = await topicEntries(channel, topic);
  const base = await enrich({
    key,
    kind: 'series',
    source: 'mediathek',
    title: topic,
    channel,
    topic,
    overview: entries[0]?.description,
    episodes: entries.length,
  });
  const done = new Set(
    (db.prepare("SELECT mvw_id FROM downloads WHERE status = 'done'").all() as { mvw_id: string }[]).map((r) => r.mvw_id),
  );
  const seen = new Set<string>();
  const episodes: EpisodeInfo[] = [];
  for (const e of entries.sort((a, b) => a.timestamp - b.timestamp)) {
    if (!variantAllowed(e) || /\b(trailer|vorschau|teaser)\b/i.test(e.rawTitle)) continue;
    const ek = `${e.season ?? 0}:${e.episode ?? norm(e.title)}`;
    if (seen.has(ek)) continue;
    seen.add(ek);
    episodes.push({
      id: e.id,
      title: e.title.replace(/^folge\s+\d+\s*[:\-–]\s*/i, '') || e.title,
      season: e.season ?? 0,
      episode: e.episode,
      duration: e.duration,
      timestamp: e.timestamp,
      description: e.description,
      inLibrary: done.has(e.id),
      progress: progressFor(keyFor.movie(e.id)),
    });
  }
  episodes.sort((a, b) => a.season - b.season || (a.episode ?? 9999) - (b.episode ?? 9999) || a.timestamp - b.timestamp);
  const seasons = [...new Set(episodes.map((e) => e.season))].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b));
  let tmdb: TmdbDetails | undefined;
  if (base.tmdbId && base.tmdbType) tmdb = await tmdbDetails(base.tmdbType, base.tmdbId).catch(() => undefined);
  return { ...base, episodes, seasons, tmdb, inLibrary: episodes.length > 0 && episodes.every((e) => e.inLibrary) };
}

export function continueWatching() {
  const rows = db
    .prepare('SELECT key, position, duration, updated, meta FROM progress WHERE position > 30 AND position < duration * 0.94 ORDER BY updated DESC LIMIT 20')
    .all() as { key: string; position: number; duration: number; updated: number; meta: string }[];
  return rows.map((r) => ({ ...JSON.parse(r.meta || '{}'), progress: { position: r.position, duration: r.duration } }));
}

export function settingsChangedInvalidate() {
  db.prepare("DELETE FROM cache WHERE key LIKE 'row%' OR key LIKE 'enrich:%'").run();
  void getSettings();
}
