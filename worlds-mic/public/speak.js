// The speaker side: a full-screen "booth" (record -> review -> in line -> your place), and a small "me" sheet (profile + recordings)
import { S, $, $$, on, api, esc, clock, serverNow, toast, sheet, hm, AVATARS, AVATAR_NAMES, avatarHtml } from './core.js';
import { I } from './icons.js';
import { haptic } from './fx.js';

const IDEAS = ['A greeting to the world', 'A short story from this week', 'Advice I wish I’d had', 'A question for everyone', 'Thanking someone', 'A joke', 'Something I learned', 'A song or a hum'];
const STAGES = [['upload', 'Uploaded'], ['transcribing', 'Transcribing'], ['checking', 'Content check'], ['matching', 'Matching']];
const flow = { kind: 'personal', title: '', blob: null, mime: '', durMs: 0, url: '', recId: null, hint: '' };
let booth = null; let rec = null;    // rec = { mr, stream, ctx, an, timer, t0 }
const me = () => S.snap?.me;
const art = (e) => (AVATARS.includes(e) ? e : AVATARS[6]);
const etaLine = (ms) => { if (!ms) return ''; const d = ms - serverNow(); if (d <= 1500) return 'Any moment now'; if (d < 75000) return 'In under a minute'; return `In about ${Math.round(d / 60000)} min · around ${hm(ms)}`; };
const avatarPicker = (cur) => `<div class="emojis" id="pf-em" role="radiogroup" aria-label="Choose a character">${AVATARS.map((a) => `<button type="button" data-e="${a}" role="radio" aria-checked="${a === cur}" class="${a === cur ? 'on' : ''}" aria-label="${AVATAR_NAMES[a]}"><img alt="" src="/avatars/${a}.webp"></button>`).join('')}</div>`;
const pickAvatar = (root, get, set) => { const box = $('#pf-em', root); if (!box) return; box.onclick = (e) => { const b = e.target.closest('[data-e]'); if (!b) return; haptic(6); set(b.dataset.e); $$('button', box).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); }; };

function stopRecorder(abort) {
  if (!rec) return; clearInterval(rec.timer); try { if (rec.mr.state !== 'inactive') { if (abort) rec.mr.onstop = null; rec.mr.stop(); } } catch { /* already stopped */ }
  rec.stream?.getTracks().forEach((t) => t.stop()); try { rec.ctx?.close(); } catch { /* closed */ } rec = null;
}
export function closeBooth() { booth?.close(); }

// a row of rounded bars, one per moment; `draw` gets the canvas context and size
function bars(ctx, W, H, vals, { color, from = 0, bg }) {
  const n = vals.length; const gap = 3; const bw = Math.max(2, (W - gap * (n - 1)) / n); ctx.clearRect(0, 0, W, H);
  for (let i = 0; i < n; i++) { const h = Math.max(4, vals[i] * H); const x = i * (bw + gap); ctx.fillStyle = i / n < from ? color : bg; ctx.beginPath(); ctx.roundRect(x, (H - h) / 2, bw, h, bw / 2); ctx.fill(); }
}
async function peaksOf(blob, n) {
  try {
    const ac = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(1, 44100, 44100); const buf = await ac.decodeAudioData(await blob.arrayBuffer()); const d = buf.getChannelData(0); const step = Math.floor(d.length / n) || 1; const out = [];
    for (let i = 0; i < n; i++) { let m = 0; for (let j = 0; j < step; j += 24) m = Math.max(m, Math.abs(d[i * step + j] || 0)); out.push(m); }
    const mx = Math.max(...out, 0.01); return out.map((v) => 0.12 + 0.88 * Math.pow(v / mx, 0.7));
  } catch { return Array.from({ length: n }, (_, i) => 0.2 + 0.5 * Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23))); }
}

