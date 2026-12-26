import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const exe = 'Lingua Scripter.exe';
const dll = 'WebView2Loader.dll';
const required = [exe,dll,'runtime/node.exe','runtime/library.exe','runtime/worker.cjs','runtime/install.cjs','runtime/Node-LICENSE.txt','runtime/dist/index.html'];

export async function extract(bytes, digest, dest) {
    if (`sha256:${createHash('sha256').update(bytes).digest('hex')}` !== digest) throw Error('Checksum failed');
    const zip = await JSZip.loadAsync(bytes);
    if (required.some(name => !zip.file(name))) throw Error('Incomplete archive');
    mkdirSync(join(dest,'runtime/dist/assets'),{recursive:true});
    for (const entry of Object.values(zip.files)) {
        if (entry.dir) continue;
        const name = entry.name;
        if (entry.unsafeOriginalName !== name || (!required.includes(name) && !/^runtime\/dist\/assets\/[\w.-]+\.(js|css)$/.test(name))) throw Error('Unexpected archive entry');
        writeFileSync(join(dest,name),await entry.async('nodebuffer'),{flag:'wx'});
    }
}

export function replace(root, next, backup) {
    mkdirSync(backup);
    const undo = [];
    const move = (from,to) => { renameSync(from,to); undo.push(() => renameSync(to,from)); };
    try {
        for (const name of [exe,dll,'runtime']) move(join(root,name),join(backup,name));
        for (const name of ['runtime',dll,exe]) move(join(next,name),join(root,name));
    } catch (error) {
        for (const revert of undo.reverse()) revert();
        throw error;
    }
}

export async function install() {
    try {
        const pid = Number(process.argv[2]);
        if (!Number.isSafeInteger(pid) || pid <= 0) throw Error('Invalid host process');
        for (let i=0; i<120; i++) {
            try { process.kill(pid,0); } catch (e) { if (e.code === 'ESRCH') break; throw e; }
            if (i === 119) throw Error('App still running');
            await delay(250);
        }
        replace('..','next','backup');
        rmSync('../update-failed.log',{force:true});
        rmSync('backup',{recursive:true,force:true});
    } catch (e) { writeFileSync('../update-failed.log',String(e)); }
    finally { writeFileSync('finished',''); }
}
