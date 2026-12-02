import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Bell, BellRing, BookOpen, Check, Download, ExternalLink, Loader2, Play, Star, BookmarkPlus, AlertTriangle, Subtitles, RotateCcw } from 'lucide-react';
import { api, formatDate, formatDuration } from '../lib/api';
import type { Detail, Episode, DownloadItem } from '../lib/types';
import Spinner from '../components/Spinner';
import { kindBadge, PosterImage } from '../components/TitleCard';
import StorageSelect from '../components/StorageSelect';

function playUrl(src: string, titleKey: string) {
  return `/play?src=${encodeURIComponent(src)}&key=${encodeURIComponent(titleKey)}`;
}

function useDownloads() {
  return useQuery({ queryKey: ['downloads'], queryFn: () => api.get<DownloadItem[]>('/api/downloads'), refetchInterval: 4000, staleTime: 2000 });
}

function DownloadButton({ mvwId, seriesKey, inLibrary, small, storage, relatedIds }: { mvwId: string; seriesKey?: string; inLibrary?: boolean; small?: boolean; storage?: string; relatedIds?: string[] }) {
  const qc = useQueryClient();
  const dls = useDownloads();
  const ids = new Set([mvwId, ...(relatedIds ?? [])]);
  const dl = dls.data?.find((d) => ids.has(d.mvw_id) && d.status !== 'canceled');
  const m = useMutation({
    mutationFn: () => api.post('/api/downloads', { mvwId, seriesKey, storage }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['downloads'] }),
  });
  const cls = small ? 'btn px-2.5 py-1.5 text-xs' : 'btn';
  if (inLibrary || dl?.status === 'done')
    return (
      <span className={clsx(cls, 'cursor-default bg-green-600/20 text-green-300 ring-1 ring-green-600/40')}>
        <Check className="h-4 w-4" /> {small ? '' : 'In Bibliothek'}
      </span>
    );
  if (dl && (dl.status === 'queued' || dl.status === 'downloading')) {
    const pct = dl.total ? Math.round((dl.bytes / dl.total) * 100) : 0;
    return (
      <span className={clsx(cls, 'cursor-default bg-indigo-600/20 text-indigo-200 ring-1 ring-indigo-500/40')}>
        <Loader2 className="h-4 w-4 animate-spin" /> {dl.status === 'queued' ? 'Wartet' : `${pct} %`}
      </span>
    );
  }
  if (dl?.status === 'error')
    return (
      <button className={clsx(cls, 'bg-red-600/20 text-red-300 ring-1 ring-red-600/40 hover:bg-red-600/30')} onClick={() => m.mutate()} title={dl.error ?? ''}>
        <RotateCcw className="h-4 w-4" /> {small ? '' : 'Erneut versuchen'}
      </button>
    );
  return (
    <button className={clsx(small ? cls + ' bg-gray-700 text-gray-100 hover:bg-gray-600' : 'btn-secondary')} onClick={() => m.mutate()} disabled={m.isPending} title="Herunterladen und in Jellyfin speichern">
      {m.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
      {!small && 'Herunterladen'}
    </button>
  );
}

function WatchlistButton({ d }: { d: Detail }) {
  const [done, setDone] = useState(false);
  const m = useMutation({
    mutationFn: () =>
      api.post('/api/watchlist', {
        title: d.tmdb?.title ?? d.title,
        year: d.year ? String(d.year) : undefined,
        tmdbId: d.tmdbId,
        tmdbType: d.tmdbType,
        poster: d.poster,
      }),
    onSuccess: () => setDone(true),
  });
  return (
    <button className="btn-secondary" onClick={() => m.mutate()} disabled={done || m.isPending} title="Auf die Bücherei-Merkliste">
      {done ? <Check className="h-4 w-4" /> : <BookmarkPlus className="h-4 w-4" />}
      {done ? 'Gemerkt' : 'Merken'}
    </button>
  );
}

