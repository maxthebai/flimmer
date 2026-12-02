import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { api } from '../lib/api';

export default function Login() {
  const qc = useQueryClient();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-gray-900 via-indigo-950 to-gray-900 p-4">
      <form
        className="card w-full max-w-sm p-8"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setErr('');
          try {
            await api.post('/api/auth/login', { password: pw });
            await qc.invalidateQueries();
            qc.setQueryData(['auth'], { required: true, loggedIn: true });
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="mb-6 flex flex-col items-center">
          <img src="/logo.svg" alt="" className="h-14 w-14" />
          <h1 className="mt-3 bg-gradient-to-r from-indigo-300 to-purple-300 bg-clip-text text-3xl font-extrabold text-transparent">Flimmer</h1>
        </div>
        <label className="label">Passwort</label>
        <input className="input" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" />
        {err && <p className="mt-2 text-sm text-red-400">{err}</p>}
        <button className="btn-primary mt-5 w-full" disabled={busy}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Anmelden
        </button>
      </form>
    </div>
  );
}
