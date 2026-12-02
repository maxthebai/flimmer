import { db, now } from './db.js';
import { keyFor, parseKey } from './catalog.js';
import { topicEntries } from './sources/mvw.js';
import { enqueueEntry } from './downloads.js';
import { notify } from './notify.js';

/**
 * Series subscriptions ("Abos"): new episodes of a Mediathek series are downloaded automatically,
 * like Sonarr – but for ARD/ZDF & Co.
 */
db.exec(`
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title_key TEXT UNIQUE, channel TEXT, topic TEXT, title TEXT, poster TEXT,
  include_existing INTEGER DEFAULT 0, quality TEXT,
  created INTEGER, last_check INTEGER, last_found INTEGER, found_count INTEGER DEFAULT 0
);
`);

export interface Subscription {
  id: number;
  title_key: string;
  channel: string;
  topic: string;
  title: string;
  poster: string | null;
  include_existing: number;
  quality: string | null;
  created: number;
  last_check: number | null;
  last_found: number | null;
  found_count: number;
}

export function listSubscriptions() {
  return db.prepare('SELECT * FROM subscriptions ORDER BY title').all() as unknown as Subscription[];
}

export function getSubscription(titleKey: string) {
  return db.prepare('SELECT * FROM subscriptions WHERE title_key = ?').get(titleKey) as unknown as Subscription | undefined;
}

export async function subscribe(titleKey: string, opts: { title?: string; poster?: string; includeExisting?: boolean; quality?: string } = {}) {
  const k = parseKey(titleKey);
  if (k.type !== 's') throw new Error('Nur Serien können abonniert werden');
  db.prepare(
    `INSERT INTO subscriptions (title_key, channel, topic, title, poster, include_existing, quality, created)
     VALUES (?,?,?,?,?,?,?,?)
     ON CONFLICT(title_key) DO UPDATE SET include_existing = excluded.include_existing, quality = excluded.quality`,
  ).run(titleKey, k.channel!, k.topic!, opts.title ?? k.topic!, opts.poster ?? null, opts.includeExisting ? 1 : 0, opts.quality ?? null, now());
  const sub = getSubscription(titleKey)!;
  // run the first check in the background
  void checkSubscription(sub).catch((e) => console.warn('[abo]', e.message));
  return sub;
}

export function unsubscribe(titleKey: string) {
  db.prepare('DELETE FROM subscriptions WHERE title_key = ?').run(titleKey);
}

export async function checkSubscription(sub: Subscription) {
  const entries = await topicEntries(sub.channel, sub.topic, 400);
  const known = new Set(
    (db.prepare("SELECT mvw_id FROM downloads WHERE title_key = ? AND status != 'canceled'").all(sub.title_key) as { mvw_id: string }[]).map((r) => r.mvw_id),
  );
  // only regular versions, one per episode
  const seen = new Set<string>();
  const fresh = entries
    .filter((e) => e.variant === 'normal' && !/\b(trailer|vorschau|teaser)\b/i.test(e.rawTitle))
    .filter((e) => sub.include_existing || e.timestamp * 1000 >= sub.created - 86400_000)
    .sort((a, b) => a.timestamp - b.timestamp)
    .filter((e) => {
      const k = e.season !== undefined ? `${e.season}:${e.episode}` : e.title.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return !known.has(e.id);
    });
  let added = 0;
  for (const e of fresh) {
    try {
      await enqueueEntry(e.id, { seriesKey: sub.title_key, quality: sub.quality ?? undefined });
      added++;
    } catch (err) {
      console.warn('[abo]', sub.title, (err as Error).message);
    }
  }
  db.prepare('UPDATE subscriptions SET last_check = ?, last_found = CASE WHEN ? > 0 THEN ? ELSE last_found END, found_count = found_count + ? WHERE id = ?').run(
    now(),
    added,
    now(),
    added,
    sub.id,
  );
  if (added > 0) {
    await notify(`Neue Folgen: ${sub.title}`, `${added} neue Folge${added === 1 ? '' : 'n'} werden heruntergeladen.`, 'subscription', {
      image: sub.poster ?? undefined,
    });
  }
  return added;
}

let running = false;
export async function checkAllSubscriptions() {
  if (running) return 0;
  running = true;
  let total = 0;
  try {
    for (const s of listSubscriptions()) {
      try {
        total += await checkSubscription(s);
      } catch (err) {
        console.warn('[abo]', s.title, (err as Error).message);
      }
    }
  } finally {
    running = false;
  }
  return total;
}

export { keyFor };
