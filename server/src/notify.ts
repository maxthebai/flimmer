import { fetchWithTimeout } from './http.js';
import { getSettings } from './settings.js';

export type NotifyEvent = 'download' | 'import' | 'review' | 'subscription' | 'error' | 'test';

/**
 * Push notifications via ntfy, Gotify or a generic JSON webhook (e.g. Home Assistant).
 * Failures are logged but never break the calling job.
 */
export async function notify(title: string, message: string, event: NotifyEvent = 'download', opts: { image?: string; click?: string } = {}) {
  const s = getSettings();
  if (s.notifyType === 'none' || !s.notifyUrl) return;
  if (event !== 'test' && !s.notifyEvents.includes(event)) return;
  try {
    if (s.notifyType === 'ntfy') {
      const headers: Record<string, string> = { Title: encodeHeader(title), Tags: TAG[event] ?? 'tv' };
      if (s.notifyToken) headers.Authorization = `Bearer ${s.notifyToken}`;
      if (opts.click) headers.Click = opts.click;
      if (opts.image) headers.Attach = opts.image;
      await fetchWithTimeout(s.notifyUrl, { method: 'POST', headers, body: message }, 8000);
    } else if (s.notifyType === 'gotify') {
      const url = `${s.notifyUrl.replace(/\/+$/, '')}/message?token=${encodeURIComponent(s.notifyToken)}`;
      await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, message, priority: event === 'error' ? 7 : 4, extras: opts.click ? { 'client::notification': { click: { url: opts.click } } } : undefined }),
      }, 8000);
    } else {
      await fetchWithTimeout(s.notifyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(s.notifyToken ? { Authorization: `Bearer ${s.notifyToken}` } : {}) },
        body: JSON.stringify({ app: 'flimmer', event, title, message, ...opts }),
      }, 8000);
    }
  } catch (err) {
    console.warn('[notify]', (err as Error).message);
  }
}

const TAG: Record<string, string> = {
  download: 'arrow_down',
  import: 'dvd',
  review: 'warning',
  subscription: 'tv',
  error: 'x',
  test: 'tada',
};

// HTTP headers must be latin1; ntfy accepts RFC 2047 encoded words for UTF-8
function encodeHeader(s: string) {
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
}
