import { S, $, $$, on, emit, api, esc, money, toast, sheet, avatarHtml, clockAt, serverNow, NATIVE, url, saved } from './core.js';
import { I } from './icons.js';
import { openBooth } from './speak.js';
import { haptic } from './fx.js';

const kindWord = (o) => (o === 'sold' ? 'זכייה במכרז' : 'תור חינם');
const RL = { more: 'רוצה עוד' };


// play a broadcast again: one clip at a time; the live listening pauses meanwhile and comes back after
const clip = { audio: null, btn: null, resume: false };
function stopClip() { if (clip.audio) { clip.audio.pause(); clip.audio = null; } if (clip.btn?.isConnected) { clip.btn.innerHTML = I.play; clip.btn.classList.remove('on'); clip.btn.setAttribute('aria-label', 'השמעה'); } clip.btn = null; if (clip.resume) { clip.resume = false; window.__listen?.(true, true); } }
function toggleClip(btn) {
  if (clip.btn === btn) return stopClip(); stopClip();
  const player = window.__wm?.player; if (player?.enabled) { clip.resume = true; player.disable(); }
  const a = new Audio(url('/media/rec/' + btn.dataset.clip)); clip.audio = a; clip.btn = btn; btn.innerHTML = I.pause; btn.classList.add('on'); btn.setAttribute('aria-label', 'עצירה');
  a.onended = () => { if (clip.audio === a) stopClip(); }; a.onerror = () => { if (clip.audio === a) { stopClip(); toast('לא הצלחנו לנגן את ההקלטה', { kind: 'bad', ms: 2200 }); } };
  a.play().catch(() => { if (clip.audio === a) { stopClip(); toast('לא הצלחנו לנגן את ההקלטה', { kind: 'bad', ms: 2200 }); } });
}
const ago = (ms) => { const d = Math.max(0, serverNow() - ms); if (d < 3600000) return `לפני ${Math.max(1, Math.round(d / 60000))} דק׳`; if (d < 86400000) return `לפני ${Math.round(d / 3600000)} שע׳`; return `לפני ${Math.round(d / 86400000)} ימים`; };
const clipRow = (c, { who = false } = {}) => `<div class="clip-row"><button class="pb" data-clip="${esc(c.recId)}" aria-label="השמעה">${I.play}</button><div class="t"><b>“${esc(c.title)}”</b><small>${who ? `${esc(c.speaker?.name || '')} · ` : ''}<bdi>${ago(c.at)}</bdi></small></div></div>`;

