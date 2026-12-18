import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { book, decode, merge } from '../utils/bookSync';
import { store, openChapter, list, saveTranslation, snapshot, remove } from '../mobile/library';
import { applyBatch, batchRows, saveNotes } from '../mobile/library';
import { combine } from '../mobile/sync';
import { promptFor } from '../mobile/translation';

const project = { id: 'novel', name: 'Sample', createdAt: 1, updatedAt: 2, profilePic: 'private' };
const chapter = { ...project, id: 'first', projectId: project.id, chapterNumber: 1, title: 'First', originalText: 'Text', translatedText: '' };
const second = { ...chapter, id: 'second', chapterNumber: 2, title: 'Second' };
const original = book(project, [second, chapter]);

test('transfer contains only book data and enforces chapter identity', () => {
  assert.equal(JSON.stringify(original).includes('private'), false);
  assert.deepEqual(decode(JSON.stringify(original)), original);
  assert.throws(() => book(project, [chapter, chapter]));
  assert.throws(() => book(project, [{ ...chapter, projectId: 'other' }]));
  assert.throws(() => merge([{ ...chapter, title: 'Conflict' }], original));
});
test('offline book round trip preserves progress, newer translations and local chapters', async () => {
  const entry = await store(original);
  const { chapter: read } = await openChapter(entry, 1);
  await saveTranslation(read, 'Bonjour');
  const exported = await snapshot((await list())[0]);
  assert.equal(exported.project.lastChapterId, second.id);
  assert.equal(exported.chapters[1].translatedText, 'Bonjour');
  const synced = await snapshot(await store(book(project, [second])));
  assert.deepEqual(synced.chapters, exported.chapters);
  await remove(entry.id);
  assert.deepEqual(await list(), []);
  assert.equal((await store(book(project, [chapter]))).contents.length, 1);
});
test('batch results skip stale, already translated and removed chapters', async () => {
  const entry = await store(original);
  const result = { ...chapter, text: 'Traduit' };
  assert.equal(await applyBatch({ ...result, updatedAt: 1 }), undefined);
  assert.equal((await applyBatch(result))?.translatedText, result.text);
  assert.equal(await applyBatch(result), undefined);
  assert.deepEqual(await batchRows(entry, 0, 5), [original.chapters[1]]);
  await remove(entry.id);
  assert.equal(await applyBatch(result), undefined);
});
test('book notes survive transfer, filter prompts and detect concurrent edits', async () => {
  const notes = { glossary: [{ original:'Text', translation:'Texte' }, { original:'Other', translation:'Autre' }], characters: [] };
  const local = await snapshot(await saveNotes(await store(original), notes));
  assert.deepEqual(decode(JSON.stringify(local)).notes, notes);
  const prompt = promptFor('French','Text', notes);
  assert.match(prompt, /Texte/); assert.doesNotMatch(prompt, /Autre/);
  const remote = { ...original, notes: { glossary: [], characters: [] } };
  assert.throws(() => combine(local, remote), /conflict/);
  assert.deepEqual(combine(local, remote, { notes: JSON.stringify(remote.notes) }).notes, notes);
});
