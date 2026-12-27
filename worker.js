// Private app worker. Requests arrive exclusively on the Rust parent's stdin pipe.
import express from 'express';
import { checkUpdate, installOnExit } from './desktop/update.js';
import inject from 'light-my-request';
import { createInterface } from 'node:readline';
import { DATA_DIR, PROJECT_IMAGES_DIR, ensureDir } from './server/utils.js';
import { openLibrary, notesRouter } from './server/database.js';
import { wireless, setLocal } from './server/wireless.js';
import projects from './server/projects.js';
import chapters from './server/chapters.js';
import presets from './server/presets.js';
import settings from './server/settings.js';
import memory from './server/translationMemory.js';
import ai from './server/ai.js';
import backup from './server/backup.js';
import {libraryExchange,driveSync} from './server/librarySync.js';
import epub from './server/export.js';

const app = express();
// light-my-request replaces the parent of each Express base prototype.
// Give it private copies so real HTTPS requests keep Node's socket methods.
for (const target of [app.request, app.response]) {
    const base = Object.getPrototypeOf(target);
    const copy = Object.create(Object.getPrototypeOf(base), Object.getOwnPropertyDescriptors(base));
    Object.setPrototypeOf(target, copy);
}
app.use('/api/restore-full-backup', express.json({limit:'300mb'}));
app.use('/api/library/drive',express.json({limit:'300mb'}));
app.use(express.json({limit:'50mb'}));
let tail = Promise.resolve();
app.use(/^\/api\/(projects|chapters|glossaries|characters|presets|settings|translation-memory|restore-full-backup|library)(\/|$)/, (req,res,next) => {
    if (req.method === 'GET') return next();
    tail = tail.then(() => new Promise(resolve => {
        if (res.destroyed) return resolve();
        res.once('finish', resolve);
        res.once('close', resolve);
        next();
    }));
});
app.use('/api/projects', projects);
app.use('/api/chapters', chapters);
app.use('/api/glossaries', notesRouter('glossaries'));
app.use('/api/characters', notesRouter('characters'));
app.use('/api/settings', settings);
app.use('/api/presets', presets);
app.use('/api/translation-memory', memory);
app.use('/api/wireless', wireless);
app.post('/api/library/drive',async(req,res)=>{try{res.json(await driveSync(req.body?.incoming));}catch{res.sendStatus(409);}});
app.post('/api/library/exchange',async (req,res)=>{try{res.json(await libraryExchange(req.body));}catch{res.sendStatus(409);}});
app.post('/api/update', checkUpdate);
app.use('/api', ai, backup, epub);

async function start() {
    if (!process.env.LINGUA_DESKTOP_DATA) throw Error('Launch Lingua Scripter.exe');
    console.log = () => {};
    await openLibrary(DATA_DIR);
    await ensureDir(PROJECT_IMAGES_DIR);
    setLocal(async (path,method='GET',payload) => {
        const r = await inject(app,{url:'/api/'+path,method,payload});
        if (r.statusCode >= 400) throw Error('Book update failed');
        return r.json();
    });
    const requests = new Map();
    const input = createInterface({input:process.stdin});
    input.on('line',async line=>{
        const {id,url,method,body,cancel} = JSON.parse(line);
        if (cancel) return requests.get(id)?.abort();
        const controller = new AbortController();
        requests.set(id,controller);
        const send = data => process.stdout.write(JSON.stringify({id,...data})+'\n');
        try {
            if (!url.startsWith('/api/')) throw Error('Invalid path');
            const result = await inject(app,{url,method,headers:{'content-type':'application/json'},
                payload:body || undefined,signal:controller.signal,payloadAsStream:true});
            send({status:result.statusCode,type:result.headers['content-type']});
            for await (const chunk of result.stream()) {
                const buf = Buffer.from(chunk);
                for (let i=0;i<buf.length;i+=196608) send({chunk:buf.subarray(i,i+196608).toString('base64')});
            }
            send({end:true});
        } catch { send({error:true}); } finally { requests.delete(id); }
    });
    input.once('close',()=>{
        setTimeout(()=>process.exit(1),8000).unref();
        tail.then(()=>{ installOnExit(); process.exit(0); });
    });
    process.stdout.write('LINGUA_READY\n');
}
start();
