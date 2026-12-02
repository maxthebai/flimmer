import { useEffect, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from './lib/api';
import Layout from './components/Layout';
import Discover from './pages/Discover';
import Browse from './pages/Browse';
import Search from './pages/Search';
import TitlePage from './pages/TitlePage';
import Player from './pages/Player';
import LibraryPage from './pages/Library';
import Downloads from './pages/Downloads';
import ImportPage from './pages/Import';
import Buecherei from './pages/Buecherei';
import SettingsPage from './pages/Settings';
import Login from './pages/Login';
import RowPage from './pages/RowPage';
import LivePage from './pages/Live';
import Spinner from './components/Spinner';

export default function App() {
  const qc = useQueryClient();
  const auth = useQuery({
    queryKey: ['auth'],
    queryFn: () => api.get<{ required: boolean; loggedIn: boolean }>('/api/auth/status'),
    staleTime: Infinity,
  });
  const [, force] = useState(0);
  useEffect(() => {
    const h = () => {
      qc.setQueryData(['auth'], { required: true, loggedIn: false });
      force((x) => x + 1);
    };
    window.addEventListener('flimmer:unauthorized', h);
    return () => window.removeEventListener('flimmer:unauthorized', h);
  }, [qc]);

  if (auth.isLoading) return <Spinner full />;
  if (auth.data?.required && !auth.data.loggedIn) return <Login />;

  return (
    <Routes>
      <Route path="/play" element={<Player />} />
      <Route element={<Layout />}>
        <Route path="/" element={<Discover />} />
        <Route path="/filme" element={<Browse kind="movies" />} />
        <Route path="/serien" element={<Browse kind="series" />} />
        <Route path="/reihe/:id" element={<RowPage />} />
        <Route path="/suche" element={<Search />} />
        <Route path="/titel/:key" element={<TitlePage />} />
        <Route path="/live" element={<LivePage />} />
        <Route path="/bibliothek" element={<LibraryPage />} />
        <Route path="/downloads" element={<Downloads />} />
        <Route path="/import" element={<ImportPage />} />
        <Route path="/buecherei" element={<Buecherei />} />
        <Route path="/einstellungen" element={<SettingsPage />} />
        <Route path="*" element={<div className="p-8 text-gray-400">Seite nicht gefunden.</div>} />
      </Route>
    </Routes>
  );
}
