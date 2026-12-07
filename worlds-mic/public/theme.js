// Visual styles: one variable block per style (themes.css). This file picks, remembers and previews them.
import { $, esc, sheet } from './core.js';

export const THEMES = [
  { id: 'radio', name: 'מכשיר קשר', sub: 'אלומיניום, אדום שידור ומסך כהה', meta: '#0b0c0e' },
  { id: 'neon', name: 'ניאון לילה', sub: 'מגנטה וציאן שזוהרים עם הקול', meta: '#07050f' },
  { id: 'tube', name: 'רדיו שפופרות', sub: 'עץ אגוז, פליז ופנס ענבר', meta: '#1a0f08' },
  { id: 'paper', name: 'עיתון בוקר', sub: 'נייר, דיו וחותמת אדומה', meta: '#efe5cf' },
  { id: 'aurora', name: 'זוהר צפוני', sub: 'זכוכית וצבעים שנעים לאט', meta: '#080b1a' },
  { id: 'pop', name: 'פופ', sub: 'צהוב, שחור וצללים קשים', meta: '#ffd23f' },
];
const IDS = new Set(THEMES.map((t) => t.id));
const KEY = 'wm-theme';
let colors = { live: '229,50,45', idle: '40,42,46' };

const read = (v, d) => { const x = getComputedStyle(document.documentElement).getPropertyValue(v).trim(); return x || d; };
export const ringColors = () => colors;

export function currentTheme() { const t = document.documentElement.dataset.theme; return IDS.has(t) ? t : 'radio'; }

export function applyTheme(id, { save = true } = {}) {
  if (!IDS.has(id)) id = 'radio';
  document.documentElement.dataset.theme = id;
  if (save) { try { localStorage.setItem(KEY, id); } catch { /* private mode */ } }
  const m = THEMES.find((t) => t.id === id); document.querySelector('meta[name=theme-color]')?.setAttribute('content', m.meta);
  colors = { live: read('--accent-rgb', '229,50,45'), idle: read('--ring-idle', '40,42,46') };
  document.dispatchEvent(new CustomEvent('wm-theme', { detail: id }));
}

export function initTheme() {
  let id = 'radio'; try { const q = new URLSearchParams(location.search).get('theme'); id = IDS.has(q) ? q : (localStorage.getItem(KEY) || 'radio'); } catch { /* ignore */ }
  applyTheme(id, { save: false });
  try { const q = new URLSearchParams(location.search).get('theme'); if (IDS.has(q)) localStorage.setItem(KEY, q); } catch { /* ignore */ }
}

export function openThemes() {
  const sh = sheet('סגנון האפליקציה');
  const draw = () => {
    const cur = currentTheme();
    sh.body.innerHTML = `<div class="muted">בחרו איך המיקרופון ייראה אצלכם. זה נשמר במכשיר הזה בלבד ואף אחד אחר לא רואה את זה.</div>
      <div class="tgrid">${THEMES.map((t) => `<button class="topt ${t.id === cur ? 'on' : ''}" data-pick="${t.id}" aria-pressed="${t.id === cur}">
        <span class="tscene" data-theme="${t.id}"><span class="tdev"><i class="tlamp"></i><span class="tgrille"></span><span class="tdisp"><b>אלה · חיפה</b><em>״הקשבה היא הדבר הכי נדיר״</em></span></span></span>
        <span class="tname"><b>${esc(t.name)}</b><small>${esc(t.sub)}</small></span></button>`).join('')}</div>
      <div class="small">אפשר גם לשלוח קישור שפותח סגנון מסוים: ‎<bdi>/?theme=neon</bdi></div>`;
    sh.body.querySelectorAll('[data-pick]').forEach((b) => { b.onclick = () => { applyTheme(b.dataset.pick); draw(); }; });
  };
  draw();
}
