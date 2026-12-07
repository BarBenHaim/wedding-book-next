import { S, $, $$, on, api, esc, clock, serverNow, toast, avatarHtml, ensureSession, syncClock, connect } from './core.js';
import { Player } from './player.js';
import { openBooth, openMe } from './speak.js';
import { openProfile, openSettings, openQuestion, openResult, openIntro } from './sheets.js';
import { haptic, bump, setNum, burst, confetti, chime, initRipples } from './fx.js';
initRipples();

const REACT = [['interested', 'מעניין אותי', '✨'], ['agree', 'אני מסכים', '👍'], ['disagree', 'אני לא מסכים', '👎'], ['more', 'רוצה לשמוע עוד', '➕']];
const player = new Player();
const stage = $('#device'); let shown = { key: '', idx: null, snap: null }; let handoffT = null; let lastListened = null;
const mine = { idx: null, set: new Set() };      // my reactions on the broadcast that is on screen
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ======== the orb: a plasma sphere that breathes with the voice, ringed by 60 ticks (one per second) and by dots (the people listening) ========
const cv = $('#ring'); const cx = cv.getContext('2d'); let W = 0;
function fit() { const r = cv.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio || 1, 2); W = r.width; cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); cx.setTransform(dpr, 0, 0, dpr, 0, 0); }
new ResizeObserver(fit).observe(cv);
const rootStyle = document.documentElement.style;
const orb = { hue: 335, hueT: 335, lvl: 0, scale: 1, scaleT: 1, shock: 1, lit: 0, listeners: 0, live: false, smooth: new Float32Array(48) };
const IDLE_HUE = 335;
const hueLerp = (a, b, k) => { let d = ((b - a + 540) % 360) - 180; return (a + d * k + 360) % 360; };
const N = 90;
const LAYERS = [
  { k: [3, 5, 2], s: [0.7, -0.5, 0.9], a: 0.5, w: 0.0, l: 58 },
  { k: [2, 4, 6], s: [-0.6, 0.8, 0.4], a: 0.55, w: 40, l: 56 },
  { k: [4, 3, 7], s: [0.5, 0.9, -0.7], a: 0.5, w: -44, l: 62 },
];
function drawOrb(t) {
  const s = S.snap; const n = shown.snap?.now || s?.now; const live = !!n && n.status === 'live' && stage.classList.contains('live'); orb.live = live;
  const bins = player.read();
  if (bins) { for (let i = 0; i < 48; i++) orb.smooth[i] += (bins[Math.min(47, Math.floor(i * 0.5))] / 255 - orb.smooth[i]) * 0.4; } else for (let i = 0; i < 48; i++) orb.smooth[i] *= 0.9;
  let avg = 0; for (let i = 0; i < 24; i++) avg += orb.smooth[i]; avg /= 24;
  const breathe = live ? 0.12 + 0.07 * Math.sin(t / 900) : 0.04 + 0.02 * Math.sin(t / 1400);
  const target = live ? Math.min(1, avg * 2.4 + breathe) : breathe;
  orb.lvl += (target - orb.lvl) * 0.16;
  orb.hue = hueLerp(orb.hue, orb.hueT, 0.045); orb.scale += (orb.scaleT - orb.scale) * 0.12; orb.shock = Math.min(1, orb.shock + 0.018);
  if (Math.abs(((orb.hue - Number(rootStyle.getPropertyValue('--h') || 0) + 540) % 360) - 180) > 0.4) rootStyle.setProperty('--h', orb.hue.toFixed(1));
  cx.clearRect(0, 0, W, W); if (!W) return;
  const c = W / 2; const R = W * 0.5; const tt = reduce ? 0 : t / 1000; const sat = live ? 100 : 55;
  // 60 ticks: elapsed seconds light up
  let lit = 0; if (n && n.status === 'live') { lit = Math.min(60, Math.max(0, ((serverNow() - n.startsAt) / (n.endsAt - n.startsAt)) * 60)); }
  orb.lit += (lit - orb.lit) * 0.2;
  for (let i = 0; i < 60; i++) {
    const a = -Math.PI / 2 - (i / 60) * Math.PI * 2; const on = i < orb.lit; const head = Math.abs(i - orb.lit) < 1;
    const r1 = R * 0.9, r2 = R * (head ? 0.99 : on ? 0.955 : 0.94);
    cx.strokeStyle = on ? `hsla(${orb.hue},100%,72%,${head ? 1 : 0.85})` : 'rgba(255,255,255,.16)'; cx.lineWidth = head ? 3 : 2; cx.lineCap = 'round';
    cx.beginPath(); cx.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); cx.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2); cx.stroke();
  }
  // the plasma
  const r0 = R * 0.62 * orb.scale; cx.globalCompositeOperation = 'lighter';
  for (const L of LAYERS) {
    cx.beginPath();
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2; const b = orb.smooth[Math.floor((Math.abs(i - N / 2) / (N / 2)) * 40)] || 0;
      const wob = 0.035 * Math.sin(a * L.k[0] + tt * L.s[0]) + 0.03 * Math.sin(a * L.k[1] + tt * L.s[1] + 1.3) + 0.022 * Math.sin(a * L.k[2] + tt * L.s[2] + 2.1);
      const r = r0 * (1 + wob * (0.6 + orb.lvl * 3.2) + b * 0.34 * (live ? 1 : 0));
      const x = c + Math.cos(a) * r, y = c + Math.sin(a) * r; i ? cx.lineTo(x, y) : cx.moveTo(x, y);
    }
    cx.closePath(); const h = (orb.hue + L.w + 360) % 360;
    const g = cx.createRadialGradient(c - r0 * 0.25, c - r0 * 0.3, r0 * 0.1, c, c, r0 * (1.15 + orb.lvl * 0.3));
    g.addColorStop(0, `hsla(${h},${sat}%,${L.l + 16}%,${L.a + 0.2})`); g.addColorStop(0.6, `hsla(${h},${sat}%,${L.l}%,${L.a * 0.8})`); g.addColorStop(1, `hsla(${h},${sat}%,${L.l - 10}%,0)`);
    cx.fillStyle = g; cx.fill();
  }
  cx.globalCompositeOperation = 'source-over';
  const gl = cx.createRadialGradient(c, c, r0 * 0.2, c, c, r0 * 1.7); gl.addColorStop(0, `hsla(${orb.hue},100%,60%,${0.1 + orb.lvl * 0.35})`); gl.addColorStop(1, 'transparent'); cx.fillStyle = gl; cx.fillRect(0, 0, W, W);
  // listeners orbit as small lights: you are never listening alone
  const dots = Math.min(orb.listeners, 40); const golden = 2.399963;
  for (let i = 0; i < dots; i++) {
    const a = i * golden + tt * (0.12 + (i % 5) * 0.025); const rr = R * (0.72 + 0.11 * ((i * 7) % 5) / 4); const tw = 0.55 + 0.45 * Math.sin(tt * 2 + i);
    cx.fillStyle = `hsla(${(orb.hue + (i % 7) * 12) % 360},100%,82%,${0.35 + tw * 0.55})`; cx.beginPath(); cx.arc(c + Math.cos(a) * rr, c + Math.sin(a) * rr, 2 + (i % 3) * 0.7, 0, 7); cx.fill();
  }
  // shockwave when the microphone changes hands
  if (orb.shock < 1) { cx.strokeStyle = `hsla(${orb.hue},100%,75%,${(1 - orb.shock) * 0.8})`; cx.lineWidth = 3 * (1 - orb.shock) + 1; cx.beginPath(); cx.arc(c, c, r0 + (R * 0.95 - r0) * orb.shock, 0, 7); cx.stroke(); }
}

