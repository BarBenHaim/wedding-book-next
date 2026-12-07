import { S, $, $$, on, api, esc, money, moneyTxt, clock, serverNow, toast, avatarHtml, ensureSession, syncClock, connect, emit } from './core.js';
import { Player } from './player.js';
import { openHub, openBid } from './speak.js';
import { openProfile, openSettings, openQuestion, openResult } from './sheets.js';
import { haptic, bump, setNum, burst, confetti, chime, initRipples } from './fx.js';
initRipples();

const REACT = [['interested', 'מעניין אותי', '✨'], ['agree', 'אני מסכים', '👍'], ['disagree', 'אני לא מסכים', '👎'], ['more', 'רוצה לשמוע עוד', '➕']];
const player = new Player();
const dev = $('#device'); let shown = { key: '', idx: null, snap: null }; let handoffT = null; let lastListened = null;
const mine = { idx: null, set: new Set() };      // my reactions on the broadcast that is on screen

// ---- wave ring ----
const cv = $('#ring'); const cx = cv.getContext('2d'); let W = 0, H = 0;
function fit() { const r = cv.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio || 1, 2); W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr; cx.setTransform(dpr, 0, 0, dpr, 0, 0); }
new ResizeObserver(fit).observe(cv);
const BARS = 44; const smooth = new Float32Array(BARS); let lvl = 0, lvlSet = -1; const rootStyle = document.documentElement.style;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
function draw(t) {
  const bins = player.read(); const live = S.snap?.now.status === 'live' && dev.classList.contains('live');
  { let sum = 0; for (let i = 0; i < BARS; i++) sum += smooth[i]; const target = live ? Math.min(1, sum / BARS * 2.6) : 0; lvl += (target - lvl) * 0.15; if (Math.abs(lvl - lvlSet) > 0.01) { lvlSet = lvl; rootStyle.setProperty('--lvl', lvl.toFixed(2)); } }
  cx.clearRect(0, 0, W, H); if (!W) return; const mid = H / 2; const gap = W / BARS; const bw = Math.max(2.5, gap * 0.46);
  for (let i = 0; i < BARS; i++) {
    let v;
    if (bins) { const b = Math.floor((Math.abs(i - BARS / 2) / (BARS / 2)) * 22); v = Math.pow(bins[b] / 255, 1.35); }
    else if (live && !reduce) v = 0.1 + 0.1 * (1 + Math.sin(t / 650 + i * 0.55)) / 2;     // breathing when on air but not listening
    else v = 0.02;
    smooth[i] += (v - smooth[i]) * 0.35; const h = Math.max(bw, smooth[i] * (H - 2)); const x = W - gap * (i + 0.5);
    cx.fillStyle = live ? `rgba(236,208,150,${0.3 + smooth[i] * 0.7})` : 'rgba(236,208,150,.14)';
    cx.beginPath(); cx.roundRect(x - bw / 2, mid - h / 2, bw, h, bw / 2); cx.fill();
  }
}

// ---- the microphone leans toward your finger / mouse / phone tilt ----
const heroWrap = $('#hero-wrap'); const tgt = { x: 0, y: 0 }, cur = { x: 0, y: 0 }; const clampN = (v) => Math.max(-1, Math.min(1, v));
dev.addEventListener('pointermove', (e) => { const r = dev.getBoundingClientRect(); tgt.x = clampN(((e.clientX - r.left) / r.width - 0.5) * 2); tgt.y = clampN(((e.clientY - r.top) / r.height - 0.5) * 2); });
dev.addEventListener('pointerleave', () => { tgt.x = 0; tgt.y = 0; }); dev.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') { tgt.x = 0; tgt.y = 0; } });
if (matchMedia('(pointer:coarse)').matches) addEventListener('deviceorientation', (e) => { if (e.gamma == null || e.beta == null) return; tgt.x = clampN(e.gamma / 28); tgt.y = clampN((e.beta - 55) / 32); });
function tilt() { if (reduce) return; cur.x += (tgt.x - cur.x) * 0.07; cur.y += (tgt.y - cur.y) * 0.07; if (Math.abs(cur.x - tgt.x) + Math.abs(cur.y - tgt.y) > 0.002) { heroWrap.style.setProperty('--tx', cur.x.toFixed(3)); heroWrap.style.setProperty('--ty', cur.y.toFixed(3)); } }
const heroImg = $('#hero'); const heroReady = () => heroImg.classList.remove('pending'); if (heroImg.complete && heroImg.naturalWidth) heroReady(); else { heroImg.onload = heroReady; heroImg.onerror = heroReady; }

