import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';

let child, sequence = 0;
const pending = new Map();
export function openLibrary(root) {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const exe = process.platform === 'win32' ? 'library.exe' : 'library';
    const binary = path.join(dir, process.env.LINGUA_DESKTOP_DATA ? '.' : '../desktop/target/release', exe);
    return new Promise((resolve, reject) => {
        child = spawn(binary, [root], { windowsHide: true, stdio: ['pipe','pipe','inherit'] });
        const fail = error => {
            reject(error);
            for (const item of pending.values()) item.reject(error);
            pending.clear();
            child = null;
        };
        child.once('error', fail);
        child.stdin.on('error', fail);
        child.once('close', () => fail(Error('SQLite worker stopped. Check migration and build the Rust library.')));
        createInterface({ input: child.stdout }).on('line', line => {
            const result = JSON.parse(line);
            if (result.ready) return resolve();
            const item = pending.get(result.requestId);
            pending.delete(result.requestId);
            if (result.error) item?.reject(Error(result.error));
            else item?.resolve(result.value);
        });
    });
}
export function sql(op, args = {}) {
    return new Promise((resolve, reject) => {
        if (!child) return reject(Error('SQLite unavailable'));
        const requestId = ++sequence;
        const line = JSON.stringify({ op, requestId, ...args });
        pending.set(requestId, { resolve, reject });
        child.stdin.write(line + '\n');
    });
}
export function notesRouter(table) {
    async function touch(project){
        const projects=await sql('get',{table:'projects'});
        const book=projects.find(p=>p.id===project);
        if(book){book.notesAt=Date.now();await sql('set',{table:'projects',value:projects});}
    }
    const router = express.Router();
    router.get('/all', async (_, res, next) => {
        try { res.json(await sql('all', { table })); } catch (e) { next(e); }
    });
    if (table === 'glossaries') router.post('/:project/append', async (req,res,next) => {
        const {expected, additions} = req.body;
        const project = req.params.project;
        try {
            const current = await sql('get',{table,project}) || [];
            if (!(await sql('get',{table:'projects'})).some(p=>p.id===project)) return res.sendStatus(409);
            if (JSON.stringify(current) !== JSON.stringify(expected)) return res.sendStatus(409);
            const value = [...current,...additions];
            if (additions.length) await sql('set',{table,project,value});
            await touch(project);
            res.json(value);
        } catch (e) { next(e); }
    });
    router.put('/:project', async (req, res, next) => {
        if (!Array.isArray(req.body)) return res.sendStatus(400);
        try {
            await sql('set', { table, project: req.params.project, value: req.body });
            await touch(req.params.project);
            res.json(req.body);
        } catch (e) { next(e); }
    });
    return router;
}
