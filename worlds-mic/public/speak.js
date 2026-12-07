// The speaker side: a full-screen "booth" (record -> review -> in line -> your place), and a small "me" sheet (profile + recordings)
import { S, $, $$, on, api, esc, clock, serverNow, toast, sheet, clockAt, AVATARS, AVATAR_NAMES, avatarHtml } from './core.js';
import { I } from './icons.js';
import { haptic } from './fx.js';

const IDEAS = ['ברכה לעולם', 'סיפור קצר מהשבוע', 'עצה שהייתי רוצה לקבל', 'שאלה לכל העולם', 'תודה למישהו', 'בדיחה', 'משהו שלמדתי', 'שיר או זמזום'];
const STAGES = [['upload', 'הועלתה'], ['transcribing', 'תמלול'], ['checking', 'בדיקת תוכן'], ['matching', 'התאמה']];
const flow = { kind: 'personal', title: '', blob: null, mime: '', durMs: 0, url: '', recId: null, hint: '' };
let booth = null; let rec = null;    // rec = { mr, stream, ctx, an, timer, t0 }
const me = () => S.snap?.me;
const art = (e) => (AVATARS.includes(e) ? e : AVATARS[6]);
const etaLine = (ms) => { if (!ms) return ''; const d = ms - serverNow(); if (d <= 1500) return 'עכשיו'; if (d < 75000) return 'בעוד פחות מדקה'; return `בעוד כ־${Math.round(d / 60000)} דקות · בערך ב־${clockAt(ms).slice(0, 5)}`; };
const avatarPicker = (cur) => `<div class="emojis" id="pf-em" role="radiogroup" aria-label="בחירת דמות">${AVATARS.map((a) => `<button type="button" data-e="${a}" role="radio" aria-checked="${a === cur}" class="${a === cur ? 'on' : ''}" aria-label="${AVATAR_NAMES[a]}"><img alt="" src="/avatars/${a}.webp"></button>`).join('')}</div>`;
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
  const el = document.createElement('div'); el.className = 'booth'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'הקלטה');
  el.innerHTML = `<i class="bloom"></i><button class="booth-x" aria-label="סגירה">${I.close}</button><div class="booth-in" id="bin"></div>`;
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
    box.innerHTML = `<div class="booth-kicker">${isDaily ? 'שאלת היום' : 'הקלטה חדשה'}</div>
      <h2 class="booth-h ${isDaily ? 'q' : ''}" id="bh">${isDaily ? esc(q.text) : 'מה תרצו להגיד<br><span>לעולם?</span>'}</h2>
      ${isDaily ? '' : `<div class="ideas" id="ideas" role="group" aria-label="רעיונות לנושא">${IDEAS.map((t) => `<button type="button" class="chip ${flow.title === t ? 'on' : ''}" data-i="${esc(t)}" aria-pressed="${flow.title === t}">${esc(t)}</button>`).join('')}</div>`}
      <div class="rec-zone">
        <canvas class="wave" id="rcv" aria-hidden="true"></canvas>
        <div class="rec-time" aria-live="off"><b id="rt">0:00</b><span>/ ${clock(max)}</span></div>
        <button class="rec-btn" id="rbtn" aria-label="התחלת הקלטה"><i class="core"></i></button>
        <p class="rec-hint" id="rhint">הקישו, דברו עד דקה, והקישו שוב לסיום.<br>אין צורך בהרשמה.</p>
        <div class="err" id="re" hidden role="alert"></div>
        <label class="link-btn">${I.upload}<span>או העלו קובץ שמע</span><input id="file" type="file" accept="audio/*" hidden></label>
      </div>`;
    const err = (m) => { const e = $('#re', box); e.hidden = false; e.textContent = m; };
    $('#ideas', box)?.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; haptic(6); flow.title = flow.title === b.dataset.i ? '' : b.dataset.i; $$('#ideas .chip', box).forEach((x) => { const on_ = x.dataset.i === flow.title; x.classList.toggle('on', on_); x.setAttribute('aria-pressed', on_); }); $('#bh', box).innerHTML = flow.title ? `${esc(flow.title)}` : 'מה תרצו להגיד<br><span>לעולם?</span>'; });
    const file = $('#file', box);
    file.onchange = () => { const f = file.files[0]; if (!f) return; const url = URL.createObjectURL(f); const a = new Audio(url);
      a.onloadedmetadata = () => { const ms = Math.round(a.duration * 1000); if (!(ms > 0)) return err('לא הצלחנו לקרוא את הקובץ.'); if (ms > max + 500) return err(`הקובץ ארוך מדי. עד ${Math.round(max / 1000)} שניות.`); Object.assign(flow, { blob: f, mime: f.type || 'audio/mpeg', durMs: Math.min(ms, max), url }); go('review'); };
      a.onerror = () => err('הקובץ לא נראה כמו הקלטה.'); };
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
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return err('הדפדפן הזה לא מקליט ישירות. השתמשו ב״העלו קובץ שמע״ (בטלפון זה פותח את מקליט הקול).');
      let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
      catch (e) { return err(e.name === 'NotAllowedError' ? 'המיקרופון חסום. אשרו גישה בהגדרות הדפדפן, או העלו קובץ שמע.' : location.protocol === 'http:' && location.hostname !== 'localhost' ? 'הקלטה בטלפון עובדת רק בכתובת מאובטחת (https).' : 'לא מצאנו מיקרופון במכשיר.'); }
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {}); const chunks = []; mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const ctx = new (window.AudioContext || window.webkitAudioContext)(); const an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(stream).connect(an);
      const t0 = performance.now();
      mr.onstop = () => { const ms = Math.round(performance.now() - t0); const type = (mr.mimeType || mime || 'audio/webm').split(';')[0]; const blob = new Blob(chunks, { type }); stopRecorder(true); el.classList.remove('recording');
        if (ms < 1500) { btn.classList.remove('on'); btn.setAttribute('aria-label', 'התחלת הקלטה'); $('#rhint', box).textContent = 'ההקלטה קצרה מדי. נסו שוב.'; return; }
        Object.assign(flow, { blob, mime: type, durMs: Math.min(ms, max), url: URL.createObjectURL(blob) }); haptic(20); go('review'); };
      mr.start(250); btn.classList.add('on'); btn.setAttribute('aria-label', 'עצירה ושמירה'); el.classList.add('recording'); haptic(15);
      rec = { mr, stream, ctx, an, t0, timer: setInterval(() => { const el_ = performance.now() - t0; $('#rt', box).textContent = clock(el_); if (el_ >= max - 100 && mr.state === 'recording') mr.stop(); }, 200) };
      $('#rhint', box).textContent = 'מקליטים… הקישו שוב כשתסיימו.'; $('#re', box).hidden = true;
    };
    btn.onclick = toggle;
  }

  // ---------- 2. review + name ----------
  function renderReview() {
    cancelAnimationFrame(raf); const m = me() || {}; const need = !m.hasProfile; let emoji = art(m.emoji);
    box.innerHTML = `<div class="booth-kicker">עוד רגע בתור</div><h2 class="booth-h">שמעו איך<br><span>זה נשמע</span></h2>
      <div class="player"><button class="pp" id="pp" aria-label="ניגון">${I.play}</button><canvas id="pw" aria-label="גל הקול"></canvas><time id="pt">${clock(flow.durMs)}</time></div>
      ${flow.kind === 'daily' ? `<div class="as">עונים על שאלת היום<br><b>${esc(S.snap.question.text)}</b></div>` : `<div class="group"><label class="field"><span>על מה זה? (לא חובה)</span><input type="text" id="title" maxlength="80" value="${esc(flow.title)}" placeholder="למשל: ברכה לעולם"></label></div>`}
      ${need ? `<div class="group"><label class="field"><span>איך נקרא לכם?</span><input type="text" id="pf-name" maxlength="30" autocomplete="off" placeholder="שם או כינוי"></label><label class="field"><span>עיר (לא חובה)</span><input type="text" id="pf-city" maxlength="40" placeholder="טוקיו"></label>${avatarPicker(emoji)}</div>`
        : `<div class="as">יעלו בשם <b>${esc(m.name)}</b>${m.city ? ` · ${esc(m.city)}` : ''}</div>`}
      <div class="err" id="re" hidden role="alert"></div>
      <div class="booth-foot"><button class="btn-speak" id="send"><span class="tx"><b>הכניסו אותי לתור</b><small>בדיקה קצרה ואז אתם בתור</small></span></button><button class="btn plain" id="again">${I.redo}<span>הקלטה מחדש</span></button></div>`;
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
      if (need && name.length < 2) { err('איך נקרא לכם? כתבו שם או כינוי.'); $('#pf-name', box).focus(); return; }
      b.disabled = true; $('b', b).textContent = 'שולחים…';
      if (need) { const r = await api('/api/me', { method: 'PUT', body: { name, city: $('#pf-city', box).value, bio: '', emoji } }); if (!r.ok) { b.disabled = false; $('b', b).textContent = 'הכניסו אותי לתור'; return err(r.message || 'לא הצלחנו לשמור את השם'); } S.snap.me = { ...S.snap.me, ...r.state, hasProfile: true }; }
      let title = ($('#title', box)?.value || flow.title || '').trim(); if (flow.kind === 'daily') title = S.snap.question.text.slice(0, 85); if (title.length < 3) title = `הקול של ${name}`;
      const qs = new URLSearchParams({ title, kind: flow.kind, durationMs: flow.durMs, hint: flow.hint || '' }); if (flow.kind === 'daily') qs.set('questionId', S.snap.question.id);
      const r = await api('/api/recordings?' + qs, { method: 'POST', raw: flow.blob, headers: { 'content-type': flow.mime } });
      if (!r.ok) { b.disabled = false; $('b', b).textContent = 'הכניסו אותי לתור'; return err(r.message || 'השליחה נכשלה. נסו שוב.'); }
      flow.recId = r.id; flow.blob = null; haptic([20, 40, 20]); go('status');
    };
  }

  // ---------- 3. status: checking -> in line -> your place ----------
  function renderStatus(fromState = false) {
    cancelAnimationFrame(raf); const m = me() || {}; const q = m.queue; const recs = m.recordings || [];
    const mineRec = (flow.recId && recs.find((r) => r.id === flow.recId)) || recs.find((r) => r.status === 'pending') || null;
    let html, s2;
    if (mineRec?.status === 'rejected') { s2 = 'rej' + mineRec.id; html = `<div class="booth-kicker">לא עברה בדיקה</div><h2 class="booth-h">ההקלטה<br><span>לא אושרה</span></h2><div class="err">${esc(mineRec.reason || 'ההקלטה לא עברה בדיקת תוכן.')}</div><p class="rec-hint">אפשר להקליט מחדש. אנחנו שומרים על מקום נעים לכולם.</p><div class="booth-foot"><button class="btn-speak" id="again"><span class="tx"><b>הקלטה חדשה</b></span></button></div>`; }
    else if (mineRec?.status === 'pending') {
      const idx = Math.max(0, STAGES.findIndex((x) => x[0] === mineRec.stage)); s2 = 'pend' + idx;
      html = `<div class="booth-kicker">נשלח</div><h2 class="booth-h">בודקים את<br><span>ההקלטה…</span></h2><div class="stages" role="status">${STAGES.map(([, l], i) => `<span class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"><i>${i < idx ? I.check : ''}</i>${l}</span>`).join('')}</div><p class="rec-hint">בדרך כלל זה לוקח כמה שניות. אפשר להישאר או לסגור: שומרים לכם מקום.</p>`;
    } else if (q?.position) {
      s2 = 'q' + q.position + (q.etaMs ? Math.floor(q.etaMs / 20000) : '');
      html = `<div class="booth-kicker">${q.position === 1 ? 'אתם הבאים' : 'אתם בתור'}</div><div class="ticket"><div class="lbl">המקום שלכם בתור</div><div class="no" aria-label="מקום ${q.position}">${q.position}</div><div class="eta">${esc(etaLine(q.etaMs))}</div><div class="perf"></div><div class="lbl">מתוך ${q.total} · ״${esc(q.title)}״</div></div>
        <p class="rec-hint">כשמגיע התור, ההקלטה שלכם עולה לכל העולם. אפשר לסגור ולחזור, נעדכן אתכם.</p>
        <div class="booth-foot"><button class="btn-speak" id="close2"><span class="tx"><b>הקשיבו בינתיים</b></span></button>
        <div class="row c"><button class="btn plain sm" id="notify">${I.bell}<span>הודיעו לי</span></button><button class="btn plain sm" id="share">${I.share}<span>הזמינו חברים</span></button></div>
        <div class="row c"><button class="btn plain sm" id="more">${I.plus}<span>הקלטה נוספת</span></button><button class="btn plain sm" id="leave">${I.out}<span>יציאה מהתור</span></button></div></div>`;
    } else if (flow.recId) { s2 = 'done'; html = `<div class="booth-kicker">שודר</div><div class="big-mark">${I.mark}</div><h2 class="booth-h">הקול שלכם<br><span>כבר שודר</span></h2><p class="rec-hint">רוצים עוד סבב? הקלטה חדשה נכנסת לסוף התור.</p><div class="booth-foot"><button class="btn-speak" id="again"><span class="tx"><b>הקלטה חדשה</b></span></button></div>`; }
    else { go('rec'); return; }
    if (fromState && s2 === sig) return; sig = s2; box.innerHTML = html;
    const again = $('#again', box); if (again) again.onclick = () => { flow.recId = null; flow.title = ''; go('rec'); };
    $('#close2', box)?.addEventListener('click', () => { close(); window.__listen?.(true); });
    $('#more', box)?.addEventListener('click', () => { flow.recId = null; flow.title = ''; go('rec'); });
    $('#leave', box)?.addEventListener('click', async () => { await api('/api/queue', { method: 'DELETE' }); toast('יצאתם מהתור<span class="sub">ההקלטה שמורה אצלכם</span>', { ms: 2200 }); });
    $('#notify', box)?.addEventListener('click', () => window.__settings?.());
    $('#share', box)?.addEventListener('click', async () => { const data = { title: 'המיקרופון של העולם', text: 'מיקרופון אחד, כל העולם מקשיב. יש לי תור על המיקרופון, בואו להקשיב!', url: location.origin }; try { if (navigator.share) { await navigator.share(data); return; } } catch (e) { if (e.name === 'AbortError') return; } try { await navigator.clipboard.writeText(location.origin); toast('הקישור הועתק', { kind: 'good', ms: 1800 }); } catch { toast(esc(location.origin)); } });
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
  sh = sheet('אני', { onClose: () => { sh = null; } }); drawMe();
}
on('state', () => { if (sh && view === 'list') drawMe(); });
function drawMe() { if (view === 'profile') return profile(); list(); }

