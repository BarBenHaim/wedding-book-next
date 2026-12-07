import { S, $, $$, api, esc, money, toast, sheet, avatarHtml, clockAt } from './core.js';
import { I } from './icons.js';
import { openBooth } from './speak.js';
import { haptic } from './fx.js';

const kindWord = (o) => (o === 'sold' ? 'דקה שנקנתה' : 'תור חינמי');
const RL = { interested: 'מעניין אותי', agree: 'אני מסכים', disagree: 'אני לא מסכים', more: 'רוצה לשמוע עוד' };

export async function openProfile(id) {
  const sh = sheet('פרופיל'); sh.body.innerHTML = '<div class="empty-state"><i class="spin"></i></div>';
  const p = await api('/api/speaker/' + id); if (!p.id) { sh.body.innerHTML = `<div class="err">${esc(p.message || 'לא נמצא')}</div>`; return; }
  const mineP = p.id === S.userId;
  const draw = (p) => {
    sh.setTitle(p.name);
    sh.body.innerHTML = `<div class="profile-head">${avatarHtml(p)}<div><div class="pname">${esc(p.name)}</div><div class="muted">${p.city ? 'מ' + esc(p.city) : ''}</div>${p.isRecordHolder ? `<div class="status approved" style="margin-top:6px">${I.sparkle}מחזיק השיא</div>` : ''}</div></div>
      ${p.bio ? `<p class="profile-bio">${esc(p.bio)}</p>` : ''}
      <div class="stat"><div><b>${p.followers}</b><span>עוקבים</span></div><div><b>${p.listens}</b><span>האזנות</span></div><div><b>${p.rating ?? '–'}</b><span>דירוג${p.ratings ? ` (${p.ratings})` : ''}</span></div><div><b>${p.wins}</b><span>זכיות</span></div></div>
      ${p.topics.length ? `<div class="chips">${p.topics.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : ''}
      ${mineP ? '' : `<button class="btn ${p.following ? 'ghost' : ''} block" id="fol">${p.following ? `${I.check}<span>עוקבים · הקישו להסרה</span>` : '<span>עקבו: נעדכן כשהוא על המיקרופון</span>'}</button>`}
      <div class="sec"><h3>שידורים אחרונים</h3><div class="list">${p.recent.length ? p.recent.map((r) => `<div class="item"><h4>״${esc(r.title)}״</h4><div class="muted">${r.outcome === 'sold' ? `זכה ב־${money(r.priceCents)}` : 'שודר בתור'} · <bdi>${clockAt(r.at)}</bdi></div></div>`).join('') : '<div class="card empty-state">עוד לא שודר.</div>'}</div></div>`;
    $('#fol', sh.body)?.addEventListener('click', async () => {
      haptic(10); const r = await api('/api/follow', { method: 'POST', body: { speakerId: p.id, on: !p.following } }); if (!r.ok) return toast(esc(r.message), { kind: 'bad' });
      p.following = !p.following; p.followers += p.following ? 1 : -1; draw(p); toast(p.following ? `עוקבים אחרי ${esc(p.name)}` : 'הוסר מעקב', { ms: 1500 });
    });
  };
  draw(p);
}

export function openQuestion() {
  const sh = sheet('שאלת היום');
  const draw = () => {
    const q = S.snap.question;
    sh.body.innerHTML = `<div class="qbig">${esc(q.text)}</div>
      <div class="muted c">${q.answered ? `${q.answered} כבר ענו בשידור החי.` : 'עוד אף אחד לא ענה. אפשר להיות הראשונים.'}<br>התשובות מסומנות על המסך.</div>
      <button class="btn block" id="ans">${I.mic}<span>אני רוצה לענות</span></button>
      <button class="btn ${q.subscribed ? 'ghost' : 'plain'} block" id="sub">${q.subscribed ? `${I.check}<span>נודיע לכם כשמישהו עונה</span>` : `${I.bell}<span>הודיעו לי כשמישהו עונה</span>`}</button>`;
    $('#ans', sh.body).onclick = () => { sh.close(); openBooth({ daily: true }); };
    $('#sub', sh.body).onclick = async () => { const r = await api('/api/question/subscribe', { method: 'POST', body: { on: !q.subscribed } }); if (!r.ok) return toast(esc(r.message), { kind: 'bad' }); q.subscribed = !q.subscribed; draw(); };
  };
  draw();
}

const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

export async function openSettings() {
  const sh = sheet('התראות והעדפות');
  const draw = async () => {
    const s = S.snap; const mt = new Set(s.me?.topics || []); const n = await api('/api/me/notifications');
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    sh.body.innerHTML = `<div class="sec"><h3>התראות לטלפון</h3><div class="card row sp"><div><b>${perm === 'granted' ? 'פעילות במכשיר הזה' : 'עוד לא הופעלו'}</b><div class="muted">נודיע כשדובר שאתם עוקבים אחריו או נושא שבחרתם עולה לשידור, עם קישור ישר לשידור.</div></div><button class="btn sm ${perm === 'granted' ? 'ghost' : ''}" id="push">${perm === 'granted' ? 'רענון' : 'הפעלה'}</button></div><div class="small" id="push-note"></div></div>
      <div class="sec"><h3>נושאים שמעניינים אתכם</h3><div class="chips" id="tp">${s.topics.map((t) => `<button class="chip ${mt.has(t) ? 'on' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>
      <div class="sec"><h3>מה שהיה</h3><div class="list">${n.items?.length ? n.items.map((i) => `<div class="item" style="${i.read ? 'opacity:.6' : ''}"><h4>${esc(i.title)}</h4><div class="muted">${esc(i.body)}</div><div class="small"><bdi>${clockAt(i.at)}</bdi></div></div>`).join('') : '<div class="card empty-state">אין התראות עדיין.</div>'}</div></div>`;
    if (n.items?.some((i) => !i.read)) api('/api/me/notifications', { method: 'POST', body: {} });
    $('#tp', sh.body).onclick = async (e) => {
      const b = e.target.closest('[data-t]'); if (!b) return; haptic(6); b.classList.toggle('on');
      const topics = $$('#tp .on', sh.body).map((x) => x.dataset.t); const r = await api('/api/topics', { method: 'PUT', body: { topics } }); if (!r.ok) toast(esc(r.message), { kind: 'bad' });
    };
    $('#push', sh.body).onclick = enablePush;
  };
  async function enablePush() {
    const note = $('#push-note', sh.body);
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) { note.textContent = 'הדפדפן הזה לא תומך בהתראות. באייפון: להוסיף למסך הבית ואז להפעיל.'; return; }
      const { key } = await api('/api/push/key'); if (!key) { note.textContent = 'התראות לא מוגדרות בשרת הזה.'; return; }
      const perm = await Notification.requestPermission(); if (perm !== 'granted') { note.textContent = 'ההרשאה נדחתה. אפשר לשנות אותה בהגדרות הדפדפן.'; return; }
      const reg = await navigator.serviceWorker.ready; const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
      const r = await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } }); note.textContent = r.ok ? 'מופעל' : 'השרת לא קיבל את המנוי'; if (r.ok) draw();
    } catch (e) { note.textContent = 'לא הצלחנו להפעיל: ' + e.message; }
  }
  draw();
}

