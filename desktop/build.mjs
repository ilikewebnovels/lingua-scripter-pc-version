import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, globSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Build on Windows x64');
const portable = process.argv.includes('--portable');
const output = resolve(portable ? 'desktop/target/portable' : 'Windows');
const runtime = resolve(output, 'runtime');
const exe = 'Lingua Scripter.exe';
const run = file => execFileSync(process.execPath, file, { stdio: 'inherit' });
if (!process.argv.includes('--service-only')) run(['desktop/cargo.mjs', 'build', '--release', '--locked']);
mkdirSync(runtime, { recursive: true });
copyFileSync('desktop/target/release/library.exe', `${runtime}/library.exe`);
rmSync(`${runtime}/dist`, { recursive: true, force: true });
cpSync('dist', `${runtime}/dist`, { recursive: true });
copyFileSync(process.execPath, `${runtime}/node.exe`);
const license = `node_modules/.lingua-build/node-${process.version}-LICENSE`;
if (!existsSync(license)) {
  mkdirSync('node_modules/.lingua-build', { recursive: true });
  execFileSync('curl.exe', ['-fsSL', `https://raw.githubusercontent.com/nodejs/node/${process.version}/LICENSE`, '-o', license]);
}
copyFileSync(license, `${runtime}/Node-LICENSE.txt`);
rmSync(`${runtime}/server.cjs`,{force:true});
await build({ entryPoints: ['worker.js'], outfile: `${runtime}/worker.cjs`, bundle: true,
  platform: 'node', target: 'node22', format: 'cjs', legalComments: 'eof',
  define: { 'import.meta.url': 'bundleUrl' },
  banner: { js: 'const bundleUrl = require("url").pathToFileURL(__filename).href;' },
});
await build({ entryPoints:['desktop/installer-entry.js'], outfile:`${runtime}/install.cjs`, bundle:true, platform:'node', target:'node24', format:'cjs' });
run(['desktop/test-service.mjs', runtime]);
if (!process.argv.includes('--service-only')) {
  copyFileSync('desktop/target/release/lingua-scripter.exe', resolve(output, exe));
  const [loader] = globSync('desktop/target/release/build/webview2-com-sys*/**/out/x64/WebView2Loader.dll');
  if (!loader) throw Error('Missing WebView2 loader');
  copyFileSync(loader, resolve(output, 'WebView2Loader.dll'));
  if (!portable) writeFileSync('Windows/use-project-library.local', 'Use the library in ../data\n');
  // Only archive explicitly named build outputs. Never include local state or the library marker.
  const files = [exe, 'WebView2Loader.dll', 'runtime/node.exe', 'runtime/library.exe', 'runtime/worker.cjs', 'runtime/install.cjs', 'runtime/Node-LICENSE.txt', 'runtime/dist'];
  execFileSync('tar.exe', ['-a', '-cf', resolve('Lingua-Scripter-Windows-x64.zip'), '-C', output, ...files]);
}
