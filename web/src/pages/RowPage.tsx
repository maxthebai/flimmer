import { useParams } from 'react-router-dom';
import { useInfiniteQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Grid } from '../components/Slider';
import { useInfiniteSentinel } from './Browse';
import type { Title } from '../lib/types';

export default function RowPage() {
  const { id = '' } = useParams();
  const q = useInfiniteQuery({
    queryKey: ['rowpage', id],
    queryFn: ({ pageParam }) => api.get<{ title: string; items: Title[] }>(`/api/rows/${id}?page=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last, all) => (last.items.length >= 12 && all.length < 10 ? all.length : undefined),
  });
  const seen = new Set<string>();
  const items = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((t) => (seen.has(t.key) ? false : (seen.add(t.key), true)));
  const sentinel = useInfiniteSentinel(() => {
    if (q.hasNextPage && !q.isFetchingNextPage) void q.fetchNextPage();
  }, Boolean(q.hasNextPage));
  return (
    <div className="pt-2">
      <h1 className="mb-6 mt-2 text-2xl font-bold sm:text-3xl">{q.data?.pages[0]?.title ?? ' '}</h1>
      <Grid items={items} loading={q.isLoading || q.isFetchingNextPage} />
      <div ref={sentinel} className="h-10" />
    </div>
  );
}