function profile() {
  const m = me() || {}; let emoji = art(m.emoji); sh.setTitle(m.hasProfile ? 'הפרופיל שלי' : 'איך נקרא לכם בשידור?');
  sh.body.innerHTML = `<div class="group"><label class="field"><span>שם</span><input type="text" id="pf-name" maxlength="30" value="${esc(m.name || '')}" autocomplete="off"></label>
    <label class="field"><span>עיר או מדינה</span><input type="text" id="pf-city" maxlength="40" value="${esc(m.city || '')}" placeholder="למשל: טוקיו"></label>
    <label class="field"><span>כמה מילים עליכם</span><textarea id="pf-bio" maxlength="160" rows="2">${esc(m.bio || '')}</textarea></label></div>
    <div class="sec"><h3>דמות</h3><div class="group">${avatarPicker(emoji)}</div>
    <label class="btn ghost sm" style="width:fit-content;margin-top:12px">${I.camera}<span>או תמונה שלכם</span><input type="file" id="pf-photo" accept="image/jpeg,image/png,image/webp" hidden></label></div>
    <div class="err" id="pf-err" hidden></div><button class="btn block" id="pf-save">שמירה</button>`;
  pickAvatar(sh.body, () => emoji, (v) => { emoji = v; });
  $('#pf-photo', sh.body).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const small = await shrink(f, 256); const r = await api('/api/me/avatar', { method: 'POST', raw: small, headers: { 'content-type': small.type } }); toast(r.ok ? 'התמונה נשמרה' : esc(r.message || 'לא נשמר'), { kind: r.ok ? 'good' : 'bad', ms: 1800 }); };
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
  const m = me(); const q = m.queue; const recs = m.recordings || []; sh.setTitle(m.name ? `${m.name}${m.city ? ' · ' + m.city : ''}` : 'אני');
  const parts = [`<div class="profile-head">${avatarHtml(m)}<div><div class="pname">${esc(m.name || '')}</div><div class="muted">${m.city ? esc(m.city) : ''}</div></div></div>`];
  if (q?.position) parts.push(`<div class="card"><div class="row sp"><div><b>אתם בתור · מקום ${q.position} מתוך ${q.total}</b><div class="muted">״${esc(q.title)}״ · ${esc(etaLine(q.etaMs))}</div></div><button class="btn ghost sm" id="q-leave">יציאה</button></div></div>`);
  parts.push(`<button class="btn block" id="new-rec">${I.mic}<span>הקלטה חדשה</span></button>`);
  parts.push(`<div class="sec"><h3>ההקלטות שלי</h3><div class="list">${recs.length ? recs.map(recCard).join('') : '<div class="card empty-state">עוד אין הקלטות. הקליטו עד דקה ותהיו בתור.</div>'}</div></div>`);
  parts.push(`<button class="btn plain block" id="edit-prof">עריכת פרופיל</button>`);
  sh.body.innerHTML = parts.join('');
  $('#new-rec', sh.body).onclick = () => { sh.close(); openBooth(); };
  $('#edit-prof', sh.body).onclick = () => { view = 'profile'; drawMe(); };
  $('#q-leave', sh.body)?.addEventListener('click', async () => { await api('/api/queue', { method: 'DELETE' }); toast('יצאתם מהתור', { ms: 1500 }); });
  sh.body.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return; const id = b.dataset.id;
    if (b.dataset.act === 'queue') { const r = await api('/api/queue', { method: 'POST', body: { recordingId: id } }); toast(r.ok ? `בתור · מקום ${r.position}` : esc(r.message), { kind: r.ok ? 'good' : 'bad', ms: 2200 }); }
    if (b.dataset.act === 'del') await api('/api/recordings/' + id, { method: 'DELETE' });
  };
}
function recCard(r) {
  const idx = r.status === 'pending' ? Math.max(0, STAGES.findIndex((x) => x[0] === r.stage)) : 4;
  const st = { pending: '<span class="status pending"><i class="spin"></i>בבדיקה</span>', approved: `<span class="status approved">${I.check}אושרה</span>`, rejected: `<span class="status rejected">${I.close}לא אושרה</span>` }[r.status];
  const steps = r.status === 'pending' ? `<div class="steps">${STAGES.map((_, i) => `<i class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"></i>`).join('')}</div>` : '';
  const inLine = me()?.queue?.recordingId === r.id;
  const body = r.status === 'approved' ? `<div class="row">${inLine ? '<span class="status approved">בתור</span>' : `<button class="btn sm" data-act="queue" data-id="${r.id}">הכניסו לתור</button>`}<button class="btn ghost sm" data-act="del" data-id="${r.id}">מחיקה</button></div>`
    : r.status === 'rejected' ? `<div class="err">${esc(r.reason || 'ההקלטה לא עברה בדיקה')}</div><button class="btn ghost sm" data-act="del" data-id="${r.id}">מחיקה</button>` : '';
  return `<div class="item"><div class="row sp">${st}<span class="small mono">${Math.round(r.durationMs / 1000)}s</span></div><h4>״${esc(r.title)}״</h4>${steps}${body}</div>`;
}
