import { existsSync } from 'node:fs';
import { resolve, delimiter } from 'node:path';
import { execFileSync } from 'node:child_process';

const base = resolve('node_modules/.lingua-build');
const env = { ...process.env };
if (existsSync(`${base}/cargo/bin/cargo.exe`)) {
  env.CARGO_HOME = `${base}/cargo`;
  env.RUSTUP_HOME = `${base}/rustup`;
  env.RUSTFLAGS = `${env.RUSTFLAGS || ''} -C link-self-contained=yes`;
  const key = Object.keys(env).find(k => k.toLowerCase() === 'path');
  env[key] = [`${base}/cargo/bin`, `${base}/w64devkit/bin`, env[key]].join(delimiter);
}
execFileSync('cargo', process.argv.slice(2), { cwd: 'desktop', env, stdio: 'inherit' });
