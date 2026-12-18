import { useState } from 'react';
import type { Notes } from '../utils/bookSync';

export function NotesEditor({ notes, save }: { notes?: Notes; save: (notes: Notes) => void }) {
  const [draft, change] = useState<Notes>(notes ?? { glossary: [], characters: [] });
  return <details><summary>Glossary & characters</summary>
    <form onSubmit={e => { e.preventDefault(); save(draft); }}>
      <h2>Glossary</h2>
      {draft.glossary.map((term, i) => <div key={i}>
        {(['original','translation'] as const).map(field => <input key={field} required placeholder={field} value={term[field]}
          onChange={e => change({ ...draft, glossary: draft.glossary.map((t,j) => i === j ? { ...t, [field]: e.target.value } : t) })}/>)}
        <button type="button" onClick={() => change({ ...draft, glossary: draft.glossary.filter((_,j) => j !== i) })}>Remove term</button>
      </div>)}
      <button type="button" onClick={() => change({ ...draft, glossary: [...draft.glossary, { original: '', translation: '' }] })}>+ Add term</button>
      <h2>Characters</h2>
      {draft.characters.map(c => <div key={c.id}>
        {(['name','translatedName','gender','pronouns'] as const).map(field => <input key={field} required={field === 'name'} placeholder={field} value={c[field]}
          onChange={e => change({ ...draft, characters: draft.characters.map(t => c.id === t.id ? { ...t, [field]: e.target.value } : t) })}/>)}
        <button type="button" onClick={() => change({ ...draft, characters: draft.characters.filter(t => t.id !== c.id) })}>Remove character</button>
      </div>)}
      <button type="button" onClick={() => change({ ...draft, characters: [...draft.characters, { id: crypto.randomUUID(), name:'', translatedName:'', gender:'', pronouns:'' }] })}>+ Add character</button>
      <button className="primary">Save for this book</button>
    </form></details>;
}
