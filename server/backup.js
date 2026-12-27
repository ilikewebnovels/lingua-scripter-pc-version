import express from 'express';
import { sql } from './database.js';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA_DIR } from './utils.js';
const router = express.Router();
const cutoff=()=>Date.now()-30*86400000;
router.post('/library/trash',async (req,res,next)=>{
    try {
        const {project,id}=req.body||{};
        if(id)await sql('undelete',{project,id,time:Date.now(),cutoff:cutoff()});
        res.json(await sql('trash',{cutoff:cutoff()}));
    } catch(e){next(e);}
});
router.post('/library/snapshot',async (_,res,next)=>{
    try { res.json(await sql('backup')); } catch(e){next(e);}
});
router.post('/library/recover',async (req,res,next)=>{
    try { res.json(await sql('recover',{id:req.body.id})); } catch(e){next(e);}
});
router.get('/library/files',async (_,res,next)=>{
    try { res.json((await fs.readdir(path.join(DATA_DIR,'recovery'))).filter(n=>/^\d+\.sqlite3$/.test(n)).sort().reverse()); }
    catch(e){if(e.code==='ENOENT') res.json([]); else next(e);}
});
export async function library(){
    const [projects,rows,glossaries,characterDBs]=await Promise.all([sql('get',{table:'projects'}),sql('all'),sql('all',{table:'glossaries'}),sql('all',{table:'characters'})]);
    return {version:'1.0',exportedAt:Date.now(),projects,chapters:Object.values(rows).flat(),glossaries,characterDBs};
}
router.post('/library/export',async (_,res,next)=>{try{res.json(await library());}catch(e){next(e);}});
export function validate({projects,chapters,glossaries,characterDBs}){
    const ids=new Set(), rows=new Set();
    const valid=id=>typeof id==='string' && /^[a-zA-Z0-9-]{1,80}$/.test(id);
    for(const p of projects){
        if(!valid(p.id)||ids.has(p.id)||typeof p.name!=='string'||!p.name.trim())throw Error('Invalid project');
        ids.add(p.id);
    }
    for(const c of chapters){
        const key=c.projectId+'/'+c.id;
        if(!ids.has(c.projectId)||!valid(c.id)||rows.has(key)||![c.title,c.originalText,c.translatedText].every(s=>typeof s==='string')||!Number.isSafeInteger(c.updatedAt))throw Error('Invalid chapter');
        rows.add(key);
    }
    for(const notes of [glossaries,characterDBs]){
        if(!notes||typeof notes!=='object'||Array.isArray(notes)||Object.entries(notes).some(([k,v])=>!ids.has(k)||!Array.isArray(v)||v.some(n=>!n||typeof n!=='object')))throw Error('Invalid notes');
    }
}
router.post('/restore-full-backup', async (req,res,next) => {
    const { projects, chapters, glossaries, characterDBs } = req.body;
    try {
        if (!Array.isArray(projects)||!projects.length||!Array.isArray(chapters)||(!chapters.length && !req.body.emptyVerified)) throw Error();
        validate(req.body);
    } catch {return res.status(400).json({error:'Invalid or incomplete backup. Library unchanged.'});}
    try {
        await sql('restore', { value: {projects,chapters,glossaries,characterDBs} });
        res.json({ success:true, message:'Full backup restored successfully', stats: {
            projects:projects.length, chapters:chapters.length,
            glossaries:Object.keys(glossaries || {}).length, characterDBs:Object.keys(characterDBs || {}).length,
        } });
    } catch (error) { next(error); }
});
export default router;
