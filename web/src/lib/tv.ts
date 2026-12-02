/**
 * TV-Modus für die Fire-TV-App: Steuerung per Fernbedienung (D-Pad) mit räumlicher Navigation,
 * große Fokusrahmen und feste Layout-Breite.
 */

declare global {
  interface Window {
    FlimmerTV?: {
      changeServer: () => void;
      keepScreenOn: (on: boolean) => void;
      version: () => string;
      openExternal: (url: string) => void;
    };
  }
}

function detect() {
  try {
    if (new URLSearchParams(location.search).get('tv') === '1') localStorage.setItem('flimmer.tv', '1');
    if (new URLSearchParams(location.search).get('tv') === '0') localStorage.removeItem('flimmer.tv');
    return navigator.userAgent.includes('FlimmerTV') || localStorage.getItem('flimmer.tv') === '1';
  } catch {
    return navigator.userAgent.includes('FlimmerTV');
  }
}

export const isTV = detect();

const FOCUSABLE = 'a[href], button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea, [tabindex]:not([tabindex="-1"])';

function isVisible(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
}

type Dir = 'up' | 'down' | 'left' | 'right';

function best(from: HTMLElement, dir: Dir, scope: ParentNode): HTMLElement | null {
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let winner: HTMLElement | null = null;
  let winnerScore = Infinity;
  for (const el of Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE))) {
    if (el === from || from.contains(el) || !isVisible(el)) continue;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let primary: number;
    let secondary: number;
    let overlap: number;
    if (dir === 'right' || dir === 'left') {
      primary = dir === 'right' ? r.left - a.right : a.left - r.right;
      if (primary < -a.width / 2) continue;
      overlap = Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top);
      secondary = overlap > 0 ? 0 : Math.abs(cy - ay);
    } else {
      primary = dir === 'down' ? r.top - a.bottom : a.top - r.bottom;
      if (primary < -a.height / 2) continue;
      overlap = Math.min(a.right, r.right) - Math.max(a.left, r.left);
      secondary = overlap > 0 ? Math.abs(cx - ax) * 0.3 : Math.abs(cx - ax);
    }
    const score = Math.max(0, primary) + secondary * 2.5;
    if (score < winnerScore) {
      winnerScore = score;
      winner = el;
    }
  }
  return winner;
}

export function focusEl(el: HTMLElement | null) {
  if (!el) return false;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  // keep rows readable: scroll a bit more so the row title stays visible
  const r = el.getBoundingClientRect();
  if (r.top < 90) window.scrollBy({ top: r.top - 110, behavior: 'smooth' });
  return true;
}

/** Focus the first sensible element in the main content (after navigation). */
export function focusFirst() {
  const main = document.querySelector<HTMLElement>('[data-tv-autofocus]') ?? document.querySelector<HTMLElement>('main');
  if (!main) return;
  const el = Array.from(main.querySelectorAll<HTMLElement>(FOCUSABLE)).find(isVisible);
  if (el) focusEl(el);
}

function onKeyDown(e: KeyEvent) {
  if (document.querySelector('[data-tv-player]')) return; // the player handles its own keys
  const map: Record<string, Dir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
  const dir = map[e.key];
  if (!dir) return;
  const active = document.activeElement as HTMLElement | null;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
    const inp = active as HTMLInputElement;
    const atStart = (inp.selectionStart ?? 0) === 0;
    const atEnd = (inp.selectionEnd ?? 0) >= (inp.value?.length ?? 0);
    if ((dir === 'left' && !atStart) || (dir === 'right' && !atEnd)) return; // move the caret
  }
  const scope = document.querySelector<HTMLElement>('[data-tv-scope]') ?? document;
  if (!active || active === document.body || !isVisible(active)) {
    e.preventDefault();
    focusFirst();
    return;
  }
  const next = best(active, dir, scope);
  e.preventDefault();
  if (next) focusEl(next);
  else if (dir === 'up') window.scrollTo({ top: 0, behavior: 'smooth' });
}

type KeyEvent = KeyboardEvent;

export function initTV() {
  if (!isTV) return;
  document.documentElement.classList.add('tv');
  // fixed CSS width -> desktop layout with sidebar, scaled to the TV
  let meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'viewport';
    document.head.appendChild(meta);
  }
  meta.content = 'width=1280, user-scalable=no';
  window.addEventListener('keydown', onKeyDown, true);
  // focus something on start
  setTimeout(focusFirst, 800);
}
