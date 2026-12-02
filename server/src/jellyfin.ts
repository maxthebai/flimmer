import path from 'node:path';
import { cacheGet, cacheSet } from './db.js';
import { env } from './env.js';
import { fetchJson, fetchWithTimeout } from './http.js';
import { getSettings } from './settings.js';
import { keyFor, Title } from './catalog.js';
import { storageOf, storages } from './storage.js';

export function jfEnabled() {
  const s = getSettings();
  return Boolean(s.jellyfinUrl && s.jellyfinApiKey);
}

function authHeader() {
  const s = getSettings();
  return {
    'X-Emby-Token': s.jellyfinApiKey,
    Authorization: `MediaBrowser Client="Flimmer", Device="Flimmer Server", DeviceId="flimmer-server", Version="1.0.0", Token="${s.jellyfinApiKey}"`,
  };
}

export async function jf<T = any>(p: string, init: RequestInit = {}, timeout = 15000): Promise<T> {
  const s = getSettings();
  if (!jfEnabled()) throw new Error('Jellyfin ist nicht konfiguriert');
  const res = await fetchWithTimeout(s.jellyfinUrl + p, { ...init, headers: { ...authHeader(), 'Content-Type': 'application/json', ...(init.headers as any) } }, timeout);
  if (!res.ok) throw new Error(`Jellyfin ${res.status}: ${(await res.text()).slice(0, 200)}`);
  if (res.status === 204) return undefined as T;
  const ct = res.headers.get('content-type') ?? '';
  return (ct.includes('json') ? await res.json() : await res.text()) as T;
}

let userIdCache: string | null = null;
export async function jfUserId(): Promise<string> {
  if (userIdCache) return userIdCache;
  const users = await jf<any[]>('/Users');
  const admin = users.find((u) => u.Policy?.IsAdministrator) ?? users[0];
  if (!admin) throw new Error('Kein Jellyfin-Benutzer gefunden');
  userIdCache = admin.Id;
  return admin.Id;
}
export function resetJfCache() {
  userIdCache = null;
}

export async function jfTest() {
  const info = await jf<any>('/System/Info');
  const uid = await jfUserId();
  return { serverName: info.ServerName, version: info.Version, userId: uid };
}

const FIELDS = 'Overview,Genres,ProviderIds,Path,ProductionYear,CommunityRating,RunTimeTicks,ChildCount,RecursiveItemCount,UserData';

export function jfToTitle(i: any): Title {
  const isSeries = i.Type === 'Series';
  return {
    key: keyFor.library(i.Id),
    kind: 'library',
    libraryType: i.Type,
    source: 'library',
    title: i.Name,
    year: i.ProductionYear,
    overview: i.Overview,
    rating: i.CommunityRating,
    duration: i.RunTimeTicks ? Math.round(i.RunTimeTicks / 1e7) : undefined,
    episodes: isSeries ? i.RecursiveItemCount ?? i.ChildCount : undefined,
    poster: i.ImageTags?.Primary ? `/api/jf/Items/${i.Id}/Images/Primary?fillHeight=513&quality=90&tag=${i.ImageTags.Primary}` : undefined,
    backdrop: i.BackdropImageTags?.length
      ? `/api/jf/Items/${i.Id}/Images/Backdrop/0?fillWidth=1280&quality=85&tag=${i.BackdropImageTags[0]}`
      : undefined,
    tmdbId: i.ProviderIds?.Tmdb ? Number(i.ProviderIds.Tmdb) : undefined,
    tmdbType: i.ProviderIds?.Tmdb ? (isSeries ? 'tv' : 'movie') : undefined,
    inLibrary: true,
  };
}

export async function jfItems(opts: { types?: string; search?: string; start?: number; limit?: number; sort?: string } = {}) {
  const uid = await jfUserId();
  const p = new URLSearchParams({
    userId: uid,
    Recursive: 'true',
    IncludeItemTypes: opts.types ?? 'Movie,Series',
    Fields: FIELDS,
    StartIndex: String(opts.start ?? 0),
    Limit: String(opts.limit ?? 60),
    SortBy: opts.sort ?? 'DateCreated,SortName',
    SortOrder: opts.sort === 'SortName' ? 'Ascending' : 'Descending',
    EnableImageTypes: 'Primary,Backdrop',
  });
  if (opts.search) p.set('searchTerm', opts.search);
  const r = await jf<{ Items: any[]; TotalRecordCount: number }>(`/Items?${p}`);
  return { items: r.Items.map(jfToTitle), total: r.TotalRecordCount };
}

