import { S, $, $$, on, api, esc, clock, serverNow, toast, avatarHtml, ensureSession, syncClock, connect, NATIVE, saved } from './core.js';
import { Player } from './player.js';
import { I, paintIcons } from './icons.js';
import { openBooth, openMe } from './speak.js';
import { openProfile, openSettings, openLine, openResult, openIntro, openAuth, signOut, openHistory, openBlocked, openDeleteAccount, openSaved } from './sheets.js';
import { haptic, bump, setNum, chime } from './fx.js';
paintIcons();

const REACT = [['save', 'שמירת ההקלטה אצלי', 'heart'], ['more', 'מעקב אחרי הקול הזה', 'more']];   // the heart (under the listeners) is private: it keeps the recording for me. The plus on the right follows the speaker
const player = new Player();
const stage = $('#device'); let shown = { key: '', idx: null, snap: null }; let handoffT = null; let lastListened = null;
const mine = { idx: null, set: new Set() };      // my reactions on the broadcast that is on screen
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement.style;

// ======== the stage: a ring that counts the minute, echoes that breathe with the voice, a halo and a glow that wear the speaker's colour ========
const cv = $('#ring'); const cx = cv.getContext('2d'); let W = 0;
const haloEl = null; const glow = $('#glow'); const glow2 = $('#glow2'); const disc = $('#disc');
function fit() { const r = cv.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio || 1, 2); W = r.width; cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); cx.setTransform(dpr, 0, 0, dpr, 0, 0); }
new ResizeObserver(fit).observe(cv);
const IDLE_HUE = 204;
const orb = { hue: IDLE_HUE, hueT: IDLE_HUE, sat: 90, satT: 90, lvl: 0, shock: 1, remain: 1, intro: 0, smooth: new Float32Array(48), live: false };
const hueLerp = (a, b, k) => { let d = ((b - a + 540) % 360) - 180; return (a + d * k + 360) % 360; };
let lastVar = { h: -1, s: -1 };
function drawOrb(t) {
  const s = S.snap; const n = shown.snap?.now || s?.now; const live = !!n && n.status === 'live' && stage.classList.contains('live'); orb.live = live;
  const bins = player.read();
  if (bins) { for (let i = 0; i < 48; i++) orb.smooth[i] += (bins[Math.min(47, Math.floor(i * 0.5))] / 255 - orb.smooth[i]) * 0.4; } else for (let i = 0; i < 48; i++) orb.smooth[i] *= 0.9;
  let avg = 0; for (let i = 0; i < 24; i++) avg += orb.smooth[i]; avg /= 24;
  const breathe = live ? 0.1 + 0.06 * Math.sin(t / 900) : 0.03 + 0.02 * Math.sin(t / 1600);
  const target = live ? Math.min(1, avg * 2.6 + breathe) : breathe;
  orb.lvl += (target - orb.lvl) * 0.16;
  orb.hue = hueLerp(orb.hue, orb.hueT, 0.05); orb.sat += (orb.satT - orb.sat) * 0.05; orb.shock = Math.min(1, orb.shock + 0.016); orb.intro = Math.min(1, orb.intro + 0.012);
  if (Math.abs(orb.hue - lastVar.h) > 0.5 || Math.abs(orb.sat - lastVar.s) > 0.4) { lastVar = { h: orb.hue, s: orb.sat }; root.setProperty('--h', orb.hue.toFixed(1)); root.setProperty('--sat', orb.sat.toFixed(1)); }
  const pulse = 1 + orb.lvl * 0.05;
  disc.style.transform = `scale(${(1 + orb.lvl * 0.035).toFixed(4)})`;
  if (haloEl) haloEl.style.transform = `scale(${pulse.toFixed(4)})`;
  if (glow) { glow.style.transform = `scale(${(1 + orb.lvl * 0.16).toFixed(3)})`; glow.style.opacity = (0.55 + orb.lvl * 0.5).toFixed(3); }
  cx.clearRect(0, 0, W, W); if (!W) return;
  const c = W / 2; const R = W / 1.18 / 2; const col = (l, a) => `hsla(204,90%,${Math.max(40, l - 30)}%,${a})`;
  // the minute: a thin ring that empties as the voice's time runs out; it draws itself in on first load
  let remain = 1; if (n && n.status === 'live') remain = Math.min(1, Math.max(0, (n.endsAt - serverNow()) / (n.endsAt - n.startsAt)));
  orb.remain += (remain - orb.remain) * 0.25;
  const rr = R * 0.955; const ease = 1 - Math.pow(1 - orb.intro, 3);
  cx.lineCap = 'round'; cx.lineWidth = 2; cx.strokeStyle = 'rgba(46,160,240,.16)'; cx.beginPath(); cx.arc(c, c, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ease); cx.stroke();
  if (live) {
    const a0 = -Math.PI / 2, a1 = a0 + Math.PI * 2 * orb.remain;
    cx.save(); cx.shadowColor = col(66, 0.9); cx.shadowBlur = 14; cx.lineWidth = 3.6; cx.strokeStyle = col(76, 1); cx.beginPath(); cx.arc(c, c, rr, a0, a1); cx.stroke(); cx.restore();
    const hx = c + Math.cos(a1) * rr, hy = c + Math.sin(a1) * rr; cx.fillStyle = '#1788de'; cx.beginPath(); cx.arc(hx, hy, 4.6, 0, 7); cx.fill();
  }
  // the echoes: two rings between the disc and the minute that swell with the sound
  const dim = live ? 1 : 0.4; const tt = reduce ? 0 : t / 1000;
  for (let k = 0; k < 2; k++) {
    const r = R * (0.735 + k * 0.085 + orb.lvl * (0.05 + k * 0.045) + 0.006 * Math.sin(tt * 1.3 + k));
    cx.lineWidth = 1.4; cx.strokeStyle = col(80, ((0.26 - k * 0.1) + orb.lvl * 0.5) * dim * (live ? 1 : 0.7)); cx.beginPath(); cx.arc(c, c, r, 0, 7); cx.stroke();
  }
  if (orb.shock < 1) { cx.lineWidth = 2; cx.strokeStyle = col(86, (1 - orb.shock) * 0.8); cx.beginPath(); cx.arc(c, c, R * (0.7 + 0.45 * (1 - Math.pow(1 - orb.shock, 3))), 0, 7); cx.stroke(); }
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

// ======== the stage content ========
function enter() { if (reduce) return; for (const el of $('#display').children) { el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); } }
const IDLE_DISC = I.mark.replace('class="i mk"', 'class="i mk idle-mark"');
function fillStage(n) {
  const live = n.status === 'live';
  stage.classList.toggle('live', live); stage.classList.toggle('idle', n.status === 'empty');
  orb.listeners = n.listeners;
  const who = $('#who'), quote = $('#quote'), tags = $('#tags'); tags.innerHTML = '';
  if (live) {
    const sp = n.speaker;
    who.innerHTML = `<button class="who-btn" data-sp="${esc(sp.id)}" aria-label="הפרופיל של ${esc(sp.name)}"><b>${esc(sp.name)}</b>${sp.city ? `<small>${esc(sp.city)}</small>` : ''}</button>`;
    const muted = (S.snap?.me?.blocked || []).includes(sp.id);
    quote.className = 'quote' + (muted ? ' q-empty' : ''); quote.textContent = muted ? 'חסמתם את הקול הזה. לא תשמעו אותו.' : n.recording.title;
    $('#onair-lbl').textContent = 'ON AIR'; tags.innerHTML = (n.recording.topics?.length ? n.recording.topics : ['שיחה חופשית']).slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`).join('');
  } else if (n.status === 'empty') {
    who.innerHTML = `<span class="who-empty">המיקרופון פנוי</span>`; quote.className = 'quote q-empty'; quote.textContent = 'היו הקול הראשון.'; $('#onair-lbl').textContent = 'מיקרופון פתוח';
  } else { who.innerHTML = '<span class="who-empty">הקול הבא…</span>'; quote.textContent = ''; }
  setNum($('#ears-n'), n.listeners); renderReacts(n); enter(); updateListenLabel();
}
function goLive(n) {
  if (n.status !== 'live') return; orb.shock = 0;
  const me = n.speaker.id === S.userId; haptic(me ? [30, 60, 30, 60, 90] : [14, 40, 14]); chime(player.ctx, me ? 'win' : 'go');
  if (me) toast(`התור שלכם<span class="sub">עכשיו שומעים אתכם</span>`, { kind: 'good', ms: 4600 });
}
const stageKey = (n) => `${n.idx}:${n.status}:${n.speaker?.id || ''}:${n.recording?.id || ''}:${(S.snap?.me?.blocked || []).includes(n.speaker?.id) ? 'b' : ''}`;
function updateStage(snap) {
  const n = snap.now; const k = stageKey(n); orb.listeners = n.listeners;
  if (n.status === 'settling' && shown.key) return;
  if (k === shown.key) { shown.snap = snap; setNum($('#ears-n'), n.listeners); renderReacts(n); return; }
  if (!shown.key) { shown = { key: k, idx: n.idx, snap }; fillStage(n); orb.hue = orb.hueT; orb.sat = orb.satT; return; }
  const prev = shown.snap?.now; stage.classList.add('handoff'); clearTimeout(handoffT);
  handoffT = setTimeout(() => { const cur = S.snap; shown = { key: stageKey(cur.now), idx: cur.now.idx, snap: cur }; fillStage(cur.now); stage.classList.remove('handoff'); document.title = cur.now.status === 'live' ? `${cur.now.speaker.name} · קול` : 'קול'; goLive(cur.now); }, reduce ? 0 : 320);
}

// ======== reactions ========
function renderReacts(n) {
  const box = $('#reacts'); const heart = $('#heart'); const live = n.status === 'live'; const idx = n.idx;
  if (mine.idx !== idx) { mine.idx = idx; mine.set = new Set((n.myReactions || []).filter((k) => k === 'more')); }
  const mk = ([k, l, ic]) => `<button class="react ${ic}" data-r="${k}" aria-label="${l}" title="${l}">${I[ic]}</button>`;
  if (!box.children.length) { heart.innerHTML = mk(REACT[0]); box.innerHTML = mk(REACT[1]); }
  const recId = n.recording?.id;
  for (const b of [...heart.children, ...box.children]) {
    const k = b.dataset.r; const isOn = k === 'save' ? saved.has(recId) : mine.set.has(k);
    b.disabled = !live; b.classList.toggle('on', isOn); b.setAttribute('aria-pressed', String(isOn));
  }
}
const onReact = async (e) => {
  const b = e.target.closest('.react'); if (!b || b.disabled) return; const k = b.dataset.r; const n = shown.snap?.now; const idx = n?.idx; if (idx == null) return;
  const sp = n.speaker; const curNow = () => (S.snap.now.idx === n.idx ? S.snap.now : n);
  if (k === 'save') {   // the heart is private: it keeps this recording for me and is sent to nobody
    if (!n.recording) return; haptic(12); const nowOn = saved.toggle({ id: n.recording.id, title: n.recording.title, name: sp?.name });
    b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); renderReacts(curNow());
    toast(nowOn ? 'נשמר אצלכם<span class="sub">רק אתם רואים את זה. אפשר לשמוע שוב ב"אני"</span>' : 'הוסר מהשמורים', { ms: 2000 }); return;
  }
  const turnOn = !mine.set.has(k);
  if (turnOn) { haptic(12); mine.set.add(k); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } else mine.set.delete(k);
  renderReacts(curNow());
  const r = await api('/api/react', { method: 'POST', body: { slotIdx: idx, type: k, on: turnOn } });
  if (r.ok && sp && sp.id !== S.userId) api('/api/follow', { method: 'POST', body: { speakerId: sp.id, on: turnOn, slotIdx: idx } });
  if (r.ok) toast(turnOn ? `עוקבים אחרי ${esc(sp?.name || 'הקול הזה')}<span class="sub">נעדכן כשיעלו שוב</span>` : 'הפסקתם לעקוב', { ms: 1700 });
  else { toast(esc(r.message || 'לא הצלחנו לשמור'), { kind: 'bad' }); if (turnOn) mine.set.delete(k); renderReacts(curNow()); }
};
$('#reacts').addEventListener('click', onReact); $('#heart').addEventListener('click', onReact);

// ======== the line: only a count on the dock; the list lives in a sheet ========
function renderLine() { /* the line is a plain button: no counters */ }
$('#btn-line').onclick = () => { haptic(8); openLine(); };

function renderTop(s) {
  const me = s.me; const av = $('#me-avatar');
  if (me?.hasProfile) { av.innerHTML = avatarHtml(me).replace(/^<span[^>]*>|<\/span>$/g, ''); av.classList.add('has'); } else if (av.classList.contains('has')) { av.classList.remove('has'); av.innerHTML = I.user; }
  const qp = me?.queue?.position; const sp = $('#btn-speak');
  if (qp) $('#speak-lbl').textContent = qp === 1 ? 'אתם הבאים בתור' : `אתם בתור · מקום ${qp}`;
  else $('#speak-lbl').textContent = s.now.status === 'empty' && !s.queue?.total ? 'היו הקול הראשון' : 'רוצים לדבר?';
  sp.dataset.mode = qp ? 'status' : 'new';
}

// ======== the "your recording goes up in X minutes" banner ========
const bannerEl = $('#banner');
function paintBanner() {
  const s = S.snap; const q = s?.me?.queue; const n = s?.now;
  const mineLive = n?.status === 'live' && n.speaker?.id === S.userId;
  if (!q?.position || mineLive) { bannerEl.hidden = true; return; }
  const d = (q.etaMs || 0) - serverNow(); const min = Math.max(1, Math.round(d / 60000));
  bannerEl.textContent = d < 75000 ? 'התוכן שלכם יעלה בעוד פחות מדקה' : `התוכן שלכם יעלה בעוד ${min} דקות`; bannerEl.hidden = false;
}
bannerEl.onclick = () => { haptic(8); startSpeak({ status: true }); };
setInterval(paintBanner, 5000);

// ======== listening ========
// the circle shows a play button until someone listens, then the logo; the mute button sits at the side and is the only way to silence
function updateListenLabel() {
  const l = player.enabled; stage.classList.toggle('listening', l);
  const muted = !l && localStorage.getItem('wm_listen') === '0'; const mu = $('#mute');
  mu.innerHTML = muted ? I.speakerOff : I.speaker; mu.disabled = !l && !muted; mu.classList.toggle('off', muted);
  mu.setAttribute('aria-pressed', String(muted)); mu.setAttribute('aria-label', muted ? 'ביטול השתקה' : 'השתקה');
}
async function setListening(want, quiet = false) {
  if (want) {
    if (player.enabled) return;
    try { await player.enable(); } catch { if (!quiet) toast('הדפדפן חסם את השמע. הקישו שוב.', { kind: 'bad' }); return; }
    localStorage.setItem('wm_listen', '1');
    const res = await player.sync(S.snap.now); if (res === 'failed') toast('לא הצלחנו לטעון את ההקלטה. ננסה שוב בשידור הבא.', { kind: 'bad' });
    player.heartbeat(() => (S.snap.now.status === 'live' ? (lastListened = S.snap.now.idx) : null)); lastListened = S.snap.now.status === 'live' ? S.snap.now.idx : null;
  } else { player.disable(); localStorage.setItem('wm_listen', '0'); }
  updateListenLabel();
}
$('#play').addEventListener('click', () => { haptic(8); localStorage.removeItem('wm_listen'); setListening(true); });
$('#mute').addEventListener('click', () => { haptic(8); setListening(!player.enabled); });
// listening starts by itself: right away where the browser allows it, otherwise on the first touch (a browser never lets sound start without one).
// Someone who muted it is left alone; so is anyone who is in the middle of recording or signing in.
function armAutoListen() {
  if (localStorage.getItem('wm_listen') === '0') return;
  const go = (e) => { if (player.enabled || localStorage.getItem('wm_listen') === '0') return; if (e?.target?.closest?.('#sw,#mute,.booth,.auth,.intro,.sheet,#btn-speak')) return; setListening(true, true); };
  for (const ev of ['pointerdown', 'keydown', 'touchend']) document.addEventListener(ev, go, { capture: true });
  try { const c = new (window.AudioContext || window.webkitAudioContext)(); const ok = c.state === 'running'; c.close(); if (ok) go(); } catch { /* wait for a touch */ }
}
window.__listen = setListening; window.__settings = () => openSettings(); window.__history = () => openHistory(); window.__intro = () => openIntro(); window.__auth = (o) => openAuth(o); window.__signOut = () => signOut(); window.__blocked = () => openBlocked(); window.__deleteAccount = () => openDeleteAccount(); window.__saved = () => openSaved();

// ======== openers ========
document.addEventListener('click', (e) => { const b = e.target.closest('[data-sp]'); if (b) openProfile(b.dataset.sp); });
// every road to the microphone goes through here: the first time in a visit, someone without an account is offered the sign-up screen (they can carry on without one)
function startSpeak({ daily = false, status = false } = {}) {
  const m = S.snap?.me; const go = () => openBooth(status ? { view: 'status' } : { daily });
  if (status || m?.account || m?.hasProfile || sessionStorage.getItem('wm_auth_asked')) return go();
  sessionStorage.setItem('wm_auth_asked', '1'); openAuth({ mode: 'signup', onDone: () => setTimeout(go, 300), onSkip: go });
}
window.__speak = startSpeak;
$('#btn-speak').onclick = () => { haptic(10); startSpeak({ status: $('#btn-speak').dataset.mode === 'status' }); };
$('#btn-me').onclick = () => openMe();

// ======== stream events ========
function onState(s) {
  renderTop(s); updateStage(s); renderLine(s); paintBanner();
  const res = player.sync((s.me?.blocked || []).includes(s.now.speaker?.id) ? { ...s.now, recording: null } : s.now); res?.then?.((r) => { if (r === 'failed') toast('לא הצלחנו לטעון את ההקלטה', { kind: 'bad' }); updateListenLabel(); });
}
on('state', onState);
on('recording', (r) => { if (r.status === 'approved') toast('ההקלטה אושרה<span class="sub">הצטרפו לתור כדי לעלות לשידור</span>', { kind: 'good' }); if (r.status === 'rejected') toast('ההקלטה לא אושרה<span class="sub">הסיבה מופיעה בפרופיל שלכם</span>', { kind: 'bad', ms: 5000 }); });
on('results', (r) => openResult(r));
on('notification', (n) => { if (n.kind === 'you_on_air') toast(esc(n.title) + `<span class="sub">${esc(n.body)}</span>`, { kind: 'good', ms: 5000 }); });
let connT = null;
on('conn', (ok) => { clearTimeout(connT); if (ok) { $('#conn').hidden = true; return; } connT = setTimeout(() => { $('#conn').hidden = false; }, 1200); });

function deepLink(url) {
  const raw = new URL(url, location.href).searchParams.get('slot'); const slot = raw === null ? NaN : Number(raw); if (!Number.isFinite(slot) || !S.snap) return;
  const n = S.snap.now;
  if (slot === n.idx) toast('זה בשידור עכשיו<span class="sub">הקישו על הפליי כדי להקשיב</span>', { kind: 'good' });
  else if (slot < n.idx) toast(n.status === 'live' ? `הדקה הזאת כבר עברה<span class="sub">עכשיו על המיקרופון: ${esc(n.speaker.name)}</span>` : 'הדקה הזאת כבר עברה<span class="sub">המיקרופון פנוי כרגע</span>', { ms: 4200 });
}
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'deeplink') deepLink(e.data.url); });

// ======== boot ========
setTimeout(() => $('#app').classList.remove('boot'), 2500);
(async function boot() {
  await Promise.race([syncClock(2), new Promise((r) => setTimeout(r, 2500))]); await ensureSession(); connect(); setInterval(syncClock, 60000);
  await new Promise((r) => { if (S.snap) r(S.snap); else on('state', (s) => r(s)); });
  setTimeout(() => $('#app').classList.remove('boot'), 60);
  deepLink(location.search ? location.href : '/');
  if ('serviceWorker' in navigator && !NATIVE) navigator.serviceWorker.register('/sw.js').catch(() => {});
  requestAnimationFrame(frame); armAutoListen();
  if (!localStorage.getItem('wm_intro')) setTimeout(() => openIntro({ first: true }), 700);
  window.__wm = { S, player, openBooth, orb };   // handy for tests and the console
})();
