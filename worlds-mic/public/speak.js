// The speaker side: a full-screen "booth" (record -> review -> in line -> your place), and a small "me" sheet (profile + recordings)
import { S, $, $$, on, api, esc, clock, serverNow, toast, sheet, clockAt } from './core.js';

const EMOJIS = ['🎙', '🦊', '🐙', '🌵', '🌊', '🔥', '🦉', '🌙', '🍋', '🪁', '🧭', '🎷'];
const IDEAS = ['ברכה לעולם', 'סיפור קצר מהשבוע', 'עצה שהייתי רוצה לקבל', 'שאלה לכל העולם', 'תודה למישהו', 'בדיחה', 'משהו שלמדתי', 'שיר או זמזום'];
const STAGES = [['upload', 'הועלתה'], ['transcribing', 'תמלול'], ['checking', 'בדיקת תוכן'], ['matching', 'התאמה']];
const flow = { kind: 'personal', title: '', blob: null, mime: '', durMs: 0, url: '', recId: null, hint: '' };
let booth = null; let rec = null;    // rec = { mr, stream, ctx, an, timer, t0 }
const me = () => S.snap?.me;
const etaLine = (ms) => { if (!ms) return ''; const d = ms - serverNow(); if (d <= 1500) return 'עכשיו!'; if (d < 75000) return 'בעוד פחות מדקה'; return `בעוד כ־${Math.round(d / 60000)} דקות · בערך ב־${clockAt(ms).slice(0, 5)}`; };

function stopRecorder(abort) {
  if (!rec) return; clearInterval(rec.timer); try { if (rec.mr.state !== 'inactive') { if (abort) rec.mr.onstop = null; rec.mr.stop(); } } catch { /* already stopped */ }
  rec.stream?.getTracks().forEach((t) => t.stop()); try { rec.ctx?.close(); } catch { /* closed */ } rec = null;
}
export function closeBooth() { booth?.close(); }

