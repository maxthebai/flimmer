import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Grid } from '../components/Slider';
import type { Title } from '../lib/types';

export function useInfiniteSentinel(fetchNext: () => void, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const io = new IntersectionObserver((e) => e[0].isIntersecting && fetchNext(), { rootMargin: '600px' });
    io.observe(el);
    return () => io.disconnect();
  }, [fetchNext, enabled]);
  return ref;
}

export default function Browse({ kind }: { kind: 'movies' | 'series' }) {
  const [sort, setSort] = useState<'popular' | 'new'>('popular');
  const q = useInfiniteQuery({
    queryKey: ['browse', kind, sort],
    queryFn: ({ pageParam }) => api.get<{ items: Title[]; hasMore: boolean }>(`/api/browse/${kind}?page=${pageParam}&sort=${sort}`),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.hasMore ? all.length : undefined),
  });
  const seen = new Set<string>();
  const items = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((t) => (seen.has(t.key) ? false : (seen.add(t.key), true)));
  const sentinel = useInfiniteSentinel(() => {
    if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
  }, Boolean(q.hasNextPage));
  return (
    <div className="pt-2">
      <h1 className="mb-1 mt-2 text-2xl font-bold sm:text-3xl">{kind === 'movies' ? 'Filme' : 'Serien'}</h1>
      <p className="mb-6 text-sm text-gray-400">
        {kind === 'movies' ? 'Spielfilme aus den Mediatheken von ARD, ZDF, arte & Co.' : 'Serien mit Staffeln und Folgen aus den öffentlich-rechtlichen Mediatheken.'}
      </p>
      <div className="mb-5 flex overflow-hidden rounded-md ring-1 ring-gray-700 w-fit">
        {(
          [
            ['popular', 'Beliebt'],
            ['new', 'Neu in der Mediathek'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setSort(id)}
            className={clsx('px-4 py-1.5 text-sm font-medium transition', sort === id ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-300 hover:bg-gray-700')}
          >
            {label}
          </button>
        ))}
      </div>
      {sort === 'popular' && !q.isLoading && items.length === 0 && (
        <p className="card mb-6 p-4 text-sm text-gray-400">
          Für die Beliebtheits-Sortierung braucht Flimmer einen TMDB-Key (Einstellungen → TMDB). Beim ersten Mal dauert das Zusammenstellen etwa eine Minute.
        </p>
      )}
      <Grid items={items} loading={q.isLoading || q.isFetchingNextPage} />
      <div ref={sentinel} className="h-10" />
    </div>
  );
}
