import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import clsx from 'clsx';
import { RefreshCw, Server } from 'lucide-react';
import { api } from '../lib/api';
import { Grid } from '../components/Slider';
import { useInfiniteSentinel } from './Browse';
import type { Title } from '../lib/types';

const TABS = [
  { id: 'all', label: 'Alle' },
  { id: 'movies', label: 'Filme' },
  { id: 'series', label: 'Serien' },
];

export default function LibraryPage() {
  const [tab, setTab] = useState('all');
  const [sort, setSort] = useState('DateCreated,SortName');
  const [search, setSearch] = useState('');
  const q = useInfiniteQuery({
    queryKey: ['library', tab, sort, search],
    queryFn: ({ pageParam }) =>
      api.get<{ items: Title[]; total: number; configured: boolean }>(
        `/api/library?type=${tab}&sort=${sort}&start=${pageParam}${search ? `&search=${encodeURIComponent(search)}` : ''}`,
      ),
    initialPageParam: 0,
    getNextPageParam: (last, all) => {
      const n = all.reduce((a, p) => a + p.items.length, 0);
      return n < last.total ? n : undefined;
    },
    staleTime: 15_000,
  });
  const refresh = useMutation({ mutationFn: () => api.post('/api/library/refresh') });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const configured = q.data?.pages[0]?.configured ?? true;
  const total = q.data?.pages[0]?.total ?? 0;
  const sentinel = useInfiniteSentinel(() => {
    if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
  }, Boolean(q.hasNextPage));

  return (
    <div className="pt-2">
      <div className="mb-6 mt-2 flex flex-wrap items-end gap-4">
        <div className="flex-1">
          <h1 className="text-2xl font-bold sm:text-3xl">Bibliothek</h1>
          <p className="text-sm text-gray-400">{configured ? `${total} Titel in Jellyfin – Downloads, ARM-Rips und Uploads.` : 'Jellyfin ist noch nicht verbunden.'}</p>
        </div>
        {configured && (
          <button className="btn-secondary" onClick={() => refresh.mutate()} disabled={refresh.isPending}>
            <RefreshCw className={clsx('h-4 w-4', refresh.isPending && 'animate-spin')} /> Bibliothek scannen
          </button>
        )}
      </div>
      {!configured ? (
        <div className="card mx-auto mt-10 max-w-lg p-8 text-center">
          <Server className="mx-auto h-10 w-10 text-indigo-400" />
          <p className="mt-4 text-gray-200">Verbinde deinen Jellyfin-Server, damit gespeicherte Filme und Serien hier erscheinen.</p>
          <Link to="/einstellungen" className="btn-primary mt-6">
            Jellyfin verbinden
          </Link>
        </div>
      ) : (
        <>
          <div className="mb-5 flex flex-wrap items-center gap-2">
            <div className="flex overflow-hidden rounded-md ring-1 ring-gray-700">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={clsx('px-4 py-1.5 text-sm font-medium transition', tab === t.id ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-300 hover:bg-gray-700')}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <select className="input w-auto py-1.5" value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="DateCreated,SortName">Zuletzt hinzugefügt</option>
              <option value="SortName">Titel A–Z</option>
              <option value="ProductionYear,SortName">Erscheinungsjahr</option>
              <option value="CommunityRating,SortName">Bewertung</option>
            </select>
            <input className="input w-full py-1.5 sm:ml-auto sm:w-64" placeholder="In Bibliothek filtern" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Grid items={items} loading={q.isLoading || q.isFetchingNextPage} />
          {!q.isLoading && items.length === 0 && <p className="mt-6 text-sm text-gray-400">Noch nichts hier. Lade etwas aus der Mediathek herunter oder importiere einen ARM-Rip.</p>}
          <div ref={sentinel} className="h-10" />
        </>
      )}
    </div>
  );
}
