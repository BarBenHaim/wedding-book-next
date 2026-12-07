// public/styles.css = font-faces + scripts/css-src/main.css  (node scripts/build-css.mjs)
import { readFileSync, writeFileSync } from 'node:fs';
const LA = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const face = (fam, w, style, file) => `@font-face{font-family:'${fam}';font-weight:${w};font-style:${style};font-display:swap;src:url(fonts/${file}) format('woff2');unicode-range:${LA}}`;
const out = [];
for (const w of [200, 300, 400, 500, 600]) out.push(face('Inter', w, 'normal', `inter-latin-${w}-normal.woff2`));
for (const st of ['normal', 'italic']) out.push(face('Instrument Serif', 400, st, `instrument-serif-latin-400-${st}.woff2`));
writeFileSync(new URL('../public/styles.css', import.meta.url), out.join('\n') + '\n' + readFileSync(new URL('./css-src/main.css', import.meta.url), 'utf8'));
console.log('styles.css built');
