// Renders the app icon (procedural mic grille + red lamp) to PNG with headless Chromium.
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${s}" height="${s}">
<defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e3e5e7"/><stop offset=".5" stop-color="#c2c5c9"/><stop offset="1" stop-color="#8b8f95"/></linearGradient>
<radialGradient id="g" cx=".5" cy=".38" r=".7"><stop offset="0" stop-color="#2a2d31"/><stop offset="1" stop-color="#070809"/></radialGradient>
<radialGradient id="r" cx=".35" cy=".3"><stop offset="0" stop-color="#ff9a90"/><stop offset=".55" stop-color="#e5322d"/><stop offset="1" stop-color="#8f1612"/></radialGradient></defs>
<rect width="512" height="512" fill="#0b0c0e"/><rect x="86" y="46" width="340" height="420" rx="70" fill="url(#a)"/>
<circle cx="256" cy="226" r="118" fill="url(#g)" stroke="#4f5358" stroke-width="8"/>
${(() => { let o = ''; const st = 22; for (let y = -100; y <= 100; y += st * 0.866) { const k = Math.round(y / (st * 0.866)); for (let x = -100 + (k % 2 ? st / 2 : 0); x <= 100; x += st) if (Math.hypot(x, y) < 100) o += `<circle cx="${256 + x}" cy="${226 + y}" r="5.4" fill="#d0d2d5"/>`; } return o; })()}
<circle cx="256" cy="402" r="20" fill="url(#r)"/><circle cx="256" cy="402" r="34" fill="none" stroke="#e5322d" stroke-opacity=".35" stroke-width="6"/></svg>`;
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
for (const s of [192, 512]) { const p = await b.newPage({ viewport: { width: s, height: s } }); await p.setContent(`<body style="margin:0">${svg(s)}</body>`); writeFileSync(new URL(`../public/icons/icon-${s}.png`, import.meta.url), await p.screenshot({ type: 'png' })); }
await b.close(); console.log('icons ok');
