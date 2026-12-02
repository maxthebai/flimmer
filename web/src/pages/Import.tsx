import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Disc3, UploadCloud, RefreshCw, Check, Search, EyeOff, Loader2, AlertTriangle, FolderOpen, Film, Tv, CheckCircle2, Trash2 } from 'lucide-react';
import { api, formatBytes, timeAgo } from '../lib/api';
import type { ArmJob, ImportItem, TmdbMatch } from '../lib/types';
import StorageSelect from '../components/StorageSelect';

function ArmStatus() {
  const q = useQuery({
    queryKey: ['arm-status'],
    queryFn: () => api.get<{ configured: boolean; online: boolean; jobs: ArmJob[]; name?: string; error?: string }>('/api/arm/status'),
    refetchInterval: 4000,
    staleTime: 1000,
  });
  const d = q.data;
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b border-gray-700 px-4 py-3">
        <Disc3 className={clsx('h-5 w-5', d?.jobs.length ? 'animate-spin text-indigo-400 [animation-duration:3s]' : 'text-gray-400')} />
        <h2 className="flex-1 font-semibold">Automatic Ripping Machine{d?.name ? ` · ${d.name}` : ''}</h2>
        {d?.configured && (
          <span className={clsx('flex items-center gap-1.5 text-xs font-medium', d.online ? 'text-green-400' : 'text-red-400')}>
            <span className={clsx('h-2 w-2 rounded-full', d.online ? 'bg-green-400' : 'bg-red-400')} />
            {d.online ? 'Online' : 'Offline'}
          </span>
        )}
      </div>
      {!d?.configured ? (
        <p className="p-4 text-sm text-gray-400">
          Trage die ARM-Adresse in den <Link to="/einstellungen" className="text-indigo-300 underline">Einstellungen</Link> ein, um den Rip-Fortschritt live zu sehen.
        </p>
      ) : !d.online ? (
        <p className="p-4 text-sm text-red-300">ARM ist nicht erreichbar: {d.error}</p>
      ) : d.jobs.length === 0 ? (
        <p className="p-4 text-sm text-gray-400">Gerade läuft kein Rip. Lege eine Disc ein – ARM startet automatisch.</p>
      ) : (
        <ul className="divide-y divide-gray-700">
          {d.jobs.map((j) => (
            <li key={j.id} className="flex gap-4 p-4">
              <div className="h-24 w-16 shrink-0 overflow-hidden rounded-md bg-gray-700">
                {j.poster && <img src={j.poster} alt="" className="h-full w-full object-cover" />}
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-white">
                  {j.title} {j.year && <span className="font-normal text-gray-400">({j.year})</span>}
                </p>
                <p className="mt-0.5 text-xs text-gray-400">
                  {[j.discType?.toUpperCase(), j.videoType, j.device, j.titles ? `${j.titles} Titel` : ''].filter(Boolean).join(' · ')}
                </p>
                <p className="mt-2 text-sm text-indigo-200">{j.stage ?? j.status}</p>
                {j.progress !== undefined && (
                  <div className="mt-1.5 flex items-center gap-3">
                    <div className="h-2 flex-1 overflow-hidden rounded bg-gray-700">
                      <div className="h-full bg-gradient-to-r from-indigo-500 to-purple-500 transition-all" style={{ width: `${j.progress}%` }} />
                    </div>
                    <span className="w-24 text-right text-xs text-gray-300">
                      {j.progress} %{j.eta ? ` · ${j.eta}` : ''}
                    </span>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MatchPicker({ item }: { item: ImportItem }) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<TmdbMatch | null>(item.match ?? item.suggestions[0] ?? null);
  const [query, setQuery] = useState(item.guess_title);
  const [year, setYear] = useState(item.guess_year ?? '');
  const [type, setType] = useState<'movie' | 'tv'>(item.kind);
  const [season, setSeason] = useState(item.season ?? 1);
  const [epStart, setEpStart] = useState(item.episode_start ?? 1);
  const [suggestions, setSuggestions] = useState<TmdbMatch[]>(item.suggestions);
  const [storage, setStorage] = useState<string | undefined>();
  const inv = () => qc.invalidateQueries({ queryKey: ['imports'] });
  const search = useMutation({
    mutationFn: () => api.post<TmdbMatch[]>(`/api/imports/${item.id}/rematch`, { query, type, year: year ? Number(year) : undefined }),
    onSuccess: (r) => {
      setSuggestions(r);
      setSelected(r[0] ?? null);
    },
  });
  const doImport = useMutation({
    mutationFn: () =>
      api.post(`/api/imports/${item.id}/import`, {
        tmdbId: selected?.id,
        tmdbType: selected?.type ?? type,
        kind: type,
        title: selected ? undefined : query,
        year: selected ? undefined : year ? Number(year) : undefined,
        season: type === 'tv' ? season : undefined,
        episodeStart: type === 'tv' ? epStart : undefined,
        storage,
      }),
    onSuccess: inv,
  });
  const ignore = useMutation({ mutationFn: () => api.post(`/api/imports/${item.id}/ignore`), onSuccess: inv });
  const remove = useMutation({ mutationFn: () => api.del(`/api/imports/${item.id}`), onSuccess: inv });

  return (
    <div className="mt-3 space-y-3">
      <div className="flex flex-wrap gap-2">
        <div className="flex overflow-hidden rounded-md ring-1 ring-gray-600">
          {(['movie', 'tv'] as const).map((t) => (
            <button key={t} className={clsx('flex items-center gap-1 px-3 py-1.5 text-xs', type === t ? 'bg-indigo-600 text-white' : 'bg-gray-700 text-gray-300')} onClick={() => setType(t)}>
              {t === 'movie' ? <Film className="h-3.5 w-3.5" /> : <Tv className="h-3.5 w-3.5" />}
              {t === 'movie' ? 'Film' : 'Serie'}
            </button>
          ))}
        </div>
        <input className="input min-w-0 flex-1 py-1.5" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Titel" onKeyDown={(e) => e.key === 'Enter' && search.mutate()} />
        <input className="input w-20 py-1.5" value={year} onChange={(e) => setYear(e.target.value)} placeholder="Jahr" inputMode="numeric" />
        <button className="btn-secondary px-3 py-1.5" onClick={() => search.mutate()} disabled={search.isPending}>
          {search.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} Suchen
        </button>
      </div>
      {suggestions.length > 0 ? (
        <div className="scrollbar-none -mx-1 flex gap-3 overflow-x-auto px-1 pb-1">
          {suggestions.map((s) => (
            <button
              key={s.type + s.id}
              onClick={() => setSelected(selected?.id === s.id ? null : s)}
              className={clsx('relative w-24 shrink-0 overflow-hidden rounded-lg text-left ring-2 transition', selected?.id === s.id ? 'ring-indigo-500' : 'ring-transparent hover:ring-gray-500')}
            >
              <div className="relative bg-gray-700" style={{ aspectRatio: '2/3' }}>
                {s.poster && <img src={s.poster} alt="" className="h-full w-full object-cover" loading="lazy" />}
                {selected?.id === s.id && (
                  <span className="absolute right-1 top-1 rounded-full bg-indigo-600 p-0.5">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                )}
              </div>
              <p className="line-clamp-2 px-1 pt-1 text-[11px] font-semibold leading-tight">{s.title}</p>
              <p className="px-1 pb-1 text-[10px] text-gray-400">
                {s.year ?? '–'}
                {s.score !== undefined && ` · ${Math.round(s.score * 100)} %`}
              </p>
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-gray-400">Keine TMDB-Treffer{' '}(ohne TMDB-Key wird mit Titel und Jahr von oben importiert).</p>
      )}
      {type === 'tv' && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            Staffel <input type="number" min={0} className="input w-20 py-1" value={season} onChange={(e) => setSeason(Number(e.target.value))} />
          </label>
          <label className="flex items-center gap-2">
            erste Folge <input type="number" min={1} className="input w-20 py-1" value={epStart} onChange={(e) => setEpStart(Number(e.target.value))} />
          </label>
          <span className="text-xs text-gray-400">Dateien werden nach Namen sortiert durchnummeriert.</span>
        </div>
      )}
      <StorageSelect value={storage} onChange={setStorage} />
      <div className="flex flex-wrap gap-2">
        <button className="btn-primary" onClick={() => doImport.mutate()} disabled={doImport.isPending || (!selected && !query)}>
          {doImport.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          {selected ? `Als „${selected.title}“ importieren` : 'Ohne TMDB importieren'}
        </button>
        {item.source === 'arm' ? (
          <button className="btn-ghost" onClick={() => ignore.mutate()}>
            <EyeOff className="h-4 w-4" /> Ignorieren
          </button>
        ) : (
          <button className="btn-ghost hover:text-red-400" onClick={() => confirm('Hochgeladene Datei endgültig löschen?') && remove.mutate()}>
            <Trash2 className="h-4 w-4" /> Verwerfen
          </button>
        )}
      </div>
      {doImport.isError && <p className="text-sm text-red-300">{(doImport.error as Error).message}</p>}
    </div>
  );
}

function ImportCard({ item }: { item: ImportItem }) {
  const statusCls: Record<string, string> = {
    waiting: 'bg-gray-600',
    matching: 'bg-indigo-600',
    review: 'bg-amber-500',
    importing: 'bg-indigo-600',
    done: 'bg-green-600',
    error: 'bg-red-600',
  };
  const statusLabel: Record<string, string> = {
    waiting: 'Wartet auf fertige Datei',
    matching: 'Sucht passenden Titel',
    review: 'Zuordnung prüfen',
    importing: 'Wird importiert',
    done: 'Importiert',
    error: 'Fehler',
  };
  return (
    <li className="card p-4">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 rounded-md bg-gray-700 p-2">{item.source === 'arm' ? <Disc3 className="h-5 w-5 text-indigo-300" /> : <UploadCloud className="h-5 w-5 text-indigo-300" />}</div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-white">
              {item.guess_title} {item.guess_year && <span className="font-normal text-gray-400">({item.guess_year})</span>}
            </p>
            <span className={clsx('rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white', statusCls[item.status])}>{statusLabel[item.status]}</span>
          </div>
          <p className="mt-0.5 truncate text-xs text-gray-400" title={item.source_path}>
            <FolderOpen className="mr-1 inline h-3 w-3" />
            {item.source_path.split('/').slice(-2).join('/')} · {item.files.length} Datei{item.files.length === 1 ? '' : 'en'} · {formatBytes(item.size)} · {timeAgo(item.updated)}
          </p>
          {item.status === 'done' && item.target && <p className="mt-1 truncate text-xs text-green-300">→ {item.target.split('/').slice(-3).join('/')}</p>}
          {item.status === 'error' && <p className="mt-1 text-xs text-red-300">{item.error}</p>}
          {(item.status === 'review' || item.status === 'error') && <MatchPicker item={item} />}
        </div>
      </div>
    </li>
  );
}

function Upload() {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [uploads, setUploads] = useState<{ name: string; pct: number; error?: string; done?: boolean }[]>([]);
  const upload = (files: FileList | null) => {
    if (!files) return;
    for (const f of Array.from(files)) {
      const idx = uploads.length;
      setUploads((u) => [...u, { name: f.name, pct: 0 }]);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload');
      xhr.upload.onprogress = (e) => e.lengthComputable && setUploads((u) => u.map((x, i) => (i === idx ? { ...x, pct: (e.loaded / e.total) * 100 } : x)));
      xhr.onload = () => {
        setUploads((u) => u.map((x, i) => (i === idx ? { ...x, pct: 100, done: xhr.status < 300, error: xhr.status >= 300 ? xhr.responseText : undefined } : x)));
        qc.invalidateQueries({ queryKey: ['imports'] });
      };
      xhr.onerror = () => setUploads((u) => u.map((x, i) => (i === idx ? { ...x, error: 'Netzwerkfehler' } : x)));
      const fd = new FormData();
      fd.append('file', f);
      xhr.send(fd);
    }
  };
  return (
    <section>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          upload(e.dataTransfer.files);
        }}
        onClick={() => input.current?.click()}
        className={clsx(
          'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition',
          drag ? 'border-indigo-400 bg-indigo-900/20' : 'border-gray-600 hover:border-gray-500 hover:bg-gray-800/50',
        )}
      >
        <UploadCloud className="h-10 w-10 text-indigo-400" />
        <p className="mt-3 font-semibold">Video hochladen</p>
        <p className="mt-1 text-sm text-gray-400">MKV, MP4 & Co. hierher ziehen oder tippen. Flimmer erkennt den Film und legt ihn mit Poster in Jellyfin ab.</p>
        <input ref={input} type="file" accept="video/*,.mkv,.m2ts,.ts,.iso" multiple className="hidden" onChange={(e) => upload(e.target.files)} />
      </div>
      {uploads.length > 0 && (
        <ul className="mt-3 space-y-2">
          {uploads.map((u, i) => (
            <li key={i} className="card flex items-center gap-3 px-4 py-2 text-sm">
              {u.done ? <CheckCircle2 className="h-4 w-4 text-green-400" /> : u.error ? <AlertTriangle className="h-4 w-4 text-red-400" /> : <Loader2 className="h-4 w-4 animate-spin text-indigo-300" />}
              <span className="flex-1 truncate">{u.name}</span>
              {!u.done && !u.error && <span className="text-xs text-gray-400">{Math.round(u.pct)} %</span>}
              {u.error && <span className="truncate text-xs text-red-300">{u.error}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function ImportPage() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['imports'],
    queryFn: () => api.get<{ items: ImportItem[]; armDir: string }>('/api/imports'),
    refetchInterval: 5000,
  });
  const scan = useMutation({ mutationFn: () => api.post('/api/imports/scan'), onSuccess: () => qc.invalidateQueries({ queryKey: ['imports'] }) });
  const events = useQuery({ queryKey: ['arm-events'], queryFn: () => api.get<{ id: number; title: string; message: string; type: string; created: number }[]>('/api/arm/events'), refetchInterval: 10000 });
  const items = q.data?.items ?? [];
  const open = items.filter((i) => i.status !== 'done');
  const done = items.filter((i) => i.status === 'done').slice(0, 15);

  return (
    <div className="pt-2">
      <h1 className="mb-1 mt-2 text-2xl font-bold sm:text-3xl">ARM & Import</h1>
      <p className="mb-6 text-sm text-gray-400">Fertige Rips der Automatic Ripping Machine werden automatisch erkannt, mit TMDB abgeglichen und in Jellyfin abgelegt.</p>
      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <ArmStatus />
          <section>
            <div className="mb-3 flex items-center gap-3">
              <h2 className="flex-1 text-lg font-semibold">Import-Warteschlange</h2>
              {q.data?.armDir && (
                <button className="btn-secondary px-3 py-1.5 text-xs" onClick={() => scan.mutate()} disabled={scan.isPending}>
                  <RefreshCw className={clsx('h-4 w-4', scan.isPending && 'animate-spin')} /> ARM-Ordner prüfen
                </button>
              )}
            </div>
            {!q.data?.armDir && (
              <p className="mb-3 rounded-lg bg-amber-900/30 p-3 text-xs text-amber-200 ring-1 ring-amber-700/40">
                Kein ARM-Ordner eingebunden. Setze <code>ARM_COMPLETED_DIR</code> im Docker-Compose auf ARMs <code>COMPLETED_PATH</code>, damit Rips automatisch importiert werden.
              </p>
            )}
            {open.length === 0 ? (
              <div className="card p-6 text-center text-sm text-gray-400">Nichts zu tun – alle Rips sind einsortiert.</div>
            ) : (
              <ul className="space-y-3">
                {open.map((i) => (
                  <ImportCard key={i.id} item={i} />
                ))}
              </ul>
            )}
          </section>
          {done.length > 0 && (
            <section>
              <h2 className="mb-3 text-lg font-semibold">Zuletzt importiert</h2>
              <ul className="space-y-2">
                {done.map((i) => (
                  <ImportCard key={i.id} item={i} />
                ))}
              </ul>
            </section>
          )}
        </div>
        <div className="space-y-6">
          <Upload />
          <section className="card">
            <h2 className="border-b border-gray-700 px-4 py-3 font-semibold">Ereignisse</h2>
            <ul className="max-h-96 divide-y divide-gray-700 overflow-y-auto text-sm">
              {(events.data ?? []).map((e) => (
                <li key={e.id} className="px-4 py-2">
                  <p className={clsx('font-medium', e.type === 'success' ? 'text-green-300' : e.type === 'warning' ? 'text-amber-300' : 'text-gray-200')}>{e.title}</p>
                  <p className="text-xs text-gray-400">
                    {e.message} · {timeAgo(e.created)}
                  </p>
                </li>
              ))}
              {(events.data ?? []).length === 0 && <li className="px-4 py-3 text-gray-400">Noch keine Ereignisse.</li>}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
