// The speaker side: profile, recording, review status, card, bid, free queue
import { S, $, $$, on, api, esc, money, moneyTxt, clock, serverNow, toast, sheet, TEST_CARD_LABELS, clockAt } from './core.js';

const STAGES = [['upload', 'הועלתה'], ['transcribing', 'תמלול'], ['checking', 'בדיקת תוכן'], ['matching', 'התאמה לכותרת']];
const EMOJIS = ['🎙', '🦊', '🐙', '🌵', '🌊', '🔥', '🦉', '🌙', '🍋', '🪁', '🧭', '🎷'];
let hub = null; let view = 'list'; const flow = { kind: 'personal', title: '', hint: '', blob: null, mime: '', durMs: 0, url: '' };

export function openHub(opts = {}) {
  if (hub) return; view = S.snap?.me?.hasProfile ? 'list' : 'profile'; if (opts.daily) { view = 'new'; flow.kind = 'daily'; }
  hub = sheet('המיקרופון שלי', { onClose: () => { hub = null; stopRecorder(true); } }); render();
}
on('state', () => { if (hub && view === 'list') render(); });
on('recording', () => { if (hub && view === 'list') render(); });
const me = () => S.snap?.me;
const setView = (v) => { view = v; render(); };

function render() {
  if (!hub) return;
  ({ list: viewList, profile: viewProfile, new: viewNew, record: viewRecord })[view]();
}

// ---------- profile ----------
function viewProfile() {
  const m = me() || {}; let emoji = m.emoji || EMOJIS[0];
  hub.setTitle(m.hasProfile ? 'הפרופיל שלי' : 'איך נקרא לכם בשידור?');
  hub.body.innerHTML = `<div class="sec"><p class="muted" style="margin:0">הפרופיל מוצג למאזינים כשאתם על המיקרופון, אפשר לשנות בכל רגע.</p>
    <label class="f">שם<input type="text" id="pf-name" maxlength="30" value="${esc(m.name || '')}" autocomplete="off"></label>
    <label class="f">עיר או מדינה<input type="text" id="pf-city" maxlength="40" value="${esc(m.city || '')}" placeholder="למשל: טוקיו"></label>
    <label class="f">כמה מילים עליכם<textarea id="pf-bio" maxlength="160" rows="2">${esc(m.bio || '')}</textarea></label>
    <div class="sec"><h3>אווטאר</h3><div class="emojis" id="pf-em">${EMOJIS.map((e) => `<button type="button" data-e="${e}" class="${e === emoji ? 'on' : ''}">${e}</button>`).join('')}</div>
    <label class="btn ghost sm" style="width:fit-content">📷 או תמונה<input type="file" id="pf-photo" accept="image/jpeg,image/png,image/webp" hidden></label></div>
    <div class="err" id="pf-err" hidden></div>
    <button class="btn block" id="pf-save">שמירה</button></div>`;
  $('#pf-em', hub.body).onclick = (e) => { const b = e.target.closest('[data-e]'); if (!b) return; emoji = b.dataset.e; $$('#pf-em button', hub.body).forEach((x) => x.classList.toggle('on', x === b)); };
  $('#pf-photo', hub.body).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return; const small = await shrink(f, 256);
    const r = await api('/api/me/avatar', { method: 'POST', raw: small, headers: { 'content-type': small.type } }); toast(r.ok ? 'התמונה נשמרה' : esc(r.message || 'לא נשמר'), { kind: r.ok ? 'good' : 'bad', ms: 1800 });
  };
  $('#pf-save', hub.body).onclick = async () => {
    const r = await api('/api/me', { method: 'PUT', body: { name: $('#pf-name', hub.body).value, city: $('#pf-city', hub.body).value, bio: $('#pf-bio', hub.body).value, emoji } });
    if (!r.ok) { const e = $('#pf-err', hub.body); e.hidden = false; e.textContent = r.message; return; }
    S.snap.me = { ...S.snap.me, ...r.state, hasProfile: true }; setView(flow.kind === 'daily' && !flow.title ? 'new' : 'list');
  };
}
async function shrink(file, px) {
  const bmp = await createImageBitmap(file); const k = Math.min(1, px / Math.max(bmp.width, bmp.height)); const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85));
}

