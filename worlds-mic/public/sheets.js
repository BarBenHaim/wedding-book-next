import { S, $, $$, on, api, esc, money, toast, sheet, avatarHtml, clockAt, serverNow } from './core.js';
import { I } from './icons.js';
import { openBooth } from './speak.js';
import { haptic } from './fx.js';

const kindWord = (o) => (o === 'sold' ? 'Won at auction' : 'Free turn');
const RL = { interested: 'Interesting', agree: 'I agree', disagree: 'I disagree', more: 'Tell me more' };

export async function openProfile(id) {
  const sh = sheet('Profile'); sh.body.innerHTML = '<div class="empty-state"><i class="spin"></i></div>';
  const p = await api('/api/speaker/' + id); if (!p.id) { sh.body.innerHTML = `<div class="err">${esc(p.message || 'Not found')}</div>`; return; }
  const mineP = p.id === S.userId;
  const draw = (p) => {
    sh.setTitle(p.name);
    sh.body.innerHTML = `<div class="profile-head">${avatarHtml(p)}<div><div class="pname">${esc(p.name)}</div><div class="muted">${p.city ? esc(p.city) : ''}</div>${p.isRecordHolder ? `<div class="status approved" style="margin-top:6px">${I.sparkle}Record holder</div>` : ''}</div></div>
      ${p.bio ? `<p class="profile-bio">${esc(p.bio)}</p>` : ''}
      <div class="stat"><div><b>${p.followers}</b><span>Followers</span></div><div><b>${p.listens}</b><span>Listens</span></div><div><b>${p.rating ?? '–'}</b><span>Rating${p.ratings ? ` (${p.ratings})` : ''}</span></div><div><b>${p.wins}</b><span>Wins</span></div></div>
      ${p.topics.length ? `<div class="chips">${p.topics.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : ''}
      ${mineP ? '' : `<button class="btn ${p.following ? 'ghost' : ''} block" id="fol">${p.following ? `${I.check}<span>Following · tap to unfollow</span>` : '<span>Follow · we’ll tell you when they’re on the mic</span>'}</button>`}
      <div class="sec"><h3>Recent broadcasts</h3><div class="list">${p.recent.length ? p.recent.map((r) => `<div class="item"><h4>“${esc(r.title)}”</h4><div class="muted">${r.outcome === 'sold' ? `Won at ${money(r.priceCents)}` : 'Aired in turn'} · <bdi>${clockAt(r.at)}</bdi></div></div>`).join('') : '<div class="card empty-state">Nothing aired yet.</div>'}</div></div>`;
    $('#fol', sh.body)?.addEventListener('click', async () => {
      haptic(10); const r = await api('/api/follow', { method: 'POST', body: { speakerId: p.id, on: !p.following } }); if (!r.ok) return toast(esc(r.message), { kind: 'bad' });
      p.following = !p.following; p.followers += p.following ? 1 : -1; draw(p); toast(p.following ? `Following ${esc(p.name)}` : 'Unfollowed', { ms: 1500 });
    });
  };
  draw(p);
}

// "Up next": the line of voices, plus the question of the day
const etaTxt = (ms) => { if (ms == null) return ''; const d = ms - serverNow(); if (d <= 1500) return 'Now'; if (d < 75000) return 'Any moment'; return `In ${Math.round(d / 60000)} min`; };
export function openLine() {
  const sh = sheet('Up next'); let sig = '';
  const draw = () => {
    if (!sh.el.isConnected) return; const s = S.snap; if (!s) return; const q = s.queue || { total: 0, items: [] }; const qq = s.question;
    const key = JSON.stringify([q.items.map((x) => [x.id, x.title, x.mine, Math.floor((x.etaMs || 0) / 30000)]), q.total, qq.text, qq.answered]); if (key === sig) return; sig = key;
    const rows = q.items.slice(0, 8).map((u, i) => `<button class="vc ${u.mine ? 'mine' : i === 0 ? 'first' : ''}" ${u.mine ? 'data-act="status"' : `data-sp="${esc(u.id)}"`} aria-label="${esc(u.name)}, ${u.mine ? 'you' : `place ${i + 1} in line`}">${avatarHtml(u, 'xs')}<span class="t"><b>${u.mine ? `${esc(u.name || 'You')} · You` : esc(u.name)}</b><small>${esc(u.title || '')}</small></span><span class="end">${esc(etaTxt(u.etaMs))}</span></button>`);
    if (q.total > rows.length) rows.push(`<div class="vc more-row"><span class="t"><small>and ${q.total - rows.length} more waiting</small></span></div>`);
    sh.body.innerHTML = `<div class="sec"><h3>In line${q.total ? ` · ${q.total}` : ''}</h3><div class="group">${q.items.length ? rows.join('') : `<div class="empty-row"><b>No one is waiting</b><span>Record a minute and you’re next on the mic.</span></div>`}</div></div>
      <button class="qcard" id="qstrip"><span class="q-k">Question of the day</span><span class="q-t">${esc(qq.text)}</span><span class="q-f"><em>${qq.answered ? `${qq.answered} answered` : 'No answers yet'}</em>${I.chev}</span></button>`;
    $('#qstrip', sh.body).onclick = () => { sh.close(); openQuestion(); };
    $('[data-act=status]', sh.body)?.addEventListener('click', () => { sh.close(); openBooth({ view: 'status' }); });
  };
  sh.body.addEventListener('click', (e) => { if (e.target.closest('[data-sp]')) setTimeout(sh.close, 0); });
  const off = on('state', draw); draw();
}

export function openQuestion() {
  const sh = sheet('Question of the day');
  const draw = () => {
    const q = S.snap.question;
    sh.body.innerHTML = `<div class="qbig">${esc(q.text)}</div>
      <div class="muted c">${q.answered ? `${q.answered} already answered on air.` : 'No one has answered yet. You could be first.'}<br>Answers are marked on screen.</div>
      <button class="btn block" id="ans">${I.mic}<span>I want to answer</span></button>
      <button class="btn ${q.subscribed ? 'ghost' : 'plain'} block" id="sub">${q.subscribed ? `${I.check}<span>We’ll tell you when someone answers</span>` : `${I.bell}<span>Tell me when someone answers</span>`}</button>`;
    $('#ans', sh.body).onclick = () => { sh.close(); openBooth({ daily: true }); };
    $('#sub', sh.body).onclick = async () => { const r = await api('/api/question/subscribe', { method: 'POST', body: { on: !q.subscribed } }); if (!r.ok) return toast(esc(r.message), { kind: 'bad' }); q.subscribed = !q.subscribed; draw(); };
  };
  draw();
}

const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };

export async function openSettings() {
  const sh = sheet('Notifications');
  const draw = async () => {
    const s = S.snap; const mt = new Set(s.me?.topics || []); const n = await api('/api/me/notifications');
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    sh.body.innerHTML = `<div class="sec"><h3>Phone alerts</h3><div class="card row sp"><div><b>${perm === 'granted' ? 'On for this device' : 'Not turned on yet'}</b><div class="muted">We’ll tell you when a speaker you follow or a topic you picked goes on air, with a link straight to the broadcast.</div></div><button class="btn sm ${perm === 'granted' ? 'ghost' : ''}" id="push">${perm === 'granted' ? 'Refresh' : 'Turn on'}</button></div><div class="small" id="push-note"></div></div>
      <div class="sec"><h3>Topics you like</h3><div class="chips" id="tp">${s.topics.map((t) => `<button class="chip ${mt.has(t) ? 'on' : ''}" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>
      <div class="sec"><h3>Earlier</h3><div class="list">${n.items?.length ? n.items.map((i) => `<div class="item" style="${i.read ? 'opacity:.6' : ''}"><h4>${esc(i.title)}</h4><div class="muted">${esc(i.body)}</div><div class="small"><bdi>${clockAt(i.at)}</bdi></div></div>`).join('') : '<div class="card empty-state">No notifications yet.</div>'}</div></div>`;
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
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) { note.textContent = 'This browser doesn’t support notifications. On iPhone: add this to your home screen first, then turn them on.'; return; }
      const { key } = await api('/api/push/key'); if (!key) { note.textContent = 'Notifications aren’t set up on this server.'; return; }
      const perm = await Notification.requestPermission(); if (perm !== 'granted') { note.textContent = 'Permission was denied. You can change it in your browser settings.'; return; }
      const reg = await navigator.serviceWorker.ready; const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(key) });
      const r = await api('/api/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } }); note.textContent = r.ok ? 'Turned on' : 'The server didn’t accept the subscription'; if (r.ok) draw();
    } catch (e) { note.textContent = 'We couldn’t turn them on: ' + e.message; }
  }
  draw();
}

