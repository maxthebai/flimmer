import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCircle2, Clock, Loader2, RotateCcw, Trash2, XCircle, Ban, Film, Tv, BellRing, RefreshCw } from 'lucide-react';
import { api, formatBytes, timeAgo } from '../lib/api';
import type { DownloadItem } from '../lib/types';
import Spinner from '../components/Spinner';

const STATUS = {
  queued: { label: 'Wartet', icon: Clock, cls: 'text-gray-300' },
  downloading: { label: 'Lädt', icon: Loader2, cls: 'text-indigo-300' },
  done: { label: 'Fertig', icon: CheckCircle2, cls: 'text-green-400' },
  error: { label: 'Fehler', icon: XCircle, cls: 'text-red-400' },
  canceled: { label: 'Abgebrochen', icon: Ban, cls: 'text-gray-500' },
} as const;

interface Sub {
  id: number;
  title_key: string;
  title: string;
  channel: string;
  poster: string | null;
  last_check: number | null;
  found_count: number;
}

function Subscriptions() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['subscriptions'], queryFn: () => api.get<Sub[]>('/api/subscriptions') });
  const check = useMutation({
    mutationFn: () => api.post<{ added: number }>('/api/subscriptions/check'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['subscriptions'] });
      qc.invalidateQueries({ queryKey: ['downloads'] });
    },
  });
  const del = useMutation({ mutationFn: (key: string) => api.del(`/api/subscriptions/${key}`), onSuccess: () => qc.invalidateQueries({ queryKey: ['subscriptions'] }) });
  const subs = q.data ?? [];
  return (
    <section className="mb-8">
      <div className="mb-2 flex items-center gap-3">
        <h2 className="flex-1 text-sm font-semibold uppercase tracking-wider text-gray-400">Abos ({subs.length})</h2>
        {subs.length > 0 && (
          <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => check.mutate()} disabled={check.isPending}>
            <RefreshCw className={clsx('h-4 w-4', check.isPending && 'animate-spin')} />
            {check.isSuccess ? `${check.data.added} neue Folgen` : 'Jetzt prüfen'}
          </button>
        )}
      </div>
      {subs.length === 0 ? (
        <p className="card p-4 text-sm text-gray-400">
          Öffne eine Serie und tippe auf <BellRing className="inline h-4 w-4" /> „Abonnieren“ – neue Folgen werden dann automatisch heruntergeladen.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {subs.map((s) => (
            <li key={s.id} className="card flex items-center gap-3 p-3">
              <div className="h-14 w-24 shrink-0 overflow-hidden rounded-md bg-gray-700">{s.poster && <img src={s.poster} alt="" className="h-full w-full object-cover" />}</div>
              <div className="min-w-0 flex-1">
                <Link to={`/titel/${s.title_key}`} className="line-clamp-1 font-medium hover:underline">
                  {s.title}
                </Link>
                <p className="text-xs text-gray-400">
                  {s.channel} · {s.found_count} Folgen geladen{s.last_check ? ` · geprüft ${timeAgo(s.last_check)}` : ''}
                </p>
              </div>
              <button className="btn-ghost p-2 hover:text-red-400" title="Abo beenden" onClick={() => del.mutate(s.title_key)}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Downloads() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['downloads'], queryFn: () => api.get<DownloadItem[]>('/api/downloads'), refetchInterval: 2000, staleTime: 1000 });
  const act = useMutation({
    mutationFn: ({ id, action }: { id: number; action: 'cancel' | 'retry' | 'remove' | 'delete' }) =>
      action === 'remove'
        ? api.del(`/api/downloads/${id}`)
        : action === 'delete'
          ? api.del(`/api/downloads/${id}?deleteFile=1`)
          : api.post(`/api/downloads/${id}/${action}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['downloads'] }),
  });

  if (q.isLoading) return <Spinner full />;
  const items = q.data ?? [];
  const active = items.filter((d) => d.status === 'queued' || d.status === 'downloading');
  const rest = items.filter((d) => !(d.status === 'queued' || d.status === 'downloading'));

  const Row = ({ d }: { d: DownloadItem }) => {
    const s = STATUS[d.status];
    const pct = d.total ? Math.min(100, (d.bytes / d.total) * 100) : 0;
    const Icon = s.icon;
    return (
      <li className="flex items-center gap-4 bg-gray-800/60 p-3 sm:p-4">
        <div className="relative hidden h-16 w-28 shrink-0 overflow-hidden rounded-md bg-gray-700 sm:block">
          {(d.meta.backdrop || d.meta.poster) && <img src={d.meta.backdrop ?? d.meta.poster} alt="" className="h-full w-full object-cover" />}
          <span className="absolute left-1 top-1 rounded bg-black/60 p-0.5">{d.kind === 'movie' ? <Film className="h-3 w-3" /> : <Tv className="h-3 w-3" />}</span>
        </div>
        <div className="min-w-0 flex-1">
          <Link to={`/titel/${d.title_key}`} className="line-clamp-1 font-medium text-white hover:underline">
            {d.label}
          </Link>
          <p className={clsx('mt-0.5 flex items-center gap-1.5 text-xs', s.cls)}>
            <Icon className={clsx('h-3.5 w-3.5', d.status === 'downloading' && 'animate-spin')} />
            {s.label}
            <span className="text-gray-500">·</span>
            <span className="text-gray-400">{d.quality.toUpperCase()}</span>
            <span className="text-gray-500">·</span>
            <span className="text-gray-400">{d.status === 'done' ? formatBytes(d.total) : d.total ? `${formatBytes(d.bytes)} / ${formatBytes(d.total)}` : formatBytes(d.bytes)}</span>
            <span className="hidden text-gray-500 sm:inline">· {timeAgo(d.created)}</span>
          </p>
          {d.status === 'downloading' && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded bg-gray-700">
              <div className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all" style={{ width: `${pct}%` }} />
            </div>
          )}
          {d.error && <p className="mt-1 line-clamp-2 text-xs text-red-300">{d.error}</p>}
        </div>
        <div className="flex shrink-0 gap-1">
          {(d.status === 'queued' || d.status === 'downloading') && (
            <button className="btn-ghost p-2" title="Abbrechen" onClick={() => act.mutate({ id: d.id, action: 'cancel' })}>
              <XCircle className="h-5 w-5" />
            </button>
          )}
          {(d.status === 'error' || d.status === 'canceled') && (
            <button className="btn-ghost p-2" title="Erneut versuchen" onClick={() => act.mutate({ id: d.id, action: 'retry' })}>
              <RotateCcw className="h-5 w-5" />
            </button>
          )}
          {d.status !== 'queued' && d.status !== 'downloading' && (
            <button
              className="btn-ghost p-2 hover:text-red-400"
              title={d.status === 'done' ? 'Aus Liste entfernen (Datei löschen?)' : 'Entfernen'}
              onClick={() => {
                if (d.status === 'done') {
                  const del = confirm('Auch die Datei aus der Bibliothek löschen?\n\nOK = Datei löschen (endgültig)\nAbbrechen = nur aus der Liste entfernen');
                  act.mutate({ id: d.id, action: del ? 'delete' : 'remove' });
                } else act.mutate({ id: d.id, action: 'remove' });
              }}
            >
              <Trash2 className="h-5 w-5" />
            </button>
          )}
        </div>
      </li>
    );
  };

  return (
    <div className="pt-2">
      <h1 className="mb-1 mt-2 text-2xl font-bold sm:text-3xl">Downloads</h1>
      <p className="mb-6 text-sm text-gray-400">Heruntergeladene Sendungen landen mit Poster und Metadaten in Jellyfin – auch nach der Depublizierung.</p>
      <Subscriptions />
      {items.length === 0 && <div className="card p-8 text-center text-gray-400">Noch keine Downloads. Öffne einen Film oder eine Serie und tippe auf „Herunterladen“.</div>}
      {active.length > 0 && (
        <>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-gray-400">Aktiv ({active.length})</h2>
          <ul className="mb-8 divide-y divide-gray-800 overflow-hidden rounded-xl ring-1 ring-gray-700">
            {active.map((d) => (
              <Row key={d.id} d={d} />
            ))}
          </ul>
        </>
      )}
      {rest.length > 0 && (
        <>
          <h2 className="mb-2 text-sm font-semibold uppercase tracking-wider text-gray-400">Verlauf</h2>
          <ul className="divide-y divide-gray-800 overflow-hidden rounded-xl ring-1 ring-gray-700">
            {rest.map((d) => (
              <Row key={d.id} d={d} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