// ---------- my mic (hub list) ----------
function viewList() {
  const m = me(); const s = S.snap; const a = s.next.auction; const q = m.queue;
  hub.setTitle('המיקרופון שלי');
  const parts = [];
  if (q?.position) parts.push(`<div class="card"><div class="row sp"><div><b>בתור החינמי · מקום ${q.position} מתוך ${q.total}</b><div class="muted">״${esc(q.title)}״${q.etaMs ? ` · הדקה החינמית הבאה שלכם ב־<bdi>${clockAt(q.etaMs)}</bdi>` : ''}</div></div><button class="btn ghost sm" id="q-leave">יציאה מהתור</button></div></div>`);
  if (a?.myBid) parts.push(`<div class="card ${a.leading ? '' : ''}"><b>${a.leading ? `אתם מובילים ב־${money(a.myBid.cents)}` : `ההצעה שלכם ${money(a.myBid.cents)} נעקפה`}</b><div class="muted">המכרז נסגר בעוד <span id="hub-t" class="mono"></span>. החיוב רק אם תנצחו.</div></div>`);
  const recs = m.recordings;
  parts.push(`<div class="sec"><h3>ההקלטות שלי</h3><div class="list">${recs.length ? recs.map(recCard).join('') : `<div class="card empty-state">עוד אין הקלטות. הקליטו עד דקה, נבדוק אותה, ואז תוכלו להציע או להצטרף לתור החינמי.</div>`}</div></div>`);
  parts.push(`<button class="btn block" id="new-rec">＋ הקלטה חדשה</button>`);
  parts.push(`<div class="sec"><h3>תשלום</h3><div class="card row sp"><div>${m.card ? `<b>${esc(m.card.label)}</b><div class="muted">חיוב רק על דקה שנקנתה</div>` : '<b>אין אמצעי תשלום</b><div class="muted">צריך רק כדי להציע</div>'}</div><button class="btn ghost sm" id="card-btn">${m.card ? 'החלפה' : 'הוספה'}</button></div></div>`);
  parts.push(`<button class="btn ghost block" id="edit-prof">עריכת פרופיל</button>`);
  hub.body.innerHTML = parts.join('');
  const t = $('#hub-t', hub.body); if (t) { const tick = () => { if (!document.contains(t)) return; t.textContent = clock(a.closesAt - serverNow()); setTimeout(tick, 500); }; tick(); }
  $('#new-rec', hub.body).onclick = () => { flow.kind = 'personal'; flow.title = ''; flow.blob = null; setView('new'); };
  $('#edit-prof', hub.body).onclick = () => setView('profile'); $('#card-btn', hub.body).onclick = () => openCard();
  $('#q-leave', hub.body)?.addEventListener('click', async () => { await api('/api/queue', { method: 'DELETE' }); toast('יצאתם מהתור', { ms: 1500 }); });
  hub.body.onclick = async (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return; const id = b.dataset.id; const act = b.dataset.act;
    if (act === 'bid') { openBid(id); return; }
    if (act === 'queue') { const r = await api('/api/queue', { method: 'POST', body: { recordingId: id } }); toast(r.ok ? `בתור החינמי · מקום ${r.position}${r.etaMs ? ` · ב־${clockAt(r.etaMs)}` : ''}` : esc(r.message), { kind: r.ok ? 'good' : 'bad', ms: 3600 }); }
    if (act === 'del') { await api('/api/recordings/' + id, { method: 'DELETE' }); }
    if (act === 'retitle') { const card = b.closest('.item'); const t = $('.rt', card); t.hidden = !t.hidden; if (!t.hidden) $('input', t).focus(); }
    if (act === 'retitle-go') { const card = b.closest('.item'); const v = $('input', card).value; const r = await api('/api/recordings/' + id, { method: 'PATCH', body: { title: v } }); if (!r.ok) toast(esc(r.message), { kind: 'bad' }); }
    if (act === 'rerecord') { flow.kind = 'personal'; flow.title = ''; await api('/api/recordings/' + id, { method: 'DELETE' }); setView('new'); }
  };
}
function recCard(r) {
  const idx = r.status === 'pending' ? Math.max(0, STAGES.findIndex((x) => x[0] === r.stage)) : 4;
  const steps = r.status === 'pending' ? `<div class="steps">${STAGES.map((_, i) => `<i class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"></i>`).join('')}</div><div class="muted">${STAGES[idx][1]}… ההקלטה בבדיקה ולא ניתן לתזמן אותה עד שנגמרת.</div>` : '';
  const head = `<div class="row sp"><h4>״${esc(r.title)}״</h4><span class="small mono">${Math.round(r.durationMs / 1000)}s</span></div>`;
  const st = { pending: `<span class="status pending"><i class="spin"></i>בבדיקה</span>`, approved: `<span class="status approved">✓ אושרה${r.unverified ? ' (בלי תמלול)' : ''}</span>`, rejected: `<span class="status rejected">✕ לא אושרה</span>` }[r.status];
  const nextPaid = S.snap.next.kind === 'paid';
  let body = '';
  if (r.status === 'approved') body = `<div class="chips">${r.topics.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>
    <div class="row"><button class="btn red sm" data-act="bid" data-id="${r.id}" ${nextPaid ? '' : 'disabled title="הדקה הבאה חינמית, אין עליה מכרז"'}>הצע על הדקה הבאה</button><button class="btn dark sm" data-act="queue" data-id="${r.id}">לתור החינמי</button></div>
    <div class="row"><button class="btn ghost sm" data-act="retitle" data-id="${r.id}">עריכת כותרת</button><button class="btn ghost sm" data-act="del" data-id="${r.id}">מחיקה</button></div>`;
  if (r.status === 'rejected') body = `<div class="err">${esc(r.reason || 'ההקלטה לא עברה בדיקה')}</div><div class="row"><button class="btn dark sm" data-act="retitle" data-id="${r.id}">ערכו כותרת ובדקו שוב</button><button class="btn dark sm" data-act="rerecord" data-id="${r.id}">הקליטו מחדש</button><button class="btn ghost sm" data-act="del" data-id="${r.id}">מחיקה</button></div>`;
  const edit = `<div class="rt" hidden><div class="row"><input type="text" maxlength="80" value="${esc(r.title)}"><button class="btn sm" data-act="retitle-go" data-id="${r.id}">בדיקה מחדש</button></div></div>`;
  return `<div class="item"><div class="row sp">${st}</div>${head}${steps}${body}${edit}</div>`;
}

