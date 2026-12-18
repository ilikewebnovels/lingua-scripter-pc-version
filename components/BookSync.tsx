import { useState } from 'react';
import type { Project, Chapter } from '../types';
import { book, merge, decode, download, confirmSync } from '../utils/bookSync';

async function request(path: string, method = 'GET', data?: unknown) {
  const res = await fetch('/api/' + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  if (!res.ok) throw Error(res.status === 409 ? 'Book changed. Retry sync.' : `Book sync failed (${res.status}). Try again.`);
  return res.json();
}

export default function BookSync({ projects }: { projects: Project[] }) {
  const [selected, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pair, setPair] = useState('');
  async function transfer(file?: File) {
    setBusy(true);
    setError('');
    try {
      const incoming = file && decode(await file.text());
      const project = projects.find(p => p.id === (incoming?.project.id ?? selected));
      if (incoming && !confirmSync(incoming)) return;
      const rows: Chapter[] = project ? await request(`chapters/project/${project.id}`) : [];
      if (!incoming) {
        if (project) {
          const [terms, people] = await Promise.all([request('glossaries/all'), request('characters/all')]);
          download({ ...book(project, rows), notes: { glossary: terms[project.id] ?? [], characters: people[project.id] ?? [] } });
        }
        return;
      }
      const result = merge(rows, incoming);
      const { id, lastChapterId, lastChapterTitle } = result.project;
      if (!project) await request('projects', 'POST', result.project);
      await request(`chapters/sync/${id}`, 'POST', {
        versions: rows.map(c => [c.id, c.updatedAt]), chapters: result.chapters,
      });
      if (result.notes) {
        await request(`glossaries/${id}`, 'PUT', result.notes.glossary);
        await request(`characters/${id}`, 'PUT', result.notes.characters);
      }
      await request(`projects/${id}`, 'PUT', { lastChapterId, lastChapterTitle });
      location.reload();
    } catch (e) { setError(String(e)); } finally { setBusy(false); }
  }
  return <details className="ml-10 mt-4 text-sm text-[var(--text-primary)]">
    <summary className="cursor-pointer font-semibold">Book sync · Android</summary>
    <p className="my-3">Transfer one book and its reading position. Files contain plain text. No settings or API keys.</p>
    <fieldset disabled={busy} className="flex flex-wrap items-center gap-3">
      <select disabled={!!pair} className="bg-[var(--bg-tertiary)] p-2 max-w-full" value={selected} onChange={e => select(e.target.value)}>
        <option value="">Choose a book</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <button disabled={!selected} className="underline disabled:opacity-50" onClick={() => transfer()}>Export to phone</button>
      <button disabled={!selected && !pair} className="underline" onClick={async () => {
        setBusy(true); setError('');
        try {
          const result = await request(pair ? 'wireless/stop' : 'wireless/start', 'POST', { id: selected });
          setPair(result.pair || '');
          if (result.stopped) location.reload();
        } catch { setError('Check your private network, selected book and port 39471.'); }
        finally { setBusy(false); }
      }}>{pair ? 'Stop Wi-Fi sync & refresh' : 'Enable Wi-Fi sync for 1 hour'}</button>
      {pair && <p className="break-all">Keep this code private. Paste it in Android Book sync. Anyone with it can read and edit this book for one hour. Leave this screen open and stop sync before editing. <code className="select-all">{pair}</code></p>}
      <label>Import from phone <input type="file" accept=".json" onChange={e => {
        const file = e.target.files?.[0]; e.target.value = ''; if (file) void transfer(file);
      }}/></label>
    </fieldset>
    <p role="status">{busy ? 'Syncing…' : error}</p>
  </details>;
}
