import { useState } from 'react';
import QRCode from 'qrcode';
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
  const [qr,setQr]=useState('');
  async function drive(file?:File){
    if(!confirm(file?'Merge this trusted file into your library, including settings and deletions? Save the new copy to Google Drive.':'Save all books and shared settings as plain text? Keep the file private.'))return;
    setBusy(true);setError('');
    try{
      const incoming=file?JSON.parse(await file.text()):undefined;
      if(file&&incoming?.format!=='lingua-sync-1')throw Error('Choose a library sync file.');
      const result=await request('library/drive','POST',{incoming});
      const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(result)],{type:'application/json'}));
      a.download=`Lingua-sync-${Date.now()}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      setError(file?'Merge saved locally. Save the new file to Drive and refresh before editing.':'Save the downloaded file to Google Drive.');
    }catch(e){setError(String(e));}finally{setBusy(false);}
  }
  const [trash,setTrash]=useState<{project:string;id:string;time:number;title?:string}[]>([]);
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
    <summary className="cursor-pointer font-semibold">Library sync · Android</summary>
    <p className="my-3">Enable sharing for one hour, scan once on Android, then press Sync Now on your phone. Pause editing until you stop sharing. Newest edits win by device time.</p>
    <fieldset disabled={busy} className="flex flex-col gap-3 items-start">
      <details><summary>Google Drive · manual file sync</summary>
        <p>Start with one file. On each device, choose the latest private sync file and save the new download to Drive. Wait for upload before switching devices. Files contain plain text.</p>
        <button disabled={!!pair} onClick={()=>drive()}>Create first sync file</button>
        <label>Merge latest file<input disabled={!!pair} type="file" accept=".json" onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void drive(file);}}/></label>
        <button onClick={()=>location.reload()}>Refresh library</button>
      </details>
      {!pair&&<button className="underline" onClick={async()=>{
        setBusy(true);setError('');
        try{const result=await request('wireless/start','POST',{id:'all',library:true});setPair(result.pair);setQr(await QRCode.toDataURL('library:'+result.pair,{width:280}));}
        catch{setError('Check private Wi-Fi and port 39471.');}finally{setBusy(false);}
      }}>Share entire library · QR</button>}
      {qr&&<><img alt="Private library pairing code" src={qr}/><p>Keep private. Anyone with this code can read and edit all books while sharing is enabled. Rescan after an address change.</p><code className="break-all select-all">library:{pair}</code></>}
      <button onClick={async()=>{try{await request('wireless/forget','POST',{});location.reload();}catch(e){setError(String(e));}}}>Stop and forget all phones</button>
      <button onClick={async()=>{try{const items=await request('library/trash','POST',{});setTrash(items.filter((t:{title:string})=>t.title));setError(items.some((t:{title:string})=>t.title)?'':'No deleted chapters available.');}catch(e){setError(String(e));}}}>Recycle bin · 30 days</button>
      {trash.map(t=><button key={t.project+'/'+t.id} onClick={async()=>{try{await request('library/trash','POST',t);location.reload();}catch{setError('Unable to restore. Check the book and chapter ID.');}}}>Restore {t.title} · {new Date(t.time).toLocaleDateString()}</button>)}
    </fieldset>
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
      {pair && !qr && <p className="break-all">Keep this code private. Paste it in Android Book sync. Anyone with it can read and edit this book for one hour. Leave this screen open and stop sync before editing. <code className="select-all">{pair}</code></p>}
      <label>Import from phone <input type="file" accept=".json" onChange={e => {
        const file = e.target.files?.[0]; e.target.value = ''; if (file) void transfer(file);
      }}/></label>
    </fieldset>
    <p role="status">{busy ? 'Syncing…' : error}</p>
  </details>;
}