// ---------- new recording: topic + title ----------
function viewNew() {
  const q = S.snap.question; hub.setTitle('הקלטה חדשה');
  hub.body.innerHTML = `<div class="sec"><div class="seg" id="kind"><button data-k="personal" class="${flow.kind === 'personal' ? 'on' : ''}">נושא אישי</button><button data-k="daily" class="${flow.kind === 'daily' ? 'on' : ''}">שאלת היום</button></div>
    <div class="card" id="qcard" ${flow.kind === 'daily' ? '' : 'hidden'}><div class="small">שאלת היום</div><div style="font-family:var(--f-quote);font-size:19px;line-height:1.25;margin-top:4px">${esc(q.text)}</div><div class="small" style="margin-top:6px">התשובה שלכם תסומן על המסך ותגיע למי שביקש לדעת.</div></div>
    <label class="f">כותרת קצרה, מה תגידו ב־60 השניות האלה?<input type="text" id="title" maxlength="80" value="${esc(flow.title)}" placeholder="למשל: למה אני עוזבת את העבודה"><span class="count" id="tc">0/80</span></label>
    <div class="err" id="ne" hidden></div><button class="btn block" id="go">המשך להקלטה</button></div>`;
  $('#kind', hub.body).onclick = (e) => { const b = e.target.closest('[data-k]'); if (!b) return; flow.kind = b.dataset.k; $$('#kind button', hub.body).forEach((x) => x.classList.toggle('on', x === b)); $('#qcard', hub.body).hidden = flow.kind !== 'daily'; };
  const ti = $('#title', hub.body); const cnt = () => ($('#tc', hub.body).textContent = ti.value.length + '/80'); ti.oninput = cnt; cnt();
  $('#go', hub.body).onclick = () => { const t = ti.value.trim(); if (t.length < 3) { const e = $('#ne', hub.body); e.hidden = false; e.textContent = 'כתבו כותרת של כמה מילים'; return; } flow.title = t; setView('record'); };
}

