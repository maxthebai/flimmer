import { ReactNode, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { CheckCircle2, Copy, Loader2, XCircle, Server, Film, Disc3, BookOpen, Download, Bell, Radio, HardDrive, DatabaseBackup } from 'lucide-react';
import { formatBytes } from '../lib/api';
import { isTV } from '../lib/tv';
import { api } from '../lib/api';
import type { SettingsData } from '../lib/types';
import Spinner from '../components/Spinner';

function Section({ icon: Icon, title, desc, children }: { icon: any; title: string; desc: ReactNode; children: ReactNode }) {
  return (
    <section className="card p-5">
      <div className="mb-4 flex items-start gap-3">
        <Icon className="mt-0.5 h-5 w-5 text-indigo-400" />
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm text-gray-400">{desc}</p>
        </div>
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function TestButton({ what, beforeTest }: { what: string; beforeTest?: () => Promise<unknown> }) {
  const t = useMutation({
    mutationFn: async () => {
      // save unsaved changes first, so the test uses what is in the form
      if (beforeTest) await beforeTest();
      return api.post<{ ok: boolean; error?: string; info?: any }>(`/api/settings/test/${what}`);
    },
  });
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={() => t.mutate()} disabled={t.isPending}>
        {t.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Verbindung testen
      </button>
      {t.data && (
        <span className={clsx('flex items-center gap-1 text-xs', t.data.ok ? 'text-green-400' : 'text-red-400')}>
          {t.data.ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
          {t.data.ok ? 'Verbunden' + (t.data.info?.version ? ` (Jellyfin ${t.data.info.version})` : t.data.info?.name ? ` (${t.data.info.name})` : '') : t.data.error}
        </span>
      )}
    </div>
  );
}

export default function SettingsPage() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsData>('/api/settings') });
  const [form, setForm] = useState<Partial<SettingsData>>({});
  useEffect(() => {
    if (q.data) setForm(q.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => api.put<SettingsData>('/api/settings', form),
    onSuccess: () => {
      qc.invalidateQueries();
    },
  });
  const libs = useMutation({ mutationFn: () => api.post<{ created: string[] }>('/api/jellyfin/setup-libraries') });
  const [copied, setCopied] = useState(false);
  const [liveText, setLiveText] = useState('');
  const [liveErr, setLiveErr] = useState('');
  useEffect(() => {
    if (q.data) setLiveText(JSON.stringify(q.data.liveChannels, null, 2));
  }, [q.data]);
  const sys = useQuery({
    queryKey: ['system'],
    queryFn: () => api.get<{ media: { total: number; free: number } | null; storages: { id: string; name: string; total: number; free: number; ok: boolean }[]; downloads: { kind: string; n: number; bytes: number }[] }>('/api/system'),
  });
  const EVENTS = [
    { id: 'download', label: 'Download fertig' },
    { id: 'import', label: 'Rip importiert' },
    { id: 'review', label: 'Rip wartet auf Zuordnung' },
    { id: 'subscription', label: 'Neue Abo-Folgen' },
    { id: 'error', label: 'Fehler' },
  ];

  if (q.isLoading || !q.data) return <Spinner full />;
  const set = (k: keyof SettingsData) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }));

  return (
    <form
      className="mx-auto max-w-3xl space-y-6 pt-2"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <div className="mt-2 flex items-center gap-4">
        <h1 className="flex-1 text-2xl font-bold sm:text-3xl">Einstellungen</h1>
        <button className="btn-primary" type="submit" disabled={save.isPending}>
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : save.isSuccess ? <CheckCircle2 className="h-4 w-4" /> : null}
          Speichern
        </button>
      </div>

      {isTV && window.FlimmerTV && (
        <Section icon={Server} title="Fire-TV-App" desc={`Version ${window.FlimmerTV.version()} · Tipp: Die Menü-Taste der Fernbedienung öffnet jederzeit die Server-Einstellung.`}>
          <button type="button" className="btn-secondary w-fit" onClick={() => window.FlimmerTV?.changeServer()}>
            Server-Adresse ändern
          </button>
        </Section>
      )}

      <Section icon={Server} title="Jellyfin" desc="Läuft im Hintergrund: speichert Downloads und Rips, transkodiert bei Bedarf. Du schaust alles direkt in Flimmer.">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Server-URL</label>
            <input className="input" value={form.jellyfinUrl ?? ''} onChange={set('jellyfinUrl')} placeholder="http://jellyfin:8096" />
          </div>
          <div>
            <label className="label">API-Schlüssel</label>
            <input className="input" value={form.jellyfinApiKey ?? ''} onChange={set('jellyfinApiKey')} placeholder="Dashboard → API-Schlüssel" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <TestButton what="jellyfin" beforeTest={() => save.mutateAsync()} />
          <button type="button" className="btn-secondary px-3 py-1.5 text-xs" onClick={async () => {
              await save.mutateAsync();
              libs.mutate();
            }} disabled={libs.isPending}>
            Bibliotheken „Filme“ & „Serien“ anlegen
          </button>
          {libs.data && <span className="text-xs text-green-400">{libs.data.created.length ? `Angelegt: ${libs.data.created.join(', ')}` : 'Bereits vorhanden'}</span>}
          {libs.isError && <span className="text-xs text-red-400">{(libs.error as Error).message}</span>}
        </div>
        <p className="text-xs text-gray-500">Medienordner in Flimmer: {q.data.mediaDir}</p>
      </Section>

      <Section
        icon={Film}
        title="TMDB"
        desc={
          <>
            Für Poster, Bewertungen, Besetzung und die automatische Zuordnung von Rips. Kostenlos unter{' '}
            <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noreferrer" className="text-indigo-300 underline">
              themoviedb.org
            </a>
            .
          </>
        }
      >
        <div>
          <label className="label">API-Key (v3) oder Read-Access-Token (v4)</label>
          <input className="input" value={form.tmdbApiKey ?? ''} onChange={set('tmdbApiKey')} />
        </div>
        <TestButton what="tmdb" beforeTest={() => save.mutateAsync()} />
      </Section>

      <Section icon={Disc3} title="Automatic Ripping Machine" desc="Zeigt laufende Rips live an und importiert fertige Discs automatisch.">
        <div>
          <label className="label">ARM-Web-Oberfläche</label>
          <input className="input" value={form.armUrl ?? ''} onChange={set('armUrl')} placeholder="http://192.168.10.50:8080" />
        </div>
        <TestButton what="arm" beforeTest={() => save.mutateAsync()} />
        <div>
          <label className="label">Webhook für ARM (in arm.yaml als JSON_URL eintragen)</label>
          <div className="flex gap-2">
            <input className="input font-mono text-xs" readOnly value={q.data.webhookUrl} />
            <button
              type="button"
              className="btn-secondary px-3"
              onClick={() => {
                void navigator.clipboard?.writeText(q.data!.webhookUrl);
                setCopied(true);
              }}
            >
              <Copy className="h-4 w-4" /> {copied ? 'Kopiert' : ''}
            </button>
          </div>
          <p className="mt-1 text-xs text-gray-500">Nutze dort die Adresse, unter der ARM Flimmer erreicht (z. B. die LAN-IP statt localhost).</p>
        </div>
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" className="h-4 w-4 rounded border-gray-600 bg-gray-700 text-indigo-600" checked={form.armAutoImport ?? true} onChange={set('armAutoImport')} />
          Eindeutige Filme automatisch importieren (sonst immer erst prüfen)
        </label>
        <label className="flex items-center gap-3 text-sm">
          <input type="checkbox" className="h-4 w-4 rounded border-gray-600 bg-gray-700 text-indigo-600" checked={form.importDeleteSource ?? true} onChange={set('importDeleteSource')} />
          Rips verschieben statt kopieren (spart Speicherplatz)
        </label>
        <p className="text-xs text-gray-500">ARM-Ordner in Flimmer: {q.data.armImportDir || 'nicht eingebunden (ARM_COMPLETED_DIR)'}</p>
      </Section>

      <Section icon={Download} title="Mediathek" desc="Quelle: MediathekViewWeb (ARD, ZDF, arte, 3sat, KiKA, Dritte …).">
        <div>
          <label className="label">Download-Qualität</label>
          <select className="input w-auto" value={form.downloadQuality ?? 'hd'} onChange={set('downloadQuality')}>
            <option value="hd">HD (1080p/720p)</option>
            <option value="sd">SD</option>
            <option value="low">Niedrig (spart Platz)</option>
          </select>
        </div>
      </Section>

      <Section icon={BookOpen} title="Stadtbücherei" desc="WinBIAP-WebOPAC für DVD-Suche und Merkliste.">
        <div>
          <label className="label">OPAC-Adresse</label>
          <input className="input" value={form.opacUrl ?? ''} onChange={set('opacUrl')} />
        </div>
        <div>
          <label className="label">Standard-Filter für die Bücherei-Suche</label>
          <select className="input w-auto" value={form.opacDefaultMedia ?? 'dvd'} onChange={set('opacDefaultMedia')}>
            <option value="dvd">Nur DVDs</option>
            <option value="bluray">Nur Blu-rays</option>
            <option value="all">Alle Medien</option>
          </select>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label">Medienart-ID DVD (optional)</label>
            <input className="input" value={form.opacCategoryDvd ?? ''} onChange={set('opacCategoryDvd')} placeholder="leer = Textfilter „DVD“" />
          </div>
          <div>
            <label className="label">Medienart-ID Blu-ray (optional)</label>
            <input className="input" value={form.opacCategoryBluray ?? ''} onChange={set('opacCategoryBluray')} placeholder="leer = Textfilter „Blu-ray“" />
          </div>
        </div>
        <p className="text-xs text-gray-500">
          Ohne IDs filtert Flimmer über den Text „DVD“ bzw. „Blu-ray“ (steht bei jedem Medium unter „Erschienen“). Genauer wird es mit der Medienart-ID aus der erweiterten Suche
          des OPAC – die Zahl hinter der Option „DVD“ im Auswahlfeld „Medienart“.
        </p>
        <TestButton what="opac" beforeTest={() => save.mutateAsync()} />
        <p className="text-xs text-gray-500">
          Der OPAC ist durch eine Bot-Prüfung geschützt. Flimmer umgeht sie nicht – Live-Verfügbarkeiten gibt es nur, wenn die Bücherei deinen Server freischaltet. Sonst öffnet
          der Bücherei-Button die Suche in deinem Browser.
        </p>
      </Section>
      <Section icon={Bell} title="Benachrichtigungen" desc="Push aufs Handy, wenn ein Download oder Rip fertig ist – per ntfy, Gotify oder Webhook (z. B. Home Assistant).">
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label">Dienst</label>
            <select className="input" value={form.notifyType ?? 'none'} onChange={set('notifyType')}>
              <option value="none">Aus</option>
              <option value="ntfy">ntfy</option>
              <option value="gotify">Gotify</option>
              <option value="webhook">Webhook (JSON)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="label">{form.notifyType === 'ntfy' ? 'Topic-URL' : form.notifyType === 'gotify' ? 'Gotify-Server' : 'URL'}</label>
            <input
              className="input"
              value={form.notifyUrl ?? ''}
              onChange={set('notifyUrl')}
              placeholder={form.notifyType === 'gotify' ? 'https://gotify.infra-max.de' : form.notifyType === 'webhook' ? 'http://homeassistant:8123/api/webhook/flimmer' : 'https://ntfy.sh/flimmer-geheim123'}
            />
          </div>
        </div>
        <div>
          <label className="label">{form.notifyType === 'gotify' ? 'App-Token' : 'Token (optional)'}</label>
          <input className="input" value={form.notifyToken ?? ''} onChange={set('notifyToken')} />
        </div>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {EVENTS.map((e) => (
            <label key={e.id} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-gray-600 bg-gray-700 text-indigo-600"
                checked={(form.notifyEvents ?? []).includes(e.id)}
                onChange={(ev) =>
                  setForm((f) => ({ ...f, notifyEvents: ev.target.checked ? [...(f.notifyEvents ?? []), e.id] : (f.notifyEvents ?? []).filter((x) => x !== e.id) }))
                }
              />
              {e.label}
            </label>
          ))}
        </div>
                <TestButton what="notify" beforeTest={() => save.mutateAsync()} />
      </Section>

      <Section icon={Radio} title="Live-TV & Abos" desc="Senderliste für Live-TV (HLS-Adressen der Sender) und wie oft Abos nach neuen Folgen suchen.">
        <div>
          <label className="label">Abo-Prüfintervall (Minuten, wirkt nach Neustart)</label>
          <input className="input w-32" type="number" min={15} value={form.subscriptionIntervalMin ?? 60} onChange={(e) => setForm((f) => ({ ...f, subscriptionIntervalMin: Number(e.target.value) }))} />
        </div>
        <div>
          <label className="label">Sender (JSON)</label>
          <textarea
            className="input h-56 font-mono text-xs"
            value={liveText}
            onChange={(e) => {
              setLiveText(e.target.value);
              try {
                const v = JSON.parse(e.target.value);
                if (!Array.isArray(v)) throw new Error('Muss eine Liste sein');
                setForm((f) => ({ ...f, liveChannels: v }));
                setLiveErr('');
              } catch (err) {
                setLiveErr((err as Error).message);
              }
            }}
          />
          {liveErr && <p className="mt-1 text-xs text-red-400">{liveErr}</p>}
          <p className="mt-1 text-xs text-gray-500">Die Adressen ändern die Sender gelegentlich; manche Streams sind nur in Deutschland abrufbar.</p>
        </div>
      </Section>

      <Section icon={HardDrive} title="System" desc="Speicherplatz und Sicherung.">
        {sys.data?.storages && (
          <div className="space-y-3">
            {sys.data.storages.filter((m) => m.ok && m.total).map((m) => (
              <div key={m.id}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{m.name}</span>
                  <span className="text-gray-400">
                    {formatBytes(m.total - m.free)} von {formatBytes(m.total)} belegt · {formatBytes(m.free)} frei
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded bg-gray-700">
                  <div className={clsx('h-full', m.free / m.total < 0.1 ? 'bg-red-500' : 'bg-gradient-to-r from-indigo-500 to-purple-500')} style={{ width: `${(1 - m.free / m.total) * 100}%` }} />
                </div>
              </div>
            ))}
            <p className="mt-1 text-xs text-gray-500">
              Downloads: {sys.data.downloads.map((d) => `${d.n} ${d.kind === 'movie' ? 'Filme' : 'Folgen'} (${formatBytes(d.bytes)})`).join(', ') || 'keine'}
            </p>
          </div>
        )}
        <a href="/api/backup" className="btn-secondary w-fit">
          <DatabaseBackup className="h-4 w-4" /> Datenbank-Backup herunterladen
        </a>
      </Section>

      {save.isError && <p className="text-sm text-red-400">{(save.error as Error).message}</p>}
    </form>
  );
}
