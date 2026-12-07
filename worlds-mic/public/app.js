import { S, $, $$, on, api, esc, clock, serverNow, toast, avatarHtml, ensureSession, syncClock, connect } from './core.js';
import { Player } from './player.js';
import { I, paintIcons } from './icons.js';
import { openBooth, openMe } from './speak.js';
import { openProfile, openSettings, openQuestion, openResult, openIntro } from './sheets.js';
import { haptic, bump, setNum, chime } from './fx.js';
paintIcons();

const REACT = [['interested', 'מעניין אותי', 'sparkle'], ['agree', 'אני מסכים', 'agree'], ['disagree', 'אני לא מסכים', 'disagree'], ['more', 'רוצה לשמוע עוד', 'more']];
const player = new Player();
const stage = $('#device'); let shown = { key: '', idx: null, snap: null }; let handoffT = null; let lastListened = null;
const mine = { idx: null, set: new Set() };      // my reactions on the broadcast that is on screen
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = document.documentElement.style;

// ======== the stage: a ring that counts the minute, echoes that breathe with the voice, a halo and a glow that wear the speaker's colour ========
const cv = $('#ring'); const cx = cv.getContext('2d'); let W = 0;
const haloEl = $('.halo'); const glow = $('#glow'); const glow2 = $('#glow2'); const disc = $('#disc');
function fit() { const r = cv.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio || 1, 2); W = r.width; cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr); cx.setTransform(dpr, 0, 0, dpr, 0, 0); }
new ResizeObserver(fit).observe(cv);
const IDLE_HUE = 28;
const orb = { hue: IDLE_HUE, hueT: IDLE_HUE, sat: 0, satT: 0, lvl: 0, shock: 1, remain: 1, intro: 0, smooth: new Float32Array(48), live: false };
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
  const c = W / 2; const R = W / 1.18 / 2; const col = (l, a) => `hsla(${orb.hue.toFixed(1)},${orb.sat.toFixed(1)}%,${l}%,${a})`;
  // the minute: a thin ring that empties as the voice's time runs out; it draws itself in on first load
  let remain = 1; if (n && n.status === 'live') remain = Math.min(1, Math.max(0, (n.endsAt - serverNow()) / (n.endsAt - n.startsAt)));
  orb.remain += (remain - orb.remain) * 0.25;
  const rr = R * 0.955; const ease = 1 - Math.pow(1 - orb.intro, 3);
  cx.lineCap = 'round'; cx.lineWidth = 2; cx.strokeStyle = 'rgba(246,242,236,.11)'; cx.beginPath(); cx.arc(c, c, rr, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ease); cx.stroke();
  if (live) {
    const a0 = -Math.PI / 2, a1 = a0 + Math.PI * 2 * orb.remain;
    cx.save(); cx.shadowColor = col(66, 0.9); cx.shadowBlur = 14; cx.lineWidth = 3.6; cx.strokeStyle = col(76, 1); cx.beginPath(); cx.arc(c, c, rr, a0, a1); cx.stroke(); cx.restore();
    const hx = c + Math.cos(a1) * rr, hy = c + Math.sin(a1) * rr; cx.fillStyle = '#fff'; cx.beginPath(); cx.arc(hx, hy, 4.6, 0, 7); cx.fill();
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
const IDLE_DISC = '<img class="idle-img" alt="" src="/art/grille.webp">';
function fillStage(n) {
  const live = n.status === 'live';
  stage.classList.toggle('live', live); stage.classList.toggle('idle', n.status === 'empty');
  orb.hueT = live ? (n.speaker.hue ?? IDLE_HUE) : IDLE_HUE; orb.satT = live ? 74 : 0; orb.listeners = n.listeners;
  const who = $('#who'), quote = $('#quote'), tags = $('#tags');
  if (live) {
    const sp = n.speaker; disc.innerHTML = avatarHtml(sp);
    who.innerHTML = `<button class="who-btn" data-sp="${esc(sp.id)}" aria-label="פרופיל של ${esc(sp.name)}"><b>${esc(sp.name)}</b>${sp.city ? `<small>${esc(sp.city)}</small>` : ''}</button>`;
    quote.className = 'quote'; quote.textContent = n.recording.title;
    tags.innerHTML = [n.recording.demo ? '<span class="tag">קול לדוגמה</span>' : '', n.recording.kind === 'daily' ? '<span class="tag daily">שאלת היום</span>' : '', ...n.recording.topics.slice(0, 2).map((t) => `<span class="tag">${esc(t)}</span>`)].join('');
    $('#onair-lbl').textContent = 'ON AIR';
  } else if (n.status === 'empty') {
    disc.innerHTML = IDLE_DISC;
    who.innerHTML = `<span class="who-empty">המיקרופון פנוי</span>`; quote.className = 'quote q-empty'; quote.textContent = 'העולם מחכה לקול הראשון. אולי שלכם?'; tags.innerHTML = ''; $('#onair-lbl').textContent = 'פנוי';
  } else { who.innerHTML = '<span class="who-empty">מחליפים דובר…</span>'; quote.textContent = ''; tags.innerHTML = ''; }
  setNum($('#ears-n'), n.listeners); renderReacts(n); enter(); updateListenLabel();
}
function goLive(n) {
  if (n.status !== 'live') return; orb.shock = 0;
  const me = n.speaker.id === S.userId; haptic(me ? [30, 60, 30, 60, 90] : [14, 40, 14]); chime(player.ctx, me ? 'win' : 'go');
  if (me) toast(`התור שלכם הגיע<span class="sub">כולם שומעים אתכם עכשיו</span>`, { kind: 'good', ms: 4600 });
}
const stageKey = (n) => `${n.idx}:${n.status}:${n.speaker?.id || ''}:${n.recording?.id || ''}`;
function updateStage(snap) {
  const n = snap.now; const k = stageKey(n); orb.listeners = n.listeners;
  if (n.status === 'settling' && shown.key) return;
  if (k === shown.key) { shown.snap = snap; setNum($('#ears-n'), n.listeners); renderReacts(n); return; }
  if (!shown.key) { shown = { key: k, idx: n.idx, snap }; fillStage(n); orb.hue = orb.hueT; orb.sat = orb.satT; return; }
  const prev = shown.snap?.now; stage.classList.add('handoff'); clearTimeout(handoffT);
  handoffT = setTimeout(() => { const cur = S.snap; shown = { key: stageKey(cur.now), idx: cur.now.idx, snap: cur }; fillStage(cur.now); stage.classList.remove('handoff'); document.title = cur.now.status === 'live' ? `${cur.now.speaker.name} · המיקרופון של העולם` : 'המיקרופון של העולם'; goLive(cur.now); }, reduce ? 0 : 320);
  if (prev?.status === 'live' && lastListened === prev.idx && prev.speaker?.id !== S.userId) askRating(prev);
}

// ======== reactions ========
const lastCnt = { idx: null };
function renderReacts(n) {
  const box = $('#reacts'); const live = n.status === 'live'; const idx = n.idx;
  if (mine.idx !== idx) { mine.idx = idx; mine.set = new Set(n.myReactions || []); }
  const cnt = n.reactions || {};
  if (!box.children.length) box.innerHTML = REACT.map(([k, l, ic]) => `<button class="react" data-r="${k}" aria-label="${l}" title="${l}">${I[ic]}<b></b></button>`).join('') + `<button class="react" data-share aria-label="שיתוף" title="שיתוף">${I.share}<b></b></button>`;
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
  try { await navigator.clipboard.writeText(url); toast('הקישור הועתק', { kind: 'good', ms: 1800 }); } catch { toast(esc(url), { ms: 5000 }); }
}
$('#reacts').addEventListener('click', async (e) => {
  if (e.target.closest('[data-share]')) return share();
  const b = e.target.closest('.react'); if (!b || b.disabled) return; const k = b.dataset.r; const idx = shown.snap?.now.idx; if (idx == null) return;
  const turnOn = !mine.set.has(k); const meta = REACT.find((x) => x[0] === k); const sp = shown.snap.now.speaker;
  if (turnOn) { haptic(12); mine.set.add(k); b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); } else mine.set.delete(k);
  const curNow = () => (S.snap.now.idx === shown.snap.now.idx ? S.snap.now : shown.snap.now); renderReacts(curNow());
  const r = await api('/api/react', { method: 'POST', body: { slotIdx: idx, type: k, on: turnOn } });
  if (r.ok) toast(turnOn ? `נרשם · ${esc(meta[1])}<span class="sub">ל${esc(sp?.name || 'שידור')}</span>` : `בוטל · ${esc(meta[1])}`, { ms: 1500 });
  else { toast(esc(r.message || 'לא נשמר'), { kind: 'bad' }); if (turnOn) mine.set.delete(k); renderReacts(curNow()); }
});