// ---------- record ----------
let rec = null;   // { mr, stream, chunks, t0, timer, ctx }
function pickMime() { return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || ''; }
function stopRecorder(abort) {
  if (!rec) return; clearInterval(rec.timer); try { if (rec.mr.state !== 'inactive') { if (abort) rec.mr.onstop = null; rec.mr.stop(); } } catch {} rec.stream?.getTracks().forEach((t) => t.stop()); try { rec.ctx?.close(); } catch {} rec = null;
}
function viewRecord() {
  const max = S.snap.config.maxRecordingMs; const demo = S.snap.config.demo;
  hub.setTitle('הקלטה'); const has = !!flow.blob;
  hub.body.innerHTML = `<div class="sec"><div class="card"><div class="small">${flow.kind === 'daily' ? 'עונים על שאלת היום' : 'נושא אישי'}</div><div style="font-family:var(--f-quote);font-size:19px;margin-top:2px">״${esc(flow.title)}״</div></div>
    ${has ? `<audio controls src="${flow.url}"></audio><div class="muted">נשמע טוב? אפשר להקליט מחדש כמה פעמים שרוצים לפני השליחה. אורך: ${Math.round(flow.durMs / 1000)} שניות.</div>
      <div class="row"><button class="btn dark" id="again" style="flex:1">🔁 הקלטה מחדש</button><button class="btn red" id="send" style="flex:1">שליחה לבדיקה</button></div>`
    : `<div class="rec-big" id="rbtn" role="button" tabindex="0" aria-label="התחלת הקלטה"><i></i></div><div class="bignum mono" id="rt" style="text-align:center">0:00</div><div class="meter"><i id="rm"></i></div>
       <div class="muted" id="rhint" style="text-align:center">הקישו להתחלה. עד ${Math.round(max / 1000)} שניות. הקישו שוב כדי לעצור.</div>
       <label class="btn ghost sm" style="width:fit-content;margin:0 auto">📁 העלאת קובץ שמע<input id="file" type="file" accept="audio/*" hidden></label>`}
    ${demo && !has ? `<div class="hint">מצב הדגמה: אין זיהוי דיבור אמיתי. כתבו כאן במה עסקה ההקלטה כדי שהבדיקה תוכל להשוות לכותרת (אפשר להשאיר ריק, או לכתוב <bdi>[reject]</bdi> בכותרת כדי לראות הקלטה נדחית).<textarea id="hint" rows="2" maxlength="300" style="margin-top:6px">${esc(flow.hint)}</textarea></div>` : ''}
    <div class="err" id="re" hidden></div><button class="btn ghost block" id="back">חזרה</button></div>`;
  const err = (m) => { const e = $('#re', hub.body); e.hidden = false; e.textContent = m; };
  $('#back', hub.body).onclick = () => { stopRecorder(true); setView('new'); };
  const hint = $('#hint', hub.body); if (hint) hint.oninput = () => (flow.hint = hint.value);
  if (has) {
    $('#again', hub.body).onclick = () => { URL.revokeObjectURL(flow.url); flow.blob = null; render(); };
    $('#send', hub.body).onclick = upload; return;
  }
  const file = $('#file', hub.body);
  file.onchange = () => { const f = file.files[0]; if (!f) return; const url = URL.createObjectURL(f); const a = new Audio(url); a.onloadedmetadata = () => { const ms = Math.round(a.duration * 1000); if (!(ms > 0)) return err('לא הצלחנו לקרוא את הקובץ'); if (ms > max + 500) return err(`הקובץ ארוך מדי: עד ${Math.round(max / 1000)} שניות`); Object.assign(flow, { blob: f, mime: f.type || 'audio/mp4', durMs: ms, url }); render(); }; a.onerror = () => err('הקובץ לא נראה כמו שמע'); };
  const btn = $('#rbtn', hub.body);
  const toggle = async () => {
    if (rec) { rec.mr.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return err('הדפדפן הזה לא מקליט ישירות. השתמשו ב״העלאת קובץ שמע״ (בטלפון זה פותח את מקליט הקול).');
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } }); }
    catch (e) { return err(e.name === 'NotAllowedError' ? 'המיקרופון חסום. אשרו גישה בהגדרות הדפדפן, או העלו קובץ שמע.' : location.protocol === 'http:' && location.hostname !== 'localhost' ? 'הקלטה בטלפון דורשת חיבור מאובטח (https). ראו README, או העלו קובץ שמע.' : 'לא נמצא מיקרופון.'); }
    const mime = pickMime(); const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : {}); const chunks = []; mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const ctx = new (window.AudioContext || window.webkitAudioContext)(); const an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(stream).connect(an); const buf = new Uint8Array(an.fftSize);
    const t0 = performance.now(); let stopped = false;
    mr.onstop = () => { stopped = true; const ms = Math.round(performance.now() - t0); const type = (mr.mimeType || mime || 'audio/webm').split(';')[0]; const blob = new Blob(chunks, { type }); stopRecorder(true); if (ms < 1500) { err('ההקלטה קצרה מדי. נסו שוב.'); return render(); } Object.assign(flow, { blob, mime: type, durMs: Math.min(ms, max), url: URL.createObjectURL(blob) }); render(); };
    mr.start(250); btn.classList.add('on'); btn.setAttribute('aria-label', 'עצירה');
    rec = { mr, stream, ctx, timer: setInterval(() => { const el = performance.now() - t0; $('#rt', hub.body).textContent = clock(el).replace(/^/, ''); an.getByteTimeDomainData(buf); let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v - 128)); $('#rm', hub.body).style.width = Math.min(100, p * 1.6) + '%'; if (el >= max && !stopped) mr.stop(); }, 100) };
    $('#rhint', hub.body).textContent = 'מקליטים… הקישו כדי לעצור';
  };
  btn.onclick = toggle; btn.onkeydown = (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), toggle());
}
async function upload() {
  const b = $('#send', hub.body); b.disabled = true; b.textContent = 'שולחים…';
  const qs = new URLSearchParams({ title: flow.title, kind: flow.kind, durationMs: flow.durMs, hint: flow.hint || '' }); if (flow.kind === 'daily') qs.set('questionId', S.snap.question.id);
  const r = await api('/api/recordings?' + qs, { method: 'POST', raw: flow.blob, headers: { 'content-type': flow.mime } });
  if (!r.ok) { b.disabled = false; b.textContent = 'שליחה לבדיקה'; const e = $('#re', hub.body); e.hidden = false; e.textContent = r.message || 'השליחה נכשלה'; return; }
  URL.revokeObjectURL(flow.url); flow.blob = null; flow.hint = ''; flow.kind = 'personal'; toast('נשלח לבדיקה. ההקלטה נשמרת גם אם לא תזכו בדקה.', { kind: 'good', ms: 2600 }); setView('list');
}