export async function jfItem(id: string) {
  const uid = await jfUserId();
  const item = await jf<any>(`/Users/${uid}/Items/${id}`);
  const t = jfToTitle(item);
  let episodes: any[] = [];
  if (item.Type === 'Series') {
    const r = await jf<{ Items: any[] }>(`/Shows/${id}/Episodes?userId=${uid}&Fields=Overview,Path,UserData`);
    episodes = r.Items.map((e) => ({
      id: e.Id,
      title: e.Name,
      season: e.ParentIndexNumber ?? 0,
      episode: e.IndexNumber,
      duration: e.RunTimeTicks ? Math.round(e.RunTimeTicks / 1e7) : 0,
      description: e.Overview ?? '',
      progress: e.UserData?.PlaybackPositionTicks
        ? { position: e.UserData.PlaybackPositionTicks / 1e7, duration: e.RunTimeTicks / 1e7 }
        : undefined,
      thumb: e.ImageTags?.Primary ? `/api/jf/Items/${e.Id}/Images/Primary?fillWidth=400&quality=80` : undefined,
    }));
  }
  return {
    ...t,
    jfId: item.Id as string,
    genres: item.Genres ?? [],
    path: item.Path,
    officialRating: item.OfficialRating,
    episodes,
    seasons: [...new Set(episodes.map((e) => e.season))].sort((a, b) => a - b),
    mediaSources: (item.MediaSources ?? []).map((m: any) => ({ id: m.Id, container: m.Container, name: m.Name })),
  };
}

export async function jfLatest(limit = 20) {
  if (!jfEnabled()) return [];
  const ck = 'jf:latest';
  const hit = cacheGet<Title[]>(ck);
  if (hit) return hit;
  const uid = await jfUserId();
  const items = await jf<any[]>(`/Users/${uid}/Items/Latest?Limit=${limit}&Fields=${FIELDS}&IncludeItemTypes=Movie,Series&GroupItems=true`);
  const titles = items.map(jfToTitle);
  cacheSet(ck, titles, 60_000);
  return titles;
}

export async function jfRefreshLibrary() {
  if (!jfEnabled()) return;
  try {
    await jf('/Library/Refresh', { method: 'POST' });
    cacheSet('jf:latest', null, 0);
  } catch (err) {
    console.warn('[jellyfin] refresh failed', (err as Error).message);
  }
}

/**
 * Find the Jellyfin item for a file we placed under MEDIA_DIR.
 * Jellyfin may see the library under a different mount point, so we match on the relative path.
 */
export async function jfFindByPath(absPath: string, name: string, type: 'Movie' | 'Episode') {
  if (!jfEnabled()) return undefined;
  const root = storageOf(absPath)?.path ?? env.MEDIA_DIR;
  const rel = path.relative(root, absPath).split(path.sep).join('/');
  const uid = await jfUserId();
  const r = await jf<{ Items: any[] }>(
    `/Items?userId=${uid}&Recursive=true&IncludeItemTypes=${type}&Fields=Path&searchTerm=${encodeURIComponent(name.slice(0, 40))}&Limit=50`,
  );
  const hit = r.Items.find((i) => typeof i.Path === 'string' && i.Path.replace(/\\/g, '/').endsWith(rel));
  return hit?.Id as string | undefined;
}

