// Film grain tile (seamless, 8-bit gray + alpha), no dependencies. Run: node scripts/make-grain.mjs
import { deflateSync } from 'node:zlib'; import { writeFileSync } from 'node:fs';
const N = 220; let seed = 1337; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const raw = Buffer.alloc((N * 2 + 1) * N);
for (let y = 0; y < N; y++) { raw[y * (N * 2 + 1)] = 0; for (let x = 0; x < N; x++) { const g = rnd(); const o = y * (N * 2 + 1) + 1 + x * 2; raw[o] = g > 0.5 ? 255 : 0; raw[o + 1] = Math.round(Math.abs(g - 0.5) * 2 * 255 * 0.9); } }
const crcT = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc = (b) => { let c = -1; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 4;
writeFileSync(new URL('../public/art/grain.png', import.meta.url), Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
console.log('grain.png written');
