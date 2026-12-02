import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import clsx from 'clsx';
import {
  Compass,
  Film,
  Tv,
  Library,
  Download,
  Disc3,
  BookOpen,
  Settings,
  Search,
  Menu,
  X,
  LogOut,
  ArrowLeft,
  Radio,
} from 'lucide-react';
import { api } from '../lib/api';
import type { DownloadItem } from '../lib/types';
import { isTV, focusFirst } from '../lib/tv';

const NAV = [
  { to: '/', label: 'Entdecken', icon: Compass, end: true },
  { to: '/filme', label: 'Filme', icon: Film },
  { to: '/serien', label: 'Serien', icon: Tv },
  { to: '/live', label: 'Live-TV', icon: Radio },
  { to: '/bibliothek', label: 'Bibliothek', icon: Library },
  { to: '/downloads', label: 'Downloads', icon: Download, badge: 'downloads' },
  { to: '/import', label: 'ARM & Import', icon: Disc3, badge: 'imports' },
  { to: '/buecherei', label: 'Bücherei', icon: BookOpen },
];

function useBadges() {
  const dl = useQuery({
    queryKey: ['downloads'],
    queryFn: () => api.get<DownloadItem[]>('/api/downloads'),
    refetchInterval: 5000,
    staleTime: 2000,
  });
  const im = useQuery({
    queryKey: ['imports'],
    queryFn: () => api.get<{ items: { status: string }[] }>('/api/imports'),
    refetchInterval: 10000,
    staleTime: 3000,
  });
  return {
    downloads: dl.data?.filter((d) => d.status === 'queued' || d.status === 'downloading').length ?? 0,
    imports: im.data?.items.filter((i) => i.status === 'review').length ?? 0,
  };
}

function NavItems({ onClick }: { onClick?: () => void }) {
  const badges = useBadges();
  return (
    <nav className="flex flex-1 flex-col gap-1 px-3">
      {NAV.map(({ to, label, icon: Icon, end, badge }) => {
        const count = badge ? badges[badge as keyof typeof badges] : 0;
        return (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onClick}
            className={({ isActive }) =>
              clsx(
                'group flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition',
                isActive
                  ? 'bg-gradient-to-br from-indigo-600 to-purple-600 text-white shadow-lg shadow-indigo-900/30'
                  : 'text-gray-300 hover:bg-gray-700/60 hover:text-white',
              )
            }
          >
            <Icon className="h-5 w-5 shrink-0" />
            <span className="flex-1">{label}</span>
            {count > 0 && <span className="rounded-full bg-indigo-500 px-2 py-0.5 text-xs font-semibold text-white">{count}</span>}
          </NavLink>
        );
      })}
      <div className="mt-auto pb-4">
        <NavLink
          to="/einstellungen"
          onClick={onClick}
          className={({ isActive }) =>
            clsx(
              'flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium transition',
              isActive ? 'bg-gradient-to-br from-indigo-600 to-purple-600 text-white' : 'text-gray-300 hover:bg-gray-700/60 hover:text-white',
            )
          }
        >
          <Settings className="h-5 w-5" />
          Einstellungen
        </NavLink>
      </div>
    </nav>
  );
}

function Logo() {
  return (
    <div className="flex items-center gap-2.5 px-6 py-5">
      <img src="/logo.svg" alt="" className="h-9 w-9" />
      <span className="bg-gradient-to-r from-indigo-300 to-purple-300 bg-clip-text text-2xl font-extrabold tracking-tight text-transparent">Flimmer</span>
    </div>
  );
}

function SearchBox() {
  const nav = useNavigate();
  const loc = useLocation();
  const [params] = useSearchParams();
  const [q, setQ] = useState(loc.pathname === '/suche' ? params.get('q') ?? '' : '');
  const t = useRef<number>();
  useEffect(() => {
    if (loc.pathname !== '/suche') setQ('');
  }, [loc.pathname]);
  const go = (v: string) => {
    window.clearTimeout(t.current);
    t.current = window.setTimeout(() => {
      if (v.trim().length >= 2) nav(`/suche?q=${encodeURIComponent(v.trim())}`, { replace: loc.pathname === '/suche' });
    }, 400);
  };
  return (
    <div className="relative flex-1">
      <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-gray-400" />
      <input
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          go(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && q.trim().length >= 2) nav(`/suche?q=${encodeURIComponent(q.trim())}`);
        }}
        placeholder="Filme, Serien & Sendungen suchen"
        className="w-full rounded-full border border-gray-600 bg-gray-900/70 py-2 pl-10 pr-4 text-sm text-white placeholder-gray-400 backdrop-blur focus:border-gray-500 focus:outline-none focus:ring-0"
      />
    </div>
  );
}

export default function Layout() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  const auth = useQuery({ queryKey: ['auth'], queryFn: () => api.get<{ required: boolean }>('/api/auth/status'), staleTime: Infinity });

  useEffect(() => {
    const h = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', h, { passive: true });
    return () => window.removeEventListener('scroll', h);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (isTV) {
      const t = setTimeout(focusFirst, 600);
      return () => clearTimeout(t);
    }
  }, [loc.pathname]);

  const logout = async () => {
    await api.post('/api/auth/logout');
    location.reload();
  };

  return (
    <div className="min-h-screen">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-gray-800 bg-gray-900 lg:flex">
        <Logo />
        <NavItems />
      </aside>

      {/* mobile drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-72 flex-col bg-gray-900 shadow-2xl">
            <div className="flex items-center justify-between pr-3">
              <Logo />
              <button className="btn-ghost p-2" onClick={() => setOpen(false)} aria-label="Menü schließen">
                <X className="h-5 w-5" />
              </button>
            </div>
            <NavItems onClick={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-64">
        <header
          className={clsx(
            'sticky top-0 z-20 flex items-center gap-3 px-4 py-3 transition-colors duration-300 sm:px-8',
            scrolled ? 'bg-gray-900/90 backdrop-blur-md' : 'bg-transparent',
          )}
          style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top))' }}
        >
          <button className="btn-ghost p-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Menü">
            <Menu className="h-6 w-6" />
          </button>
          {loc.pathname.startsWith('/titel/') && (
            <button className="btn-ghost hidden p-2 sm:inline-flex" onClick={() => nav(-1)} aria-label="Zurück">
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <SearchBox />
          {auth.data?.required && !isTV && (
            <button className="btn-ghost p-2" onClick={logout} title="Abmelden">
              <LogOut className="h-5 w-5" />
            </button>
          )}
        </header>
        <main className="px-4 pb-24 sm:px-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