export function openResult(r) {
  const sh = sheet('השידור שלך הסתיים');
  const rc = r.reactions || {};
  sh.body.innerHTML = `<div class="c"><div class="bignum">${r.listeners}</div><div class="muted">אנשים האזינו לכם</div></div>
    <div class="stat"><div><b>${r.followsGained}</b><span>התחילו לעקוב</span></div><div><b>${r.rating ?? '–'}</b><span>דירוג${r.ratings ? ` (${r.ratings})` : ''}</span></div><div><b>${r.outcome === 'sold' ? money(r.priceCents) : 'חינם'}</b><span>${kindWord(r.outcome)}</span></div><div><b>${Object.values(rc).reduce((a, b) => a + b, 0)}</b><span>תגובות</span></div></div>
    <div class="chips">${Object.entries(RL).map(([k, l]) => `<span class="chip">${l} · ${rc[k] || 0}</span>`).join('')}</div>
    <button class="btn block" id="ok">מעולה</button>`;
  $('#ok', sh.body).onclick = sh.close;
}

// the first thing a newcomer sees: what this place is, in three lines
export function openIntro({ first = false } = {}) {
  if (document.querySelector('.intro')) return;
  const el = document.createElement('div'); el.className = 'intro'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'מה זה המיקרופון של העולם');
  el.innerHTML = `<img class="intro-art" alt="" src="/art/ribbons.webp"><i class="bloom"></i><button class="booth-x" aria-label="סגירה">${I.close}</button><div class="booth-in">
    <div class="big-mark">${I.mark}</div>
    <h2 class="booth-h">מיקרופון אחד.<br><span>כל העולם מקשיב.</span></h2>
    <div class="feats">
      <div class="feat"><span class="ico">${I.mic}</span><div><b>מקליטים עד דקה</b><span>ברכה, סיפור, שאלה או שיר. מה שבא לכם.</span></div></div>
      <div class="feat"><span class="ico">${I.user}</span><div><b>נכנסים לתור</b><span>קול אחד על המיקרופון בכל רגע. התור הוגן, וזה חינם.</span></div></div>
      <div class="feat"><span class="ico">${I.headphones}</span><div><b>והעולם שומע</b><span>כשמגיע התור, ההקלטה עולה לכולם ואתם רואים כמה מקשיבים.</span></div></div>
    </div>
    <div class="booth-foot"><button class="btn-speak" id="in-listen"><span class="tx"><b>קודם אקשיב</b><small>שומעים מי שעכשיו על המיקרופון</small></span></button><button class="btn plain" id="in-speak">אני רוצה לדבר</button></div>
  </div>`;
  document.body.append(el); requestAnimationFrame(() => el.classList.add('show'));
  const close = () => { localStorage.setItem('wm_intro', '1'); el.classList.remove('show'); setTimeout(() => el.remove(), 450); document.removeEventListener('keydown', esc_); };
  const esc_ = (e) => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', esc_);
  $('.booth-x', el).onclick = close;
  $('#in-listen', el).onclick = () => { close(); window.__listen?.(true); };
  $('#in-speak', el).onclick = () => { close(); openBooth(); };
  $('#in-listen', el).focus({ preventScroll: true });
}
