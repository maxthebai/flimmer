import { parse } from 'node-html-parser';
import { cacheGet, cacheSet } from './db.js';
import { fetchWithTimeout } from './http.js';
import { getSettings } from './settings.js';

/**
 * WinBIAP WebOPAC (Stadtbücherei Langenau).
 *
 * The search URL format follows the open-source libopac client (WinBiap.java):
 * search.aspx?data=<base64("cmd=5&amp;sC=c_0=1%%m_0=1%%f_0=<field>%%o_0=8%%v_0=<value>&amp;Sort=Autor")>
 *
 * NOTE: The Langenau OPAC is protected by a bot-detection challenge. We never try to solve or
 * bypass it. Live results only work if the server is let through (e.g. allowlisted by the library);
 * otherwise we report "blocked" and the UI offers a deep link the user opens in their own browser.
 */

const FIELD = { free: '2', title: '12', author: '3', category: '42' } as const;

export type OpacMedia = 'all' | 'dvd' | 'bluray';

/**
 * Builds a WinBIAP search URL. Conditions are AND-combined.
 *
 * Media filter: if the library's "Medienart" IDs are configured (field 42, from the
 * dropdown in the OPAC's extended search), they are used. Otherwise we add a free-text
 * condition "DVD" / "Blu-ray", which matches the format line ("2026. - DVD",
 * "2 Blu-Rays") and keywords like "DVD für Kinder" in the Langenau catalogue.
 */
export function opacSearchUrl(query: string, media: OpacMedia = getSettings().opacDefaultMedia) {
  const s = getSettings();
  const conds: string[] = [];
  const add = (field: string, op: string, value: string) => {
    const i = conds.length;
    conds.push(`c_${i}=1%%m_${i}=1%%f_${i}=${field}%%o_${i}=${op}%%v_${i}=${value}`);
  };
  add(FIELD.title, '8', query);
  if (media === 'dvd') {
    if (s.opacCategoryDvd) add(FIELD.category, '1', s.opacCategoryDvd);
    else add(FIELD.free, '8', 'DVD');
  } else if (media === 'bluray') {
    if (s.opacCategoryBluray) add(FIELD.category, '1', s.opacCategoryBluray);
    else add(FIELD.free, '8', 'Blu-ray');
  }
  const text = `cmd=5&amp;sC=${conds.join('++')}&amp;Sort=Autor`;
  const data = Buffer.from(text, 'utf8').toString('base64');
  return `${s.opacUrl}/search.aspx?data=${encodeURIComponent(data)}`;
}

/** Detect the medium from the result text (format line, keywords, shelf mark like "DV0" / "BR12"). */
export function detectMedia(text: string): 'dvd' | 'bluray' | 'other' {
  if (/blu-?ray|\bBR\d/i.test(text)) return 'bluray';
  if (/\bdvd\b|\bDV\d/i.test(text)) return 'dvd';
  return 'other';
}

export interface OpacHit {
  id?: string;
  title: string;
  author?: string;
  addition?: string;
  description?: string;
  cover?: string;
  isDvd: boolean;
  media: 'dvd' | 'bluray' | 'other';
  status: 'available' | 'lent' | 'partly' | 'unknown';
  link: string;
}

export interface OpacResult {
  status: 'ok' | 'blocked' | 'error';
  searchUrl: string;
  hits: OpacHit[];
  total?: number;
  message?: string;
}

function looksBlocked(html: string, finalUrl: string) {
  return /\/challenge/.test(finalUrl) || /Bot Detection|capjs|bunkerweb/i.test(html.slice(0, 20000));
}

export async function opacSearch(query: string, media: OpacMedia = getSettings().opacDefaultMedia): Promise<OpacResult> {
  const searchUrl = opacSearchUrl(query, media);
  const ck = `opac:${media}:` + query.toLowerCase();
  const hit = cacheGet<OpacResult>(ck);
  if (hit) return hit;
  let result: OpacResult;
  try {
    const res = await fetchWithTimeout(searchUrl, { redirect: 'follow' }, 12000);
    const html = await res.text();
    if (looksBlocked(html, res.url)) {
      result = {
        status: 'blocked',
        searchUrl,
        hits: [],
        message: 'Der WebOPAC verlangt eine Bot-Prüfung. Öffne die Suche im Browser – Flimmer umgeht diesen Schutz nicht.',
      };
      cacheSet(ck, result, 30 * 60_000);
      return result;
    }
    const parsed = parseResults(html, getSettings().opacUrl);
    // double-check on our side, in case the free-text condition matched too broadly
    if (media !== 'all') parsed.hits = parsed.hits.filter((h) => h.media === media || h.media === 'other');
    result = { status: 'ok', searchUrl, ...parsed };
    cacheSet(ck, result, 60 * 60_000);
  } catch (err) {
    result = { status: 'error', searchUrl, hits: [], message: (err as Error).message };
    cacheSet(ck, result, 5 * 60_000);
  }
  return result;
}

export function parseResults(html: string, base: string): { hits: OpacHit[]; total: number } {
  const doc = parse(html);
  if (/Keine Treffer gefunden/i.test(doc.querySelector('.alert h4')?.text ?? '')) return { hits: [], total: 0 };
  const total = Number((doc.querySelector('.ResultHeader')?.text ?? '').match(/(\d+)\s*Treffer/)?.[1] ?? 0);
  const hits: OpacHit[] = [];
  for (const item of doc.querySelectorAll('#listview .ResultItem')) {
    const cover = item.querySelector('.coverWrapper input, .coverWrapper img');
    const grp = cover?.getAttribute('grp') ?? '';
    const desc = item.querySelector('.smallDescription')?.text.trim() ?? '';
    const href = item.querySelector('a[href*="detail.aspx"]')?.getAttribute('href') ?? '';
    const statusEl = item.querySelector('.mediaStatus');
    let status: OpacHit['status'] = 'unknown';
    if (statusEl?.classList.contains('StatusAvailable')) status = 'available';
    else if (statusEl?.classList.contains('StatusNotAvailable')) status = 'lent';
    else if (statusEl) status = 'partly';
    let coverUrl = cover?.getAttribute('data-src') ?? cover?.getAttribute('src') ?? undefined;
    if (coverUrl && /empty\.gif|leer\.gif/.test(coverUrl)) coverUrl = undefined;
    let id: string | undefined;
    const data = href.match(/data=([^&-]+)/)?.[1];
    if (data) {
      try {
        id = Buffer.from(decodeURIComponent(data), 'base64').toString('utf8').match(/CatalogueId=(\d+)/)?.[1];
      } catch {
        /* ignore */
      }
    }
    hits.push({
      id,
      title: item.querySelector('.title')?.text.trim() ?? '',
      author: item.querySelector('.autor')?.text.trim() || undefined,
      addition: item.querySelector('.titleZusatz')?.text.trim() || undefined,
      description: desc || undefined,
      cover: coverUrl ? new URL(coverUrl, base + '/').toString() : undefined,
      isDvd: /dvd|blu-?ray/i.test(grp + ' ' + desc),
      media: detectMedia(grp + ' ' + desc + ' ' + item.text),
      status,
      link: href ? new URL(href, base + '/').toString() : base,
    });
  }
  return { hits, total: total || hits.length };
}
