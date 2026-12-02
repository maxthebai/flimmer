import { ReactNode, useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, ArrowRightCircle } from 'lucide-react';
import TitleCard, { CardSkeleton } from './TitleCard';
import type { Title } from '../lib/types';

interface Props {
  title: string;
  link?: string;
  items?: (Title & { progress?: { position: number; duration: number } })[];
  loading?: boolean;
  empty?: ReactNode;
}

export default function Slider({ title, link, items, loading, empty }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (dir: number) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * el.clientWidth * 0.85, behavior: 'smooth' });
  };
  if (!loading && items && items.length === 0 && !empty) return null;
  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center justify-between">
        {link ? (
          <Link to={link} className="slider-title">
            <span>{title}</span>
            <ArrowRightCircle className="h-5 w-5 text-gray-400" />
          </Link>
        ) : (
          <h2 className="slider-title">{title}</h2>
        )}
        <div className="tv-hide hidden gap-1 sm:flex">
          <button className="btn-ghost p-1.5" onClick={() => scroll(-1)} aria-label="Zurück">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button className="btn-ghost p-1.5" onClick={() => scroll(1)} aria-label="Weiter">
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>
      </div>
      {!loading && items?.length === 0 ? (
        <div className="card p-6 text-sm text-gray-400">{empty}</div>
      ) : (
        <div ref={ref} className="scrollbar-none -mx-4 -my-4 flex snap-x gap-4 overflow-x-auto px-4 py-4 sm:-mx-3 sm:px-3">
          {loading || !items
            ? Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="w-36 shrink-0 sm:w-40 md:w-44">
                  <CardSkeleton />
                </div>
              ))
            : items.map((t) => (
                <div key={t.key} className="w-36 shrink-0 snap-start sm:w-40 md:w-44">
                  <TitleCard t={t} />
                </div>
              ))}
        </div>
      )}
    </section>
  );
}

export function Grid({ items, loading }: { items?: Title[]; loading?: boolean }) {
  return (
    <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7">
      {items?.map((t) => (
        <li key={t.key}>
          <TitleCard t={t} />
        </li>
      ))}
      {loading &&
        Array.from({ length: 12 }, (_, i) => (
          <li key={'s' + i}>
            <CardSkeleton />
          </li>
        ))}
    </ul>
  );
}
