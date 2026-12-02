import { cacheGet, cacheSet } from '../db.js';
import { fetchWithTimeout } from '../http.js';

/**
 * Best-effort thumbnail from the broadcaster's web page (og:image).
 * Works well for ZDF, 3sat, arte, KiKA. ARD serves a generic icon, which we ignore.
 */
export async function pageThumbnail(url: string): Promise<string | undefined> {
  if (!url) return undefined;
  const key = 'thumb:' + url;
  const hit = cacheGet<string | null>(key);
  if (hit !== undefined) return hit ?? undefined;
  let result: string | null = null;
  let failed = false;
  try {
    const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Flimmer)' } }, 10000);
    if (res.ok) {
      const html = (await res.text()).slice(0, 300_000);
      const m =
        html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ??
        html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
      if (m && !/sharing-icon|\/logo[^/]*\.(png|svg)|placeholder/i.test(m[1])) result = m[1].replace(/&amp;/g, '&');
      if (!result) {
        // ARD Mediathek: no useful og:image, but the page embeds image-service URLs
        const ard = html.match(/https:\/\/api\.ardmediathek\.de\/image-service\/images\/urn:ard:image:[a-f0-9]+/);
        if (ard) result = ard[0] + '?w=1280';
      }
    } else failed = true;
  } catch {
    failed = true;
  }
  cacheSet(key, result, result ? 14 * 86400_000 : failed ? 3600_000 : 2 * 86400_000);
  return result ?? undefined;
}