// ======== the line of voices ========
const etaTxt = (ms) => { if (ms == null) return ''; const d = ms - serverNow(); if (d <= 1500) return 'עכשיו'; if (d < 75000) return 'עוד רגע'; return `בעוד ${Math.round(d / 60000)} דק׳`; };
let lineSig = '';
function renderLine(s) {
  const q = s.queue || { total: 0, items: [] }; const track = $('#line-track');
  const sig = JSON.stringify(q.items.map((x) => [x.id, x.title, x.mine, Math.floor((x.etaMs || 0) / 30000)])) + q.total; if (sig === lineSig) return; lineSig = sig;
  $('#line-t').textContent = q.total ? 'הבאים בתור' : 'התור ריק';
  $('#line-n').textContent = q.total ? `${q.total} ${q.total === 1 ? 'קול' : 'קולות'}` : '';
  if (!q.items.length) { track.innerHTML = `<div class="empty-row"><img class="empty-art" alt="" src="/art/lonely.webp"><b>אף אחד לא מחכה</b><span>הקלטה של דקה, ואתם הבאים על המיקרופון.</span></div>`; return; }
  const rows = q.items.slice(0, 6).map((u, i) => `<button class="vc ${u.mine ? 'mine' : i === 0 ? 'first' : ''}" ${u.mine ? 'data-act="status"' : `data-sp="${esc(u.id)}"`} aria-label="${esc(u.name)}, ${u.mine ? 'אתם' : `מקום ${i + 1} בתור`}">${avatarHtml(u, 'xs')}<span class="t"><b>${u.mine ? `${esc(u.name || 'אתם')} · אתם` : esc(u.name)}</b><small>${esc(u.title || '')}</small></span><span class="end">${esc(etaTxt(u.etaMs))}${u.demo ? ' · דוגמה' : ''}</span></button>`);
  if (q.total > rows.length) rows.push(`<div class="vc more-row"><span class="t"><small>ועוד ${q.total - rows.length} קולות מחכים</small></span></div>`);
  track.innerHTML = rows.join('');
}
$('#line-track').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (!b) return; if (b.dataset.act === 'status') openBooth({ view: 'status' }); });
setInterval(() => { lineSig = ''; if (S.snap) renderLine(S.snap); }, 15000);