// ---------- card ----------
export function openCard(after) {
  const sh = sheet('אמצעי תשלום'); const cfg = S.snap.config;
  if (cfg.payments === 'stripe') return stripeCard(sh, after);
  sh.body.innerHTML = `<div class="hint">סביבת בדיקה: אף כרטיס אמיתי לא מחויב. בחרו כרטיס בדיקה כדי לראות איך המערכת מתנהגת.</div>
    <div class="cards-pick">${Object.entries(TEST_CARD_LABELS).map(([k, [l, d]]) => `<button data-c="${k}"><span>${l}<br><small>${d}</small></span><span>‹</span></button>`).join('')}</div>`;
  sh.body.onclick = async (e) => { const b = e.target.closest('[data-c]'); if (!b) return; const r = await api('/api/card', { method: 'POST', body: { preset: b.dataset.c } }); if (r.ok) { S.snap.me.card = r.card; toast('הכרטיס נשמר: ' + esc(r.card.label), { kind: 'good', ms: 1800 }); sh.close(); after?.(); } else toast(esc(r.message), { kind: 'bad' }); };
}
async function stripeCard(sh, after) {
  sh.body.innerHTML = `<div class="muted">הכרטיס נשמר ב־Stripe. אנחנו שומרים רק את ארבע הספרות האחרונות, והחיוב קורה רק אם זכיתם בדקה.</div><div id="stripe-el"></div><div class="err" id="se" hidden></div><button class="btn block" id="ss">שמירת כרטיס</button>`;
  const setup = await api('/api/card/setup', { method: 'POST', body: {} }); if (!setup.ok) { sh.body.innerHTML = `<div class="err">${esc(setup.message || 'לא ניתן להתחיל')}</div>`; return; }
  if (!window.Stripe) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://js.stripe.com/v3/'; s.onload = res; s.onerror = rej; document.head.append(s); });
  const stripe = window.Stripe(S.snap.config.stripeKey); const card = stripe.elements().create('card', { hidePostalCode: true }); card.mount('#stripe-el');
  $('#ss', sh.body).onclick = async () => { const r = await stripe.confirmCardSetup(setup.clientSecret, { payment_method: { card } }); if (r.error) { const e = $('#se', sh.body); e.hidden = false; e.textContent = r.error.message; return; }
    const c = await api('/api/card/confirm', { method: 'POST', body: { setupIntentId: r.setupIntent.id } }); if (c.ok) { S.snap.me.card = c.card || { label: 'כרטיס' }; sh.close(); after?.(); } else { const e = $('#se', sh.body); e.hidden = false; e.textContent = c.message || 'לא אושר'; } };
}

