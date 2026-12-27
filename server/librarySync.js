import { createHash,randomUUID } from 'node:crypto';
import { sql } from './database.js';
import { library,validate } from './backup.js';
import { defaultSettings } from './settings.js';

const fields=['provider','model','sourceLanguage','targetLanguage','systemInstruction','temperature','autoGlossary','glossaryProvider','glossaryModel','isGlossaryModelEnabled','isStreamingEnabled','isTranslationMemoryEnabled','isAutoCharacterDetectionEnabled','openRouterModelProviders','reasoningEffort'];
function safe(settings,keys=fields){
    const result={};
    for(const key of keys){
        const v=settings[key];
        if(typeof v!==typeof defaultSettings[key] || v==null || typeof v==='object')continue;
        if(/provider$/i.test(key)&&!['gemini','deepseek','openai','openrouter'].includes(v))continue;
        result[key]=v;
    }
    result.syncTime=Number.isSafeInteger(settings.syncTime)?settings.syncTime:0;
    return result;
}
function profiles(items){return items.map(({name,settings})=>({name,settings:safe(settings,fields.slice(0,4))})).filter(p=>typeof p.name==='string'&&p.settings.provider);}
const key=c=>c.projectId+'/'+c.id;
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
async function current(){
    const [data,settings,presets,trash]=await Promise.all([library(),sql('get',{table:'settings'}),sql('get',{table:'presets'}),sql('trash',{cutoff:Date.now()-2592000000})]);
    delete data.exportedAt;
    return {...data,settings:settings||{},presets,trash:trash.map(({project,id,time})=>({project,id,time}))};
}
function manifest(data){
    return {format:'lingua-sync-1',projects:data.projects.map(({id,name,createdAt,updatedAt,lastChapterId,lastChapterTitle,readAt,notesAt})=>({id,name,createdAt,updatedAt,lastChapterId,lastChapterTitle,readAt,notesAt})),
        glossaries:data.glossaries,characterDBs:data.characterDBs,settings:safe({...defaultSettings,...data.settings}),presets:profiles(data.presets),trash:data.trash,
        versions:Object.fromEntries(data.chapters.map(c=>[key(c),c.updatedAt]))};
}
const valid=s=>typeof s==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(s);
export function reconcile(data,incoming){
    if(incoming.format!=='lingua-sync-1')throw Error('Wrong format');
    const projects=new Map(data.projects.map(p=>[p.id,p]));
    const rows=new Map(data.chapters.map(c=>[key(c),c]));
    const deleted=new Map();
    for(const {project,id,time} of [...data.trash,...incoming.trash]){
        if(!valid(project)||(id!==''&&!valid(id))||!Number.isSafeInteger(time)||time<1)throw Error('Invalid deletion');
        const k=project+'/'+id;
        if((deleted.get(k)?.time||0)<time)deleted.set(k,{project,id,time});
    }
    for(const p of incoming.projects){
        const {id,name,createdAt,updatedAt,lastChapterId,lastChapterTitle,readAt=0,notesAt=0}=p;
        if(!valid(id)||![createdAt,updatedAt,readAt,notesAt].every(Number.isSafeInteger))throw Error('Invalid book');
        const old=projects.get(id);
        const result=old?{...old}:{id,name,createdAt,updatedAt};
        if(!old||updatedAt>old.updatedAt)Object.assign(result,{name,updatedAt});
        if(!old||readAt>(old.readAt||0))Object.assign(result,{readAt,lastChapterId,lastChapterTitle});
        if(!old||notesAt>(old.notesAt||0)||(!old.notesAt&&!notesAt)){
            for(const [field,k] of [['glossaries','original'],['characterDBs','id']]){
                const items=incoming[field][id]||[];
                data[field][id]=!old||notesAt?items:[...new Map([...items,...(data[field][id]||[])].map(n=>[n[k],n])).values()];
            }
            result.notesAt=notesAt;
        }
        projects.set(id,result);
    }
    for(const c of incoming.chapters){
        if(!Number.isSafeInteger(c.updatedAt))throw Error('Invalid chapter');
        const k=key(c);
        if(!rows.has(k)||rows.get(k).updatedAt<c.updatedAt)rows.set(k,c);
    }
    const latest=new Map();
    for(const [k,c] of rows){
        if(deleted.get(k)?.time>=c.updatedAt)rows.delete(k);
        else latest.set(c.projectId,Math.max(latest.get(c.projectId)||0,c.updatedAt));
    }
    for(const [id,p] of projects){
        if(deleted.get(id+'/')?.time>=Math.max(p.updatedAt,p.notesAt||0,latest.get(id)||0)){
            projects.delete(id);delete data.glossaries[id];delete data.characterDBs[id];
        }
    }
    data.projects=[...projects.values()];data.chapters=[...rows.values()].filter(c=>projects.has(c.projectId));data.trash=[...deleted.values()];
    for(const p of data.projects){
        const last=rows.get(p.id+'/'+p.lastChapterId)||data.chapters.find(c=>c.projectId===p.id);
        p.lastChapterId=last?.id;p.lastChapterTitle=last?.title;
    }
    const settings=safe(incoming.settings);
    if(settings.syncTime>(data.settings.syncTime||0))Object.assign(data.settings,settings);
    for(const p of profiles(incoming.presets))if(!data.presets.some(o=>o.name===p.name))data.presets.push({...p,id:randomUUID()});
    validate(data);return data;
}

export async function driveSync(incoming){
    const data=await current();
    if(incoming){
        validate(incoming);
        if(incoming.format!=='lingua-sync-1'||incoming.chapters.length!==Object.keys(incoming.versions).length||incoming.chapters.some(c=>incoming.versions[key(c)]!==c.updatedAt))throw Error('Incomplete Drive file');
        reconcile(data,incoming);
        await sql('restore',{value:data});
    }
    return {...manifest(data),chapters:data.chapters.map(({id,projectId,title,chapterNumber,originalText,translatedText,createdAt,updatedAt})=>({id,projectId,title,chapterNumber,originalText,translatedText,createdAt,updatedAt}))};
}

// Only the private worker invokes this inside its serialized write queue.
let session;
export function clearSession(){session=undefined;}
export async function libraryExchange(request){
    const {action,id}=request;
    if(action==='begin'){
        const data=await current();
        session={id:randomUUID(),revision:digest(data),data,uploads:[]};
        return {id:session.id,...manifest(data)};
    }
    if(!session||id!==session.id)throw Error('Retry sync');
    const state=session;
    if(action==='upload'){
        if(state.done||request.index!==state.uploads.length||!Array.isArray(request.rows))throw Error('Out of order');
        state.uploads.push(request.rows);return {id};
    }
    if(action==='commit'){
        session=undefined;
        if(state.done||request.count!==state.uploads.length||state.revision!==digest(await current()))throw Error('Library changed');
        const value=reconcile(state.data,{...request.meta,chapters:state.uploads.flat()});
        await sql('restore',{value});
        session={id,done:true,rows:new Map(value.chapters.map(c=>[key(c),c]))};
        return {id,...manifest(value)};
    }
    if(action==='read'&&state.done&&request.keys.length<=40)return {id,rows:request.keys.map(k=>state.rows.get(k))};
    if(action==='end'){clearSession();return {id};}
    throw Error('Invalid action');
}
