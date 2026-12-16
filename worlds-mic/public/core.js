// shared client plumbing: session, server clock, API, SSE, tiny UI helpers
import { I } from './icons.js';
export const S = { token: localStorage.getItem('wm_token') || '', userId: localStorage.getItem('wm_uid') || '', snap: null, offset: 0, es: null };
// In the iOS app the files are bundled (capacitor://localhost) and everything else lives on the server: API is that server's origin ('' on the web).
export const NATIVE = !!window.Capacitor?.isNativePlatform?.();
export const API = String(window.__KOL_API || '').replace(/\/$/, '');
export const url = (p) => API + p;
const bus = new EventTarget();
export const on = (ev, fn) => bus.addEventListener(ev, (e) => fn(e.detail));
export const emit = (ev, d) => bus.dispatchEvent(new CustomEvent(ev, { detail: d }));
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const serverNow = () => Date.now() + S.offset;
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (cents) => `<bdi>$${Math.round(cents) / 100}</bdi>`;
export const moneyTxt = (cents) => `$${Math.round(cents) / 100}`;
export const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const hm = (ts) => new Date(ts).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' });
export const clockAt = (ts) => new Date(ts).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export async function api(path, { method = 'GET', body, raw, headers = {} } = {}) {
  const h = { 'x-token': S.token, ...headers };
  let payload = raw;
  if (body !== undefined) { h['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  try {
    const r = await fetch(url(path), { method, headers: h, body: payload });
    const j = await r.json().catch(() => ({ ok: false, message: 'שגיאה' }));
    if (r.status === 401 && j.code === 'no_session' && !path.includes('session')) { await newSession(); return api(path, { method, body, raw, headers }); }
    return j;
  } catch { return { ok: false, code: 'network', message: 'אין חיבור. נסו שוב בעוד רגע.' }; }
}
async function newSession() {
  const r = await fetch(url('/api/session'), { method: 'POST' }).then((x) => x.json());
  S.token = r.token; S.userId = r.id; localStorage.setItem('wm_token', r.token); localStorage.setItem('wm_uid', r.id);
}
export async function ensureSession() {
  if (!S.token) { await newSession(); return; }
  const j = await fetch(url('/api/state?token=' + encodeURIComponent(S.token))).then((x) => x.json()).catch(() => null);
  if (j && !j.me) await newSession();   // server forgot us (fresh database): start over quietly
}
export async function syncClock(rounds = 5) {
  let best = null;
  for (let i = 0; i < rounds; i++) {
    const t0 = performance.now(); const wall0 = Date.now();
    const j = await fetch(url('/api/time'), { cache: 'no-store' }).then((r) => r.json()).catch(() => null); if (!j) continue;
    const rtt = performance.now() - t0; const off = j.now - (wall0 + rtt / 2);
    if (!best || rtt < best.rtt) best = { rtt, off };
  }
  if (best) S.offset = best.off;
}
export function connect() {
  if (S.es) S.es.close();
  const es = new EventSource(url('/api/stream?token=' + encodeURIComponent(S.token))); S.es = es;
  for (const ev of ['state', 'bid', 'recording', 'results', 'notification', 'queue']) es.addEventListener(ev, (e) => { const d = JSON.parse(e.data); if (ev === 'state') S.snap = d; emit(ev, d); });
  es.onerror = () => emit('conn', false); es.onopen = () => emit('conn', true);
  // some hosts buffer or cut event streams: if nothing arrived for a while, ask for the state directly
  S.lastState = Date.now(); es.addEventListener('state', () => { S.lastState = Date.now(); });
  if (!S.poller) S.poller = setInterval(async () => {
    if (Date.now() - S.lastState < 6000) return;
    const j = await fetch(url('/api/state?token=' + encodeURIComponent(S.token)), { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (j?.now) { S.snap = j; S.lastState = Date.now(); emit('state', j); }
  }, 2500);
}

export function toast(html, { kind = '', ms = 3200, el } = {}) {
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.setAttribute('role', 'status');
  if (el) t.append(el); else t.innerHTML = html;
  $('#toasts').append(t); const kill = () => { t.style.transition = 'opacity .25s, transform .3s'; t.style.opacity = '0'; t.style.transform = 'translateY(-10px) scale(.96)'; setTimeout(() => t.remove(), 300); }; if (ms) setTimeout(kill, ms); return { el: t, kill };
}

// the page behind a full-screen layer must not scroll
let locks = 0;
export const lockScroll = () => { locks++; document.body.classList.add('locked'); };
export const unlockScroll = () => { locks = Math.max(0, locks - 1); if (!locks) document.body.classList.remove('locked'); };

// bottom sheets (stackable)
const stack = [];
export function sheet(title, { onClose } = {}) {
  const back = document.createElement('div'); back.className = 'sheet-back'; back.style.zIndex = 40 + stack.length * 4;
  const el = document.createElement('div'); el.className = 'sheet'; el.style.zIndex = 41 + stack.length * 4; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = `<div class="grab"></div><header><span></span><h2></h2><button class="x" aria-label="סגירה">${I.close}</button></header><div class="body"></div>`;
  $('h2', el).textContent = title; document.body.append(back, el); lockScroll();
  requestAnimationFrame(() => requestAnimationFrame(() => { back.classList.add('show'); el.classList.add('show'); }));
  let closed = false;
  const ctl = { el, body: $('.body', el), setTitle: (t) => { $('h2', el).textContent = t; },
    close() { if (closed) return; closed = true; unlockScroll(); stack.splice(stack.indexOf(ctl), 1); back.classList.remove('show'); el.classList.remove('show'); setTimeout(() => { back.remove(); el.remove(); }, 600); onClose?.(); } };
  dragDismiss(el, back, ctl.close);
  $('.x', el).onclick = ctl.close; back.onclick = ctl.close; stack.push(ctl); ctl.el.querySelector('.x').focus({ preventScroll: true });
  return ctl;
}
addEventListener('keydown', (e) => { if (e.key === 'Escape') stack.at(-1)?.close(); });
function dragDismiss(el, back, close) {
  let y0 = null, dy = 0, t0 = 0;
  el.addEventListener('pointerdown', (e) => { if (!e.target.closest('.grab,header') || e.target.closest('.x')) return; y0 = e.clientY; dy = 0; t0 = performance.now(); el.style.transition = 'none'; try { el.setPointerCapture(e.pointerId); } catch { /* ok */ } });
  el.addEventListener('pointermove', (e) => { if (y0 == null) return; dy = Math.max(0, e.clientY - y0); el.style.transform = `translateY(${dy}px)`; back.style.opacity = String(Math.max(0, 1 - dy / 420)); });
  const end = () => {
    if (y0 == null) return; const v = dy / Math.max(1, performance.now() - t0); y0 = null; el.style.transition = '';
    const dismiss = dy > 120 || v > 0.6; if (dismiss) close();
    requestAnimationFrame(() => { el.style.transform = ''; back.style.opacity = ''; });
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}

// avatars are small pieces of art ("a01".."a12" in public/avatars); old rows may still hold a plain emoji
export const AVATARS = ['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07', 'a08', 'a09', 'a10', 'a11', 'a12'];
export const AVATAR_NAMES = { a01: 'שועל', a02: 'תמנון', a03: 'קקטוס', a04: 'גל', a05: 'להבה', a06: 'ינשוף', a07: 'ירח', a08: 'לימון', a09: 'עפיפון', a10: 'מצפן', a11: 'סקסופון', a12: 'מטוס נייר' };
const initial = (n) => esc([...String(n || '').trim()][0] || '');
export const avatarHtml = (u, cls = '') => !u ? '' : `<span class="avatar ${cls}">${u.photo ? `<img alt="" src="${API}/media/avatar/${u.id}?v=${S.snap?.serverNow ? Math.floor(S.snap.serverNow / 60000) : 0}">` : initial(u.name) || '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.4" r="3.5"/><path d="M5 20c.8-3.6 3.5-5.4 7-5.4s6.2 1.8 7 5.4"/></svg>'}</span>`;
// the heart is private: it keeps a recording for me, on this device, and tells nobody (least of all the speaker)
const SAVED_KEY = 'wm_saved';
const readSaved = () => { try { const a = JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } };
export const saved = {
  all: () => readSaved(),
  has: (id) => !!id && readSaved().some((x) => x.id === id),
  toggle(item) { const a = readSaved(); const i = a.findIndex((x) => x.id === item.id); if (i >= 0) a.splice(i, 1); else a.unshift({ id: item.id, title: String(item.title || '').slice(0, 120), name: String(item.name || '').slice(0, 40), at: Date.now() }); localStorage.setItem(SAVED_KEY, JSON.stringify(a.slice(0, 100))); return i < 0; },
  remove(id) { localStorage.setItem(SAVED_KEY, JSON.stringify(readSaved().filter((x) => x.id !== id))); },
};
export const TEST_CARD_LABELS = { ok: ['כרטיס תקין', 'Visa •••• 4242'], declined: ['כרטיס שנדחה', 'Visa •••• 0002 · נדחה'], capture_fail: ['תקין בהצעה, נכשל בחיוב', 'Visa •••• 9995 · נכשל בחיוב'] };
