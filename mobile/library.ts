import { openDB, type DBSchema } from 'idb';
import type { Project, Chapter } from '../types';
import { book, merge, type Book, type Notes } from '../utils/bookSync';

export interface ShelfEntry extends Project {
  notes?: Notes;
  contents: { id: string; title: string }[];
  opened: number;
}
interface Library extends DBSchema {
  shelf: { key: string; value: ShelfEntry };
  chapters: { key: [string, string]; value: Chapter };
}
const database = openDB<Library>('lingua-reader', 1, {
  upgrade(db) {
    db.createObjectStore('shelf', { keyPath: 'id' });
    db.createObjectStore('chapters', { keyPath: ['projectId', 'id'] });
  },
});
export async function list() {
  return (await (await database).getAll('shelf')).sort((a, b) => b.opened - a.opened);
}
const range = (id: string) => IDBKeyRange.bound([id, ''], [id, '\uffff']);

export async function store(incoming: Book) {
  const tx = (await database).transaction(['shelf', 'chapters'], 'readwrite');
  const chapters = tx.objectStore('chapters');
  const result = merge(await chapters.getAll(range(incoming.project.id)), incoming);
  const notes = result.notes ?? (await tx.objectStore('shelf').get(result.project.id))?.notes;
  const entry = { ...result.project, notes, opened: Date.now(), contents: result.chapters.map(({ id, title }) => ({ id, title })) };
  await Promise.all([tx.done, tx.objectStore('shelf').put(entry), ...result.chapters.map(c => chapters.put(c))]);
  return entry;
}
export async function snapshot(entry: ShelfEntry) {
  return { ...book(entry, await (await database).getAll('chapters', range(entry.id))), notes: entry.notes };
}
export async function saveNotes(entry: ShelfEntry, notes: Notes) {
  const updated = { ...entry, notes };
  await (await database).put('shelf', updated);
  return updated;
}
export async function batchRows(entry: ShelfEntry, start: number, count: number) {
  const db = await database;
  const rows: Chapter[] = [];
  for (let i = start; i < entry.contents.length && rows.length < count; i++) {
    const row = await db.get('chapters', [entry.id, entry.contents[i].id]);
    if (row?.originalText.trim() && !row.translatedText.trim()) rows.push(row);
  }
  return rows;
}
export type BatchResult = Pick<Chapter, 'projectId'|'id'|'updatedAt'> & { text: string };
export async function applyBatch(result: BatchResult) {
  const tx = (await database).transaction('chapters', 'readwrite');
  const row = await tx.store.get([result.projectId, result.id]);
  if (!row || row.updatedAt !== result.updatedAt || row.translatedText.trim()) return;
  const updated = { ...row, translatedText: result.text, updatedAt: Math.max(Date.now(), row.updatedAt+1) };
  await tx.store.put(updated);
  await tx.done;
  return updated;
}
export async function remove(id: string) {
  const tx = (await database).transaction(['shelf', 'chapters'], 'readwrite');
  await Promise.all([tx.done, tx.objectStore('shelf').delete(id), tx.objectStore('chapters').delete(range(id))]);
}
export async function openChapter(entry: ShelfEntry, index: number) {
  const db = await database;
  const chapter = await db.get('chapters', [entry.id, entry.contents[index].id]);
  if (!chapter) throw Error('Chapter unavailable. Reimport the book.');
  const current = { ...entry, lastChapterId: chapter.id, lastChapterTitle: chapter.title, opened: Date.now() };
  await db.put('shelf', current);
  return { current, chapter, index };
}
export async function saveTranslation(chapter: Chapter, translatedText: string) {
  const updated = { ...chapter, translatedText, updatedAt: Math.max(Date.now(), chapter.updatedAt + 1) };
  await (await database).put('chapters', updated);
  return updated;
}
