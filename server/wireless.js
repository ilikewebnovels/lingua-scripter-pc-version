import https from 'node:https';
import os from 'node:os';
import { once } from 'node:events';
import { randomBytes, X509Certificate, createHash } from 'node:crypto';
import express from 'express';
import selfsigned from 'selfsigned';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function local(path, method = 'GET', value) {
    const response = await fetch('http://127.0.0.1:3001/api/' + path, {
        method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
    });
    if (!response.ok) throw Error('PC write failed');
    return response.json();
}
async function snapshot(id) {
    const [projects, chapters, terms, people] = await Promise.all([
        local('projects'), local('chapters/project/' + id), local('glossaries/all'), local('characters/all'),
    ]);
    const project = projects.find(p => p.id === id);
    if (!project || !chapters.length) throw Error('Select a nonempty book');
    const notes = { glossary: terms[id] || [], characters: people[id] || [] };
    const versions = chapters.map(c => [c.id, c.updatedAt]);
    const revision = digest([versions, notes, project.lastChapterId, project.name]);
    return { revision, versions, book: { format: 'lingua-1', project, chapters, notes } };
}
async function exchange(id, data) {
    const state = await snapshot(id);
    if (!data.upload) return { id, revision: state.revision,
        book: data.revision === state.revision ? undefined : JSON.stringify(state.book) };
    if (data.revision !== state.revision) throw Error('Book changed');
    const { chapters, notes, project } = data.upload;
    if (project.id !== id || !Array.isArray(chapters) || !Array.isArray(notes.glossary) || !Array.isArray(notes.characters)) throw Error();
    const last = chapters.find(c => c.id === project.lastChapterId);
    if (!last) throw Error();
    await local('chapters/sync/' + id, 'POST', { versions: state.versions, chapters });
    if (digest(state.book.notes) !== digest(notes)) {
        await local('glossaries/' + id, 'PUT', notes.glossary);
        await local('characters/' + id, 'PUT', notes.characters);
    }
    await local('projects/' + id, 'PUT', { lastChapterId: last.id, lastChapterTitle: last.title });
    return { id, revision: (await snapshot(id)).revision };
}

export async function listenBook(host, id, handler = exchange, port = 39471) {
    const cert = await selfsigned.generate([{ name: 'commonName', value: host }], {
        keySize: 2048, algorithm: 'sha256', notBeforeDate: new Date(Date.now()-60000),
        extensions: [{ name: 'subjectAltName', altNames: [{ type: 7, ip: host }] }],
    });
    const token = randomBytes(24).toString('base64url');
    const pin = createHash('sha256').update(new X509Certificate(cert.cert).raw).digest('base64url');
    const app = express();
    app.disable('x-powered-by');
    app.post('/book', (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        if (req.headers.authorization !== 'Bearer ' + token) return res.sendStatus(403);
        next();
    }, express.json({ limit: '50mb' }), async (req, res) => {
        try { res.json(await handler(id, req.body)); } catch { res.sendStatus(409); }
    });
    const server = https.createServer({ key: cert.private, cert: cert.cert, minVersion: 'TLSv1.2' }, app);
    server.listen(port, host);
    await once(server, 'listening');
    return { server, pair: `${host}/${pin}/${token}`, cert: cert.cert };
}
let active;
function stop() {
    if (!active) return;
    clearTimeout(active.timer);
    active.server.close(); active.server.closeAllConnections(); active = undefined;
}
export const wireless = express.Router();
wireless.post('/stop', (_, res) => { stop(); res.json({ stopped: true }); });
wireless.post('/start', async (req, res) => {
    const id = req.body?.id;
    const host = Object.values(os.networkInterfaces()).flat().find(n => n.family === 'IPv4' && !n.internal &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address))?.address;
    if (!host || typeof id !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(id)) return res.sendStatus(400);
    try {
        await snapshot(id);
        stop();
        const session = await listenBook(host, id);
        active = { ...session, timer: setTimeout(stop, 3600000) };
        res.json({ pair: session.pair });
    } catch { res.sendStatus(409); }
});
