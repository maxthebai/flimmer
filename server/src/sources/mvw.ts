import { db, cacheGet, cacheSet, now } from '../db.js';
import { env } from '../env.js';
import { fetchJson } from '../http.js';

export interface MvwRaw {
  id: string;
  channel: string;
  topic: string;
  title: string;
  description: string;
  timestamp: number;
  duration: number | string;
  size: number;
  url_website: string;
  url_subtitle: string;
  url_video: string;
  url_video_low: string;
  url_video_hd: string;
}

export interface MvwEntry {
  id: string;
  channel: string;
  topic: string;
  rawTitle: string;
  /** Title with variant suffixes and (S01/E02) removed */
  title: string;
  description: string;
  timestamp: number;
  duration: number;
  size: number;
  website: string;
  subtitle: string;
  urls: { hd: string; sd: string; low: string };
  variant: 'normal' | 'ad' | 'ov' | 'ut' | 'dgs';
  season?: number;
  episode?: number;
  year?: number;
}

export interface MvwQuery {
  fields: ('title' | 'topic' | 'channel' | 'description')[];
  query: string;
}

const VARIANT_RE =
  /\s*[(\[]\s*(audiodeskription|h[öo]rfassung|originalversion(?: mit untertitel)?|originalfassung|englisch|original|ov|omu|mit untertitel|untertitel|geb[äa]rdensprache|dgs|klare sprache|leichte sprache)\s*[)\]]/gi;
const VARIANT_TAIL_RE = /\s*[-–|]\s*(audiodeskription|h[öo]rfassung|geb[äa]rdensprache|mit untertitel)\s*$/gi;
const SE_RE = /\(S(\d{1,4})\s*\/\s*E(\d{1,4})\)/i;

function detectVariant(t: string): MvwEntry['variant'] {
  if (/audiodeskription|h[öo]rfassung/i.test(t)) return 'ad';
  if (/geb[äa]rdensprache|\bdgs\b/i.test(t)) return 'dgs';
  if (/originalversion|originalfassung|englisch|\(ov\)|\bomu\b|\(original\)/i.test(t)) return 'ov';
  if (/untertitel|klare sprache|leichte sprache/i.test(t)) return 'ut';
  return 'normal';
}

export function cleanTitle(t: string) {
  return t
    .replace(VARIANT_RE, '')
    .replace(VARIANT_TAIL_RE, '')
    .replace(SE_RE, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([:,.])/g, '$1')
    .trim();
}

const YEAR_RE =
  /(?:spielfilm|fernsehfilm|kinofilm|tv-film|film|kom[öo]die|drama|thriller|krimi|dokumentarfilm|western|horrorfilm|abenteuerfilm|animationsfilm)[^\n+|]{0,60}?\b(19[2-9]\d|20[0-4]\d)\b/i;

export function normalize(r: MvwRaw): MvwEntry {
  const se = r.title.match(SE_RE);
  const season = se ? Number(se[1]) : undefined;
  const yearMatch = r.description?.match(YEAR_RE);
  return {
    id: r.id,
    channel: r.channel,
    topic: r.topic,
    rawTitle: r.title,
    title: cleanTitle(r.title),
    description: (r.description ?? '').replace(/\r/g, '').trim(),
    timestamp: Number(r.timestamp) || 0,
    duration: Number(r.duration) || 0,
    size: Number(r.size) || 0,
    website: r.url_website,
    subtitle: r.url_subtitle,
    urls: {
      hd: r.url_video_hd || r.url_video,
      sd: r.url_video,
      low: r.url_video_low || r.url_video,
    },
    variant: detectVariant(r.title),
    season: season && season < 1900 ? season : undefined,
    episode: se && season && season < 1900 ? Number(se[2]) : undefined,
    year: yearMatch ? Number(yearMatch[1]) : undefined,
  };
}

export interface MvwOptions {
  queries: MvwQuery[];
  size?: number;
  offset?: number;
  durationMin?: number;
  durationMax?: number;
  sortBy?: 'timestamp' | 'duration';
  sortOrder?: 'asc' | 'desc';
  ttlMs?: number;
}

const storeEntry = db.prepare('INSERT OR REPLACE INTO mvw_entries (id, json, ts) VALUES (?, ?, ?)');

