import type { Chapter, Project, Character, GlossaryEntry } from '../types';

export type Notes = { glossary: GlossaryEntry[]; characters: Character[] };
export type Book = { format: 'lingua-1'; project: Project; chapters: Chapter[]; notes?: Notes };
export function cleanNotes(notes: Notes): Notes {
  const str = (s: unknown) => { if (typeof s !== 'string') throw Error('Invalid book notes'); return s; };
  return {
    glossary: notes.glossary.map(t => ({ original: str(t.original), translation: str(t.translation) })),
    characters: notes.characters.map(c => ({ id: str(c.id), name: str(c.name), translatedName: str(c.translatedName), gender: str(c.gender), pronouns: str(c.pronouns) })),
  };
}
const validId = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(id);

// Explicit fields keep device settings, credentials and local cover paths out of transfers.
export function book(project: Project, rows: Chapter[]): Book {
  if (!project || !validId(project.id) || typeof project.name !== 'string' || !project.name.trim() ||
      !Array.isArray(rows) || !rows.length) throw Error('Choose a nonempty Lingua Scripter book.');
  const ids = new Set<string>();
  const chapters = rows.map(c => {
    if (!c || !validId(c.id) || ids.has(c.id) || c.projectId !== project.id ||
        typeof c.originalText !== 'string' || typeof c.translatedText !== 'string' ||
        typeof c.title !== 'string' || !Number.isSafeInteger(c.updatedAt) || !Number.isSafeInteger(c.createdAt) ||
        !Number.isSafeInteger(c.chapterNumber)) throw Error('Invalid or duplicate chapter in book.');
    ids.add(c.id);
    const { id, projectId, title, chapterNumber, originalText, translatedText, createdAt, updatedAt } = c;
    return { id, projectId, title, chapterNumber, originalText, translatedText, createdAt, updatedAt };
  }).sort((a, b) => a.chapterNumber - b.chapterNumber);
  const last = chapters.find(c => c.id === project.lastChapterId) ?? chapters[0];
  const { id, name, createdAt, updatedAt } = project;
  if (!Number.isSafeInteger(createdAt) || !Number.isSafeInteger(updatedAt)) throw Error('Invalid book dates.');
  return { format: 'lingua-1', project: { id, name, createdAt, updatedAt,
    lastChapterId: last.id, lastChapterTitle: last.title }, chapters };
}

export function decode(text: string) {
  const data = JSON.parse(text);
  if (data?.format !== 'lingua-1') throw Error('Choose a file made with Book sync.');
  const result = book(data.project, data.chapters);
  if (data.notes) result.notes = cleanNotes(data.notes);
  return result;
}

export function merge(local: Chapter[], incoming: Book) {
  const rows = new Map(local.map(c => [c.id, c]));
  for (const c of incoming.chapters) {
    const old = rows.get(c.id);
    if (old && old.updatedAt === c.updatedAt && (old.title !== c.title || old.originalText !== c.originalText ||
        old.translatedText !== c.translatedText)) throw Error(`Conflicting versions of ${c.title}. Save one again before syncing.`);
    if (!old || old.updatedAt < c.updatedAt) rows.set(c.id, c);
  }
  const result = book(incoming.project, [...rows.values()]);
  if (incoming.notes) result.notes = cleanNotes(incoming.notes);
  return result;
}

export function download(data: Book) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  a.download = `${data.project.name}.lingua.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

export const confirmSync = (data: Book) => window.confirm(`Sync “${data.project.name}” (${data.chapters.length} chapters)? Newer edits win by device time. This adopts the incoming reading position and keeps extra chapters. ${data.notes ? 'Incoming glossary and characters replace local entries.' : ''} Back up first if both copies changed.`);
