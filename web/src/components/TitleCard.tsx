import { useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Check, Play } from 'lucide-react';
import type { Title } from '../lib/types';

const GRADIENTS = [
  'from-indigo-700 via-purple-800 to-gray-900',
  'from-sky-700 via-indigo-800 to-gray-900',
  'from-rose-700 via-purple-800 to-gray-900',
  'from-emerald-700 via-teal-800 to-gray-900',
  'from-amber-600 via-orange-800 to-gray-900',
  'from-fuchsia-700 via-pink-800 to-gray-900',
];

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function kindBadge(t: Pick<Title, 'kind' | 'libraryType'>) {
  if (t.kind === 'series' || t.libraryType === 'Series') return { label: 'Serie', cls: 'bg-purple-600/90' };
  return { label: 'Film', cls: 'bg-blue-500/90' };
}

/** Poster with graceful fallbacks: poster → landscape thumbnail → generated gradient. */
export function PosterImage({ t, className }: { t: Pick<Title, 'title' | 'poster' | 'backdrop' | 'channel'>; className?: string }) {
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const src = t.poster && !failed.poster ? t.poster : undefined;
  const thumb = !src && t.backdrop && !failed.backdrop ? t.backdrop : undefined;
  return (
    <div className={clsx('absolute inset-0', className)}>
      {src ? (
        <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setFailed((f) => ({ ...f, poster: true }))} />
      ) : thumb ? (
        <>
          <img src={thumb} alt="" loading="lazy" className="h-full w-full object-cover" onError={() => setFailed((f) => ({ ...f, backdrop: true }))} />
          <div className="absolute inset-0 bg-gradient-to-t from-gray-900 via-gray-900/40 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-3">
            <p className="line-clamp-3 text-sm font-bold leading-tight text-white drop-shadow">{t.title}</p>
            {t.channel && <p className="mt-1 text-[11px] font-medium uppercase tracking-wide text-gray-300">{t.channel}</p>}
          </div>
        </>
      ) : (
        <div className={clsx('flex h-full w-full flex-col justify-end bg-gradient-to-br p-3', GRADIENTS[hash(t.title) % GRADIENTS.length])}>
          <p className="line-clamp-4 text-base font-extrabold leading-tight text-white">{t.title}</p>
          {t.channel && <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider text-white/70">{t.channel}</p>}
        </div>
      )}
    </div>
  );
}

export default function TitleCard({ t, progress }: { t: Title & { progress?: { position: number; duration: number } }; progress?: number }) {
  const badge = kindBadge(t);
  const pct = progress ?? (t.progress ? (t.progress.position / t.progress.duration) * 100 : undefined);
  return (
    <Link
      to={`/titel/${t.key}`}
      className="tv-card group relative block w-full transform-gpu cursor-pointer overflow-hidden rounded-xl bg-gray-800 bg-cover shadow ring-1 ring-gray-700 transition duration-300 hover:scale-105 hover:shadow-lg hover:ring-gray-500 focus:scale-105"
      style={{ paddingBottom: '150%' }}
    >
      <PosterImage t={t} />
      <div className="absolute left-0 right-0 top-0 flex items-center justify-between p-2">
        <span className={clsx('pointer-events-none rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white shadow', badge.cls)}>
          {badge.label}
        </span>
        {t.inLibrary && (
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-green-500 text-white shadow ring-1 ring-green-300" title="In deiner Bibliothek">
            <Check className="h-3.5 w-3.5" strokeWidth={3} />
          </span>
        )}
      </div>
      {/* hover overlay like Jellyseerr */}
      <div className="absolute inset-0 flex flex-col justify-end bg-gradient-to-t from-gray-900 via-gray-900/80 to-gray-900/30 p-3 opacity-0 transition duration-300 group-hover:opacity-100 group-focus:opacity-100">
        {t.year && <p className="text-xs font-medium text-gray-300">{t.year}</p>}
        <p className="line-clamp-3 text-base font-bold leading-tight text-white">{t.title}</p>
        {t.overview && <p className="mt-1 line-clamp-4 text-xs leading-snug text-gray-300">{t.overview}</p>}
        <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-indigo-200">
          <Play className="h-3.5 w-3.5 fill-current" />
          {t.kind === 'series' || t.libraryType === 'Series' ? `${t.episodes ?? ''} Folgen`.trim() : 'Ansehen'}
        </div>
      </div>
      {pct !== undefined && pct > 0 && (
        <div className="absolute inset-x-0 bottom-0 h-1 bg-gray-900/70">
          <div className="h-full bg-indigo-500" style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
      )}
    </Link>
  );
}

export function CardSkeleton() {
  return <div className="w-full animate-pulse rounded-xl bg-gray-800 ring-1 ring-gray-700" style={{ paddingBottom: '150%' }} />;
}
