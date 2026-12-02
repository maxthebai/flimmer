export type TitleKind = 'movie' | 'series' | 'library';

export interface Title {
  key: string;
  kind: TitleKind;
  source: 'mediathek' | 'library';
  title: string;
  year?: number;
  channel?: string;
  topic?: string;
  poster?: string;
  backdrop?: string;
  overview?: string;
  rating?: number;
  duration?: number;
  timestamp?: number;
  episodes?: number;
  tmdbId?: number;
  tmdbType?: 'movie' | 'tv';
  inLibrary?: boolean;
  libraryType?: string;
}

export interface TmdbDetails {
  id: number;
  type: 'movie' | 'tv';
  title: string;
  year?: number;
  overview?: string;
  poster?: string;
  backdrop?: string;
  rating?: number;
  genres: string[];
  runtime?: number;
  tagline?: string;
  director?: string;
  cast: { name: string; character?: string; profile?: string }[];
}

export interface TmdbMatch {
  id: number;
  type: 'movie' | 'tv';
  title: string;
  originalTitle?: string;
  year?: number;
  overview?: string;
  poster?: string;
  backdrop?: string;
  score?: number;
}

export interface Episode {
  id: string;
  title: string;
  season: number;
  episode?: number;
  duration: number;
  timestamp?: number;
  description: string;
  inLibrary?: boolean;
  progress?: { position: number; duration: number };
  thumb?: string;
}

export interface Detail extends Omit<Title, 'episodes'> {
  opacUrl: string;
  tmdb?: TmdbDetails;
  genres?: string[];
  // movie
  entry?: { id: string; website: string; hasSubtitle: boolean; description: string; timestamp: number; duration: number };
  variants?: { id: string; variant: string; label: string }[];
  download?: { id: number; status: string; bytes: number; total: number } | null;
  progress?: { position: number; duration: number };
  // series
  episodes?: Episode[];
  seasons?: number[];
  // library
  libraryType?: string;
  jfId?: string;
}

export interface PlayInfo {
  title: string;
  url: string;
  type: 'mp4' | 'hls';
  subtitles: { label: string; lang: string; url: string }[];
  startAt: number;
  duration?: number;
  progressKey: string;
  qualities?: { hd: string; sd: string; low: string };
  localJfId?: string;
  jfId?: string;
  backdrop?: string;
}

export interface DownloadItem {
  id: number;
  title_key: string;
  mvw_id: string;
  kind: 'movie' | 'episode';
  label: string;
  quality: string;
  target: string;
  status: 'queued' | 'downloading' | 'done' | 'error' | 'canceled';
  bytes: number;
  total: number;
  error: string | null;
  meta: { poster?: string; backdrop?: string; channel?: string };
  created: number;
}

export interface ArmJob {
  id: string;
  title: string;
  year?: string;
  status: string;
  stage?: string;
  progress?: number;
  eta?: string;
  discType?: string;
  videoType?: string;
  poster?: string;
  label?: string;
  device?: string;
  started?: string;
  titles?: number;
}

export interface ImportItem {
  id: number;
  source: 'arm' | 'upload';
  source_path: string;
  kind: 'movie' | 'tv';
  guess_title: string;
  guess_year: string | null;
  files: { file: string; size: number }[];
  size: number;
  status: 'waiting' | 'matching' | 'review' | 'importing' | 'done' | 'error' | 'ignored';
  match: TmdbMatch | null;
  suggestions: TmdbMatch[];
  season: number | null;
  episode_start: number | null;
  target: string | null;
  error: string | null;
  created: number;
  updated: number;
}

export interface WatchItem {
  id: number;
  title: string;
  year?: string;
  tmdb_id?: number;
  tmdb_type?: string;
  poster?: string;
  note?: string;
  status: string;
  created: number;
}

export interface SettingsData {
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
  webhookUrl: string;
  hasJellyfin: boolean;
  hasTmdb: boolean;
  hasArm: boolean;
  armImportDir: string;
  mediaDir: string;
  notifyType: 'none' | 'ntfy' | 'gotify' | 'webhook';
  notifyUrl: string;
  notifyToken: string;
  notifyEvents: string[];
  liveChannels: { id: string; name: string; url: string; logo?: string }[];
  subscriptionIntervalMin: number;
  storages: { id: string; name: string; path: string; jellyfinPath?: string }[];
  defaultStorage: string;
}