export function openBooth({ daily = false, view = null } = {}) {
  if (booth) return;
  if (view !== 'status') Object.assign(flow, { kind: daily ? 'daily' : 'personal', title: '', blob: null, recId: null, hint: '' });
  const el = document.createElement('div'); el.className = 'booth'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Recording');
  el.innerHTML = `<i class="bloom"></i><button class="booth-x" aria-label="Close">${I.close}</button><div class="booth-in" id="bin"></div>`;
  document.body.append(el); requestAnimationFrame(() => el.classList.add('show'));
  let raf = 0; let step = ''; let sig = ''; let audio = null;
  const key = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { cancelAnimationFrame(raf); stopRecorder(true); audio?.pause(); if (flow.url && !flow.recId) { try { URL.revokeObjectURL(flow.url); } catch { /* gone */ } } el.classList.remove('show'); document.removeEventListener('keydown', key); setTimeout(() => el.remove(), 450); booth = null; };
  booth = { el, close, refresh: () => { if (step === 'status') renderStatus(true); } };
  document.addEventListener('keydown', key); $('.booth-x', el).onclick = close;
  const box = $('#bin', el);
  const go = (s) => { step = s; sig = ''; el.classList.remove('recording'); el.scrollTo?.(0, 0); ({ rec: renderRec, review: renderReview, status: renderStatus })[s](); };

  // ---------- 1. record ----------
  function renderRec() {
    cancelAnimationFrame(raf); const max = S.snap.config.maxRecordingMs; const q = S.snap.question; const isDaily = flow.kind === 'daily';
    box.innerHTML = `<div class="booth-kicker">${isDaily ? 'Question of the day' : 'New recording'}</div>
      <h2 class="booth-h ${isDaily ? 'q' : ''}" id="bh">${isDaily ? esc(q.text) : 'What will you<br><span>tell the world?</span>'}</h2>
      ${isDaily ? '' : `<div class="ideas" id="ideas" role="group" aria-label="Topic ideas">${IDEAS.map((t) => `<button type="button" class="chip ${flow.title === t ? 'on' : ''}" data-i="${esc(t)}" aria-pressed="${flow.title === t}">${esc(t)}</button>`).join('')}</div>`}
      <div class="rec-zone">
        <canvas class="wave" id="rcv" aria-hidden="true"></canvas>
        <div class="rec-time" aria-live="off"><b id="rt">0:00</b><span>/ ${clock(max)}</span></div>
        <button class="rec-btn" id="rbtn" aria-label="Start recording"><i class="core"></i></button>
        <p class="rec-hint" id="rhint">Tap, speak for up to a minute, then tap again to finish.<br>No sign-up needed.</p>
        <div class="err" id="re" hidden role="alert"></div>
        <label class="link-btn">${I.upload}<span>or upload an audio file</span><input id="file" type="file" accept="audio/*" hidden></label>
      </div>`;
    const err = (m) => { const e = $('#re', box); e.hidden = false; e.textContent = m; };
    $('#ideas', box)?.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; haptic(6); flow.title = flow.title === b.dataset.i ? '' : b.dataset.i; $$('#ideas .chip', box).forEach((x) => { const on_ = x.dataset.i === flow.title; x.classList.toggle('on', on_); x.setAttribute('aria-pressed', on_); }); $('#bh', box).innerHTML = flow.title ? `${esc(flow.title)}` : 'What will you<br><span>tell the world?</span>'; });
    const file = $('#file', box);
    file.onchange = () => { const f = file.files[0]; if (!f) return; const url = URL.createObjectURL(f); const a = new Audio(url);
      a.onloadedmetadata = () => { const ms = Math.round(a.duration * 1000); if (!(ms > 0)) return err('We couldn’t read that file.'); if (ms > max + 500) return err(`That file is too long. Up to ${Math.round(max / 1000)} seconds.`); Object.assign(flow, { blob: f, mime: f.type || 'audio/mpeg', durMs: Math.min(ms, max), url }); go('review'); };
      a.onerror = () => err('That file doesn’t look like a recording.'); };
    const btn = $('#rbtn', box); const cvs = $('#rcv', box); const g = cvs.getContext('2d'); let Wc = 0; let Hc = 0;
    const fitc = () => { const r = cvs.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio || 1, 2); Wc = r.width; Hc = r.height; cvs.width = r.width * dpr; cvs.height = r.height * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); }; fitc();
    const buf = new Uint8Array(128); const N = 56; const lv = new Float32Array(N).fill(0.05); let tick = 0;
    const paint = (t) => {
      raf = requestAnimationFrame(paint); if (!Wc) return; let level = 0;
      if (rec) { rec.an.getByteTimeDomainData(buf); let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v - 128)); level = Math.min(1, p / 70); }
      if (++tick % 3 === 0) { lv.copyWithin(0, 1); lv[N - 1] = rec ? Math.max(0.06, level) : 0.05 + 0.03 * Math.sin(t / 600); }
      bars(g, Wc, Hc, lv, { color: 'rgba(255,90,79,.95)', from: rec ? 1 : 0, bg: 'rgba(246,242,236,.2)' });
    };
    raf = requestAnimationFrame(paint);
    const toggle = async () => {
      if (rec) { rec.mr.stop(); return; }
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return err('This browser can’t record directly. Use “upload an audio file” (on a phone it opens the voice recorder).');
      let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
      catch (e) { return err(e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow access in your browser settings, or upload an audio file.' : location.protocol === 'http:' && location.hostname !== 'localhost' ? 'Recording on a phone only works on a secure (https) address.' : 'We couldn’t find a microphone on this device.'); }
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {}); const chunks = []; mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const ctx = new (window.AudioContext || window.webkitAudioContext)(); const an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(stream).connect(an);
      const t0 = performance.now();
      mr.onstop = () => { const ms = Math.round(performance.now() - t0); const type = (mr.mimeType || mime || 'audio/webm').split(';')[0]; const blob = new Blob(chunks, { type }); stopRecorder(true); el.classList.remove('recording');
        if (ms < 1500) { btn.classList.remove('on'); btn.setAttribute('aria-label', 'Start recording'); $('#rhint', box).textContent = 'That was too short. Try again.'; return; }
        Object.assign(flow, { blob, mime: type, durMs: Math.min(ms, max), url: URL.createObjectURL(blob) }); haptic(20); go('review'); };
      mr.start(250); btn.classList.add('on'); btn.setAttribute('aria-label', 'Stop and save'); el.classList.add('recording'); haptic(15);
      rec = { mr, stream, ctx, an, t0, timer: setInterval(() => { const el_ = performance.now() - t0; $('#rt', box).textContent = clock(el_); if (el_ >= max - 100 && mr.state === 'recording') mr.stop(); }, 200) };
      $('#rhint', box).textContent = 'Recording… tap again when you’re done.'; $('#re', box).hidden = true;
    };
    btn.onclick = toggle;
  }

  // ---------- 2. review + name ----------
  function renderReview() {
    cancelAnimationFrame(raf); const m = me() || {}; const need = !m.hasProfile; let emoji = art(m.emoji);
    box.innerHTML = `<div class="booth-kicker">Almost in line</div><h2 class="booth-h">Hear how<br><span>it sounds</span></h2>
      <div class="player"><button class="pp" id="pp" aria-label="Play">${I.play}</button><canvas id="pw" aria-label="Waveform"></canvas><time id="pt">${clock(flow.durMs)}</time></div>
      ${flow.kind === 'daily' ? `<div class="as">Answering today’s question<br><b>${esc(S.snap.question.text)}</b></div>` : `<div class="group"><label class="field"><span>What’s it about? (optional)</span><input type="text" id="title" maxlength="80" value="${esc(flow.title)}" placeholder="e.g. A greeting to the world"></label></div>`}
      ${need ? `<div class="group"><label class="field"><span>What should we call you?</span><input type="text" id="pf-name" maxlength="30" autocomplete="off" placeholder="Name or nickname"></label><label class="field"><span>City (optional)</span><input type="text" id="pf-city" maxlength="40" placeholder="Tokyo"></label>${avatarPicker(emoji)}</div>`
        : `<div class="as">Posting as <b>${esc(m.name)}</b>${m.city ? ` · ${esc(m.city)}` : ''}</div>`}
      <div class="err" id="re" hidden role="alert"></div>
      <div class="booth-foot"><button class="btn-speak" id="send"><span class="tx"><b>Join the line</b><small>A quick check, then you’re in line</small></span></button><button class="btn plain" id="again">${I.redo}<span>Record again</span></button></div>`;
    const err = (t) => { const e = $('#re', box); e.hidden = false; e.textContent = t; e.scrollIntoView({ block: 'nearest' }); };
    pickAvatar(box, () => emoji, (v) => { emoji = v; });
    // player: our own, so it looks like the rest
    audio = new Audio(flow.url); const pw = $('#pw', box); const g = pw.getContext('2d'); let peaks = []; let prog = 0; let pr = 0;
    const fit = () => { const r = pw.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio || 1, 2); pw.width = r.width * dpr; pw.height = r.height * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); draw(); };
    const draw = () => { const r = pw.getBoundingClientRect(); if (peaks.length) bars(g, r.width, r.height, peaks, { color: 'rgba(246,242,236,.95)', from: prog, bg: 'rgba(246,242,236,.22)' }); };
    peaksOf(flow.blob, 44).then((p) => { peaks = p; fit(); });
    const tick = () => { if (!audio) return; prog = audio.duration ? audio.currentTime / audio.duration : 0; draw(); $('#pt', box).textContent = clock(audio.paused && !prog ? flow.durMs : (audio.duration - audio.currentTime) * 1000); pr = requestAnimationFrame(tick); };
    audio.onended = () => { cancelAnimationFrame(pr); prog = 0; draw(); $('#pp', box).innerHTML = I.play; $('#pt', box).textContent = clock(flow.durMs); };
    $('#pp', box).onclick = () => { if (audio.paused) { audio.play(); $('#pp', box).innerHTML = I.pause; cancelAnimationFrame(pr); tick(); } else { audio.pause(); $('#pp', box).innerHTML = I.play; cancelAnimationFrame(pr); } };
    pw.onclick = (e) => { const r = pw.getBoundingClientRect(); if (audio.duration) { audio.currentTime = ((e.clientX - r.left) / r.width) * audio.duration; draw(); } };
    $('#again', box).onclick = () => { cancelAnimationFrame(pr); audio.pause(); URL.revokeObjectURL(flow.url); flow.blob = null; go('rec'); };
    $('#send', box).onclick = async () => {
      audio.pause(); const b = $('#send', box); const name = need ? $('#pf-name', box).value.trim() : m.name;
      if (need && name.length < 2) { err('What should we call you? Add a name or nickname.'); $('#pf-name', box).focus(); return; }
      b.disabled = true; $('b', b).textContent = 'Sending…';
      if (need) { const r = await api('/api/me', { method: 'PUT', body: { name, city: $('#pf-city', box).value, bio: '', emoji } }); if (!r.ok) { b.disabled = false; $('b', b).textContent = 'Join the line'; return err(r.message || 'We couldn’t save your name'); } S.snap.me = { ...S.snap.me, ...r.state, hasProfile: true }; }
      let title = ($('#title', box)?.value || flow.title || '').trim(); if (flow.kind === 'daily') title = S.snap.question.text.slice(0, 85); if (title.length < 3) title = `${name}’s voice`;
      const qs = new URLSearchParams({ title, kind: flow.kind, durationMs: flow.durMs, hint: flow.hint || '' }); if (flow.kind === 'daily') qs.set('questionId', S.snap.question.id);
      const r = await api('/api/recordings?' + qs, { method: 'POST', raw: flow.blob, headers: { 'content-type': flow.mime } });
      if (!r.ok) { b.disabled = false; $('b', b).textContent = 'Join the line'; return err(r.message || 'Sending failed. Please try again.'); }
      flow.recId = r.id; flow.blob = null; haptic([20, 40, 20]); go('status');
    };
  }

  // ---------- 3. status: checking -> in line -> your place ----------
  function renderStatus(fromState = false) {
    cancelAnimationFrame(raf); const m = me() || {}; const q = m.queue; const recs = m.recordings || [];
    const mineRec = (flow.recId && recs.find((r) => r.id === flow.recId)) || recs.find((r) => r.status === 'pending') || null;
    let html, s2;
    if (mineRec?.status === 'rejected') { s2 = 'rej' + mineRec.id; html = `<div class="booth-kicker">Not approved</div><h2 class="booth-h">Your recording<br><span>wasn’t approved</span></h2><div class="err">${esc(mineRec.reason || 'The recording didn’t pass the content check.')}</div><p class="rec-hint">You can record again. We keep this a kind place for everyone.</p><div class="booth-foot"><button class="btn-speak" id="again"><span class="tx"><b>New recording</b></span></button></div>`; }
    else if (mineRec?.status === 'pending') {
      const idx = Math.max(0, STAGES.findIndex((x) => x[0] === mineRec.stage)); s2 = 'pend' + idx;
      html = `<div class="booth-kicker">Sent</div><h2 class="booth-h">Checking your<br><span>recording…</span></h2><div class="stages" role="status">${STAGES.map(([, l], i) => `<span class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"><i>${i < idx ? I.check : ''}</i>${l}</span>`).join('')}</div><p class="rec-hint">This usually takes a few seconds. You can stay, or close this and we’ll keep your place.</p>`;
    } else if (q?.position) {
      s2 = 'q' + q.position + (q.etaMs ? Math.floor(q.etaMs / 20000) : '');
      html = `<div class="booth-kicker">${q.position === 1 ? 'You’re next' : 'You’re in line'}</div><div class="ticket"><div class="lbl">Your place in line</div><div class="no" aria-label="Place ${q.position}">${q.position}</div><div class="eta">${esc(etaLine(q.etaMs))}</div><div class="perf"></div><div class="lbl">of ${q.total} · “${esc(q.title)}”</div></div>
        <p class="rec-hint">When your turn comes, your recording goes out to the whole world. You can close this and come back. We’ll let you know.</p>
        <div class="booth-foot"><button class="btn-speak" id="close2"><span class="tx"><b>Listen meanwhile</b></span></button>
        <div class="row c"><button class="btn plain sm" id="notify">${I.bell}<span>Notify me</span></button><button class="btn plain sm" id="share">${I.share}<span>Invite friends</span></button></div>
        <div class="row c"><button class="btn plain sm" id="more">${I.plus}<span>Record another</span></button><button class="btn plain sm" id="leave">${I.out}<span>Leave the line</span></button></div></div>`;
    } else if (flow.recId) { s2 = 'done'; html = `<div class="booth-kicker">Aired</div><div class="big-mark">${I.mark}</div><h2 class="booth-h">Your voice<br><span>has been heard</span></h2><p class="rec-hint">Want another round? A new recording joins the end of the line.</p><div class="booth-foot"><button class="btn-speak" id="again"><span class="tx"><b>New recording</b></span></button></div>`; }
    else { go('rec'); return; }
    if (fromState && s2 === sig) return; sig = s2; box.innerHTML = html;
    const again = $('#again', box); if (again) again.onclick = () => { flow.recId = null; flow.title = ''; go('rec'); };
    $('#close2', box)?.addEventListener('click', () => { close(); window.__listen?.(true); });
    $('#more', box)?.addEventListener('click', () => { flow.recId = null; flow.title = ''; go('rec'); });
    $('#leave', box)?.addEventListener('click', async () => { await api('/api/queue', { method: 'DELETE' }); toast('You left the line<span class="sub">Your recording is saved</span>', { ms: 2200 }); });
    $('#notify', box)?.addEventListener('click', () => window.__settings?.());
    $('#share', box)?.addEventListener('click', async () => { const data = { title: 'The World’s Mic', text: 'One microphone, the whole world listening. I’m in line to speak. Come listen!', url: location.origin }; try { if (navigator.share) { await navigator.share(data); return; } } catch (e) { if (e.name === 'AbortError') return; } try { await navigator.clipboard.writeText(location.origin); toast('Link copied', { kind: 'good', ms: 1800 }); } catch { toast(esc(location.origin)); } });
  }
  go(view === 'status' ? 'status' : 'rec');
}
on('state', () => { if (!booth) return; booth.refresh(); const n = S.snap.now; if (n.status === 'live' && n.speaker?.id === S.userId) setTimeout(closeBooth, 600); });
on('recording', () => booth?.refresh());
on('queue', () => booth?.refresh());

