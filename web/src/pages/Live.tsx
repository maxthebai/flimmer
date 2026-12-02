import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Radio, Play } from 'lucide-react';
import { api } from '../lib/api';
import Spinner from '../components/Spinner';

const COLORS = ['from-blue-700 to-indigo-900', 'from-orange-600 to-red-900', 'from-emerald-600 to-teal-900', 'from-fuchsia-600 to-purple-900', 'from-sky-600 to-blue-900', 'from-amber-500 to-orange-900'];

export default function LivePage() {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['live'], queryFn: () => api.get<{ id: string; name: string; url: string; logo?: string }[]>('/api/live') });
  if (q.isLoading) return <Spinner full />;
  return (
    <div className="pt-2">
      <h1 className="mb-1 mt-2 text-2xl font-bold sm:text-3xl">Live-TV</h1>
      <p className="mb-6 text-sm text-gray-400">Die Livestreams der öffentlich-rechtlichen Sender. Die Senderliste kannst du in den Einstellungen anpassen.</p>
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {(q.data ?? []).map((c, i) => (
          <li key={c.id}>
            <button
              onClick={() => nav(`/play?src=${encodeURIComponent('live:' + c.id)}`)}
              className={`group relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br ${COLORS[i % COLORS.length]} shadow ring-1 ring-gray-700 transition duration-300 hover:scale-105 hover:ring-gray-500`}
            >
              {c.logo ? <img src={c.logo} alt="" className="max-h-12 max-w-[60%]" /> : <span className="text-xl font-extrabold text-white drop-shadow">{c.name}</span>}
              <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                <Radio className="h-3 w-3" /> Live
              </span>
              <span className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
                <Play className="h-10 w-10 fill-white text-white" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
