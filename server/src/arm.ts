import { db, now } from './db.js';
import { fetchJson } from './http.js';
import { getSettings } from './settings.js';

export interface ArmJob {
  id: string;
  title: string;
  year?: string;
  status: string;
  stage?: string;
  progress?: number;
  eta?: string;
  discType?: string;
  videoType?: string;
  poster?: string;
  label?: string;
  device?: string;
  started?: string;
  titles?: number;
}

let last: { at: number; data: { online: boolean; jobs: ArmJob[]; name?: string; error?: string } } | null = null;

const clean = (v: unknown) => (v === undefined || v === null || v === 'None' || v === '' ? undefined : String(v));

/** Active ARM jobs (the joblist endpoint does not require login). */
export async function armStatus() {
  const s = getSettings();
  if (!s.armUrl) return { configured: false, online: false, jobs: [] as ArmJob[] };
  if (last && Date.now() - last.at < 3000) return { configured: true, ...last.data };
  try {
    const r = await fetchJson<any>(`${s.armUrl}/json?mode=joblist`, {}, 6000);
    const jobs: ArmJob[] = Object.values(r.results ?? {}).map((j: any) => ({
      id: String(j.job_id),
      title: clean(j.title) ?? clean(j.label) ?? 'Unbekannte Disc',
      year: clean(j.year),
      status: clean(j.status) ?? 'unknown',
      stage: clean(j.stage),
      progress: j.progress_round !== undefined && j.progress_round !== '' ? Number(j.progress_round) : j.progress ? Number(j.progress) : undefined,
      eta: clean(j.eta),
      discType: clean(j.disctype),
      videoType: clean(j.video_type),
      poster: clean(j.poster_url),
      label: clean(j.label),
      device: clean(j.devpath),
      started: clean(j.start_time),
      titles: j.no_of_titles ? Number(j.no_of_titles) : undefined,
    }));
    last = { at: Date.now(), data: { online: true, jobs, name: r.arm_name } };
  } catch (err) {
    last = { at: Date.now(), data: { online: false, jobs: [], error: (err as Error).message } };
  }
  return { configured: true, ...last.data };
}

export function armEvents(limit = 20) {
  return db.prepare('SELECT * FROM arm_events ORDER BY id DESC LIMIT ?').all(limit);
}

export function addArmEvent(title: string, message: string, type = 'info') {
  db.prepare('INSERT INTO arm_events (title, message, type, created) VALUES (?,?,?,?)').run(title, message, type, now());
  db.prepare('DELETE FROM arm_events WHERE id NOT IN (SELECT id FROM arm_events ORDER BY id DESC LIMIT 200)').run();
}
