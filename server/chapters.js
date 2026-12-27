import express from 'express';
import { sql } from './database.js';

const router = express.Router();
const valid = id => typeof id === 'string' && /^[a-zA-Z0-9-]{1,80}$/.test(id);
const read = project => sql('get', { project });
const save = (project, value) => sql('set', { project, value });
const route = fn => (req,res,next) => fn(req,res).catch(next);

router.get('/', route(async (_,res) => res.json(Object.values(await sql('all')).flat())));
router.get('/project/:project', route(async (req,res) => res.json(await read(req.params.project))));

async function append(rows) {
    const saved = [];
    for (const [project, group] of Object.entries(Object.groupBy(rows, row => row.projectId))) {
        const current = await read(project);
        let number = current.reduce((max,c) => Math.max(max, c.chapterNumber || 0), 0);
        const added = group.map(row => ({ ...row, chapterNumber: ++number }));
        await save(project, current.concat(added));
        saved.push(...added);
    }
    return saved;
}
router.post('/batch', route(async (req,res) => {
    const { chapters } = req.body;
    if (!Array.isArray(chapters) || !chapters.length || chapters.some(c => !c?.projectId)) return res.sendStatus(400);
    res.status(201).json({ chapters: await append(chapters), count: chapters.length });
}));
router.post('/', route(async (req,res) => {
    if (!req.body.projectId) return res.sendStatus(400);
    res.status(201).json((await append([req.body]))[0]);
}));
router.put('/:id', route(async (req,res) => {
    const { id } = req.params;
    const project = req.body.projectId || await sql('find', { id });
    const row = project && await sql('edit', { project, id, value: { ...req.body, updatedAt: Date.now() } });
    if (!row) return res.sendStatus(404);
    res.json(row);
}));
router.delete('/:id', route(async (req,res) => {
    const { id } = req.params;
    const project = await sql('find', { id });
    if (project) await sql('remove', { project, id,time:Date.now() });
    res.sendStatus(204);
}));
router.post('/sync/:project', route(async (req,res) => {
    const { project } = req.params;
    const { versions, chapters } = req.body ?? {};
    if (!valid(project) || !Array.isArray(versions) || !Array.isArray(chapters) || !chapters.length ||
        chapters.some(c => !c || c.projectId !== project || !valid(c.id) || !Number.isSafeInteger(c.updatedAt) ||
            !Number.isSafeInteger(c.createdAt) || !Number.isSafeInteger(c.chapterNumber) ||
            [c.title,c.originalText,c.translatedText].some(s => typeof s !== 'string'))) return res.sendStatus(400);
    const byId = new Map(chapters.map(c => [c.id,c]));
    if (byId.size !== chapters.length) return res.sendStatus(400);
    const current = await read(project);
    if (versions.length !== current.length || current.some((c,i) =>
        versions[i]?.[0] !== c.id || versions[i]?.[1] !== c.updatedAt || !byId.has(c.id))) return res.sendStatus(409);
    for (const c of current) if (byId.get(c.id).updatedAt <= c.updatedAt) byId.set(c.id,c);
    await save(project, [...byId.values()]);
    res.json({ count: byId.size });
}));
export default router;
