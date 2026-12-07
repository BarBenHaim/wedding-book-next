// public/styles.css = font-faces + scripts/css-src/main.css  (node scripts/build-css.mjs)
import { readFileSync, writeFileSync } from 'node:fs';
const HE = 'U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F';
const LA = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const face = (fam, w, sub, file, range) => `@font-face{font-family:'${fam}';font-weight:${w};font-style:normal;font-display:swap;src:url(fonts/${file}) format('woff2');unicode-range:${range}}`;
const out = [];
for (const w of [200, 400, 500, 600, 700]) for (const [s, r] of [['hebrew', HE], ['latin', LA]]) out.push(face('IBM Plex Sans Hebrew', w, s, `ibm-plex-sans-hebrew-${s}-${w}-normal.woff2`, r));
for (const w of [400, 600]) for (const [s, r] of [['hebrew', HE], ['latin', LA]]) out.push(face('Noto Serif Hebrew', w, s, `noto-serif-hebrew-${s}-${w}-normal.woff2`, r));
writeFileSync(new URL('../public/styles.css', import.meta.url), out.join('\n') + '\n' + readFileSync(new URL('./css-src/main.css', import.meta.url), 'utf8'));
console.log('styles.css built');