export async function jfPlayInfo(id: string) {
  const uid = await jfUserId();
  const item = await jf<any>(`/Users/${uid}/Items/${id}`);
  const ms = item.MediaSources?.[0];
  const playSession = Math.random().toString(36).slice(2);
  const p = new URLSearchParams({
    MediaSourceId: ms?.Id ?? id,
    DeviceId: 'flimmer-web',
    PlaySessionId: playSession,
    VideoCodec: 'h264',
    AudioCodec: 'aac,mp3',
    AudioStreamIndex: String(ms?.DefaultAudioStreamIndex ?? ''),
    MaxStreamingBitrate: '25000000',
    VideoBitrate: '20000000',
    AudioBitrate: '192000',
    MaxWidth: '1920',
    TranscodingMaxAudioChannels: '2',
    SegmentContainer: 'ts',
    MinSegments: '1',
    BreakOnNonKeyFrames: 'True',
    'h264-profile': 'high,main,baseline,constrainedbaseline',
    'h264-level': '52',
    RequireAvc: 'false',
  });
  if (!p.get('AudioStreamIndex')) p.delete('AudioStreamIndex');
  const subs = (ms?.MediaStreams ?? [])
    .filter((s: any) => s.Type === 'Subtitle' && s.IsTextSubtitleStream)
    .map((s: any) => ({
      label: s.DisplayTitle ?? s.Language ?? 'Untertitel',
      lang: s.Language ?? 'de',
      url: `/api/jf/Videos/${id}/${ms.Id}/Subtitles/${s.Index}/0/Stream.vtt`,
    }));
  return {
    title: item.SeriesName ? `${item.SeriesName} – ${item.Name}` : item.Name,
    url: `/api/jf/Videos/${id}/master.m3u8?${p}`,
    type: 'hls' as const,
    subtitles: subs,
    duration: item.RunTimeTicks ? item.RunTimeTicks / 1e7 : undefined,
    startAt: item.UserData?.PlaybackPositionTicks ? item.UserData.PlaybackPositionTicks / 1e7 : 0,
    backdrop: item.BackdropImageTags?.length ? `/api/jf/Items/${item.SeriesId ?? id}/Images/Backdrop/0?fillWidth=1280` : undefined,
  };
}

export async function jfReportProgress(id: string, positionSec: number, stopped = false) {
  const uid = await jfUserId();
  const ticks = Math.round(positionSec * 1e7);
  try {
    await jf(`/Users/${uid}/PlayingItems/${id}/Progress?positionTicks=${ticks}`, { method: 'POST' });
    if (stopped) await jf(`/Users/${uid}/PlayingItems/${id}?positionTicks=${ticks}`, { method: 'DELETE' });
  } catch {
    // older/newer API variants – fall back to the sessions endpoint
    await jf(`/Sessions/Playing/${stopped ? 'Stopped' : 'Progress'}`, {
      method: 'POST',
      body: JSON.stringify({ ItemId: id, PositionTicks: ticks }),
    }).catch(() => {});
  }
}

export async function jfCreateLibrariesIfMissing() {
  // Ensures "Filme" and "Serien" libraries exist and contain the folders of every storage location.
  const defaultJfPath = process.env.JELLYFIN_MEDIA_PATH;
  const jfRoot = (st: { path: string; jellyfinPath?: string; id: string }) =>
    st.jellyfinPath || (st.path === env.MEDIA_DIR && defaultJfPath ? defaultJfPath : st.path);
  const roots = storages().map(jfRoot);
  const folders = await jf<any[]>('/Library/VirtualFolders');
  const want = [
    { name: 'Filme', type: 'movies', sub: 'Filme' },
    { name: 'Serien', type: 'tvshows', sub: 'Serien' },
  ];
  const created: string[] = [];
  for (const w of want) {
    const paths = roots.map((r) => r.replace(/\/+$/, '') + '/' + w.sub);
    const existing = folders.find((f) => f.Name === w.name);
    if (!existing) {
      await jf(`/Library/VirtualFolders?name=${encodeURIComponent(w.name)}&collectionType=${w.type}&refreshLibrary=true`, {
        method: 'POST',
        body: JSON.stringify({
          LibraryOptions: {
            PathInfos: paths.map((p) => ({ Path: p })),
            EnableRealtimeMonitor: true,
            MetadataSavers: ['Nfo'],
            PreferredMetadataLanguage: 'de',
            MetadataCountryCode: 'DE',
          },
        }),
      });
      created.push(w.name);
      continue;
    }
    for (const p of paths) {
      if ((existing.Locations ?? []).includes(p)) continue;
      await jf('/Library/VirtualFolders/Paths?refreshLibrary=true', {
        method: 'POST',
        body: JSON.stringify({ Name: w.name, PathInfo: { Path: p } }),
      });
      created.push(`${w.name}: ${p}`);
    }
  }
  return created;
}

/** Fetch an upstream Jellyfin resource for proxying. */
export async function jfRaw(pathAndQuery: string, headers: Record<string, string> = {}) {
  const s = getSettings();
  return fetch(s.jellyfinUrl + pathAndQuery, { headers: { ...authHeader(), ...headers } });
}
