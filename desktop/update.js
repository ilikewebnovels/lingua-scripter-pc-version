import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { extract } from './install.js';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import pkg from '../package.json' with { type: 'json' };

const repo = 'ilikewebnovels/lingua-scripter-pc-version';
const name = 'Lingua-Scripter-Windows-x64.zip';
const root = resolve('..');
const failure = join(root, 'update-failed.log');
let pending, staged;

export function selectRelease(release, current = pkg.version) {
    if (release.draft || release.prerelease || !/^v\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(release.tag_name)) return;
    const version = release.tag_name.slice(1);
    const installed = current.split('.').map(Number);
    const diff = version.split('.').map((v,i) => Number(v) - installed[i]).find(n => n !== 0);
    if (!(diff > 0)) return;
    const asset = release.assets.find(a => a.name === name);
    if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest) || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 150*1024*1024) throw Error('Invalid release');
    return {version, size:asset.size, digest:asset.digest, url:`https://github.com/${repo}/releases/download/v${version}/${name}`};
}

async function stage() {
    for (const folder of readdirSync(root)) {
        if (!/^\.lingua-update-[a-zA-Z0-9]{6}$/.test(folder)) continue;
        const path = join(root,folder);
        if (!existsSync(join(path,'backup')) && existsSync(join(path,'finished'))) {
            try { rmSync(path,{recursive:true,force:true}); } catch { /* still exiting */ }
        }
    }
    const metadata = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {signal:AbortSignal.timeout(15000)});
    if (metadata.status === 404) return;
    if (!metadata.ok) throw Error('Cannot check releases');
    const asset = selectRelease(await metadata.json());
    if (!asset) return;
    const dir = mkdtempSync(join(root, '.lingua-update-'));
    try {
        const response = await fetch(asset.url, {signal:AbortSignal.timeout(240000)});
        if (!response.ok || !response.url.startsWith('https://')) throw Error('Download failed');
        const hash = createHash('sha256');
        let size = 0;
        await pipeline(Readable.fromWeb(response.body), async function* (source) {
            for await (const chunk of source) {
                if ((size += chunk.length) > asset.size) throw Error('Oversize download');
                hash.update(chunk);
                yield chunk;
            }
        }, createWriteStream(join(dir,'update.zip')));
        if (size !== asset.size || `sha256:${hash.digest('hex')}` !== asset.digest) throw Error('Bad digest');
        await extract(readFileSync(join(dir,'update.zip')),asset.digest,join(dir,'next'));
        rmSync(join(dir,'update.zip'));
        copyFileSync(process.execPath, join(dir,'node.exe'));
        copyFileSync('install.cjs', join(dir,'install.cjs'));
        staged = {dir, ...asset};
    } finally {
        if (!staged) rmSync(dir,{recursive:true,force:true});
    }
}

export async function checkUpdate(req,res) {
    try {
        if (!staged) {
            pending ??= stage().finally(() => { pending = undefined; });
            await pending;
        }
        res.json({current:pkg.version, version:staged?.version, failed:existsSync(failure)});
    } catch { res.sendStatus(503); }
}

export function installOnExit() {
    if (!staged) return;
    const {dir} = staged;
    const child = spawn(join(dir,'node.exe'), ['install.cjs',String(process.ppid)], {
        cwd:dir, windowsHide:true, detached:true, stdio:'ignore',
    });
    child.on('error', () => writeFileSync(failure, 'Updater could not start.'));
    child.unref();
}
