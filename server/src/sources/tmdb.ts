import { cacheGet, cacheSet } from '../db.js';
import { fetchJson, similarity } from '../http.js';
import { getSettings } from '../settings.js';

const BASE = 'https://api.themoviedb.org/3';
export const IMG = 'https://image.tmdb.org/t/p/';

export type TmdbType = 'movie' | 'tv';

export interface TmdbMatch {
  id: number;
  type: TmdbType;
  title: string;
  originalTitle?: string;
  year?: number;
  overview?: string;
  poster?: string; // full URL
  backdrop?: string; // full URL
  rating?: number;
  popularity?: number;
  voteCount?: number;
  score?: number; // match confidence 0..1
}

export interface TmdbDetails extends TmdbMatch {
  genres: string[];
  runtime?: number;
  tagline?: string;
  cast: { name: string; character?: string; profile?: string }[];
  director?: string;
  imdbId?: string;
  seasons?: { number: number; name: string; episodes: number }[];
}

export function tmdbEnabled() {
  return Boolean(getSettings().tmdbApiKey);
}

async function tmdb<T = any>(path: string, params: Record<string, string | number | undefined> = {}, ttlMs = 7 * 86400_000) {
  const key = getSettings().tmdbApiKey;
  if (!key) throw new Error('Kein TMDB-API-Key konfiguriert');
  const url = new URL(BASE + path);
  url.searchParams.set('language', 'de-DE');
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
  const cacheKey = 'tmdb:' + url.pathname + url.search;
  const hit = cacheGet<T>(cacheKey);
  if (hit) return hit;
  const bearer = key.length > 40; // v4 read access token
  if (!bearer) url.searchParams.set('api_key', key);
  const data = await fetchJson<T>(url.toString(), {
    headers: bearer ? { Authorization: `Bearer ${key}` } : {},
  });
  cacheSet(cacheKey, data, ttlMs);
  return data;
}

const img = (p: string | null | undefined, size: string) => (p ? IMG + size + p : undefined);

function toMatch(r: any, type: TmdbType): TmdbMatch {
  const date: string = type === 'movie' ? r.release_date : r.first_air_date;
  return {
    id: r.id,
    type,
    title: type === 'movie' ? r.title : r.name,
    originalTitle: type === 'movie' ? r.original_title : r.original_name,
    year: date ? Number(date.slice(0, 4)) : undefined,
    overview: r.overview,
    poster: img(r.poster_path, 'w342'),
    backdrop: img(r.backdrop_path, 'w1280'),
    rating: r.vote_average,
    popularity: r.popularity,
    voteCount: r.vote_count,
  };
}

export async function tmdbSearch(type: TmdbType, query: string, year?: number): Promise<TmdbMatch[]> {
  const params: Record<string, any> = { query, include_adult: 'false' };
  if (year) params[type === 'movie' ? 'year' : 'first_air_date_year'] = year;
  const res = await tmdb<{ results: any[] }>(`/search/${type}`, params);
  return res.results.slice(0, 10).map((r) => toMatch(r, type));
}

/** Score a candidate against an expected title/year. */
export function scoreMatch(m: TmdbMatch, title: string, year?: number) {
  const sim = Math.max(similarity(m.title, title), m.originalTitle ? similarity(m.originalTitle, title) : 0);
  let score = sim;
  if (year && m.year) {
    const d = Math.abs(year - m.year);
    score += d === 0 ? 0.25 : d === 1 ? 0.15 : d <= 3 ? -0.05 : -0.35;
  }
  return Math.max(0, Math.min(1, score));
}

/**
 * Find the best TMDB match. Returns undefined if nothing is convincing.
 */
export async function tmdbBestMatch(type: TmdbType, title: string, year?: number, minScore = 0.72) {
  if (!tmdbEnabled() || !title) return undefined;
  const cacheKey = `tmdbbest:${type}:${title}:${year ?? ''}`;
  const hit = cacheGet<TmdbMatch | null>(cacheKey);
  if (hit !== undefined) return hit ?? undefined;
  let candidates = await tmdbSearch(type, title, year);
  if (candidates.length === 0 && year) candidates = await tmdbSearch(type, title);
  let best: TmdbMatch | undefined;
  for (const c of candidates) {
    c.score = scoreMatch(c, title, year);
    if (!best || (c.score ?? 0) > (best.score ?? 0)) best = c;
  }
  const result = best && (best.score ?? 0) >= minScore ? best : null;
  cacheSet(cacheKey, result, result ? 30 * 86400_000 : 3 * 86400_000);
  return result ?? undefined;
}

export async function tmdbSuggestions(type: TmdbType, title: string, year?: number) {
  if (!tmdbEnabled() || !title) return [];
  let c = await tmdbSearch(type, title, year);
  if (c.length === 0 && year) c = await tmdbSearch(type, title);
  for (const m of c) m.score = scoreMatch(m, title, year);
  return c.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 8);
}

export async function tmdbDetails(type: TmdbType, id: number): Promise<TmdbDetails> {
  const r = await tmdb<any>(`/${type}/${id}`, { append_to_response: type === 'movie' ? 'credits,external_ids' : 'aggregate_credits,external_ids' });
  const base = toMatch(r, type);
  base.poster = img(r.poster_path, 'w500');
  const credits = type === 'movie' ? r.credits : r.aggregate_credits;
  return {
    ...base,
    genres: (r.genres ?? []).map((g: any) => g.name),
    runtime: type === 'movie' ? r.runtime : r.episode_run_time?.[0],
    tagline: r.tagline,
    cast: (credits?.cast ?? []).slice(0, 12).map((c: any) => ({
      name: c.name,
      character: c.character ?? c.roles?.[0]?.character,
      profile: img(c.profile_path, 'w185'),
    })),
    director: credits?.crew?.find((c: any) => c.job === 'Director')?.name,
    imdbId: r.external_ids?.imdb_id ?? r.imdb_id,
    seasons: type === 'tv' ? (r.seasons ?? []).map((s: any) => ({ number: s.season_number, name: s.name, episodes: s.episode_count })) : undefined,
  };
}

export async function tmdbTest() {
  await tmdb('/configuration', {}, 60_000);
  return true;
}

/** TMDB/JustWatch provider ids of the German public broadcasters' Mediatheken. */
export async function mediathekProviderIds(type: TmdbType): Promise<number[]> {
  const r = await tmdb<{ results: { provider_id: number; provider_name: string }[] }>(`/watch/providers/${type}`, { watch_region: 'DE' }, 7 * 86400_000);
  return r.results
    .filter((p) => /\b(ard|zdf|arte|3sat|kika|das erste|phoenix|funk|br|swr|wdr|ndr|mdr|hr|rbb|sr|mediathek)\b/i.test(p.provider_name))
    .map((p) => p.provider_id);
}

/** Most popular titles that TMDB/JustWatch lists as available in a Mediathek (Germany). */
export async function tmdbPopularInMediatheken(type: TmdbType, pages = 3): Promise<TmdbMatch[]> {
  const ids = await mediathekProviderIds(type);
  if (!ids.length) return [];
  const out: TmdbMatch[] = [];
  for (let page = 1; page <= pages; page++) {
    const r = await tmdb<{ results: any[]; total_pages: number }>(
      `/discover/${type}`,
      { watch_region: 'DE', with_watch_providers: ids.join('|'), sort_by: 'popularity.desc', 'vote_count.gte': 10, page },
      6 * 3600_000,
    );
    out.push(...r.results.map((x) => toMatch(x, type)));
    if (page >= r.total_pages) break;
  }
  return out;
}
