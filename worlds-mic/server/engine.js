// The engine owns every decision that involves money, order or time:
// the slot schedule, auctions, the free queue, settlement, reactions and notifications.
// Clients only ever *ask*; this file *decides*. Time comes from this.now() (server clock, injectable).
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { TOPICS, REACTIONS } from './config.js';
import { meta } from './db.js';
import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { TEST_CARDS } from './payments.js';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const fail = (code, message, extra = {}) => ({ ok: false, code, message, ...extra });
const EMOJIS = ['a01', 'a02', 'a03', 'a04', 'a05', 'a06', 'a07', 'a08', 'a09', 'a10', 'a11', 'a12'];   // avatar art ids (public/avatars/aNN.webp)

const DAILY_QUESTIONS = [
  'האם כסף באמת קונה אושר?', 'מה הדבר האחרון שלמדתם על עצמכם?', 'איזו החלטה קטנה שינתה את החיים שלכם?',
  'מה הייתם אומרים לעצמכם בגיל 15?', 'האם חייבים לאהוב את העבודה שלנו?', 'מה אנשים לא מבינים בקשר לבדידות?',
  'איזה כלל משפחתי עדיין נשמר אצלכם?', 'על מה שווה לריב ועל מה לא?', 'מה הכי חסר היום בעולם?',
  'איזה שקר לבן הוא בעצם מעשה טוב?', 'מה הייתם משנים בעיר שלכם מחר בבוקר?', 'מהי מיומנות שכולם צריכים ללמוד?',
];

export class Engine {
  constructor({ db, cfg, payments, moderation, notifier = null, clock = Date.now }) {
    this.db = db; this.cfg = cfg; this.payments = payments; this.moderation = moderation;
    this.notifier = notifier; this.clock = clock;
    this.listeners = new Set();
    this.closed = new Set();        // slots whose bell has rung: no bid may become active on them any more
    this.inflight = new Map();      // slotIdx -> Set<Promise> (authorisations still in flight)
    this.chain = Promise.resolve(); // serialises settlement
    this.dirty = false;
    this.S = cfg.slotMs;
    let t0 = meta(db, 'epoch_ms');
    if (t0 === undefined) { t0 = Math.floor(this.now() / this.S) * this.S; meta(db, 'epoch_ms', t0); }
    this.t0 = Number(t0);
  }
  now() { return this.clock(); }