// ---- per-frame: timer + progress + ring ----
function frame(t) {
  const s = S.snap; if (s) {
    const n = shown.snap?.now || s.now; const left = n.endsAt - serverNow(); const total = n.endsAt - n.startsAt || 1;
    $('#clock').textContent = n.status === 'settling' ? '…' : clock(left); $('#prog').style.transform = `scaleX(${Math.min(1, Math.max(0, 1 - left / total))})`;
    $('#prog').style.width = '100%'; renderNextTimer(s);
    dev.classList.toggle('closing', n.status === 'live' && left > 0 && left <= 10000);
  }
  tilt(); draw(t); requestAnimationFrame(frame);
}

// ---- stage ----
const outcomeChip = (n) => {
  if (n.status !== 'live') return null;
  if (n.outcome === 'sold') return { html: `זכה ב־${money(n.priceCents)}`, cls: '' };
  if (n.outcome === 'free') return { html: 'עלה בדקה החינמית', cls: 'free' };
  return { html: 'עלה ללא מכרז · בחינם', cls: 'free' };
};
function enter() { if (reduce) return; for (const el of $('#display').children) { el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); } }
function fillStage(n) {
  dev.classList.toggle('live', n.status === 'live'); dev.classList.toggle('stage-live', n.status === 'live'); dev.classList.toggle('idle', n.status === 'empty');
  dev.style.setProperty('--aura-h', n.status === 'live' ? (n.speaker.hue ?? 350) : 350);
  const who = $('#who'), quote = $('#quote'), tags = $('#tags'), chip = $('#pchip');
  if (n.status === 'live') {
    const sp = n.speaker;
    who.innerHTML = `<button data-sp="${esc(sp.id)}" aria-label="פרופיל של ${esc(sp.name)}">${avatarHtml(sp, 'mini')}<span>${esc(sp.name)}${sp.city ? ` <i class="city">מ${esc(sp.city)}</i>` : ''}</span></button>`;
    quote.className = 'quote'; quote.textContent = n.recording.title;
    tags.innerHTML = [n.recording.kind === 'daily' ? `<span class="tag daily">שאלת היום</span>` : '', ...n.recording.topics.slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`)].join('');
    const c = outcomeChip(n); chip.hidden = !c; if (c) { chip.innerHTML = c.html; chip.className = 'price-chip ' + c.cls; }
    $('#onair-lbl').textContent = 'ON AIR';
  } else if (n.status === 'empty') {
    who.innerHTML = `<span style="font-weight:800;font-size:19px">המיקרופון פנוי</span>`; quote.className = 'quote q-empty'; quote.textContent = 'הדקה הזאת עוד לא נקנתה. מי שמגיש עכשיו הקלטה מאושרת מקבל אותה.';
    tags.innerHTML = ''; chip.hidden = true; $('#onair-lbl').textContent = 'OFF AIR';
  } else { who.innerHTML = `<span style="font-weight:800;font-size:19px">מחליפים דובר…</span>`; quote.textContent = ''; tags.innerHTML = ''; chip.hidden = true; }
  setNum($('#ears-n'), n.listeners); renderReacts(n); enter();
}
// the microphone changed hands: rings out of the mic, a haptic tap, a soft chime, confetti if it is you
function goLive(n) {
  if (n.status !== 'live') return; dev.classList.remove('bell'); void dev.offsetWidth; dev.classList.add('bell'); setTimeout(() => dev.classList.remove('bell'), 1500);
  const me = n.speaker.id === S.userId; haptic(me ? [30, 60, 30, 60, 90] : [14, 40, 14]); chime(player.ctx, me ? 'win' : 'go');
  if (me) { confetti(); toast('עליתם על המיקרופון! כולם שומעים אתכם עכשיו 🎙', { kind: 'good', ms: 4200 }); }
}
const stageKey = (n) => `${n.idx}:${n.status}:${n.speaker?.id || ''}:${n.recording?.id || ''}`;
function updateStage(snap) {
  const n = snap.now; const k = stageKey(n);
  if (n.status === 'settling' && shown.key) return;          // a few hundred ms between speakers: keep the previous face on screen
  if (k === shown.key) { shown.snap = snap; setNum($('#ears-n'), n.listeners); renderReacts(n); return; }
  if (!shown.key) { shown = { key: k, idx: n.idx, snap }; fillStage(n); return; }
  // handoff: lamp off, name changes, lamp on
  const prev = shown.snap?.now; dev.classList.add('handoff'); clearTimeout(handoffT);
  handoffT = setTimeout(() => { const cur = S.snap; shown = { key: stageKey(cur.now), idx: cur.now.idx, snap: cur }; fillStage(cur.now); dev.classList.remove('handoff'); announceHandoff(cur.now); goLive(cur.now); }, reduce ? 0 : 420);
  if (prev?.status === 'live' && lastListened === prev.idx && prev.speaker?.id !== S.userId) askRating(prev);
}
function announceHandoff() { document.title = S.snap.now.status === 'live' ? `${S.snap.now.speaker.name} · המיקרופון של העולם` : 'המיקרופון של העולם'; }

function renderReacts(n) {
  const box = $('#reacts'); const live = n.status === 'live'; const idx = n.idx;
  if (mine.idx !== idx) { mine.idx = idx; mine.set = new Set(n.myReactions || []); }
  const cnt = n.reactions || {};
  if (!box.children.length) box.innerHTML = REACT.map(([k, l, ic]) => `<button class="react" data-r="${k}" aria-label="${l}" title="${l}"><i>${RICON[k]}</i><b></b></button>`).join('') + `<button class="react share" data-share aria-label="שיתוף" title="שיתוף"><i><svg class="i" viewBox="0 0 24 24"><path d="M12 15V3M7.5 7.5 12 3l4.5 4.5M5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12"/></svg></i></button>`;
  for (const b of box.children) {
    const k = b.dataset.r; if (!k) continue; b.disabled = !live; b.classList.toggle('on', mine.set.has(k)); b.setAttribute('aria-pressed', mine.set.has(k));
    const nb = b.querySelector('b'); const c = cnt[k] || 0; const was = nb.dataset.n === undefined ? null : Number(nb.dataset.n);
    if (was !== c) { nb.dataset.n = c; nb.textContent = c || ''; if (was !== null) { bump(nb); if (c > was && was !== null && lastCnt.idx === idx && Date.now() - (recentMine[k] || 0) > 2500) { const r = b.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + 22, [REACT.find((x) => x[0] === k)[2]], 2, { spread: 26, rise: 100 }); } } }
  }
  lastCnt.idx = idx;
}
const RICON = {
  interested: '<svg class="i" viewBox="0 0 24 24"><path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9zM18.5 16.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/></svg>',
  agree: '<svg class="i" viewBox="0 0 24 24"><path d="M7.5 11v9H4.5a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1zM7.5 11l3.2-6.2a1.6 1.6 0 0 1 3 .9L13 9.5h5.3a1.8 1.8 0 0 1 1.8 2.2l-1.3 6.5a2 2 0 0 1-2 1.6H7.5"/></svg>',
  disagree: '<svg class="i" viewBox="0 0 24 24"><path d="M7.5 13V4H4.5a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1zM7.5 13l3.2 6.2a1.6 1.6 0 0 0 3-.9L13 14.5h5.3a1.8 1.8 0 0 0 1.8-2.2l-1.3-6.5a2 2 0 0 0-2-1.6H7.5"/></svg>',
  more: '<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 8.5v7M8.5 12h7"/></svg>',
};
const lastCnt = { idx: null }; const recentMine = {};
async function share() {
  const n = shown.snap?.now || S.snap.now; const url = location.origin + '/?slot=' + n.idx; const text = n.status === 'live' ? `${n.speaker.name}: ״${n.recording.title}״` : 'המיקרופון של העולם'; haptic(8);
  try { if (navigator.share) { await navigator.share({ title: 'המיקרופון של העולם', text, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('הקישור הועתק ✓', { kind: 'good', ms: 1800 }); } catch { toast(esc(url), { ms: 5000 }); }
}
$('#reacts').addEventListener('click', async (e) => {
  if (e.target.closest('[data-share]')) return share();
  const b = e.target.closest('.react'); if (!b || b.disabled) return; const k = b.dataset.r; const idx = shown.snap?.now.idx; if (idx == null) return;
  const turnOn = !mine.set.has(k); const label = REACT.find((x) => x[0] === k)[1]; const sp = shown.snap.now.speaker;
  if (turnOn) { const r0 = b.getBoundingClientRect(); burst(r0.left + r0.width / 2, r0.top + 22, [REACT.find((x) => x[0] === k)[2], '✨'], 7); haptic(12); recentMine[k] = Date.now(); mine.set.add(k); if (k === 'agree') mine.set.delete('disagree'); if (k === 'disagree') mine.set.delete('agree'); } else mine.set.delete(k);
  const curNow = () => (S.snap.now.idx === shown.snap.now.idx ? S.snap.now : shown.snap.now); renderReacts(curNow());
  const r = await api('/api/react', { method: 'POST', body: { slotIdx: idx, type: k, on: turnOn } });
  if (r.ok) toast(turnOn ? `נרשם · ${esc(label)}<span class="sub">ל${esc(sp?.name || 'שידור')}</span>` : `בוטל · ${esc(label)}`, { ms: 1600 });
  else { toast(esc(r.message || 'לא נשמר'), { kind: 'bad' }); if (turnOn) mine.set.delete(k); renderReacts(curNow()); }
});

// double-tap anywhere on the stage = "I agree", with a burst where you tapped
let lastTap = { t: 0, x: 0, y: 0 };
dev.addEventListener('pointerup', (e) => {
  if (e.target.closest('button')) return; const now = performance.now();
  if (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 50) {
    lastTap.t = 0; if (S.snap?.now.status !== 'live') return; burst(e.clientX, e.clientY, ['👍', '✨', '💛'], 9, { spread: 90, rise: 170 }); haptic(14);
    const ag = $('[data-r=agree]'); if (ag && !ag.disabled && !ag.classList.contains('on')) ag.click();
  } else lastTap = { t: now, x: e.clientX, y: e.clientY };
});

// ---- next card ----
let nextSig = '', nextSigPrev = '';
function renderNext(s) {
  const nx = s.next; const el = $('#next'); const a = nx.auction; const urgent = el.classList.contains('urgent'); let html, cls = '';
  if (nx.kind === 'paid') {
    const my = a.myBid;
    const state = a.leading ? 'lead' : my?.status === 'outbid' ? 'lose' : '';
    cls = state;
    const topTxt = a.topCents != null ? `הצעה מובילה ${money(a.topCents)}` : `פתיחה ב־${money(a.startPriceCents)}`;
    const note = a.leading ? `אתם מובילים · תשלמו ${money(my.cents)} רק אם תנצחו` : my?.status === 'outbid' ? `הצעתכם ${money(my.cents)} נעקפה` : `${a.bids ? a.bids + ' הצעות' : 'עוד אין הצעות'} · המכרז נסגר בתחילת הדקה`;
    html = `<div class="info"><div class="k">המיקרופון הבא <em id="nx-t"></em></div><div class="v">${topTxt}</div><div class="note">${note}</div></div>
      <button class="btn ${a.leading ? 'dark' : 'red'}" id="bid-btn">${a.leading ? 'העלו הצעה' : `הצע ${money(a.minNextCents)}`}</button>`;
  } else {
    const u = nx.upNext;
    html = `<div class="info"><div class="k">הבא בתור · דקה חינמית <em id="nx-t"></em></div><div class="v">${u ? `${esc(u.name)}${u.city ? ` <small>מ${esc(u.city)}</small>` : ''}` : 'התור החינמי ריק'}</div><div class="note">${u ? `״${esc(u.title)}״ · ` : ''}המכרז לדקה שאחריה נפתח כשהיא מתחילה</div></div>
      <button class="btn dark" id="queue-btn">${s.me?.queue?.position ? `בתור: ${s.me.queue.position}` : 'לתור החינמי'}</button>`;
  }
  const sig = html + cls; if (sig === nextSig) return; nextSig = sig; el.className = 'next ' + cls + (urgent ? ' urgent' : ''); el.innerHTML = html; if (nextSigPrev !== '' ) bump(el.querySelector('.v')); nextSigPrev = sig;
}
function renderNextTimer(s) { const left = s.next.startsAt - serverNow(); const el = $('#nx-t'); if (el) el.textContent = '· בעוד ' + clock(left); $('#next').classList.toggle('urgent', s.next.kind === 'paid' && left > 0 && left <= 10000); }
$('#next').addEventListener('click', (e) => { if (e.target.closest('#bid-btn')) openBid(); if (e.target.closest('#queue-btn')) openHub(); });

function renderRecord(s) {
  const r = s.record, el = $('#record');
  el.innerHTML = r ? `<span class="trophy">★</span><span>שיא כל הזמנים</span><button data-sp="${esc(r.userId)}"><b>${esc(r.name)}</b></button><span>שילם ${money(r.cents)}</span>` : ''; el.hidden = !r;
}
function renderTop(s) {
  $('#demo').hidden = !s.config.demo; $('#q-text').textContent = s.question.text; $('#q-count').textContent = s.question.answered ? `${s.question.answered} תשובות` : '';
  const me = s.me; $('#me-avatar').innerHTML = me?.hasProfile ? (me.photo ? `<img alt="" src="/media/avatar/${me.id}">` : esc(me.emoji)) : '🎙'; $('#me-avatar').style.setProperty('--h', me?.hue ?? 30);
  const un = me?.unread || 0; $('#bell-dot').hidden = !un; $('#bell-dot').textContent = un;
  $('#btn-speak').textContent = s.now.status === 'empty' ? '🎙 היו הראשונים על המיקרופון' : '🎙 אני רוצה לדבר';
}

// ---- listen switch ----
async function setListening(want) {
  const sw = $('#sw');
  if (want) {
    try { await player.enable(); } catch { toast('הדפדפן חסם את השמע. נסו שוב.', { kind: 'bad' }); return; }
    sw.setAttribute('aria-pressed', 'true'); $('#sw-lbl').innerHTML = 'מאזינים<small>מסונכרן לשידור החי</small>';
    const res = await player.sync(S.snap.now); if (res === 'failed') toast('לא הצלחנו לטעון את ההקלטה. מנסים שוב בשידור הבא.', { kind: 'bad' });
    player.heartbeat(() => (S.snap.now.status === 'live' ? (lastListened = S.snap.now.idx) : null)); lastListened = S.snap.now.status === 'live' ? S.snap.now.idx : null;
  } else { player.disable(); sw.setAttribute('aria-pressed', 'false'); $('#sw-lbl').innerHTML = 'האזנה<small>הקישו להפעלה</small>'; }
}
$('#sw').addEventListener('click', () => setListening(!player.enabled));

function askRating(prev) {
  const w = document.createElement('div'); w.style.cssText = 'display:flex;flex-direction:column;gap:4px'; w.innerHTML = `<div>איך היה ${esc(prev.speaker.name)}?<span class="sub">דירוג מאזינים, נפרד מהסכמה/אי־הסכמה</span></div><div class="stars">${[1, 2, 3, 4, 5].map((i) => `<button data-s="${i}" aria-label="${i} כוכבים">★</button>`).join('')}</div>`;
  const t = toast('', { el: w, ms: 12000 });
  w.addEventListener('click', async (e) => { const b = e.target.closest('[data-s]'); if (!b) return; const n = +b.dataset.s; $$('[data-s]', w).forEach((x) => x.classList.toggle('on', +x.dataset.s <= n)); const r = await api('/api/rate', { method: 'POST', body: { slotIdx: prev.idx, stars: n } }); t.kill(); toast(r.ok ? 'תודה על הדירוג' : esc(r.message || 'לא נשמר'), { kind: r.ok ? 'good' : 'bad', ms: 1800 }); });
}

// ---- delegated openers ----
document.addEventListener('click', (e) => { const b = e.target.closest('[data-sp]'); if (b) openProfile(b.dataset.sp); });
$('#btn-speak').onclick = () => openHub(); $('#btn-me').onclick = () => openHub(); $('#btn-bell').onclick = () => openSettings(); $('#qstrip').onclick = () => openQuestion();

// ---- stream events ----
function onState(s) {
  renderTop(s); updateStage(s); renderNext(s); renderRecord(s);
  const res = player.sync(s.now); res?.then?.((r) => { if (r === 'failed') toast('לא הצלחנו לטעון את ההקלטה הזו', { kind: 'bad' }); });
}
on('state', onState);
on('bid', (b) => {
  if (b.status === 'outbid' || b.status === 'lost' || b.status === 'failed') { haptic([40, 50, 40]); for (const el of [$('#next'), $$('.sheet').at(-1)]) if (el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); } }
  if (b.status === 'outbid') toast(`הוצעה הצעה גבוהה יותר: ${money(b.topCents)}<span class="sub">אפשר להעלות ולהוביל שוב</span>`, { kind: 'bad', ms: 4200 });
  if (b.status === 'lost') toast('לא זכיתם הפעם. ההקלטה שמורה, אפשר להציע שוב על הדקה הבאה.', { kind: 'bad', ms: 5000 });
  if (b.status === 'failed') toast(b.code === 'card_declined' ? 'הכרטיס נדחה. עדכנו אמצעי תשלום.' : 'החיוב נכשל, אף אחד לא חויב. הדקה עברה לבא בתור.', { kind: 'bad', ms: 5200 });
});
on('recording', (r) => { if (r.status === 'approved') toast('ההקלטה אושרה ✓ אפשר להציע עליה', { kind: 'good' }); if (r.status === 'rejected') toast('ההקלטה לא עברה בדיקה. הסיבה בלשונית ״אני רוצה לדבר״.', { kind: 'bad', ms: 4500 }); });
on('results', (r) => openResult(r));
on('notification', (n) => { if (n.kind === 'you_on_air') toast(esc(n.title) + `<span class="sub">${esc(n.body)}</span>`, { kind: 'good', ms: 5000 }); });
let connT = null;
on('conn', (ok) => { clearTimeout(connT); if (ok) { $('#conn').hidden = true; return; } connT = setTimeout(() => { $('#conn').hidden = false; }, 1200); });

// deep link from a push: ?slot=N
function deepLink(url) {
  const raw = new URL(url, location.href).searchParams.get('slot'); const slot = raw === null ? NaN : Number(raw); if (!Number.isFinite(slot) || !S.snap) return;
  const n = S.snap.now;
  if (slot === n.idx) toast('זה השידור שעכשיו באוויר. הקישו על המתג כדי להאזין.', { kind: 'good' });
  else if (slot < n.idx) toast(n.status === 'live' ? `הדקה ההיא כבר נגמרה. עכשיו על המיקרופון: ${esc(n.speaker.name)}` : 'הדקה ההיא כבר נגמרה. המיקרופון פנוי כרגע.', { ms: 5200 });
}
navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.type === 'deeplink') deepLink(e.data.url); });

// ---- boot ----
(async function boot() {
  await syncClock(); await ensureSession(); connect(); setInterval(syncClock, 60000);
  const first = await new Promise((r) => { if (S.snap) r(S.snap); else on('state', (s) => r(s)); });
  setTimeout(() => $('#app').classList.remove('boot'), 60);
  deepLink(location.search ? location.href : '/');
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  requestAnimationFrame(frame);
  window.__wm = { S, player, openHub, openBid };   // handy for tests and the console
})();