export function openBooth({ daily = false, view = null } = {}) {
  if (booth) return;
  if (view !== 'status') Object.assign(flow, { kind: daily ? 'daily' : 'personal', title: '', blob: null, recId: null, hint: '' });
  const el = document.createElement('div'); el.className = 'booth'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'הקלטה');
  el.innerHTML = '<button class="booth-x" aria-label="סגירה">✕</button><div class="booth-in" id="bin"></div>';
  document.body.append(el); requestAnimationFrame(() => el.classList.add('show'));
  let raf = 0; let step = ''; let sig = '';
  const key = (e) => { if (e.key === 'Escape') close(); };
  const close = () => { cancelAnimationFrame(raf); stopRecorder(true); if (flow.url && !flow.recId) { try { URL.revokeObjectURL(flow.url); } catch { /* gone */ } } el.classList.remove('show'); document.removeEventListener('keydown', key); setTimeout(() => el.remove(), 350); booth = null; };
  booth = { el, close, refresh: () => { if (step === 'status') renderStatus(true); } };
  document.addEventListener('keydown', key); $('.booth-x', el).onclick = close;
  const box = $('#bin', el);
  const go = (s) => { step = s; sig = ''; ({ rec: renderRec, review: renderReview, status: renderStatus })[s](); };

  // ---------- 1. record ----------
  function renderRec() {
    cancelAnimationFrame(raf); const max = S.snap.config.maxRecordingMs; const q = S.snap.question; const isDaily = flow.kind === 'daily';
    box.innerHTML = `<div class="booth-kicker">${isDaily ? 'שאלת היום' : 'הקלטה חדשה'}</div>
      <h2 class="booth-h ${isDaily ? 'q' : ''}" id="bh">${isDaily ? esc(q.text) : 'מה תרצו להגיד לעולם?'}</h2>
      ${isDaily ? '' : `<div class="ideas" id="ideas" role="group" aria-label="רעיונות לנושא">${IDEAS.map((t) => `<button type="button" class="chip ${flow.title === t ? 'on' : ''}" data-i="${esc(t)}" aria-pressed="${flow.title === t}">${esc(t)}</button>`).join('')}</div>`}
      <div class="rec-wrap"><canvas id="rcv" aria-hidden="true"></canvas><button class="rec-btn" id="rbtn" aria-label="התחלת הקלטה"><svg class="i" viewBox="0 0 24 24"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5 11.5a7 7 0 0 0 14 0M12 18.5v3"/></svg><span class="stop"></span></button></div>
      <div class="rec-time" aria-live="off"><b id="rt">0:00</b><span>/ ${clock(max)}</span></div>
      <p class="rec-hint" id="rhint">הקישו על המיקרופון, דברו עד דקה, והקישו שוב לסיום. אין צורך בהרשמה.</p>
      <div class="err" id="re" hidden role="alert"></div>
      <label class="link-btn">או העלו קובץ שמע<input id="file" type="file" accept="audio/*" hidden></label>`;
    const err = (m) => { const e = $('#re', box); e.hidden = false; e.textContent = m; };
    $('#ideas', box)?.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (!b) return; flow.title = flow.title === b.dataset.i ? '' : b.dataset.i; $$('#ideas .chip', box).forEach((x) => { const on_ = x.dataset.i === flow.title; x.classList.toggle('on', on_); x.setAttribute('aria-pressed', on_); }); $('#bh', box).textContent = flow.title ? `על מה? ${flow.title}` : 'מה תרצו להגיד לעולם?'; });
    const file = $('#file', box);
    file.onchange = () => { const f = file.files[0]; if (!f) return; const url = URL.createObjectURL(f); const a = new Audio(url);
      a.onloadedmetadata = () => { const ms = Math.round(a.duration * 1000); if (!(ms > 0)) return err('לא הצלחנו לקרוא את הקובץ.'); if (ms > max + 500) return err(`הקובץ ארוך מדי. עד ${Math.round(max / 1000)} שניות.`); Object.assign(flow, { blob: f, mime: f.type || 'audio/mpeg', durMs: Math.min(ms, max), url }); go('review'); };
      a.onerror = () => err('הקובץ לא נראה כמו הקלטה.'); };
    const btn = $('#rbtn', box); const cvs = $('#rcv', box); const g = cvs.getContext('2d'); let Wc = 0;
    const fitc = () => { const r = cvs.getBoundingClientRect(); const dpr = Math.min(devicePixelRatio || 1, 2); Wc = r.width; cvs.width = r.width * dpr; cvs.height = r.height * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0); }; fitc();
    const buf = new Uint8Array(128); const lv = new Float32Array(64);
    const paint = (t) => {
      raf = requestAnimationFrame(paint); if (!Wc) return; g.clearRect(0, 0, Wc, Wc); const c = Wc / 2; let level = 0;
      if (rec) { rec.an.getByteTimeDomainData(buf); let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v - 128)); level = Math.min(1, p / 70); }
      for (let i = 0; i < 64; i++) {
        const a = (i / 64) * Math.PI * 2; const tgt = rec ? Math.min(1, level * (0.55 + 0.45 * Math.sin(i * 1.7 + t / 140)) + 0.08) : 0.05 + 0.04 * Math.sin(i * 0.6 + t / 700); lv[i] += (tgt - lv[i]) * 0.3;
        const r1 = Wc * 0.31, r2 = r1 + Wc * 0.17 * lv[i] + 3; g.strokeStyle = rec ? `hsla(350,100%,${62 + lv[i] * 20}%,${0.45 + lv[i] * 0.55})` : 'rgba(255,255,255,.22)'; g.lineWidth = 3.2; g.lineCap = 'round';
        g.beginPath(); g.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); g.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2); g.stroke();
      }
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
      mr.onstop = () => { const ms = Math.round(performance.now() - t0); const type = (mr.mimeType || mime || 'audio/webm').split(';')[0]; const blob = new Blob(chunks, { type }); stopRecorder(true);
        if (ms < 1500) { btn.classList.remove('on'); btn.setAttribute('aria-label', 'התחלת הקלטה'); $('#rhint', box).textContent = 'ההקלטה קצרה מדי. נסו שוב.'; return; }
        Object.assign(flow, { blob, mime: type, durMs: Math.min(ms, max), url: URL.createObjectURL(blob) }); navigator.vibrate?.(20); go('review'); };
      mr.start(250); btn.classList.add('on'); btn.setAttribute('aria-label', 'עצירה ושמירה'); navigator.vibrate?.(15);
      rec = { mr, stream, ctx, an, t0, timer: setInterval(() => { const el_ = performance.now() - t0; $('#rt', box).textContent = clock(el_).replace(/^/, ''); if (el_ >= max - 100 && mr.state === 'recording') mr.stop(); }, 200) };
      $('#rhint', box).textContent = 'מקליטים… הקישו שוב כשתסיימו.'; $('#re', box).hidden = true;
    };
    btn.onclick = toggle;
  }

  // ---------- 2. review + name ----------
  function renderReview() {
    cancelAnimationFrame(raf); const m = me() || {}; const need = !m.hasProfile; let emoji = m.emoji || EMOJIS[0];
    box.innerHTML = `<div class="booth-kicker">עוד רגע בתור</div><h2 class="booth-h">שמעו איך זה נשמע</h2>
      <audio controls src="${flow.url}" aria-label="ההקלטה שלכם"></audio>
      <div class="muted">${Math.round(flow.durMs / 1000)} שניות · אפשר להקליט מחדש כמה פעמים שרוצים</div>
      ${flow.kind === 'daily' ? `<div class="hint" style="width:100%">עונים על שאלת היום: ${esc(S.snap.question.text)}</div>` : `<label class="f" style="width:100%;text-align:start">על מה זה? (לא חובה)<input type="text" id="title" maxlength="80" value="${esc(flow.title)}" placeholder="למשל: ברכה לעולם"></label>`}
      ${need ? `<div class="card" style="width:100%;text-align:start"><div class="name-row"><label class="f">איך נקרא לכם?<input type="text" id="pf-name" maxlength="30" autocomplete="off" placeholder="שם או כינוי"></label>
        <label class="f">עיר (לא חובה)<input type="text" id="pf-city" maxlength="40" placeholder="טוקיו"></label></div><div class="emojis" id="pf-em">${EMOJIS.map((e) => `<button type="button" data-e="${e}" class="${e === emoji ? 'on' : ''}" aria-label="אווטאר ${e}">${e}</button>`).join('')}</div></div>`
        : `<div class="as">יעלו בשם <b>${esc(m.name)}</b>${m.city ? ` · ${esc(m.city)}` : ''}</div>`}
      <div class="err" id="re" hidden role="alert"></div>
      <button class="btn-speak" id="send"><span class="tx"><b>הכניסו אותי לתור</b><small>בדיקה קצרה ואז אתם בתור</small></span></button>
      <button class="btn ghost" id="again">🔁 הקלטה מחדש</button>`;
    const err = (t) => { const e = $('#re', box); e.hidden = false; e.textContent = t; e.scrollIntoView({ block: 'nearest' }); };
    $('#pf-em', box)?.addEventListener('click', (e) => { const b = e.target.closest('[data-e]'); if (!b) return; emoji = b.dataset.e; $$('#pf-em button', box).forEach((x) => x.classList.toggle('on', x === b)); });
    $('#again', box).onclick = () => { URL.revokeObjectURL(flow.url); flow.blob = null; go('rec'); };
    $('#send', box).onclick = async () => {
      const b = $('#send', box); const name = need ? $('#pf-name', box).value.trim() : m.name;
      if (need && name.length < 2) { err('איך נקרא לכם? כתבו שם או כינוי.'); $('#pf-name', box).focus(); return; }
      b.disabled = true; $('b', b).textContent = 'שולחים…';
      if (need) { const r = await api('/api/me', { method: 'PUT', body: { name, city: $('#pf-city', box).value, bio: '', emoji } }); if (!r.ok) { b.disabled = false; $('b', b).textContent = 'הכניסו אותי לתור'; return err(r.message || 'לא הצלחנו לשמור את השם'); } S.snap.me = { ...S.snap.me, ...r.state, hasProfile: true }; }
      let title = ($('#title', box)?.value || flow.title || '').trim(); if (flow.kind === 'daily') title = S.snap.question.text.slice(0, 85); if (title.length < 3) title = `הקול של ${name}`;
      const qs = new URLSearchParams({ title, kind: flow.kind, durationMs: flow.durMs, hint: flow.hint || '' }); if (flow.kind === 'daily') qs.set('questionId', S.snap.question.id);
      const r = await api('/api/recordings?' + qs, { method: 'POST', raw: flow.blob, headers: { 'content-type': flow.mime } });
      if (!r.ok) { b.disabled = false; $('b', b).textContent = 'הכניסו אותי לתור'; return err(r.message || 'השליחה נכשלה. נסו שוב.'); }
      flow.recId = r.id; flow.blob = null; navigator.vibrate?.([20, 40, 20]); go('status');
    };
  }

  // ---------- 3. status: checking -> in line -> your place ----------
  function renderStatus(fromState = false) {
    cancelAnimationFrame(raf); const m = me() || {}; const q = m.queue; const recs = m.recordings || [];
    const mineRec = (flow.recId && recs.find((r) => r.id === flow.recId)) || recs.find((r) => r.status === 'pending') || null;
    let html, s2;
    if (mineRec?.status === 'rejected') { s2 = 'rej' + mineRec.id; html = `<div class="booth-kicker">לא עברה בדיקה</div><h2 class="booth-h">ההקלטה לא אושרה</h2><div class="err" style="width:100%">${esc(mineRec.reason || 'ההקלטה לא עברה בדיקת תוכן.')}</div><p class="rec-hint">אפשר להקליט מחדש. אנחנו שומרים על מקום נעים לכולם.</p><button class="btn-speak" id="again"><span class="tx"><b>הקלטה חדשה</b></span></button>`; }
    else if (mineRec?.status === 'pending') {
      const idx = Math.max(0, STAGES.findIndex((x) => x[0] === mineRec.stage)); s2 = 'pend' + idx;
      html = `<div class="booth-kicker">נשלח</div><h2 class="booth-h">בודקים את ההקלטה…</h2><div class="stages" role="status">${STAGES.map(([, l], i) => `<span style="display:flex;gap:6px;align-items:center"><i class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"></i>${l}</span>`).join('')}</div><p class="rec-hint">בדרך כלל זה לוקח כמה שניות. אפשר להישאר כאן או לסגור: אנחנו שומרים לכם מקום.</p>`;
    } else if (q?.position) {
      s2 = 'q' + q.position + (q.etaMs ? Math.floor(q.etaMs / 20000) : '');
      html = `<div class="booth-kicker">${q.position === 1 ? 'אתם הבאים!' : 'אתם בתור'}</div><div class="ticket"><div class="lbl">המקום שלכם בתור</div><div class="no" aria-label="מקום ${q.position}">${q.position}</div><div class="eta">${esc(etaLine(q.etaMs))}</div><div class="lbl">מתוך ${q.total} · ״${esc(q.title)}״</div></div>
        <p class="rec-hint">כשמגיע התור, ההקלטה שלכם עולה לכל העולם. אפשר לסגור ולחזור, אנחנו נעדכן.</p>
        <button class="btn-speak sm" id="close2"><span class="tx"><b>הקשיבו בינתיים</b></span></button>
        <div class="row"><button class="btn dark sm" id="notify">🔔 הודיעו לי כשמגיע התור</button><button class="btn dark sm" id="share">↗ הזמינו חברים להקשיב</button></div>
        <div class="row"><button class="btn ghost sm" id="more">＋ הקלטה נוספת</button><button class="btn ghost sm" id="leave">יציאה מהתור</button></div>`;
    } else if (flow.recId) { s2 = 'done'; html = `<div class="booth-kicker">שודר</div><h2 class="booth-h">הקול שלכם כבר שודר 🎉</h2><p class="rec-hint">רוצים עוד סבב? הקלטה חדשה נכנסת לסוף התור.</p><button class="btn-speak" id="again"><span class="tx"><b>הקלטה חדשה</b></span></button>`; }
    else { go('rec'); return; }
    if (fromState && s2 === sig) return; sig = s2; box.innerHTML = html;
    const again = $('#again', box); if (again) again.onclick = () => { flow.recId = null; flow.title = ''; go('rec'); };
    $('#close2', box)?.addEventListener('click', () => { close(); window.__listen?.(true); });
    $('#more', box)?.addEventListener('click', () => { flow.recId = null; flow.title = ''; go('rec'); });
    $('#leave', box)?.addEventListener('click', async () => { await api('/api/queue', { method: 'DELETE' }); toast('יצאתם מהתור. ההקלטה שמורה אצלכם.', { ms: 2200 }); });
    $('#notify', box)?.addEventListener('click', () => window.__settings?.());
    $('#share', box)?.addEventListener('click', async () => { const data = { title: 'המיקרופון של העולם', text: 'מיקרופון אחד, כל העולם מקשיב. יש לי תור על המיקרופון, בואו להקשיב!', url: location.origin }; try { if (navigator.share) { await navigator.share(data); return; } } catch (e) { if (e.name === 'AbortError') return; } try { await navigator.clipboard.writeText(location.origin); toast('הקישור הועתק ✓', { kind: 'good', ms: 1800 }); } catch { toast(esc(location.origin)); } });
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
  const m = me() || {}; let emoji = m.emoji || EMOJIS[0]; sh.setTitle(m.hasProfile ? 'הפרופיל שלי' : 'איך נקרא לכם בשידור?');
  sh.body.innerHTML = `<label class="f">שם<input type="text" id="pf-name" maxlength="30" value="${esc(m.name || '')}" autocomplete="off"></label>
    <label class="f">עיר או מדינה<input type="text" id="pf-city" maxlength="40" value="${esc(m.city || '')}" placeholder="למשל: טוקיו"></label>
    <label class="f">כמה מילים עליכם<textarea id="pf-bio" maxlength="160" rows="2">${esc(m.bio || '')}</textarea></label>
    <div class="sec"><h3>אווטאר</h3><div class="emojis" id="pf-em">${EMOJIS.map((e) => `<button type="button" data-e="${e}" class="${e === emoji ? 'on' : ''}" aria-label="אווטאר ${e}">${e}</button>`).join('')}</div>
    <label class="btn ghost sm" style="width:fit-content">📷 או תמונה<input type="file" id="pf-photo" accept="image/jpeg,image/png,image/webp" hidden></label></div>
    <div class="err" id="pf-err" hidden></div><button class="btn block" id="pf-save">שמירה</button>`;
  $('#pf-em', sh.body).onclick = (e) => { const b = e.target.closest('[data-e]'); if (!b) return; emoji = b.dataset.e; $$('#pf-em button', sh.body).forEach((x) => x.classList.toggle('on', x === b)); };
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
  const parts = [];
  if (q?.position) parts.push(`<div class="card"><div class="row sp"><div><b>אתם בתור · מקום ${q.position} מתוך ${q.total}</b><div class="muted">״${esc(q.title)}״ · ${esc(etaLine(q.etaMs))}</div></div><button class="btn ghost sm" id="q-leave">יציאה</button></div></div>`);
  parts.push(`<button class="btn block" id="new-rec">🎙 הקלטה חדשה</button>`);
  parts.push(`<div class="sec"><h3>ההקלטות שלי</h3><div class="list">${recs.length ? recs.map(recCard).join('') : '<div class="card empty-state">עוד אין הקלטות. הקליטו עד דקה ותהיו בתור.</div>'}</div></div>`);
  parts.push(`<button class="btn ghost block" id="edit-prof">עריכת פרופיל</button>`);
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
  const st = { pending: '<span class="status pending"><i class="spin"></i>בבדיקה</span>', approved: `<span class="status approved">✓ אושרה</span>`, rejected: '<span class="status rejected">✕ לא אושרה</span>' }[r.status];
  const steps = r.status === 'pending' ? `<div class="steps">${STAGES.map((_, i) => `<i class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"></i>`).join('')}</div>` : '';
  const inLine = me()?.queue?.recordingId === r.id;
  const body = r.status === 'approved' ? `<div class="row">${inLine ? '<span class="status approved">בתור</span>' : `<button class="btn sm" data-act="queue" data-id="${r.id}">הכניסו לתור</button>`}<button class="btn ghost sm" data-act="del" data-id="${r.id}">מחיקה</button></div>`
    : r.status === 'rejected' ? `<div class="err">${esc(r.reason || 'ההקלטה לא עברה בדיקה')}</div><button class="btn ghost sm" data-act="del" data-id="${r.id}">מחיקה</button>` : '';
  return `<div class="item"><div class="row sp">${st}<span class="small mono">${Math.round(r.durationMs / 1000)}s</span></div><h4>״${esc(r.title)}״</h4>${steps}${body}</div>`;
}
