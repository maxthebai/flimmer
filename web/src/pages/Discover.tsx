import { Link, useNavigate } from 'react-router-dom';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Sparkles, Dices, Loader2 } from 'lucide-react';
import { api } from '../lib/api';
import Slider from '../components/Slider';
import type { Title } from '../lib/types';

interface DiscoverData {
  rows: { id: string; title: string }[];
  continue: (Title & { progress: { position: number; duration: number } })[];
  library: Title[];
  tmdb: boolean;
  jellyfin: boolean;
}

function MediathekRow({ id, title }: { id: string; title: string }) {
  const q = useQuery({ queryKey: ['row', id], queryFn: () => api.get<{ items: Title[] }>(`/api/rows/${id}`) });
  if (q.isError) return null;
  return <Slider title={title} link={`/reihe/${id}`} items={q.data?.items} loading={q.isLoading} />;
}

function RandomButton() {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn-secondary"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const t = await api.get<Title | null>('/api/random');
          if (t) nav(`/titel/${t.key}`);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Dices className="h-4 w-4" />} Überrasch mich
    </button>
  );
}

export default function Discover() {
  const d = useQuery({ queryKey: ['discover'], queryFn: () => api.get<DiscoverData>('/api/discover'), staleTime: 30_000 });
  return (
    <div className="pt-2">
      <div className="mt-2 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold sm:text-3xl">Entdecken</h1>
        <RandomButton />
      </div>
      {d.data && (!d.data.tmdb || !d.data.jellyfin) && (
        <div className="mt-2 flex flex-col gap-3 rounded-xl bg-gradient-to-r from-indigo-900/70 to-purple-900/60 p-4 ring-1 ring-indigo-700/50 sm:flex-row sm:items-center">
          <Sparkles className="h-6 w-6 shrink-0 text-indigo-300" />
          <div className="flex-1 text-sm text-indigo-100">
            {!d.data.tmdb && <p>Mit einem kostenlosen TMDB-API-Key bekommst du echte Poster, Bewertungen und Besetzung.</p>}
            {!d.data.jellyfin && <p>Verbinde Jellyfin, damit Downloads und ARM-Rips in deiner Bibliothek landen.</p>}
          </div>
          <Link to="/einstellungen" className="btn-primary shrink-0">
            Einrichten
          </Link>
        </div>
      )}
      {d.data?.continue && d.data.continue.length > 0 && <Slider title="Weiterschauen" items={d.data.continue} />}
      {d.data?.library && d.data.library.length > 0 && <Slider title="Neu in deiner Bibliothek" link="/bibliothek" items={d.data.library} />}
      {(d.data?.rows ?? []).map((r) => (
        <MediathekRow key={r.id} id={r.id} title={r.title} />
      ))}
      {d.isLoading && <Slider title="Wird geladen …" loading />}
    </div>
  );
}
