// Renders the app icon (the brand mark: an open ring around a solid voice, ivory on graphite) with headless Chromium.
// Outputs the web icons and the 1024px App Store icon (opaque, no rounded corners: iOS masks it).
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';
const svg = (s) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${s}" height="${s}">
<defs>
<radialGradient id="bg" cx=".5" cy=".42" r=".75"><stop offset="0" stop-color="#23252b"/><stop offset=".6" stop-color="#121317"/><stop offset="1" stop-color="#08090b"/></radialGradient>
<radialGradient id="halo" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#e8b86a" stop-opacity=".34"/><stop offset=".55" stop-color="#e8b86a" stop-opacity=".08"/><stop offset="1" stop-color="#e8b86a" stop-opacity="0"/></radialGradient>
<linearGradient id="iv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf7ec"/><stop offset="1" stop-color="#cfc8b6"/></linearGradient>
<filter id="gr" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".9" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .05 0"/></filter>
</defs>
<rect width="1024" height="1024" fill="url(#bg)"/>
<circle cx="512" cy="512" r="470" fill="url(#halo)"/>
<path d="M512 150a362 362 0 1 1-336 227" fill="none" stroke="url(#iv)" stroke-width="46" stroke-linecap="round"/>
<circle cx="512" cy="512" r="150" fill="url(#iv)"/>
<rect width="1024" height="1024" filter="url(#gr)" opacity=".6"/>
</svg>`;
const b = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const out = [[192, '../public/icons/icon-192.png'], [512, '../public/icons/icon-512.png'], [180, '../public/icons/apple-touch-icon.png'], [1024, '../native/store/AppIcon-1024.png']];
mkdirSync(new URL('../native/store/', import.meta.url), { recursive: true });
for (const [s, f] of out) { const p = await b.newPage({ viewport: { width: s, height: s } }); await p.setContent(`<body style="margin:0">${svg(s)}</body>`); writeFileSync(new URL(f, import.meta.url), await p.screenshot({ omitBackground: false })); await p.close(); }
// launch screen: flat graphite with the mark (same file three times: the asset slots @1x @2x @3x)
const splash = `<body style="margin:0;background:#0e0f12;display:grid;place-items:center;width:2732px;height:2732px"><svg viewBox="0 0 1024 1024" width="420" height="420"><defs><linearGradient id="iv" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbf7ec"/><stop offset="1" stop-color="#cfc8b6"/></linearGradient></defs><path d="M512 150a362 362 0 1 1-336 227" fill="none" stroke="url(#iv)" stroke-width="46" stroke-linecap="round"/><circle cx="512" cy="512" r="150" fill="url(#iv)"/></svg></body>`;
const sp = await b.newPage({ viewport: { width: 2732, height: 2732 } }); await sp.setContent(splash);
const shot = await sp.screenshot(); for (const n of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) writeFileSync(new URL('../native/ios/App/App/Assets.xcassets/Splash.imageset/' + n, import.meta.url), shot);
await b.close(); console.log('icons ok');