function renderTop(s) {
  $('#q-text').textContent = s.question.text; $('#q-count').textContent = s.question.answered ? `${s.question.answered} תשובות` : 'עוד אף אחד לא ענה';
  const me = s.me; const av = $('#me-avatar');
  if (me?.hasProfile) { av.innerHTML = avatarHtml(me).replace(/^<span[^>]*>|<\/span>$/g, ''); av.classList.add('has'); av.style.setProperty('--h', me.hue ?? 30); } else if (av.classList.contains('has')) { av.classList.remove('has'); av.innerHTML = I.user; }
  const un = me?.unread || 0; $('#bell-dot').hidden = !un; $('#bell-dot').textContent = un;
  const qp = me?.queue?.position; const sp = $('#btn-speak');
  if (qp) $('#speak-lbl').textContent = qp === 1 ? 'אתם הבאים בתור' : `אתם בתור · מקום ${qp}`;
  else $('#speak-lbl').textContent = s.now.status === 'empty' && !s.queue?.total ? 'היו הקול הראשון' : 'דברו עכשיו';
  sp.dataset.mode = qp ? 'status' : 'new';
}

// ======== listening ========
function updateListenLabel() {
  const l = player.enabled; const n = (shown.snap || S.snap)?.now; const lbl = $('#sw-lbl'); if (!n) return;
  stage.classList.toggle('listening', l);
  lbl.querySelector('b').textContent = n.status === 'live' ? 'הקישו להקשיב' : 'הקישו להפעלת שמע';
  const bl = $('#btn-listen'); bl.setAttribute('aria-pressed', String(l)); bl.innerHTML = l ? I.speaker : I.speakerOff; bl.setAttribute('aria-label', l ? 'כיבוי השמע' : 'הפעלת השמע');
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
$('#sw').addEventListener('click', () => { haptic(8); setListening(!player.enabled); });
$('#btn-listen').addEventListener('click', () => { haptic(8); setListening(!player.enabled); });
if (localStorage.getItem('wm_listen') === '1') document.addEventListener('pointerdown', () => { if (!player.enabled) setListening(true); }, { once: true });
window.__listen = setListening; window.__settings = () => openSettings();

function askRating(prev) {
  const w = document.createElement('div'); w.innerHTML = `<div>איך היה ${esc(prev.speaker.name)}?<span class="sub">דירוג מאזינים</span></div><div class="stars">${[1, 2, 3, 4, 5].map((i) => `<button data-s="${i}" aria-label="${i} כוכבים">★</button>`).join('')}</div>`;
  const t = toast('', { el: w, ms: 12000 });
  w.addEventListener('click', async (e) => { const b = e.target.closest('[data-s]'); if (!b) return; const n = +b.dataset.s; $$('[data-s]', w).forEach((x) => x.classList.toggle('on', +x.dataset.s <= n)); const r = await api('/api/rate', { method: 'POST', body: { slotIdx: prev.idx, stars: n } }); if (r.ok) setTimeout(t.kill, 700); });
}

// ======== openers ========
document.addEventListener('click', (e) => { const b = e.target.closest('[data-sp]'); if (b) openProfile(b.dataset.sp); });
$('#btn-speak').onclick = () => { haptic(10); openBooth($('#btn-speak').dataset.mode === 'status' ? { view: 'status' } : {}); };
$('#btn-me').onclick = () => openMe(); $('#btn-bell').onclick = () => openSettings(); $('#qstrip').onclick = () => openQuestion(); $('#btn-help').onclick = () => openIntro();
addEventListener('scroll', () => $('#top').classList.toggle('scrolled', scrollY > 6), { passive: true });

// ======== stream events ========
function onState(s) {
  renderTop(s); updateStage(s); renderLine(s);
  const res = player.sync(s.now); res?.then?.((r) => { if (r === 'failed') toast('לא הצלחנו לטעון את ההקלטה הזו', { kind: 'bad' }); updateListenLabel(); });
}
on('state', onState);
on('recording', (r) => { if (r.status === 'approved') toast('ההקלטה אושרה<span class="sub">אתם בתור</span>', { kind: 'good' }); if (r.status === 'rejected') toast('ההקלטה לא עברה בדיקה<span class="sub">הסיבה בפרופיל שלכם</span>', { kind: 'bad', ms: 5000 }); });
on('results', (r) => openResult(r));
on('notification', (n) => { if (n.kind === 'you_on_air') toast(esc(n.title) + `<span class="sub">${esc(n.body)}</span>`, { kind: 'good', ms: 5000 }); });
let connT = null;
on('conn', (ok) => { clearTimeout(connT); if (ok) { $('#conn').hidden = true; return; } connT = setTimeout(() => { $('#conn').hidden = false; }, 1200); });

function deepLink(url) {
  const raw = new URL(url, location.href).searchParams.get('slot'); const slot = raw === null ? NaN : Number(raw); if (!Number.isFinite(slot) || !S.snap) return;
  const n = S.snap.now;
  if (slot === n.idx) toast('זה השידור שעכשיו באוויר<span class="sub">הקישו על העיגול כדי להקשיב</span>', { kind: 'good' });
  else if (slot < n.idx) toast(n.status === 'live' ? `הדקה ההיא כבר נגמרה<span class="sub">עכשיו על המיקרופון: ${esc(n.speaker.name)}</span>` : 'הדקה ההיא כבר נגמרה<span class="sub">המיקרופון פנוי כרגע</span>', { ms: 4200 });
}
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'deeplink') deepLink(e.data.url); });

// ======== boot ========
setTimeout(() => $('#app').classList.remove('boot'), 2500);
(async function boot() {
  await Promise.race([syncClock(2), new Promise((r) => setTimeout(r, 2500))]); await ensureSession(); connect(); setInterval(syncClock, 60000);
  await new Promise((r) => { if (S.snap) r(S.snap); else on('state', (s) => r(s)); });
  setTimeout(() => $('#app').classList.remove('boot'), 60);
  deepLink(location.search ? location.href : '/');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  requestAnimationFrame(frame);
  if (!localStorage.getItem('wm_intro')) setTimeout(() => openIntro({ first: true }), 700);
  window.__wm = { S, player, openBooth, orb };   // handy for tests and the console
})();
