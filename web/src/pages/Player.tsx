import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Hls from 'hls.js';
import clsx from 'clsx';
import { ArrowLeft, AlertTriangle, HardDrive, Radio } from 'lucide-react';
import { api } from '../lib/api';
import type { Detail, PlayInfo } from '../lib/types';
import Spinner from '../components/Spinner';

export default function Player() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const src = params.get('src') ?? '';
  const titleKey = params.get('key') ?? '';
  const [kind, id] = [src.slice(0, src.indexOf(':')), src.slice(src.indexOf(':') + 1)];
  const [quality, setQuality] = useState<'hd' | 'sd' | 'low'>(() => (localStorageGet('flimmer.quality') as any) ?? 'hd');
  const [mode, setMode] = useState<'stream' | 'local'>('stream');
  const [error, setError] = useState<string | null>(null);
  const [uiVisible, setUiVisible] = useState(true);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const lastSaved = useRef(0);

  const info = useQuery({
    queryKey: ['play', src],
    queryFn: () => api.get<PlayInfo>(`/api/play/${kind === 'jf' ? 'jf' : kind === 'live' ? 'live' : 'mvw'}/${encodeURIComponent(id)}`),
    staleTime: 0,
    gcTime: 0,
  });
  const localInfo = useQuery({
    queryKey: ['play', 'jf:' + info.data?.localJfId],
    queryFn: () => api.get<PlayInfo>(`/api/play/jf/${info.data!.localJfId}`),
    enabled: Boolean(info.data?.localJfId) && mode === 'local',
    staleTime: 0,
    gcTime: 0,
  });

  const active: PlayInfo | undefined = mode === 'local' ? localInfo.data : info.data;
  const url = active ? (mode === 'stream' && active.qualities ? active.qualities[quality] || active.url : active.url) : undefined;
  const isHls = active ? active.type === 'hls' || /\.m3u8(\?|$)/i.test(url ?? '') : false;

  const save = useCallback(
    (stopped = false) => {
      const v = videoRef.current;
      if (!v || !active || !active.progressKey || !v.duration || !isFinite(v.duration)) return;
      const detail = qc.getQueryData<Detail>(['title', titleKey]);
      const body = {
        key: active.progressKey,
        position: v.currentTime,
        duration: v.duration,
        jfId: active.jfId,
        stopped,
        meta: {
          key: titleKey || active.progressKey,
          kind: detail?.kind ?? 'movie',
          libraryType: detail?.libraryType,
          source: detail?.source ?? 'mediathek',
          title: detail?.tmdb?.title ?? detail?.title ?? active.title,
          poster: detail?.tmdb?.poster ?? detail?.poster,
          backdrop: detail?.tmdb?.backdrop ?? detail?.backdrop ?? active.backdrop,
          channel: detail?.channel,
          play: src,
        },
      };
      if (stopped && navigator.sendBeacon) {
        navigator.sendBeacon('/api/progress', new Blob([JSON.stringify(body)], { type: 'application/json' }));
      } else {
        void api.post('/api/progress', body).catch(() => {});
      }
      lastSaved.current = Date.now();
    },
    [active, qc, src, titleKey],
  );

  // attach source
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !url || !active) return;
    setError(null);
    const resumeAt = v.currentTime > 1 ? v.currentTime : active.startAt;
    hlsRef.current?.destroy();
    hlsRef.current = null;
    const onMeta = () => {
      if (resumeAt > 5 && (!v.duration || resumeAt < v.duration - 10)) v.currentTime = resumeAt;
      void v.play().catch(() => {});
    };
    v.addEventListener('loadedmetadata', onMeta, { once: true });
    if (isHls && !v.canPlayType('application/vnd.apple.mpegurl') && Hls.isSupported()) {
      const hls = new Hls({ maxBufferLength: 60, enableWorker: true });
      hlsRef.current = hls;
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (data.fatal) {
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) hls.startLoad();
          else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError();
          else setError('Wiedergabefehler: ' + data.details);
        }
      });
      hls.loadSource(url);
      hls.attachMedia(v);
    } else {
      v.src = url;
    }
    return () => {
      v.removeEventListener('loadedmetadata', onMeta);
    };
  }, [url, isHls, active]);

  useEffect(() => () => hlsRef.current?.destroy(), []);

  // save progress periodically & on leave
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => {
      if (Date.now() - lastSaved.current > 10_000) save();
    };
    const onPause = () => save();
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('pause', onPause);
    v.addEventListener('ended', onPause);
    const onUnload = () => save(true);
    window.addEventListener('pagehide', onUnload);
    return () => {
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('pause', onPause);
      v.removeEventListener('ended', onPause);
      window.removeEventListener('pagehide', onUnload);
      save(true);
      qc.invalidateQueries({ queryKey: ['discover'] });
      qc.invalidateQueries({ queryKey: ['title', titleKey] });
    };
  }, [save, qc, titleKey]);

  // auto-hide UI
  useEffect(() => {
    let t: number;
    const show = () => {
      setUiVisible(true);
      window.clearTimeout(t);
      t = window.setTimeout(() => setUiVisible(false), 3000);
    };
    show();
    window.addEventListener('mousemove', show);
    window.addEventListener('touchstart', show);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('mousemove', show);
      window.removeEventListener('touchstart', show);
    };
  }, []);

  const onVideoError = () => {
    if (mode === 'stream' && info.data?.localJfId) {
      setMode('local');
      return;
    }
    setError(
      mode === 'stream'
        ? 'Das Video konnte nicht geladen werden. Eventuell ist die Sendung depubliziert oder nur in Deutschland abrufbar.'
        : 'Jellyfin konnte das Video nicht liefern.',
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black">
      <video
        ref={videoRef}
        className="h-full w-full bg-black"
        controls
        playsInline
        autoPlay
        onError={onVideoError}
        poster={active?.backdrop}
      >
        {active?.subtitles.map((s, i) => <track key={s.url} kind="subtitles" src={s.url} srcLang={s.lang} label={s.label} default={i === 0 && false} />)}
      </video>

      <div
        className={clsx(
          'pointer-events-none absolute inset-x-0 top-0 flex items-start gap-3 bg-gradient-to-b from-black/80 to-transparent p-4 transition-opacity duration-300',
          uiVisible ? 'opacity-100' : 'opacity-0',
        )}
        style={{ paddingTop: 'max(1rem, env(safe-area-inset-top))' }}
      >
        <button className="btn-ghost pointer-events-auto p-2 text-white" onClick={() => (window.history.length > 1 ? nav(-1) : nav('/'))} aria-label="Zurück">
          <ArrowLeft className="h-6 w-6" />
        </button>
        <div className="min-w-0 flex-1 pt-1.5">
          <p className="truncate text-lg font-semibold text-white">{active?.title ?? info.data?.title ?? ''}</p>
          {mode === 'local' && <p className="text-xs text-gray-300">Aus deiner Jellyfin-Bibliothek</p>}
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          {info.data?.localJfId && (
            <div className="flex overflow-hidden rounded-md ring-1 ring-gray-600">
              <button className={clsx('flex items-center gap-1 px-2.5 py-1.5 text-xs', mode === 'stream' ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-300')} onClick={() => setMode('stream')}>
                <Radio className="h-3.5 w-3.5" /> Mediathek
              </button>
              <button className={clsx('flex items-center gap-1 px-2.5 py-1.5 text-xs', mode === 'local' ? 'bg-indigo-600 text-white' : 'bg-gray-800 text-gray-300')} onClick={() => setMode('local')}>
                <HardDrive className="h-3.5 w-3.5" /> Lokal
              </button>
            </div>
          )}
          {mode === 'stream' && info.data?.qualities && (
            <select
              className="rounded-md border border-gray-600 bg-gray-800 px-2 py-1.5 text-xs text-white"
              value={quality}
              onChange={(e) => {
                const q = e.target.value as typeof quality;
                setQuality(q);
                localStorageSet('flimmer.quality', q);
              }}
            >
              <option value="hd">HD</option>
              <option value="sd">SD</option>
              <option value="low">Niedrig</option>
            </select>
          )}
        </div>
      </div>

      {(info.isLoading || localInfo.isLoading) && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Spinner />
        </div>
      )}
      {(error || info.isError) && (
        <div className="absolute inset-0 flex items-center justify-center p-6">
          <div className="card max-w-md p-6 text-center">
            <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
            <p className="mt-3 text-gray-200">{error ?? (info.error as Error).message}</p>
            <button className="btn-primary mt-5" onClick={() => nav(-1)}>
              Zurück
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function localStorageGet(k: string) {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function localStorageSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
}
