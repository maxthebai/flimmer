import crypto from 'node:crypto';
import { db } from './db.js';
import { env } from './env.js';

export interface Settings {
  jellyfinUrl: string;
  jellyfinApiKey: string;
  tmdbApiKey: string;
  armUrl: string;
  opacUrl: string;
  opacDefaultMedia: 'all' | 'dvd' | 'bluray';
  opacCategoryDvd: string;
  opacCategoryBluray: string;
  downloadQuality: 'hd' | 'sd' | 'low';
  includeAudioDescription: boolean;
  importDeleteSource: boolean;
  armAutoImport: boolean;
  webhookToken: string;
  notifyType: 'none' | 'ntfy' | 'gotify' | 'webhook';
  notifyUrl: string;
  notifyToken: string;
  notifyEvents: string[];
  liveChannels: { id: string; name: string; url: string; logo?: string }[];
  subscriptionIntervalMin: number;
  storages: { id: string; name: string; path: string; jellyfinPath?: string }[];
  defaultStorage: string;
}

export const DEFAULT_LIVE = [
  { id: 'daserste', name: 'Das Erste', url: 'https://daserste-live.ard-mcdn.de/daserste/live/hls/de/master.m3u8' },
  { id: 'zdf', name: 'ZDF', url: 'https://zdf-hls-15.akamaized.net/hls/live/2016498/de/high/master.m3u8' },
  { id: 'zdfneo', name: 'ZDFneo', url: 'https://zdf-hls-16.akamaized.net/hls/live/2016499/de/high/master.m3u8' },
  { id: '3sat', name: '3sat', url: 'https://zdf-hls-18.akamaized.net/hls/live/2016501/dach/high/master.m3u8' },
  { id: 'arte', name: 'arte', url: 'https://artesimulcast.akamaized.net/hls/live/2031003/artelive_de/index.m3u8' },
  { id: 'phoenix', name: 'phoenix', url: 'https://zdf-hls-19.akamaized.net/hls/live/2016502/de/high/master.m3u8' },
  { id: 'kika', name: 'KiKA', url: 'https://kikageohls.akamaized.net/hls/live/2022693/livetvkika_de/master.m3u8' },
  { id: 'tagesschau24', name: 'tagesschau24', url: 'https://tagesschau.akamaized.net/hls/live/2020115/tagesschau/tagesschau_1/master.m3u8' },
  { id: 'swr', name: 'SWR BW', url: 'https://swrbwd-hls.akamaized.net/hls/live/2018672/swrbwd/master.m3u8' },
];

const defaults = (): Settings => ({
  jellyfinUrl: env.JELLYFIN_URL,
  jellyfinApiKey: env.JELLYFIN_API_KEY,
  tmdbApiKey: env.TMDB_API_KEY,
  armUrl: env.ARM_URL,
  opacUrl: env.OPAC_URL,
  opacDefaultMedia: 'dvd',
  opacCategoryDvd: '',
  opacCategoryBluray: '',
  downloadQuality: 'hd',
  includeAudioDescription: false,
  importDeleteSource: true,
  armAutoImport: true,
  webhookToken: '',
  notifyType: 'none',
  notifyUrl: '',
  notifyToken: '',
  notifyEvents: ['download', 'import', 'review', 'subscription', 'error'],
  liveChannels: DEFAULT_LIVE,
  subscriptionIntervalMin: 60,
  storages: [{ id: 'default', name: 'SD-Karte', path: env.MEDIA_DIR }],
  defaultStorage: 'default',
});

let cached: Settings | null = null;

export function getSettings(): Settings {
  if (cached) return cached;
  const s = defaults();
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  for (const r of rows) {
    if (r.key in s) (s as any)[r.key] = JSON.parse(r.value);
  }
  if (!s.webhookToken) {
    s.webhookToken = crypto.randomBytes(12).toString('hex');
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run(
      'webhookToken',
      JSON.stringify(s.webhookToken),
    );
  }
  s.jellyfinUrl = s.jellyfinUrl.replace(/\/+$/, '');
  s.armUrl = s.armUrl.replace(/\/+$/, '');
  s.opacUrl = s.opacUrl.replace(/\/+$/, '');
  cached = s;
  return s;
}

export function updateSettings(patch: Partial<Settings>) {
  const current = getSettings();
  const stmt = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in current) || k === 'webhookToken') continue;
    if (v === undefined) continue;
    stmt.run(k, JSON.stringify(v));
  }
  cached = null;
  return getSettings();
}

/** Settings safe to send to the browser (secrets masked). */
export function publicSettings() {
  const s = getSettings();
  return {
    ...s,
    jellyfinApiKey: s.jellyfinApiKey ? '••••••' + s.jellyfinApiKey.slice(-4) : '',
    tmdbApiKey: s.tmdbApiKey ? '••••••' + s.tmdbApiKey.slice(-4) : '',
    notifyToken: s.notifyToken ? '••••••' + s.notifyToken.slice(-4) : '',
    hasJellyfin: Boolean(s.jellyfinUrl && s.jellyfinApiKey),
    hasTmdb: Boolean(s.tmdbApiKey),
    hasArm: Boolean(s.armUrl),
    armImportDir: env.ARM_COMPLETED_DIR,
    mediaDir: env.MEDIA_DIR,
  };
}