// ---------- the "me" sheet: profile + my recordings ----------
let sh = null; let view = 'list';
export function openMe() {
  if (sh) return; view = me()?.hasProfile ? 'list' : 'profile';
  sh = sheet('Me', { onClose: () => { sh = null; } }); drawMe();
}
on('state', () => { if (sh && view === 'list') drawMe(); });
function drawMe() { if (view === 'profile') return profile(); list(); }

function profile() {
  const m = me() || {}; let emoji = art(m.emoji); sh.setTitle(m.hasProfile ? 'My profile' : 'What should we call you on air?');
  sh.body.innerHTML = `<div class="group"><label class="field"><span>Name</span><input type="text" id="pf-name" maxlength="30" value="${esc(m.name || '')}" autocomplete="off"></label>
    <label class="field"><span>City or country</span><input type="text" id="pf-city" maxlength="40" value="${esc(m.city || '')}" placeholder="e.g. Tokyo"></label>
    <label class="field"><span>A few words about you</span><textarea id="pf-bio" maxlength="160" rows="2">${esc(m.bio || '')}</textarea></label></div>
    <div class="sec"><h3>Character</h3><div class="group">${avatarPicker(emoji)}</div>
    <label class="btn ghost sm" style="width:fit-content;margin-top:12px">${I.camera}<span>or use your own photo</span><input type="file" id="pf-photo" accept="image/jpeg,image/png,image/webp" hidden></label></div>
    <div class="err" id="pf-err" hidden></div><button class="btn block" id="pf-save">Save</button>`;
  pickAvatar(sh.body, () => emoji, (v) => { emoji = v; });
  $('#pf-photo', sh.body).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const small = await shrink(f, 256); const r = await api('/api/me/avatar', { method: 'POST', raw: small, headers: { 'content-type': small.type } }); toast(r.ok ? 'Photo saved' : esc(r.message || 'Couldn’t save'), { kind: r.ok ? 'good' : 'bad', ms: 1800 }); };
  $('#pf-save', sh.body).onclick = async () => {
    const r = await api('/api/me', { method: 'PUT', body: { name: $('#pf-name', sh.body).value, city: $('#pf-city', sh.body).value, bio: $('#pf-bio', sh.body).value, emoji } });
    if (!r.ok) { const e = $('#pf-err', sh.body); e.hidden = false; e.textContent = r.message; return; }
    S.snap.me = { ...S.snap.me, ...r.state, hasProfile: true }; view = 'list'; drawMe();
  };
}
async function shrink(file, px) {
  const bmp = await createImageBitmap(file); const k = Math.min(1, px / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}
function list() {
  const m = me(); const q = m.queue; const recs = m.recordings || []; sh.setTitle(m.name ? `${m.name}${m.city ? ' · ' + m.city : ''}` : 'Me');
  const parts = [`<div class="profile-head">${avatarHtml(m)}<div><div class="pname">${esc(m.name || '')}</div><div class="muted">${m.city ? esc(m.city) : ''}</div></div></div>`];
  if (q?.position) parts.push(`<div class="card"><div class="row sp"><div><b>You’re in line · #${q.position} of ${q.total}</b><div class="muted">“${esc(q.title)}” · ${esc(etaLine(q.etaMs))}</div></div><button class="btn ghost sm" id="q-leave">Leave</button></div></div>`);
  parts.push(`<button class="btn block" id="new-rec">${I.mic}<span>New recording</span></button>`);
  parts.push(`<div class="sec"><h3>My recordings</h3><div class="list">${recs.length ? recs.map(recCard).join('') : '<div class="card empty-state">No recordings yet. Record up to a minute and you’re in line.</div>'}</div></div>`);
  const un = m.unread || 0;
  parts.push(`<div class="group"><button class="act" id="go-notif">${I.bell}<span class="grow">Notifications</span>${un ? `<span class="status approved">${un}</span>` : ''}</button><button class="act" id="go-how">${I.info}<span class="grow">How it works</span></button><button class="act" id="edit-prof">${I.user}<span class="grow">Edit profile</span></button></div>`);
  sh.body.innerHTML = parts.join('');
  $('#new-rec', sh.body).onclick = () => { sh.close(); openBooth(); };
  $('#edit-prof', sh.body).onclick = () => { view = 'profile'; drawMe(); };
  $('#go-notif', sh.body).onclick = () => { sh.close(); window.__settings?.(); };
  $('#go-how', sh.body).onclick = () => { sh.close(); window.__intro?.(); };
  $('#q-leave', sh.body)?.addEventListener('click', async () => { await api('/api/queue', { method: 'DELETE' }); toast('You left the line', { ms: 1500 }); });
  sh.body.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return; const id = b.dataset.id;
    if (b.dataset.act === 'queue') { const r = await api('/api/queue', { method: 'POST', body: { recordingId: id } }); toast(r.ok ? `In line · #${r.position}` : esc(r.message), { kind: r.ok ? 'good' : 'bad', ms: 2200 }); }
    if (b.dataset.act === 'del') await api('/api/recordings/' + id, { method: 'DELETE' });
  };
}
function recCard(r) {
  const idx = r.status === 'pending' ? Math.max(0, STAGES.findIndex((x) => x[0] === r.stage)) : 4;
  const st = { pending: '<span class="status pending"><i class="spin"></i>In review</span>', approved: `<span class="status approved">${I.check}Approved</span>`, rejected: `<span class="status rejected">${I.close}Not approved</span>` }[r.status];
  const steps = r.status === 'pending' ? `<div class="steps">${STAGES.map((_, i) => `<i class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"></i>`).join('')}</div>` : '';
  const inLine = me()?.queue?.recordingId === r.id;
  const body = r.status === 'approved' ? `<div class="row">${inLine ? '<span class="status approved">In line</span>' : `<button class="btn sm" data-act="queue" data-id="${r.id}">Join the line</button>`}<button class="btn ghost sm" data-act="del" data-id="${r.id}">Delete</button></div>`
    : r.status === 'rejected' ? `<div class="err">${esc(r.reason || 'The recording didn’t pass review')}</div><button class="btn ghost sm" data-act="del" data-id="${r.id}">Delete</button>` : '';
  return `<div class="item"><div class="row sp">${st}<span class="small mono">${Math.round(r.durationMs / 1000)}s</span></div><h4>“${esc(r.title)}”</h4>${steps}${body}</div>`;
}
