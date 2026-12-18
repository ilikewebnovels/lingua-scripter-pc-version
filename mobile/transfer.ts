import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { book, confirmSync, decode, download, type Book } from '../utils/bookSync';

export async function readFile(file: File) {
  if (file.size > 48 * 1024 * 1024) throw Error('Choose a file smaller than 48 MB.');
  if (/\.json$/i.test(file.name)) {
    const data = decode(await file.text());
    return confirmSync(data) ? data : null;
  }
  if (!/\.(epub|txt)$/i.test(file.name)) throw Error('Choose an EPUB, TXT or book sync JSON file.');
  const { parseEpub, parseTxt } = await import('../components/ImportModal');
  const rows = /\.epub$/i.test(file.name) ? await parseEpub(await file.arrayBuffer()) : await parseTxt(await file.text());
  if (!rows.some(c => c.originalText.trim())) throw Error('No readable chapters found.');
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  const dates = { createdAt, updatedAt: createdAt };
  return book({ id, name: file.name.replace(/\.[^.]+$/, ''), ...dates }, rows.map((c, i) => ({
    ...c, id: crypto.randomUUID(), projectId: id, chapterNumber: i + 1, ...dates,
  })));
}

export async function share(data: Book) {
  if (!Capacitor.isNativePlatform()) return download(data);
  const path = `${data.project.id}.lingua.json`;
  const { uri } = await Filesystem.writeFile({ path, directory: Directory.Cache,
    encoding: Encoding.UTF8, data: JSON.stringify(data) });
  await Share.share({ title: data.project.name, files: [uri], dialogTitle: 'Send book to PC' });
}
