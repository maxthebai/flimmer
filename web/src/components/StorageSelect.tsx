import { useQuery } from '@tanstack/react-query';
import { HardDrive } from 'lucide-react';
import { api, formatBytes } from '../lib/api';

export interface StorageInfo {
  id: string;
  name: string;
  path: string;
  total: number;
  free: number;
  ok: boolean;
  isDefault: boolean;
}

export function useStorages() {
  return useQuery({ queryKey: ['storages'], queryFn: () => api.get<StorageInfo[]>('/api/storages'), staleTime: 30_000 });
}

/** Dropdown for choosing a storage location. Renders nothing if there is only one. */
export default function StorageSelect({ value, onChange, label = 'Speicherort', compact }: { value?: string | null; onChange: (id: string) => void; label?: string; compact?: boolean }) {
  const q = useStorages();
  const list = q.data ?? [];
  if (list.length < 2) return null;
  const current = value ?? list.find((s) => s.isDefault)?.id ?? list[0].id;
  return (
    <label className="flex items-center gap-2 text-sm text-gray-300" title={label}>
      <HardDrive className="h-4 w-4 shrink-0 text-gray-400" />
      {!compact && <span className="hidden sm:inline">{label}</span>}
      <select className="input w-auto py-1.5" value={current} onChange={(e) => onChange(e.target.value)}>
        {list.map((s) => (
          <option key={s.id} value={s.id} disabled={!s.ok}>
            {s.name} {s.ok ? `· ${formatBytes(s.free)} frei` : '· nicht verfügbar'}
          </option>
        ))}
      </select>
    </label>
  );
}
