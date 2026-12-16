// The speaker side: a full-screen "booth" (record -> review -> in line -> your place), and a small "me" sheet (profile + recordings)
import { S, $, $$, on, api, esc, clock, serverNow, toast, sheet, hm, AVATARS, AVATAR_NAMES, avatarHtml, url } from './core.js';
import { I } from './icons.js';
import { haptic } from './fx.js';

const STAGES = [['upload', 'הועלה'], ['transcribing', 'תמלול'], ['checking', 'בדיקת תוכן'], ['matching', 'התאמה']];
const flow = { kind: 'personal', title: '', blob: null, mime: '', durMs: 0, url: '', recId: null, hint: '', topics: [], pendingJoin: false };
let booth = null; let rec = null;    // rec = { mr, stream, ctx, an, timer, t0 }
const me = () => S.snap?.me;
const art = (e) => (AVATARS.includes(e) ? e : AVATARS[6]);
const qPct = (q) => Math.max(8, Math.round((1 - (q.position - 1) / Math.max(q.total, q.position)) * 100));
const etaLine = (ms) => { if (!ms) return ''; const d = ms - serverNow(); if (d <= 1500) return 'עוד רגע'; if (d < 75000) return 'בעוד פחות מדקה'; return `בעוד כ-${Math.round(d / 60000)} דקות · בסביבות ${hm(ms)}`; };
const avatarPicker = () => '';   // no character art any more: a photo or the first letter of the name
const pickAvatar = () => {};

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
  if (view !== 'status') Object.assign(flow, { kind: daily ? 'daily' : 'personal', title: '', blob: null, recId: null, hint: '', topics: [], pendingJoin: false });
  const el = document.createElement('div'); el.className = 'booth'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'הקלטה');
  el.innerHTML = `<i class="bloom"></i><button class="booth-x" aria-label="סגירה">${I.close}</button><div class="booth-in" id="bin"></div>`;
  document.body.append(el); requestAnimationFrame(() => el.classList.add('show'));
  let raf = 0; let step = ''; let sig = ''; let audio = null; let etaT = 0;
  const key = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { cancelAnimationFrame(raf); clearInterval(etaT); stopRecorder(true); audio?.pause(); if (flow.url && !flow.recId) { try { URL.revokeObjectURL(flow.url); } catch { /* gone */ } } el.classList.remove('show'); document.removeEventListener('keydown', key); setTimeout(() => el.remove(), 450); booth = null; };
  booth = { el, close, refresh: () => { if (step === 'status') renderStatus(true); } };
  document.addEventListener('keydown', key); $('.booth-x', el).onclick = close;
  const box = $('#bin', el);
  const go = (s) => { clearInterval(etaT); step = s; sig = ''; el.classList.remove('recording'); el.scrollTo?.(0, 0); ({ rec: renderRec, review: renderReview, status: renderStatus })[s](); };

  // ---------- 1. record ----------
  function renderRec() {
    cancelAnimationFrame(raf); const max = S.snap.config.maxRecordingMs; const q = S.snap.question; const isDaily = flow.kind === 'daily';
    box.innerHTML = `<h2 class="booth-h ${isDaily ? 'q' : 'one'}" id="bh">${isDaily ? esc(q.text) : 'על מה אתם רוצים לדבר?'}</h2>
      ${isDaily ? '' : `<label class="topic"><input type="text" id="topic" maxlength="80" value="${esc(flow.title)}" placeholder="כתבו כאן את הנושא" autocomplete="off" aria-label="הנושא"></label>
      <div class="tp-wrap"><span class="tp-l">תחומי עניין <i>(לא חובה, עד 3)</i></span><div class="tp-row" id="tpr" role="group" aria-label="תחומי עניין">${(S.snap.topics || []).map((t) => `<button type="button" class="chip sm ${flow.topics.includes(t) ? 'on' : ''}" data-t="${esc(t)}" aria-pressed="${flow.topics.includes(t)}">${esc(t)}</button>`).join('')}</div></div>`}
      <div class="lets"><h3>בואו נדבר</h3><p class="rec-hint two" id="rhint"><span>לחצו על הכפתור מטה כדי להתחיל את ההקלטה.</span><span>ההקלטה תסתיים לבד בתום הדקה, או שתוכלו לסיים אותה קודם.</span></p></div>
      <div class="rec-zone">
        <canvas class="wave" id="rcv" aria-hidden="true"></canvas>
        <div class="rec-time" aria-live="off"><b id="rt">0:00</b><span>/ ${clock(max)}</span></div>
        <button class="rec-btn" id="rbtn" aria-label="התחלת הקלטה"><i class="core"></i></button>
        <button class="btn-speak fin" id="rfin" type="button" hidden><span class="tx"><b>סיום</b></span></button>
        <div class="err" id="re" hidden role="alert"></div>
        <label class="link-btn">${I.upload}<span>העלאת קובץ שמע</span><input id="file" type="file" accept="audio/*" hidden></label>
      </div>`;
    const err = (m) => { const e = $('#re', box); e.hidden = false; e.textContent = m; };
    const setHint = (t) => { const h = $('#rhint', box); h.classList.remove('two'); h.textContent = t; };
    $('#topic', box)?.addEventListener('input', (e) => { flow.title = e.target.value; });
    $('#tpr', box)?.addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; const t = b.dataset.t; haptic(6);
      if (flow.topics.includes(t)) flow.topics = flow.topics.filter((x) => x !== t); else if (flow.topics.length < 3) flow.topics = [...flow.topics, t]; else return toast('אפשר לבחור עד שלושה תחומים', { ms: 1600 });
      b.classList.toggle('on', flow.topics.includes(t)); b.setAttribute('aria-pressed', flow.topics.includes(t)); });
    const file = $('#file', box);
    file.onchange = () => { const f = file.files[0]; if (!f) return; const url = URL.createObjectURL(f); const a = new Audio(url);
      a.onloadedmetadata = () => { const ms = Math.round(a.duration * 1000); if (!(ms > 0)) return err('לא הצלחנו לקרוא את הקובץ.'); if (ms > max + 500) return err(`הקובץ ארוך מדי. עד ${Math.round(max / 1000)} שניות.`); Object.assign(flow, { blob: f, mime: f.type || 'audio/mpeg', durMs: Math.min(ms, max), url }); go('review'); };
      a.onerror = () => err('הקובץ הזה לא נראה כמו הקלטה.'); };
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
      const inApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|MicroMessenger|Telegram|; wv\)|GSA\//i.test(navigator.userAgent);
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return err(window.isSecureContext === false ? 'הקלטה עובדת רק בכתובת מאובטחת (https).' : inApp ? 'נראה שהקישור נפתח בתוך אפליקציה, ושם אי אפשר להקליט. פתחו אותו ב-Safari או ב-Chrome, או העלו קובץ שמע.' : 'ההקלטה לא זמינה בדפדפן הזה. פתחו את הקישור ב-Safari או ב-Chrome, או העלו קובץ שמע.');
      const ask = (audio) => navigator.mediaDevices.getUserMedia({ audio });
      let stream; const denied = (e) => e?.name === 'NotAllowedError' || e?.name === 'SecurityError';
      try { btn.disabled = true; stream = await ask({ echoCancellation: true, noiseSuppression: true, channelCount: 1 }); }
      catch (e0) {
        // some phones refuse the tuned request: try the plain one before giving up (a refusal by the person is final)
        if (!denied(e0)) { try { stream = await ask(true); } catch (e1) { e0 = e1; } }
        if (!stream) {
          btn.disabled = false; const n = e0?.name; let hasMic = null;
          try { const d = await navigator.mediaDevices.enumerateDevices(); hasMic = d.some((x) => x.kind === 'audioinput'); } catch { /* unknown */ }
          return err(denied(e0) ? 'המיקרופון חסום לאתר הזה. אפשרו אותו בהגדרות הדפדפן (בטלפון: הגדרות, האתר, מיקרופון), ואז נסו שוב. אפשר גם להעלות קובץ שמע.'
            : inApp ? 'נראה שהקישור נפתח בתוך אפליקציה, ושם אי אפשר להקליט. פתחו אותו ב-Safari או ב-Chrome, או העלו קובץ שמע.'
            : n === 'NotFoundError' || n === 'OverconstrainedError' ? (hasMic === false ? 'לא נמצא מיקרופון במכשיר הזה. בטלפון זה בדרך כלל עובד. במחשב אפשר לחבר אוזניות עם מיקרופון, או להעלות קובץ שמע.' : 'לא הצלחנו להתחבר למיקרופון. סגרו אפליקציות אחרות שמשתמשות בו ונסו שוב, או העלו קובץ שמע.')
            : n === 'NotReadableError' || n === 'AbortError' ? 'המיקרופון תפוס על ידי אפליקציה אחרת. סגרו אותה ונסו שוב.'
            : 'לא הצלחנו לפתוח את המיקרופון. נסו שוב, או העלו קובץ שמע.');
        }
      }
      btn.disabled = false;
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {}); const chunks = []; mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const ctx = new (window.AudioContext || window.webkitAudioContext)(); const an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(stream).connect(an);
      const t0 = performance.now();
      mr.onstop = () => { const ms = Math.round(performance.now() - t0); const type = (mr.mimeType || mime || 'audio/webm').split(';')[0]; const blob = new Blob(chunks, { type }); stopRecorder(true); el.classList.remove('recording'); const fin = $('#rfin', box); if (fin) fin.hidden = true;
        if (ms < 1500) { btn.classList.remove('on'); btn.setAttribute('aria-label', 'התחלת הקלטה'); setHint('זה היה קצר מדי. נסו שוב.'); return; }
        Object.assign(flow, { blob, mime: type, durMs: Math.min(ms, max), url: URL.createObjectURL(blob) }); haptic(20); go('review'); };
      mr.start(250); btn.classList.add('on'); btn.setAttribute('aria-label', 'עצירה ושמירה'); el.classList.add('recording'); $('#rfin', box).hidden = false; haptic(15);
      rec = { mr, stream, ctx, an, t0, timer: setInterval(() => { const el_ = performance.now() - t0; $('#rt', box).textContent = clock(el_); if (el_ >= max - 100 && mr.state === 'recording') mr.stop(); }, 200) };
      setHint('מקליטים… לחצו על סיום כשסיימתם.'); $('#re', box).hidden = true;
    };
    btn.onclick = toggle; $('#rfin', box).onclick = () => { if (rec) rec.mr.stop(); };
  }

  // ---------- 2. review + name ----------
  function renderReview() {
    cancelAnimationFrame(raf); const m = me() || {}; const need = !m.hasProfile; let emoji = art(m.emoji);
    box.innerHTML = `<h2 class="booth-h">שמעו איך<br><span>זה נשמע</span></h2>
      <div class="player"><button class="pp" id="pp" aria-label="ניגון">${I.play}</button><canvas id="pw" aria-label="גל קול"></canvas><time id="pt">${clock(flow.durMs)}</time></div>
      ${flow.kind === 'daily' ? `<div class="as">עונים על שאלת היום<br><b>${esc(S.snap.question.text)}</b></div>` : flow.title.trim() ? `<div class="as">הנושא<br><b>${esc(flow.title.trim())}</b></div>` : ''}
      ${need ? `<div class="group"><label class="field"><span>איך לקרוא לכם?</span><input type="text" id="pf-name" maxlength="30" autocomplete="off" placeholder="שם או כינוי"></label><label class="field"><span>עיר (לא חובה)</span><input type="text" id="pf-city" maxlength="40" placeholder="תל אביב"></label>${avatarPicker(emoji)}</div>`
        : `<div class="as">מעלים בתור <b>${esc(m.name)}</b>${m.city ? ` · ${esc(m.city)}` : ''}</div>`}
      <div class="err" id="re" hidden role="alert"></div>
      <div class="booth-foot"><div class="rv-actions"><button class="btn plain" id="again">${I.redo}<span>הקלטה חוזרת</span></button><button class="btn-speak" id="send"><span class="tx"><b>העלאה וסיום</b></span></button></div></div>`;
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
      if (need && name.length < 2) { err('איך לקרוא לכם? הוסיפו שם או כינוי.'); $('#pf-name', box).focus(); return; }
      b.disabled = true; $('b', b).textContent = 'שולחים…';
      if (need) { const r = await api('/api/me', { method: 'PUT', body: { name, city: $('#pf-city', box).value, bio: '', emoji } }); if (!r.ok) { b.disabled = false; $('b', b).textContent = 'העלאה וסיום'; return err(r.message || 'לא הצלחנו לשמור את השם'); } S.snap.me = { ...S.snap.me, ...r.state, hasProfile: true }; }
      let title = ($('#title', box)?.value || flow.title || '').trim(); if (flow.kind === 'daily') title = S.snap.question.text.slice(0, 85); if (title.length < 3) title = `הקול של ${name}`;
      const qs = new URLSearchParams({ title, kind: flow.kind, durationMs: flow.durMs, hint: flow.hint || '', join: 'manual' }); if (flow.kind !== 'daily' && flow.topics.length) qs.set('topics', flow.topics.join(',')); if (flow.kind === 'daily') qs.set('questionId', S.snap.question.id);
      const r = await api('/api/recordings?' + qs, { method: 'POST', raw: flow.blob, headers: { 'content-type': flow.mime } });
      if (!r.ok) { b.disabled = false; $('b', b).textContent = 'העלאה וסיום'; return err(r.message || 'השליחה נכשלה. נסו שוב.'); }
      flow.recId = r.id; flow.blob = null; flow.fresh = true; flow.pendingJoin = true; haptic([20, 40, 20]); go('status');
    };
  }

  // ---------- 3. status: checking -> in line -> your place ----------
  function renderStatus(fromState = false) {
    cancelAnimationFrame(raf); const m = me() || {}; const q = m.queue; const recs = m.recordings || [];
    const mineRec = (flow.recId && recs.find((r) => r.id === flow.recId)) || recs.find((r) => r.status === 'pending') || null;
    let html, s2;
    if (mineRec?.status === 'rejected') { flow.fresh = false; s2 = 'rej' + mineRec.id; html = `<h2 class="booth-h">ההקלטה<br><span>לא אושרה</span></h2><div class="err">${esc(mineRec.reason || 'ההקלטה לא עברה את בדיקת התוכן.')}</div><p class="rec-hint">אפשר להקליט שוב. אנחנו שומרים על מקום נעים לכולם.</p><div class="booth-foot"><button class="btn-speak" id="again"><span class="tx"><b>הקלטה חדשה</b></span></button></div>`; }
    else if (mineRec?.status === 'pending') {
      flow.fresh = true;
      const ci = Math.max(0, STAGES.findIndex((x) => x[0] === mineRec.stage)); s2 = 'pend' + ci;
      html = `<div class="checking" role="status"><i class="spin big"></i><h2 class="booth-h">רק רגע,<br><span>אנחנו בודקים שאין בהקלטה תוכן פוגעני</span></h2>
        <ol class="agent-steps" aria-label="שלבי הבדיקה">${STAGES.map(([, l], i) => `<li class="${i < ci ? 'done' : i === ci ? 'cur' : ''}"><i></i>${l}</li>`).join('')}</ol></div>`;
    } else if (mineRec?.status === 'approved' && flow.pendingJoin && !q?.position) {
      s2 = 'appr'; flow.fresh = false;
      html = `<div class="big-mark ok">${I.check}</div><h2 class="booth-h">ההקלטה<br><span>אושרה</span></h2><p class="rec-hint">הצטרפו לתור כדי לעלות לשידור. נראה לכם איפה אתם ומתי תעלו.</p><div class="err" id="re" hidden role="alert"></div>
        <div class="booth-foot"><button class="btn-speak" id="join"><span class="tx"><b>הצטרפות לתור</b></span></button><button class="btn plain" id="again2">${I.redo}<span>הקלטה חדשה במקום</span></button></div>`;
    } else if (q?.position && flow.fresh) { flow.fresh = false; close(); return; }
    else if (q?.position) {
      s2 = 'q' + q.position + (q.etaMs ? Math.floor(q.etaMs / 20000) : '');
      html = `<div class="booth-kicker">${q.position === 1 ? 'אתם הבאים' : 'אתם בתור'}</div><div class="ticket"><div class="lbl">המקום שלכם בתור</div><div class="no" aria-label="מקום ${q.position}">${q.position}</div><div class="eta" id="eta">${esc(etaLine(q.etaMs))}</div>
        <div class="qmeter" role="progressbar" aria-label="ההתקדמות שלכם בתור" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${qPct(q)}"><i style="width:${qPct(q)}%"></i></div><div class="qm-l"><span>הצטרפתם</span><span>${q.position === 1 ? 'אתם הבאים' : `עוד ${q.position - 1} לפניכם`}</span><span>על המיקרופון</span></div><div class="perf"></div><div class="lbl">מתוך ${q.total} · “${esc(q.title)}”</div></div>
        <p class="rec-hint">כשיגיע התור, ההקלטה תעלה לשידור. אפשר לסגור ולחזור, נעדכן אתכם.</p>
        <div class="booth-foot"><button class="btn-speak" id="close2"><span class="tx"><b>להקשיב בינתיים</b></span></button>
        <div class="row c"><button class="btn plain sm" id="notify">${I.bell}<span>עדכנו אותי</span></button><button class="btn plain sm" id="share">${I.share}<span>הזמנת חברים</span></button></div>
        <div class="row c"><button class="btn plain sm" id="more">${I.plus}<span>הקלטה נוספת</span></button><button class="btn plain sm" id="leave">${I.out}<span>יציאה מהתור</span></button></div></div>`;
    } else if (flow.recId) { s2 = 'done'; html = `<div class="big-mark">${I.mark}</div><h2 class="booth-h">הקול שלכם<br><span>נשמע</span></h2><p class="rec-hint">רוצים סבב נוסף? הקלטה חדשה מצטרפת לסוף התור.</p><div class="booth-foot"><button class="btn-speak" id="again"><span class="tx"><b>הקלטה חדשה</b></span></button></div>`; }
    else { go('rec'); return; }
    if (fromState && s2 === sig) return; sig = s2; box.innerHTML = html;
    if (q?.position && $('#eta', box)) etaT = setInterval(() => { const e = $('#eta', box); if (e) e.textContent = etaLine(q.etaMs); }, 1000);
    const again = $('#again', box); if (again) again.onclick = () => { flow.recId = null; flow.title = ''; go('rec'); };
    $('#join', box)?.addEventListener('click', async (e) => { const b = e.currentTarget; b.disabled = true; haptic(12); const r = await api('/api/queue', { method: 'POST', body: { recordingId: flow.recId } });
      if (!r.ok) { b.disabled = false; const er = $('#re', box); er.hidden = false; er.textContent = r.message || 'לא הצלחנו להכניס אתכם לתור. נסו שוב.'; return; } flow.pendingJoin = false; S.snap.me = { ...S.snap.me, queue: { position: r.position, total: r.total, etaMs: r.etaMs, recordingId: flow.recId, title: r.title } }; renderStatus(); });
    $('#again2', box)?.addEventListener('click', () => { flow.pendingJoin = false; flow.recId = null; flow.title = ''; flow.topics = []; go('rec'); });
    $('#close2', box)?.addEventListener('click', () => { close(); window.__listen?.(true); });
    $('#more', box)?.addEventListener('click', () => { flow.recId = null; flow.title = ''; go('rec'); });
    $('#leave', box)?.addEventListener('click', async () => { await api('/api/queue', { method: 'DELETE' }); toast('יצאתם מהתור<span class="sub">ההקלטה נשמרה</span>', { ms: 2200 }); });
    $('#notify', box)?.addEventListener('click', () => window.__settings?.());
    $('#share', box)?.addEventListener('click', async () => { const data = { title: 'קול', text: 'אני בתור לדבר ב"קול". בואו להקשיב!', url: location.origin }; try { if (navigator.share) { await navigator.share(data); return; } } catch (e) { if (e.name === 'AbortError') return; } try { await navigator.clipboard.writeText(location.origin); toast('הקישור הועתק', { kind: 'good', ms: 1800 }); } catch { toast(esc(location.origin)); } });
  }
  go(view === 'status' ? 'status' : 'rec');
}
on('state', () => { if (!booth) return; booth.refresh(); const n = S.snap.now; if (n.status === 'live' && n.speaker?.id === S.userId) setTimeout(closeBooth, 600); });
on('recording', () => booth?.refresh());
on('queue', () => booth?.refresh());