function SubscribeButton({ d }: { d: Detail }) {
  const qc = useQueryClient();
  const sub = useQuery({ queryKey: ['sub', d.key], queryFn: () => api.get<{ id: number } | null>(`/api/subscriptions/${d.key}`) });
  const toggle = useMutation({
    mutationFn: () =>
      sub.data
        ? api.del(`/api/subscriptions/${d.key}`)
        : api.post('/api/subscriptions', { key: d.key, title: d.tmdb?.title ?? d.title, poster: d.tmdb?.poster ?? d.poster ?? d.backdrop }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sub', d.key] });
      qc.invalidateQueries({ queryKey: ['subscriptions'] });
      qc.invalidateQueries({ queryKey: ['downloads'] });
    },
  });
  const on = Boolean(sub.data);
  return (
    <button
      className={on ? 'btn bg-amber-500/20 text-amber-200 ring-1 ring-amber-500/50 hover:bg-amber-500/30' : 'btn-secondary'}
      onClick={() => toggle.mutate()}
      disabled={toggle.isPending || sub.isLoading}
      title="Neue Folgen automatisch herunterladen"
    >
      {on ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
      {on ? 'Abonniert' : 'Abonnieren'}
    </button>
  );
}

function EpisodeList({ d, isLibrary }: { d: Detail; isLibrary: boolean }) {
  const seasons = d.seasons ?? [];
  const [season, setSeason] = useState<number | undefined>(undefined);
  const active = season ?? seasons[0];
  const eps = (d.episodes ?? []).filter((e) => e.season === active);
  const qc = useQueryClient();
  const all = useMutation({
    mutationFn: () => api.post<{ count: number }>('/api/downloads/series', { key: d.key, season: active }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['downloads'] }),
  });
  const nav = useNavigate();
  const storageQ = useQuery({
    queryKey: ['series-storage', d.key],
    queryFn: () => api.get<{ storage: string | null }>(`/api/series-storage/${d.key}`),
    enabled: !isLibrary,
  });
  const setStorage = useMutation({
    mutationFn: (storage: string) => api.put('/api/series-storage', { key: d.key, storage }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['series-storage', d.key] }),
  });
  const label = (s: number) => (s === 0 ? (isLibrary ? 'Specials' : 'Weitere Folgen') : s > 1900 ? String(s) : `Staffel ${s}`);
  return (
    <section className="mt-10">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-xl font-bold">Folgen</h2>
        <div className="scrollbar-none flex gap-1 overflow-x-auto">
          {seasons.map((s) => (
            <button
              key={s}
              onClick={() => setSeason(s)}
              className={clsx('whitespace-nowrap rounded-full px-3 py-1 text-sm font-medium transition', s === active ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-300 ring-1 ring-gray-700 hover:bg-gray-700')}
            >
              {label(s)}
            </button>
          ))}
        </div>
        {!isLibrary && (
          <div className="ml-auto">
            <StorageSelect value={storageQ.data?.storage} onChange={(id) => setStorage.mutate(id)} />
          </div>
        )}
        {!isLibrary && eps.length > 1 && (
          <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => all.mutate()} disabled={all.isPending}>
            {all.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {all.isSuccess ? `${all.data.count} Folgen eingereiht` : `${label(active)} herunterladen`}
          </button>
        )}
      </div>
      <ul className="divide-y divide-gray-800 overflow-hidden rounded-xl ring-1 ring-gray-700">
        {eps.map((e: Episode) => {
          const pct = e.progress ? (e.progress.position / e.progress.duration) * 100 : 0;
          return (
            <li key={e.id} className="flex items-start gap-3 bg-gray-800/60 p-3 sm:items-center sm:gap-4 sm:p-4">
              <button
                className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-white shadow transition hover:bg-indigo-500"
                onClick={() => nav(playUrl(`${isLibrary ? 'jf' : 'mvw'}:${e.id}`, d.key))}
                aria-label="Abspielen"
              >
                <Play className="h-4 w-4 fill-current" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-white">
                  {e.episode !== undefined && e.season < 1900 && <span className="mr-2 text-gray-400">{e.episode}.</span>}
                  {e.title}
                </p>
                <p className="mt-0.5 line-clamp-2 text-xs text-gray-400">
                  {[formatDuration(e.duration), e.timestamp ? formatDate(e.timestamp) : ''].filter(Boolean).join(' · ')}
                  {e.description ? ` · ${e.description}` : ''}
                </p>
                {pct > 0 && (
                  <div className="mt-2 h-1 w-full max-w-xs overflow-hidden rounded bg-gray-700">
                    <div className="h-full bg-indigo-500" style={{ width: `${pct}%` }} />
                  </div>
                )}
              </div>
              {!isLibrary && <DownloadButton mvwId={e.id} seriesKey={d.key} inLibrary={e.inLibrary} small />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function TitlePage() {
  const { key = '' } = useParams();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['title', key], queryFn: () => api.get<Detail>(`/api/title/${key}`), staleTime: 60_000 });
  const [variant, setVariant] = useState<string | undefined>();
  const [movieStorage, setMovieStorage] = useState<string | undefined>();
  const dls = useDownloads();
  const d = q.data;
  const isLibrary = d?.source === 'library';
  const isSeries = d?.kind === 'series' || d?.libraryType === 'Series';
  const backdrop = d?.tmdb?.backdrop ?? d?.backdrop;
  const poster = d ? { ...d, poster: d.tmdb?.poster ?? d.poster } : undefined;
  const overview = d?.tmdb?.overview || d?.overview || d?.entry?.description;
  const genres = d?.tmdb?.genres ?? d?.genres ?? [];
  const runtime = d?.tmdb?.runtime ? d.tmdb.runtime * 60 : d?.entry?.duration ?? d?.duration;
  const versionIds = [...new Set([...(d?.variants ?? []).map((v) => v.id), ...(d?.entry ? [d.entry.id] : [])])];
  const movieDl = dls.data?.find((x) => versionIds.includes(x.mvw_id) && x.status !== 'canceled' && x.status !== 'error');
  const downloaded = !isSeries && !isLibrary && (movieDl?.status === 'done' || Boolean(d?.inLibrary));
  // once downloaded, play the downloaded version (local copy, works after depublication)
  const playId = variant ?? (movieDl?.status === 'done' ? movieDl.mvw_id : undefined) ?? d?.entry?.id;

  const facts = useMemo(() => {
    if (!d) return [];
    const f: [string, string][] = [];
    if (d.channel) f.push(['Sender', d.channel]);
    if (d.topic && d.topic !== d.title) f.push(['Sendung', d.topic]);
    if (d.entry?.timestamp) f.push(['Ausgestrahlt', formatDate(d.entry.timestamp)]);
    if (d.year) f.push(['Jahr', String(d.year)]);
    if (runtime) f.push(['Laufzeit', formatDuration(runtime)]);
    if (d.tmdb?.director) f.push(['Regie', d.tmdb.director]);
    if (d.episodes?.length) f.push(['Folgen', String(d.episodes.length)]);
    if (d.entry?.hasSubtitle) f.push(['Untertitel', 'Deutsch']);
    f.push(['Quelle', isLibrary ? 'Jellyfin-Bibliothek' : 'Mediathek']);
    return f;
  }, [d, runtime, isLibrary]);

  if (q.isLoading) return <Spinner full />;
  if (q.isError || !d)
    return (
      <div className="card mx-auto mt-16 max-w-lg p-8 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
        <p className="mt-4 text-gray-200">{(q.error as Error)?.message ?? 'Nicht gefunden'}</p>
        <button className="btn-primary mt-6" onClick={() => nav('/')}>
          Zur Startseite
        </button>
      </div>
    );

  const badge = kindBadge(d);
  const firstEp = isSeries ? d.episodes?.find((e) => e.progress && e.progress.position < e.progress.duration * 0.94) ?? d.episodes?.[0] : undefined;

  return (
    <div className="relative -mx-4 -mt-[4.5rem] px-4 pt-20 sm:-mx-8 sm:px-8">
      {/* backdrop */}
      <div className="absolute inset-x-0 top-0 -z-0 h-[32rem] overflow-hidden">
        {backdrop && <img src={backdrop} alt="" className="h-full w-full object-cover opacity-60" />}
        <div className="absolute inset-0 bg-gradient-to-b from-gray-900/40 via-gray-900/80 to-gray-900" />
      </div>

      <div className="relative z-10">
        <div className="flex flex-col items-center gap-6 pt-6 lg:flex-row lg:items-end">
          <div className="relative w-36 shrink-0 overflow-hidden rounded-xl shadow-2xl ring-1 ring-gray-700 sm:w-44 md:w-52" style={{ aspectRatio: '2/3' }}>
            {poster && <PosterImage t={poster} />}
          </div>
          <div className="flex-1 text-center lg:text-left">
            <div className="mb-2 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
              <span className={clsx('rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider text-white', badge.cls)}>{badge.label}</span>
              {d.inLibrary && (
                <span className="inline-flex items-center gap-1 rounded-full bg-green-600/90 px-2.5 py-0.5 text-xs font-semibold text-white">
                  <Check className="h-3 w-3" strokeWidth={3} /> In Bibliothek
                </span>
              )}
              {d.channel && <span className="rounded-full bg-gray-700/80 px-2.5 py-0.5 text-xs font-medium text-gray-200">{d.channel}</span>}
            </div>
            <h1 className="text-2xl font-bold text-white sm:text-4xl">
              {d.tmdb?.title ?? d.title}
              {d.year && <span className="ml-2 text-lg font-normal text-gray-400 sm:text-2xl">({d.year})</span>}
            </h1>
            <p className="mt-2 flex flex-wrap items-center justify-center gap-x-2 text-sm text-gray-300 lg:justify-start">
              {d.rating ? (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  <Star className="h-4 w-4 fill-current" /> {d.rating.toFixed(1)}
                </span>
              ) : null}
              {runtime ? <span>{formatDuration(runtime)}</span> : null}
              {genres.length > 0 && <span>{genres.slice(0, 3).join(', ')}</span>}
              {d.entry?.hasSubtitle && (
                <span className="inline-flex items-center gap-1">
                  <Subtitles className="h-4 w-4" /> UT
                </span>
              )}
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
              {/* PLAY */}
              {!isSeries && !isLibrary && playId && (
                <button className="btn-primary px-5" onClick={() => nav(playUrl(`mvw:${playId}`, d.key))}>
                  <Play className="h-4 w-4 fill-current" />
                  {d.progress && d.progress.position > 30 ? 'Weiterschauen' : downloaded ? 'Anschauen' : 'Streamen'}
                </button>
              )}
              {isLibrary && !isSeries && (
                <button className="btn-primary px-5" onClick={() => nav(playUrl(`jf:${d.jfId}`, d.key))}>
                  <Play className="h-4 w-4 fill-current" /> Abspielen
                </button>
              )}
              {isSeries && firstEp && (
                <button className="btn-primary px-5" onClick={() => nav(playUrl(`${isLibrary ? 'jf' : 'mvw'}:${firstEp.id}`, d.key))}>
                  <Play className="h-4 w-4 fill-current" />
                  {firstEp.progress ? 'Weiterschauen' : 'Erste Folge'}
                </button>
              )}
              {/* DOWNLOAD */}
              {downloaded ? (
                <span
                  className="btn cursor-default bg-green-600/20 text-green-300 ring-1 ring-green-600/40"
                  title="Dieser Film liegt schon in deiner Bibliothek – er wird nicht noch einmal heruntergeladen"
                >
                  <Check className="h-4 w-4" /> Heruntergeladen
                </span>
              ) : (
                !isSeries &&
                !isLibrary &&
                playId && (
                  <>
                    <DownloadButton mvwId={playId} relatedIds={versionIds} storage={movieStorage} />
                    {!movieDl && <StorageSelect value={movieStorage} onChange={setMovieStorage} compact />}
                  </>
                )
              )}
              {/* variants */}
              {d.variants && d.variants.length > 1 && (
                <select className="input w-auto py-2" value={playId} onChange={(e) => setVariant(e.target.value)} title={downloaded ? "Andere Fassung streamen" : "Quelle / Fassung"}>
                  {d.variants.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.label}
                    </option>
                  ))}
                </select>
              )}
              <a className="btn-secondary tv-hide" href={d.opacUrl} target="_blank" rel="noreferrer" title="In der Stadtbücherei Langenau suchen">
                <BookOpen className="h-4 w-4" /> Bücherei
              </a>
              {isSeries && !isLibrary && <SubscribeButton d={d} />}
              {!isLibrary && <WatchlistButton d={d} />}
            </div>
          </div>
        </div>

        {isSeries && <EpisodeList d={d} isLibrary={isLibrary} />}

        {downloaded && (
          <p className="mt-3 text-center text-sm text-green-300/90 lg:text-left">
            Liegt in deiner Bibliothek – „Anschauen“ spielt deine gespeicherte Kopie ab, auch wenn der Film aus der Mediathek verschwindet.
          </p>
        )}
        {movieDl && (movieDl.status === 'queued' || movieDl.status === 'downloading') && (
          <p className="mt-3 text-center text-sm text-indigo-200/90 lg:text-left">Wird gerade heruntergeladen – andere Fassungen können währenddessen nur gestreamt werden.</p>
        )}

        <div className="mt-10 grid gap-8 lg:grid-cols-3">
          <div className="lg:col-span-2">
            {d.tmdb?.tagline && <p className="mb-3 text-lg italic text-gray-300">„{d.tmdb.tagline}“</p>}
            <h2 className="text-xl font-bold">Übersicht</h2>
            <p className="mt-2 whitespace-pre-line text-gray-300">{overview || 'Keine Beschreibung vorhanden.'}</p>
            {d.tmdb?.cast && d.tmdb.cast.length > 0 && (
              <div className="mt-8">
                <h2 className="mb-3 text-xl font-bold">Besetzung</h2>
                <div className="scrollbar-none -mx-1 flex gap-3 overflow-x-auto px-1 pb-2">
                  {d.tmdb.cast.map((c) => (
                    <div key={c.name + c.character} className="w-24 shrink-0 text-center">
                      <div className="mx-auto h-24 w-24 overflow-hidden rounded-full bg-gray-700 ring-1 ring-gray-600">
                        {c.profile ? <img src={c.profile} alt="" loading="lazy" className="h-full w-full object-cover" /> : null}
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs font-semibold text-white">{c.name}</p>
                      {c.character && <p className="line-clamp-2 text-[11px] text-gray-400">{c.character}</p>}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <aside className="card h-fit divide-y divide-gray-700 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 px-4 py-2.5">
                <span className="font-semibold text-gray-400">{k}</span>
                <span className="text-right text-gray-200">{v}</span>
              </div>
            ))}
            {d.entry?.website && (
              <a href={d.entry.website} target="_blank" rel="noreferrer" className="tv-hide flex items-center justify-between px-4 py-2.5 text-indigo-300 hover:text-indigo-200">
                In der Mediathek öffnen <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
