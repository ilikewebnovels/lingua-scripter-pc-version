import { decode, merge, type Book } from '../utils/bookSync';
import { list, snapshot, store } from './library';
import { reader } from './native';

export function stamp(data: Book) {
  return JSON.stringify([data.project.lastChapterId, data.notes, data.chapters.map(c => [c.id, c.updatedAt])]);
}
type State = { id: string; revision: string; stamp: string; notes: string; last?: string };
export function combine(local: Book, remote: Book, baseline?: Pick<State, 'last'|'notes'>) {
  if (local.project.id !== remote.project.id) throw Error('Wrong book');
  const merged = merge(local.chapters, remote);
  const left = JSON.stringify(local.notes), right = JSON.stringify(remote.notes);
  if (local.notes && left !== right && left !== baseline?.notes) {
    if (right !== baseline?.notes) throw Error('Glossary or character conflict. Resolve with manual book transfer.');
    merged.notes = local.notes;
  }
  if (local.project.lastChapterId !== baseline?.last && remote.project.lastChapterId === baseline?.last) {
    merged.project.lastChapterId = local.project.lastChapterId;
    merged.project.lastChapterTitle = local.project.lastChapterTitle;
  }
  return merged;
}
let previous: State | undefined;
export async function synchronize(pair: string) {
  const shelf = await list();
  const entry = shelf.find(b => b.id === previous?.id);
  let local = entry && await snapshot(entry);
  const unchanged = local && stamp(local) === previous?.stamp;
  const response = await reader.exchange({ pair, data: { revision: unchanged ? previous?.revision : '' } });
  if (!response.book) return;
  const remote = decode(response.book);
  if (remote.project.id !== response.id) throw Error('Wrong book');
  if (remote.project.id !== previous?.id) {
    const other = shelf.find(b => b.id === response.id);
    local = other && await snapshot(other);
    previous = undefined;
  }
  if (!local && previous) throw Error('Local book removed. Disconnect and import manually to restore it.');
  const merged = local ? combine(local, remote, previous) : remote;
  let revision = response.revision;
  if (stamp(merged) !== stamp(remote)) {
    revision = (await reader.exchange({ pair, data: { revision, upload: merged } })).revision;
  }
  if (!local || stamp(local) !== stamp(merged) || local.project.name !== merged.project.name) await store(merged);
  previous = { id: response.id, revision, stamp: stamp(merged), notes: JSON.stringify(merged.notes), last: merged.project.lastChapterId };
}
