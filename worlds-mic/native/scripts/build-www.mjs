// Builds native/www from ../public for the iOS app: the same files, minus the web-only ones, with the server address injected.
//   KOL_API=https://your-domain node scripts/build-www.mjs
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, '..', '..', 'public'); const www = join(here, '..', 'www');
const API = (process.env.KOL_API || 'https://aquamarine-porpoise-780206.hostingersite.com').replace(/\/$/, '');
if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/i.test(API)) throw new Error('KOL_API must be an https origin, got ' + API);

rmSync(www, { recursive: true, force: true }); mkdirSync(www, { recursive: true });
cpSync(pub, www, { recursive: true, filter: (src) => !/[\\/](admin\.html|legal|sw\.js|manifest\.webmanifest)$/.test(src) });
let html = readFileSync(join(www, 'index.html'), 'utf8');
html = html.replace('<link rel="manifest" href="/manifest.webmanifest">\n', '').replace('<head>', `<head>\n<script>window.__KOL_API=${JSON.stringify(API)};</script>`);
writeFileSync(join(www, 'index.html'), html);
console.log(`www ready · API ${API} · ${existsSync(join(www, 'app.js')) ? 'app.js ok' : 'MISSING app.js'}`);
