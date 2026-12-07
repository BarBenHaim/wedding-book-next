import { networkInterfaces } from 'node:os';
import { createApp } from './app.js';
const app = await createApp();
const lan = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${app.port}`);
console.log(`The World's Mic on http://localhost:${app.port}  ·  demo=${app.cfg.demo}  payments=${app.payments.kind}  moderation=${app.engine.moderation.kind}`);
if (lan.length) console.log(`On the same Wi-Fi (listening works over http; recording on a phone needs https, see README): ${lan.join('  ')}`);
if (app.cfg.adminKey) console.log(`Admin: /admin  (key from ADMIN_KEY${app.cfg.demo ? ', demo key: demo-admin' : ''})`);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, async () => { await app.close(); process.exit(0); });
