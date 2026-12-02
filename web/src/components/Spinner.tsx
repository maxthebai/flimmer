import clsx from 'clsx';

export default function Spinner({ full, className }: { full?: boolean; className?: string }) {
  const s = (
    <svg className={clsx('h-8 w-8 animate-spin text-indigo-500', className)} viewBox="0 0 24 24" fill="none">
      <circle className="opacity-20" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-90" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
  if (!full) return s;
  return <div className="flex min-h-[50vh] w-full items-center justify-center">{s}</div>;
}