// ---------- bid ----------
let bidSheet = null, bidPaint = null, bidBusy = false;
on('state', () => { if (!bidSheet) return; if (S.snap.next.kind !== 'paid') return bidSheet.close(); if (!bidBusy) bidPaint?.(); });
export function openBid(preferId) {
  const s = S.snap; if (s.next.kind !== 'paid') return toast('הדקה הבאה חינמית, אין עליה מכרז. אפשר להצטרף לתור.', { ms: 3000 });
  if (!s.me?.hasProfile) return openHub();
  const ready = s.me.recordings.filter((r) => r.status === 'approved'); const pending = s.me.recordings.some((r) => r.status === 'pending');
  if (!ready.length) { toast(pending ? 'ההקלטה עדיין בבדיקה. אפשר להציע ברגע שהיא מאושרת.' : 'כדי להציע צריך הקלטה מאושרת.', { ms: 3600 }); return openHub(); }
  if (!s.me.card) return openCard(() => openBid(preferId));
  if (bidSheet) return; bidSheet = sheet('הצעה למיקרופון הבא', { onClose: () => { bidSheet = null; bidPaint = null; } });
  let recId = preferId && ready.some((r) => r.id === preferId) ? preferId : ready[0].id; let amt = 0; let busy = false;
  const setBusy = (v) => { busy = v; bidBusy = v; };
  const paint = () => {
    const sn = S.snap; const a = sn.next.auction; if (!a) { bidSheet?.close(); return; }
    const minAmt = a.minNextCents; if (!amt || amt < minAmt) amt = minAmt;
    const my = a.myBid; const left = a.closesAt - serverNow();
    bidSheet.body.innerHTML = `<div class="card" style="text-align:center"><div class="small">${a.topCents != null ? 'ההצעה המובילה כרגע' : 'עדיין אין הצעות · פתיחה ב־$1'}</div><div class="bignum">${a.topCents != null ? money(a.topCents) : money(a.startPriceCents)}</div>
        <div class="muted">${a.leading ? '<b class="good-t">אתם מובילים</b>' : my?.status === 'outbid' ? '<b style="color:var(--amber)">ההצעה שלכם נעקפה</b>' : ''} המכרז נסגר בעוד <b class="mono" id="bl">${clock(left)}</b></div></div>
      ${ready.length > 1 ? `<div class="sec"><h3>איזו הקלטה?</h3><div class="cards-pick">${ready.map((r) => `<button data-r="${r.id}" style="${r.id === recId ? 'border-color:var(--cream)' : ''}"><span>״${esc(r.title)}״</span><small>${Math.round(r.durationMs / 1000)}s</small></button>`).join('')}</div></div>` : `<div class="muted" style="text-align:center">ההקלטה: ״${esc(ready[0].title)}״</div>`}
      <div class="stepper"><button id="dn" aria-label="פחות">−</button><div class="bignum" id="amt">${money(amt)}</div><button id="up" aria-label="יותר">+</button></div>
      <div class="muted" style="text-align:center">תשלמו ${money(amt)} אם זו תהיה ההצעה הגבוהה בסגירה. אם לא, כלום, והבקשה משתחררת. כל הצעה עולה בדולר שלם.</div>
      <div class="err" id="be" hidden></div><button class="btn red block" id="place" ${busy ? 'disabled' : ''}>${busy ? 'מאשרים…' : `הצע ${money(amt)}`}</button>
      <div class="small" style="text-align:center">${esc(sn.me.card.label)} · <button id="chcard" style="text-decoration:underline">החלפה</button></div>`;
    $('#dn', bidSheet.body).onclick = () => { amt = Math.max(minAmt, amt - sn.config.minIncrementCents); paint(); };
    $('#up', bidSheet.body).onclick = () => { amt += sn.config.minIncrementCents; paint(); };
    $('#chcard', bidSheet.body).onclick = () => openCard();
    $$('[data-r]', bidSheet.body).forEach((b) => (b.onclick = () => { recId = b.dataset.r; paint(); }));
    $('#place', bidSheet.body).onclick = async () => {
      setBusy(true); paint(); const r = await api('/api/bid', { method: 'POST', body: { recordingId: recId, amountCents: amt } }); setBusy(false);
      if (r.ok) { toast(`ההצעה ${money(r.amountCents)} התקבלה. אתם מובילים.`, { kind: 'good', ms: 2600 }); bidSheet?.close(); return; }
      paint(); const e = $('#be', bidSheet.body); e.hidden = false; e.textContent = r.message || 'ההצעה לא התקבלה';
      if (r.code === 'too_low' || r.code === 'outbid_now') { amt = 0; }
      if (r.code === 'need_card' || r.code === 'card_declined') openCard();
    };
  };
  bidPaint = paint; paint();
  const tk = setInterval(() => { if (!bidSheet) { clearInterval(tk); return; } const bl = $('#bl', bidSheet.body); if (bl) bl.textContent = clock(S.snap.next.auction?.closesAt - serverNow()); }, 500);
}