export async function openProfile(id) {
  const sh = sheet('', { onClose: stopClip }); sh.body.innerHTML = '<div class="empty-state"><i class="spin"></i></div>';
  const p = await api('/api/speaker/' + id); if (!p.id) { sh.body.innerHTML = `<div class="err">${esc(p.message || 'לא נמצא')}</div>`; return; }
  const mineP = p.id === S.userId;
  const draw = (p) => {
    sh.body.innerHTML = `<div class="profile-head"><span class="av-wrap">${avatarHtml(p)}${mineP ? '' : `<button class="fol-plus ${p.following ? 'on' : ''}" id="fol" aria-pressed="${!!p.following}" aria-label="${p.following ? 'מפסיקים לעקוב' : 'לעקוב'}">${p.following ? I.check : I.plus}</button>`}</span><div><div class="pname">${esc(p.name)}</div><div class="muted">${p.city ? esc(p.city) : ''}</div>${p.isRecordHolder ? `<div class="status approved" style="margin-top:6px">${I.sparkle}שיא האזנות</div>` : ''}</div></div>
      ${p.bio ? `<p class="profile-bio">${esc(p.bio)}</p>` : ''}
      <div class="stat"><div><b>${p.followers}</b><span>עוקבים</span></div><div><b>${p.listens}</b><span>האזנות</span></div><div><b>${p.wins}</b><span>זכיות</span></div></div>
      ${p.topics.length ? `<div class="chips">${p.topics.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : ''}
      <div class="sec"><h3>שידורים אחרונים</h3><div class="list">${p.recent.length ? p.recent.map((r) => clipRow({ recId: r.recId, title: r.title, at: r.at })).join('') : '<div class="card empty-state">עוד לא שודר כלום.</div>'}</div></div>`;
    if (!mineP) sh.body.insertAdjacentHTML('beforeend', `<div class="group" style="margin-top:18px"><button class="act" id="safe">${I.flag}<span class="grow">דיווח או חסימה</span></button></div>`);
    sh.body.onclick = (e) => { const b = e.target.closest('[data-clip]'); if (b) { haptic(8); toggleClip(b); } };
    $('#safe', sh.body)?.addEventListener('click', () => safetyActions({ id: p.id, name: p.name }));
    $('#fol', sh.body)?.addEventListener('click', async () => {
      haptic(10); const r = await api('/api/follow', { method: 'POST', body: { speakerId: p.id, on: !p.following } }); if (!r.ok) return toast(esc(r.message), { kind: 'bad' });
      p.following = !p.following; p.followers += p.following ? 1 : -1; draw(p); toast(p.following ? `עוקבים אחרי ${esc(p.name)}` : 'הפסקתם לעקוב', { ms: 1500 });
    });
  };
  on('blocked', (id) => { if (id === p.id) sh.close(); });
  draw(p);
}

// what I kept with the heart: private, on this device, with a play button for each
export function openSaved() {
  const sh = sheet('ששמרתי', { onClose: stopClip });
  const draw = () => {
    const items = saved.all();
    sh.body.innerHTML = items.length ? `<div class="group">${items.map((c) => `<div class="clip-row"><button class="pb" data-clip="${esc(c.id)}" aria-label="השמעה">${I.play}</button><div class="t"><b>“${esc(c.title)}”</b><small>${c.name ? `${esc(c.name)} · ` : ''}<bdi>${ago(c.at)}</bdi></small></div><button class="cm-x" data-rm="${esc(c.id)}" aria-label="הסרה מהשמורים">${I.close}</button></div>`).join('')}</div>` : '<div class="card empty-state">עוד לא שמרתם שום הקלטה. הלב מתחת למקשיבים שומר את השידור שעל המיקרופון, רק אצלכם.</div>';
  };
  sh.body.onclick = (e) => { const b = e.target.closest('[data-clip]'); if (b) { haptic(8); return toggleClip(b); } const r = e.target.closest('[data-rm]'); if (r) { stopClip(); saved.remove(r.dataset.rm); draw(); } };
  draw();
}

// "Up next": the line of voices, plus the question of the day
const etaTxt = (ms) => { if (ms == null) return ''; const d = ms - serverNow(); if (d <= 1500) return 'עכשיו'; if (d < 75000) return 'עוד רגע'; return `בעוד ${Math.round(d / 60000)} דק׳`; };
export function openLine() {
  const sh = sheet('התור', { onClose: stopClip }); let sig = ''; let recentItems = null;
  const paintRecent = () => { const box = $('#recent', sh.body); if (!box) return; $('#recent-sec', sh.body).hidden = !recentItems.length; box.innerHTML = recentItems.map((c) => clipRow(c, { who: true })).join(''); };
  api('/api/recent').then((r) => { if (r.ok && sh.el.isConnected) { recentItems = r.items; paintRecent(); } });
  const draw = () => {
    if (!sh.el.isConnected) return; const s = S.snap; if (!s) return; const q = s.queue || { total: 0, items: [] }; const qq = s.question;
    const key = JSON.stringify([q.items.map((x) => [x.id, x.title, x.mine, Math.floor((x.etaMs || 0) / 30000)]), q.total, qq.text, qq.answered]); if (key === sig) return; sig = key;
    const blockedIds = S.snap?.me?.blocked || []; q.items = q.items.filter((x) => !blockedIds.includes(x.id));
    const rows = q.items.slice(0, 8).map((u, i) => `<button class="vc ${u.mine ? 'mine' : i === 0 ? 'first' : ''}" ${u.mine ? 'data-act="status"' : `data-sp="${esc(u.id)}"`} aria-label="${esc(u.name)}, ${u.mine ? 'אתם' : `מקום ${i + 1} בתור`}">${avatarHtml(u, 'xs')}<span class="t"><b>${u.mine ? `${esc(u.name || 'אתם')} · אתם` : esc(u.name)}</b><small>${esc(u.title || '')}</small></span><span class="end">${esc(etaTxt(u.etaMs))}</span></button>`);
    if (q.total > rows.length) rows.push(`<div class="vc more-row"><span class="t"><small>ועוד ${q.total - rows.length} ממתינים</small></span></div>`);
    sh.body.innerHTML = `<div class="sec"><h3>בתור${q.total ? ` · ${q.total}` : ''}</h3><div class="group">${q.items.length ? rows.join('') : `<div class="empty-row"><b>אף אחד לא ממתין</b><span>הקליטו דקה ואתם הבאים על המיקרופון.</span></div>`}</div></div>
      <div class="sec" id="recent-sec" hidden><h3>שודרו לאחרונה</h3><div class="group" id="recent"></div></div>
      <button class="qcard" id="qstrip"><span class="q-k">שאלת היום</span><span class="q-t">${esc(qq.text)}</span><span class="q-f"><em>${qq.answered ? `${qq.answered} ענו` : 'עוד לא ענו'}</em>${I.chev}</span></button>`;
    $('#qstrip', sh.body).onclick = () => { sh.close(); openQuestion(); };
    if (recentItems) paintRecent();
    $('[data-act=status]', sh.body)?.addEventListener('click', () => { sh.close(); openBooth({ view: 'status' }); });
  };
  sh.body.addEventListener('click', (e) => { const c = e.target.closest('[data-clip]'); if (c) { haptic(8); return toggleClip(c); } if (e.target.closest('[data-sp]')) setTimeout(sh.close, 0); });
  const off = on('state', draw); draw();
}

export function openQuestion() {
  const sh = sheet('שאלת היום'); const q0 = S.snap.question; let items = []; let seen = -1; let busy = false;
  const timeAgo = (ms) => { const d = Math.max(0, serverNow() - ms); if (d < 60000) return 'עכשיו'; if (d < 3600000) return `לפני ${Math.round(d / 60000)} דק׳`; if (d < 86400000) return `לפני ${Math.round(d / 3600000)} שע׳`; return 'אתמול'; };
  const need = () => !S.snap.me?.hasProfile;
  const list = () => items.length ? items.map((c) => `<div class="cm ${c.mine ? 'mine' : ''}">${avatarHtml(c.user, 'xs')}<div class="cm-b"><div class="cm-h"><b>${esc(c.user.name)}</b>${c.user.city ? `<small>${esc(c.user.city)}</small>` : ''}<time>${timeAgo(c.at)}</time>${c.mine ? `<button class="cm-x" data-del="${c.id}" aria-label="מחיקה">${I.close}</button>` : `<button class="cm-x" data-more="${c.id}" aria-label="דיווח או חסימה">${I.dots}</button>`}</div><p>${esc(c.text)}</p></div></div>`).join('') : '<div class="empty-row"><b>עוד אין תגובות</b><span>היו הראשונים להגיב.</span></div>';
  sh.body.innerHTML = `<div class="qbig">${esc(q0.text)}</div>
    <form class="composer" id="cf" autocomplete="off">${need() ? '<input type="text" id="cname" maxlength="30" placeholder="איך לקרוא לכם?" aria-label="שם">' : ''}<div class="cf-row"><textarea id="ctext" rows="1" maxlength="280" placeholder="כתבו תגובה…" aria-label="תגובה"></textarea><button class="cf-send" id="csend" type="submit" aria-label="שליחה" disabled>${I.send}</button></div><div class="err" id="cerr" hidden role="alert"></div></form>
    <div class="cms" id="cms" aria-live="polite"></div>
    <button class="btn ghost block" id="ans">${I.mic}<span>או להשיב בהקלטה</span></button>`;
  const box = $('#cms', sh.body); const ta = $('#ctext', sh.body); const send = $('#csend', sh.body); const err = $('#cerr', sh.body);
  const paint = () => { box.innerHTML = list(); };
  const load = async () => { const r = await api('/api/question/comments'); if (r.ok) { items = r.items; seen = S.snap.question.comments; paint(); } };
  const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; send.disabled = busy || ta.value.trim().length < 2; };
  ta.addEventListener('input', grow); ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#cf', sh.body).requestSubmit(); } });
  $('#cf', sh.body).onsubmit = async (e) => {
    e.preventDefault(); const text = ta.value.trim(); if (text.length < 2 || busy) return; busy = true; err.hidden = true; send.disabled = true;
    if (need()) {
      const name = ($('#cname', sh.body)?.value || '').trim(); if (name.length < 2) { busy = false; err.hidden = false; err.textContent = 'איך לקרוא לכם? הוסיפו שם או כינוי.'; $('#cname', sh.body)?.focus(); return; }
      const pr = await api('/api/me', { method: 'PUT', body: { name, city: '', bio: '', emoji: 'a0' + (1 + Math.floor(Math.random() * 9)) } });
      if (!pr.ok) { busy = false; err.hidden = false; err.textContent = pr.message || 'לא הצלחנו לשמור את השם'; return; }
      S.snap.me = { ...S.snap.me, ...pr.state, hasProfile: true }; $('#cname', sh.body)?.remove();
    }
    const r = await api('/api/question/comments', { method: 'POST', body: { text } }); busy = false;
    if (!r.ok) { err.hidden = false; err.textContent = r.message || 'לא הצלחנו לשלוח'; grow(); return; }
    haptic(10); ta.value = ''; grow(); await load();
  };
  box.addEventListener('click', (e) => { const mb = e.target.closest('[data-more]'); if (!mb) return; const c = items.find((x) => String(x.id) === mb.dataset.more); if (c) safetyActions({ id: c.user.id, name: c.user.name }, { kind: 'comment', ref: c.id }); });
  const offB = on('blocked', () => { if (sh.el.isConnected) load(); });
  box.addEventListener('click', async (e) => { const b = e.target.closest('[data-del]'); if (!b) return; await api('/api/question/comments/' + b.dataset.del, { method: 'DELETE' }); load(); });
  $('#ans', sh.body).onclick = () => { sh.close(); window.__speak?.({ daily: true }); };
  on('state', () => { if (sh.el.isConnected && S.snap.question.comments !== seen) load(); });
  load(); setTimeout(() => ta.focus({ preventScroll: true }), 350);
}

const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

// interests: pick what you care about, and we tell you when someone talks about it (the phone's permission is asked the first time you pick)
export function openSettings() {
  const sh = sheet('תחומי עניין'); const s = S.snap; const mt = new Set(s.me?.topics || []);
  sh.body.innerHTML = `<p class="topics-note">בחרו תחומי עניין שמעניינים אתכם ואנחנו נודיע לכם כשמישהו מדבר עליהם.</p>
    <div class="chips" id="tp">${s.topics.map((t) => `<button class="chip ${mt.has(t) ? 'on' : ''}" data-t="${esc(t)}" aria-pressed="${mt.has(t)}">${esc(t)}</button>`).join('')}</div>
    <p class="small" id="push-note" role="status"></p>`;
  const note = $('#push-note', sh.body);
  $('#tp', sh.body).onclick = async (e) => {
    const b = e.target.closest('[data-t]'); if (!b) return; haptic(6); b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on'));
    const topics = $$('#tp .on', sh.body).map((x) => x.dataset.t); const r = await api('/api/topics', { method: 'PUT', body: { topics } }); if (!r.ok) return toast(esc(r.message), { kind: 'bad' });
    if (S.snap?.me) S.snap.me.topics = topics; if (topics.length) enablePush(note);
  };
}
async function enablePush(note) {
  try {
    if (NATIVE) { note.textContent = 'התראות באפליקציה יתווספו בעדכון הבא.'; return; }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { note.textContent = 'התראות לא נתמכות בדפדפן הזה. באייפון: הוסיפו קודם את קול למסך הבית.'; return; }
    if (note.dataset.done) return;
    const { key } = await api('/api/push/key'); if (!key) return;
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission(); if (perm !== 'granted') { note.textContent = 'כדי לקבל עדכונים צריך לאשר התראות בהגדרות הדפדפן.'; return; }
    const reg = await navigator.serviceWorker.ready; const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
    const r = await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } }); if (r.ok) { note.dataset.done = '1'; note.textContent = 'נעדכן אתכם.'; }
  } catch { /* push is a bonus: choosing interests still works without it */ }
}

// what was sent to you before
export async function openHistory() {
  const sh = sheet('התראות קודמות'); sh.body.innerHTML = '<div class="empty-state"><i class="spin"></i></div>';
  const n = await api('/api/me/notifications');
  sh.body.innerHTML = n.items?.length ? `<div class="list">${n.items.map((i) => `<div class="item" style="${i.read ? 'opacity:.6' : ''}"><h4>${esc(i.title)}</h4><div class="muted">${esc(i.body)}</div><div class="small"><bdi>${clockAt(i.at)}</bdi></div></div>`).join('')}</div>` : '<div class="card empty-state">אין התראות עדיין.</div>';
  if (n.items?.some((i) => !i.read)) api('/api/me/notifications', { method: 'POST', body: {} });
}

export function openResult(r) {
  const sh = sheet('השידור שלכם הסתיים');
  const rc = r.reactions || {};
  sh.body.innerHTML = `<div class="c"><div class="bignum">${r.listeners}</div><div class="muted">האזינו</div></div>
    <div class="stat"><div><b>${r.followsGained}</b><span>עוקבים חדשים</span></div><div><b>${r.outcome === 'sold' ? money(r.priceCents) : 'חינם'}</b><span>${kindWord(r.outcome)}</span></div><div><b>${Object.values(rc).reduce((a, b) => a + b, 0)}</b><span>תגובות</span></div></div>
    <div class="chips">${Object.entries(RL).map(([k, l]) => `<span class="chip">${l} · ${rc[k] || 0}</span>`).join('')}</div>
    <button class="btn block" id="ok">סיום</button>`;
  $('#ok', sh.body).onclick = sh.close;
}

// the first thing a newcomer sees: what this place is, in three lines
export function openIntro({ first = false } = {}) {
  if (document.querySelector('.intro')) return;
  const el = document.createElement('div'); el.className = 'intro'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'מה זה קול');
  el.innerHTML = `<i class="bloom"></i><button class="booth-x" aria-label="סגירה">${I.close}</button><div class="booth-in">
    <div class="intro-brand"><span class="big-mark">${I.mark}</span><b>קול</b></div>
    <h2 class="booth-h intro-h">דקה אחת על המיקרופון,<br><span>כולם מקשיבים.</span></h2>
    <div class="feats">
      <div class="feat"><span class="ico">${I.mic}</span><div><b>עד דקה על הבמה של כולם</b><span>מחשבה, סיפור, רעיון או רגע מצחיק.</span></div></div>
      <div class="feat"><span class="ico">${I.user}</span><div><b>נכנסים לתור</b><span>שמים כותרת קצרה לנושא ומחכים לתור שלכם.</span></div></div>
      <div class="feat"><span class="ico">${I.headphones}</span><div><b>הפוקוס עליכם</b><span>בלי הפרעות באמצע, ורואים את התגובות בזמן אמת.</span></div></div>
    </div>
    <div class="booth-foot"><button class="btn-speak" id="in-listen"><span class="tx"><b>אני רוצה לשמוע על מה מדברים</b></span></button><button class="btn-speak alt" id="in-speak"><span class="tx"><b>אני רוצה לדבר</b></span></button></div>
  </div>`;
  document.body.append(el); requestAnimationFrame(() => el.classList.add('show'));
  const close = () => { localStorage.setItem('wm_intro', '1'); el.classList.remove('show'); setTimeout(() => el.remove(), 450); document.removeEventListener('keydown', esc_); };
  const esc_ = (e) => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', esc_);
  $('.booth-x', el).onclick = close;
  $('#in-listen', el).onclick = () => { close(); window.__listen?.(true); };
  $('#in-speak', el).onclick = () => { close(); window.__speak?.(); };
  $('#in-listen', el).focus({ preventScroll: true });
}

// ---------- sign in / sign up: Google and e-mail, one quiet screen ----------
let gsi = null;
const loadGsi = () => gsi || (gsi = new Promise((res) => { if (window.google?.accounts?.id) return res(true); const t = document.createElement('script'); t.src = 'https://accounts.google.com/gsi/client'; t.async = true; t.onload = () => res(true); t.onerror = () => res(false); document.head.append(t); }));
export async function openAuth({ onDone, onSkip, mode: mode0 = 'signup' } = {}) {
  if (document.querySelector('.auth')) return;
  const cfg = await fetch(url('/api/auth/config')).then((r) => r.json()).catch(() => ({}));
  let mode = mode0 === 'login' ? 'login' : 'signup';
  const el = document.createElement('div'); el.className = 'booth auth'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'הרשמה');
  el.innerHTML = '<i class="bloom"></i><button class="booth-x" aria-label="סגירה">' + I.close + '</button><div class="booth-in" id="auth-in"></div>';
  document.body.append(el); requestAnimationFrame(() => el.classList.add('show'));
  const key = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { el.classList.remove('show'); document.removeEventListener('keydown', key); setTimeout(() => el.remove(), 450); };
  document.addEventListener('keydown', key); $('.booth-x', el).onclick = close;
  const box = $('#auth-in', el);
  const done = (r, name) => {
    if (r.token) { localStorage.setItem('wm_token', r.token); localStorage.setItem('wm_uid', r.id); location.reload(); return; }   // signed in to an existing account on this device: start fresh as that user
    if (r.created && name && S.snap?.me) S.snap.me = { ...S.snap.me, hasProfile: true, name };
    close(); toast(r.created ? 'החשבון נוצר<span class="sub">ההקלטות שלכם יישמרו</span>' : 'התחברתם', { kind: 'good', ms: 2600 }); onDone?.(r);
  };
  const paint = () => {
    const up = mode === 'signup';
    el.setAttribute('aria-label', up ? 'הרשמה' : 'התחברות');
    box.innerHTML = `<div class="intro-brand"><span class="big-mark">${I.mark}</span><b>קול</b></div>
    <div class="auth-main">
      <h2 class="booth-h">${up ? 'הרשמה' : 'התחברות'}<br><span>${up ? 'שמרו את הקול שלכם' : 'טוב שחזרתם'}</span></h2>
      <p class="rec-hint start">ההקלטות והפרופיל שלכם יהיו איתכם בכל מכשיר.</p>
      ${NATIVE && cfg.apple ? `<button class="apple-btn" id="apple-btn" type="button">${I.apple}<span>המשך עם Apple</span></button>` : ''}
      ${cfg.google && !NATIVE ? '<div class="g-wrap" id="g-btn" aria-label="התחברות עם Google"></div>' : ''}
      ${(NATIVE && cfg.apple) || (cfg.google && !NATIVE) ? '<div class="or"><span>או</span></div>' : ''}
      <form class="auth-form" id="af" novalidate>
        ${up ? '<input type="text" id="an" maxlength="30" autocomplete="name" placeholder="שם או כינוי" aria-label="שם או כינוי">' : ''}
        <input type="email" id="ae" dir="ltr" inputmode="email" autocomplete="email" placeholder="אימייל" aria-label="אימייל">
        <input type="password" id="ap" dir="ltr" autocomplete="${up ? 'new-password' : 'current-password'}" placeholder="סיסמה, לפחות 8 תווים" aria-label="סיסמה">
        <div class="err" id="aerr" hidden role="alert"></div>
        <button class="btn-speak" id="asub" type="submit"><span class="tx"><b>${up ? 'הרשמה' : 'התחברות'}</b></span></button>
        <p class="fine">${up ? 'כבר יש לכם חשבון?' : 'חדשים כאן?'} <button class="linkish" id="aswap" type="button">${up ? 'התחברות' : 'הרשמה'}</button></p>
        <p class="fine">בהמשך אתם מאשרים את <a href="${url('/terms')}" target="_blank" rel="noopener">תנאי השימוש</a> ואת <a href="${url('/privacy')}" target="_blank" rel="noopener">מדיניות הפרטיות</a>.</p>
      </form>
    </div>
    <div class="booth-foot"><button class="btn plain" id="askip" type="button">המשך בלי חשבון</button></div>`;
    $('#askip', el).onclick = () => { close(); onSkip?.(); };
    $('#aswap', el).onclick = () => { mode = up ? 'login' : 'signup'; paint(); setTimeout(() => $(up ? '#ae' : '#an', el)?.focus({ preventScroll: true }), 60); };
    const err = $('#aerr', el); const showErr = (m) => { err.hidden = false; err.textContent = m; };
    $('#af', el).onsubmit = async (e) => {
      e.preventDefault(); err.hidden = true; const b = $('#asub', el); const name = ($('#an', el)?.value || '').trim();
      if (up && name.length < 2) { showErr('איך לקרוא לכם? כתבו שם או כינוי של לפחות שתי אותיות.'); $('#an', el).focus(); return; }
      b.disabled = true; $('b', b).textContent = 'רגע…';
      const r = await api('/api/auth/email', { method: 'POST', body: { email: $('#ae', el).value, password: $('#ap', el).value, name, mode } });
      b.disabled = false; $('b', b).textContent = up ? 'הרשמה' : 'התחברות'; if (!r.ok) return showErr(r.message || 'משהו השתבש. נסו שוב.'); done(r, name);
    };
    $('#apple-btn', el)?.addEventListener('click', async () => {
      err.hidden = true; const plugin = window.Capacitor?.Plugins?.SignInWithApple; if (!plugin) return showErr('ההתחברות עם Apple לא זמינה במכשיר הזה.');
      try {
        const a = await plugin.authorize({ clientId: cfg.apple, redirectURI: '', scopes: 'email name', state: '', nonce: '' });
        const rsp = a?.response || {}; const nm = [rsp.givenName, rsp.familyName].filter(Boolean).join(' ');
        const r = await api('/api/auth/apple', { method: 'POST', body: { identityToken: rsp.identityToken, name: nm } }); if (!r.ok) return showErr(r.message || 'ההתחברות עם Apple לא הצליחה.'); done(r);
      } catch (e) { if (!/cancel|1001/i.test(String(e?.message || e?.code || e))) showErr('ההתחברות עם Apple לא הצליחה. נסו שוב.'); }
    });
    if (cfg.google && !NATIVE) loadGsi().then((ok) => {
      const g = $('#g-btn', el); if (!g) return; if (!ok || !window.google?.accounts?.id || !g.isConnected) { $('.or', el)?.remove(); g.remove(); return; }
      window.google.accounts.id.initialize({ client_id: cfg.google, ux_mode: 'popup', callback: async (resp) => { err.hidden = true; const r = await api('/api/auth/google', { method: 'POST', body: { credential: resp.credential } }); if (!r.ok) return showErr(r.message || 'ההתחברות עם Google לא הצליחה.'); done(r); } });
      window.google.accounts.id.renderButton(g, { type: 'standard', theme: 'outline', shape: 'pill', size: 'large', text: 'continue_with', locale: 'he', width: Math.min(320, g.clientWidth || 320) });
    });
  };
  paint(); setTimeout(() => $(mode === 'signup' ? '#an' : '#ae', el)?.focus({ preventScroll: true }), 500);
}
export async function signOut() { await api('/api/auth/logout', { method: 'POST' }); localStorage.removeItem('wm_token'); localStorage.removeItem('wm_uid'); location.reload(); }

// ---------- safety: report, block, delete the account ----------
const REASONS = [['abuse', 'תוכן פוגעני, שנאה או הטרדה'], ['sexual', 'תוכן מיני או אלים'], ['spam', 'ספאם או הונאה'], ['other', 'משהו אחר']];
export function reportFlow(target, { kind = 'user', ref = null } = {}) {
  const sh = sheet('דיווח');
  sh.body.innerHTML = `<p class="muted" style="margin:0 0 14px">למה אתם מדווחים על ${esc(target.name || 'החשבון הזה')}? נבדוק בתוך 24 שעות.</p><div class="group">${REASONS.map(([k, l]) => `<button class="act" data-r="${k}"><span class="grow">${l}</span>${I.chev}</button>`).join('')}</div>`;
  sh.body.onclick = async (e) => {
    const b = e.target.closest('[data-r]'); if (!b) return; haptic(8);
    const r = await api('/api/report/user', { method: 'POST', body: { targetId: target.id, kind, ref, reason: b.dataset.r + ': ' + b.textContent.trim() } });
    sh.close(); toast(r.ok ? 'הדיווח התקבל<span class="sub">תודה ששמרתם על המקום הזה</span>' : esc(r.message || 'לא הצלחנו לשלוח'), { kind: r.ok ? 'good' : 'bad', ms: 3000 });
  };
}
export function safetyActions(target, { kind = 'user', ref = null } = {}) {
  const sh = sheet(target.name || 'חשבון'); const blocked = (S.snap?.me?.blocked || []).includes(target.id);
  sh.body.innerHTML = `<div class="group">${kind === 'comment' ? `<button class="act" data-a="rc">${I.flag}<span class="grow">דיווח על התגובה</span></button>` : ''}<button class="act" data-a="ru">${I.flag}<span class="grow">דיווח על ${esc(target.name || 'החשבון הזה')}</span></button>
    <button class="act" data-a="bl">${I.block}<span class="grow">${blocked ? 'ביטול חסימה' : 'חסימה'}</span></button></div>
    <p class="muted" style="margin-top:14px">${blocked ? '' : 'אחרי חסימה לא תשמעו ולא תראו תוכן מהחשבון הזה, והוא לא יראה את התגובות שלכם.'}</p>`;
  sh.body.onclick = async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a;
    if (a === 'rc') { sh.close(); reportFlow(target, { kind: 'comment', ref }); }
    if (a === 'ru') { sh.close(); reportFlow(target, { kind: 'user' }); }
    if (a === 'bl') {
      const r = await api('/api/block', { method: 'POST', body: { userId: target.id, on: !blocked } }); if (!r.ok) return toast(esc(r.message || 'לא הצלחנו'), { kind: 'bad' });
      if (S.snap?.me) S.snap.me.blocked = r.blocked; sh.close(); emit('blocked', target.id);
      toast(blocked ? 'החסימה בוטלה' : `חסמתם את ${esc(target.name || 'החשבון הזה')}`, { kind: 'good', ms: 2400 });
    }
  };
}
export async function openBlocked() {
  const sh = sheet('חשבונות חסומים'); const draw = async () => {
    const r = await api('/api/block'); const items = r.items || [];
    sh.body.innerHTML = items.length ? `<div class="group">${items.map((u) => `<div class="act static"><span class="grow">${esc(u.name || 'חשבון')}</span><button class="btn ghost sm" data-ub="${esc(u.id)}">ביטול חסימה</button></div>`).join('')}</div>` : '<div class="card empty-state">לא חסמתם אף אחד.</div>';
  };
  sh.body.onclick = async (e) => { const b = e.target.closest('[data-ub]'); if (!b) return; const r = await api('/api/block', { method: 'POST', body: { userId: b.dataset.ub, on: false } }); if (r.ok) { if (S.snap?.me) S.snap.me.blocked = r.blocked; emit('blocked'); draw(); } };
  draw();
}
export function openDeleteAccount() {
  const sh = sheet('מחיקת חשבון');
  sh.body.innerHTML = `<p style="margin:0 0 10px">המחיקה מסירה את הפרופיל שלכם, את כל ההקלטות והתגובות, ואת החיבור לחשבון. אי אפשר לשחזר.</p>
    <div class="err" id="del-err" hidden></div><button class="btn danger block" id="del-go">${I.trash}<span>מחיקה סופית</span></button><button class="btn ghost block" id="del-no" style="margin-top:10px">ביטול</button>`;
  $('#del-no', sh.body).onclick = sh.close;
  $('#del-go', sh.body).onclick = async () => {
    const b = $('#del-go', sh.body); b.disabled = true;
    const r = await api('/api/me', { method: 'DELETE', body: { confirm: true } });
    if (!r.ok) { b.disabled = false; const e = $('#del-err', sh.body); e.hidden = false; e.textContent = r.message || 'לא הצלחנו למחוק. נסו שוב.'; return; }
    localStorage.removeItem('wm_token'); localStorage.removeItem('wm_uid'); location.reload();
  };
}