// ======== per-frame ========
function frame(t) {
  const s = S.snap; if (s) {
    const n = shown.snap?.now || s.now; const left = n.endsAt - serverNow();
    $('#clock').textContent = n.status === 'live' ? clock(left) : n.status === 'settling' ? '…' : '–:––';
    stage.classList.toggle('closing', n.status === 'live' && left > 0 && left <= 10000);
  }
  drawOrb(t); requestAnimationFrame(frame);
}

// ======== the stage ========
function enter() { if (reduce) return; for (const el of $('#display').children) { el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); } }
function fillStage(n) {
  const live = n.status === 'live';
  stage.classList.toggle('live', live); stage.classList.toggle('idle', n.status === 'empty');
  orb.hueT = live ? (n.speaker.hue ?? IDLE_HUE) : IDLE_HUE; orb.listeners = n.listeners;
  const who = $('#who'), quote = $('#quote'), tags = $('#tags');
  if (live) {
    const sp = n.speaker;
    who.innerHTML = `<button data-sp="${esc(sp.id)}" aria-label="פרופיל של ${esc(sp.name)}">${avatarHtml(sp, 'mini')}<span>${esc(sp.name)}${sp.city ? ` <i class="city">· ${esc(sp.city)}</i>` : ''}</span></button>`;
    quote.className = 'quote'; quote.textContent = n.recording.title;
    tags.innerHTML = [n.recording.demo ? '<span class="tag demo">קול לדוגמה</span>' : '', n.recording.kind === 'daily' ? '<span class="tag daily">שאלת היום</span>' : '', ...n.recording.topics.slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`)].join('');
    $('#onair-lbl').textContent = 'ON AIR';
  } else if (n.status === 'empty') {
    who.innerHTML = `<span>המיקרופון פנוי</span>`; quote.className = 'quote q-empty'; quote.textContent = 'העולם מחכה לקול הראשון. אולי שלכם?'; tags.innerHTML = ''; $('#onair-lbl').textContent = 'פנוי';
  } else { who.innerHTML = '<span>מחליפים דובר…</span>'; quote.textContent = ''; tags.innerHTML = ''; }
  setNum($('#ears-n'), n.listeners); renderReacts(n); enter(); updateListenLabel();
}
function goLive(n) {
  if (n.status !== 'live') return; orb.shock = 0;
  const me = n.speaker.id === S.userId; haptic(me ? [30, 60, 30, 60, 90] : [14, 40, 14]); chime(player.ctx, me ? 'win' : 'go');
  if (me) { confetti(); toast('התור שלכם הגיע! כולם שומעים אתכם עכשיו 🎙', { kind: 'good', ms: 4600 }); }
}
const stageKey = (n) => `${n.idx}:${n.status}:${n.speaker?.id || ''}:${n.recording?.id || ''}`;
function updateStage(snap) {
  const n = snap.now; const k = stageKey(n); orb.listeners = n.listeners;
  if (n.status === 'settling' && shown.key) return;
  if (k === shown.key) { shown.snap = snap; setNum($('#ears-n'), n.listeners); renderReacts(n); return; }
  if (!shown.key) { shown = { key: k, idx: n.idx, snap }; fillStage(n); orb.hue = orb.hueT; return; }
  const prev = shown.snap?.now; stage.classList.add('handoff'); orb.scaleT = 0.62; clearTimeout(handoffT);
  handoffT = setTimeout(() => { const cur = S.snap; shown = { key: stageKey(cur.now), idx: cur.now.idx, snap: cur }; fillStage(cur.now); orb.scaleT = 1; stage.classList.remove('handoff'); document.title = cur.now.status === 'live' ? `${cur.now.speaker.name} · המיקרופון של העולם` : 'המיקרופון של העולם'; goLive(cur.now); }, reduce ? 0 : 450);
  if (prev?.status === 'live' && lastListened === prev.idx && prev.speaker?.id !== S.userId) askRating(prev);
}

// ======== reactions ========
const RICON = {
  interested: '<svg class="i" viewBox="0 0 24 24"><path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9zM18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/></svg>',
  agree: '<svg class="i" viewBox="0 0 24 24"><path d="M7.5 11v9H4.5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM7.5 11l3.2-6.2a1.6 1.6 0 0 1 3 .9L13 9.5h5.3a1.8 1.8 0 0 1 1.8 2.2l-1.3 6.5a2 2 0 0 1-2 1.6H7.5"/></svg>',
  disagree: '<svg class="i" viewBox="0 0 24 24"><path d="M7.5 13V4H4.5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1zM7.5 13l3.2 6.2a1.6 1.6 0 0 0 3-.9L13 14.5h5.3a1.8 1.8 0 0 0 1.8-2.2l-1.3-6.5a2 2 0 0 0-2-1.6H7.5"/></svg>',
  more: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 8.5v7M8.5 12h7"/></svg>',
  share: '<svg class="i" viewBox="0 0 24 24"><path d="M12 15V3.5M7.5 8 12 3.5 16.5 8M5 12.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-6.5"/></svg>',
};
const lastCnt = { idx: null }; const recentMine = {};
function renderReacts(n) {
  const box = $('#reacts'); const live = n.status === 'live'; const idx = n.idx;
  if (mine.idx !== idx) { mine.idx = idx; mine.set = new Set(n.myReactions || []); }
  const cnt = n.reactions || {};
  if (!box.children.length) box.innerHTML = REACT.map(([k, l]) => `<button class="react" data-r="${k}" aria-label="${l}" title="${l}">${RICON[k]}<b></b></button>`).join('') + `<button class="react" data-share aria-label="שיתוף" title="שיתוף">${RICON.share}</button>`;
  for (const b of box.children) {
    const k = b.dataset.r; if (!k) continue; b.disabled = !live; b.classList.toggle('on', mine.set.has(k)); b.setAttribute('aria-pressed', mine.set.has(k));
    const nb = b.querySelector('b'); const c = cnt[k] || 0; const was = nb.dataset.n === undefined ? null : Number(nb.dataset.n);
    if (was !== c) { nb.dataset.n = c; nb.textContent = c || ''; if (was !== null) bump(nb); }
  }
  lastCnt.idx = idx;
}
async function share() {
  const n = shown.snap?.now || S.snap.now; const url = location.origin + '/?slot=' + n.idx; const text = n.status === 'live' ? `${n.speaker.name}: ״${n.recording.title}״ · עכשיו על המיקרופון של העולם` : 'המיקרופון של העולם: מיקרופון אחד, כל העולם מקשיב'; haptic(8);
  try { if (navigator.share) { await navigator.share({ title: 'המיקרופון של העולם', text, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('הקישור הועתק ✓', { kind: 'good', ms: 1800 }); } catch { toast(esc(url), { ms: 5000 }); }
}
$('#reacts').addEventListener('click', async (e) => {
  if (e.target.closest('[data-share]')) return share();
  const b = e.target.closest('.react'); if (!b || b.disabled) return; const k = b.dataset.r; const idx = shown.snap?.now.idx; if (idx == null) return;
  const turnOn = !mine.set.has(k); const meta = REACT.find((x) => x[0] === k); const sp = shown.snap.now.speaker;
  if (turnOn) { const r0 = b.getBoundingClientRect(); burst(r0.left + r0.width / 2, r0.top + 22, [meta[2], '✨'], 7); haptic(12); recentMine[k] = Date.now(); mine.set.add(k); } else mine.set.delete(k);
  const curNow = () => (S.snap.now.idx === shown.snap.now.idx ? S.snap.now : shown.snap.now); renderReacts(curNow());
  const r = await api('/api/react', { method: 'POST', body: { slotIdx: idx, type: k, on: turnOn } });
  if (r.ok) toast(turnOn ? `נרשם · ${esc(meta[1])}<span class="sub">ל${esc(sp?.name || 'שידור')}</span>` : `בוטל · ${esc(meta[1])}`, { ms: 1500 });
  else { toast(esc(r.message || 'לא נשמר'), { kind: 'bad' }); if (turnOn) mine.set.delete(k); renderReacts(curNow()); }
});
let lastTap = { t: 0, x: 0, y: 0 };      // double-tap on the orb = "I agree"
stage.addEventListener('pointerup', (e) => {
  const now = performance.now();
  if (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 50) {
    lastTap.t = 0; if (S.snap?.now.status !== 'live') return; burst(e.clientX, e.clientY, ['👍', '✨', '💛'], 9, { spread: 90, rise: 170 }); haptic(14);
    const ag = $('[data-r=agree]'); if (ag && !ag.disabled && !ag.classList.contains('on')) ag.click();
  } else lastTap = { t: now, x: e.clientX, y: e.clientY };
});

// ======== the line of voices ========
const etaTxt = (ms) => { if (ms == null) return ''; const d = ms - serverNow(); if (d <= 1500) return 'עכשיו'; if (d < 75000) return 'עוד רגע'; return `בעוד ${Math.round(d / 60000)} דק׳`; };
let lineSig = '';
function renderLine(s) {
  const q = s.queue || { total: 0, items: [] }; const track = $('#line-track');
  const sig = JSON.stringify(q.items.map((x) => [x.id, x.title, x.mine, Math.floor((x.etaMs || 0) / 30000)])) + q.total; if (sig === lineSig) return; lineSig = sig;
  $('#line-t').textContent = q.total ? 'התור שמחכה למיקרופון' : 'התור ריק';
  $('#line-n').textContent = q.total ? `${q.total} ${q.total === 1 ? 'קול' : 'קולות'}` : 'אתם יכולים להיות הבאים';
  const cards = q.items.map((u, i) => `<button class="vc ${u.mine ? 'mine' : i === 0 ? 'first' : ''}" ${u.mine ? 'data-act="status"' : `data-sp="${esc(u.id)}"`} aria-label="${esc(u.name)}, ${u.mine ? 'אתם' : `מקום ${i + 1} בתור`}">${avatarHtml(u, 'xs')}<span class="t"><b>${u.mine ? 'אתם' : esc(u.name)}</b><small>${i === 0 && !u.mine ? 'הבא · ' : ''}${esc(etaTxt(u.etaMs))}${u.demo ? ' · דוגמה' : ''}</small></span></button>`);
  cards.push(`<button class="vc join" data-act="join"><span class="plus">＋</span>${q.items.some((x) => x.mine) ? 'הקלטה נוספת' : 'להיכנס לתור'}</button>`);
  track.innerHTML = cards.join('');
}
$('#line-track').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (!b) return; if (b.dataset.act === 'join') openBooth(); if (b.dataset.act === 'status') openBooth({ view: 'status' }); });
setInterval(() => { lineSig = ''; if (S.snap) renderLine(S.snap); }, 15000);

function renderTop(s) {
  $('#q-text').textContent = s.question.text; $('#q-count').textContent = s.question.answered ? `${s.question.answered} תשובות` : '';
  const me = s.me; $('#me-avatar').innerHTML = me?.hasProfile ? (me.photo ? `<img alt="" src="/media/avatar/${me.id}">` : esc(me.emoji)) : '🎙'; $('#me-avatar').style.setProperty('--h', me?.hue ?? 30);
  const un = me?.unread || 0; $('#bell-dot').hidden = !un; $('#bell-dot').textContent = un;
  const qp = me?.queue?.position; const sp = $('#btn-speak');
  if (qp) { $('#speak-lbl').textContent = qp === 1 ? 'אתם הבאים בתור!' : `אתם בתור · מקום ${qp}`; $('#speak-sub').textContent = me.queue.etaMs ? etaTxt(me.queue.etaMs) + ' · הקישו לפרטים' : 'הקישו לפרטים'; }
  else { $('#speak-lbl').textContent = s.now.status === 'empty' && !s.queue?.total ? 'היו הקול הראשון' : 'דברו עכשיו'; $('#speak-sub').textContent = 'חינם · בלי הרשמה · עד דקה'; }
  sp.dataset.mode = qp ? 'status' : 'new';
}

// ======== listening ========
function updateListenLabel() {
  const l = player.enabled; const n = (shown.snap || S.snap)?.now; const lbl = $('#sw-lbl'); if (!n) return;
  lbl.textContent = !l ? (n.status === 'live' ? '🔊 הקישו כדי להקשיב' : 'הקישו להפעלת שמע') : n.status === 'live' ? '🎧 מקשיבים · מסונכרן' : 'מחכים לקול הבא';
}
async function setListening(want) {
  const sw = $('#sw');
  if (want) {
    try { await player.enable(); } catch { toast('הדפדפן חסם את השמע. נסו שוב.', { kind: 'bad' }); return; }
    sw.setAttribute('aria-pressed', 'true'); localStorage.setItem('wm_listen', '1');
    const res = await player.sync(S.snap.now); if (res === 'failed') toast('לא הצלחנו לטעון את ההקלטה. מנסים שוב בשידור הבא.', { kind: 'bad' });
    player.heartbeat(() => (S.snap.now.status === 'live' ? (lastListened = S.snap.now.idx) : null)); lastListened = S.snap.now.status === 'live' ? S.snap.now.idx : null;
  } else { player.disable(); sw.setAttribute('aria-pressed', 'false'); localStorage.setItem('wm_listen', '0'); }
  updateListenLabel();
}
$('#sw').addEventListener('click', (e) => { if (e.detail === 2) return; setListening(!player.enabled); });
if (localStorage.getItem('wm_listen') === '1') document.addEventListener('pointerdown', () => { if (!player.enabled) setListening(true); }, { once: true });
window.__listen = setListening; window.__settings = () => openSettings();

function askRating(prev) {
  const w = document.createElement('div'); w.style.cssText = 'display:flex;flex-direction:column;gap:4px'; w.innerHTML = `<div>איך היה ${esc(prev.speaker.name)}?<span class="sub">דירוג מאזינים</span></div><div class="stars">${[1, 2, 3, 4, 5].map((i) => `<button data-s="${i}" aria-label="${i} כוכבים">★</button>`).join('')}</div>`;
  const t = toast('', { el: w, ms: 12000 });
  w.addEventListener('click', async (e) => { const b = e.target.closest('[data-s]'); if (!b) return; const n = +b.dataset.s; $$('[data-s]', w).forEach((x) => x.classList.toggle('on', +x.dataset.s <= n)); const r = await api('/api/rate', { method: 'POST', body: { slotIdx: prev.idx, stars: n } }); if (r.ok) setTimeout(t.kill, 700); });
}

// ======== openers ========
document.addEventListener('click', (e) => { const b = e.target.closest('[data-sp]'); if (b) openProfile(b.dataset.sp); });
$('#btn-speak').onclick = () => openBooth($('#btn-speak').dataset.mode === 'status' ? { view: 'status' } : {});
$('#btn-me').onclick = () => openMe(); $('#btn-bell').onclick = () => openSettings(); $('#qstrip').onclick = () => openQuestion(); $('#btn-help').onclick = () => openIntro();

// ======== stream events ========
function onState(s) {
  renderTop(s); updateStage(s); renderLine(s);
  const res = player.sync(s.now); res?.then?.((r) => { if (r === 'failed') toast('לא הצלחנו לטעון את ההקלטה הזו', { kind: 'bad' }); updateListenLabel(); });
}
on('state', onState);
on('recording', (r) => { if (r.status === 'approved') toast('ההקלטה אושרה ✓ אתם בתור', { kind: 'good' }); if (r.status === 'rejected') toast('ההקלטה לא עברה בדיקה. הסיבה בפרופיל שלכם.', { kind: 'bad', ms: 5000 }); });
on('results', (r) => openResult(r));
on('notification', (n) => { if (n.kind === 'you_on_air') toast(esc(n.title) + `<span class="sub">${esc(n.body)}</span>`, { kind: 'good', ms: 5000 }); });
let connT = null;
on('conn', (ok) => { clearTimeout(connT); if (ok) { $('#conn').hidden = true; return; } connT = setTimeout(() => { $('#conn').hidden = false; }, 1200); });

function deepLink(url) {
  const raw = new URL(url, location.href).searchParams.get('slot'); const slot = raw === null ? NaN : Number(raw); if (!Number.isFinite(slot) || !S.snap) return;
  const n = S.snap.now;
  if (slot === n.idx) toast('זה השידור שעכשיו באוויר. הקישו על הכדור כדי להקשיב.', { kind: 'good' });
  else if (slot < n.idx) toast(n.status === 'live' ? `הדקה ההיא כבר נגמרה. עכשיו על המיקרופון: ${esc(n.speaker.name)}` : 'הדקה ההיא כבר נגמרה. המיקרופון פנוי כרגע.', { ms: 4200 });
}
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'deeplink') deepLink(e.data.url); });

// ======== boot ========
(async function boot() {
  await syncClock(); await ensureSession(); connect(); setInterval(syncClock, 60000);
  await new Promise((r) => { if (S.snap) r(S.snap); else on('state', (s) => r(s)); });
  setTimeout(() => $('#app').classList.remove('boot'), 60);
  deepLink(location.search ? location.href : '/');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  requestAnimationFrame(frame);
  if (!localStorage.getItem('wm_intro')) setTimeout(() => openIntro({ first: true }), 500);
  window.__wm = { S, player, openBooth, orb };   // handy for tests and the console
})();