// ---------- the "me" sheet: profile + my recordings ----------
let sh = null; let view = 'list'; let authSkipped = false;
export function openMe() {
  if (sh) return;
  if (!authSkipped && !me()?.hasProfile && !me()?.account) return window.__auth?.({ mode: 'signup', onSkip: () => { authSkipped = true; openMe(); }, onDone: () => setTimeout(openMe, 300) });
  view = me()?.hasProfile ? 'list' : 'profile';
  sh = sheet('אני', { onClose: () => { sh = null; } }); drawMe();
}
on('state', () => { if (sh && view === 'list') drawMe(); });
function drawMe() { if (view === 'profile') return profile(); list(); }

function profile() {
  const m = me() || {}; let emoji = art(m.emoji); sh.setTitle(m.hasProfile ? 'הפרופיל שלי' : 'איך לקרוא לכם בשידור?');
  sh.body.innerHTML = `<div class="group"><label class="field"><span>שם</span><input type="text" id="pf-name" maxlength="30" value="${esc(m.name || '')}" autocomplete="off"></label>
    <label class="field"><span>עיר או מדינה</span><input type="text" id="pf-city" maxlength="40" value="${esc(m.city || '')}" placeholder="למשל תל אביב"></label>
    <label class="field"><span>כמה מילים עליכם</span><textarea id="pf-bio" maxlength="160" rows="2">${esc(m.bio || '')}</textarea></label></div>
    <div class="sec"><h3>תמונה</h3>
    <label class="btn ghost sm" style="width:fit-content;margin-top:12px">${I.camera}<span>או תמונה משלכם</span><input type="file" id="pf-photo" accept="image/jpeg,image/png,image/webp" hidden></label></div>
    <div class="err" id="pf-err" hidden></div><button class="btn block" id="pf-save">שמירה</button>`;
  pickAvatar(sh.body, () => emoji, (v) => { emoji = v; });
  $('#pf-photo', sh.body).onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const small = await shrink(f, 256); const r = await api('/api/me/avatar', { method: 'POST', raw: small, headers: { 'content-type': small.type } }); toast(r.ok ? 'התמונה נשמרה' : esc(r.message || 'לא הצלחנו לשמור'), { kind: r.ok ? 'good' : 'bad', ms: 1800 }); };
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
  if (q?.position) parts.push(`<div class="card"><div class="row sp"><div><b>אתם בתור · מקום ${q.position} מתוך ${q.total}</b><div class="muted">“${esc(q.title)}” · ${esc(etaLine(q.etaMs))}</div></div><button class="btn ghost sm" id="q-leave">יציאה</button></div></div>`);
  parts.push(`<button class="btn block" id="new-rec">${I.mic}<span>הקלטה חדשה</span></button>`);
  parts.push(`<div class="sec"><h3>ההקלטות שלי</h3><div class="list">${recs.length ? recs.map(recCard).join('') : '<div class="card empty-state">אין הקלטות עדיין. הקליטו עד דקה ואתם בתור.</div>'}</div></div>`);
  const un = m.unread || 0;
  parts.push(`<div class="group"><button class="act" id="go-saved">${I.heart}<span class="grow">ששמרתי</span></button><button class="act" id="go-notif">${I.bell}<span class="grow">תחומי עניין</span></button><button class="act" id="go-hist">${I.list}<span class="grow">התראות קודמות${un ? ` · ${un} חדשות` : ''}</span></button><button class="act" id="go-how">${I.chev}<span class="grow">איך זה עובד</span></button>${m.account ? `<div class="act static">${I.check}<span class="grow">מחוברים · <bdi dir="ltr">${esc(m.account.email || 'Google')}</bdi></span></div>` : `<button class="act" id="go-auth">${I.user}<span class="grow">הרשמה או התחברות</span></button>`}<button class="act" id="edit-prof">${I.user}<span class="grow">עריכת פרופיל</span></button>${m.account ? `<button class="act" id="go-out">${I.out}<span class="grow">התנתקות</span></button>` : ''}</div>`);
  parts.push(`<div class="group" style="margin-top:18px"><button class="act" id="go-blk">${I.block}<span class="grow">משתמשים חסומים</span>${(m.blocked || []).length ? `<span class="status approved">${m.blocked.length}</span>` : ''}</button><a class="act" href="${url('/terms')}" target="_blank" rel="noopener">${I.chev}<span class="grow">תנאי שימוש</span></a><a class="act" href="${url('/privacy')}" target="_blank" rel="noopener">${I.chev}<span class="grow">מדיניות פרטיות</span></a><a class="act" href="${url('/support')}" target="_blank" rel="noopener">${I.chev}<span class="grow">תמיכה</span></a><button class="act danger" id="go-del">${I.trash}<span class="grow">מחיקת חשבון</span></button></div>`);
  sh.body.innerHTML = parts.join('');
  $('#new-rec', sh.body).onclick = () => { sh.close(); window.__speak?.(); };
  $('#edit-prof', sh.body).onclick = () => { view = 'profile'; drawMe(); };
  $('#go-saved', sh.body).onclick = () => { sh.close(); window.__saved?.(); };
  $('#go-notif', sh.body).onclick = () => { sh.close(); window.__settings?.(); };
  $('#go-hist', sh.body).onclick = () => { sh.close(); window.__history?.(); };
  $('#go-auth', sh.body)?.addEventListener('click', () => { sh.close(); window.__auth?.({ mode: 'signup', onDone: () => setTimeout(openMe, 300) }); });
  $('#go-out', sh.body)?.addEventListener('click', () => window.__signOut?.());
  $('#go-blk', sh.body).onclick = () => window.__blocked?.();
  $('#go-del', sh.body).onclick = () => window.__deleteAccount?.();
  $('#go-how', sh.body).onclick = () => { sh.close(); window.__intro?.(); };
  $('#q-leave', sh.body)?.addEventListener('click', async () => { await api('/api/queue', { method: 'DELETE' }); toast('יצאתם מהתור', { ms: 1500 }); });
  sh.body.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return; const id = b.dataset.id;
    if (b.dataset.act === 'queue') { const r = await api('/api/queue', { method: 'POST', body: { recordingId: id } }); toast(r.ok ? `בתור · מקום ${r.position}` : esc(r.message), { kind: r.ok ? 'good' : 'bad', ms: 2200 }); }
    if (b.dataset.act === 'del') await api('/api/recordings/' + id, { method: 'DELETE' });
  };
}
function recCard(r) {
  const idx = r.status === 'pending' ? Math.max(0, STAGES.findIndex((x) => x[0] === r.stage)) : 4;
  const st = { pending: '<span class="status pending"><i class="spin"></i>בבדיקה</span>', approved: `<span class="status approved">${I.check}אושר</span>`, rejected: `<span class="status rejected">${I.close}לא אושר</span>` }[r.status];
  const steps = r.status === 'pending' ? `<div class="steps">${STAGES.map((_, i) => `<i class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"></i>`).join('')}</div>` : '';
  const inLine = me()?.queue?.recordingId === r.id;
  const body = r.status === 'approved' ? `<div class="row">${inLine ? '<span class="status approved">בתור</span>' : `<button class="btn sm" data-act="queue" data-id="${r.id}">הצטרפות לתור</button>`}<button class="btn ghost sm" data-act="del" data-id="${r.id}">מחיקה</button></div>`
    : r.status === 'rejected' ? `<div class="err">${esc(r.reason || 'ההקלטה לא עברה בדיקה')}</div><button class="btn ghost sm" data-act="del" data-id="${r.id}">מחיקה</button>` : '';
  return `<div class="item"><div class="row sp">${st}<span class="small mono">${Math.round(r.durationMs / 1000)} שנ׳</span></div><h4>“${esc(r.title)}”</h4>${steps}${body}</div>`;
}
