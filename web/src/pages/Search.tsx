import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BookOpen, ExternalLink } from 'lucide-react';
import { api } from '../lib/api';
import { Grid } from '../components/Slider';
import type { Title } from '../lib/types';

export default function Search() {
  const [params] = useSearchParams();
  const q = params.get('q') ?? '';
  const r = useQuery({
    queryKey: ['search', q],
    queryFn: () => api.get<{ mediathek: Title[]; library: Title[]; opacUrl: string }>(`/api/search?q=${encodeURIComponent(q)}`),
    enabled: q.length >= 2,
  });
  return (
    <div className="pt-2">
      <h1 className="mb-6 mt-2 text-2xl font-bold sm:text-3xl">Suchergebnisse für „{q}“</h1>
      {r.data && r.data.library.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 text-lg font-semibold text-gray-200">In deiner Bibliothek</h2>
          <Grid items={r.data.library} />
        </section>
      )}
      <section>
        <h2 className="mb-3 text-lg font-semibold text-gray-200">Mediatheken</h2>
        <Grid items={r.data?.mediathek} loading={r.isLoading} />
        {r.data && r.data.mediathek.length === 0 && <p className="text-sm text-gray-400">Keine Sendungen gefunden.</p>}
      </section>
      {r.data && (
        <a href={r.data.opacUrl} target="_blank" rel="noreferrer" className="card mt-10 flex items-center gap-4 p-4 transition hover:ring-gray-500">
          <BookOpen className="h-8 w-8 text-amber-400" />
          <div className="flex-1">
            <p className="font-semibold">„{q}“ in der Stadtbücherei Langenau suchen</p>
            <p className="text-sm text-gray-400">Öffnet den WebOPAC in deinem Browser – dort siehst du DVDs und Verfügbarkeit.</p>
          </div>
          <ExternalLink className="h-5 w-5 text-gray-400" />
        </a>
      )}
    </div>
  );
}