  // ---------- events ----------
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const fn of this.listeners) { try { fn(ev); } catch { /* listener errors never break the engine */ } } }
  touch() { this.emit({ type: 'changed' }); }
  toUser(userId, type, data = {}) { this.emit({ type: 'user', userId, event: type, data }); }

  // ---------- schedule ----------
  slotStart(i) { return this.t0 + i * this.S; }
  slotEnd(i) { return this.slotStart(i + 1); }
  slotKind(i) { const f = this.cfg.freeEvery; return f > 0 && i % f === f - 1 ? 'free' : 'paid'; }
  idxAt(ms = this.now()) { return Math.floor((ms - this.t0) / this.S); }
  slot(i) { return this.db.prepare('SELECT * FROM slots WHERE idx=?').get(i); }
  lastSettled() { return this.db.prepare('SELECT MAX(idx) m FROM slots').get().m; }

  // ---------- users ----------
  createUser({ demo = false, name = null, city = null, bio = '', emoji = null, hue = null } = {}) {
    const id = 'u_' + randomBytes(6).toString('hex'); const token = randomBytes(24).toString('base64url');
    const em = emoji || EMOJIS[Math.floor(Math.random() * EMOJIS.length)];
    this.db.prepare('INSERT INTO users(id,token_hash,name,city,bio,avatar_emoji,avatar_hue,is_demo,created_ms) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(id, sha(token), name, city, bio, em, hue ?? Math.floor(Math.random() * 360), demo ? 1 : 0, this.now());
    return { id, token };
  }
  userByToken(token) {
    if (!token) return null; const h = sha(token);
    return this.db.prepare('SELECT * FROM users WHERE token_hash=?').get(h) || this.db.prepare('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(h) || null;
  }
  user(id) { return this.db.prepare('SELECT * FROM users WHERE id=?').get(id); }
  setProfile(userId, { name, city, bio, emoji }) {
    name = String(name || '').trim().slice(0, 30); city = String(city || '').trim().slice(0, 40);
    if (name.length < 2) return fail('bad_name', 'כתבו שם של לפחות שתי אותיות');
    this.db.prepare('UPDATE users SET name=?, city=?, bio=COALESCE(?,bio), avatar_emoji=COALESCE(?,avatar_emoji) WHERE id=?')
      .run(name, city, bio === undefined ? null : String(bio).slice(0, 160), emoji ? String(emoji).slice(0, 4) : null, userId);
    this.touch(); return { ok: true };
  }
  setMockCard(userId, preset) {
    const c = TEST_CARDS[preset]; if (!c) return fail('bad_card', 'כרטיס לא מוכר');
    this.db.prepare('UPDATE users SET card_json=? WHERE id=?').run(JSON.stringify({ type: 'mock', ...c, preset }), userId);
    this.touch(); return { ok: true, card: { last4: c.last4, label: c.label } };
  }
  setStripeCard(userId, { customer, pm, last4 }) {
    this.db.prepare('UPDATE users SET card_json=? WHERE id=?').run(JSON.stringify({ type: 'stripe', customer, pm, last4, label: 'כרטיס •••• ' + last4 }), userId);
    return { ok: true, card: { last4, label: 'כרטיס •••• ' + last4 } };
  }
  cardOf(u) { try { return u.card_json ? JSON.parse(u.card_json) : null; } catch { return null; } }
  publicUser(u) { return u && { id: u.id, name: u.name, city: u.city, emoji: u.avatar_emoji, hue: u.avatar_hue, photo: !!u.has_photo }; }

  // ---------- recordings ----------
  createRecording(userId, { id: givenId, title, kind = 'personal', questionId = null, durationMs, mime, file, sizeBytes, hintTranscript = '', speechText = null, reusable = 0, status = 'pending', topics = [], manualJoin = false }) {
    const u = this.user(userId);
    if (!u?.name) return fail('need_profile', 'כדי לדבר צריך שם. הוסיפו שם ועיר בפרופיל.');
    if (u.banned) return fail('banned', 'החשבון הושעה.');
    title = String(title || '').trim().replace(/\s+/g, ' ');
    if (title.length < 3 || title.length > 90) return fail('bad_title', 'כתבו כותרת קצרה (3 עד 90 תווים) על מה תדברו.');
    if (!Number.isFinite(durationMs) || durationMs < 1000) return fail('bad_duration', 'ההקלטה קצרה מדי.');
    durationMs = Math.min(Math.round(durationMs), this.cfg.maxRecordingMs);
    if (kind === 'daily') {
      const dq = this.dailyQuestion(); if (!dq || dq.id !== questionId) return fail('bad_question', 'שאלת היום התחלפה. בחרו שוב.');
    } else { kind = 'personal'; questionId = null; }
    const id = givenId || 'r_' + randomBytes(6).toString('hex');
    const chosen = [...new Set((Array.isArray(topics) ? topics : []).filter((t) => TOPICS.includes(t)))].slice(0, 3);   // what the speaker says it is about
    this.db.prepare(`INSERT INTO recordings(id,user_id,title,kind,question_id,file,mime,duration_ms,size_bytes,hint_transcript,status,reusable,speech_text,created_ms,topics_json,manual_join)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, userId, title, kind, questionId, file, mime, durationMs, sizeBytes ?? 0, String(hintTranscript).slice(0, 4000), status, reusable ? 1 : 0, speechText, this.now(), JSON.stringify(chosen), manualJoin ? 1 : 0);
    if (status === 'pending') this._moderate(id);
    this.touch();
    return { ok: true, id };
  }
  retitleRecording(userId, id, title) {
    const r = this.recording(id); if (!r || r.user_id !== userId) return fail('not_found', 'ההקלטה לא נמצאה');
    if (!['approved', 'rejected'].includes(r.status)) return fail('bad_state', 'אי אפשר לערוך עכשיו');
    if (this.db.prepare("SELECT 1 FROM bids WHERE recording_id=? AND status IN ('active','pending')").get(id) ||
        this.db.prepare("SELECT 1 FROM free_queue WHERE recording_id=? AND status='waiting'").get(id)) return fail('in_use', 'ההקלטה משתתפת עכשיו. אפשר לצאת מהתור ואז לערוך.');
    title = String(title || '').trim().replace(/\s+/g, ' ');
    if (title.length < 3 || title.length > 90) return fail('bad_title', 'כתבו כותרת קצרה (3 עד 90 תווים).');
    this.db.prepare("UPDATE recordings SET title=?, status='pending', reject_reason=NULL, stage='' WHERE id=?").run(title, id);
    this._moderate(id); this.touch(); return { ok: true };
  }
  recording(id) { return this.db.prepare('SELECT * FROM recordings WHERE id=?').get(id); }
  _moderate(id) {
    const rec = this.recording(id);
    const onStage = (stage) => { this.db.prepare("UPDATE recordings SET stage=? WHERE id=? AND status='pending'").run(stage, id); this.toUser(rec.user_id, 'recording', { id, stage }); this.touch(); };
    Promise.resolve(this.moderation.run(rec, { onStage })).then((res) => {
      const cur = this.recording(id); if (!cur || cur.status !== 'pending') return;   // removed meanwhile
      let chosen = []; try { chosen = JSON.parse(cur.topics_json || '[]'); } catch { /* none */ }
      const topics = [...new Set([...chosen, ...(res.topics || [])])].slice(0, 3);   // the speaker's own choice first, then what the check heard
      this.db.prepare(`UPDATE recordings SET status=?, stage='', transcript=?, language=?, topics_json=?, reject_reason=?, moderation_json=? WHERE id=?`)
        .run(res.ok ? 'approved' : 'rejected', res.transcript || '', res.language || 'und', JSON.stringify(res.ok ? topics : []), res.ok ? null : res.reason, JSON.stringify({ unverified: !!res.unverified, error: res.error || null, retryable: !!res.retryable }), id);
      if (res.ok && this.cfg.freeEvery === 1 && !cur.manual_join) this._autoQueue(rec.user_id, id);   // queue-only mode: an approved voice gets in line by itself, unless the app asked for a join button
      this.toUser(rec.user_id, 'recording', { id, status: res.ok ? 'approved' : 'rejected' }); this.touch();
    });
  }
  recordingView(r) {
    return { id: r.id, title: r.title, kind: r.kind, status: r.status, stage: r.stage, reason: r.reject_reason, durationMs: r.duration_ms,
      topics: JSON.parse(r.topics_json || '[]'), language: r.language, unverified: !!JSON.parse(r.moderation_json || '{}').unverified };
  }
  myRecordings(userId) {
    return this.db.prepare("SELECT * FROM recordings WHERE user_id=? AND status IN ('pending','approved','rejected') ORDER BY created_ms DESC LIMIT 10").all(userId).map((r) => this.recordingView(r));
  }
  removeRecording(userId, id) {
    const r = this.recording(id); if (!r || r.user_id !== userId) return fail('not_found', 'ההקלטה לא נמצאה');
    this.db.prepare("UPDATE recordings SET status='removed' WHERE id=? AND status<>'aired'").run(id);
    this.db.prepare("UPDATE free_queue SET status='left' WHERE recording_id=? AND status='waiting'").run(id);
    this.touch(); return { ok: true };
  }

  // ---------- daily question ----------
  dayKey(ms = this.now()) { return new Intl.DateTimeFormat('en-CA', { timeZone: this.cfg.tz || 'Asia/Jerusalem' }).format(new Date(ms)); }
  dailyQuestion() {
    const day = this.dayKey();
    let row = this.db.prepare('SELECT * FROM daily_questions WHERE day=?').get(day);
    if (!row) {
      const n = Math.abs([...day].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % DAILY_QUESTIONS.length;
      const id = 'q_' + day;
      this.db.prepare('INSERT OR IGNORE INTO daily_questions(id,day,text,source,created_ms) VALUES(?,?,?,?,?)').run(id, day, DAILY_QUESTIONS[n], 'curated', this.now());
      row = this.db.prepare('SELECT * FROM daily_questions WHERE day=?').get(day);
    }
    return row;
  }
  async setDailyQuestion(text, source = 'admin') {
    text = String(text || '').trim();
    if (text.length < 8 || text.length > 140) return fail('bad_question', 'שאלה בין 8 ל-140 תווים');
    if (!(await this.moderation.questionOk(text))) return fail('unsafe', 'השאלה לא עברה בדיקה');
    const day = this.dayKey();
    this.db.prepare("INSERT INTO daily_questions(id,day,text,source,created_ms) VALUES(?,?,?,?,?) ON CONFLICT(day) DO UPDATE SET text=excluded.text, source=excluded.source").run('q_' + day, day, text, source, this.now());
    this.touch(); return { ok: true };
  }
  questionComments(userId) {
    const q = this.dailyQuestion();
    const items = this.db.prepare(`SELECT c.id, c.text, c.created_ms at, c.user_id uid, u.name, u.city, u.avatar_emoji emoji, u.avatar_hue hue, u.has_photo photo
      FROM question_comments c JOIN users u ON u.id=c.user_id WHERE c.question_id=? AND c.user_id NOT IN (SELECT blocked_id FROM blocks WHERE user_id=?) AND c.user_id NOT IN (SELECT user_id FROM blocks WHERE blocked_id=?) ORDER BY c.id DESC LIMIT 100`).all(q.id, userId || '', userId || '')
      .map((r) => ({ id: r.id, text: r.text, at: r.at, mine: r.uid === userId, user: { id: r.uid, name: r.name, city: r.city, emoji: r.emoji, hue: r.hue, photo: !!r.photo } }));
    return { ok: true, questionId: q.id, items };
  }
  async addQuestionComment(userId, text) {
    const u = this.user(userId); if (!u?.name) return fail('need_profile', 'כדי להגיב צריך שם.');
    text = String(text || '').replace(/\s+/g, ' ').trim();
    if (text.length < 2) return fail('too_short', 'כתבו משהו קצר.');
    if (text.length > 280) return fail('too_long', 'עד 280 תווים.');
    if (!(await this.moderation.questionOk(text))) return fail('unsafe', 'התגובה לא עברה בדיקה. נסחו אחרת.');
    const q = this.dailyQuestion();
    const last = this.db.prepare('SELECT text FROM question_comments WHERE question_id=? AND user_id=? ORDER BY id DESC LIMIT 1').get(q.id, userId);
    if (last?.text === text) return fail('duplicate', 'כבר כתבתם את זה.');
    this.db.prepare('INSERT INTO question_comments(question_id,user_id,text,created_ms) VALUES(?,?,?,?)').run(q.id, userId, text, this.now());
    this.touch(); return { ok: true };
  }
  deleteQuestionComment(userId, id) {
    const r = this.db.prepare('DELETE FROM question_comments WHERE id=? AND user_id=?').run(Number(id), userId);
    if (r.changes) this.touch(); return { ok: !!r.changes };
  }
  toggleQuestionSub(userId, on) {
    const q = this.dailyQuestion();
    if (on) this.db.prepare('INSERT OR IGNORE INTO question_subs(user_id,question_id,notified) VALUES(?,?,0)').run(userId, q.id);
    else this.db.prepare('DELETE FROM question_subs WHERE user_id=? AND question_id=?').run(userId, q.id);
    return { ok: true, subscribed: !!on };
  }

  // ---------- free queue ----------
  joinFreeQueue(userId, recordingId) {
    const u = this.user(userId); const r = this.recording(recordingId);
    if (!u?.name) return fail('need_profile', 'כדי להצטרף לתור צריך שם.');
    if (!this.cfg.freeEvery) return fail('no_free', 'אין כרגע דקות חינמיות.');
    if (!r || r.user_id !== userId) return fail('not_found', 'ההקלטה לא נמצאה');
    if (r.status !== 'approved') return fail('not_approved', r.status === 'pending' ? 'ההקלטה עדיין בבדיקה' : 'ההקלטה לא אושרה');
    const waiting = this.db.prepare("SELECT * FROM free_queue WHERE user_id=? AND status='waiting'").get(userId);
    if (waiting) {
      if (waiting.recording_id !== recordingId) this.db.prepare('UPDATE free_queue SET recording_id=? WHERE id=?').run(recordingId, waiting.id);   // keep the place in line
      return { ok: true, ...this.queueInfo(userId) };
    }
    this.db.prepare('INSERT INTO free_queue(user_id,recording_id,joined_ms) VALUES(?,?,?)').run(userId, recordingId, this.now());
    this.touch(); return { ok: true, ...this.queueInfo(userId) };
  }
  _autoQueue(userId, recordingId) {
    const u = this.user(userId); if (!u?.name || u.banned) return;
    if (this.db.prepare("SELECT 1 FROM free_queue WHERE user_id=? AND status='waiting'").get(userId)) return;
    this.db.prepare('INSERT INTO free_queue(user_id,recording_id,joined_ms) VALUES(?,?,?)').run(userId, recordingId, this.now()); this.toUser(userId, 'queue', this.queueInfo(userId));
  }
  leaveFreeQueue(userId) { this.db.prepare("UPDATE free_queue SET status='left' WHERE user_id=? AND status='waiting'").run(userId); this.touch(); return { ok: true }; }
  _queueRows() {   // real people first (in order of arrival); demo voices only fill the gaps
    return this.db.prepare(`SELECT q.*, r.title, r.status rstatus FROM free_queue q JOIN recordings r ON r.id=q.recording_id JOIN users u ON u.id=q.user_id
      WHERE q.status='waiting' AND (r.status='approved') ORDER BY u.is_demo, q.joined_ms, q.id`).all();
  }
  queueList(userId, limit = 14) {
    const rows = this._queueRows(); const c = this.idxAt(); const from = this.slot(c) ? c + 1 : c; const frees = this.nextFreeSlotsFrom(from, rows.length);
    return { total: rows.length, items: rows.slice(0, limit).map((q, i) => { const u = this.user(q.user_id); return { ...this.publicUser(u), title: q.title, mine: q.user_id === userId, demo: !!u.is_demo, etaMs: frees[i] === undefined ? null : this.slotStart(frees[i]) }; }) };
  }
  nextFreeSlotsFrom(idx, n) { const out = []; for (let i = idx; out.length < n && i < idx + this.cfg.freeEvery * (n + 2); i++) if (this.slotKind(i) === 'free') out.push(i); return out; }
  queueInfo(userId) {
    const rows = this._queueRows(); const pos = rows.findIndex((x) => x.user_id === userId);
    if (pos < 0) return { position: null };
    const c = this.idxAt(); const from = this.slot(c) ? c + 1 : c;
    const frees = this.nextFreeSlotsFrom(from, pos + 1);
    const at = frees[pos]; return { position: pos + 1, total: rows.length, etaMs: at === undefined ? null : this.slotStart(at), recordingId: rows[pos].recording_id, title: rows[pos].title };
  }

  // ---------- auction ----------
  auctionSlotIdx(now = this.now()) { const n = this.idxAt(now) + 1; return this.slotKind(n) === 'paid' ? n : null; }
  topBid(slotIdx) { return this.db.prepare("SELECT * FROM bids WHERE slot_idx=? AND status='active' ORDER BY amount_cents DESC, id ASC LIMIT 1").get(slotIdx); }
  minNextBid(slotIdx) { const t = this.topBid(slotIdx); return t ? t.amount_cents + this.cfg.minIncrementCents : this.cfg.startPriceCents; }

  async placeBid(userId, { recordingId, amountCents }) {
    const received = this.now();
    const u = this.user(userId); if (!u?.name) return fail('need_profile', 'כדי להציע צריך שם. הוסיפו פרופיל קצר.');
    if (u.banned) return fail('banned', 'החשבון הושעה.');
    const slotIdx = this.auctionSlotIdx(received);
    if (slotIdx === null) return fail('next_is_free', 'המשבצת הבאה היא דקה חינמית. אין מכרז עליה.');
    if (this.slot(slotIdx) || this.closed.has(slotIdx)) return fail('auction_closed', 'המכרז נסגר.');
    amountCents = Math.round(Number(amountCents));
    if (!Number.isFinite(amountCents) || amountCents <= 0 || amountCents % 100 !== 0) return fail('bad_amount', 'הצעות הן בדולרים שלמים.');
    if (amountCents > this.cfg.maxBidCents) return fail('too_high', `הצעה מקסימלית היא $${this.cfg.maxBidCents / 100}.`);
    const rec = this.recording(recordingId);
    if (!rec || rec.user_id !== userId) return fail('not_found', 'ההקלטה לא נמצאה');
    if (rec.status !== 'approved') return fail('not_approved', rec.status === 'pending' ? 'ההקלטה עדיין בבדיקה. אפשר להציע ברגע שתאושר.' : 'ההקלטה לא אושרה.');
    const card = this.cardOf(u); if (!card) return fail('need_card', 'הוסיפו אמצעי תשלום כדי להציע.');
    const top = this.topBid(slotIdx);
    if (top?.user_id === userId) return fail('already_leading', 'ההצעה שלכם כבר מובילה.', { minNext: this.minNextBid(slotIdx) });
    const min = this.minNextBid(slotIdx);
    if (amountCents < min) return fail('too_low', `ההצעה המינימלית עכשיו היא $${min / 100}.`, { minNext: min });
    const bidId = Number(this.db.prepare("INSERT INTO bids(slot_idx,user_id,recording_id,amount_cents,status,received_ms) VALUES(?,?,?,?,'pending',?)")
      .run(slotIdx, userId, recordingId, amountCents, received).lastInsertRowid);
    const work = this._authorizeBid(bidId, slotIdx, u, card);
    if (!this.inflight.has(slotIdx)) this.inflight.set(slotIdx, new Set());
    const set = this.inflight.get(slotIdx); set.add(work); work.finally(() => set.delete(work));
    return work;
  }
  async _authorizeBid(bidId, slotIdx, u, card) {
    const bid = () => this.db.prepare('SELECT * FROM bids WHERE id=?').get(bidId);
    const b0 = bid();
    let auth;
    try { auth = await this.payments.authorize({ userId: u.id, amountCents: b0.amount_cents, idem: `bid_${bidId}`, card }); }
    catch (e) { auth = { ok: false, code: 'payment_error', message: 'תקלה זמנית בתשלום' }; }
    if (!auth.ok) {
      this.db.prepare("UPDATE bids SET status='failed', reason=? WHERE id=?").run(auth.code, bidId);
      this.toUser(u.id, 'bid', { bidId, status: 'failed', code: auth.code });
      return fail(auth.code === 'card_declined' ? 'card_declined' : 'payment_failed', auth.message || 'התשלום נכשל');
    }
    // Re-validate after the await: the world may have moved. Order of *authorisation completion* decides ties.
    if (this.slot(slotIdx) || this.closed.has(slotIdx)) {   // the bell rang while the bank was thinking: never leave a hold behind
      await this.payments.release({ ref: auth.ref });
      this.db.prepare("UPDATE bids SET status='rejected', reason='auction_closed', auth_ref=? WHERE id=?").run(auth.ref, bidId);
      return fail('auction_closed', 'המכרז נסגר לפני שהתשלום אושר.');
    }
    const top = this.topBid(slotIdx);
    if (top && b0.amount_cents <= top.amount_cents) {
      await this.payments.release({ ref: auth.ref });
      this.db.prepare("UPDATE bids SET status='rejected', reason='outbid_meanwhile', auth_ref=? WHERE id=?").run(auth.ref, bidId);
      return fail('outbid_now', `הצעה גבוהה יותר נכנסה ממש עכשיו. המינימום הוא $${(top.amount_cents + this.cfg.minIncrementCents) / 100}.`, { minNext: top.amount_cents + this.cfg.minIncrementCents });
    }
    this.db.prepare("UPDATE bids SET status='active', auth_ref=? WHERE id=?").run(auth.ref, bidId);
    if (top) {
      this.db.prepare("UPDATE bids SET status='outbid' WHERE id=?").run(top.id);
      await this.payments.release({ ref: top.auth_ref });           // the previous hold is freed at once
      this.toUser(top.user_id, 'bid', { bidId: top.id, status: 'outbid', slotIdx, topCents: b0.amount_cents });
      this._notify([top.user_id], { kind: 'outbid', title: 'הצעה גבוהה יותר', body: `מישהו הציע $${b0.amount_cents / 100}. אפשר להעלות.`, slotIdx });
    }
    this.touch();
    return { ok: true, bidId, slotIdx, amountCents: b0.amount_cents, status: 'active' };
  }
  myBid(userId, slotIdx) {
    return this.db.prepare("SELECT id,amount_cents,status FROM bids WHERE slot_idx=? AND user_id=? ORDER BY id DESC LIMIT 1").get(slotIdx, userId);
  }

  // ---------- settlement ----------
  tick() {
    this.chain = this.chain.then(() => this._tick()).catch((e) => console.error('[tick]', e));
    return this.chain;
  }
  async _tick() {
    const now = this.now(); const c = this.idxAt(now);
    if (this._busy) return; this._busy = true;
    try {
      let last = this.lastSettled();
      if (last === null || last === undefined) last = c - 1;
      for (let i = last + 1; i <= c; i++) {
        const stale = this.slotEnd(i) <= this.now();   // slot fully in the past: nobody should pay for air that never happened
        await this._settle(i, stale);
      }
      this._sendResults(c);
    } finally { this._busy = false; }
  }
  async _releaseAll(slotIdx) {
    const bids = this.db.prepare("SELECT * FROM bids WHERE slot_idx=? AND status IN ('active','pending')").all(slotIdx);
    for (const b of bids) { await this.payments.release({ ref: b.auth_ref }); this.db.prepare("UPDATE bids SET status='released' WHERE id=?").run(b.id); }
  }
  async _awaitInflight(idx) {
    const set = this.inflight.get(idx); if (!set || !set.size) return;
    await Promise.race([Promise.allSettled([...set]), new Promise((r) => setTimeout(r, this.cfg.settleGraceMs))]);
  }
  async _settle(idx, stale) {
    const kind = this.slotKind(idx); const start = this.slotStart(idx); const end = this.slotEnd(idx);
    const row = { speaker: null, rec: null, price: 0, outcome: 'empty' };
    if (stale) {
      if (kind === 'paid') await this._releaseAll(idx);
      this.db.prepare("INSERT INTO slots(idx,kind,start_ms,end_ms,outcome,settled_ms) VALUES(?,?,?,?,?,?)").run(idx, kind, start, end, 'skipped', this.now());
      return;
    }
    if (kind === 'paid') {
      await this._awaitInflight(idx);
      this.closed.add(idx);                        // from here on, a late authorisation can only be refused
      const bids = this.db.prepare("SELECT * FROM bids WHERE slot_idx=? AND status='active' ORDER BY amount_cents DESC, id ASC").all(idx);
      for (const b of bids) {
        const rec = this.recording(b.recording_id); const u = this.user(b.user_id);
        if (!rec || rec.status !== 'approved' || u.banned) { await this.payments.release({ ref: b.auth_ref }); this.db.prepare("UPDATE bids SET status='failed', reason='recording_unavailable' WHERE id=?").run(b.id); continue; }
        let cap; try { cap = await this.payments.capture({ ref: b.auth_ref, amountCents: b.amount_cents, card: this.cardOf(u) }); } catch { cap = { ok: false, code: 'capture_failed', message: 'החיוב נכשל' }; }
        if (!cap.ok) {
          await this.payments.release({ ref: b.auth_ref });
          this.db.prepare("UPDATE bids SET status='failed', reason=? WHERE id=?").run(cap.code, b.id);
          this.toUser(b.user_id, 'bid', { bidId: b.id, status: 'failed', code: cap.code });
          this._notify([b.user_id], { kind: 'payment_failed', title: 'החיוב נכשל', body: 'לא הצלחנו לחייב את הכרטיס, והמשבצת עברה הלאה.', slotIdx: idx });
          continue;
        }
        this.db.prepare("UPDATE bids SET status='won' WHERE id=?").run(b.id);
        this.db.prepare('INSERT INTO charges(slot_idx,bid_id,user_id,amount_cents,ref,status,created_ms) VALUES(?,?,?,?,?,?,?)').run(idx, b.id, b.user_id, b.amount_cents, cap.ref, 'captured', this.now());
        Object.assign(row, { speaker: b.user_id, rec, price: b.amount_cents, outcome: 'sold' });
        break;
      }
      // everyone else: hold released, no charge
      const rest = this.db.prepare("SELECT * FROM bids WHERE slot_idx=? AND status='active'").all(idx);
      for (const b of rest) { await this.payments.release({ ref: b.auth_ref }); this.db.prepare("UPDATE bids SET status='lost' WHERE id=?").run(b.id); }
      for (const b of this.db.prepare("SELECT * FROM bids WHERE slot_idx=? AND status IN ('lost','outbid')").all(idx)) this.toUser(b.user_id, 'bid', { bidId: b.id, status: 'lost', slotIdx: idx });
    }
    if (!row.speaker && this.cfg.freeEvery) {                       // free slot, or a paid slot nobody could take
      const q = this._queueRows().find((x) => { const u = this.user(x.user_id); return !u.banned; });
      if (q) {
        this.db.prepare("UPDATE free_queue SET status='used' WHERE id=?").run(q.id);
        Object.assign(row, { speaker: q.user_id, rec: this.recording(q.recording_id), price: 0, outcome: kind === 'free' ? 'free' : 'fallback_free' });
      }
    }
    this.db.prepare('INSERT INTO slots(idx,kind,start_ms,end_ms,outcome,speaker_id,recording_id,price_cents,settled_ms) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(idx, kind, start, end, row.outcome, row.speaker, row.rec?.id ?? null, row.price, this.now());
    this.closed.delete(idx);
    if (row.rec && !row.rec.reusable) this.db.prepare("UPDATE recordings SET status='aired', aired_ms=? WHERE id=?").run(this.now(), row.rec.id);
    if (row.rec) this._announce(idx, row);
    this.touch();
  }
  _announce(idx, { speaker, rec, price, outcome }) {
    const u = this.user(speaker); const topics = JSON.parse(rec.topics_json || '[]');
    const set = new Set();
    for (const f of this.db.prepare('SELECT follower_id id FROM follows WHERE speaker_id=?').all(speaker)) set.add(f.id);
    for (const t of topics) for (const s of this.db.prepare('SELECT user_id id FROM topic_subs WHERE topic=?').all(t)) set.add(s.id);
    if (rec.question_id) {
      const subs = this.db.prepare('SELECT user_id id FROM question_subs WHERE question_id=? AND notified=0').all(rec.question_id);
      for (const s of subs) set.add(s.id);
      this.db.prepare('UPDATE question_subs SET notified=1 WHERE question_id=?').run(rec.question_id);
    }
    set.delete(speaker);
    const who = `${u.name}${u.city ? ' מ' + u.city : ''}`;
    this._notify([...set], { kind: 'on_air', title: `${who} עכשיו על המיקרופון`, body: `${rec.title}`, slotIdx: idx, url: `/?slot=${idx}` });
    this._notify([speaker], { kind: 'you_on_air', title: 'המיקרופון שלכם', body: outcome === 'sold' ? `זכיתם ב-$${price / 100}. ההקלטה עולה עכשיו.` : 'התור החינמי שלכם הגיע. ההקלטה עולה עכשיו.', slotIdx: idx, url: `/?slot=${idx}` });
  }
  _notify(userIds, n) {
    if (!userIds.length) return;
    const ins = this.db.prepare('INSERT INTO notifications(user_id,kind,title,body,slot_idx,created_ms) VALUES(?,?,?,?,?,?)');
    for (const id of userIds) { ins.run(id, n.kind, n.title, n.body, n.slotIdx ?? null, this.now()); this.toUser(id, 'notification', n); }
    try { this.notifier?.send(userIds, n); } catch (e) { console.error('[push]', e.message); }
  }
  _sendResults(currentIdx) {
    const done = Number(meta(this.db, 'results_idx') ?? -1);
    const prev = this.db.prepare("SELECT * FROM slots WHERE idx<? AND idx>? AND speaker_id IS NOT NULL ORDER BY idx").all(currentIdx, done);
    for (const s of prev) { const r = this.slotStats(s.idx); this.toUser(s.speaker_id, 'results', r); this._notify([s.speaker_id], { kind: 'results', title: 'השידור שלכם הסתיים', body: `${r.listeners} אנשים האזינו · ${r.followsGained} התחילו לעקוב`, slotIdx: s.idx }); }
    if (prev.length) meta(this.db, 'results_idx', prev[prev.length - 1].idx);
  }

  // ---------- listening, reactions, ratings, follows ----------
  heartbeat(userId, slotIdx) {
    const now = this.now(); const s = this.slot(slotIdx);
    if (!s?.speaker_id || now < s.start_ms || now > s.end_ms + 5000) return fail('not_live', 'השידור הזה הסתיים');
    this.db.prepare('INSERT INTO listens(slot_idx,user_id,first_ms,last_ms) VALUES(?,?,?,?) ON CONFLICT(slot_idx,user_id) DO UPDATE SET last_ms=excluded.last_ms').run(slotIdx, userId, now, now);
    return { ok: true };
  }
  react(userId, slotIdx, type, on = true) {
    if (!REACTIONS.includes(type)) return fail('bad_type', 'תגובה לא מוכרת');
    const now = this.now(); const s = this.slot(slotIdx);
    if (!s?.speaker_id || now < s.start_ms) return fail('not_found', 'השידור לא נמצא');
    if (now - s.end_ms > 120000) return fail('too_late', 'חלון התגובות לשידור הזה נסגר');
    const del = this.db.prepare('DELETE FROM reactions WHERE slot_idx=? AND user_id=? AND type=?');
    if (!on) del.run(slotIdx, userId, type);
    else {
      if (type === 'agree') del.run(slotIdx, userId, 'disagree');
      if (type === 'disagree') del.run(slotIdx, userId, 'agree');
      this.db.prepare('INSERT OR IGNORE INTO reactions(slot_idx,user_id,type,created_ms) VALUES(?,?,?,?)').run(slotIdx, userId, type, now);
      this.db.prepare('INSERT OR IGNORE INTO listens(slot_idx,user_id,first_ms,last_ms) VALUES(?,?,?,?)').run(slotIdx, userId, now, now);
    }
    this.touch();
    return { ok: true, slotIdx, counts: this.reactionCounts(slotIdx), mine: this.myReactions(userId, slotIdx) };
  }
  reactionCounts(slotIdx) {
    const out = Object.fromEntries(REACTIONS.map((t) => [t, 0]));
    for (const r of this.db.prepare('SELECT type, COUNT(*) n FROM reactions WHERE slot_idx=? GROUP BY type').all(slotIdx)) out[r.type] = r.n;
    return out;
  }
  myReactions(userId, slotIdx) { return this.db.prepare('SELECT type FROM reactions WHERE slot_idx=? AND user_id=?').all(slotIdx, userId).map((r) => r.type); }
  rate(userId, slotIdx, stars) {
    stars = Math.round(Number(stars)); if (!(stars >= 1 && stars <= 5)) return fail('bad_stars', 'דירוג בין 1 ל-5');
    const now = this.now(); const s = this.slot(slotIdx);
    if (!s?.speaker_id) return fail('not_found', 'השידור לא נמצא');
    if (s.speaker_id === userId) return fail('self', 'אי אפשר לדרג את עצמכם');
    if (now < s.end_ms || now - s.end_ms > 15 * 60000) return fail('bad_time', 'אפשר לדרג מיד אחרי סיום השידור');
    if (!this.db.prepare('SELECT 1 FROM listens WHERE slot_idx=? AND user_id=?').get(slotIdx, userId)) return fail('not_listener', 'דירוג זמין למי שהאזין');
    this.db.prepare('INSERT INTO ratings(slot_idx,user_id,stars,created_ms) VALUES(?,?,?,?) ON CONFLICT(slot_idx,user_id) DO UPDATE SET stars=excluded.stars').run(slotIdx, userId, stars, now);
    return { ok: true };
  }
  follow(userId, speakerId, on = true, slotIdx = null) {
    if (userId === speakerId) return fail('self', 'זה אתם');
    if (!this.user(speakerId)) return fail('not_found', 'הדובר לא נמצא');
    if (on) this.db.prepare('INSERT OR IGNORE INTO follows(follower_id,speaker_id,created_ms,slot_idx) VALUES(?,?,?,?)').run(userId, speakerId, this.now(), slotIdx);
    else this.db.prepare('DELETE FROM follows WHERE follower_id=? AND speaker_id=?').run(userId, speakerId);
    this.touch(); return { ok: true, following: !!on, followers: this.followerCount(speakerId) };
  }
  followerCount(id) { return this.db.prepare('SELECT COUNT(*) n FROM follows WHERE speaker_id=?').get(id).n; }
  setTopics(userId, topics) {
    const clean = [...new Set((topics || []).filter((t) => TOPICS.includes(t)))];
    this.db.prepare('DELETE FROM topic_subs WHERE user_id=?').run(userId);
    for (const t of clean) this.db.prepare('INSERT INTO topic_subs(user_id,topic) VALUES(?,?)').run(userId, t);
    return { ok: true, topics: clean };
  }
  myTopics(userId) { return this.db.prepare('SELECT topic FROM topic_subs WHERE user_id=?').all(userId).map((r) => r.topic); }
  report(userId, slotIdx, reason) {
    const s = this.slot(slotIdx); if (!s?.speaker_id) return fail('not_found', 'השידור לא נמצא');
    if (this.db.prepare('SELECT 1 FROM reports WHERE slot_idx=? AND user_id=?').get(slotIdx, userId)) return { ok: true, duplicate: true };
    this.db.prepare('INSERT INTO reports(slot_idx,user_id,reason,created_ms) VALUES(?,?,?,?)').run(slotIdx, userId, String(reason || '').slice(0, 300), this.now());
    this.touch(); return { ok: true };
  }

  // ---------- safety: blocking, reporting people and comments, deleting an account ----------
  blockedIds(userId) { return this.db.prepare('SELECT blocked_id id FROM blocks WHERE user_id=?').all(userId).map((r) => r.id); }
  blockedList(userId) { return this.db.prepare('SELECT u.id, u.name FROM blocks b JOIN users u ON u.id=b.blocked_id WHERE b.user_id=? ORDER BY b.created_ms DESC').all(userId); }
  block(userId, targetId, on = true) {
    if (!targetId || targetId === userId || !this.user(targetId)) return fail('not_found', 'המשתמש לא נמצא');
    if (on) this.db.prepare('INSERT OR IGNORE INTO blocks(user_id,blocked_id,created_ms) VALUES(?,?,?)').run(userId, targetId, this.now());
    else this.db.prepare('DELETE FROM blocks WHERE user_id=? AND blocked_id=?').run(userId, targetId);
    if (on) { this.db.prepare('DELETE FROM follows WHERE follower_id=? AND speaker_id=?').run(userId, targetId); }
    this.touch(); return { ok: true, blocked: this.blockedIds(userId) };
  }
  reportUser(userId, { targetId, kind = 'user', ref = null, reason = '' }) {
    if (!targetId || targetId === userId || !this.user(targetId)) return fail('not_found', 'המשתמש לא נמצא');
    kind = ['user', 'comment', 'recording'].includes(kind) ? kind : 'user';
    if (this.db.prepare('SELECT 1 FROM ugc_reports WHERE reporter_id=? AND target_id=? AND kind=? AND COALESCE(ref,\'\')=? AND status=\'open\'').get(userId, targetId, kind, String(ref ?? ''))) return { ok: true, duplicate: true };
    this.db.prepare('INSERT INTO ugc_reports(reporter_id,target_id,kind,ref,reason,created_ms) VALUES(?,?,?,?,?,?)').run(userId, targetId, kind, ref == null ? null : String(ref).slice(0, 40), String(reason || '').slice(0, 300), this.now());
    this.touch(); return { ok: true };
  }
  resolveUgcReport(id, status = 'dismissed') { this.db.prepare('UPDATE ugc_reports SET status=? WHERE id=?').run(status, id); return { ok: true }; }
  // Deleting an account removes everything that identifies the person and their recordings; slot history stays anonymous.
  deleteAccount(userId) {
    const u = this.user(userId); if (!u) return fail('not_found', 'החשבון לא נמצא');
    const db = this.db; const files = db.prepare('SELECT file FROM recordings WHERE user_id=?').all(userId).map((r) => r.file).filter(Boolean);
    db.exec('BEGIN');
    try {
      for (const sql of ['DELETE FROM identities WHERE user_id=?', 'DELETE FROM sessions WHERE user_id=?', 'DELETE FROM follows WHERE follower_id=? OR speaker_id=?', 'DELETE FROM topic_subs WHERE user_id=?', 'DELETE FROM question_subs WHERE user_id=?',
        'DELETE FROM question_comments WHERE user_id=?', 'DELETE FROM reactions WHERE user_id=?', 'DELETE FROM ratings WHERE user_id=?', 'DELETE FROM listens WHERE user_id=?', 'DELETE FROM push_subs WHERE user_id=?',
        'DELETE FROM notifications WHERE user_id=?', 'DELETE FROM free_queue WHERE user_id=?', 'DELETE FROM blocks WHERE user_id=? OR blocked_id=?', 'DELETE FROM reports WHERE user_id=?', 'DELETE FROM ugc_reports WHERE reporter_id=?']) {
        const n = (sql.match(/\?/g) || []).length; db.prepare(sql).run(...Array(n).fill(userId));
      }
      db.prepare("UPDATE recordings SET status='removed', title='', transcript=NULL, speech_text=NULL, hint_transcript='', file=NULL WHERE user_id=?").run(userId);
      db.prepare("UPDATE users SET name='משתמש שנמחק', city=NULL, bio='', has_photo=0, card_json=NULL, stripe_customer=NULL, banned=1, token_hash=? WHERE id=?").run('deleted:' + randomBytes(12).toString('hex'), userId);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    for (const f of [...files, join(this.cfg.dataDir, 'audio', 'avatar_' + userId)]) { try { unlinkSync(f); } catch { /* already gone */ } }
    this.touch(); return { ok: true };
  }

  // ---------- stats & profiles ----------
  slotStats(idx) {
    const s = this.slot(idx);
    const listeners = this.db.prepare('SELECT COUNT(*) n FROM listens WHERE slot_idx=?').get(idx).n;
    const rating = this.db.prepare('SELECT AVG(stars) a, COUNT(*) n FROM ratings WHERE slot_idx=?').get(idx);
    const followsGained = s ? this.db.prepare('SELECT COUNT(*) n FROM follows WHERE slot_idx=?').get(idx).n : 0;
    return { slotIdx: idx, listeners, reactions: this.reactionCounts(idx), followsGained, rating: rating.n ? Number(rating.a.toFixed(2)) : null, ratings: rating.n, priceCents: s?.price_cents ?? 0, outcome: s?.outcome };
  }
  speakerProfile(id, viewerId = null) {
    const u = this.user(id); if (!u || !u.name) return null;
    const aired = this.db.prepare("SELECT s.idx, s.price_cents, s.outcome, s.start_ms, r.id rid, r.title, r.topics_json FROM slots s JOIN recordings r ON r.id=s.recording_id WHERE s.speaker_id=? AND s.start_ms<=? ORDER BY s.idx DESC LIMIT 8").all(id, this.now());
    const topics = new Map(); for (const a of aired) for (const t of JSON.parse(a.topics_json || '[]')) topics.set(t, (topics.get(t) || 0) + 1);
    const listens = this.db.prepare('SELECT COUNT(*) n FROM listens WHERE slot_idx IN (SELECT idx FROM slots WHERE speaker_id=?)').get(id).n;
    const rt = this.db.prepare('SELECT AVG(stars) a, COUNT(*) n FROM ratings WHERE slot_idx IN (SELECT idx FROM slots WHERE speaker_id=?)').get(id);
    const wins = this.db.prepare("SELECT COUNT(*) n FROM slots WHERE speaker_id=? AND outcome='sold'").get(id).n;
    const rec = this.recordHolder();
    return { ...this.publicUser(u), bio: u.bio, followers: this.followerCount(id), listens, rating: rt.n ? Number(rt.a.toFixed(2)) : null, ratings: rt.n, wins,
      topics: [...topics.entries()].sort((a, b) => b[1] - a[1]).map((x) => x[0]).slice(0, 4), isRecordHolder: rec?.userId === id,
      following: viewerId ? !!this.db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND speaker_id=?').get(viewerId, id) : false,
      recent: aired.map((a) => ({ slotIdx: a.idx, recId: a.rid, title: a.title, priceCents: a.price_cents, outcome: a.outcome, at: a.start_ms })) };
  }
  // the last broadcasts, newest first, so anyone can play one again (audio is public once it has gone on air)
  recentBroadcasts(viewerId = null, limit = 8) {
    const hide = new Set(viewerId ? this.blockedIds(viewerId) : []);
    const rows = this.db.prepare("SELECT s.idx, s.start_ms, s.speaker_id, r.id rid, r.title, r.duration_ms FROM slots s JOIN recordings r ON r.id=s.recording_id WHERE s.start_ms<=? AND s.speaker_id IS NOT NULL AND r.file IS NOT NULL AND r.status<>'removed' ORDER BY s.idx DESC LIMIT 40").all(this.now());
    const out = [];
    for (const x of rows) { if (hide.has(x.speaker_id)) continue; const u = this.user(x.speaker_id); if (!u?.name || u.banned) continue; out.push({ slotIdx: x.idx, recId: x.rid, title: x.title, durationMs: x.duration_ms, at: x.start_ms, speaker: this.publicUser(u) }); if (out.length >= limit) break; }
    return out;
  }
  recordHolder() {
    const r = this.db.prepare(`SELECT c.amount_cents cents, c.slot_idx slotIdx, s.speaker_id userId, u.name FROM charges c JOIN slots s ON s.idx=c.slot_idx
      JOIN users u ON u.id=s.speaker_id WHERE c.status='captured' ORDER BY c.amount_cents DESC, c.created_ms ASC LIMIT 1`).get();
    return r || null;
  }

  // ---------- admin ----------
  async adminStop({ refund = false, ban = false } = {}) {
    const now = this.now(); const c = this.idxAt(now); const s = this.slot(c);
    if (!s?.speaker_id) return fail('nothing_live', 'אין שידור פעיל');
    const remaining = s.end_ms - now;
    this.db.prepare('UPDATE slots SET stopped_ms=?, end_ms=? WHERE idx=?').run(now, now, c);
    if (refund) {
      const ch = this.db.prepare("SELECT * FROM charges WHERE slot_idx=? AND status='captured'").get(c);
      if (ch) { await this.payments.refund({ ref: ch.ref }); this.db.prepare("UPDATE charges SET status='refunded' WHERE slot_idx=?").run(c); }
    }
    if (ban) this.db.prepare('UPDATE users SET banned=1 WHERE id=?').run(s.speaker_id);
    this.db.prepare("UPDATE recordings SET status='removed' WHERE id=? AND reusable=0").run(s.recording_id);
    this.db.prepare("UPDATE reports SET status='actioned' WHERE slot_idx=? AND status='open'").run(c);
    this.t0 -= remaining; meta(this.db, 'epoch_ms', this.t0);   // the schedule moves up: the next speaker starts now
    this.emit({ type: 'stopped', slotIdx: c });
    await this.tick(); this.touch();
    return { ok: true, stoppedSlot: c, now: this.idxAt() };
  }
  resolveReport(id, status = 'dismissed') { this.db.prepare('UPDATE reports SET status=? WHERE id=?').run(status, id); this.touch(); return { ok: true }; }

  // ---------- snapshot (what every client renders) ----------
  snapshot(userId = null) {
    const now = this.now(); const c = this.idxAt(now);
    const cur = this.slot(c);
    const speaker = cur?.speaker_id ? this.user(cur.speaker_id) : null; const rec = cur?.recording_id ? this.recording(cur.recording_id) : null;
    const nowView = {
      idx: c, startsAt: cur?.start_ms ?? this.slotStart(c), endsAt: cur?.end_ms ?? this.slotEnd(c), kind: this.slotKind(c),
      status: !cur ? 'settling' : speaker ? 'live' : 'empty', outcome: cur?.outcome || null, priceCents: cur?.price_cents || 0,
      speaker: speaker && { ...this.publicUser(speaker), followers: this.followerCount(speaker.id), following: userId ? !!this.db.prepare('SELECT 1 FROM follows WHERE follower_id=? AND speaker_id=?').get(userId, speaker.id) : false },
      recording: rec && { id: rec.id, title: rec.title, topics: JSON.parse(rec.topics_json || '[]'), language: rec.language, durationMs: rec.duration_ms, kind: rec.kind,
        question: rec.question_id ? this.db.prepare('SELECT text FROM daily_questions WHERE id=?').get(rec.question_id)?.text : null, demo: !!rec.reusable },
      listeners: this.db.prepare('SELECT COUNT(*) n FROM listens WHERE slot_idx=? AND last_ms>?').get(c, now - 20000).n,
      reactions: this.reactionCounts(c), myReactions: userId ? this.myReactions(userId, c) : [],
    };
    const n = c + 1; const nk = this.slotKind(n);
    const next = { idx: n, kind: nk, startsAt: this.slotStart(n) };
    if (nk === 'paid') {
      const top = this.topBid(n); const mine = userId ? this.myBid(userId, n) : null;
      next.auction = { opensAt: this.slotStart(c), closesAt: this.slotStart(n), topCents: top?.amount_cents ?? null, startPriceCents: this.cfg.startPriceCents,
        minNextCents: this.minNextBid(n), bids: this.db.prepare("SELECT COUNT(*) k FROM bids WHERE slot_idx=? AND status IN ('active','outbid')").get(n).k,
        leading: !!(top && top.user_id === userId), myBid: mine ? { cents: mine.amount_cents, status: mine.status } : null };
    } else {
      const q = this._queueRows()[0]; const qu = q && this.user(q.user_id);
      next.upNext = q ? { title: q.title, name: qu.name, city: qu.city, emoji: qu.avatar_emoji, hue: qu.avatar_hue } : null;
      next.auctionAfterAt = this.slotStart(n);   // the auction for the paid minute after opens when the free minute starts
    }
    const dq = this.dailyQuestion();
    const snap = {
      serverNow: now, config: { slotMs: this.S, freeEvery: this.cfg.freeEvery, free: this.cfg.freeEvery === 1, demo: this.cfg.demo, payments: this.payments.kind, moderation: this.moderation.kind, minIncrementCents: this.cfg.minIncrementCents, startPriceCents: this.cfg.startPriceCents, maxRecordingMs: this.cfg.maxRecordingMs, stripeKey: this.cfg.stripePublishableKey || null },
      now: nowView, next, record: this.recordHolder(), queue: this.queueList(userId),
      question: { id: dq.id, text: dq.text, comments: this.db.prepare('SELECT COUNT(*) n FROM question_comments WHERE question_id=?').get(dq.id).n, answered: this.db.prepare("SELECT COUNT(*) n FROM slots s JOIN recordings r ON r.id=s.recording_id WHERE r.question_id=?").get(dq.id).n,
        subscribed: userId ? !!this.db.prepare('SELECT 1 FROM question_subs WHERE user_id=? AND question_id=?').get(userId, dq.id) : false },
      topics: TOPICS,
    };
    if (userId) {
      const u = this.user(userId); const card = this.cardOf(u);
      snap.me = { id: u.id, hasProfile: !!u.name, name: u.name, city: u.city, bio: u.bio, emoji: u.avatar_emoji, hue: u.avatar_hue, photo: !!u.has_photo,
        account: (() => { const a = this.db.prepare('SELECT provider, email FROM identities WHERE user_id=? ORDER BY created_ms LIMIT 1').get(userId); return a ? { provider: a.provider, email: a.email } : null; })(),
        card: card ? { last4: card.last4, label: card.label } : null, recordings: this.myRecordings(userId), queue: this.queueInfo(userId),
        topics: this.myTopics(userId), blocked: this.blockedIds(userId), unread: this.db.prepare('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND read=0').get(userId).n };
    }
    return snap;
  }
}