export function openResult(r) {
  const sh = sheet('Your broadcast has ended');
  const rc = r.reactions || {};
  sh.body.innerHTML = `<div class="c"><div class="bignum">${r.listeners}</div><div class="muted">people listened</div></div>
    <div class="stat"><div><b>${r.followsGained}</b><span>New followers</span></div><div><b>${r.rating ?? '–'}</b><span>Rating${r.ratings ? ` (${r.ratings})` : ''}</span></div><div><b>${r.outcome === 'sold' ? money(r.priceCents) : 'Free'}</b><span>${kindWord(r.outcome)}</span></div><div><b>${Object.values(rc).reduce((a, b) => a + b, 0)}</b><span>Reactions</span></div></div>
    <div class="chips">${Object.entries(RL).map(([k, l]) => `<span class="chip">${l} · ${rc[k] || 0}</span>`).join('')}</div>
    <button class="btn block" id="ok">Done</button>`;
  $('#ok', sh.body).onclick = sh.close;
}

// the first thing a newcomer sees: what this place is, in three lines
export function openIntro({ first = false } = {}) {
  if (document.querySelector('.intro')) return;
  const el = document.createElement('div'); el.className = 'intro'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'What is The World’s Mic');
  el.innerHTML = `<img class="intro-art" alt="" src="/art/ribbons.webp"><i class="bloom"></i><button class="booth-x" aria-label="Close">${I.close}</button><div class="booth-in">
    <div class="big-mark">${I.mark}</div>
    <h2 class="booth-h">One microphone.<br><span>The whole world listening.</span></h2>
    <div class="feats">
      <div class="feat"><span class="ico">${I.mic}</span><div><b>Record up to a minute</b><span>A greeting, a story, a question or a song. Anything you like.</span></div></div>
      <div class="feat"><span class="ico">${I.user}</span><div><b>Join the line</b><span>One voice on the microphone at a time. The line is fair, and it’s free.</span></div></div>
      <div class="feat"><span class="ico">${I.headphones}</span><div><b>The world hears you</b><span>When your turn comes, your recording goes out to everyone, and you see how many listen.</span></div></div>
    </div>
    <div class="booth-foot"><button class="btn-speak" id="in-listen"><span class="tx"><b>Listen first</b><small>Hear who’s on the mic right now</small></span></button><button class="btn plain" id="in-speak">I want to speak</button></div>
  </div>`;
  document.body.append(el); requestAnimationFrame(() => el.classList.add('show'));
  const close = () => { localStorage.setItem('wm_intro', '1'); el.classList.remove('show'); setTimeout(() => el.remove(), 450); document.removeEventListener('keydown', esc_); };
  const esc_ = (e) => { if (e.key === 'Escape') close(); }; document.addEventListener('keydown', esc_);
  $('.booth-x', el).onclick = close;
  $('#in-listen', el).onclick = () => { close(); window.__listen?.(true); };
  $('#in-speak', el).onclick = () => { close(); openBooth(); };
  $('#in-listen', el).focus({ preventScroll: true });
}
