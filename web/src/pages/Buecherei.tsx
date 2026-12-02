import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { BookOpen, ExternalLink, Search, ShieldAlert, Trash2, Plus, Disc3, Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import type { TmdbMatch, WatchItem } from '../lib/types';

interface OpacResult {
  status: 'ok' | 'blocked' | 'error';
  searchUrl: string;
  hits: { id?: string; title: string; author?: string; addition?: string; description?: string; cover?: string; isDvd: boolean; media: 'dvd' | 'bluray' | 'other'; status: string; link: string }[];
  message?: string;
}

type Media = 'dvd' | 'bluray' | 'all';
const MEDIA: { id: Media; label: string }[] = [
  { id: 'dvd', label: 'Nur DVDs' },
  { id: 'bluray', label: 'Nur Blu-rays' },
  { id: 'all', label: 'Alle Medien' },
];

const STATES = ['offen', 'ausgeliehen', 'gerippt', 'in Bibliothek', 'zurückgegeben'];

export default function Buecherei() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [submitted, setSubmitted] = useState('');
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<{ opacDefaultMedia: Media }>('/api/settings') });
  const [mediaChoice, setMedia] = useState<Media | null>(null);
  const media: Media = mediaChoice ?? settings.data?.opacDefaultMedia ?? 'dvd';
  const opac = useQuery({
    queryKey: ['opac', submitted, media],
    queryFn: () => api.get<OpacResult>(`/api/opac/search?q=${encodeURIComponent(submitted)}&media=${media}`),
    enabled: submitted.length > 1,
  });
  const tmdb = useQuery({
    queryKey: ['tmdb-search', submitted],
    queryFn: () => api.get<TmdbMatch[]>(`/api/tmdb/search?q=${encodeURIComponent(submitted)}&type=movie`),
    enabled: submitted.length > 1,
  });
  const list = useQuery({ queryKey: ['watchlist'], queryFn: () => api.get<WatchItem[]>('/api/watchlist') });
  const inv = () => qc.invalidateQueries({ queryKey: ['watchlist'] });
  const add = useMutation({
    mutationFn: (b: Partial<{ title: string; year: string; tmdbId: number; tmdbType: string; poster: string }>) => api.post('/api/watchlist', b),
    onSuccess: inv,
  });
  const patch = useMutation({ mutationFn: ({ id, status }: { id: number; status: string }) => api.patch(`/api/watchlist/${id}`, { status }), onSuccess: inv });
  const del = useMutation({ mutationFn: (id: number) => api.del(`/api/watchlist/${id}`), onSuccess: inv });

  return (
    <div className="pt-2">
      <h1 className="mb-1 mt-2 text-2xl font-bold sm:text-3xl">Stadtbücherei Langenau</h1>
      <p className="mb-6 text-sm text-gray-400">DVDs im WebOPAC finden und auf deine Merkliste setzen. Gerippte Discs werden beim ARM-Import automatisch abgehakt.</p>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSubmitted(q.trim());
        }}
      >
        <input className="input flex-1" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Film oder Serie in der Bücherei suchen" />
        <button className="btn-primary" type="submit">
          <Search className="h-4 w-4" /> Suchen
        </button>
      </form>
      <div className="mt-3 flex flex-wrap gap-2">
        {MEDIA.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => setMedia(m.id)}
            className={clsx('rounded-full px-3 py-1 text-sm font-medium transition', media === m.id ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-300 ring-1 ring-gray-700 hover:bg-gray-700')}
          >
            {m.label}
          </button>
        ))}
      </div>

      {submitted && (
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <section className="card p-4">
            <h2 className="mb-3 flex items-center gap-2 font-semibold">
              <BookOpen className="h-5 w-5 text-amber-400" /> WebOPAC
            </h2>
            {opac.isLoading ? (
              <Loader2 className="h-5 w-5 animate-spin text-indigo-400" />
            ) : opac.data?.status === 'ok' ? (
              <ul className="space-y-2">
                {opac.data.hits.length === 0 && <li className="text-sm text-gray-400">Keine Treffer.</li>}
                {opac.data.hits.map((h, i) => (
                  <li key={i}>
                    <a href={h.link} target="_blank" rel="noreferrer" className="flex gap-3 rounded-lg p-2 hover:bg-gray-700/50">
                      <div className="h-16 w-12 shrink-0 overflow-hidden rounded bg-gray-700">{h.cover && <img src={h.cover} alt="" className="h-full w-full object-cover" />}</div>
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">{h.title}</p>
                        <p className="text-xs text-gray-400">{[h.media === 'dvd' ? 'DVD' : h.media === 'bluray' ? 'Blu-ray' : '', h.author, h.description].filter(Boolean).join(' · ')}</p>
                      </div>
                      <span
                        className={clsx(
                          'h-fit rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase',
                          h.status === 'available' ? 'bg-green-600' : h.status === 'lent' ? 'bg-red-600' : 'bg-gray-600',
                        )}
                      >
                        {h.status === 'available' ? 'verfügbar' : h.status === 'lent' ? 'ausgeliehen' : 'teilweise'}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="rounded-lg bg-amber-900/20 p-4 ring-1 ring-amber-700/40">
                <p className="flex items-start gap-2 text-sm text-amber-100">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  {opac.data?.message ?? 'Live-Abfrage nicht möglich.'}
                </p>
              </div>
            )}
            {opac.data && (
              <a href={opac.data.searchUrl} target="_blank" rel="noreferrer" className="btn-secondary mt-4 w-full">
                „{submitted}“ im WebOPAC öffnen <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </section>

          <section className="card p-4">
            <h2 className="mb-3 font-semibold">Auf die Merkliste</h2>
            {tmdb.data && tmdb.data.length > 0 ? (
              <ul className="space-y-1">
                {tmdb.data.slice(0, 6).map((m) => (
                  <li key={m.id} className="flex items-center gap-3 rounded-lg p-2 hover:bg-gray-700/40">
                    <div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-gray-700">{m.poster && <img src={m.poster} alt="" className="h-full w-full object-cover" />}</div>
                    <p className="flex-1 text-sm">
                      {m.title} <span className="text-gray-400">{m.year ? `(${m.year})` : ''}</span>
                    </p>
                    <button
                      className="btn-ghost p-2"
                      onClick={() => add.mutate({ title: m.title, year: m.year ? String(m.year) : undefined, tmdbId: m.id, tmdbType: 'movie', poster: m.poster })}
                      title="Merken"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <button className="btn-secondary w-full" onClick={() => add.mutate({ title: submitted })}>
                <Plus className="h-4 w-4" /> „{submitted}“ merken
              </button>
            )}
          </section>
        </div>
      )}

      <section className="mt-10">
        <h2 className="mb-3 text-lg font-semibold">Merkliste</h2>
        {(list.data ?? []).length === 0 ? (
          <div className="card p-6 text-sm text-gray-400">Noch nichts gemerkt. Suche einen Film oder tippe auf einer Filmseite auf „Merken“.</div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {list.data!.map((w) => (
              <li key={w.id} className="card flex gap-3 p-3">
                <div className="h-24 w-16 shrink-0 overflow-hidden rounded-md bg-gray-700">{w.poster && <img src={w.poster} alt="" className="h-full w-full object-cover" />}</div>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {w.title} <span className="font-normal text-gray-400">{w.year ? `(${w.year})` : ''}</span>
                  </p>
                  <select className="input mt-2 w-auto py-1 text-xs" value={w.status} onChange={(e) => patch.mutate({ id: w.id, status: e.target.value })}>
                    {STATES.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                  {w.status === 'in Bibliothek' && (
                    <p className="mt-1 flex items-center gap-1 text-xs text-green-300">
                      <Disc3 className="h-3 w-3" /> per ARM importiert
                    </p>
                  )}
                </div>
                <button className="btn-ghost h-fit p-2 hover:text-red-400" onClick={() => del.mutate(w.id)} title="Entfernen">
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