export async function mvwSearch(o: MvwOptions): Promise<{ total: number; entries: MvwEntry[] }> {
  const body = {
    queries: o.queries,
    sortBy: o.sortBy ?? 'timestamp',
    sortOrder: o.sortOrder ?? 'desc',
    future: false,
    offset: o.offset ?? 0,
    size: o.size ?? 50,
    ...(o.durationMin ? { duration_min: o.durationMin } : {}),
    ...(o.durationMax ? { duration_max: o.durationMax } : {}),
  };
  const key = 'mvw:' + JSON.stringify(body);
  const hit = cacheGet<{ total: number; entries: MvwEntry[] }>(key);
  if (hit) return hit;
  const res = await fetchJson<{ result: { results: MvwRaw[]; queryInfo: { totalResults: number } }; err: any }>(
    `${env.MVW_URL}/api/query`,
    {
      method: 'POST',
      // MVW expects text/plain (a JSON string body)
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify(body),
    },
    20000,
  );
  if (res.err) throw new Error('MediathekViewWeb: ' + JSON.stringify(res.err));
  const entries = res.result.results.map(normalize);
  const ts = now();
  for (const e of entries) storeEntry.run(e.id, JSON.stringify(e), ts);
  const out = { total: res.result.queryInfo.totalResults, entries };
  cacheSet(key, out, o.ttlMs ?? 20 * 60_000);
  return out;
}

export function getEntry(id: string): MvwEntry | undefined {
  const row = db.prepare('SELECT json FROM mvw_entries WHERE id = ?').get(id) as { json: string } | undefined;
  return row ? (JSON.parse(row.json) as MvwEntry) : undefined;
}

/** Find all entries of a topic on a channel (for series pages). */
export async function topicEntries(channel: string, topic: string, max = 300) {
  const all: MvwEntry[] = [];
  let offset = 0;
  while (all.length < max) {
    const { entries, total } = await mvwSearch({
      queries: [
        { fields: ['topic'], query: topic },
        { fields: ['channel'], query: channel },
      ],
      size: 100,
      offset,
    });
    all.push(...entries.filter((e) => e.topic.toLowerCase() === topic.toLowerCase()));
    offset += 100;
    if (offset >= total || entries.length === 0) break;
  }
  return all;
}

/**
 * Convert EBU-TT / TTML subtitles (as used by ARD/ZDF) to WebVTT.
 */
export function ttmlToVtt(xml: string): string {
  const out: string[] = ['WEBVTT', ''];
  const pRe = /<(?:tt:)?p\b([^>]*)>([\s\S]*?)<\/(?:tt:)?p>/g;
  let m: RegExpExecArray | null;
  const fmt = (t: string) => {
    // supports "00:00:01.000", "00:00:01:12" (frames) and "1.5s"
    if (/^\d+(\.\d+)?s$/.test(t)) {
      const s = parseFloat(t);
      return secToVtt(s);
    }
    const parts = t.split(':');
    if (parts.length === 4) {
      const [h, mi, s, f] = parts.map(Number);
      return secToVtt(h * 3600 + mi * 60 + s + f / 25);
    }
    const [h, mi, s] = parts;
    return secToVtt(Number(h) * 3600 + Number(mi) * 60 + parseFloat(s));
  };
  let offset: number | null = null;
  let n = 0;
  while ((m = pRe.exec(xml))) {
    const attrs = m[1];
    const b = attrs.match(/begin="([^"]+)"/)?.[1];
    const e = attrs.match(/end="([^"]+)"/)?.[1];
    if (!b || !e) continue;
    const text = m[2]
      .replace(/<(?:tt:)?br\s*\/?>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .join('\n');
    if (!text) continue;
    let bs = vttToSec(fmt(b));
    let es = vttToSec(fmt(e));
    // ARD subtitles often start at 10:00:00 – shift to 0
    if (offset === null) offset = bs >= 36000 ? 36000 : 0;
    bs -= offset;
    es -= offset;
    out.push(String(++n), `${secToVtt(bs)} --> ${secToVtt(es)}`, text, '');
  }
  return out.join('\n');
}

function secToVtt(s: number) {
  if (s < 0) s = 0;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${sec.toFixed(3).padStart(6, '0')}`;
}
function vttToSec(t: string) {
  const [h, m, s] = t.split(':');
  return Number(h) * 3600 + Number(m) * 60 + parseFloat(s);
}
